-- Run on an isolated database with the application schema and worker migration loaded.
\set ON_ERROR_STOP on
begin;

do $$
declare
  fixture_id uuid := '10000000-0000-4000-8000-000000000001';
  duplicate_id uuid := '10000000-0000-4000-8000-000000000002';
  original_id uuid := '20000000-0000-4000-8000-000000000001';
  first_token uuid := '30000000-0000-4000-8000-000000000001';
  next_token uuid := '30000000-0000-4000-8000-000000000002';
  stale_token uuid := '30000000-0000-4000-8000-000000000003';
  saved_plan jsonb := '[{"question":"A"},{"question":"B"},{"question":"C"},{"question":"D"},{"question":"E"},{"question":"F"}]';
  marker text := 'Controlled infrastructure test, never for publication';
  draft jsonb;
  item_id uuid;
  result text;
  slot integer;
begin
  assert not has_function_privilege('anon', 'public.claim_content_cluster_generation(uuid,uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'public.checkpoint_content_cluster_generation(uuid,uuid,jsonb,jsonb,jsonb,text,boolean)', 'execute');
  assert not has_table_privilege('authenticated', 'public.content_cluster_generation', 'select');
  assert has_function_privilege('service_role', 'public.claim_content_cluster_generation(uuid,uuid)', 'execute');

  insert into public.content_clusters(id, cluster_topic, target_audience, primary_keyword, status)
    values (fixture_id, marker, marker, 'resume test', 'failed'), (duplicate_id, marker, marker, 'duplicate test', 'review');
  insert into public.cluster_items(id, cluster_id, funnel_stage, content_type, title, slug, content, status, sort_order)
    values (original_id, fixture_id, 'TOFU', 'guide', marker, 'resume-test-editor-copy', marker, 'discarded', 0);

  assert public.claim_content_cluster_generation(fixture_id, first_token)->>'status' = 'claimed';
  assert public.claim_content_cluster_generation(fixture_id, next_token)->>'status' = 'busy';
  update public.content_cluster_generation set lease_until = now() - interval '1 second'

    where content_cluster_generation.cluster_id = fixture_id;
  assert public.checkpoint_content_cluster_generation(fixture_id, first_token, p_plan => saved_plan) = 'stale';
  assert public.claim_content_cluster_generation(fixture_id, next_token)->>'status' = 'claimed';
  assert public.checkpoint_content_cluster_generation(fixture_id, first_token, p_plan => saved_plan) = 'stale';
  assert public.checkpoint_content_cluster_generation(fixture_id, next_token, p_plan => saved_plan) = 'generating';
  assert public.claim_content_cluster_generation(fixture_id, first_token)->'plan' = saved_plan;

  draft := jsonb_build_object(
    'id', '20000000-0000-4000-8000-000000000009', 'sort_order', 0, 'title', 'Attempted overwrite',
    'slug', 'should-never-write', 'funnel_stage', 'TOFU', 'content_type', 'guide', 'status', 'published'
  );
  assert public.checkpoint_content_cluster_generation(fixture_id, first_token, p_draft => draft) = 'generating';
  assert (select count(*) = 1 and bool_and(id = original_id and content = marker and status = 'discarded')
    from public.cluster_items where cluster_items.cluster_id = fixture_id);
  assert public.checkpoint_content_cluster_generation(fixture_id, first_token, p_draft => draft) = 'stale';
  assert public.checkpoint_content_cluster_generation(
    fixture_id, first_token, p_error => 'Simulated dispatch failure', p_dispatch_failed => true
  ) = 'failed';
  assert public.claim_content_cluster_generation(fixture_id, next_token)->'plan' = saved_plan;
  assert public.checkpoint_content_cluster_generation(
    fixture_id, next_token, p_error => 'Simulated article failure'
  ) = 'failed';

  for slot in 1..5 loop
    item_id := ('20000000-0000-4000-8000-00000000000' || (slot + 1))::uuid;
    draft := jsonb_set(jsonb_set(draft, '{id}', to_jsonb(item_id)), '{sort_order}', to_jsonb(slot));
    assert public.claim_content_cluster_generation(fixture_id, next_token)->>'status' = 'claimed';
    result := public.checkpoint_content_cluster_generation(fixture_id, next_token, p_draft => draft, p_checks => '{"faq_count":3}');
    assert result = (case when slot = 5 then 'review' else 'generating' end);
  end loop;

  assert public.claim_content_cluster_generation(fixture_id, stale_token)->>'status' = 'review';
  assert (select count(*) = 5 and bool_and(status = 'draft' and published_content_id is null)
    from public.cluster_items where cluster_items.cluster_id = fixture_id and id <> original_id);
  assert (select count(*) = 6 and count(distinct sort_order) = 6
    from public.cluster_items where cluster_items.cluster_id = fixture_id);
  assert (select (draft_checks->'1'->>'faq_count')::integer = 3
    from public.content_cluster_generation where content_cluster_generation.cluster_id = fixture_id);

  insert into public.cluster_items(cluster_id, funnel_stage, content_type, title, slug, sort_order)
    select duplicate_id, 'TOFU', 'guide', marker, 'controlled-duplicate-slot-' || i, i % 6
    from generate_series(0, 6) as rows(i);
  assert public.claim_content_cluster_generation(duplicate_id, stale_token)->>'status' = 'claimed';
  assert public.checkpoint_content_cluster_generation(
    duplicate_id, stale_token, p_error => 'Duplicate saved draft slots require editorial review'
  ) = 'failed';
  assert (select count(*) = 7 from public.cluster_items where cluster_items.cluster_id = duplicate_id);
  raise notice 'Lease, stale writer, recovery, immutable drafts, duplicate slot and draft-only SQL checks passed';

end
$$;

rollback;
