#!/usr/bin/env node
// [CT/GX] Checa números, cargas horárias, siglas e frases contra fontes do perfil.
// Entrada: HTML/Markdown + --source e --facts (ou cv-facts.json padrão).
// Saída: veredito/relatório (--json) + exit 0 pass, 1 violação, 2 erro.
// Checagem de fatos pt-BR para CV/carta (complementa o verify-cv-facts do motor).
// Uso: node career-tools/check-facts-ptbr.mjs <arquivo.html|md> [--source <cv.md>] [--facts <cv-facts.json>] [--json]
// Exit: 0 pass (avisos ok), 1 violação (métrica/frase/sigla sem fonte), 2 erro de execução/config.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

// Números por extenso reconhecidos na checagem.
const NUMBER_WORDS = {
  dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15,
  dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30,
  quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500,
  mil: 1000,
};

const NOUNS = [
  'ano', 'anos', 'mes', 'meses', 'dia', 'dias', 'semana', 'semanas', 'hora', 'horas',
  'projeto', 'projetos', 'pessoa', 'pessoas', 'usuario', 'usuarios', 'cliente', 'clientes',
  'curso', 'cursos', 'certificacao', 'certificacoes', 'disciplina', 'disciplinas',
  'linguagem', 'linguagens', 'sistema', 'sistemas', 'api', 'apis', 'teste', 'testes',
  'contribuicao', 'contribuicoes', 'commit', 'commits', 'repositorio', 'repositorios',
  'release', 'releases', 'issue', 'issues', 'vaga', 'vagas', 'produto', 'produtos',
  'loja', 'lojas', 'pedido', 'pedidos', 'venda', 'vendas', 'modulo', 'modulos',
];
const NOUN_RE = NOUNS.join('|');
const NUM_WORD_RE = Object.keys(NUMBER_WORDS).join('|');

// Siglas universais liberadas sem checagem de fonte; outras siglas precisam de fonte ou allow_siglas.
// shortcut: só siglas ALL-CAPS (2-8 chars) são checadas; nomes de tecnologia em minúsculas
// (ex.: "docker", "kubernetes") só entram na checagem manualmente via allow_metrics quando precisarem de trava.
const SIGLA_WHITELIST = new Set(['PDF', 'JSON', 'HTML', 'CSS', 'SQL', 'API', 'HTTP', 'HTTPS', 'URL', 'UTF', 'IA', 'TI', 'CV', 'CEP']);
const SIGLA_RE = /(?<![A-Za-z0-9])[A-Z](?:[A-Z0-9]{1,7}|[A-Z0-9]{0,6}[0-9]s)\b/g;
// Equivalências controladas: lista fechada; a sigla só passa se a fonte sustentar o conceito.
const SIGLA_EQUIVALENTS = new Map([
  ['AI', ['IA', 'inteligência artificial']],
  ['CI', ['integração contínua', 'continuous integration']],
  ['ATS', ['ATS', 'rastreamento de candidaturas', 'rastreamento de candidatos', 'acompanhamento de candidaturas', 'applicant tracking system']],
]);

const ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '-', mdash: '-',
  hellip: '...', ordf: 'ª', ordm: 'º', ccedil: 'c', aacute: 'a', agrave: 'a', acirc: 'a',
  atilde: 'a', eacute: 'e', ecirc: 'e', iacute: 'i', oacute: 'o', ocirc: 'o', otilde: 'o',
  uacute: 'u', uuml: 'u', ccedil_upper: 'C',
};

function stripAccents(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeNumbers(s) {
  return s.replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b/g, (m) => m.replace(/\./g, ''));
}

// Normalização para comparação: sem acento, minúsculo, números por extenso → dígitos,
// milhar "5.000" → "5000", espaços colapsados.
export function normalizeText(s) {
  let t = stripAccents(String(s)).toLowerCase();
  t = t.replace(new RegExp(`\\b(${NUM_WORD_RE})\\b`, 'g'), (m) => String(NUMBER_WORDS[m]));
  // Carga horária é fato verificável: "440 horas", "440h" e "440 h" viram "440h".
  t = t.replace(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:horas?|h)\b/g, '$1h');
  t = normalizeNumbers(t);
  t = t.replace(/r\$\s*/g, 'r$ ');
  return t.replace(/\s+/g, ' ').trim();
}

function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, body) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    const key = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENTITIES, key) ? ENTITIES[key] : m;
  });
}

// Extrai o texto verificável do documento (HTML ou Markdown).
export function extractText(doc, isHtml) {
  if (isHtml) {
    const blockTag = /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b[^>]*>/gi;
    let t = doc.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
    t = t.replace(/<!--[\s\S]*?-->/g, ' ').replace(blockTag, '\n').replace(/<[^>]+>/g, ' ');
    return decodeEntities(t)
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }
  return doc.replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
}

