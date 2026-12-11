// Per-page head for link previews (Facebook, LinkedIn, X do not run JavaScript).
// The SPA serves one index.html for every route, so without this the raw HTML of
// /about and /programs carried the home page title, description, canonical and og:url.
// Only the paths listed below are rewritten; every other request passes through untouched.
// og:image is left as is. Keep these strings in sync with the SEOHead props on each page.
// (Zel 2026-12-11)

const BASE = 'https://drromulusmba.com';

const PAGES = {
  '/about': {
    title: 'About Dr. Deanna Romulus, EdD, MBA | Business Strategist & Educator',
    description:
      'Dr. Deanna Romulus, EdD, MBA, is a business strategist and systems architect for service-based business owners who want revenue they can predict.',
  },
  '/programs': {
    title: 'How I Work | Dr. Romulus MBA',
    description:
      'Every engagement starts with diagnosis. See how Dr. Deanna Romulus works with service-based business owners to make revenue predictable.',
  },
};

class SetContent {
  constructor(value) { this.value = value; }
  element(el) { el.setAttribute('content', this.value); }
}
class SetHref {
  constructor(value) { this.value = value; }
  element(el) { el.setAttribute('href', this.value); }
}
class SetText {
  constructor(value) { this.value = value; }
  element(el) { el.setInnerContent(this.value); }
}

export async function onRequest(context) {
  const response = await context.next();
  try {
    const url = new URL(context.request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    const page = PAGES[path];
    if (!page) return response;
    if (!(response.headers.get('content-type') || '').includes('text/html')) return response;

    const pageUrl = BASE + path;
    return new HTMLRewriter()
      .on('title', new SetText(page.title))
      .on('meta[name="title"]', new SetContent(page.title))
      .on('meta[name="description"]', new SetContent(page.description))
      .on('meta[property="og:title"]', new SetContent(page.title))
      .on('meta[property="og:description"]', new SetContent(page.description))
      .on('meta[property="og:url"]', new SetContent(pageUrl))
      .on('meta[name="twitter:title"]', new SetContent(page.title))
      .on('meta[name="twitter:description"]', new SetContent(page.description))
      .on('meta[name="twitter:url"]', new SetContent(pageUrl))
      .on('link[rel="canonical"]', new SetHref(pageUrl))
      .transform(response);
  } catch (e) {
    return response;
  }
}
