#!/usr/bin/env node
// [CT/GX] CLI de busca local-first de vagas públicas.
// Entrada: manifesto/--input, flags e rede opt-in (--allow-network).
// Saída: vagas aprovadas/flagged, histórico e saída JSON opcional.
// job-search.mjs ? offline-first public job search CLI.
// Local feeds (JSON, JSONL, RSS 2.0, Atom 1.0, saved HTML) work with zero
// network. Remote feeds require --allow-network and go through job-search-net.
import { existsSync, lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMainModule } from './lib/is-main-module.mjs';
import {
  LIMITS, MODALITY_FILTERS, PrivacyGateError, assertPrivacySafe,
  dedupePostings, filterPostings, normalizePosting, parseAtom, parseHtmlPosting,
  parseJsonFeedText, parseJsonlText, parseRss, parseXmlFeed, sanitizeText,
  sortPostings, validateMapping,
} from './job-search-parse.mjs';
import { NetError, fetchPublicResource, validateUrlSyntax } from './job-search-net.mjs';
import { isPostingSeen, loadActiveHistory, recordPostingsSeen } from './job-history.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const CONFIG_PATH = join(REPO_ROOT, 'config.local.json');
const MAX_LOCAL_BYTES = 8 * 1024 * 1024;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
    this.code = 'USAGE';
  }
}

const USAGE = `Uso:
  node career-tools/job-search.mjs --input <arquivo> [op\u00e7\u00f5es]
  node career-tools/job-search.mjs --sources <manifesto.json> [op\u00e7\u00f5es]

Entrada:
  --input <arquivo>      JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML salvo
  --sources <arquivo>    manifesto JSON de fontes (local-file, html, rss, atom, json-feed, json-api)
                         html = uma página de vaga (JSON-LD JobPosting ou metadados; requer --allow-network)
  --use-config           usa somente cargo_alvo/cidade/uf p\u00fablicos de config.local.json
Busca:
  --query <texto>        palavras-chave p\u00fablicas (nunca PII)
  --city <cidade>        cidade p\u00fablica
  --state <uf>           UF p\u00fablica
  --modality <valor>     remoto|hibrido|presencial|qualquer (padr\u00e3o: qualquer)
  --limit <n>            m\u00e1ximo de vagas no resultado (padr\u00e3o: 20, m\u00e1x: 100)
  --max-requests <n>     m\u00e1ximo de requisi\u00e7\u00f5es de rede (padr\u00e3o: 10, m\u00e1x: 30)
  --allow-network        habilita fontes remotas https (padr\u00e3o: somente locais)
  --dry-run              valida manifesto e gate de privacidade sem rede nem escrita
Hist\u00f3rico:
  --history <arquivo>    JSONL local de hist\u00f3rico (ignora vistas nos \u00faltimos 60 dias)
  --record-seen          grava aprovadas como vista; exige --history e n\u00e3o roda em --dry-run
Sa\u00edda:
  --out <caminho>        grava o JSON em pasta ignorada pelo Git ou tempor\u00e1ria
  --json                 imprime somente JSON determin\u00edstico em stdout
  -h, --help             mostra esta ajuda`;

const SOURCE_TYPES = new Set(['local-file', 'html', 'rss', 'atom', 'json-feed', 'json-api']);
const LOCAL_FORMATS = new Set(['auto', 'json', 'jsonl', 'rss', 'atom', 'xml', 'html']);
const COMMON_SOURCE_KEYS = new Set(['name', 'type', 'format', 'path', 'url', 'mapping', 'params', 'enabled']);
const NETWORK_TYPES = new Set(['html', 'rss', 'atom', 'json-feed', 'json-api']);
const PROTECTED_NAMES = new Set(['claude.md', 'conventions.md', 'opencode.json', 'gemini.md', '.clinerules']);
const FORBIDDEN_OUT_NAMES = new Set(['contato.local.json', 'config.local.json']);

