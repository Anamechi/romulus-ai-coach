import assert from 'node:assert/strict';
import { attachCitations, citationUrl, draftMetadata, norm, overlapsQuestion, searchTerms, verifiedCitations } from '../supabase/functions/generate-content-cluster/editorial.ts';
import { claimOrReport, runStage } from '../supabase/functions/generate-content-cluster/worker.ts';

const sources = [{ pattern: 'hbr.org', match_type: 'exact' }, { pattern: '.gov', match_type: 'suffix' }];
assert.equal(citationUrl('http://hbr.org/article', sources), null);
assert.equal(citationUrl('https://hbr.org/?source=article', sources), null);
assert.equal(citationUrl('https://hbr.org.unapproved.com/article', sources), null);
assert.equal(citationUrl('https://127.0.0.1/article', sources), null);
assert.equal(citationUrl('https://unvetted.example.gov/article', sources), null);
assert.equal(citationUrl('https://www.sba.gov/article#note', sources).href, 'https://www.sba.gov/article');
assert.equal(citationUrl('https://hbr.org/article?utm_campaign=test', sources).href, 'https://hbr.org/article');
assert(overlapsQuestion('How do owners review recurring revenue?', 'How do owners review their recurring revenue?'));

const evidenceClaim = 'Review recurring revenue every month to identify cash flow gaps.';
const proposals = ['direct', 'redirect', 'missing', 'unrelated'].map(path => ({
  source: 'Approved source', title: 'Proposed title', url: 'https://hbr.org/' + path, claim: evidenceClaim,
}));
let nextStageRequests = [];
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith('https://edge.test/')) {
    nextStageRequests.push(JSON.parse(options.body));
    assert.equal(options.headers.Authorization, 'Bearer local-fixture');
    return new Response(null, { status: 202 });
  }
  assert.equal(options.redirect, 'manual');
  const path = new URL(url).pathname;
  if (path === '/redirect') return new Response(null, { status: 301, headers: { location: 'https://hbr.org/direct' } });
  if (path === '/missing') return new Response(null, { status: 404 });
  const sourceText = path === '/direct' ? evidenceClaim : 'Unrelated gardening advice.';
  return new Response('<title>Verified title</title><body><main>' + sourceText + '</main></body>', {
    headers: { 'content-type': 'text/html' },
  });
};
const verified = await verifiedCitations(proposals, evidenceClaim, sources, async () => true);
assert.deepEqual(verified.map(item => [item.url, item.title, item.claim]), [
  ['https://hbr.org/direct', 'Verified title', evidenceClaim],
]);
assert.equal(attachCitations(evidenceClaim, verified), evidenceClaim + ' [Source](<https://hbr.org/direct>)');
assert.deepEqual(await verifiedCitations(proposals, 'Different article wording.', sources, async () => true), []);
assert.deepEqual(draftMetadata('A clear title', '## Heading\n\n' + evidenceClaim),
  { title: 'A clear title', description: evidenceClaim });

