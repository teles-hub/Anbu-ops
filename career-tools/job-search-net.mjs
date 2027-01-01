// [CT/GX] Busca HTTPS pública para o job-search com proteção SSRF e limites.
// Entrada: URL https pública + opções de fetch.
// Saída: corpo limitado/validado ou NetError, sem cookies nem credenciais.
// job-search-net.mjs ? safe public HTTPS fetching for the local job search.
// Zero dependencies. https only, SSRF checks, redirect revalidation, capped
// streaming, timeouts, allowlisted content types and per-host rate limiting.
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const USER_AGENT = 'AnbuOps-LocalSearch/0.1 (+local-only)';
// Limites: 2 MiB, 3 redirects, 10 s de timeout e 1 req/500 ms por host.
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 3;
export const DEFAULT_TIMEOUT_MS = 10000;
export const MIN_HOST_INTERVAL_MS = 500;

export class NetError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'NetError';
    this.code = code;
  }
}

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIPv4(value) {
  return IPV4_RE.test(String(value ?? ''));
}

// Bloqueia faixas privadas/loopback/link-local para evitar SSRF.
export function isPrivateIPv4(ip) {
  if (!isIPv4(ip)) return true;
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224 && a <= 239) return true; // 224.0.0.0/4
  if (a >= 240) return true; // 240.0.0.0/4
  return false;
}

function parseIPv6Groups(value) {
  let s = String(value ?? '').toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (!s || s.includes('%')) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parseSide = (part) => {
    if (part === '') return [];
    const tokens = part.split(':');
    const groups = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        if (i !== tokens.length - 1 || !isIPv4(tok)) return null;
        const o = tok.split('.').map(Number);
        groups.push((o[0] << 8) | o[1], (o[2] << 8) | o[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
    }
    return groups;
  };
  if (halves.length === 2) {
    const left = parseSide(halves[0]);
    const right = parseSide(halves[1]);
    if (!left || !right || left.length + right.length >= 8) return null;
    return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  }
  const groups = parseSide(s);
  return groups && groups.length === 8 ? groups : null;
}

export function isIPv6(value) {
  const s = String(value ?? '').trim();
  if (s.startsWith('[') && s.endsWith(']')) return parseIPv6Groups(s) !== null && isIP(s.slice(1, -1)) === 6;
  return isIP(s) === 6;
}

export function isPublicAddress(value) {
  const ip = String(value ?? '').trim();
  if (isIPv4(ip)) return !isPrivateIPv4(ip);
  const groups = parseIPv6Groups(ip);
  if (!groups) return false;
  const zeroPrefix = groups.slice(0, 5).every((g) => g === 0);
  if (zeroPrefix && groups[5] === 0xffff) {
    const embedded = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
    return !isPrivateIPv4(embedded);
  }
  if (groups.slice(0, 6).every((g) => g === 0)) return false; // ::/96 (::, ::1, IPv4-compatible)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b
    && (groups.slice(2, 6).every((g) => g === 0) || groups[2] === 0x0001)) return false; // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  if ((groups[0] & 0xfe00) === 0xfc00) return false; // fc00::/7
  if ((groups[0] & 0xffc0) === 0xfe80) return false; // fe80::/10
  if ((groups[0] & 0xff00) === 0xff00) return false; // ff00::/8
  return true;
}