// Flags de CLI: valores, booleanos e rede opt-in (--allow-network).
export function parseArgs(argv) {
  const args = {
    input: undefined, sources: undefined, query: undefined, city: undefined, state: undefined,
    modality: 'qualquer', limit: 20, maxRequests: 10, out: undefined,
    history: undefined, recordSeen: false,
    dryRun: false, json: false, allowNetwork: false, useConfig: false, help: false,
  };
  const valueFlags = new Map([
    ['--input', 'input'], ['--sources', 'sources'], ['--query', 'query'], ['--city', 'city'],
    ['--state', 'state'], ['--modality', 'modality'], ['--limit', 'limit'],
    ['--max-requests', 'maxRequests'], ['--out', 'out'], ['--history', 'history'],
  ]);
  const boolFlags = new Map([
    ['--dry-run', 'dryRun'], ['--json', 'json'], ['--allow-network', 'allowNetwork'],
    ['--record-seen', 'recordSeen'], ['--use-config', 'useConfig'], ['--help', 'help'], ['-h', 'help'],
  ]);
  for (let i = 0; i < argv.length; i++) {
    let token = argv[i];
    let inlineValue;
    const eq = token.indexOf('=');
    if (token.startsWith('--') && eq > 0) {
      inlineValue = token.slice(eq + 1);
      token = token.slice(0, eq);
    }
    if (boolFlags.has(token)) {
      if (inlineValue !== undefined) throw new UsageError(`argumento booleano n\u00e3o aceita valor: ${token}`);
      args[boolFlags.get(token)] = true;
      continue;
    }
    if (valueFlags.has(token)) {
      const key = valueFlags.get(token);
      let value = inlineValue;
      if (value === undefined) {
        i += 1;
        if (i >= argv.length) throw new UsageError(`falta valor para ${token}`);
        value = argv[i];
      }
      args[key] = value;
      continue;
    }
    throw new UsageError(`argumento desconhecido: ${token}`);
  }
  if (args.help) return args;
  const parseBoundedInt = (raw, name, min, max, fallback) => {
    if (raw === undefined) return fallback;
    if (!/^\d+$/.test(String(raw))) throw new UsageError(`${name} deve ser inteiro`);
    const n = Number(raw);
    if (n < min || n > max) throw new UsageError(`${name} fora do intervalo ${min}..${max}`);
    return n;
  };
  args.limit = parseBoundedInt(args.limit, '--limit', 1, 100, 20);
  args.maxRequests = parseBoundedInt(args.maxRequests, '--max-requests', 1, 30, 10);
  args.modality = String(args.modality ?? 'qualquer').toLowerCase();
  if (!MODALITY_FILTERS.includes(args.modality)) throw new UsageError(`--modality inv\u00e1lida: use ${MODALITY_FILTERS.join('|')}`);
  for (const key of ['input', 'sources', 'query', 'city', 'state', 'out', 'history']) {
    if (args[key] !== undefined) {
      if (typeof args[key] !== 'string' || args[key].trim() === '') throw new UsageError(`--${key} n\u00e3o pode ser vazio`);
      args[key] = args[key].trim();
    }
  }
  if (!args.input && !args.sources) throw new UsageError('informe --input ou --sources');
  if (args.recordSeen && !args.history) throw new UsageError('--record-seen exige --history');
  return args;
}

function isSensitiveReadPath(p) {
  const norm = String(p).replace(/\\/g, '/').toLowerCase();
  const parts = norm.split('/');
  const base = parts[parts.length - 1];
  if (['contato.local.json', 'config.local.json', 'secrets.json', '.env'].includes(base)) return true;
  if (parts.includes('career-data')) return true;
  return false;
}

function readTextFile(path, { maxBytes = MAX_LOCAL_BYTES } = {}) {
  if (isSensitiveReadPath(path)) throw new Error('arquivo privado n\u00e3o pode ser lido como entrada');
  const st = statSync(path);
  if (!st.isFile()) throw new Error('entrada n\u00e3o \u00e9 um arquivo');
  if (st.size > maxBytes) throw new Error('arquivo local excede o limite permitido');
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
}

