type Citation = { title: string; url: string; source: string; claim: string };
type SourceRule = { pattern: string; match_type: string };

// These public hosts were already in the personal site's citation inventory.
// Wildcard approval is an editorial rule, not permission to fetch arbitrary hosts.
const trustedSuffixHosts = new Set(['irs.gov', 'sba.gov', 'law.cornell.edu']);
const maxSourceBytes = 96 * 1024;

export function norm(value: string): string {
  return (value || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function citationUrl(raw: string, sources: SourceRule[]): URL | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, '');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) ||
      !url.pathname.replace(/\//g, '') || /%(?:00|2f|5c)|\\/i.test(url.pathname) ||
      /^\/(?:sites|search|home|index(?:\.html?)?)(?:\/)?$/i.test(url.pathname) ||
      host === 'forbes.com') return null;
    const approved = sources.some(({ pattern, match_type }) => {
      const canonical = pattern.toLowerCase().replace(/^www\./, '');
      if (match_type === 'exact') return host === canonical;
      return match_type === 'suffix' && trustedSuffixHosts.has(host) && canonical.startsWith('.') && host.endsWith(canonical);
    });
    if (!approved) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_.+|gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
    }
    return url;
  } catch {
    return null;
  }
}

function plainText(value: string): string {
  return value.replace(/<!--[^]*?-->/g, ' ')
    .replace(/<(script|style|nav|header|footer)\b[^>]*>[^]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|quot|apos|#39|nbsp);/g, (_, entity: string) => ({
      amp: '&', quot: '"', apos: "'", '#39': "'", nbsp: ' ',
    } as Record<string, string>)[entity] || ' ')
    .replace(/\s+/g, ' ').trim();
}

const stopWords = new Set('about after also and because before between from have into like more most other than that their them then these they this those through very what when where which with your'.split(' '));
export function searchTerms(value: string): string[] {
  return [...new Set(norm(value).split(' ').filter(word => word.length >= 4 && !stopWords.has(word)))];
}

export function overlapsQuestion(question: string, other: string): boolean {
  const a = norm(question);
  const b = norm(other);
  if (!a || !b) return false;
  if (a === b) return true;
  const left = searchTerms(a);
  const right = searchTerms(b);
  const shared = left.filter(term => right.includes(term)).length;
  return shared >= 3 && shared / new Set([...left, ...right]).size >= 0.8;
}

async function readSource(url: URL): Promise<{ title: string; text: string } | null> {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4500) });
    if (response.status !== 200 || !response.headers.get('content-type')?.match(/text\/(?:html|plain)/i)) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body?.getReader();
    if (!reader) return null;
    const decoder = new TextDecoder();
    let html = '';
    let bytes = 0;
    try {
      while (bytes < maxSourceBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, maxSourceBytes - bytes);
        bytes += chunk.length;
        html += decoder.decode(chunk, { stream: true });
      }
      html += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
    const title = plainText(html.match(/<title\b[^>]*>([^]*?)<\/title>/i)?.[1] || '');
    const body = html.split(/<body\b[^>]*>/i).at(-1) || '';
    if (!title || /\b(?:page not found|access denied|just a moment|captcha|request blocked|404 error)\b/i.test(title)) return null;
    return { title: title.slice(0, 200), text: plainText(body) };
  } catch {
    return null;
  }
}

export function quantitativeDetails(value: string): string[] {
  return (value.match(/(?:[$€£]\s*\d[\d,.]*|\b\d[\d,.]*\s*(?:%|percent\b|(?:million|billion)\b))/gi) || [])
    .map(detail => detail.toLowerCase().replace(/\s|,/g, '').replace(/percent$/, '%'));
}

export async function verifiedCitations(
  proposals: unknown[],
  body: string,
  sources: SourceRule[],
  approvedByDatabase: (url: string) => Promise<boolean>,
): Promise<Citation[]> {
  const urls = new Set<string>();
  const candidates: Array<{ url: URL; claim: string; source: string }> = [];
  for (const proposal of proposals.slice(0, 8)) {
    const item = proposal as Partial<Citation> | null;
    if (typeof item?.url !== 'string' || typeof item.claim !== 'string' || typeof item.source !== 'string') continue;
    const url = citationUrl(item.url, sources);
    const claim = item.claim.trim();
    if (!url || urls.has(url.href) || claim.length < 24 || claim.length > 400 || !body.includes(claim)) continue;
    candidates.push({ url, claim, source: item.source.trim().slice(0, 100) });
    urls.add(url.href);
    if (candidates.length === 5) break;
  }
  const results = await Promise.all(candidates.map(async ({ url, claim, source }) => {
    if (!source || !await approvedByDatabase(url.href)) return null;
    const page = await readSource(url);
    if (!page) return null;
    const pageTerms = new Set(searchTerms(page.text));
    const terms = searchTerms(claim);
    const shared = terms.filter((term) => pageTerms.has(term)).length;
    const numbers = quantitativeDetails(page.text);
    if (shared < 3 || shared / terms.length < 0.45 ||
      quantitativeDetails(claim).some(detail => !numbers.includes(detail))) return null;
    return { url: url.href, claim, source: url.hostname.replace(/^www\./, ''), title: page.title };
  }));
  return results.filter((entry): entry is Citation => entry !== null);
}


export function attachCitations(body: string, citations: Citation[]): string {
  const grouped = new Map<string, string[]>();
  for (const { claim, url } of citations) {
    const link = '[Source](<' + url.replace(/[<>()]/g, encodeURIComponent) + '>)';
    grouped.set(claim, [...(grouped.get(claim) || []), link]);
  }
  for (const [claim, links] of grouped) {
    body = body.replace(claim, () => claim + ' ' + links.join(' '));
  }
  return body;
}

function trimAtWord(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  return (cut.slice(0, cut.lastIndexOf(' ')) || cut).trimEnd() + '…';
}

export function draftMetadata(title: string, body: string): { title: string; description: string } {
  const firstParagraph = body.split(/\n\s*\n/).map(line => line.trim())
    .find(line => line && !/^\s*(?:#|[-*]\s|>)/.test(line));
  const summary = (firstParagraph || title)
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  return { title: trimAtWord(title, 60), description: trimAtWord(summary, 160) };
}