export function validateUrlSyntax(rawUrl) {
  let u;
  try { u = new URL(String(rawUrl ?? '')); } catch { throw new NetError('URL inv\u00e1lida', 'INVALID_URL'); }
  if (u.protocol !== 'https:') throw new NetError('somente https \u00e9 permitido', 'BLOCKED_PROTOCOL');
  if (u.username || u.password) throw new NetError('credenciais na URL n\u00e3o s\u00e3o permitidas', 'BLOCKED_CREDENTIALS');
  let host = u.hostname.toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    const v6 = host.slice(1, -1);
    if (!isIPv6(v6)) throw new NetError('host IPv6 inv\u00e1lido', 'BLOCKED_HOST');
    if (!isPublicAddress(v6)) throw new NetError('endere\u00e7o IP n\u00e3o p\u00fablico bloqueado', 'BLOCKED_HOST');
    return u;
  }
  if (isIPv4(host)) {
    if (isPrivateIPv4(host)) throw new NetError('endere\u00e7o IP n\u00e3o p\u00fablico bloqueado', 'BLOCKED_HOST');
    return u;
  }
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new NetError('host bloqueado', 'BLOCKED_HOST');
  }
  if (!host.includes('.') || !/^[a-z0-9.-]+$/.test(host) || host.includes('..')) {
    throw new NetError('host bloqueado', 'BLOCKED_HOST');
  }
  if (host.split('.').some((label) => !label || label.startsWith('-') || label.endsWith('-'))) {
    throw new NetError('host bloqueado', 'BLOCKED_HOST');
  }
  return u;
}

export async function resolvePublicHost(hostname, lookupImpl = dnsLookup) {
  let host = String(hostname ?? '').toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (isIPv4(host) || isIPv6(host)) {
    if (!isPublicAddress(host)) throw new NetError('endere\u00e7o IP n\u00e3o p\u00fablico bloqueado', 'BLOCKED_HOST');
    return [host];
  }
  let resolved;
  try {
    resolved = await lookupImpl(host, { all: true, verbatim: true });
  } catch {
    throw new NetError('falha ao resolver DNS', 'DNS_ERROR');
  }
  const addresses = (Array.isArray(resolved) ? resolved : [resolved])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.address))
    .filter(Boolean);
  if (addresses.length === 0) throw new NetError('DNS sem endere\u00e7os', 'DNS_ERROR');
  if (addresses.some((address) => !isPublicAddress(address))) {
    throw new NetError('host resolve para endere\u00e7o n\u00e3o p\u00fablico', 'BLOCKED_HOST');
  }
  return addresses;
}

export function isAllowedContentType(value) {
  const ct = String(value ?? '').split(';')[0].trim().toLowerCase();
  if (!ct) return false;
  const exact = new Set([
    'application/json', 'text/json', 'text/plain', 'text/html', 'application/xhtml+xml',
    'application/xml', 'text/xml', 'application/rss+xml', 'application/atom+xml',
  ]);
  if (exact.has(ct)) return true;
  if (ct.startsWith('application/') || ct.startsWith('text/')) {
    if (ct.endsWith('+json') || ct.endsWith('+xml')) return true;
  }
  return false;
}

const hostQueues = new Map();
const lastStartByHost = new Map();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One in-flight request per host, and at least `minIntervalMs` between starts.
function withHostSlot(host, fn, minIntervalMs) {
  const prev = hostQueues.get(host) ?? Promise.resolve();
  const run = prev.then(async () => {
    const last = lastStartByHost.get(host) ?? 0;
    const wait = last + minIntervalMs - Date.now();
    if (wait > 0) await delay(wait);
    lastStartByHost.set(host, Date.now());
    return fn();
  });
  const tail = run.then(() => {}, () => {});
  hostQueues.set(host, tail);
  tail.then(() => { if (hostQueues.get(host) === tail) hostQueues.delete(host); });
  return run;
}

async function cancelBody(res) {
  try { if (res?.body && typeof res.body.cancel === 'function') await res.body.cancel(); } catch { /* best effort */ }
}

