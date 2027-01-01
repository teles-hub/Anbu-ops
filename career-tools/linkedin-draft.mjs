#!/usr/bin/env node
// [CT/GX] Gera rascunho visual local (HTML) de post do LinkedIn a partir de JSON.
// Entrada: JSON com 1–3 cards, --template opcional e -o.
// Saída: HTML em output/ ou erro bloqueado pelo guarda de PII.
// Gera um rascunho visual local (HTML) para post do LinkedIn a partir de um JSON.
// Uso: node career-tools/linkedin-draft.mjs --input <rascunho.json> [-o output/linkedin-rascunho.html]
//      [--template templates/linkedin-visual-draft.html]
// O HTML é marcado como rascunho ilustrativo e nunca inclui PII óbvia. Zero dependências.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainModule } from './lib/is-main-module.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_TEMPLATE = resolve(REPO_ROOT, 'templates', 'linkedin-visual-draft.html');
const DEFAULT_OUT = 'output/linkedin-rascunho.html';
const USAGE = [
  'Uso: node career-tools/linkedin-draft.mjs --input <rascunho.json> [-o <saida.html>] [--template <base.html>]',
  '',
  'JSON: {"title","subtitle","cards":[{"kind":"code|tree|flow","label","content"}]} (1 a 3 cards)',
  'Saída padrão: output/linkedin-rascunho.html (rascunho ilustrativo; prefira print real).',
].join('\n');
const KINDS = new Map([
  ['code', { label: 'Código real', cls: 'card-code' }],
  ['tree', { label: 'Árvore do projeto', cls: 'card-tree' }],
  ['flow', { label: 'Fluxo real', cls: 'card-flow' }],
]);
// No máximo 3 cards por rascunho.
const MAX_CARDS = 3;

// Heurística conservadora: bloqueia o rascunho para revisão; não é detector completo de PII.
// CPF: valida mod-11 dos 2 DVs; corridos aleatórios de 11 dígitos colidem ~1% das vezes.
const isCpf = (value) => {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const dv = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(digits[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return dv(9) === Number(digits[9]) && dv(10) === Number(digits[10]);
};
// Telefone exige sinal claro: +55, DDD ou hífen entre grupos — nunca um corrido de 8 dígitos.
const PII_RULES = [
  ['e-mail', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi],
  ['telefone', /\+55[\s.-]*(?:\(\d{2}\)[\s.-]*|\d{2}[\s.-]*)?(?:9\d{4}|\d{4})[\s.-]?\d{4}\b|(?:\(\d{2}\)[\s.-]*|\d{2}[\s.-]+)(?:9\d{4}|\d{4})[\s.-]?\d{4}\b|\b(?:9\d{4}|\d{4})-\d{4}\b/g],
  ['CPF', /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, isCpf],
  ['CPF', /\b\d{11}\b/g, isCpf],
  ['caminho com usuário', /\b[A-Z]:\\Users\\[^\\\s"'<>]+|\/home\/[^/\s"'<>]+|\/Users\/[^/\s"'<>]+/gi],
];

export class DraftError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DraftError';
  }
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
));

const normalizeText = (value) => String(value).replace(/\r\n?/g, '\n').trim();

export function normalizeCardLabel(value) {
  return normalizeText(value)
    .replace(/^\s*(?:card\s+)?([1-3])\s*(?:[.)·:–-]\s+|\s+)(?=\S)/i, '')
    .trim();
}

export function normalizeDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DraftError('JSON inválido: a raiz deve ser um objeto {title, subtitle, cards}');
  }
  const title = value.title === undefined ? 'Rascunho de post' : normalizeText(value.title);
  if (!title) throw new DraftError('title não pode ficar vazio');
  const subtitle = value.subtitle === undefined ? '' : normalizeText(value.subtitle);
  if (!Array.isArray(value.cards) || value.cards.length < 1 || value.cards.length > MAX_CARDS) {
    throw new DraftError(`cards deve ter de 1 a ${MAX_CARDS} itens`);
  }
  const cards = value.cards.map((card, index) => {
    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      throw new DraftError(`cards[${index}] deve ser um objeto {kind, label, content}`);
    }
    const kind = String(card.kind ?? '').trim();
    if (!KINDS.has(kind)) {
      throw new DraftError(`cards[${index}].kind inválido: use code, tree ou flow`);
    }
    const rawContent = Array.isArray(card.content) ? card.content.join('\n') : card.content;
    if (typeof rawContent !== 'string' || !rawContent.replace(/\r\n?/g, '\n').trim()) {
      throw new DraftError(`cards[${index}].content não pode ficar vazio`);
    }
    const content = Array.isArray(card.content)
      ? card.content.map((line) => String(line).trim()).filter(Boolean).join('\n')
      : normalizeText(rawContent);
    const label = normalizeCardLabel(card.label === undefined
      ? KINDS.get(kind).label
      : card.label);
    if (!label || label.length > 80) throw new DraftError(`cards[${index}].label inválido`);
    return { kind, label, content };
  });
  return { title, subtitle, cards };
}