/** Reads only allowlisted public target fields from a config file. Never contacts/PII. */
export function loadTargetConfig(configPath = CONFIG_PATH) {
  if (!existsSync(configPath)) throw new Error('config.local.json ausente para --use-config');
  let raw;
  try { raw = JSON.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('config.local.json inv\u00e1lido'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('config.local.json inv\u00e1lido');
  const pick = (key) => (typeof raw[key] === 'string' ? sanitizeText(raw[key], 120) : '');
  return { query: pick('cargo_alvo'), city: pick('cidade'), state: pick('uf') };
}

function validateParamMap(params) {
  if (params === undefined || params === null) return undefined;
  if (typeof params !== 'object' || Array.isArray(params)) throw new Error('params deve ser um objeto simples');
  const allowed = new Set(['keywords', 'city', 'state', 'modality']);
  const out = {};
  for (const [logical, target] of Object.entries(params)) {
    if (!allowed.has(logical)) throw new Error(`params: chave n\u00e3o permitida: ${logical}`);
    if (typeof target !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(target)) throw new Error(`params: nome de par\u00e2metro inv\u00e1lido para ${logical}`);
    out[logical] = target;
  }
  return out;
}

export function validateSourceManifest(manifest, manifestDir) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('manifesto deve ser objeto JSON');
  if (!Array.isArray(manifest.sources) || manifest.sources.length === 0) throw new Error('manifesto precisa de "sources" n\u00e3o vazio');
  if (manifest.sources.length > 100) throw new Error('manifesto com fontes demais (m\u00e1x: 100)');
  const sources = [];
  for (let i = 0; i < manifest.sources.length; i++) {
    const raw = manifest.sources[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`sources[${i}] inv\u00e1lido`);
    for (const key of Object.keys(raw)) {
      if (!COMMON_SOURCE_KEYS.has(key)) throw new Error(`sources[${i}]: chave n\u00e3o permitida: ${key}`);
    }
    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') throw new Error(`sources[${i}]: enabled deve ser booleano`);
    const enabled = raw.enabled !== false;
    const type = String(raw.type ?? '').toLowerCase();
    if (!SOURCE_TYPES.has(type)) throw new Error(`sources[${i}]: type inv\u00e1lido (use ${[...SOURCE_TYPES].join(', ')})`);
    const name = raw.name === undefined ? `source-${i + 1}` : sanitizeText(raw.name, LIMITS.source);
    if (!name) throw new Error(`sources[${i}]: name vazio`);
    if (type === 'local-file') {
      if (typeof raw.path !== 'string' || raw.path.trim() === '') throw new Error(`sources[${i}]: local-file exige path`);
      if (raw.url !== undefined) throw new Error(`sources[${i}]: local-file n\u00e3o aceita url`);
      const fullPath = isAbsolute(raw.path) ? raw.path : resolve(manifestDir, raw.path);
      if (isSensitiveReadPath(fullPath)) throw new Error(`sources[${i}]: arquivo privado n\u00e3o pode ser fonte`);
      const format = String(raw.format ?? 'auto').toLowerCase();
      if (!LOCAL_FORMATS.has(format)) throw new Error(`sources[${i}]: format inv\u00e1lido`);
      if (!existsSync(fullPath)) throw new Error(`sources[${i}]: arquivo local n\u00e3o encontrado`);
      const mapping = validateMapping(raw.mapping);
      if (mapping && !['json', 'jsonl', 'auto'].includes(format)) throw new Error(`sources[${i}]: mapping s\u00f3 vale para JSON/JSONL`);
      sources.push({ name, type, path: fullPath, format, mapping, enabled });
    } else {
      if (raw.path !== undefined) throw new Error(`sources[${i}]: fonte remota n\u00e3o aceita path`);
      if (typeof raw.url !== 'string' || raw.url.trim() === '') throw new Error(`sources[${i}]: fonte remota exige url`);
      if (raw.format !== undefined) throw new Error(`sources[${i}]: format s\u00f3 vale para local-file`);
      let u;
      try { u = validateUrlSyntax(raw.url); } catch (err) { throw new Error(`sources[${i}]: ${err.message}`); }
      const mapping = validateMapping(raw.mapping);
      const params = validateParamMap(raw.params);
      sources.push({ name, type, url: u.toString(), mapping, params, enabled });
    }
  }
  return sources;
}

export function loadSourcesManifest(manifestPath) {
  if (isSensitiveReadPath(manifestPath)) throw new Error('manifesto n\u00e3o pode ser arquivo privado');
  let text;
  try { text = readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''); } catch { throw new Error('n\u00e3o foi poss\u00edvel ler o manifesto'); }
  let manifest;
  try { manifest = JSON.parse(text); } catch { throw new Error('manifesto JSON inv\u00e1lido'); }
  return validateSourceManifest(manifest, dirname(resolve(manifestPath)));
}

