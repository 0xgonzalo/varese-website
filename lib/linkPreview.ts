// Server-side link previews for the tickets admin: reads a page's Open Graph card.
const UA = 'Mozilla/5.0 (compatible; LinkPreview/1.0)';
const TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

// Public http(s) URLs only: no localhost, internal names or IP literals
export function parsePublicUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  if (
    !host.includes('.') ||
    host.startsWith('[') ||
    /^[\d.]+$/.test(host) ||
    /\.(local|localhost|internal)$/.test(host)
  ) {
    return null;
  }
  return u;
}

function decodeEntities(s: string) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function parseMeta(html: string): Map<string, string> {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
    }
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !meta.has(key)) meta.set(key, decodeEntities(attrs.content).trim());
  }
  return meta;
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let out = '';
  let bytes = 0;
  while (bytes < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    out += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return out;
}

export interface LinkPreview {
  title: string | null;
  image: string | null;
}

const isYouTube = (host: string) => /(^|\.)(youtube\.com|youtu\.be)$/.test(host);

// YouTube often answers datacenter IPs with a consent page, so use its oEmbed API instead
async function youTubePreview(url: URL): Promise<LinkPreview | null> {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { title?: string; thumbnail_url?: string };
  let image = json.thumbnail_url ?? null;
  // oEmbed gives the small letterboxed thumbnail; prefer the full 16:9 one when it exists
  const big = image?.replace(/\/hqdefault\.jpg$/, '/maxresdefault.jpg');
  if (big && big !== image) {
    const head = await fetch(big, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
    if (head?.ok) image = big;
  }
  return { title: json.title ?? null, image };
}

export async function fetchLinkPreview(url: URL): Promise<LinkPreview> {
  if (isYouTube(url.hostname.toLowerCase())) {
    const yt = await youTubePreview(url).catch(() => null);
    if (yt) return yt;
  }

  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`preview fetch failed: ${res.status}`);
  const html = await readCapped(res, MAX_HTML_BYTES);
  const meta = parseMeta(html);

  const title =
    meta.get('og:title') ||
    meta.get('twitter:title') ||
    decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim() ||
    null;

  let image: string | null = null;
  const rawImage = meta.get('og:image:secure_url') || meta.get('og:image') || meta.get('twitter:image');
  if (rawImage) {
    try {
      image = new URL(rawImage, res.url || url).href;
    } catch {
      image = null;
    }
  }
  return { title: title ? title.slice(0, 200) : null, image };
}

// Downloads a preview image so it can be copied into our own storage
export async function fetchRemoteImage(raw: string): Promise<{ blob: Blob; ext: string } | null> {
  const url = parsePublicUrl(raw);
  if (!url) return null;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'image/webp,image/jpeg,image/png' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!ext) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) return null;
    return { blob: new Blob([buf], { type }), ext };
  } catch (err) {
    console.error('preview image fetch failed', err);
    return null;
  }
}
