// [CT/GX] Parsing, sanitização, gate de privacidade e normalização de vagas.
// Entrada: JSON/JSONL/RSS/Atom/HTML públicos.
// Saída: objetos de vaga normalizados + posting-guard aplicado.
// job-search-parse.mjs ? parsing, sanitization, privacy gate and normalization
// for public job postings. Pure functions, zero dependencies, offline.
import { createHash } from 'node:crypto';
import { guardPosting } from './posting-guard.mjs';

export const LIMITS = {
  title: 200,
  company: 160,
  location: 160,
  sourceUrl: 1024,
  descriptionText: 15000,
  postedAt: 64,
  source: 80,
};

export const MODALITIES = ['remoto', 'hibrido', 'presencial', 'multiplo', 'indefinido'];
export const MODALITY_FILTERS = ['remoto', 'hibrido', 'presencial', 'qualquer'];

export class PrivacyGateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PrivacyGateError';
    this.code = 'PRIVACY_BLOCKED';
  }
}

export function normalizeForMatch(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function digitsOnly(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function isValidCpf(value) {
  const d = digitsOnly(value);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

export function isValidCnpj(value) {
  const d = digitsOnly(value);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len, weights) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * weights[i];
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return calc(12, w1) === Number(d[12]) && calc(13, w2) === Number(d[13]);
}

// Padrões de PII (e-mail, CPF/CNPJ, telefone) usados no gate de privacidade.
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/i;
const CPF_FORMATTED_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;
const CNPJ_FORMATTED_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/;
const PHONE_FORMATTED_RE = /(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b[1-9]\d)[\s.-]+\d{4,5}[\s.-]*\d{4}\b/;
const DIGIT_RUN_RE = /\d{8,16}/g;

function looksLikePhoneDigits(d) {
  if (d.length === 10) return Number(d.slice(0, 2)) >= 11 && Number(d.slice(0, 2)) <= 99;
  if (d.length === 11) return d[2] === '9' && Number(d.slice(0, 2)) >= 11 && Number(d.slice(0, 2)) <= 99;
  if (d.length > 11 && d.startsWith('55')) {
    const rest = d.slice(2);
    return looksLikePhoneDigits(rest);
  }
  return false;
}

/** Returns PII kind names only; never echoes the matched value. */
// Devolve só os tipos de PII encontrados, nunca os valores.
export function findPiiKinds(input) {
  let text = String(input ?? '');
  const decodedCandidates = [text];
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(text);
      if (next === text) break;
      decodedCandidates.push(next);
      text = next;
    } catch { break; }
  }
  const kinds = new Set();
  for (const candidate of decodedCandidates) {
    if (EMAIL_RE.test(candidate)) kinds.add('email');
    if (CPF_FORMATTED_RE.test(candidate)) kinds.add('cpf');
    if (CNPJ_FORMATTED_RE.test(candidate)) kinds.add('cnpj');
    if (PHONE_FORMATTED_RE.test(candidate)) kinds.add('phone');
    for (const m of candidate.matchAll(DIGIT_RUN_RE)) {
      const d = m[0];
      if (d.length === 11 && isValidCpf(d)) kinds.add('cpf');
      if (d.length === 14 && isValidCnpj(d)) kinds.add('cnpj');
      if (looksLikePhoneDigits(d)) kinds.add('phone');
    }
  }
  return [...kinds].sort();
}

/** Gate for query params and URLs. Throws PrivacyGateError without echoing values. */
export function assertPrivacySafe(namedValues) {
  const hits = [];
  for (const [name, value] of Object.entries(namedValues || {})) {
    if (value === undefined || value === null || value === '') continue;
    const kinds = findPiiKinds(String(value));
    if (kinds.length > 0) hits.push(`${name} (${kinds.join(', ')})`);
  }
  if (hits.length > 0) {
    throw new PrivacyGateError(`gate de privacidade bloqueou ${hits.join('; ')}`);
  }
  return true;
}

