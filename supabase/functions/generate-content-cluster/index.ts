import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

// Gemini (OpenAI-compatible endpoint), same pattern as the ANAMECHI functions,
// with a fallback model if the first is busy. Key: GEMINI_API_KEY. (Zel 2026-12-06)
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
async function aiFetch(_url: string, init: { method?: string; headers?: Record<string, string>; body: string }): Promise<Response> {
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  const base = JSON.parse(init.body);
  let last: Response | null = null;
  for (const model of GEMINI_MODELS) {
    const r = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...base, model }),
    });
    if (r.ok) return r;
    last = r;
    if (![404, 429, 500, 502, 503, 504].includes(r.status)) return r;
  }
  return last as Response;
}


const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const lovableApiKey = (Deno.env.get('GEMINI_API_KEY') ?? '');

// Cluster shape: article 1 is the pillar; 2-6 each answer ONE distinct supporting question (2026-12-06, Zel).
const CLUSTER_STRUCTURE = [
  { stage: 'TOFU', type: 'guide', role: 'pillar' },
  { stage: 'TOFU', type: 'explainer', role: 'supporting' },
  { stage: 'TOFU', type: 'guide', role: 'supporting' },
  { stage: 'MOFU', type: 'comparison', role: 'supporting' },
  { stage: 'MOFU', type: 'explainer', role: 'supporting' },
  { stage: 'BOFU', type: 'decision', role: 'supporting' },
];

const MAX_ATTEMPTS = 3;
const MIN_CONTENT_CHARS = 2000; // same floor as the publish gate
// Author / EEAT block, wording approved by Dr. Deanna 2026-12-06. First mention "Dr. Deanna Romulus", "Dr. Deanna" after; never "Dr. Romulus".
const AUTHOR_BIO = 'Dr. Deanna Romulus, EdD, MBA, is a business strategist and systems architect who helps service-based business owners make revenue predictable. She is a certified AI consultant, has taught business at the college level for more than a decade, and is the author of Systems Before Scale™ and the creator of the DDS Framework™.';
const AUTHOR_LINE = `## About the author\n\n${AUTHOR_BIO}`;

type Ctx = { clusterId: string; clusterTopic: string; targetAudience: string; primaryKeyword: string; language: string; masterPrompt: string; approvedList: string; existingTitles: string[] };
type Assignment = { question: string; angle: string };

function sanitizeJson(raw: string): string {
  return raw
    .replace(/```json\n?/g, '')
    .replace(/```\n?/g, '')
    .trim();
}

