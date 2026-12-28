#!/usr/bin/env node
// Varredura anti-vazamento: procura dados pessoais reais, caminhos absolutos
// e segredos em TODO o repo (incluindo third_party/). Dados fictícios de
// examples/ e contatos públicos upstream são permitidos via allowlist.
// Uso: node career-tools/leak-scan.mjs [--root DIR]
// Exit: 0 limpo (avisos ok), 1 vazamento (fail), 2 erro de uso.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const ALLOWLIST = join(HERE, 'leak-allowlist.json');
const LOCAL_PATTERNS = join(REPO, 'career-data', 'leak-patterns.local.json');

// Exceções cirúrgicas: apenas (arquivo exato, regra, sha256 do hit).
// Nunca ignora third_party/ nem qualquer padrão novo ou arquivo diferente.
const ALLOW_EXACT = new Set(
  existsSync(ALLOWLIST)
    ? JSON.parse(readFileSync(ALLOWLIST, 'utf8')).entries.map(
        (e) => `${e.file}|${e.id}|${e.sha}`
      )
    : []
);

const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.cache', 'output']);
const SKIP_EXT = new Set(['.png', '.gif', '.jpg', '.jpeg', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.eot', '.otf', '.zip', '.gz', '.exe', '.dll', '.pyc', '.pdf', '.mp3', '.mp4']);

// Padrões pessoais opcionais em arquivo local ignorado (ex.: career-data/leak-patterns.local.json).
// Formato: [{"id":"...","pattern":"regex","flags":"i","why":"..."}]; ausente = ignorado em silêncio.
function loadLocalFailRules() {
  if (!existsSync(LOCAL_PATTERNS)) return [];
  try {
    const raw = JSON.parse(readFileSync(LOCAL_PATTERNS, 'utf8'));
    const items = Array.isArray(raw) ? raw : raw.rules;
    if (!Array.isArray(items)) return [];
    return items.flatMap((item) => {
      if (!item || typeof item !== 'object' || typeof item.pattern !== 'string') return [];
      try {
        return [{
          id: typeof item.id === 'string' && item.id ? item.id : 'padrao-local',
          re: new RegExp(item.pattern, typeof item.flags === 'string' ? item.flags : 'i'),
          why: typeof item.why === 'string' && item.why ? item.why : 'padrão pessoal local',
        }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

// FAIL: em qualquer lugar do repo.
const FAIL_RULES = [
  { id: 'caminho-windows', re: /C:\\Users\\/i, why: 'caminho absoluto Windows' },
  { id: 'caminho-home', re: /(?<![A-Za-z0-9._-])\/home\/[a-z]/i, why: 'caminho absoluto /home/' },
  { id: 'token-github', re: /ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, why: 'token GitHub' },
  { id: 'token-openai', re: /sk-[A-Za-z0-9]{20,}/, why: 'chave de API (sk-)' },
  { id: 'token-aws', re: /AKIA[0-9A-Z]{16}/, why: 'chave AWS' },
  { id: 'token-slack', re: /xox[bap]-/, why: 'token Slack' },
  { id: 'telefone-movel', re: /\+55\s?11\s?9\d{4}-?\d{4}/, why: 'telefone móvel real' },
  ...loadLocalFailRules(),
];
// WARN: revisar manualmente (pode ser CEP público/de exemplo).
const WARN_RULES = [
  { id: 'cep-br', re: /\b0\d{5}-\d{3}\b/g, why: 'CEP no formato brasileiro', allow: ['00000-000'] },
  { id: 'email-externo', re: /(?<![A-Za-z0-9._%+-])[\w.+-]+@[\w-]+\.(?:[a-z]{2,})(?![A-Za-z0-9.-])/gi, why: 'e-mail fora da allowlist', allowDomains: ['example.invalid', 'example.com', 'example.org', 'exemplo.invalid', 'users.noreply.github.com', 'noreply.github.com'] },
];

function walk(root, acc = []) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(join(root, entry.name), acc);
    } else if (entry.isFile()) {
      if (SKIP_EXT.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())) continue;
      acc.push(join(root, entry.name));
    }
  }
  return acc;
}

function isThirdParty(rel) {
  return rel.split(sep)[0] === 'third_party' || rel.startsWith('third_party/');
}

const findings = [];
const warns = [];
for (const file of walk(REPO)) {
  const rel = relative(REPO, file);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // binário/ilegível: pulado pelas extensões acima na maioria dos casos
  }
  const third = isThirdParty(rel);
  for (const rule of FAIL_RULES) {
    const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const sha = createHash('sha256').update(m[0]).digest('hex').slice(0, 12);
      if (ALLOW_EXACT.has(`${rel.split(sep).join('/')}|${rule.id}|${sha}`)) {
        re.lastIndex = m.index + m[0].length;
        continue; // exceção cirúrgica confirmada: arquivo exato + regra + hash do hit
      }
      const line = text.slice(0, m.index).split('\n').length;
      findings.push({ rel, line, id: rule.id, why: rule.why, hit: m[0], third });
      re.lastIndex = m.index + m[0].length;
    }
  }
  for (const rule of WARN_RULES) {
    const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const hit = m[0];
      re.lastIndex = m.index + m[0].length;
      if (rule.allow && rule.allow.includes(hit)) continue;
      if (rule.allowDomains) {
        const domain = hit.split('@')[1]?.toLowerCase();
        if (domain && rule.allowDomains.includes(domain)) continue;
      }
      const line = text.slice(0, m.index).split('\n').length;
      warns.push(`${rel}:${line}: ${rule.why} [${rule.id}]: "${hit.slice(0, 50)}"${third ? ' (em third_party — ver se é upstream legítimo)' : ''}`);
    }
  }
}

// *.local.json rastreados pelo git só podem estar em examples/.
try {
  const out = execFileSync('git', ['ls-files', '*.local.json'], { cwd: REPO, encoding: 'utf8' });
  for (const f of out.split('\n').filter(Boolean)) {
    const norm = f.replace(/\\/g, '/');
    if (!norm.startsWith('examples/')) findings.push(`${f}: *.local.json versionado fora de examples/ [local-json-rastreado]`);
  }
} catch {
  // sem git ou sem commits: pulado silenciosamente
}

if (findings.length) {
  console.error('VAZAMENTOS (fail):');
  for (const f of findings) console.error('  - ' + `${f.rel}:${f.line}: ${f.why} [${f.id}]: "${f.hit.slice(0, 40)}"${f.third ? ' (em third_party — revisar origem)' : ''}`);
  process.exit(1);
}
if (warns.length) {
  console.warn('AVISOS (revisar manualmente):');
  for (const w of warns) console.warn('  - ' + w);
}
console.log('leak-scan: ok (0 vazamentos fail, ' + warns.length + ' aviso(s) de revisão)');
process.exit(0);
