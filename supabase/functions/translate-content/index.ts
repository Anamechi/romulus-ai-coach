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

const LANGUAGE_NAMES: Record<string, string> = {
  es: 'Spanish',
  fr: 'French',
  pt: 'Portuguese',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  // Admin-only lock (2026-12-06, Zel): only a signed-in admin may run this function.
  const __denied = await requireAdmin(req);
  if (__denied) return __denied;

  try {
    const { sourceId, sourceType, targetLanguage } = await req.json();
    console.log('Translating:', { sourceId, sourceType, targetLanguage });

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const languageName = LANGUAGE_NAMES[targetLanguage] || targetLanguage;

    // Fetch source content
    let sourceContent: any;
    if (sourceType === 'blog_post') {
      const { data, error } = await supabase.from('blog_posts').select('*').eq('id', sourceId).single();
      if (error) throw error;
      sourceContent = { title: data.title, content: data.content, excerpt: data.excerpt, slug: data.slug, meta_title: data.meta_title, meta_description: data.meta_description, speakable_summary: data.speakable_summary };
    } else if (sourceType === 'qa_page') {
      const { data, error } = await supabase.from('qa_pages').select('*').eq('id', sourceId).single();
      if (error) throw error;
      sourceContent = { title: data.question, content: data.answer, slug: data.slug, meta_title: data.meta_title, meta_description: data.meta_description, speakable_summary: data.speakable_answer };
    } else if (sourceType === 'faq') {
      const { data, error } = await supabase.from('faqs').select('*').eq('id', sourceId).single();
      if (error) throw error;
      sourceContent = { title: data.question, content: data.answer, slug: data.slug, speakable_summary: data.speakable_answer };
    } else {
      throw new Error(`Unknown source type: ${sourceType}`);
    }

    // Fetch master prompt
    const { data: settings } = await supabase.from('content_settings').select('master_content_prompt').single();
    const masterPrompt = settings?.master_content_prompt || '';

    const systemPrompt = `You are a professional translator. Translate the following content to ${languageName}.
${masterPrompt}

Rules:
- Preserve all markdown formatting exactly
- Preserve all URLs and links unchanged
- Translate naturally, not literally
- Maintain professional business tone
- Keep technical terms when no standard translation exists
- Preserve the speakable summary at 40-60 words

CRITICAL: Respond with ONLY valid JSON. No markdown code blocks.`;

    const userPrompt = `Translate this content to ${languageName}:

${JSON.stringify(sourceContent, null, 2)}

Return JSON with these fields:
{
  "title": "translated title",
  "slug": "translated-slug-in-${targetLanguage}",
  "content": "translated content with markdown preserved",
  "excerpt": "translated excerpt",
  "meta_title": "translated meta title (max 60 chars)",
  "meta_description": "translated meta description (max 160 chars)",
  "speakable_summary": "translated speakable summary (40-60 words)"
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
    let cleanContent = rawContent.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    
    // Try to extract JSON object from the content
    let translated;
    try {
      translated = JSON.parse(cleanContent);
    } catch {
      // Try to find JSON object boundaries
      const startIdx = cleanContent.indexOf('{');
      const endIdx = cleanContent.lastIndexOf('}');
      if (startIdx !== -1 && endIdx > startIdx) {
        try {
          translated = JSON.parse(cleanContent.slice(startIdx, endIdx + 1));
        } catch (e2) {
          console.error('JSON repair failed, raw length:', cleanContent.length);
          console.error('Content start:', cleanContent.substring(0, 200));
          console.error('Content end:', cleanContent.substring(cleanContent.length - 200));
          throw new Error('Failed to parse translation response - content may have been truncated');
        }
      } else {
        throw new Error('No JSON object found in translation response');
      }
    }

    // Determine group_id from cluster
    let groupId = null;
    if (sourceType === 'blog_post') {
      const { data: clusterItem } = await supabase
        .from('cluster_items')
        .select('cluster_id')
        .eq('published_content_id', sourceId)
        .maybeSingle();
      groupId = clusterItem?.cluster_id || null;
    }

    const canonicalUrl = `https://drromulusmba.com/${targetLanguage}/${sourceType === 'blog_post' ? 'blog' : sourceType === 'qa_page' ? 'qa' : 'faq'}/${translated.slug}`;

    // Upsert translation
    const { data: insertedTranslation, error: insertError } = await supabase
      .from('content_translations')
      .upsert({
        source_id: sourceId,
        source_type: sourceType,
        language: targetLanguage,
        group_id: groupId,
        title: translated.title,
        slug: translated.slug,
        content: translated.content,
        excerpt: translated.excerpt || null,
        meta_title: translated.meta_title,
        meta_description: translated.meta_description,
        speakable_summary: translated.speakable_summary,
        hreflang_tag: targetLanguage,
        canonical_url: canonicalUrl,
        status: 'draft',
      }, { onConflict: 'source_id,source_type,language' })
      .select()
      .single();

    if (insertError) throw insertError;

    console.log('Translation complete:', translated.title);

    return new Response(
      JSON.stringify({ success: true, translation: insertedTranslation }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Translation error:', error);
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
