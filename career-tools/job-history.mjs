#!/usr/bin/env node
// [CT/GX] Histórico local de vagas em JSONL (metadados sem PII).
// Entrada: comandos de registro/consulta/expiração e flags de CLI.
// Saída: estado em career-data/vagas-historico.local.jsonl + JSON/CLI.
// job-history.mjs — histórico local de vagas em JSONL (metadados, sem PII).
// Zero dependências npm. Arquivo sugerido: career-data/vagas-historico.local.jsonl.
import {
  chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMainModule } from './lib/is-main-module.mjs';
import {
  LIMITS, PrivacyGateError, assertPrivacySafe, normalizeForMatch, normalizeSourceUrl, sanitizeText,
} from './job-search-parse.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..');
export const DEFAULT_HISTORY_REL = 'career-data/vagas-historico.local.jsonl';
export const DEFAULT_HISTORY_PATH = join(REPO_ROOT, DEFAULT_HISTORY_REL);
// Status possíveis; inscrita nunca expira.
export const STATUSES = ['vista', 'descartada', 'inscrita'];
// TTL padrão de 60 dias para vista/descartada.
export const DEFAULT_TTL_DAYS = 60;
export const MAX_TTL_DAYS = 3650;
export const MAX_HISTORY_BYTES = 8 * 1024 * 1024;

const ENTRY_KEYS = ['id', 'canonicalUrl', 'companyKey', 'titleKey', 'company', 'title', 'motivo', 'status', 'seenAt', 'updatedAt'];
const PROTECTED_NAMES = new Set([
  'claude.md', 'conventions.md', 'opencode.json', 'gemini.md', '.clinerules', 'agents.md',
]);
const PRIVATE_NAMES = new Set(['contato.local.json', 'config.local.json', 'secrets.json', '.env']);
const BLOCKED_SEGMENTS = new Set(['.git', 'third_party']);
const ID_LIMIT = 128;
const REASON_LIMIT = 300;

export class HistoryError extends Error {
  constructor(message, code = 'HISTORY_ERROR') {
    super(message);
    this.name = 'HistoryError';
    this.code = code;
  }
}

function isValidIsoUtc(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const se = Number(m[6]);
  const ms = Number((m[7] ?? '0').padEnd(3, '0'));
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  dt.setUTCHours(h, mi, se, ms);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
    && dt.getUTCHours() === h && dt.getUTCMinutes() === mi && dt.getUTCSeconds() === se
    && dt.getUTCMilliseconds() === ms;
}

function normalizeNow(now) {
  let value = now;
  if (typeof now === 'function') value = now();
  if (value instanceof Date) value = value.toISOString();
  if (value === undefined || value === null) return new Date().toISOString();
  if (!isValidIsoUtc(value)) throw new HistoryError('data/hora inválida', 'HISTORY_USAGE');
  return value;
}

export function validateTtlDays(value, { fallback = DEFAULT_TTL_DAYS } = {}) {
  if (value === undefined) return fallback;
  const text = String(value);
  if (!/^\d+$/.test(text)) throw new HistoryError(`--ttl-days deve ser inteiro entre 0 e ${MAX_TTL_DAYS}`, 'HISTORY_USAGE');
  const n = Number(text);
  if (n < 0 || n > MAX_TTL_DAYS) throw new HistoryError(`--ttl-days deve ser inteiro entre 0 e ${MAX_TTL_DAYS}`, 'HISTORY_USAGE');
  return n;
}

