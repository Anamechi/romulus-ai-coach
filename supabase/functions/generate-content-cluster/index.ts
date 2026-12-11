import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { attachCitations, citationUrl, draftMetadata, norm, overlapsQuestion, quantitativeDetails, searchTerms, verifiedCitations } from "./editorial.ts";
import { claimOrReport, runStage } from "./worker.ts";

// Gemini (OpenAI-compatible endpoint), same pattern as the ANAMECHI functions,
// with a fallback model if the first is busy. Key: GEMINI_API_KEY. (Zel 2026-12-06)
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
async function aiFetch(messages: Array<{role: string; content: string}>, signal: AbortSignal): Promise<Response> {
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  let last: Response | null = null;
  for (const model of GEMINI_MODELS) {
    const r = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, model }),
      signal,
    });
    await last?.body?.cancel();
    if (r.ok) return r;
    last = r;
    if (![404, 429, 500, 502, 503, 504].includes(r.status)) return r;
  }
  return last as Response;
}


declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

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

type Ctx = {
  clusterId: string;
  clusterTopic: string;
  targetAudience: string;
  primaryKeyword: string;
  language: string;
  masterPrompt: string;
  sources: Array<{ pattern: string; match_type: string }>;
  existingTitles: string[];
  blockedFaqs: string[];
  signal: AbortSignal;
};
type Assignment = { question: string; angle: string };

function sanitizeJson(raw: string): string {
  return raw
    .replace(/```json\n?/g, '')
    .replace(/```\n?/g, '')
    .trim();
}