export function sanitizeText(input, maxLen) {
  let s = String(input ?? '');
  s = s.normalize('NFKC');
  s = s.replace(/\u001B\[[0-9;?]*[ -/]*[@-~]/g, '');
  s = s.replace(/\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/g, '');
  s = s.replace(/\u001B./g, '');
  // zero-width, bidi overrides/isolates, BOM
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  // C0/C1 controls except newline/tab (normalized below)
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, ' ');
  s = s.replace(/\r\n?/g, '\n');
  s = s.replace(/[ \t\f\v]+/g, ' ');
  s = s.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (typeof maxLen === 'number' && s.length > maxLen) s = s.slice(0, maxLen).trimEnd();
  return s;
}

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/g, (m, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return '';
      if (cp < 0x20 && cp !== 0x09 && cp !== 0x0A && cp !== 0x0D) return '';
      return String.fromCodePoint(cp);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? m;
  });
}

function stripTagBlocks(html, tag) {
  const lower = String(html).toLowerCase();
  let out = '';
  let i = 0;
  for (;;) {
    const open = lower.indexOf('<' + tag, i);
    if (open < 0) { out += html.slice(i); break; }
    const after = lower[open + 1 + tag.length] ?? '';
    if (after && !/[\s/>]/.test(after)) { out += html.slice(i, open + 1); i = open + 1; continue; }
    const openEnd = html.indexOf('>', open);
    if (openEnd < 0) break;
    if (html[openEnd - 1] === '/') { out += html.slice(i, open) + ' '; i = openEnd + 1; continue; }
    const close = lower.indexOf('</' + tag, openEnd + 1);
    if (close < 0) break;
    const closeEnd = html.indexOf('>', close);
    if (closeEnd < 0) break;
    out += html.slice(i, open) + ' ';
    i = closeEnd + 1;
  }
  return out;
}

function stripComments(html) {
  let out = '';
  let i = 0;
  const marker = '<!--';
  for (;;) {
    const start = html.indexOf(marker, i);
    if (start < 0) { out += html.slice(i); break; }
    out += html.slice(i, start) + ' ';
    const end = html.indexOf('-->', start + marker.length);
    if (end < 0) break;
    i = end + 3;
  }
  return out;
}

/** Removes script/style/noscript/template/svg blocks, comments and all tags; decodes entities; sanitizes. */
// Remove blocos não visíveis e comentários antes de extrair texto.
export function sanitizeHtmlToText(html, maxLen) {
  let s = String(html ?? '');
  for (const tag of ['script', 'style', 'noscript', 'template', 'svg']) s = stripTagBlocks(s, tag);
  s = stripComments(s);
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  return sanitizeText(s, maxLen);
}

function stripMarkup(input) {
  let s = String(input ?? '');
  s = stripComments(s);
  s = s.replace(/<[^>]*>/g, ' ');
  return sanitizeText(decodeEntities(s));
}

export function normalizeSourceUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  let u;
  try { u = new URL(value); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  u.hash = '';
  const drop = [];
  for (const key of [...u.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || lower === 'fbclid' || lower === 'gclid' || lower === 'ref') drop.push(key);
  }
  for (const key of drop) u.searchParams.delete(key);
  const out = u.toString();
  return out.length > LIMITS.sourceUrl ? out.slice(0, LIMITS.sourceUrl) : out;
}

function hostnameOf(value) {
  let candidate = String(value ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!candidate) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    return new URL(candidate).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

// Comparação por hostname: aceita host exato ou subdomínio. Nunca usa substring
// crua, para que `123vagas.com.br` não seja tratado como `vagas.com`.
export function isSameOrSubdomain(input, allowedHost) {
  const host = hostnameOf(input);
  const root = hostnameOf(allowedHost);
  if (!host || !root) return false;
  return host === root || host.endsWith(`.${root}`);
}

export function normalizeModality(value) {
  const s = normalizeForMatch(value);
  if (!s) return 'indefinido';
  const found = [
    ['remoto', /\b(remoto|remote|home office|homeoffice|teletrabalho|anywhere)\b/],
    ['hibrido', /\b(hibrido|hybrid)\b/],
    ['presencial', /\b(presencial|onsite|on site|in person|inperson)\b/],
  ].filter(([, re]) => re.test(s)).map(([name]) => name);
  if (found.length === 0) return 'indefinido';
  if (found.length === 1) return found[0];
  return 'multiplo';
}

const MODALITY_HINT_PATTERNS = [
  ['remoto', /(?<![\p{L}\p{N}])(?:remot[oa]s?|home[\s-]office|teletrabalho)(?![\p{L}\p{N}])/giu],
  ['hibrido', /(?<![\p{L}\p{N}])h[íi]brid[oa]s?(?![\p{L}\p{N}])/giu],
  ['presencial', /(?<![\p{L}\p{N}])presencia(?:l|is)(?![\p{L}\p{N}])/giu],
];
const MODALITY_NEGATION_RE = /(?<![\p{L}\p{N}])(?:não|nao|sem|exceto|nem)(?![\p{L}\p{N}])/iu;

function isNegatedModalityMention(text, index) {
  const before = text.slice(Math.max(0, index - 25), index);
  const sep = Math.max(
    before.lastIndexOf('.'),
    before.lastIndexOf(';'),
    before.lastIndexOf('\n'),
    before.lastIndexOf(','),
  );
  const window = sep >= 0 ? before.slice(sep + 1) : before;
  return MODALITY_NEGATION_RE.test(window);
}

export function extractModalityHints(description) {
  const text = sanitizeHtmlToText(description);
  const hints = new Set();
  for (const [name, pattern] of MODALITY_HINT_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      if (!isNegatedModalityMention(text, match.index)) hints.add(name);
    }
  }
  return [...hints].sort();
}