function resolveRealWithMissing(inputPath) {
  const absolute = resolve(inputPath);
  let existing = null;
  try {
    if (lstatSync(absolute).isSymbolicLink()) throw new UsageError('--out n\u00e3o pode ser symlink');
    existing = absolute;
  } catch (err) {
    if (err instanceof UsageError) throw err;
    if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') throw err;
  }
  if (existing) return realpathSync(existing);
  const missing = [];
  let cur = absolute;
  while (!existing) {
    missing.unshift(basename(cur));
    const parent = dirname(cur);
    if (parent === cur) {
      existing = parent;
      break;
    }
    try {
      lstatSync(parent);
      existing = parent;
    } catch (err) {
      if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') throw err;
      cur = parent;
    }
  }
  return join(realpathSync(existing), ...missing);
}

// Saída só em caminho ignorado e fora de arquivos protegidos/privados.
export function validateOutPath(outArg, { repoRoot = REPO_ROOT, cwd = process.cwd(), tempRoot = tmpdir() } = {}) {
  const target = resolveRealWithMissing(resolve(cwd, outArg));
  const baseLower = target.replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (FORBIDDEN_OUT_NAMES.has(baseLower)) throw new UsageError('--out n\u00e3o pode ser contato.local.json nem config.local.json');
  if (existsSync(target) && statSync(target).isDirectory()) throw new UsageError('--out aponta para um diret\u00f3rio');
  const rootAbs = resolve(repoRoot);
  const rootResolved = existsSync(rootAbs) ? realpathSync(rootAbs) : rootAbs;
  const relRoot = relative(rootResolved, target);
  const insideRepo = relRoot !== '' && !relRoot.startsWith('..') && !isAbsolute(relRoot);
  if (insideRepo) {
    const relPosix = relRoot.split('\\').join('/');
    const lower = relPosix.toLowerCase();
    const parts = lower.split('/');
    if (parts.some((p) => p === '.git' || p === 'career-data' || p === 'third_party')) throw new UsageError('--out aponta para diret\u00f3rio protegido');
    if (PROTECTED_NAMES.has(parts[parts.length - 1])) throw new UsageError('--out n\u00e3o pode sobrescrever arquivo protegido');
    const tracked = spawnSync('git', ['ls-files', '-z', '--', relPosix], { cwd: rootResolved, encoding: 'utf8', windowsHide: true });
    if (tracked.status === 0 && tracked.stdout.length > 0) throw new UsageError('--out n\u00e3o pode ser arquivo rastreado pelo Git');
    const ignored = spawnSync('git', ['check-ignore', '-q', '--', relPosix], { cwd: rootResolved, windowsHide: true });
    if (ignored.status !== 0) throw new UsageError('--out precisa estar em pasta ignorada pelo Git ou tempor\u00e1ria');
    return target;
  }
  const tempAbs = resolve(tempRoot);
  const tempResolved = existsSync(tempAbs) ? realpathSync(tempAbs) : tempAbs;
  const relTemp = relative(tempResolved, target);
  if (relTemp === '' || relTemp.startsWith('..') || isAbsolute(relTemp)) {
    throw new UsageError('--out fora do reposit\u00f3rio s\u00f3 \u00e9 permitido em diret\u00f3rio tempor\u00e1rio');
  }
  return target;
}

function looksLikeHtml(text) {
  const head = String(text).slice(0, 500);
  return /^\s*<!doctype\s+html/i.test(head) || /<html[\s>]/i.test(head);
}

