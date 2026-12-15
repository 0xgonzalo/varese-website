// Server-side link previews for the tickets admin: reads a page's Open Graph card.
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';

const UA = 'Mozilla/5.0 (compatible; LinkPreview/1.0)';
const TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_REDIRECTS = 4;

// Loopback, private, link-local, CGNAT, ULA and other non-public ranges
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  blocked.addSubnet(net, bits, 'ipv4');
}
for (const [net, bits] of [
  // ::/96 also covers ::, ::1 and IPv4-compatible addresses; then NAT64, discard, Teredo, 6to4
  ['::', 96], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, bits, 'ipv6');
}

function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family !== 6) return false;
  // IPv4-mapped IPv6 is judged as the IPv4 address it wraps
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return !blocked.check(mapped[1], 'ipv4');
  return !/^::ffff:/i.test(address) && !blocked.check(address, 'ipv6');
}

// DNS lookup used for the actual connection: it fails unless every record is a public address,
// so the address that was validated is the one that gets connected to (no resolve-then-fetch gap).
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new Error('blocked address'), '', 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

interface SafeInit {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
}

// One request (no redirect following) over a connection pinned by guardedLookup
function pinnedRequest(url: URL, { method = 'GET', headers = {} }: SafeInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(
      url,
      { method, headers: { ...headers, 'Accept-Encoding': 'identity' }, lookup: guardedLookup, agent: false },
      (res) => {
        res.on('close', () => clearTimeout(timer));
        try {
          const status = res.statusCode ?? 0;
          const resHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue;
            try {
              resHeaders.set(k, Array.isArray(v) ? v.join(', ') : v);
            } catch {
              // Skip headers the remote sent with a name or value Headers rejects
            }
          }
          const noBody = method === 'HEAD' || status < 200 || status > 599 || [204, 205, 304].includes(status);
          if (noBody) res.resume();
          resolve(
            new Response(noBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
              status: status >= 200 && status <= 599 ? status : 502,
              headers: resHeaders,
            }),
          );
        } catch (err) {
          res.destroy();
          reject(err);
        }
      },
    );
    // Total time budget for connecting and reading the body
    const timer = setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS);
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end();
  });
}

// Fetches only public hosts: every hop (including redirects) must be a public http(s) URL on a
// default port, connected through guardedLookup. Returns the final URL along with the response.
async function safeFetch(start: URL, init: SafeInit = {}): Promise<{ res: Response; url: URL }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const checked = parsePublicUrl(url.href);
    if (!checked) throw new Error('blocked url');
    const res = await pinnedRequest(checked, init);
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!location) return { res, url: checked };
    await res.body?.cancel().catch(() => {});
    url = new URL(location, checked);
  }
  throw new Error('too many redirects');
}

// Public http(s) URLs only: default ports, no credentials, no localhost, internal names or IP literals
export function parsePublicUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.port || u.username || u.password) return null;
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
    redirect: 'error',
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { title?: string; thumbnail_url?: string };
  let image = json.thumbnail_url ?? null;
  // oEmbed gives the small letterboxed thumbnail; prefer the full 16:9 one when it exists
  const big = image?.replace(/\/hqdefault\.jpg$/, '/maxresdefault.jpg');
  if (big && big !== image) {
    const head = await safeFetch(new URL(big), { method: 'HEAD' }).catch(() => null);
    if (head?.res.ok) image = big;
  }
  return { title: json.title ?? null, image };
}

export async function fetchLinkPreview(url: URL): Promise<LinkPreview> {
  if (isYouTube(url.hostname.toLowerCase())) {
    const yt = await youTubePreview(url).catch(() => null);
    if (yt) return yt;
  }

  const { res, url: finalUrl } = await safeFetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' },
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
      image = new URL(rawImage, finalUrl).href;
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
    const { res } = await safeFetch(url, {
      headers: { 'User-Agent': UA, Accept: 'image/webp,image/jpeg,image/png' },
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