async function readBodyCapped(res, maxBytes) {
  const body = res?.body;
  if (!body) return Buffer.alloc(0);
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : Buffer.from(value ?? '');
        total += chunk.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* best effort */ }
          throw new NetError('resposta excede o teto de 2 MiB', 'RESPONSE_TOO_LARGE');
        }
        chunks.push(Buffer.from(chunk));
      }
    } catch (err) {
      if (err instanceof NetError) throw err;
      throw new NetError('falha ao ler resposta', 'STREAM_ERROR');
    } finally {
      try { reader.releaseLock(); } catch { /* already released */ }
    }
    return Buffer.concat(chunks, total);
  }
  if (typeof body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let total = 0;
    for await (const value of body) {
      const chunk = value instanceof Uint8Array ? value : Buffer.from(value ?? '');
      total += chunk.byteLength;
      if (total > maxBytes) throw new NetError('resposta excede o teto de 2 MiB', 'RESPONSE_TOO_LARGE');
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks, total);
  }
  throw new NetError('corpo de resposta n\u00e3o suportado', 'STREAM_ERROR');
}

/**
 * Fetch a public HTTPS resource. `fetchImpl` and `lookupImpl` exist only for
 * offline tests; there is no CLI flag that changes them.
 */
// Entrada única de rede: valida URL, resolve DNS, revalida redirects e limita o corpo.
export async function fetchPublicResource(rawUrl, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new NetError('fetch indispon\u00edvel', 'FETCH_UNAVAILABLE');
  const lookupImpl = options.lookupImpl ?? dnsLookup;
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const minIntervalMs = options._testMinIntervalMs ?? MIN_HOST_INTERVAL_MS;

  let currentUrl = String(rawUrl ?? '');
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = validateUrlSyntax(currentUrl);
    const hostKey = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    await resolvePublicHost(u.hostname, lookupImpl);

    let res;
    try {
      res = await withHostSlot(hostKey, () => fetchImpl(u.toString(), {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json, application/xml, text/xml, application/rss+xml, application/atom+xml, text/html, text/plain;q=0.9', 'User-Agent': USER_AGENT },
      }), minIntervalMs);
    } catch (err) {
      if (err instanceof NetError) throw err;
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new NetError('timeout ao buscar recurso', 'TIMEOUT');
      throw new NetError('falha de rede', 'NETWORK_ERROR');
    }

    const status = Number(res?.status);
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = res.headers?.get?.('location');
      await cancelBody(res);
      if (!location) throw new NetError('redirect sem Location', 'INVALID_REDIRECT');
      if (hop === maxRedirects) throw new NetError('limite de redirects excedido', 'TOO_MANY_REDIRECTS');
      try {
        currentUrl = new URL(location, u).toString();
      } catch {
        throw new NetError('Location inv\u00e1lido', 'INVALID_REDIRECT');
      }
      continue;
    }
    if (status === 429 || status === 503) {
      await cancelBody(res);
      throw new NetError('rate limit ou indisponibilidade (sem retry)', 'RATE_LIMITED');
    }
    if (!(status >= 200 && status < 300)) {
      await cancelBody(res);
      throw new NetError(`HTTP ${status}`, 'HTTP_ERROR');
    }
    const contentType = String(res.headers?.get?.('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!isAllowedContentType(contentType)) {
      await cancelBody(res);
      throw new NetError('Content-Type n\u00e3o permitido', 'BLOCKED_CONTENT_TYPE');
    }
    const declaredLength = res.headers?.get?.('content-length');
    if (declaredLength !== null && declaredLength !== undefined && declaredLength !== '') {
      const n = Number(declaredLength);
      if (Number.isFinite(n) && n > maxBytes) {
        await cancelBody(res);
        throw new NetError('resposta excede o teto de 2 MiB', 'RESPONSE_TOO_LARGE');
      }
    }
    try {
      const buffer = await readBodyCapped(res, maxBytes);
      return { url: u.toString(), status, contentType, text: buffer.toString('utf8') };
    } catch (err) {
      if (err instanceof NetError) throw err;
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new NetError('timeout ao ler resposta', 'TIMEOUT');
      throw new NetError('falha ao ler resposta', 'STREAM_ERROR');
    }
  }
  throw new NetError('limite de redirects excedido', 'TOO_MANY_REDIRECTS');
}
