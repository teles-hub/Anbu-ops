#!/usr/bin/env node
// [CT/GX] Scanner heurístico de PII/segredos em arquivos compartilháveis e histórico.
// Entrada: --root/--file/--history/--history-range/--strict/--json.
// Saída: achados sem ecoar valores; exit 0 limpo, 1 achados, 2 erro.
// Anbu-ops privacy scanner. Diagnostics never include matched values.
// Usage: node career-tools/leak-scan.mjs [--root DIR] [--file FILE] [--strict] [--json] [--history] [--history-range <rev-range>]
// Exit: 0 = clean (or warnings without --strict); 1 = findings; 2 = usage/runtime error.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
// Allowlist de exceções por arquivo/regra fica fora do scanner.
const ALLOWLIST_PATH = resolve(SCRIPT_ROOT, 'career-tools', 'leak-allowlist.json');
const BINARY_EXTENSIONS = new Set([
  '.png', '.gif', '.jpg', '.jpeg', '.webp', '.ico', '.woff', '.woff2', '.ttf',
  '.eot', '.otf', '.zip', '.gz', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib',
  '.pyc', '.pdf', '.mp3', '.mp4', '.mov', '.avi', '.jar', '.class', '.db', '.sqlite',
]);
const SKIP_DIRECTORIES = new Set(['.git', 'node_modules', '__pycache__', '.cache', '.venv', 'venv']);
const RESERVED_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'example.invalid', 'example.test', 'example',
  'exemplo.invalid', 'localhost', 'users.noreply.github.com', 'noreply.github.com',
]);
const SYNTHETIC_NUMBER = (value) => {
  const digits = value.replace(/\D/g, '');
  return digits.length > 0 && new Set(digits).size <= 2;
};

function validateHistoryRange(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('--history-range exige um intervalo Git não vazio.');
  }
  if (value.startsWith('-')) {
    throw new Error('--history-range inválido: intervalo não pode começar com "-".');
  }
  if (/\s|[\x00-\x1f\x7f]/.test(value)) {
    throw new Error('--history-range inválido: intervalo não pode conter espaços ou caracteres de controle.');
  }
  return value;
}

function parseArgs(argv) {
  const options = { root: SCRIPT_ROOT, file: null, strict: false, json: false, history: false, historyRange: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--root exige um diretório.');
      options.root = resolve(argv[++i]);
    } else if (arg === '--file' || arg.startsWith('--file=')) {
      const raw = arg === '--file' ? argv[++i] : arg.slice('--file='.length);
      if (!raw || raw.startsWith('--')) throw new Error('--file exige um arquivo.');
      options.file = resolve(raw);
    } else if (arg === '--strict') options.strict = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--history') options.history = true;
    else if (arg === '--history-range' || arg.startsWith('--history-range=')) {
      const raw = arg === '--history-range' ? argv[++i] : arg.slice('--history-range='.length);
      options.historyRange = validateHistoryRange(raw);
      options.history = true;
    } else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error('argumento não reconhecido.');
  }
  if (options.file && (options.history || options.historyRange)) {
    throw new Error('--file não pode ser combinado com --history ou --history-range.');
  }
  return options;
}