// ---------------------------------------------------------------------------
// XML (RSS 2.0 / Atom 1.0) ? manual scanning, DTD/ENTITY rejected
// ---------------------------------------------------------------------------

export class UnsafeXmlError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsafeXmlError';
    this.code = 'UNSAFE_XML';
  }
}

export class XmlParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'XmlParseError';
    this.code = 'XML_PARSE_ERROR';
  }
}

function assertXmlSectionsClosed(lower) {
  let i = 0;
  while (i < lower.length) {
    const cdata = lower.indexOf('<![cdata[', i);
    const comment = lower.indexOf('<!--', i);
    if (cdata < 0 && comment < 0) return;
    if (cdata >= 0 && (comment < 0 || cdata < comment)) {
      const end = lower.indexOf(']]>', cdata + 9);
      if (end < 0) throw new XmlParseError('CDATA n\u00e3o fechado');
      i = end + 3;
    } else {
      const end = lower.indexOf('-->', comment + 4);
      if (end < 0) throw new XmlParseError('coment\u00e1rio XML n\u00e3o fechado');
      i = end + 3;
    }
  }
}

export function assertXmlSafe(xml) {
  const s = String(xml ?? '');
  if (/<!doctype/i.test(s) || /<!entity/i.test(s)) {
    throw new UnsafeXmlError('XML com DOCTYPE ou ENTITY n\u00e3o \u00e9 permitido');
  }
  assertXmlSectionsClosed(s.toLowerCase());
  return true;
}

function nextXmlMarkup(lower, needle, from) {
  let i = from;
  while (i < lower.length) {
    const lt = lower.indexOf('<', i);
    if (lt < 0) return -1;
    if (lower.startsWith('<![cdata[', lt)) {
      const end = lower.indexOf(']]>', lt + 9);
      if (end < 0) throw new XmlParseError('CDATA n\u00e3o fechado');
      i = end + 3;
      continue;
    }
    if (lower.startsWith('<!--', lt)) {
      const end = lower.indexOf('-->', lt + 4);
      if (end < 0) throw new XmlParseError('coment\u00e1rio XML n\u00e3o fechado');
      i = end + 3;
      continue;
    }
    if (lower.startsWith(needle, lt)) return lt;
    i = lt + 1;
  }
  return -1;
}

function findElement(xml, tag, from = 0) {
  const lower = xml.toLowerCase();
  const openTag = '<' + tag.toLowerCase();
  const closeTag = '</' + tag.toLowerCase();
  let idx = from;
  for (;;) {
    idx = nextXmlMarkup(lower, openTag, idx);
    if (idx < 0) return null;
    const next = lower[idx + openTag.length] ?? '';
    if (next && !/[\s/>]/.test(next)) { idx += openTag.length; continue; }
    const openEnd = xml.indexOf('>', idx);
    if (openEnd < 0) return null;
    const openMarkup = xml.slice(idx, openEnd + 1);
    if (xml[openEnd - 1] === '/') {
      return { start: idx, end: openEnd + 1, openMarkup, inner: '' };
    }
    let close = nextXmlMarkup(lower, closeTag, openEnd + 1);
    while (close >= 0) {
      const cnext = lower[close + closeTag.length] ?? '';
      if (!cnext || /[\s>]/.test(cnext)) break;
      close = nextXmlMarkup(lower, closeTag, close + closeTag.length);
    }
    if (close < 0) return null;
    const closeEnd = xml.indexOf('>', close);
    if (closeEnd < 0) return null;
    return { start: idx, end: closeEnd + 1, openMarkup, inner: xml.slice(openEnd + 1, close) };
  }
}