function resolveHistoryTarget(candidate) {
  const abs = resolve(candidate);
  const { root } = parse(abs);
  const parts = abs.slice(root.length).split(/[\\/]+/).filter(Boolean);
  let cur = root;
  let existing = root;
  let missing = [];
  for (let i = 0; i < parts.length; i++) {
    const next = join(cur, parts[i]);
    let st;
    try {
      st = lstatSync(next);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        missing = parts.slice(i);
        break;
      }
      if (err?.code === 'ENOTDIR') throw new HistoryError('caminho do histórico inválido', 'HISTORY_PATH');
      throw new HistoryError('não foi possível inspecionar o caminho do histórico', 'HISTORY_IO');
    }
    if (st.isSymbolicLink()) throw new HistoryError('histórico não pode usar symlink', 'HISTORY_SYMLINK');
    cur = next;
    existing = next;
  }
  if (missing.length === 0) {
    let st;
    try { st = lstatSync(existing); } catch { throw new HistoryError('não foi possível inspecionar o caminho do histórico', 'HISTORY_IO'); }
    if (st.isDirectory()) throw new HistoryError('histórico aponta para um diretório', 'HISTORY_DIR');
    try { return realpathSync(existing); } catch { throw new HistoryError('caminho do histórico inválido', 'HISTORY_PATH'); }
  }
  let stExisting;
  try { stExisting = statSync(existing); } catch { throw new HistoryError('caminho do histórico inválido', 'HISTORY_PATH'); }
  if (!stExisting.isDirectory()) throw new HistoryError('caminho do histórico inválido', 'HISTORY_PATH');
  let realExisting;
  try { realExisting = realpathSync(existing); } catch { throw new HistoryError('caminho do histórico inválido', 'HISTORY_PATH'); }
  return join(realExisting, ...missing);
}

// Recusa caminhos rastreados, privados, não ignorados ou fora do repo.
export function validateHistoryPath(filePath, { repoRoot = REPO_ROOT, cwd = process.cwd(), tempRoot = tmpdir() } = {}) {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new HistoryError('caminho do histórico não pode ser vazio', 'HISTORY_USAGE');
  }
  const target = resolveHistoryTarget(resolve(cwd, filePath.trim()));
  const baseLower = basename(target).toLowerCase();
  if (PRIVATE_NAMES.has(baseLower) || baseLower.startsWith('.env.') || baseLower.endsWith('.local.json')) {
    throw new HistoryError('histórico não pode usar arquivo privado', 'HISTORY_PRIVATE_PATH');
  }
  if (PROTECTED_NAMES.has(baseLower)) {
    throw new HistoryError('histórico não pode usar arquivo protegido', 'HISTORY_PROTECTED_PATH');
  }
  const rootAbs = resolve(repoRoot);
  const rootResolved = existsSync(rootAbs) ? realpathSync(rootAbs) : rootAbs;
  const relRoot = relative(rootResolved, target);
  const insideRepo = relRoot !== '' && !relRoot.startsWith('..') && !isAbsolute(relRoot);
  if (insideRepo) {
    const relPosix = relRoot.split('\\').join('/');
    const parts = relPosix.toLowerCase().split('/');
    if (parts.some((p) => BLOCKED_SEGMENTS.has(p))) {
      throw new HistoryError('histórico aponta para diretório protegido', 'HISTORY_PROTECTED_PATH');
    }
    const tracked = spawnSync('git', ['ls-files', '-z', '--', relPosix], { cwd: rootResolved, encoding: 'utf8', windowsHide: true });
    if (tracked.status === 0 && tracked.stdout.length > 0) {
      throw new HistoryError('histórico não pode ser arquivo rastreado pelo Git', 'HISTORY_TRACKED');
    }
    const ignored = spawnSync('git', ['check-ignore', '-q', '--', relPosix], { cwd: rootResolved, windowsHide: true });
    if (ignored.status !== 0) {
      throw new HistoryError('histórico precisa estar em arquivo ignorado pelo Git', 'HISTORY_NOT_IGNORED');
    }
    return target;
  }
  const tempAbs = resolve(tempRoot);
  const tempResolved = existsSync(tempAbs) ? realpathSync(tempAbs) : tempAbs;
  const relTemp = relative(tempResolved, target);
  if (relTemp === '' || relTemp.startsWith('..') || isAbsolute(relTemp)) {
    throw new HistoryError('histórico fora do repositório só é permitido em diretório temporário', 'HISTORY_OUTSIDE_TEMP');
  }
  return target;
}