function norm(s: string): string {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function callAI(systemPrompt: string, userPrompt: string): Promise<string> {
  const response = await aiFetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${lovableApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!response.ok) {
    const errorText = await response.text();
    const err: any = new Error(`AI API ${response.status}: ${errorText.slice(0, 300)}`);
    err.status = response.status;
    throw err;
  }
  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? '';
}

function baseSystem(ctx: Ctx): string {
  return `You write for DrRomulusMBA (drromulusmba.com), the home of Revenue Architecture: diagnosis and strategy for service-based business owners.
${ctx.masterPrompt}`;
}

// Step 1: plan six DISTINCT questions so the cluster never becomes six rewrites of one keyword.
async function planCluster(ctx: Ctx): Promise<Assignment[]> {
  const sys = baseSystem(ctx) + `

You are planning a content cluster. Respond with ONLY a raw JSON object.`;
  const user = `Topic: ${ctx.clusterTopic}
Audience: ${ctx.targetAudience}
Primary keyword: ${ctx.primaryKeyword}

Plan 6 articles. Article 1 is the PILLAR: the broad question a business owner asks about this topic. Articles 2 to 6 each answer ONE different, specific follow-up question a business owner actually asks. Rules:
- Every question must be clearly different in intent from every other one. No two articles may be rewrites of the same question or the same keyword.
- Do not repeat or closely rephrase any of these existing page titles: ${ctx.existingTitles.slice(0, 60).join(' | ') || 'none'}
- Article 6 helps a reader decide on a next step.

Return ONLY: {"articles":[{"question":"...","angle":"one sentence on what this article covers that the others do not"}, ... 6 items]}`;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const raw = await callAI(sys, user);
      const parsed = JSON.parse(sanitizeJson(raw));
      const items: Assignment[] = (parsed?.articles || []).map((a: any) => ({ question: String(a?.question || '').trim(), angle: String(a?.angle || '').trim() }));
      if (items.length !== 6 || items.some((a) => !a.question)) { console.error(`plan attempt ${attempt}: need 6 questions`); continue; }
      const keys = items.map((a) => norm(a.question));
      const prefixes = keys.map((k) => k.split(' ').slice(0, 6).join(' '));
      const existing = new Set(ctx.existingTitles.map(norm));
      if (new Set(keys).size !== 6 || new Set(prefixes).size !== 6 || keys.some((k) => existing.has(k))) {
        console.error(`plan attempt ${attempt}: duplicate or existing questions`);
        continue;
      }
      return items;
    } catch (e) {
      console.error(`plan attempt ${attempt} error:`, e);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw new Error('Could not plan 6 distinct questions for this cluster');
}

function validateArticle(a: any): string | null {
  if (!a || typeof a !== 'object') return 'not an object';
  const required = ['title', 'slug', 'content', 'speakable_answer', 'meta_title', 'meta_description', 'faqs', 'external_citations'];
  for (const f of required) if (!(f in a)) return `missing ${f}`;
  if (!Array.isArray(a.faqs) || a.faqs.length < 3) return 'need at least 3 FAQs';
  if (!Array.isArray(a.external_citations)) return 'external_citations must be an array';
  if (String(a.content).length < MIN_CONTENT_CHARS) return `content too short (${String(a.content).length} chars)`;
  return null;
}

// Keep only citations on approved_sources; record unknown domains as pending for admin review.
async function filterCitations(supabase: any, citations: any[]): Promise<any[]> {
  const kept: any[] = [];
  for (const c of citations || []) {
    const url = String(c?.url || '');
    if (!c?.title || !c?.source || !/^https?:\/\//i.test(url)) continue;
    const { data: ok } = await supabase.rpc('is_approved_source', { p_url: url });
    if (ok === true) { kept.push(c); continue; }
    const host = (url.match(/^https?:\/\/([^\/:?#]+)/i)?.[1] || '').toLowerCase().replace(/^www\./, '');
    if (host) {
      await supabase.from('approved_sources').insert({ pattern: host, match_type: 'exact', category: 'discovered', status: 'pending', notes: 'Proposed by cluster generator; not approved' }).then(() => {}, () => {});
    }
  }
  return kept;
}

async function generateArticle(
  supabase: any,
  idx: number,
  stage: string,
  type: string,
  role: string,
  assignment: Assignment,
  others: Assignment[],
  ctx: Ctx
): Promise<any> {
  const isPillar = role === 'pillar';
  const length = isPillar ? '1,200 to 1,800 words' : '400 to 800 words';
  const systemPrompt = baseSystem(ctx) + `

TASK FOR THIS ARTICLE (supports the master prompt above; where anything differs, the master prompt wins):
- Audience: ${ctx.targetAudience}
- Topic: ${ctx.clusterTopic}
- Primary keyword: ${ctx.primaryKeyword} (use naturally; do not force it into every heading)
- Funnel stage: ${stage} (${stage === 'TOFU' ? 'Awareness' : stage === 'MOFU' ? 'Consideration' : 'Decision'})
- Content type: ${type}${isPillar ? ' (the cluster pillar)' : ' (a supporting article)'}
- THIS ARTICLE ANSWERS ONE QUESTION: ${assignment.question}
- Its distinct angle: ${assignment.angle}
- Other articles in this cluster answer these questions. Do NOT answer them here; at most mention them in one line: ${others.map((o) => o.question).join(' | ')}
- Language: ${ctx.language === 'en' ? 'English' : ctx.language}
- Length: ${length}
- 3 to 5 FAQ items about THIS article's question only, each answer 60 to 100 words, none repeating another article's question
- 2 to 5 citations, ONLY from these approved sources: ${ctx.approvedList}. Forbes: staff-written articles only, never Forbes Councils or contributor-network pieces. Never Wikipedia. If you cannot name a real page on an approved source, cite fewer and soften the claim instead.
- End the content with the one call to action the master prompt describes. Do not write an author section; it is added for you.
- Name her "Dr. Deanna Romulus" on first mention and "Dr. Deanna" after that. Never write "Dr. Romulus".
- Never use the word "free" anywhere (her standing rule). Say "the DDS Scorecard", never "the free DDS Scorecard".

ANTI-HALLUCINATION RULES (strict):
- NEVER fabricate statistics, studies, quotes, or data points
- NEVER invent author names, publication dates, or page titles
- Every citation URL must be a real page on an approved source
- NO income guarantees, NO legal, tax, financial, retirement, investment or insurance advice, NO client names

CRITICAL: Respond with ONLY a raw JSON object. No markdown fences, no prose. Start with { end with }.`;

  const userPrompt = `Write article ${idx + 1} of 6. Question: ${assignment.question}

Return ONLY this JSON shape:
{
  "title": "H1 (max 70 chars), different from every other article title",
  "slug": "url-friendly-slug",
  "content": "Markdown article, ${length}, ## question headings, answer first, ending with the call to action.",
  "speakable_answer": "40 to 60 word plain-English answer",
  "meta_title": "SEO title under 60 chars",
  "meta_description": "SEO description under 160 chars",
  "faqs": [ {"question": "...?", "answer": "60 to 100 word answer"} ],
  "external_citations": [ {"title": "Real page title", "url": "https://approved-source/path", "source": "Publisher name"} ]
}`;

  let lastErr = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const raw = await callAI(systemPrompt, userPrompt);
      let parsed: any;
      try {
        parsed = JSON.parse(sanitizeJson(raw));
      } catch {
        lastErr = 'JSON parse failed';
        console.error(`[${stage} #${idx + 1}] attempt ${attempt} JSON parse failed`);
        continue;
      }
      const err = validateArticle(parsed);
      if (err) {
        lastErr = err;
        console.error(`[${stage} #${idx + 1}] attempt ${attempt} validation: ${err}`);
        continue;
      }
      parsed.external_citations = await filterCitations(supabase, parsed.external_citations);
      if (parsed.external_citations.length < 2) {
        lastErr = 'fewer than 2 citations on approved_sources';
        console.error(`[${stage} #${idx + 1}] attempt ${attempt}: ${lastErr}`);
        continue;
      }
      parsed.content = String(parsed.content).replace(/\bDr\.? Romulus\b(?!\s*MBA)/g, 'Dr. Deanna');
      // Her rule: never "free" in public copy. Strip the giveaway word before an offer noun; the publish gate holds anything left. (Zel 2026-12-06)
      const stripFree = (t: any) => String(t ?? '').replace(/\bfree\s+(?=(?:DDS\s+)?(?:scorecard|assessment|guide|checklist|call|consultation|course|lesson|community|download|resource|training|webinar|session|audit|template|tool)s?\b)/gi, '');
      parsed.content = stripFree(parsed.content);
      parsed.speakable_answer = stripFree(parsed.speakable_answer);
      parsed.meta_title = stripFree(parsed.meta_title);
      parsed.meta_description = stripFree(parsed.meta_description);
      parsed.faqs = (parsed.faqs || []).map((f: any) => ({ ...f, question: stripFree(f?.question), answer: stripFree(f?.answer) }));
      if (!String(parsed.content).includes(AUTHOR_BIO)) {
        parsed.content = String(parsed.content).trimEnd() + `\n\n${AUTHOR_LINE}`;
      }
      return parsed;
    } catch (e: any) {
      lastErr = e?.message || String(e);
      console.error(`[${stage} #${idx + 1}] attempt ${attempt} error:`, lastErr);
      await new Promise((r) => setTimeout(r, (e?.status === 429 || e?.status === 402 ? 2000 : 1500) * attempt));
    }
  }

  throw new Error(`Failed to generate ${stage} article #${idx + 1} after ${MAX_ATTEMPTS} attempts (${lastErr})`);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  // Admin-only lock (2026-12-06, Zel): only a signed-in admin may run this function.
  const __denied = await requireAdmin(req);
  if (__denied) return __denied;

  let clusterId: string | undefined;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const body = await req.json();
    clusterId = body.clusterId;
    const { clusterTopic, targetAudience, primaryKeyword, language } = body;
    console.log('Cluster generation start:', { clusterId, clusterTopic });

    await supabase.from('content_clusters').update({ status: 'generating', error_message: null }).eq('id', clusterId);

    const { data: settings } = await supabase.from('content_settings').select('*').single();
    const { data: approvedRows } = await supabase.from('approved_sources').select('pattern, match_type, notes').eq('status', 'approved');
    const approvedList = (approvedRows || []).map((r: any) => r.match_type === 'suffix' ? `any ${r.pattern} site` : r.pattern).join(', ');
    const { data: existingPosts } = await supabase.from('blog_posts').select('title').limit(200);
    const { data: existingQa } = await supabase.from('qa_pages').select('question').limit(200);
    const ctx: Ctx = {
      clusterId: clusterId!,
      clusterTopic,
      targetAudience,
      primaryKeyword,
      language,
      masterPrompt: settings?.master_content_prompt || '',
      approvedList,
      existingTitles: [...(existingPosts || []).map((p: any) => p.title), ...(existingQa || []).map((q: any) => q.question)].filter(Boolean),
    };

    // Clean any prior partial items for this cluster (idempotent regeneration)
    await supabase.from('cluster_items').delete().eq('cluster_id', clusterId);

    // Run generation in the background to avoid 150s edge timeout.
    // Client polls content_clusters.status for completion.
    const work = (async () => {
      const generated: any[] = [];
      const failures: string[] = [];

      let plan: Assignment[];
      try {
        plan = await planCluster(ctx);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await supabase.from('content_clusters').update({ status: 'failed', error_message: msg }).eq('id', clusterId);
        return;
      }

      for (let i = 0; i < CLUSTER_STRUCTURE.length; i++) {
        const { stage, type, role } = CLUSTER_STRUCTURE[i];
        try {
          const article = await generateArticle(supabase, i, stage, type, role, plan[i], plan.filter((_, k) => k !== i), ctx);
          const { data: inserted, error: insertError } = await supabase
            .from('cluster_items')
            .insert({
              cluster_id: clusterId,
              funnel_stage: stage,
              content_type: type,
              title: article.title,
              slug: article.slug,
              content: article.content,
              speakable_answer: article.speakable_answer,
              meta_title: article.meta_title,
              meta_description: article.meta_description,
              faqs: article.faqs,
              internal_links: [],
              external_citations: article.external_citations,
              status: 'draft',
              sort_order: i,
            })
            .select()
            .single();
          if (insertError) throw insertError;
          generated.push(inserted);
          console.log(`✓ ${stage} #${i + 1}: ${article.title}`);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error(`✗ ${stage} #${i + 1}: ${msg}`);
          failures.push(`${stage} #${i + 1}: ${msg}`);
        }
      }

      if (generated.length === CLUSTER_STRUCTURE.length) {
        await supabase.from('content_clusters').update({ status: 'review', error_message: null }).eq('id', clusterId);
      } else {
        await supabase
          .from('content_clusters')
          .update({
            status: 'failed',
            error_message: `Only ${generated.length}/6 articles generated. Failures: ${failures.join(' | ')}`,
          })
          .eq('id', clusterId);
      }
    })();

    // @ts-ignore EdgeRuntime is available in Supabase edge runtime
    if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) {
      // @ts-ignore
      EdgeRuntime.waitUntil(work);
    } else {
      work.catch((e) => console.error('background work error', e));
    }

    return new Response(
      JSON.stringify({ success: true, status: 'generating', clusterId, message: 'Generation started in background. Poll cluster status for completion.' }),
      { status: 202, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Cluster generation fatal:', error);
    const msg = error instanceof Error ? error.message : 'Unknown error';
    if (clusterId) {
      await supabase.from('content_clusters').update({ status: 'failed', error_message: msg }).eq('id', clusterId).then(() => {});
    }
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

// ---- Admin-only lock (added 2026-12-06, Zel) ----
async function requireAdmin(req: Request): Promise<Response | null> {
  const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
  const deny = (status: number, msg: string) => new Response(JSON.stringify({ error: msg }), { status, headers });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return deny(401, "Admin sign-in required");
  const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: userData, error: userErr } = await svc.auth.getUser(token);
  const user = userData?.user;
  if (userErr || !user) return deny(401, "Admin sign-in required");
  const { data: isAdmin, error: roleErr } = await svc.rpc("has_role", { _user_id: user.id, _role: "admin" });
  if (roleErr || isAdmin !== true) return deny(403, "Admins only");
  return null;
}