function detectFormat(text, hint, filePath) {
  const h = String(hint ?? 'auto').toLowerCase();
  if (h !== 'auto' && h !== '') return h;
  const trimmed = String(text).trimStart();
  if (looksLikeHtml(trimmed)) return 'html';
  if (/^<\?xml\b/i.test(trimmed) || /^<(rss|feed|rdf:RDF)\b/i.test(trimmed)) {
    if (/<feed\b/i.test(trimmed) && !/<rss\b/i.test(trimmed)) return 'atom';
    return 'rss';
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  const ext = String(filePath ?? '').toLowerCase();
  if (ext.endsWith('.jsonl') || ext.endsWith('.ndjson')) return 'jsonl';
  if (ext.endsWith('.rss') || ext.endsWith('.xml')) return 'rss';
  if (ext.endsWith('.atom')) return 'atom';
  if (ext.endsWith('.html') || ext.endsWith('.htm')) return 'html';
  // Heuristic: one object per line.
  const nonEmpty = trimmed.split(/\r?\n/).filter((l) => l.trim());
  if (nonEmpty.length > 1 && nonEmpty.every((l) => { try { JSON.parse(l); return true; } catch { return false; } })) return 'jsonl';
  return 'json';
}

export function parseLocalText(text, { format = 'auto', filePath = '', mapping = null } = {}) {
  const fmt = detectFormat(text, format, filePath);
  if (fmt === 'json') {
    try { return parseJsonFeedText(text, mapping); } catch (err) {
      // A .json file containing JSONL is accepted only if every line is valid JSON.
      const lines = String(text).trim().split(/\r?\n/);
      if (lines.length > 1) {
        try { return parseJsonlText(text, mapping); } catch { /* keep original error */ }
      }
      throw err;
    }
  }
  if (fmt === 'jsonl') return parseJsonlText(text, mapping);
  if (fmt === 'rss') return parseRss(text);
  if (fmt === 'atom') return parseAtom(text);
  if (fmt === 'xml') return parseXmlFeed(text);
  if (fmt === 'html') return parseHtmlPosting(text, '');
  throw new Error(`formato local n\u00e3o suportado: ${fmt}`);
}

function parseNetworkResponse(source, res) {
  const ct = String(res.contentType ?? '').toLowerCase();
  const text = String(res.text ?? '');
  const trimmed = text.trimStart();
  // Content wins over the declared type: a json-api URL that serves an HTML posting page
  // (common on ATS boards) is parsed as HTML, including JSON-LD.
  if (ct === 'text/html' || ct === 'application/xhtml+xml' || looksLikeHtml(trimmed)) {
    return parseHtmlPosting(text, res.url);
  }
  if (source.type === 'rss') return parseRss(text);
  if (source.type === 'atom') return parseAtom(text);
  if (source.type === 'json-api' || source.type === 'json-feed' || source.type === 'html'
    || ct.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJsonFeedText(text, source.mapping ?? null);
  }
  if (ct.includes('xml') || ct.includes('rss') || ct.includes('atom')) return parseXmlFeed(text);
  if (trimmed.startsWith('<')) return parseXmlFeed(text);
  return parseJsonlText(text, source.mapping ?? null);
}

function buildSourceUrl(source, params) {
  const append = source.type === 'json-api' || Boolean(source.params);
  if (!append) return source.url;
  const u = new URL(source.url);
  const pairs = [
    ['keywords', params.query],
    ['city', params.city],
    ['state', params.state],
    ['modality', params.modality === 'qualquer' ? '' : params.modality],
  ];
  for (const [logical, value] of pairs) {
    if (!value) continue;
    const key = (source.params && source.params[logical]) || logical;
    u.searchParams.set(key, value);
  }
  return u.toString();
}

function validateRunOptions(options) {
  const modality = String(options.modality ?? 'qualquer').toLowerCase();
  if (!MODALITY_FILTERS.includes(modality)) throw new UsageError(`--modality inv\u00e1lida: use ${MODALITY_FILTERS.join('|')}`);
  const limit = options.limit ?? 20;
  const maxRequests = options.maxRequests ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new UsageError('--limit deve ser inteiro entre 1 e 100');
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 30) throw new UsageError('--max-requests deve ser inteiro entre 1 e 30');
  if (options.history !== undefined && (typeof options.history !== 'string' || options.history.trim() === '')) throw new UsageError('--history n\u00e3o pode ser vazio');
  if (options.recordSeen && options.history === undefined) throw new UsageError('--record-seen exige --history');
  if (!options.input && !options.sources) throw new UsageError('informe --input ou --sources');
  return { modality, limit, maxRequests };
}