function orderedEntry(entry) {
  return {
    id: entry.id ?? '',
    canonicalUrl: entry.canonicalUrl ?? '',
    companyKey: entry.companyKey ?? '',
    titleKey: entry.titleKey ?? '',
    company: entry.company ?? '',
    title: entry.title ?? '',
    ...(entry.motivo ? { motivo: entry.motivo } : {}),
    status: entry.status,
    seenAt: entry.seenAt,
    updatedAt: entry.updatedAt,
  };
}

function gateEntryPii(entry) {
  assertPrivacySafe({
    id: entry.id,
    canonicalUrl: entry.canonicalUrl,
    companyKey: entry.companyKey,
    titleKey: entry.titleKey,
    company: entry.company,
    title: entry.title,
    motivo: entry.motivo,
  });
}

function sanitizeStoredEntry(raw, lineNumber) {
  const label = `linha ${lineNumber}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HistoryError(`histórico corrompido: ${label} não é objeto`, 'HISTORY_CORRUPT');
  }
  for (const key of Object.keys(raw)) {
    if (!ENTRY_KEYS.includes(key)) {
      throw new HistoryError(`histórico corrompido: campo desconhecido em ${label}`, 'HISTORY_CORRUPT');
    }
  }
  for (const key of ENTRY_KEYS) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') {
      throw new HistoryError(`histórico corrompido: tipo inválido em ${label}`, 'HISTORY_CORRUPT');
    }
  }
  if (!STATUSES.includes(raw.status)) {
    throw new HistoryError(`histórico corrompido: status inválido em ${label}`, 'HISTORY_CORRUPT');
  }
  if (!isValidIsoUtc(raw.seenAt) || !isValidIsoUtc(raw.updatedAt)) {
    throw new HistoryError(`histórico corrompido: data inválida em ${label}`, 'HISTORY_CORRUPT');
  }
  const rawUrl = raw.canonicalUrl ?? '';
  const canonicalUrl = normalizeSourceUrl(rawUrl);
  if (rawUrl.trim() !== '' && canonicalUrl === '') {
    throw new HistoryError(`histórico corrompido: URL inválida em ${label}`, 'HISTORY_CORRUPT');
  }
  const company = sanitizeText(raw.company ?? '', LIMITS.company);
  const title = sanitizeText(raw.title ?? '', LIMITS.title);
  const motivo = sanitizeText(raw.motivo ?? '', REASON_LIMIT).trim();
  const entry = orderedEntry({
    id: sanitizeText(raw.id ?? '', ID_LIMIT).trim(),
    canonicalUrl,
    companyKey: normalizeForMatch(raw.companyKey || company),
    titleKey: normalizeForMatch(raw.titleKey || title),
    company,
    title,
    motivo,
    status: raw.status,
    seenAt: raw.seenAt,
    updatedAt: raw.updatedAt,
  });
  gateEntryPii(entry);
  if (!entry.id && !entry.canonicalUrl && !(entry.companyKey && entry.titleKey)) {
    throw new HistoryError(`histórico corrompido: ${label} sem identificador`, 'HISTORY_CORRUPT');
  }
  return entry;
}

function readHistoryAt(target) {
  if (!existsSync(target)) return { exists: false, entries: [] };
  let st;
  try { st = statSync(target); } catch { throw new HistoryError('não foi possível ler o histórico', 'HISTORY_IO'); }
  if (!st.isFile()) throw new HistoryError('histórico não é um arquivo', 'HISTORY_PATH');
  if (st.size > MAX_HISTORY_BYTES) throw new HistoryError('histórico excede o limite de tamanho', 'HISTORY_TOO_LARGE');
  let text;
  try { text = readFileSync(target, 'utf8'); } catch { throw new HistoryError('não foi possível ler o histórico', 'HISTORY_IO'); }
  text = text.replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '') continue;
    let raw;
    try {
      raw = JSON.parse(lines[i]);
    } catch {
      throw new HistoryError(`histórico JSONL corrompido na linha ${i + 1}`, 'HISTORY_CORRUPT');
    }
    entries.push(sanitizeStoredEntry(raw, i + 1));
  }
  return { exists: true, entries };
}

export function readHistory(filePath, options = {}) {
  const path = validateHistoryPath(filePath, options);
  const { exists, entries } = readHistoryAt(path);
  return { path, exists, entries };
}

export function isEntryActive(entry, options = {}) {
  if (!entry || !STATUSES.includes(entry.status)) return false;
  if (entry.status === 'inscrita') return true;
  const nowIso = normalizeNow(options.now);
  const ttlDays = validateTtlDays(options.ttlDays);
  const age = Date.parse(nowIso) - Date.parse(entry.updatedAt);
  return Number.isFinite(age) && age <= ttlDays * 24 * 60 * 60 * 1000;
}

export function filterActiveEntries(entries, options = {}) {
  const nowIso = normalizeNow(options.now);
  const ttlDays = validateTtlDays(options.ttlDays);
  return entries.filter((entry) => isEntryActive(entry, { now: nowIso, ttlDays }));
}

export function loadActiveHistory(filePath, options = {}) {
  const { entries } = readHistory(filePath, options);
  return filterActiveEntries(entries, options);
}

export function entriesMatch(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  if (a.canonicalUrl && b.canonicalUrl && a.canonicalUrl === b.canonicalUrl) return true;
  if (a.companyKey && b.companyKey && a.titleKey && b.titleKey
    && a.companyKey === b.companyKey && a.titleKey === b.titleKey) return true;
  return false;
}

export function isPostingSeen(posting, entries) {
  if (!posting || typeof posting !== 'object' || !Array.isArray(entries) || entries.length === 0) return false;
  const candidate = {
    id: typeof posting.id === 'string' ? posting.id.trim() : '',
    canonicalUrl: normalizeSourceUrl(posting.canonicalUrl ?? posting.sourceUrl ?? posting.url ?? ''),
    companyKey: normalizeForMatch(posting.company ?? posting.companyKey ?? ''),
    titleKey: normalizeForMatch(posting.title ?? posting.titleKey ?? ''),
  };
  return entries.some((entry) => entriesMatch(candidate, entry));
}

function buildEntry(raw, { nowIso }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HistoryError('entrada de histórico inválida', 'HISTORY_USAGE');
  }
  const status = raw.status === undefined ? 'vista' : raw.status;
  if (!STATUSES.includes(status)) throw new HistoryError('status inválido (use vista|descartada|inscrita)', 'HISTORY_USAGE');
  const rawId = typeof raw.id === 'string' ? raw.id : '';
  const rawUrl = typeof (raw.canonicalUrl ?? raw.sourceUrl ?? raw.url) === 'string'
    ? (raw.canonicalUrl ?? raw.sourceUrl ?? raw.url)
    : '';
  const rawCompany = typeof raw.company === 'string' ? raw.company : '';
  const rawTitle = typeof raw.title === 'string' ? raw.title : '';
  const rawMotivo = typeof raw.motivo === 'string' ? raw.motivo : '';
  const rawCompanyKey = typeof raw.companyKey === 'string' ? raw.companyKey : '';
  const rawTitleKey = typeof raw.titleKey === 'string' ? raw.titleKey : '';
  const seenAt = raw.seenAt === undefined ? nowIso : raw.seenAt;
  const updatedAt = raw.updatedAt === undefined ? nowIso : raw.updatedAt;
  if (!isValidIsoUtc(seenAt)) throw new HistoryError('seenAt inválido', 'HISTORY_USAGE');
  if (!isValidIsoUtc(updatedAt)) throw new HistoryError('updatedAt inválido', 'HISTORY_USAGE');
  assertPrivacySafe({
    id: rawId,
    canonicalUrl: rawUrl,
    company: rawCompany,
    title: rawTitle,
    motivo: rawMotivo,
    companyKey: rawCompanyKey,
    titleKey: rawTitleKey,
  });
  const id = sanitizeText(rawId, ID_LIMIT).trim();
  const canonicalUrl = normalizeSourceUrl(rawUrl);
  if (rawUrl.trim() !== '' && canonicalUrl === '') throw new HistoryError('URL canônica inválida', 'HISTORY_USAGE');
  const company = sanitizeText(rawCompany, LIMITS.company);
  const title = sanitizeText(rawTitle, LIMITS.title);
  const motivo = sanitizeText(rawMotivo, REASON_LIMIT).trim();
  const companyKey = normalizeForMatch(company || rawCompanyKey);
  const titleKey = normalizeForMatch(title || rawTitleKey);
  const entry = orderedEntry({
    id,
    canonicalUrl,
    companyKey,
    titleKey,
    company,
    title,
    motivo,
    status,
    seenAt,
    updatedAt,
  });
  gateEntryPii(entry);
  if (!entry.id && !entry.canonicalUrl && !(entry.companyKey && entry.titleKey)) {
    throw new HistoryError('registro precisa de id, URL ou empresa e título', 'HISTORY_USAGE');
  }
  return entry;
}

function mergeGroup(group, incoming, { preserveStatus, allowDowngrade = false, nowIso, ttlDays }) {
  const base = orderedEntry(group.length > 0 ? group[0] : incoming);
  const fields = ['id', 'canonicalUrl', 'companyKey', 'titleKey', 'company', 'title', 'motivo'];
  for (const other of group.slice(1)) {
    for (const field of fields) {
      if (!base[field] && other[field]) base[field] = other[field];
    }
    if (Date.parse(other.seenAt) < Date.parse(base.seenAt)) base.seenAt = other.seenAt;
  }
  if (group.length > 0) {
    for (const field of fields) {
      if (!base[field] && incoming[field]) base[field] = incoming[field];
    }
    if (incoming.motivo) base.motivo = incoming.motivo;
    if (Date.parse(incoming.seenAt) < Date.parse(base.seenAt)) base.seenAt = incoming.seenAt;
  }
  if (!base.companyKey) base.companyKey = normalizeForMatch(base.company);
  if (!base.titleKey) base.titleKey = normalizeForMatch(base.title);
  if (preserveStatus && group.length > 0) {
    const active = group.filter((entry) => isEntryActive(entry, { now: nowIso, ttlDays }));
    if (active.length > 0) {
      const statuses = active.map((entry) => entry.status);
      if (statuses.includes('inscrita')) base.status = 'inscrita';
      else if (statuses.includes('descartada')) base.status = 'descartada';
      else base.status = 'vista';
      let latest = group[0].updatedAt;
      for (const entry of group.slice(1)) {
        if (Date.parse(entry.updatedAt) > Date.parse(latest)) latest = entry.updatedAt;
      }
      base.updatedAt = latest;
    } else {
      base.status = incoming.status;
      base.updatedAt = incoming.updatedAt;
    }
  } else {
    if (group.length > 0 && !allowDowngrade && incoming.status !== 'inscrita'
      && group.some((entry) => entry.status === 'inscrita')) {
      throw new HistoryError(`registro inscrito n\u00e3o pode ser rebaixado para ${incoming.status} sem --force-status`, 'HISTORY_USAGE');
    }
    if (group.length > 0) {
      let latest = group[0].updatedAt;
      for (const entry of group.slice(1)) {
        if (Date.parse(entry.updatedAt) > Date.parse(latest)) latest = entry.updatedAt;
      }
      base.updatedAt = Date.parse(incoming.updatedAt) > Date.parse(latest) ? incoming.updatedAt : latest;
    }
    base.status = incoming.status;
  }
  return orderedEntry(base);
}

function writeHistory(target, entries) {
  const dir = dirname(target);
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    throw new HistoryError('não foi possível criar o diretório do histórico', 'HISTORY_IO');
  }
  const text = entries.length > 0
    ? entries.map((entry) => JSON.stringify(orderedEntry(entry))).join('\n') + '\n'
    : '';
  const tmp = join(dir, `.${basename(target)}.${process.pid}.${Date.now()}.${randomBytes(6).toString('hex')}.tmp`);
  let fd;
  try {
    fd = openSync(tmp, 'wx', 0o600);
    writeFileSync(fd, text, 'utf8');
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    if (process.platform !== 'win32') chmodSync(tmp, 0o600);
    renameSync(tmp, target);
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* best effort */ }
    }
    try { unlinkSync(tmp); } catch { /* best effort */ }
    if (err instanceof HistoryError) throw err;
    throw new HistoryError('não foi possível gravar o histórico', 'HISTORY_IO');
  }
}

export function recordHistoryEntries(inputs, filePath, options = {}) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  const target = validateHistoryPath(filePath, options);
  if (list.length === 0) {
    return { path: target, entries: [], total: 0, created: 0, updated: 0, recorded: [] };
  }
  const ttlDays = validateTtlDays(options.ttlDays);
  const nowIso = normalizeNow(options.now);
  const preserveStatus = Boolean(options.preserveStatus);
  const allowDowngrade = Boolean(options.allowDowngrade);
  const incomingEntries = list.map((raw) => buildEntry(raw, { nowIso }));
  const { entries: existing } = readHistoryAt(target);
  const original = existing.map((entry) => orderedEntry(entry));
  let current = existing.map((entry) => orderedEntry(entry));
  const recorded = [];
  let created = 0;
  let updated = 0;
  for (const incoming of incomingEntries) {
    const groupSet = new Set(current.filter((entry) => entriesMatch(entry, incoming)));
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const entry of current) {
        if (groupSet.has(entry)) continue;
        if ([...groupSet].some((matched) => entriesMatch(matched, entry))) {
          groupSet.add(entry);
          expanded = true;
        }
      }
    }
    const group = current.filter((entry) => groupSet.has(entry));
    const merged = mergeGroup(group, incoming, { preserveStatus, allowDowngrade, nowIso, ttlDays });
    recorded.push(merged);
    if (group.length === 0) {
      current = [...current, merged];
      created += 1;
    } else {
      const next = [];
      let inserted = false;
      for (const entry of current) {
        if (!groupSet.has(entry)) {
          next.push(entry);
          continue;
        }
        if (!inserted) {
          next.push(merged);
          inserted = true;
        }
      }
      current = next;
      updated += 1;
    }
  }
  const pruned = current.filter((entry) => isEntryActive(entry, { now: nowIso, ttlDays }));
  const unchanged = pruned.length === original.length
    && pruned.every((entry, index) => JSON.stringify(entry) === JSON.stringify(original[index]));
  if (!unchanged) writeHistory(target, pruned);
  const kept = new Set(pruned);
  return {
    path: target,
    entries: pruned,
    total: pruned.length,
    created,
    updated,
    recorded: recorded.filter((entry) => kept.has(entry)),
  };
}

export function recordHistoryEntry(input, filePath, options = {}) {
  const res = recordHistoryEntries([input], filePath, options);
  return { ...res, entry: res.recorded[0] ?? null };
}

export function recordPostingsSeen(postings, filePath, options = {}) {
  const list = Array.isArray(postings) ? postings : [];
  const candidates = list.filter((posting) => posting && posting.status !== 'flagged');
  const target = validateHistoryPath(filePath, options);
  if (candidates.length === 0) {
    return { path: target, entries: [], total: 0, created: 0, updated: 0, recorded: [] };
  }
  const nowIso = normalizeNow(options.now);
  const inputs = candidates.map((posting) => ({
    id: posting.id,
    canonicalUrl: posting.sourceUrl ?? posting.canonicalUrl ?? '',
    company: posting.company ?? '',
    title: posting.title ?? '',
    status: 'vista',
    seenAt: nowIso,
    updatedAt: nowIso,
  }));
  return recordHistoryEntries(inputs, filePath, { ...options, now: nowIso, preserveStatus: true });
}

function countByStatus(entries) {
  const out = { vista: 0, descartada: 0, inscrita: 0 };
  for (const entry of entries) {
    if (Object.prototype.hasOwnProperty.call(out, entry.status)) out[entry.status] += 1;
  }
  return out;
}

const USAGE = `Uso:
  node career-tools/job-history.mjs check [--file <caminho>] [--ttl-days 60] [--json]
  node career-tools/job-history.mjs record --status vista|descartada|inscrita [opções]
  node career-tools/job-history.mjs list [--file <caminho>] [--ttl-days 60] [--json]
  node career-tools/job-history.mjs stats [--file <caminho>] [--ttl-days 60] [--json]

Arquivo padrão: ${DEFAULT_HISTORY_REL} (ignorado pelo Git).
O histórico grava só metadados: id, canonicalUrl, companyKey, titleKey, company,
title, motivo (opcional), status, seenAt e updatedAt. Nunca grava descrição, currículo ou PII.
--ttl-days (padrão 60) expira apenas vista/descartada; inscrita nunca expira.

Record:
  --status <valor>       vista|descartada|inscrita (obrigatório)
  --id <id>              id canônico da vaga (opcional se houver URL ou empresa+título)
  --url <url>            URL pública canônica
  --company <texto>      empresa
  --title <texto>        título da vaga
  --motivo <texto>       motivo opcional, especialmente para descartada
  --file <caminho>       caminho do JSONL (também aceita --history)
  --force-status         permite rebaixar inscrita para vista/descartada no record manual
  --json                 imprime somente JSON determinístico em stdout
  -h, --help             mostra esta ajuda`;

const VALUE_FLAGS = new Map([
  ['--file', 'file'],
  ['--history', 'file'],
  ['--ttl-days', 'ttlDays'],
  ['--status', 'status'],
  ['--id', 'id'],
  ['--url', 'url'],
  ['--company', 'company'],
  ['--title', 'title'],
  ['--motivo', 'motivo'],
  ['--reason', 'motivo'],
]);
const BOOL_FLAGS = new Map([['--json', 'json'], ['--help', 'help'], ['-h', 'help'], ['--force-status', 'forceStatus']]);
const COMMANDS = new Set(['check', 'record', 'list', 'stats']);

// Flags de CLI para registrar, consultar e expirar entradas do histórico.
export function parseCliArgs(argv) {
  const args = {
    command: undefined, file: undefined, ttlDays: undefined, status: undefined,
    id: undefined, url: undefined, company: undefined, title: undefined, motivo: undefined,
    forceStatus: false, json: false, help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    let token = argv[i];
    let inlineValue;
    const eq = token.indexOf('=');
    if (token.startsWith('--') && eq > 0) {
      inlineValue = token.slice(eq + 1);
      token = token.slice(0, eq);
    }
    if (BOOL_FLAGS.has(token)) {
      if (inlineValue !== undefined) throw new HistoryError(`argumento booleano não aceita valor: ${token}`, 'HISTORY_USAGE');
      args[BOOL_FLAGS.get(token)] = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const key = VALUE_FLAGS.get(token);
      let value = inlineValue;
      if (value === undefined) {
        i += 1;
        if (i >= argv.length) throw new HistoryError(`falta valor para ${token}`, 'HISTORY_USAGE');
        value = argv[i];
      }
      if (typeof value !== 'string' || value.trim() === '') throw new HistoryError(`valor vazio para ${token}`, 'HISTORY_USAGE');
      args[key] = value.trim();
      continue;
    }
    if (!token.startsWith('-') && args.command === undefined) {
      if (!COMMANDS.has(token)) throw new HistoryError('comando inválido (use check|record|list|stats)', 'HISTORY_USAGE');
      args.command = token;
      continue;
    }
    throw new HistoryError('argumento desconhecido', 'HISTORY_USAGE');
  }
  return args;
}

function emitError(err) {
  const message = err instanceof PrivacyGateError ? err.message : sanitizeText(err?.message ?? 'falha', 300);
  process.stderr.write(`erro: ${message}\n`);
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseCliArgs(argv);
  } catch (err) {
    emitError(err);
    return 2;
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (!args.command) {
    process.stderr.write('erro: comando ausente (use check|record|list|stats)\n');
    return 2;
  }
  try {
    const ttlDays = validateTtlDays(args.ttlDays);
    const file = args.file ?? DEFAULT_HISTORY_PATH;
    const nowIso = new Date().toISOString();
    if (args.command === 'record') {
      if (!args.status) throw new HistoryError('record exige --status vista|descartada|inscrita', 'HISTORY_USAGE');
      const res = recordHistoryEntry({
        id: args.id,
        canonicalUrl: args.url,
        company: args.company,
        title: args.title,
        motivo: args.motivo,
        status: args.status,
        seenAt: nowIso,
        updatedAt: nowIso,
      }, file, { ttlDays, now: nowIso, allowDowngrade: Boolean(args.forceStatus) });
      if (args.json) {
        process.stdout.write(JSON.stringify({
          ok: true, path: res.path, action: res.updated > 0 ? 'updated' : 'created', entry: res.entry, total: res.total,
        }, null, 2) + '\n');
      } else {
        process.stdout.write(`${res.updated > 0 ? 'atualizado' : 'registrado'}: ${res.entry.company || '(sem empresa)'} — ${res.entry.title || '(sem título)'} [${res.entry.status}] total=${res.total}\n`);
      }
      return 0;
    }
    const { path, exists, entries } = readHistory(file);
    const active = filterActiveEntries(entries, { now: nowIso, ttlDays });
    const expired = entries.length - active.length;
    const byStatus = countByStatus(active);
    if (args.command === 'check') {
      if (args.json) {
        process.stdout.write(JSON.stringify({
          ok: true, exists, path, total: entries.length, active: active.length, expired,
          vista: byStatus.vista, descartada: byStatus.descartada, inscrita: byStatus.inscrita, byStatus,
        }, null, 2) + '\n');
      } else {
        process.stdout.write(`ok: histórico válido (${exists ? 'arquivo presente' : 'arquivo ausente'}) total=${entries.length} ativos=${active.length} expirados=${expired}\n`);
      }
      return 0;
    }
    if (args.command === 'list') {
      if (args.json) {
        process.stdout.write(JSON.stringify(active, null, 2) + '\n');
      } else {
        for (const entry of active) {
          process.stdout.write(`${entry.status} | ${entry.company || '-'} | ${entry.title || '-'} | ${entry.canonicalUrl || '-'} | ${entry.id || '-'}${entry.motivo ? ` | motivo: ${entry.motivo}` : ''}\n`);
        }
      }
      return 0;
    }
    if (args.json) {
      process.stdout.write(JSON.stringify({
        path, exists, total: entries.length, active: active.length, expired, ttlDays,
        vista: byStatus.vista, descartada: byStatus.descartada, inscrita: byStatus.inscrita, byStatus,
      }, null, 2) + '\n');
    } else {
      process.stdout.write(`total=${entries.length} ativos=${active.length} expirados=${expired} ttlDias=${ttlDays} vista=${byStatus.vista} descartada=${byStatus.descartada} inscrita=${byStatus.inscrita}\n`);
    }
    return 0;
  } catch (err) {
    emitError(err);
    return 2;
  }
}

if (isMainModule(import.meta.url)) {
  process.exit(await main());
}