function findAllElements(xml, tag) {
  const out = [];
  let pos = 0;
  for (;;) {
    const el = findElement(xml, tag, pos);
    if (!el) break;
    out.push(el);
    pos = el.end > pos ? el.end : pos + 1;
  }
  return out;
}

function stripXmlTags(s) {
  return String(s).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ');
}

function rawXmlText(inner) {
  const s = String(inner ?? '');
  const lower = s.toLowerCase();
  let out = '';
  let i = 0;
  let textStart = 0;
  const flushText = (end) => {
    if (end > textStart) out += decodeEntities(stripXmlTags(s.slice(textStart, end)));
  };
  for (;;) {
    const cdata = lower.indexOf('<![cdata[', i);
    const comment = lower.indexOf('<!--', i);
    let next = -1;
    let isCdata = false;
    if (cdata >= 0 && (comment < 0 || cdata < comment)) {
      next = cdata;
      isCdata = true;
    } else if (comment >= 0) {
      next = comment;
    }
    if (next < 0) {
      flushText(s.length);
      break;
    }
    flushText(next);
    if (isCdata) {
      const end = lower.indexOf(']]>', next + 9);
      if (end < 0) throw new XmlParseError('CDATA n\u00e3o fechado');
      out += s.slice(next + 9, end);
      i = end + 3;
    } else {
      const end = lower.indexOf('-->', next + 4);
      if (end < 0) throw new XmlParseError('coment\u00e1rio XML n\u00e3o fechado');
      i = end + 3;
    }
    textStart = i;
  }
  return out;
}

function firstTagText(xml, tags) {
  for (const tag of tags) {
    const el = findElement(xml, tag);
    if (el) {
      const text = rawXmlText(el.inner);
      if (text.trim()) return text;
    }
  }
  return '';
}

function parseAttributes(openMarkup) {
  const attrs = {};
  const body = String(openMarkup).replace(/^<[^\s/>]+/, '').replace(/\/?>$/, '');
  const re = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  for (const m of body.matchAll(re)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function atomLink(entry) {
  const links = findAllElements(entry, 'link').map((el) => parseAttributes(el.openMarkup));
  const usable = links.filter((a) => typeof a.href === 'string' && a.href.trim());
  const alternate = usable.find((a) => !a.rel || a.rel.toLowerCase() === 'alternate');
  return (alternate ?? usable[0])?.href ?? '';
}

export function parseRss(xml) {
  assertXmlSafe(xml);
  const s = String(xml ?? '');
  const channel = findElement(s, 'channel');
  const channelTitle = channel ? firstTagText(channel.inner, ['title']) : '';
  return findAllElements(s, 'item').map((el) => {
    const item = el.inner;
    return {
      title: firstTagText(item, ['title']),
      company: firstTagText(item, ['company', 'source', 'author']) || channelTitle,
      location: firstTagText(item, ['location']),
      modality: firstTagText(item, ['modality']),
      description: firstTagText(item, ['description', 'content:encoded', 'content']),
      url: firstTagText(item, ['link', 'guid']),
      postedAt: firstTagText(item, ['pubDate', 'published', 'updated']),
      externalId: firstTagText(item, ['guid']),
    };
  });
}

export function parseAtom(xml) {
  assertXmlSafe(xml);
  const s = String(xml ?? '');
  return findAllElements(s, 'entry').map((el) => {
    const entry = el.inner;
    const authorEl = findElement(entry, 'author');
    return {
      title: firstTagText(entry, ['title']),
      company: firstTagText(entry, ['company', 'source']) || (authorEl ? firstTagText(authorEl.inner, ['name']) : ''),
      location: firstTagText(entry, ['location']),
      modality: firstTagText(entry, ['modality']),
      description: firstTagText(entry, ['content', 'summary']),
      url: atomLink(entry) || firstTagText(entry, ['id']),
      postedAt: firstTagText(entry, ['published', 'updated']),
      externalId: firstTagText(entry, ['id']),
    };
  });
}

export function parseXmlFeed(xml) {
  assertXmlSafe(xml);
  const s = String(xml ?? '');
  if (/<feed\b/i.test(s)) return parseAtom(s);
  if (/<(?:rss|rdf:RDF)\b/i.test(s)) return parseRss(s);
  throw new Error('XML n\u00e3o reconhecido como RSS 2.0 ou Atom 1.0');
}

// ---------------------------------------------------------------------------
// JSON / JSONL feeds with allowlisted simple mapping (no eval)
// ---------------------------------------------------------------------------

const MAPPING_KEYS = new Set(['items', 'title', 'company', 'location', 'modality', 'description', 'url', 'postedAt', 'id']);
const FORBIDDEN_PATH_PARTS = new Set(['__proto__', 'constructor', 'prototype']);

export function validateMapping(mapping) {
  if (mapping === undefined || mapping === null) return null;
  if (typeof mapping !== 'object' || Array.isArray(mapping)) throw new Error('mapping deve ser um objeto simples');
  const clean = {};
  for (const [key, value] of Object.entries(mapping)) {
    if (!MAPPING_KEYS.has(key)) throw new Error(`mapping: chave n\u00e3o permitida: ${key}`);
    if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value)) {
      throw new Error(`mapping: caminho inv\u00e1lido para ${key}`);
    }
    if (value.split('.').some((p) => FORBIDDEN_PATH_PARTS.has(p))) throw new Error(`mapping: caminho proibido para ${key}`);
    clean[key] = value;
  }
  return clean;
}