// Fluxo principal: lê fontes locais/rede opt-in, filtra e devolve o resultado.
export async function runJobSearch(options = {}) {
  const repoRoot = resolve(options.repoRoot ?? REPO_ROOT);
  const cwd = options.cwd ?? process.cwd();
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const generatedAt = now();
  const { modality, limit, maxRequests } = validateRunOptions(options);
  const args = {
    input: options.input, sources: options.sources,
    query: typeof options.query === 'string' ? options.query.trim() : '',
    city: typeof options.city === 'string' ? options.city.trim() : '',
    state: typeof options.state === 'string' ? options.state.trim() : '',
    modality, limit, maxRequests,
    out: options.out,
    history: typeof options.history === 'string' ? options.history.trim() : options.history,
    recordSeen: Boolean(options.recordSeen),
    dryRun: Boolean(options.dryRun), json: Boolean(options.json),
    allowNetwork: Boolean(options.allowNetwork), useConfig: Boolean(options.useConfig),
  };

  if (args.useConfig) {
    const configPath = options.configPath ?? join(repoRoot, 'config.local.json');
    const cfg = loadTargetConfig(configPath);
    if (!args.query) args.query = cfg.query;
    if (!args.city) args.city = cfg.city;
    if (!args.state) args.state = cfg.state;
  }

  // Privacy gate runs before manifest URL handling, network or any write.
  assertPrivacySafe({ query: args.query, city: args.city, state: args.state, modality: args.modality });

  let manifestSources = [];
  if (args.sources) {
    manifestSources = loadSourcesManifest(resolve(cwd, args.sources));
    for (const source of manifestSources) {
      if (source.url) assertPrivacySafe({ url: source.url });
    }
  }

  let inputPath = null;
  if (args.input) {
    inputPath = resolve(cwd, args.input);
    if (isSensitiveReadPath(inputPath)) throw new UsageError('--input n\u00e3o pode ler arquivo privado');
    if (!existsSync(inputPath) || !statSync(inputPath).isFile()) throw new UsageError('--input n\u00e3o encontrado');
  }

  if (args.out !== undefined) validateOutPath(args.out, { repoRoot, cwd });

  let historyEntries = [];
  if (args.history !== undefined) {
    historyEntries = loadActiveHistory(args.history, { repoRoot, cwd, now: generatedAt });
  }

  const planned = [
    ...(inputPath ? [{ name: 'input', type: 'local-file', enabled: true }] : []),
    ...manifestSources.map((s) => ({ name: s.name, type: s.type, enabled: s.enabled && (s.type === 'local-file' || args.allowNetwork) })),
  ];
  if (args.dryRun) {
    return {
      schema: 'anbu.job-search.v1',
      mode: 'dry-run',
      generatedAt,
      params: { query: args.query, city: args.city, state: args.state, modality: args.modality, limit: args.limit, maxRequests: args.maxRequests },
      networkAllowed: args.allowNetwork,
      sources: planned,
      wouldFetch: planned.filter((s) => s.enabled && s.type !== 'local-file').length,
    };
  }

  const allSources = [];
  if (inputPath) allSources.push({ name: 'input', type: 'local-file', path: inputPath, format: 'auto', mapping: null });
  allSources.push(...manifestSources);

  const netOptions = {};
  if (options.fetchImpl) netOptions.fetchImpl = options.fetchImpl;
  if (options.lookupImpl) netOptions.lookupImpl = options.lookupImpl;
  if (options._testMinIntervalMs !== undefined) netOptions._testMinIntervalMs = options._testMinIntervalMs;
  if (options._testMaxBytes !== undefined) netOptions.maxBytes = options._testMaxBytes;
  if (options._testTimeoutMs !== undefined) netOptions.timeoutMs = options._testTimeoutMs;

  const rawPool = [];
  const blocked = [];
  const skipped = [];
  let requests = 0;

  for (const source of allSources) {
    let raws;
    try {
      if (source.enabled === false) { skipped.push({ source: source.name, reason: 'disabled' }); continue; }
      if (source.type === 'local-file') {
        const text = readTextFile(source.path);
        raws = parseLocalText(text, { format: source.format ?? 'auto', filePath: source.path, mapping: source.mapping ?? null });
      } else {
        if (!args.allowNetwork) { skipped.push({ source: source.name, reason: 'network-disabled' }); continue; }
        if (requests >= args.maxRequests) { skipped.push({ source: source.name, reason: 'max-requests' }); continue; }
        const targetUrl = buildSourceUrl(source, args);
        assertPrivacySafe({ url: targetUrl });
        requests += 1;
        const res = await fetchPublicResource(targetUrl, netOptions);
        raws = parseNetworkResponse(source, res);
      }
    } catch (err) {
      if (err instanceof PrivacyGateError) throw err;
      blocked.push({ source: source.name, error: err?.code || err?.name || 'ERROR', message: sanitizeText(err?.message ?? 'erro', 200) });
      continue;
    }
    for (const raw of raws) {
      try {
        rawPool.push(normalizePosting(raw, { source: source.name, fetchedAt: generatedAt, query: args.query }));
      } catch (err) {
        blocked.push({ source: source.name, error: err?.code || err?.name || 'GUARD_ERROR', message: sanitizeText(err?.message ?? 'erro no posting-guard', 200) });
      }
    }
  }

  const merged = dedupePostings(rawPool);
  const filtered = sortPostings(filterPostings(merged, { city: args.city, state: args.state, modality: args.modality }));
  const unseen = args.history !== undefined ? filtered.filter((p) => !isPostingSeen(p, historyEntries)) : filtered;
  const skippedSeen = filtered.length - unseen.length;
  const selected = unseen.slice(0, args.limit);
  const approved = selected.filter((p) => p.status !== 'flagged');
  const flagged = selected.filter((p) => p.status === 'flagged');
  if (args.recordSeen && approved.length > 0) {
    recordPostingsSeen(approved, args.history, { repoRoot, cwd, now: generatedAt });
  }
  return {
    schema: 'anbu.job-search.v1',
    mode: 'search',
    generatedAt,
    params: { query: args.query, city: args.city, state: args.state, modality: args.modality, limit: args.limit, maxRequests: args.maxRequests },
    summary: {
      total: selected.length,
      approved: approved.length,
      flagged: flagged.length,
      blocked: blocked.length,
      skipped: skipped.length,
      skippedSeen,
      duplicatesMerged: merged.reduce((sum, p) => sum + (p.duplicatesMerged || 0), 0),
      networkRequests: requests,
    },
    approved,
    flagged,
    blocked,
    skipped,
  };
}