const cluster = {
  id: '10000000-0000-4000-8000-000000000001',
  cluster_topic: 'Fixture topic', primary_keyword: 'fixture', target_audience: 'service business owners',
};
const saved = [
  { id: 'edited', sort_order: 0, title: 'Editor revised pillar', slug: 'editor-revised', status: 'approved', faqs: [] },
  { id: 'rejected', sort_order: 2, title: 'Rejected editor copy', slug: 'editor-rejected', status: 'discarded', faqs: [] },
  { id: 'published', sort_order: 4, title: 'Previously published copy', slug: 'already-published', status: 'published', faqs: [] },
];
const slots = saved.slice();
const originalSaved = structuredClone(saved);
const state = { plan: null, activeToken: null, checks: {}, dispatchError: null };
const settings = { master_content_prompt: 'Personal brand test', min_word_count: 300, min_internal_links: 1 };
const db = {
  async rpc(name, payload) {
    if (name === 'claim_content_cluster_generation') {
      if (state.activeToken) return { data: { status: 'busy' } };
      if (slots.length === 6) return { data: { status: 'review' } };
      state.activeToken = payload.p_token;
      return { data: { status: 'claimed', cluster, plan: state.plan } };
    }
    assert.equal(name, 'checkpoint_content_cluster_generation');
    if (payload.p_dispatch_failed) {
      state.dispatchError = payload.p_error;
      return { data: 'failed' };
    }
    if (state.activeToken !== payload.p_token) return { data: 'stale' };
    state.activeToken = null;
    if (payload.p_error) return { data: 'failed' };
    if (payload.p_plan) state.plan ||= payload.p_plan;
    if (payload.p_draft) {
      const { sort_order } = payload.p_draft;
      assert(!slots.some(item => item.sort_order === sort_order));
      slots.push({ ...payload.p_draft, status: 'draft' });
      state.checks[sort_order] = payload.p_checks;
    }
    return { data: slots.length === 6 ? 'review' : 'generating' };
  },
  from(table) {
    const tables = {
      cluster_items: slots, approved_sources: sources, content_settings: settings, qa_pages: [],
      blog_posts: [{ title: 'Recurring revenue review', slug: 'recurring-revenue-review', published: true }],
    };
    const result = { data: tables[table] };
    assert.notEqual(result.data, undefined);
    return { select() { return this; }, eq() { return this; }, order() { return this; },
      limit() { return Promise.resolve(result); }, single() { return Promise.resolve(result); },
      then(resolve) { return Promise.resolve(result).then(resolve); } };
  },
};
const structure = Array.from({ length: 6 }, () => ({ stage: 'TOFU', type: 'guide', role: 'supporting' }));
const generated = [];
let plans = 0;
const base = {
  db, structure, norm, searchTerms, depth: 0, singleStep: true, clientUrl: 'https://edge.test',
  serviceKey: 'local-fixture',
  async planCluster(context) {
    assert.equal(context.masterPrompt, settings.master_content_prompt);
    plans += 1;
    return structure.map((_, index) => ({ question: 'Independent question ' + index, angle: 'Angle' }));
  },
  async generateArticle(_db, slot, _stage, _type, _role, assignment, others) {
    generated.push(slot);
    assert.equal(assignment.question, 'Independent question ' + slot);
    assert(others.some(item => item.question === 'Editor revised pillar'));
    return { title: 'Recurring revenue review part ' + slot, slug: 'new-draft-' + slot, content: evidenceClaim,
      speakable_answer: evidenceClaim, meta_title: 'A title', meta_description: evidenceClaim,
      external_citations: verified, faqs: [{}, {}, {}] };
  },
};

let claim = await claimOrReport(db, cluster.id);
assert.equal((await claimOrReport(db, cluster.id)).status, 'busy');
await runStage({ ...base, claim });
assert.equal(plans, 1);
assert.deepEqual(generated, []);
assert.equal(state.plan[0].question, 'Editor revised pillar');

claim = await claimOrReport(db, cluster.id);
await runStage({ ...base, claim, singleStep: false });
assert.deepEqual(nextStageRequests, [{ clusterId: cluster.id, depth: 1 }]);
assert.deepEqual(generated, [1]);
for (const depth of [1, 2]) {
  claim = await claimOrReport(db, cluster.id);
  await runStage({ ...base, claim, depth, singleStep: false });
}
assert.deepEqual(generated, [1, 3, 5]);
assert.equal(plans, 1);
assert.deepEqual(slots.slice(0, saved.length), originalSaved);
assert.equal(new Set(slots.map(item => item.id)).size, 6);
assert.equal(slots.filter(item => item.status === 'draft').length, 3);
assert.equal(state.checks[1].linked_citation_count, 1);
assert.equal(state.checks[1].related_published_link_count, 1);
assert.equal((await claimOrReport(db, cluster.id)).status, 'review');
console.log('Worker, continuation, editor draft preservation, citations and measured metadata checks passed.');