function resolvePath(obj, path) {
  let cur = obj;
  for (const part of String(path).split('.')) {
    if (FORBIDDEN_PATH_PARTS.has(part)) return undefined;
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function toFieldText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(toFieldText).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    if (typeof value.name === 'string') return value.name;
    if (typeof value.text === 'string') return value.text;
    if (typeof value.href === 'string') return value.href;
  }
  return '';
}

const FIELD_ALIASES = {
  title: ['title', 'titulo', 'name', 'cargo'],
  company: ['company', 'companyName', 'company_name', 'organization', 'employer', 'empresa'],
  location: ['location', 'local', 'localizacao', 'cidade', 'city', 'workplace'],
  modality: ['modality', 'modalidade', 'workplaceType', 'workplace_type', 'regime', 'remote'],
  description: ['description', 'descriptionText', 'descricao', 'descricao_vaga', 'content', 'content_text', 'content_html', 'summary'],
  url: ['url', 'sourceUrl', 'source_url', 'link', 'applyUrl', 'apply_url', 'href'],
  postedAt: ['postedAt', 'posted_at', 'date', 'publishedAt', 'published_at', 'date_published', 'data'],
  id: ['id', 'guid', 'externalId', 'external_id'],
};

function mapRawObject(obj, mapping) {
  const pick = (field) => {
    if (mapping && mapping[field]) return resolvePath(obj, mapping[field]);
    for (const alias of FIELD_ALIASES[field]) {
      const v = resolvePath(obj, alias);
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  };
  return {
    title: toFieldText(pick('title')),
    company: toFieldText(pick('company')),
    location: toFieldText(pick('location')),
    modality: toFieldText(pick('modality')),
    description: toFieldText(pick('description')),
    url: toFieldText(pick('url')),
    postedAt: toFieldText(pick('postedAt')),
    externalId: toFieldText(pick('id')),
  };
}

function itemsFromJson(root, mapping) {
  if (Array.isArray(root)) return root;
  if (mapping && mapping.items) {
    const picked = resolvePath(root, mapping.items);
    if (!Array.isArray(picked)) throw new Error('mapping.items n\u00e3o apontou para uma lista');
    return picked;
  }
  if (root && typeof root === 'object') {
    for (const key of ['items', 'jobs', 'results', 'data']) {
      if (Array.isArray(root[key])) return root[key];
    }
    if (root.data && typeof root.data === 'object') {
      for (const key of ['items', 'jobs', 'results']) {
        if (Array.isArray(root.data[key])) return root.data[key];
      }
    }
    if (typeof root.title === 'string' || typeof root.url === 'string') return [root];
  }
  throw new Error('JSON sem lista de vagas reconhecida');
}

export function parseJsonFeedText(text, mapping = null) {
  let root;
  try { root = JSON.parse(String(text ?? '')); } catch { throw new Error('JSON inv\u00e1lido'); }
  const items = itemsFromJson(root, mapping ?? null);
  return items.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((item) => mapRawObject(item, mapping ?? null));
}

export function parseJsonlText(text, mapping = null) {
  const out = [];
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let item;
    try { item = JSON.parse(line); } catch { throw new Error(`JSONL inv\u00e1lido na linha ${i + 1}`); }
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`JSONL inv\u00e1lido na linha ${i + 1}`);
    out.push(mapRawObject(item, mapping ?? null));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Saved HTML page
// ---------------------------------------------------------------------------

function metaContent(html, names) {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(m[0]);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (wanted.has(key) && attrs.content) return attrs.content;
  }
  return '';
}