export function extractClaims(text) {
  const claims = new Set();
  const add = (c) => claims.add(c);
  // Limites de bloco HTML viram quebra de linha: métricas não atravessam blocos (ex.: "2028\nCertificações").
  for (const line of String(text).split(/\r?\n/)) {
    let t = normalizeText(line);
    // Contato (e-mail, URL, telefone) não é métrica: evita "0000 teste" de telefone+email.
    t = t.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g, ' ');
    t = t.replace(/\bhttps?:\/\/\S+/g, ' ');
    t = t.replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{4,5}[\s-]?\d{4}\b/g, ' ');

    for (const m of t.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%/g)) add(`${m[1]}%`);
    for (const m of t.matchAll(/\br\$\s*(\d[\d.,]*)/g)) {
      const num = normalizeNumbers(m[1]).replace(/[.,]+$/, '');
      if (num) add(`r$ ${num}`);
    }
    for (const m of t.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*x\b/g)) add(`${m[1]}x`);
    for (const m of t.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*h\b/g)) add(`${m[1]}h`);
    for (const m of t.matchAll(/\b(dezenas|dezena|centenas|centena|duzias|duzia)\s+de\s+([a-z]+)\b/g)) {
      if (new RegExp(`^(?:${NOUN_RE})$`).test(m[2])) add(`${m[1]} de ${m[2]}`);
    }
    for (const m of t.matchAll(new RegExp(`(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s+(?:de\\s+)?(${NOUN_RE})\\b`, 'g'))) {
      add(`${m[1]} ${m[2]}`);
    }
    for (const m of t.matchAll(new RegExp(`\\b(${NUM_WORD_RE})\\s+(?:de\\s+)?(${NOUN_RE})\\b`, 'g'))) {
      add(`${NUMBER_WORDS[m[1]]} ${m[2]}`);
    }
  }
  return [...claims];
}

// Coleta siglas do texto para exigir fonte ou equivalência.
export function extractSiglas(text) {
  const siglas = new Set();
  for (const m of String(text).matchAll(SIGLA_RE)) siglas.add(m[0]);
  return [...siglas];
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sourceHasClaim(sourceNorm, claimNorm) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(claimNorm)}(?![\\p{L}\\p{N}])`, 'u');
  return re.test(sourceNorm);
}

function siglaBoundary(text, term, flags) {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(term)}(?![\\p{L}\\p{N}])`, flags).test(text);
}

function sourceSupportsSigla(sigla, sourceText, sourceNorm) {
  const raw = sourceText || '';
  // Sigla mista (K8s, S3, E2E) aceita fonte em caixa baixa; ALL-CAPS (OS, ATS) segue case-sensitive.
  const flags = /[\da-z]/.test(sigla) ? 'iu' : 'u';
  if (siglaBoundary(raw, sigla, flags)) return true;
  const equivalents = SIGLA_EQUIVALENTS.get(sigla) || [];
  return equivalents.some((eq) => (/^[A-Z]{2,8}$/.test(eq)
    ? siglaBoundary(raw, eq, 'u')
    : sourceNorm.includes(normalizeText(eq))));
}

export function validateFactsConfig(cfg) {
  if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) {
    throw new Error('cv-facts.json inválido: raiz deve ser objeto');
  }
  const out = { allow_metrics: [], allow_siglas: [], forbidden_phrases: [], warn_phrases: [] };
  for (const key of ['allow_metrics', 'allow_facts', 'allow_swaps', 'allow_siglas', 'forbidden_phrases', 'warn_phrases']) {
    if (key in cfg && !Array.isArray(cfg[key])) throw new Error(`cv-facts.json inválido: "${key}" deve ser lista`);
  }
  for (const item of cfg.allow_metrics || []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || typeof item.claim !== 'string' || !item.claim.trim()
      || typeof item.source !== 'string' || !item.source.trim()) {
      throw new Error('cv-facts.json inválido: cada item de allow_metrics deve ser {"claim":"...","source":"..."} com evidência');
    }
    out.allow_metrics.push({ claim: normalizeText(item.claim), source: item.source.trim() });
  }
  for (const item of cfg.allow_siglas || []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || typeof item.name !== 'string' || !item.name.trim()
      || typeof item.source !== 'string' || !item.source.trim()) {
      throw new Error('cv-facts.json inválido: cada item de allow_siglas deve ser {"name":"...","source":"..."} com evidência');
    }
    out.allow_siglas.push({ name: item.name.trim().toUpperCase(), source: item.source.trim() });
  }
  for (const key of ['forbidden_phrases', 'warn_phrases']) {
    for (const p of cfg[key] || []) {
      if (typeof p !== 'string' || !p.trim()) throw new Error(`cv-facts.json inválido: "${key}" deve conter frases não vazias`);
      out[key].push(normalizeText(p));
    }
  }
  return out;
}