// Compila as regras de detecção de PII e segredos.
function compileRules() {
  return [
    { id: 'token-github', severity: 'error', regex: /ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g, why: 'possível token GitHub' },
    { id: 'github-other-token', severity: 'error', regex: /\b(?:gho_|ghu_|ghs_|ghr_)[A-Za-z0-9]{30,}\b/g, why: 'possível token GitHub' },
    { id: 'gitlab-token', severity: 'error', regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, why: 'possível token GitLab' },
    { id: 'google-api-key', severity: 'error', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g, why: 'possível chave de API Google' },
    { id: 'stripe-key', severity: 'error', regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, why: 'possível chave Stripe' },
    { id: 'shopify-token', severity: 'error', regex: /\bshpat_[0-9a-fA-F]{32,}\b/g, why: 'possível token Shopify' },
    { id: 'twilio-api-key', severity: 'error', regex: /\bSK[0-9a-fA-F]{32}\b/g, why: 'possível chave Twilio' },
    { id: 'token-aws', severity: 'error', regex: /\bAKIA[0-9A-Z]{16}\b/g, why: 'possível identificador de chave AWS' },
    { id: 'token-openai', severity: 'error', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/gi, why: 'possível chave de API' },
    { id: 'token-slack', severity: 'error', regex: /xox[bap]-/g, why: 'possível token Slack' },
    { id: 'private-key', severity: 'error', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g, why: 'bloco de chave privada' },
    { id: 'jwt', severity: 'warning', regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, why: 'possível token JWT' },
    { id: 'url-credential', severity: 'error', regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/gi, why: 'credencial embutida em URL' },
    { id: 'credential-assignment', severity: 'warning', regex: /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|client[_-]?secret|secret[_-]?key)\b\s*[:=]\s*[\"'`]?[^\s\"'`]{12,}/gi, why: 'possível segredo atribuído a uma configuração' },
    { id: 'cpf', severity: 'error', regex: /\b\d{3}[. ]?\d{3}[. ]?\d{3}[- ]?\d{2}\b/g, why: 'possível CPF' },
    { id: 'cnpj', severity: 'error', regex: /\b\d{2}[. ]?\d{3}[. ]?\d{3}[\/. ]?\d{4}[- ]?\d{2}\b/g, why: 'possível CNPJ' },
    { id: 'br-phone', severity: 'warning', regex: /(?:\+?55[ .-]*)?(?:\(?\d{2}\)?[ .-]*)?(?:9\d{4}|\d{4})[ .-]?\d{4}\b/g, why: 'possível telefone brasileiro' },
    { id: 'br-cep', severity: 'warning', regex: /\b\d{5}-?\d{3}\b/g, why: 'possível CEP brasileiro' },
    { id: 'email', severity: 'warning', regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, why: 'possível endereço de e-mail' },
    { id: 'caminho-windows', severity: 'warning', regex: /\b[A-Z]:\\Users\\[^\\\s\"'<>]+/gi, why: 'caminho pessoal do Windows' },
    { id: 'caminho-home', severity: 'warning', regex: /(?<![A-Za-z0-9._-])\/home\/[^/\s\"'<>]+/gi, why: 'caminho pessoal Linux' },
    { id: 'caminho-macos', severity: 'warning', regex: /(?<![A-Za-z0-9._-])\/Users\/[^/\s\"'<>]+/gi, why: 'caminho pessoal macOS' },
  ];
}

function digitsOnly(value) { return value.replace(/\D/g, ''); }
function validCpf(value) {
  const n = digitsOnly(value);
  if (n.length !== 11 || /^([0-9])\1+$/.test(n)) return false;
  const calc = (slice, factor) => {
    let sum = 0;
    for (const digit of slice) sum += Number(digit) * factor--;
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };
  return calc(n.slice(0, 9), 10) === Number(n[9]) && calc(n.slice(0, 10), 11) === Number(n[10]);
}
function validCnpj(value) {
  const n = digitsOnly(value);
  if (n.length !== 14 || /^([0-9])\1+$/.test(n)) return false;
  const digit = (base, weights) => {
    const sum = [...base].reduce((acc, ch, i) => acc + Number(ch) * weights[i], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const first = digit(n.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = digit(n.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(n[12]) && second === Number(n[13]);
}

function isPrivateRuntimePath(rel) {
  const normalized = rel.split(sep).join('/');
  const name = basename(normalized).toLowerCase();
  return normalized === 'career-data' || normalized.startsWith('career-data/') ||
    (name.endsWith('.local.json') && !normalized.startsWith('examples/')) ||
    name === '.env' || name.startsWith('.env.') && name !== '.env.example' ||
    name === 'secrets.json' || normalized.startsWith('.secrets/');
}
function shouldSkipFile(rel, fullPath) {
  const normalized = rel.split(sep).join('/');
  if (isPrivateRuntimePath(normalized)) return true;
  if (BINARY_EXTENSIONS.has(extname(fullPath).toLowerCase())) return true;
  if (normalized.endsWith('.min.js') || normalized.endsWith('.map')) return true;
  return false;
}
function walkFiles(root) {
  const result = [];
  function visit(directory) {
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); }
    catch { throw new Error('Não foi possível percorrer um diretório do projeto.'); }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = resolve(directory, entry.name);
      const rel = relative(root, full);
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name) && !isPrivateRuntimePath(rel)) visit(full);
      } else if (entry.isFile() && !shouldSkipFile(rel, full)) result.push({ full, rel });
    }
  }
  visit(root);
  return result;
}

function loadAllowlist(root) {
  const path = resolve(root, 'career-tools', 'leak-allowlist.json');
  if (!existsSync(path)) return new Set();
  let parsed;
  try { parsed = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw new Error('career-tools/leak-allowlist.json contém JSON inválido.'); }
  if (!parsed || !Array.isArray(parsed.entries)) throw new Error('Allowlist inválida: esperado objeto com entries[].');
  const set = new Set();
  for (const item of parsed.entries) {
    if (!item || typeof item.file !== 'string' || typeof item.id !== 'string' ||
        !/^[a-f0-9]{12}$/i.test(item.sha) || typeof item.reason !== 'string' || !item.reason.trim()) {
      throw new Error('Allowlist inválida: cada entrada exige file, id, SHA-256 de 12 caracteres e reason.');
    }
    set.add(`${item.file.replace(/\\/g, '/') }|${item.id}|${item.sha.toLowerCase()}`);
  }
  return set;
}

function isAllowed(rule, rel, value, allowlist) {
  const normalized = rel.split(sep).join('/');
  const hash = createHash('sha256').update(value).digest('hex').slice(0, 12);
  if (allowlist.has(`${normalized}|${rule.id}|${hash}`)) return true;
  if (rule.id === 'email') {
    const domain = value.split('@').at(-1)?.toLowerCase();
    if (RESERVED_EMAIL_DOMAINS.has(domain) || domain?.endsWith('.test') || domain?.endsWith('.example')) return true;
  }
  if (rule.id === 'cpf' && /^([0-9])\1+$/.test(digitsOnly(value))) return true;
  if (rule.id === 'cnpj' && /^([0-9])\1+$/.test(digitsOnly(value))) return true;
  if (rule.id === 'br-phone') {
    const digits = digitsOnly(value);
    const subscriber = digits.length >= 8 ? digits.slice(-9) : digits;
    if (/^0+$/.test(subscriber)) return true;
  }
  if (rule.id === 'br-cep') {
    const digits = digitsOnly(value);
    if (/^(?:11111|22222|33333|44444|55555|99999)000$/.test(digits)) return true;
  }
  // Os exemplos podem conter CEPs de fixture reconhecíveis, nunca um relaxamento global.
  if ((normalized.startsWith('examples/') || /^career-tools\/test_[^/]+\.mjs$/.test(normalized)) &&
      rule.id === 'br-cep' && SYNTHETIC_NUMBER(value)) return true;
  return false;
}

// Varre um texto e devolve achados sem ecoar o valor casado.
function scanText(text, rel, allowlist, rules) {
  const findings = [];
  for (const rule of rules) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      const value = match[0];
      if (isAllowed(rule, rel, value, allowlist)) continue;
      const line = text.slice(0, match.index).split('\n').length;
      let severity = rule.severity;
      if (rule.id === 'cpf' && !validCpf(value)) severity = 'warning';
      if (rule.id === 'cnpj' && !validCnpj(value)) severity = 'warning';
      const valueHash = createHash('sha256').update(value).digest('hex').slice(0, 12);
      findings.push({ path: rel.split(sep).join('/'), line, id: rule.id, severity, message: rule.why, valueHash });
      if (match[0].length === 0) regex.lastIndex += 1;
    }
  }
  return findings;
}

function runGit(root, args, options = {}) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], ...options }); }
  catch { return null; }
}
function runGitRequired(root, args, context) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    throw new Error(`${context}; a verificação foi interrompida para evitar um resultado incompleto.`);
  }
}
function trackedPrivateFiles(root) {
  const listing = runGitRequired(root, ['ls-files', '-z'], 'Não foi possível consultar os arquivos rastreados pelo Git');
  return listing.split('\0').filter(Boolean).filter((path) => isPrivateRuntimePath(path) ||
    (path.endsWith('.local.json') && !path.replace(/\\/g, '/').startsWith('examples/')));
}
function stagedShareableContent(root, allowlist, rules) {
  const listing = runGitRequired(root, ['diff', '--cached', '--name-only', '-z'], 'Não foi possível consultar o conteúdo preparado no stage');
  const findings = [];
  for (const path of listing.split('\0').filter(Boolean)) {
    if (isPrivateRuntimePath(path) || BINARY_EXTENSIONS.has(extname(path).toLowerCase())) continue;
    const staged = runGit(root, ['show', `:${path}`]);
    if (staged === null) {
      const stillInIndex = runGit(root, ['ls-files', '--error-unmatch', '--', path]);
      if (stillInIndex === null) continue; // exclusão staged: não há blob a publicar.
      throw new Error('Não foi possível examinar um arquivo preparado no stage; a varredura foi interrompida.');
    }
    findings.push(...scanText(staged, path, allowlist, rules));
  }
  return findings;
}
function historyFindings(root, allowlist, rules, historyRange = null) {
  const revListArgs = historyRange ? ['rev-list', historyRange] : ['rev-list', '--all'];
  const commits = runGitRequired(root, revListArgs, 'Não foi possível consultar o histórico Git solicitado');
  const revisions = commits.split(/\r?\n/).filter(Boolean);
  const findings = [];
  const seen = new Set();
  const remember = (key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  for (const revision of revisions) {
    const paths = runGitRequired(root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', revision], 'Não foi possível listar arquivos alterados em um commit do histórico');
    for (const path of paths.split(/\r?\n/).filter(Boolean)) {
      const normalizedPath = path.split(sep).join('/');
      if (isPrivateRuntimePath(path)) {
        const dedupeKey = normalizedPath + '|historical-private-file|';
        if (!remember(dedupeKey)) continue;
        findings.push({ path: normalizedPath, line: 0, id: 'historical-private-file', severity: 'error', message: 'arquivo privado existiu no histórico Git', commit: revision.slice(0, 12) });
        continue;
      }
      if (BINARY_EXTENSIONS.has(extname(path).toLowerCase())) continue;
      let content;
      try { content = runGitRequired(root, ['show', `${revision}:${path}`], 'Não foi possível examinar um arquivo do histórico Git'); }
      catch {
        // Arquivos removidos nesse commit não existem na árvore de destino;
        // o conteúdo anterior é examinado quando o commit anterior é visitado.
        const existsAtRevision = runGit(root, ['cat-file', '-e', `${revision}:${path}`]);
        if (existsAtRevision === null) continue;
        throw new Error('Não foi possível ler um arquivo do histórico Git; a auditoria foi interrompida.');
      }
      for (const finding of scanText(content, path, allowlist, rules)) {
        const dedupeKey = finding.path + '|' + finding.id + '|' + (finding.valueHash || '');
        if (!remember(dedupeKey)) continue;
        findings.push({ ...finding, commit: revision.slice(0, 12) });
      }
    }
  }
  return findings;
}

function isGitIgnored(root, rel, cache) {
  const key = rel.split(sep).join('/');
  if (cache.has(key)) return cache.get(key);
  let ignored = false;
  try {
    execFileSync('git', ['check-ignore', '-q', '--', key], { cwd: root, stdio: 'ignore' });
    ignored = true;
  } catch { /* exit 1 = not ignored; 128 = no repo */ }
  cache.set(key, ignored);
  return ignored;
}

export function relativeFileLabel(root, file, pathApi = { relative, isAbsolute, basename, sep }) {
  const relInside = pathApi.relative(root, file).split(pathApi.sep).join('/');
  const outside = !relInside || pathApi.isAbsolute(relInside) || relInside === '..' || relInside.startsWith('../');
  return outside ? pathApi.basename(file) : relInside;
}

function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`leak-scan: ${error.message}\n`); process.exit(2); }
  if (options.help) {
    process.stdout.write('Uso: node career-tools/leak-scan.mjs [--root DIR] [--file FILE] [--strict] [--json] [--history] [--history-range <rev-range>]\n');
    process.stdout.write('Dica: --history completo pode ser lento; prefira --history-range <base>..HEAD para auditoria incremental.\n');
    return;
  }
  if (options.file) {
    let fileStat;
    try { fileStat = lstatSync(options.file); }
    catch { process.stderr.write('leak-scan: arquivo --file ausente ou inválido.\n'); process.exit(2); }
    if (!fileStat.isFile()) { process.stderr.write('leak-scan: --file exige um arquivo regular.\n'); process.exit(2); }
    let allowlist;
    try { allowlist = loadAllowlist(SCRIPT_ROOT); }
    catch (error) { process.stderr.write(`leak-scan: ${error.message}\n`); process.exit(2); }
    const rules = compileRules();
    let text;
    try { text = readFileSync(options.file, 'utf8'); }
    catch { process.stderr.write('leak-scan: não foi possível ler o arquivo informado em --file.\n'); process.exit(2); }
    const rel = relativeFileLabel(SCRIPT_ROOT, options.file);
    const findings = [];
    const warnings = [];
    for (const finding of scanText(text, rel, allowlist, rules)) {
      const isThirdParty = rel.split('/')[0] === 'third_party';
      const severity = finding.severity === 'error' && isThirdParty ? 'warning' : finding.severity;
      (severity === 'error' ? findings : warnings).push({ ...finding, severity });
    }
    const all = [...findings, ...warnings];
    const summary = {
      status: findings.length || (options.strict && warnings.length) ? 'findings' : warnings.length ? 'warnings' : 'clean',
      errors: findings.length,
      warnings: warnings.length,
      ignored: 0,
      filesScanned: 1,
      historyScanned: false,
    };
    const serialize = ({ path, line, id, severity, message, commit }) => ({ path, line, id, severity, message, ...(commit ? { commit } : {}) });
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ summary, findings: all.map(serialize), ignoredFindings: [] }, null, 2)}\n`);
    } else {
      for (const item of all) {
        const prefix = item.severity === 'error' ? 'FAIL' : 'WARN';
        process.stdout.write(`${prefix} ${item.path}:${item.line} [${item.id}] ${item.message}\n`);
      }
      process.stdout.write(`leak-scan: ${summary.status} — ${summary.errors} falha(s), ${summary.warnings} aviso(s), 1 arquivo(s) analisado(s).\n`);
    }
    process.exitCode = findings.length || (options.strict && warnings.length) ? 1 : 0;
    return;
  }
  if (!existsSync(options.root) || !lstatSync(options.root).isDirectory()) { process.stderr.write('leak-scan: diretório raiz ausente ou inválido.\n'); process.exit(2); }
  let allowlist;
  try { allowlist = loadAllowlist(options.root); }
  catch (error) { process.stderr.write(`leak-scan: ${error.message}\n`); process.exit(2); }
  const rules = compileRules();
  const findings = [];
  const warnings = [];
  const ignoredFindings = [];
  const ignoredCache = new Map();
  const gitProbe = runGit(options.root, ['rev-parse', '--is-inside-work-tree']);
  if (gitProbe === null) findings.push({ path: '.', line: 0, id: 'git-check-unavailable', severity: 'error', message: 'metadados Git indisponíveis; verificações de arquivos rastreados/stage/histórico foram limitadas' });

  let files;
  try { files = walkFiles(options.root); }
  catch (error) { process.stderr.write(`leak-scan: ${error.message}\n`); process.exit(2); }
  // downgrade third_party to warning by default (vendored upstream fixtures/docs);
  // findings in git-ignored files (e.g. output/) are reported separately and never fail the repo scan.
  const pushFindingSafe = (finding, { ignoreAware = false } = {}) => {
    if (ignoreAware && gitProbe !== null && isGitIgnored(options.root, finding.path, ignoredCache)) {
      ignoredFindings.push({ ...finding });
      return;
    }
    const isThirdParty = String(finding.path).split('/')[0] === 'third_party';
    const severity = (finding.severity === 'error' && isThirdParty) ? 'warning' : finding.severity;
    (severity === 'error' ? findings : warnings).push({ ...finding, severity });
  };

  for (const { full, rel } of files) {
    let text;
    try { text = readFileSync(full, 'utf8'); }
    catch { findings.push({ path: rel.split(sep).join('/'), line: 0, id: 'unreadable-file', severity: 'error', message: 'arquivo não pôde ser lido como texto' }); continue; }
    if (text.includes('\u0000')) continue;
    for (const finding of scanText(text, rel, allowlist, rules)) pushFindingSafe(finding, { ignoreAware: true });
  }

  if (gitProbe !== null) {
    try {
      // git ls-files inspects the index, including newly staged paths. A staged
      // deletion is absent from the index and is therefore not treated as a leak.
      for (const path of trackedPrivateFiles(options.root)) pushFindingSafe({ path: path.split(sep).join('/'), line: 0, id: 'private-file-tracked', severity: 'error', message: 'arquivo privado está no índice do Git' });
      for (const finding of stagedShareableContent(options.root, allowlist, rules)) {
        pushFindingSafe({ ...finding, id: `staged-${finding.id}` });
      }
    } catch (error) {
      process.stderr.write(`leak-scan: ${error.message}\n`);
      process.exit(2);
    }
  }
  if (options.history) {
    try {
      const historical = historyFindings(options.root, allowlist, rules, options.historyRange);
      for (const finding of historical) pushFindingSafe({ ...finding, id: `history-${finding.id}` });
    } catch (error) { process.stderr.write(`leak-scan: ${error.message}\n`); process.exit(2); }
  }

  const all = [...findings, ...warnings];
  const summary = { status: findings.length || (options.strict && warnings.length) ? 'findings' : warnings.length ? 'warnings' : 'clean', errors: findings.length, warnings: warnings.length, ignored: ignoredFindings.length, filesScanned: files.length, historyScanned: options.history };
  const serialize = ({ path, line, id, severity, message, commit }) => ({ path, line, id, severity, message, ...(commit ? { commit } : {}) });
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ summary, findings: all.map(serialize), ignoredFindings: ignoredFindings.map(serialize) }, null, 2)}\n`);
  } else {
    for (const item of all) {
      const prefix = item.severity === 'error' ? 'FAIL' : 'WARN';
      process.stdout.write(`${prefix} ${item.path}:${item.line} [${item.id}] ${item.message}${item.commit ? ` (commit ${item.commit})` : ''}\n`);
    }
    for (const item of ignoredFindings) {
      process.stdout.write(`IGNORED ${item.path}:${item.line} [${item.id}] ${item.message}${item.commit ? ` (commit ${item.commit})` : ''}\n`);
    }
    process.stdout.write(`leak-scan: ${summary.status} — ${summary.errors} falha(s), ${summary.warnings} aviso(s), ${summary.ignored} achado(s) em arquivo(s) ignorado(s) pelo Git, ${summary.filesScanned} arquivo(s) de texto analisado(s)${options.history ? ', histórico solicitado' : ''}.\n`);
  }
  process.exitCode = findings.length || (options.strict && warnings.length) ? 1 : 0;
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}
if (isMain()) main();
