// Serves /sitemap-topics.xml from the live Supabase sitemap function so new posts and Q&As
// appear automatically. Falls back to the static file (if any) on error. (Zel 2026-12-06)
export async function onRequestGet(context) {
  const src = 'https://zrokjkfyetixkqhgpfyi.supabase.co/functions/v1/sitemap-topics';
  try {
    const r = await fetch(src, { cf: { cacheTtl: 900, cacheEverything: true } });
    const body = await r.text();
    if (r.ok && body.trimStart().startsWith('<?xml')) {
      return new Response(body, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=900',
          'X-Robots-Tag': 'noindex',
        },
      });
    }
  } catch (e) {}
  if (context.env && context.env.ASSETS) {
    const fallback = await context.env.ASSETS.fetch(context.request);
    if (fallback.ok && (fallback.headers.get('content-type') || '').includes('xml')) return fallback;
  }
  return new Response('Sitemap temporarily unavailable', { status: 503 });
}
