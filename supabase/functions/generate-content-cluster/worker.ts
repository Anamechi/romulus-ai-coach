type Row = Record<string, any>;
type Assignment = { question: string; angle: string };
type Shape = { stage: string; type: string; role: string };
type Claim = { status: string; token: string; cluster: Row; plan: Assignment[] | null };
type Input = {
  db: any;
  claim: Claim;
  structure: Shape[];
  planCluster: (context: any) => Promise<Assignment[]>;
  generateArticle: (
    db: any, index: number, stage: string, type: string, role: string,
    assignment: Assignment, others: Assignment[], context: any,
  ) => Promise<Row>;
  norm: (value: string) => string;
  searchTerms: (value: string) => string[];
  clientUrl: string;
  serviceKey: string;
  depth: number;
  singleStep: boolean;
};

async function checked<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export async function claimOrReport(db: any, clusterId: string): Promise<Claim> {
  const token = crypto.randomUUID();
  const claim = await checked<Omit<Claim, 'token'>>(db.rpc('claim_content_cluster_generation', {
    p_cluster_id: clusterId, p_token: token,
  }));
  return { ...claim, token };
}

async function stableDraftId(clusterId: string, slot: number): Promise<string> {
  const data = new TextEncoder().encode('drromulusmba-cluster-item:' + clusterId + ':' + slot);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function relatedPosts(article: Row, posts: Row[], searchTerms: Input['searchTerms']) {
  const terms = new Set(searchTerms(article.title + ' ' + article.speakable_answer));
  return posts.flatMap(post => {
    if (!post.published || post.slug === article.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug)) return [];
    const common = searchTerms(post.title).filter(term => terms.has(term)).length;
    return common >= 2 ? [{ title: post.title, url: '/blog/' + post.slug, common }] : [];
  }).sort((a, b) => b.common - a.common || a.url.localeCompare(b.url))
    .slice(0, 3).map(({ title, url }) => ({ title, url }));
}

function lastError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function continueCluster(input: Input) {
  if (input.depth >= input.structure.length + 1) throw new Error('Continuation reached its stage limit');
  const response = await fetch(input.clientUrl + '/functions/v1/generate-content-cluster', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + input.serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ clusterId: input.claim.cluster.id, depth: input.depth + 1 }),
    signal: AbortSignal.timeout(8000),
  });
  const status = response.status;
  await response.body?.cancel();
  if (status !== 202) throw new Error('Continuation returned HTTP ' + status);
}

export async function runStage(input: Input): Promise<void> {
  const { db, claim, structure, norm, searchTerms } = input;
  const cluster = claim.cluster;
  // Leave headroom within the 120 second lease for citations and a checkpoint.
  const deadline = AbortSignal.timeout(75_000);
  let stage = 'Draft inventory';
  const checkpoint = (payload: Row = {}) => checked<string>(db.rpc('checkpoint_content_cluster_generation', {
    p_cluster_id: cluster.id, p_token: claim.token, ...payload,
  }));

  let status: string;
  try {
    const items = await checked<Row[]>(db.from('cluster_items')
      .select('id,sort_order,title,slug,faqs,status').eq('cluster_id', cluster.id).order('sort_order'));
    const slots = new Map<number, Row>();
    for (const item of items) {
      if (!Number.isInteger(item.sort_order) || !structure[item.sort_order] || slots.has(item.sort_order)) {
        throw new Error('Duplicate or unexpected saved draft slots require editorial review');
      }
      slots.set(item.sort_order, item);
    }
    const slot = structure.findIndex((_, index) => !slots.has(index));
    if (slot === -1) {
      await checkpoint();
      return;
    }

    const [settings, sources, posts, questions] = await Promise.all([
      checked<Row>(db.from('content_settings').select('master_content_prompt,min_word_count,min_internal_links').single()),
      checked<Row[]>(db.from('approved_sources').select('pattern,match_type').eq('status', 'approved')),
      checked<Row[]>(db.from('blog_posts').select('title,slug,published').order('id').limit(1000)),
      checked<Row[]>(db.from('qa_pages').select('question,slug').order('id').limit(1000)),
    ]);
    if (!settings?.master_content_prompt?.trim()) throw new Error('The personal site master prompt is missing');

    const existingTitles = [...items.map(item => item.title), ...posts.map(post => post.title),
      ...questions.map(question => question.question)].filter(Boolean);
    const context = {
      clusterId: cluster.id,
      clusterTopic: cluster.cluster_topic,
      targetAudience: cluster.target_audience,
      primaryKeyword: cluster.primary_keyword,
      language: cluster.language || 'en',
      masterPrompt: settings.master_content_prompt,
      sources,
      existingTitles,
      blockedFaqs: items.flatMap(item => Array.isArray(item.faqs)
        ? item.faqs.map((faq: Row) => faq.question).filter(Boolean) : []),
      signal: deadline,
    };

    if (!claim.plan) {
      stage = 'Cluster plan';
      const plan = await input.planCluster(context);
      // Previously saved drafts define their slot's intent even when no legacy plan exists.
      for (const [index, item] of slots) {
        plan[index] = { question: item.title, angle: 'Already saved. Preserve its editorial intent.' };
      }
      deadline.throwIfAborted();
      status = await checkpoint({ p_plan: plan });
    } else {
      stage = 'Draft slot ' + (slot + 1);
      const shape = structure[slot];
      const plan = claim.plan.map((entry, index) => slots.has(index)
        ? { question: slots.get(index)!.title, angle: entry.angle } : entry);
      const article = await input.generateArticle(db, slot, shape.stage, shape.type, shape.role,
        plan[slot], plan.filter((_, index) => index !== slot), context);
      if (existingTitles.some(title => norm(title) === norm(article.title)) ||
        [...items, ...posts, ...questions].some(row => row.slug === article.slug)) {
        throw new Error('Draft title or slug is already in the personal site inventory');
      }
      const internalLinks = relatedPosts(article, posts, searchTerms);
      const draft = {
        ...article,
        id: await stableDraftId(cluster.id, slot),
        sort_order: slot,
        funnel_stage: shape.stage,
        content_type: shape.type,
        internal_links: internalLinks,
      };
      const checks = {
        word_count: article.content.trim().split(/\s+/).length,
        minimum_word_count: settings.min_word_count,
        meta_title_length: article.meta_title.length,
        meta_description_length: article.meta_description.length,
        linked_citation_count: article.external_citations.length,
        related_published_link_count: internalLinks.length,
        minimum_internal_links: settings.min_internal_links,
        faq_count: article.faqs.length,
      };
      deadline.throwIfAborted();
      status = await checkpoint({ p_draft: draft, p_checks: checks });
    }
  } catch (error) {
    console.error('Cluster stage failed', cluster.id, stage, lastError(error));
    try {
      await checkpoint({ p_error: stage + ': ' + (deadline.aborted ? 'Stage time limit reached' : lastError(error)) });
    } catch (checkpointError) {
      console.error('Unable to save generation failure', cluster.id, lastError(checkpointError));
    }
    return;
  }

  if (status !== 'generating' || input.singleStep) return;
  try {
    await continueCluster(input);
  } catch (error) {
    // If the next request already acquired the lease, this write becomes a no-op.
    try {
      await checkpoint({ p_dispatch_failed: true, p_error: 'Resume dispatch: ' + lastError(error) });
    } catch (checkpointError) {
      console.error('Unable to save dispatch failure', cluster.id, lastError(checkpointError));
    }
  }
}