async function callAI(systemPrompt: string, userPrompt: string, signal: AbortSignal): Promise<string> {
  const response = await aiFetch([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ], AbortSignal.any([signal, AbortSignal.timeout(35_000)]));
  if (!response.ok) {
    await response.body?.cancel();
    const err: any = new Error('Gemini request returned HTTP ' + response.status);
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
    ctx.signal.throwIfAborted();
    try {
      const raw = await callAI(sys, user, ctx.signal);
      const parsed = JSON.parse(sanitizeJson(raw));
      const items: Assignment[] = (parsed?.articles || []).map((a: any) => ({ question: String(a?.question || '').trim(), angle: String(a?.angle || '').trim() }));
      if (items.length !== 6 || items.some((a) => !a.question || !a.angle)) { console.error(`plan attempt ${attempt}: need 6 questions`); continue; }
      const keys = items.map((a) => norm(a.question));
      const prefixes = keys.map((k) => k.split(' ').slice(0, 6).join(' '));
      const existing = new Set(ctx.existingTitles.map(norm));
      const overlapping = items.some((item, index) =>
        items.slice(0, index).some(other => overlapsQuestion(item.question, other.question)));
      if (new Set(keys).size !== 6 || new Set(prefixes).size !== 6 || overlapping || keys.some((k) => existing.has(k))) {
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
  const required = ['title', 'slug', 'content', 'speakable_answer'];
  for (const field of required) {
    if (typeof a[field] !== 'string' || !a[field].trim()) return 'Missing ' + field;
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug) || a.slug.length > 100) return 'invalid slug';
  if (!Array.isArray(a.faqs) || a.faqs.length < 3 || a.faqs.length > 5) return 'need 3 to 5 FAQs';
  if (a.faqs.some((faq: any) => typeof faq?.question !== 'string' || !faq.question.trim() ||
    typeof faq?.answer !== 'string' || !faq.answer.trim())) return 'incomplete FAQ';
  if (!Array.isArray(a.external_citations)) return 'external_citations must be an array';
  if (String(a.content).length < MIN_CONTENT_CHARS) return `content too short (${String(a.content).length} chars)`;
  return null;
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
- Never use these FAQ questions or their paraphrases: ${ctx.blockedFaqs.slice(0, 30).join(" | ") || "none"}
- 3 to 5 FAQ items about THIS article's question only, each answer 60 to 100 words, none repeating another article's question
- 2 to 5 citations, ONLY from these approved sources: ${ctx.sources.filter(source => source.pattern !== 'forbes.com').map(source => source.pattern).join(", ")}. Never Wikipedia. If you cannot name a real page on an approved source, cite fewer and soften the claim instead.
- End the content with the one call to action the master prompt describes. Do not write an author section; it is added for you.
- Name her "Dr. Deanna Romulus" on first mention and "Dr. Deanna" after that. Never write "Dr. Romulus".
- Never use the word "free" anywhere (her standing rule). Say "the DDS Scorecard", never "the free DDS Scorecard".

ANTI-HALLUCINATION RULES (strict):
- NEVER fabricate statistics, studies, quotes, or data points
- NEVER invent author names, publication dates, or page titles
- Every citation URL must be a direct HTTPS article on an approved source. Avoid redirects, homepages, Forbes, search pages, and citation URLs in the body.
- Attach each citation to one exact, complete sentence copied from the article or FAQ answer. Use only facts supported on that page.
- If you lack a directly relevant source, use practical guidance without statistics or unsupported performance claims. Keep the opening paragraph a plain answer to the assigned question.
- Use only the master prompt's approved URLs for offers. Keep the title and speakable answer clear of quantitative claims.
- NO income guarantees, NO legal, tax, financial, retirement, investment or insurance advice, NO client names

CRITICAL: Respond with ONLY a raw JSON object. No markdown fences, no prose. Start with { end with }.`;

  const userPrompt = `Write article ${idx + 1} of 6. Question: ${assignment.question}

Return ONLY this JSON shape:
{
  "title": "H1 (max 70 chars), different from every other article title",
  "slug": "url-friendly-slug",
  "content": "Markdown article, ${length}, ## question headings, answer first, ending with the call to action.",
  "speakable_answer": "40 to 60 word plain-English answer",
  "faqs": [ {"question": "...?", "answer": "60 to 100 word answer"} ],
  "external_citations": [ {"title": "Real page title", "url": "https://approved-source/path", "source": "Publisher name", "claim": "Exact supporting sentence copied from the article or FAQ answer."} ]
}`;

  let lastErr = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    ctx.signal.throwIfAborted();
    try {
      const raw = await callAI(systemPrompt, userPrompt, ctx.signal);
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
      parsed.content = String(parsed.content).replace(/\bDr\.? Romulus\b(?!\s*MBA)/g, 'Dr. Deanna');
      // Her rule: never "free" in public copy. Strip the giveaway word before an offer noun; the publish gate holds anything left. (Zel 2026-12-06)
      const stripFree = (t: any) => String(t ?? '').replace(/\bfree\s+(?=(?:DDS\s+)?(?:scorecard|assessment|guide|checklist|call|consultation|course|lesson|community|download|resource|training|webinar|session|audit|template|tool)s?\b)/gi, '');
      parsed.title = stripFree(parsed.title);
      parsed.content = stripFree(parsed.content);
      const approvedOfferUrls = new Set(ctx.masterPrompt.match(/https?:\/\/[^\s<>")\]]+/g) || []);
      const filterLinks = (value: string) => value.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (match, label, url) => approvedOfferUrls.has(url) ? match : label);
      parsed.content = filterLinks(parsed.content);
      parsed.speakable_answer = stripFree(parsed.speakable_answer);
      parsed.faqs = (parsed.faqs || []).map((f: any) => ({ ...f, question: stripFree(f?.question), answer: filterLinks(stripFree(f?.answer)) }));
      const faqQuestions = parsed.faqs.map((faq: { question: string }) => faq.question);
      const blocked = [...ctx.blockedFaqs, ...others.map(other => other.question), assignment.question, parsed.title];
      if (faqQuestions.some((question: string, index: number) =>
        [...blocked, ...faqQuestions.slice(0, index)].some(other => overlapsQuestion(question, other)))) {
        lastErr = 'FAQ repeats an article question or a saved FAQ';
        continue;
      }
      const citeableText = [parsed.content, ...parsed.faqs.map((faq: { answer: string }) => faq.answer)].join('\n');
      parsed.external_citations = await verifiedCitations(
        parsed.external_citations, citeableText, ctx.sources,
        async (url) => {
          const { data, error } = await supabase.rpc('is_approved_source', { p_url: url });
          if (error) throw error;
          return data === true && citationUrl(url, ctx.sources) !== null;
        },
      );
      const claims = new Set(parsed.external_citations.map((citation: { claim: string }) => citation.claim.trim()));
      const unverifiedFigure = citeableText.split(/\n+|(?<=[.!?])\s+/).some(sentence =>
        quantitativeDetails(sentence).length > 0 && !claims.has(sentence.trim()));
      if (unverifiedFigure || quantitativeDetails(parsed.title + ' ' + parsed.speakable_answer).length > 0) {
        lastErr = 'Quantitative claim lacks source evidence';
        continue;
      }
      const metadata = draftMetadata(parsed.title, parsed.content);
      parsed.meta_title = metadata.title;
      parsed.meta_description = metadata.description;
      parsed.content = attachCitations(parsed.content, parsed.external_citations);
      parsed.faqs = parsed.faqs.map((faq: { question: string; answer: string }) => ({
        ...faq, answer: attachCitations(faq.answer, parsed.external_citations),
      }));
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

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  global: { fetch: (input, init) => fetch(input, {
    ...init, signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(8_000)])
      : AbortSignal.timeout(8_000),
  }) },
});
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: object, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const serviceRequest = Boolean(supabaseServiceKey) && token === supabaseServiceKey;
  if (!serviceRequest) {
    const denied = await requireAdmin(req);
    if (denied) return denied;
  }

  let body: { clusterId?: string; depth?: number; singleStep?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Expected JSON' }, 400);
  }
  if (typeof body?.clusterId !== 'string' || !uuidPattern.test(body.clusterId)) {
    return json({ error: 'A valid clusterId is required' }, 400);
  }
  const clusterId = body.clusterId;
  const depth = serviceRequest ? body.depth ?? 0 : 0;
  const singleStep = serviceRequest && body.singleStep === true;
  if (!Number.isInteger(depth) || depth < 0 || depth > CLUSTER_STRUCTURE.length + 1) {
    return json({ error: 'Invalid continuation depth' }, 400);
  }
  try {
    const claim = await claimOrReport(supabase, clusterId);
    if (claim.status === 'missing') return json({ error: 'Cluster not found' }, 404);
    if (claim.status !== 'claimed') return json({ success: true, status: claim.status, clusterId }, 202);
    EdgeRuntime.waitUntil(runStage({
      db: supabase, claim, structure: CLUSTER_STRUCTURE, planCluster, generateArticle,
      norm, searchTerms, clientUrl: supabaseUrl, serviceKey: supabaseServiceKey, depth, singleStep,
    }));
    return json({ success: true, status: 'generating', clusterId }, 202);
  } catch (error) {
    console.error('Unable to claim cluster generation', error);
    return json({ error: 'Could not start cluster generation' }, 500);
  }
});

// ---- Admin-only lock (added 2026-12-06, Zel) ----
async function requireAdmin(req: Request): Promise<Response | null> {
  const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
  const deny = (status: number, msg: string) => new Response(JSON.stringify({ error: msg }), { status, headers });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return deny(401, "Admin sign-in required");
  const svc = supabase;
  const { data: userData, error: userErr } = await svc.auth.getUser(token);
  const user = userData?.user;
  if (userErr || !user) return deny(401, "Admin sign-in required");
  const { data: isAdmin, error: roleErr } = await svc.rpc("has_role", { _user_id: user.id, _role: "admin" });
  if (roleErr || isAdmin !== true) return deny(403, "Admins only");
  return null;
}