function formatPostingLine(label, posting) {
  const title = posting.title || '(sem t\u00edtulo)';
  const company = posting.company ? ` \u2014 ${posting.company}` : '';
  const location = posting.location ? ` (${posting.location})` : '';
  const url = posting.sourceUrl ? ` ${posting.sourceUrl}` : '';
  return `[${label}] ${title}${company}${location} [${posting.modality}]${url}`;
}

function formatDryRun(result) {
  const lines = [
    'dry-run: nenhuma rede e nenhuma escrita executadas',
    `allow-network=${result.networkAllowed} wouldFetch=${result.wouldFetch}`,
  ];
  for (const source of result.sources) {
    lines.push(`- ${source.name} (${source.type}) ${source.enabled ? 'habilitada' : 'desabilitada'}`);
  }
  return lines.join('\n');
}

function formatSummary(result) {
  const s = result.summary;
  const lines = [
    `vagas=${s.total} aprovadas=${s.approved} sinalizadas=${s.flagged} bloqueadas=${s.blocked} ignoradas=${s.skipped} duplicadas=${s.duplicatesMerged} rede=${s.networkRequests}${s.skippedSeen ? ` historico=${s.skippedSeen}` : ''}`,
  ];
  for (const p of result.approved) lines.push(formatPostingLine('approved', p));
  for (const p of result.flagged) lines.push(formatPostingLine('flagged', p));
  for (const b of result.blocked) lines.push(`[blocked] ${b.source}: ${b.error}`);
  for (const k of result.skipped) lines.push(`[skipped] ${k.source}: ${k.reason}`);
  return lines.join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`erro: ${err.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  try {
    // CLI defers --record-seen until after --out succeeds so exit != 0 never records.
    const result = await runJobSearch({ ...args, recordSeen: false });
    if (args.dryRun) {
      process.stdout.write((args.json ? JSON.stringify(result, null, 2) : formatDryRun(result)) + '\n');
      return 0;
    }
    if (args.out) {
      const outPath = validateOutPath(args.out);
      writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
    }
    if (args.recordSeen && result.approved.length > 0) {
      recordPostingsSeen(result.approved, args.history, { now: result.generatedAt });
    }
    process.stdout.write((args.json ? JSON.stringify(result, null, 2) : formatSummary(result)) + '\n');
    return 0;
  } catch (err) {
    if (err instanceof PrivacyGateError) {
      process.stderr.write(`erro: ${err.message}\n`);
      return 2;
    }
    process.stderr.write(`erro: ${sanitizeText(err?.message ?? 'falha', 300)}\n`);
    return 2;
  }
}

if (isMainModule(import.meta.url)) {
  process.exit(await main());
}
