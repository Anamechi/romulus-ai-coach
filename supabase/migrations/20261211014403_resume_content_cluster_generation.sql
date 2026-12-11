-- Private resume state. The editorial tables retain their existing API and policies.
create table public.content_cluster_generation (
  cluster_id uuid primary key references public.content_clusters(id) on delete cascade,
  lease_token uuid,
  lease_until timestamptz,
  plan jsonb,
  draft_checks jsonb not null default '{}'::jsonb
);
alter table public.content_cluster_generation enable row level security;
revoke all on public.content_cluster_generation from public, anon, authenticated;
grant select, insert, update on public.content_cluster_generation to service_role;

create function public.claim_content_cluster_generation(p_cluster_id uuid, p_token uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cluster public.content_clusters%rowtype;
  worker public.content_cluster_generation%rowtype;
begin
  select * into cluster from public.content_clusters where id = p_cluster_id for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  if cluster.status = 'completed' then return jsonb_build_object('status', cluster.status); end if;
  if cluster.status = 'review' and (
    select count(*) = 6 and count(distinct sort_order) filter (where sort_order between 0 and 5) = 6
    from public.cluster_items where cluster_id = p_cluster_id
  ) then
    return jsonb_build_object('status', 'review');
  end if;

  insert into public.content_cluster_generation(cluster_id) values (p_cluster_id)
    on conflict (cluster_id) do nothing;
  select * into worker from public.content_cluster_generation
    where cluster_id = p_cluster_id for update;
  if worker.lease_until > clock_timestamp() then
    return jsonb_build_object('status', 'busy');
  end if;

  update public.content_cluster_generation
    set lease_token = p_token, lease_until = clock_timestamp() + interval '120 seconds'
    where cluster_id = p_cluster_id;
  update public.content_clusters set status = 'generating', error_message = null where id = p_cluster_id;
  return jsonb_build_object('status', 'claimed', 'cluster', to_jsonb(cluster), 'plan', worker.plan);
end
$$;

create function public.checkpoint_content_cluster_generation(
  p_cluster_id uuid,
  p_token uuid,
  p_plan jsonb default null,
  p_draft jsonb default null,
  p_checks jsonb default null,
  p_error text default null,
  p_dispatch_failed boolean default false
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cluster_status text;
  worker public.content_cluster_generation%rowtype;
  slot integer;
  draft_id uuid;
  next_status text := 'generating';
begin
  select status into cluster_status from public.content_clusters where id = p_cluster_id for update;
  if not found or cluster_status is distinct from 'generating' then return 'stale'; end if;
  select * into worker from public.content_cluster_generation where cluster_id = p_cluster_id for update;
  if not found or worker.lease_token is distinct from p_token then return 'stale'; end if;

  if p_dispatch_failed then
    if worker.lease_until is not null then return 'stale'; end if;
    update public.content_clusters set status = 'failed', error_message = left(p_error, 600)
      where id = p_cluster_id;
    return 'failed';
  end if;
  if worker.lease_until is null or worker.lease_until <= clock_timestamp() then return 'stale'; end if;

  if p_plan is not null and (jsonb_typeof(p_plan) <> 'array' or jsonb_array_length(p_plan) <> 6) then
    raise exception 'Expected six cluster assignments';
  end if;
  if p_draft is not null then
    slot := (p_draft->>'sort_order')::integer;
    draft_id := (p_draft->>'id')::uuid;
    if slot is null or slot not between 0 and 5 or draft_id is null then
      raise exception 'Invalid cluster draft slot';
    end if;
    -- A legacy draft, edit, rejection or published item owns its slot permanently.
    if not exists (select 1 from public.cluster_items where cluster_id = p_cluster_id and sort_order = slot) then
      insert into public.cluster_items(
        id, cluster_id, sort_order, funnel_stage, content_type, title, slug, content,
        speakable_answer, meta_title, meta_description, faqs, internal_links, external_citations, status
      ) values (
        draft_id, p_cluster_id, slot, p_draft->>'funnel_stage', p_draft->>'content_type',
        p_draft->>'title', p_draft->>'slug', p_draft->>'content', p_draft->>'speakable_answer',
        p_draft->>'meta_title', p_draft->>'meta_description', p_draft->'faqs', p_draft->'internal_links',
        p_draft->'external_citations', 'draft'
      );
      worker.draft_checks := jsonb_set(worker.draft_checks, array[slot::text], coalesce(p_checks, '{}'::jsonb));
    end if;
  end if;

  if p_error is not null then
    next_status := 'failed';
  elsif (
    select count(*) = 6 and count(distinct sort_order) filter (where sort_order between 0 and 5) = 6
    from public.cluster_items where cluster_id = p_cluster_id
  ) then
    next_status := 'review';
  end if;

  update public.content_cluster_generation set
    plan = coalesce(worker.plan, p_plan), draft_checks = worker.draft_checks, lease_until = null
    where cluster_id = p_cluster_id;
  update public.content_clusters set status = next_status, error_message = left(p_error, 600)
    where id = p_cluster_id;
  return next_status;
end
$$;

revoke all on function public.claim_content_cluster_generation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.checkpoint_content_cluster_generation(uuid, uuid, jsonb, jsonb, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_content_cluster_generation(uuid, uuid) to service_role;
grant execute on function public.checkpoint_content_cluster_generation(uuid, uuid, jsonb, jsonb, jsonb, text, boolean) to service_role;