function jsonLdLocation(node) {
  const parts = [];
  const addAddress = (addr) => {
    if (!addr) return;
    if (typeof addr === 'string') { parts.push(addr); return; }
    const line = [
      toFieldText(addr.addressLocality),
      toFieldText(addr.addressRegion),
      toFieldText(addr.addressCountry),
    ].filter(Boolean).join(', ');
    if (line) parts.push(line);
  };
  const loc = node.jobLocation;
  for (const item of Array.isArray(loc) ? loc : [loc]) {
    if (!item) continue;
    if (typeof item === 'string') parts.push(item);
    else addAddress(item.address || item);
  }
  if (parts.length === 0 && node.applicantLocationRequirements) {
    const reqs = Array.isArray(node.applicantLocationRequirements) ? node.applicantLocationRequirements : [node.applicantLocationRequirements];
    for (const r of reqs) {
      const name = toFieldText(r?.name ?? r?.address ?? r);
      if (name) parts.push(name);
    }
  }
  return [...new Set(parts)].join('; ');
}

function jsonLdRawPosting(node) {
  const jobLocationType = toFieldText(node.jobLocationType);
  let modality = toFieldText(node.modality ?? node.workplaceType);
  let modalitySource = '';
  if (jobLocationType) {
    modality = /telecommute/i.test(jobLocationType) ? 'remoto' : jobLocationType;
    modalitySource = 'jsonld';
  }
  return {
    title: toFieldText(node.title ?? node.name),
    company: toFieldText(node.hiringOrganization),
    location: jsonLdLocation(node),
    modality,
    modalitySource,
    description: toFieldText(node.description),
    url: toFieldText(node.url),
    postedAt: toFieldText(node.datePosted),
    externalId: toFieldText(node.identifier),
  };
}

function parseJsonLdPostings(html) {
  const out = [];
  for (const el of findAllElements(html, 'script')) {
    const attrs = parseAttributes(el.openMarkup);
    const type = String(attrs.type || '').toLowerCase().split(';')[0].trim();
    if (type !== 'application/ld+json') continue;
    let data;
    try { data = JSON.parse(el.inner.trim()); } catch { continue; }
    const visit = (value) => {
      if (Array.isArray(value)) { value.forEach(visit); return; }
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value['@graph'])) value['@graph'].forEach(visit);
      const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
      if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting')) out.push(jsonLdRawPosting(value));
    };
    visit(data);
  }
  return out;
}