// Guarda de PII: bloqueia a geração antes de escrever qualquer HTML.
export function findPii(draft) {
  const fields = [['title', draft.title], ['subtitle', draft.subtitle]];
  draft.cards.forEach((card, index) => {
    fields.push([`cards[${index}].label`, card.label]);
    fields.push([`cards[${index}].content`, card.content]);
  });
  const hits = [];
  for (const [field, text] of fields) {
    if (!text) continue;
    for (const [kind, regex, validator] of PII_RULES) {
      regex.lastIndex = 0;
      const found = validator
        ? [...text.matchAll(regex)].some((m) => validator(m[0]))
        : regex.test(text);
      if (found) hits.push({ field, kind });
    }
  }
  return hits;
}

function renderCard(card, index) {
  const meta = KINDS.get(card.kind);
  const head = `      <div class="card-head"><span class="slot">${index + 1}</span>`
    + `<span class="card-label">${escapeHtml(card.label)}</span></div>`;
  let body;
  if (card.kind === 'flow') {
    const items = card.content.split('\n').map((line) => line.trim()).filter(Boolean);
    body = `      <ol>\n${items.map((line) => `        <li>${escapeHtml(line)}</li>`).join('\n')}\n      </ol>`;
  } else {
    body = `      <pre><code>${escapeHtml(card.content)}</code></pre>`;
  }
  return `    <article class="card ${meta.cls}">\n${head}\n${body}\n    </article>`;
}

// Monta o HTML final a partir do template e dos cards normalizados.
export function renderDraft(input, template, generatedAt = new Date().toISOString()) {
  const draft = normalizeDraft(input);
  const hits = findPii(draft);
  if (hits.length > 0) {
    const where = hits.map((hit) => `${hit.field} (${hit.kind})`).join('; ');
    throw new DraftError(`PII detectada em ${where}; remova antes de gerar o rascunho`);
  }
  for (const token of ['{{TITLE}}', '{{SUBTITLE}}', '{{CARDS}}', '{{GENERATED_AT}}']) {
    if (!template.includes(token)) throw new DraftError(`template sem o marcador ${token}`);
  }
  const cardsHtml = draft.cards.map(renderCard).join('\n');
  const html = template
    .replaceAll('{{TITLE}}', () => escapeHtml(draft.title))
    .replaceAll('{{SUBTITLE}}', () => escapeHtml(draft.subtitle))
    .replaceAll('{{CARDS}}', () => cardsHtml)
    .replaceAll('{{GENERATED_AT}}', () => escapeHtml(generatedAt));
  return { html: html.replace(/\r\n?/g, '\n'), cards: draft.cards.length };
}

function parseArgs(argv) {
  const opts = { input: null, out: null, template: null, help: false };
  const take = (key, inline, argv, i) => {
    const value = inline !== undefined ? inline : argv[i];
    if (!value || (inline === undefined && value.startsWith('--'))) throw new DraftError(`faltou valor para ${key}`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { opts.help = true; continue; }
    if (arg === '-o') { opts.out = take('-o', undefined, argv, ++i); continue; }
    const match = arg.match(/^--(input|out|template)(?:=(.*))?$/);
    if (!match) throw new DraftError(`opção não reconhecida: ${arg}`);
    const key = match[1];
    if (opts[key]) throw new DraftError(`--${key} repetido`);
    opts[key] = take(`--${key}`, match[2], argv, ++i);
  }
  return opts;
}

function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`linkedin-draft: ${error.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!opts.input) {
    process.stderr.write(`linkedin-draft: informe --input <rascunho.json>\n${USAGE}\n`);
    return 2;
  }
  try {
    const cwd = process.cwd();
    const inputPath = resolve(cwd, opts.input);
    if (!existsSync(inputPath)) throw new DraftError('arquivo --input não encontrado');
    let draft;
    try { draft = JSON.parse(readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, '')); }
    catch { throw new DraftError('JSON inválido em --input'); }
    const templatePath = opts.template ? resolve(cwd, opts.template) : DEFAULT_TEMPLATE;
    if (!existsSync(templatePath)) throw new DraftError('template base não encontrado');
    const template = readFileSync(templatePath, 'utf8');
    const { html, cards } = renderDraft(draft, template);
    const displayPath = opts.out || DEFAULT_OUT;
    const outPath = resolve(cwd, displayPath);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, html, 'utf8');
    process.stdout.write(`Rascunho ilustrativo gravado em ${displayPath} (${cards} card(s)). `
      + 'Revise PII e prefira print real antes de postar.\n');
    return 0;
  } catch (error) {
    process.stderr.write(`linkedin-draft: ${error.message}\n`);
    return 2;
  }
}

if (isMainModule(import.meta.url)) process.exitCode = main();
