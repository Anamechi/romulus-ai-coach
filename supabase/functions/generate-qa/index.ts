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

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  // Admin-only lock (2026-12-06, Zel): only a signed-in admin may run this function.
  const __denied = await requireAdmin(req);
  if (__denied) return __denied;

  try {
    const { contentId, contentType } = await req.json();
    console.log('Generating QAs for:', { contentId, contentType });

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch content
    let title = '';
    let content = '';
    let topicId: string | null = null;

    if (contentType === 'blog_post') {
      const { data, error } = await supabase.from('blog_posts').select('title, content, topic_id').eq('id', contentId).single();
      if (error) throw error;
      title = data.title;
      content = data.content || '';
      topicId = data.topic_id;
    } else if (contentType === 'qa_page') {
      const { data, error } = await supabase.from('qa_pages').select('question, answer, topic_id').eq('id', contentId).single();
      if (error) throw error;
      title = data.question;
      content = data.answer;
      topicId = data.topic_id;
    }

    // Fetch master prompt
    const { data: settings } = await supabase.from('content_settings').select('master_content_prompt').single();
    const masterPrompt = settings?.master_content_prompt || '';

    const systemPrompt = `You are an SEO and AEO expert for DrRomulusMBA (drromulusmba.com), the home of Revenue Architecture: diagnosis and strategy for service-based business owners.
${masterPrompt}

Generate 4 contextual Q&A pairs based on the article content below. Each Q&A must:
- Be directly relevant to the article topic
- Have answers of 80-120 words
- Be suitable for FAQ schema markup
- Be written in professional, authoritative tone
- Include actionable insights
- NOT fabricate statistics or make income guarantees

CRITICAL: Respond with ONLY valid JSON. No markdown code blocks.`;

    const userPrompt = `Article Title: ${title}

Article Content (first 2000 chars):
${content.substring(0, 2000)}

Generate 4 Q&A pairs. Return JSON:
{
  "qa_pairs": [
    {
      "question": "Clear, specific question",
      "answer": "Detailed 80-120 word answer with actionable advice",
      "slug": "url-friendly-slug"
    }
  ]
}`;

    const response = await aiFetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${lovableApiKey}`,
        'Content-Type': 'application/json',
      },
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
      throw new Error(`AI API error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const rawContent = data.choices[0].message.content;
    const cleanContent = rawContent.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const parsed = JSON.parse(cleanContent);

    // Get default author
    const { data: defaultAuthor } = await supabase
      .from('authors')
      .select('id')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    // Insert QA pages
    const insertedQAs = [];
    for (const qa of parsed.qa_pairs) {
      const { data: inserted, error } = await supabase
        .from('qa_pages')
        .insert({
          question: qa.question,
          answer: qa.answer,
          slug: qa.slug,
          topic_id: topicId,
          author_id: defaultAuthor?.id || null,
          speakable_answer: qa.answer.substring(0, 300),
          status: 'draft',
        })
        .select()
        .single();

      if (error) {
        console.error('Insert QA error:', error);
        continue;
      }
      insertedQAs.push(inserted);
    }

    console.log(`Generated ${insertedQAs.length} QA pages`);

    return new Response(
      JSON.stringify({ success: true, generated: insertedQAs.length, qa_pages: insertedQAs }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('QA generation error:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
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