export function parseHtmlPosting(html, fallbackUrl = '') {
  const s = String(html ?? '');
  const title = firstTagText(s, ['title']) || firstTagText(s, ['h1']);
  const canonical = findElement(s, 'link');
  let canonicalHref = '';
  if (canonical) {
    const attrs = parseAttributes(canonical.openMarkup);
    if ((attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical')) canonicalHref = attrs.href || '';
  }
  const bodyEl = findElement(s, 'article') || findElement(s, 'main') || findElement(s, 'body');
  const page = {
    title,
    company: metaContent(s, ['og:site_name', 'application-name']),
    location: metaContent(s, ['job:location', 'place:location:locality']),
    modality: metaContent(s, ['job:modality']),
    description: bodyEl ? bodyEl.inner : s,
    url: metaContent(s, ['og:url']) || canonicalHref || fallbackUrl || '',
    postedAt: metaContent(s, ['article:published_time', 'date']),
    externalId: '',
  };
  const structured = parseJsonLdPostings(s);
  if (structured.length === 0) return [page];
  return structured.map((p) => ({
    title: p.title || page.title,
    company: p.company || page.company,
    location: p.location || page.location,
    modality: p.modality || page.modality,
    modalitySource: p.modalitySource || '',
    description: p.description || page.description,
    url: p.url || page.url,
    postedAt: p.postedAt || page.postedAt,
    externalId: p.externalId,
  }));
}

// ---------------------------------------------------------------------------
// Normalization + posting-guard integration + dedupe
// ---------------------------------------------------------------------------

function normalizePostedAt(value) {
  const raw = sanitizeText(toFieldText(value), LIMITS.postedAt);
  if (!raw) return '';
  const t = Date.parse(raw);
  if (Number.isFinite(t)) {
    try { return new Date(t).toISOString(); } catch { return raw; }
  }
  return raw;
}

export function keywordScoreFor(query, title, description) {
  const tokens = normalizeForMatch(query).split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return 0;
  const t = ' ' + normalizeForMatch(title) + ' ';
  const d = ' ' + normalizeForMatch(description) + ' ';
  let score = 0;
  for (const token of new Set(tokens)) {
    if (t.includes(token)) score += 3;
    if (d.includes(token)) score += 1;
  }
  return score;
}

function shortHash(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

function guardInvalidOutput() {
  const err = new Error('sa\u00edda inv\u00e1lida do posting-guard');
  err.name = 'GuardInvalidOutputError';
  err.code = 'GUARD_INVALID_OUTPUT';
  return err;
}

function runPostingGuard(guardFn, text, mode) {
  const res = guardFn(text, mode);
  if (!res || typeof res !== 'object' || Array.isArray(res)) throw guardInvalidOutput();
  if (typeof res.clean !== 'string') throw guardInvalidOutput();
  if (Array.isArray(res.findings)) {
    if (typeof res.integrity !== 'string') throw guardInvalidOutput();
    const verdict = typeof res.verdict === 'string' && res.verdict
      ? res.verdict
      : (res.integrity === 'clean' ? 'clean' : 'flagged');
    return {
      clean: res.clean,
      findings: { integrity: res.integrity, verdict, hidden_blocks: [] },
    };
  }
  const findings = res.findings;
  if (!findings || typeof findings !== 'object' || Array.isArray(findings)) throw guardInvalidOutput();
  if (typeof findings.integrity !== 'string' || !Array.isArray(findings.hidden_blocks)) throw guardInvalidOutput();
  if (res.integrity !== undefined && typeof res.integrity !== 'string') throw guardInvalidOutput();
  return { clean: res.clean, findings };
}

export function normalizePosting(raw, context = {}) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const rawTitle = toFieldText(item.title);
  const rawCompany = toFieldText(item.company);
  const rawLocation = toFieldText(item.location);
  const rawDescription = toFieldText(item.description);
  const htmlLike = (s) => /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?>/i.test(s);
  const guardFn = typeof context.guardFn === 'function' ? context.guardFn : guardPosting;

  const descGuard = runPostingGuard(guardFn, rawDescription, htmlLike(rawDescription) ? 'html' : 'text');
  const metaRaw = [rawTitle, rawCompany, rawLocation].filter(Boolean).join('\n');
  const metaGuard = runPostingGuard(guardFn, metaRaw, htmlLike(metaRaw) ? 'html' : 'text');

  const title = sanitizeText(stripMarkup(rawTitle), LIMITS.title);
  const company = sanitizeText(stripMarkup(rawCompany), LIMITS.company);
  const location = sanitizeText(stripMarkup(rawLocation), LIMITS.location);
  const descriptionText = sanitizeText(descGuard.clean, LIMITS.descriptionText);

  const descFlagged = descGuard.findings.integrity !== 'clean';
  const metaFlagged = metaGuard.findings.integrity !== 'clean';
  // Hidden blocks are alerts too: review them, never ignore them silently.
  const hiddenAlert = descGuard.findings.hidden_blocks.length > 0 || metaGuard.findings.hidden_blocks.length > 0;
  const flagged = descFlagged || metaFlagged || hiddenAlert;
  const guard = {
    integrity: flagged ? 'flagged' : 'clean',
    verdict: descFlagged ? descGuard.findings.verdict : (metaFlagged ? metaGuard.findings.verdict : descGuard.findings.verdict),
    description: descGuard.findings,
    metadata: metaGuard.findings,
  };

  const source = sanitizeText(context.source ?? item.source ?? 'local', LIMITS.source) || 'local';
  const sourceUrl = normalizeSourceUrl(item.url ?? item.sourceUrl ?? item.link) || normalizeSourceUrl(context.sourceUrlFallback ?? '');
  const fetchedAt = context.fetchedAt ?? new Date().toISOString();
  const postedAt = normalizePostedAt(item.postedAt);
  const explicitModality = toFieldText(item.modality);
  let modality;
  let modalitySource;
  let modalityHints = [];
  if (item.modalitySource === 'jsonld') {
    modality = normalizeModality(explicitModality);
    modalitySource = 'jsonld';
  } else if (explicitModality.trim()) {
    modality = normalizeModality(explicitModality);
    modalitySource = 'explicit';
  } else {
    modalityHints = extractModalityHints(rawDescription);
    if (modalityHints.length === 1) {
      modality = modalityHints[0];
      modalitySource = 'description';
    } else if (modalityHints.length >= 2) {
      modality = 'indefinido';
      modalitySource = 'description-ambiguous';
    } else {
      modality = 'indefinido';
      modalitySource = 'none';
    }
  }
  const query = context.query ?? '';
  const key = sourceUrl ? `url:${sourceUrl}` : `text:${normalizeForMatch(title)}|${normalizeForMatch(company)}|${normalizeForMatch(location)}`;
  const id = shortHash(key);

  return {
    id,
    source,
    sourceUrl,
    fetchedAt,
    postedAt,
    title,
    company,
    location,
    modality,
    modalitySource,
    modalityHints,
    descriptionText,
    keywordScore: keywordScoreFor(query, title, descriptionText),
    status: flagged ? 'flagged' : 'approved',
    untrusted: true,
    guard,
    duplicatesMerged: 0,
    sources: [{ source, sourceUrl }],
  };
}

export function dedupePostings(postings) {
  const byId = new Map();
  for (const posting of postings) {
    const existing = byId.get(posting.id);
    if (!existing) {
      byId.set(posting.id, { ...posting, sources: [...posting.sources] });
      continue;
    }
    existing.duplicatesMerged += 1 + (posting.duplicatesMerged || 0);
    for (const ref of posting.sources) {
      if (!existing.sources.some((s) => s.source === ref.source && s.sourceUrl === ref.sourceUrl)) existing.sources.push({ ...ref });
    }
    if (!existing.company && posting.company) existing.company = posting.company;
    if (!existing.location && posting.location) existing.location = posting.location;
    if (!existing.postedAt && posting.postedAt) existing.postedAt = posting.postedAt;
    if (!existing.sourceUrl && posting.sourceUrl) { existing.sourceUrl = posting.sourceUrl; existing.sources[0].sourceUrl = posting.sourceUrl; }
    if (!existing.descriptionText && posting.descriptionText) existing.descriptionText = posting.descriptionText;
    if (existing.modality === 'indefinido' && posting.modality !== 'indefinido') {
      existing.modality = posting.modality;
      existing.modalitySource = posting.modalitySource;
      existing.modalityHints = [...(posting.modalityHints || [])];
    }
    existing.keywordScore = Math.max(existing.keywordScore || 0, posting.keywordScore || 0);
    if (posting.status === 'flagged' && existing.status !== 'flagged') {
      existing.status = 'flagged';
      existing.guard = { ...posting.guard, duplicateOrigins: existing.sources.map((s) => s.source) };
    }
  }
  return [...byId.values()];
}

export function filterPostings(postings, filters = {}) {
  const city = normalizeForMatch(filters.city);
  const state = normalizeForMatch(filters.state);
  const modality = String(filters.modality ?? 'qualquer').toLowerCase();
  return postings.filter((p) => {
    if (modality !== 'qualquer' && p.modality !== modality
      && !(p.modality === 'multiplo' && ['remoto', 'hibrido', 'presencial'].includes(modality))) return false;
    const loc = normalizeForMatch(p.location);
    if (city && !loc.includes(city)) return false;
    if (state) {
      const tokens = loc.split(' ').filter(Boolean);
      if (!tokens.includes(state) && !loc.includes(' ' + state)) return false;
    }
    return true;
  });
}

export function sortPostings(postings) {
  return [...postings].sort((a, b) => {
    if ((b.keywordScore || 0) !== (a.keywordScore || 0)) return (b.keywordScore || 0) - (a.keywordScore || 0);
    if (a.postedAt !== b.postedAt) return a.postedAt < b.postedAt ? 1 : -1;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
}