export function checkFacts({ docText, isHtml, sourceText, config }) {
  const cfg = validateFactsConfig(config || {});
  const text = extractText(docText, isHtml);
  const plain = normalizeText(text);
  const sourceNorm = normalizeText(sourceText || '');
  const violations = [];
  const warnings = [];

  const claims = extractClaims(text);
  for (const claim of claims) {
    const allowed = cfg.allow_metrics.some((a) => claim === a.claim || claim.includes(a.claim));
    if (!allowed && !sourceHasClaim(sourceNorm, claim)) {
      violations.push({ kind: 'unsupported_metric', text: claim, message: `Métrica sem fonte em cv.md/profile.yml: "${claim}"` });
    }
  }
  const siglas = extractSiglas(text).filter((s) => !SIGLA_WHITELIST.has(s));
  for (const s of siglas) {
    const allowed = cfg.allow_siglas.some((a) => a.name === s);
    if (!allowed && !sourceSupportsSigla(s, sourceText, sourceNorm)) {
      violations.push({ kind: 'unsupported_sigla', text: s, message: `Sigla/tecnologia sem fonte em cv.md/profile.yml: "${s}"` });
    }
  }
  for (const phrase of cfg.forbidden_phrases) {
    if (plain.includes(phrase)) {
      violations.push({ kind: 'forbidden_phrase', text: phrase, message: `Frase proibida presente no documento: "${phrase}"` });
    }
  }
  for (const phrase of cfg.warn_phrases) {
    if (plain.includes(phrase)) {
      warnings.push({ kind: 'warn_phrase', text: phrase, message: `Frase de atenção: "${phrase}"` });
    }
  }
  return {
    verdict: violations.length ? 'fail' : 'pass',
    violations,
    warnings,
    checked: claims.length + siglas.length,
  };
}

// Flags: <arquivo> [--source] [--facts] [--json] [--help].
function parseArgs(argv) {
  const args = { doc: null, source: null, facts: null, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--json') args.json = true;
    else if (a === '--source' || a === '--facts') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error(`faltou valor para ${a}`);
      args[a.slice(2)] = v;
    } else if (a.startsWith('--')) throw new Error(`flag desconhecida: ${a}`);
    else if (args.doc === null) args.doc = a;
    else throw new Error(`argumento extra inesperado: ${a}`);
  }
  return args;
}

function fail(msg, code = 2) {
  console.error(`check-facts-ptbr: ${msg}`);
  process.exit(code);
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isMain()) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log('Uso: node career-tools/check-facts-ptbr.mjs <arquivo.html|md> [--source <cv.md>] [--facts <cv-facts.json>] [--json]');
      process.exit(0);
    }
    if (!args.doc) fail('informe o arquivo .html ou .md');
    const docPath = resolve(args.doc);
    if (!existsSync(docPath)) fail(`arquivo não encontrado: ${docPath}`);
    const docText = readFileSync(docPath, 'utf8');
    const ext = extname(docPath).toLowerCase();
    const isHtml = ext === '.html' || ext === '.htm' || /^\s*<(!doctype|html)/i.test(docText);

    let sourceText = '';
    if (args.source) {
      const sp = resolve(args.source);
      if (!existsSync(sp)) fail(`fonte não encontrada: ${sp}`);
      sourceText = readFileSync(sp, 'utf8');
    } else {
      for (const rel of ['career-data/cv.md', 'career-data/config/profile.yml']) {
        const p = join(REPO_ROOT, rel);
        if (existsSync(p)) sourceText += `\n${readFileSync(p, 'utf8')}`;
      }
    }

    let config = {};
    const factsPath = args.facts ? resolve(args.facts) : join(REPO_ROOT, 'career-data/config/cv-facts.json');
    if (args.facts && !existsSync(factsPath)) fail(`config não encontrada: ${factsPath}`);
    if (existsSync(factsPath)) {
      try {
        config = JSON.parse(readFileSync(factsPath, 'utf8'));
      } catch (e) {
        fail(`cv-facts.json inválido: ${e.message}`);
      }
    }
    let result;
    try {
      result = checkFacts({ docText, isHtml, sourceText, config });
    } catch (e) {
      fail(e.message);
    }
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`verdict: ${result.verdict} (checked: ${result.checked})`);
      for (const v of result.violations) console.log(`VIOLATION [${v.kind}] ${v.message}`);
      for (const w of result.warnings) console.log(`WARNING [${w.kind}] ${w.message}`);
    }
    process.exit(result.violations.length ? 1 : 0);
  } catch (e) {
    fail(e.message || String(e));
  }
}
