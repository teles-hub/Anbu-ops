#!/usr/bin/env node
// Compila currículo JSON em HTML local offline e PDF via Chromium headless, sem dependências npm.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderTemplate, resolveContact } from './render-cv-local.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const TEMPLATES_DIR = join(REPO_ROOT, 'third_party', 'career-ops', 'templates');
const FONTS_DIR = join(REPO_ROOT, 'third_party', 'career-ops', 'fonts');
const SECTIONS_DIR = join(TEMPLATES_DIR, 'ats', 'sections');
const DEFAULT_CONTACT = join(REPO_ROOT, 'career-data', 'contato.local.json');
const DEFAULT_TEMPLATE = 'ats/cv-template.ats.html';
const ALLOWED_TEMPLATES = new Set([
  'cv-template.html',
  'cv-template.compact.html',
  'cv-template.executive.html',
  'cv-template.jake.html',
  'cv-template.leadership.html',
  'cv-template.modern.html',
  'resume-template.html',
  'cover-letter-template.html',
  'ats/cv-template.ats.html',
]);
const SECTION_PARTIALS = ['competencies', 'experience', 'projects', 'education', 'certifications', 'awards', 'skills'];
const PAGE_WIDTH = '7.07in';
const SECTION_LABELS = {
  summary: 'Resumo profissional',
  competencies: 'Competências',
  experience: 'Experiência profissional',
  projects: 'Projetos',
  education: 'Formação acadêmica',
  certifications: 'Certificações',
  awards: 'Prêmios',
  skills: 'Habilidades',
};
const USAGE = 'Uso: node career-tools/pdf-cv.mjs <cv.json> -o <cv.pdf> [--html-out <cv.html>] [--source <cv.md>] [--facts <cv-facts.json>] [--template <nome>] [--browser <caminho>] [--html-only] [--force] [--strict] [--verify-python] [--json]';
const BROWSER_TIMEOUT_MS = 30000;
const PDF_VERIFY_SCRIPT = [
  'import json, os, sys',
  'import pypdf',
  'path = sys.argv[1]',
  'html_name = sys.argv[2]',
  'reader = pypdf.PdfReader(path)',
  'text = "\\n".join((page.extract_text() or "") for page in reader.pages)',
  'leak = ("file:///" in text) or (html_name in text) or (os.path.basename(path) in text)',
  'print(json.dumps({"pages": len(reader.pages), "chars": len(text), "headerFooterLeak": leak}))',
].join('\n');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expectString(value, path) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error(`${path} deve ser string`);
  return value;
}

function expectStringArray(value, path) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${path} deve ser lista de strings`);
  }
  return value.slice();
}

function expectEntries(value, path, allowedKeys, validate) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${path} deve ser lista`);
  return value.map((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isPlainObject(entry)) throw new Error(`${entryPath} deve ser objeto`);
    for (const key of Object.keys(entry)) {
      if (!allowedKeys.includes(key)) throw new Error(`${entryPath}: campo desconhecido ${key}`);
    }
    return validate(entry, entryPath);
  });
}

function validateResume(input) {
  if (!isPlainObject(input)) throw new Error('JSON de currículo deve ser um objeto');
  const stringKeys = ['name', 'title', 'lang', 'location', 'linkedin', 'portfolio', 'summary'];
  const listKeys = ['competencies', 'experience', 'projects', 'education', 'certifications', 'awards', 'skills'];
  for (const key of Object.keys(input)) {
    if (!stringKeys.includes(key) && !listKeys.includes(key)) throw new Error(`campo desconhecido: ${key}`);
  }
  const resume = {};
  for (const key of stringKeys) resume[key] = expectString(input[key], key);
  if (!resume.name.trim()) throw new Error('campo obrigatório ausente: name');
  resume.lang = resume.lang.trim() || 'pt-BR';
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(resume.lang)) throw new Error('lang inválido');
  resume.competencies = expectStringArray(input.competencies, 'competencies');
  resume.experience = expectEntries(input.experience, 'experience', ['role', 'company', 'period', 'location', 'context', 'bullets'], (e, p) => ({
    role: expectString(e.role, `${p}.role`),
    company: expectString(e.company, `${p}.company`),
    period: expectString(e.period, `${p}.period`),
    location: expectString(e.location, `${p}.location`),
    context: expectString(e.context, `${p}.context`),
    bullets: expectStringArray(e.bullets, `${p}.bullets`),
  }));
  resume.projects = expectEntries(input.projects, 'projects', ['name', 'badge', 'description', 'tech'], (e, p) => ({
    name: expectString(e.name, `${p}.name`),
    badge: expectString(e.badge, `${p}.badge`),
    description: expectString(e.description, `${p}.description`),
    tech: expectString(e.tech, `${p}.tech`),
  }));
  resume.education = expectEntries(input.education, 'education', ['title', 'org', 'year', 'description'], (e, p) => ({
    title: expectString(e.title, `${p}.title`),
    org: expectString(e.org, `${p}.org`),
    year: expectString(e.year, `${p}.year`),
    description: expectString(e.description, `${p}.description`),
  }));
  resume.certifications = expectEntries(input.certifications, 'certifications', ['title', 'org', 'year'], (e, p) => ({
    title: expectString(e.title, `${p}.title`),
    org: expectString(e.org, `${p}.org`),
    year: expectString(e.year, `${p}.year`),
  }));
  resume.awards = expectEntries(input.awards, 'awards', ['title', 'org', 'year'], (e, p) => ({
    title: expectString(e.title, `${p}.title`),
    org: expectString(e.org, `${p}.org`),
    year: expectString(e.year, `${p}.year`),
  }));
  resume.skills = expectEntries(input.skills, 'skills', ['category', 'items'], (e, p) => ({
    category: expectString(e.category, `${p}.category`),
    items: expectStringArray(e.items, `${p}.items`),
  }));
  return resume;
}

function resolveTemplate(name) {
  if (typeof name !== 'string' || !ALLOWED_TEMPLATES.has(name)) {
    throw new Error('template fora da allowlist da Fase 5');
  }
  const abs = join(TEMPLATES_DIR, name);
  if (!existsSync(abs)) throw new Error('template ausente no repositório');
  return abs;
}

function loadPartials() {
  const partials = {};
  for (const name of SECTION_PARTIALS) {
    const file = join(SECTIONS_DIR, `${name}.html`);
    if (!existsSync(file)) throw new Error(`parcial ausente: ${name}.html`);
    partials[name] = readFileSync(file, 'utf8');
  }
  return partials;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function fillPartial(partialText, values, present = {}) {
  const entry = partialText.match(/<!--ENTRY-->([\s\S]*?)<!--\/ENTRY-->/);
  if (!entry) throw new Error('parcial ATS sem bloco ENTRY');
  const blocks = new Map();
  const body = entry[1].replace(/<!--([A-Z_]+)-->([\s\S]*?)<!--\/\1-->/g, (_, name, inner) => {
    blocks.set(name, inner);
    return '';
  });
  const fill = (template) => template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (blocks.has(key)) {
      if (present[key]) return fill(blocks.get(key));
      const fallback = blocks.get(key.replace(/_BLOCK$/, '_EMPTY'));
      return fallback ? fill(fallback) : '';
    }
    return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
  });
  return fill(body).trim();
}

function rewriteFontUrls(html, htmlOutAbs) {
  return html.replace(/url\(\s*(['"]?)\.\/fonts\/([A-Za-z0-9._-]+\.woff2)\1\s*\)/g, (_, _quote, file) => {
    const fontAbs = join(FONTS_DIR, file);
    if (!existsSync(fontAbs)) throw new Error(`fonte local ausente: ${file}`);
    const rel = relative(dirname(resolve(htmlOutAbs)), fontAbs);
    if (isAbsolute(rel)) throw new Error('saída em volume diferente do repositório impede caminho relativo de fonte');
    const posixRel = rel.split('\\').join('/');
    return `url('${posixRel.startsWith('.') ? posixRel : `./${posixRel}`}')`;
  });
}

function renderResumeHtml({ resume, templateText, partials, htmlOutAbs }) {
  const esc = escapeHtml;
  let tpl = templateText;
  const linkedin = resume.linkedin ? `<span class="contact-link">${esc(resume.linkedin)}</span>` : '';
  const portfolio = resume.portfolio ? `<span class="contact-link">${esc(resume.portfolio)}</span>` : '';
  tpl = tpl.replace(/<a href="tel:\{\{PHONE\}\}">\{\{PHONE\}\}<\/a>/g, '<a href="tel:{{TELEFONE}}">{{TELEFONE}}</a>');
  tpl = tpl.replace(/<a href="\{\{LINKEDIN_URL\}\}">\{\{LINKEDIN_DISPLAY\}\}<\/a>/g, () => linkedin);
  tpl = tpl.replace(/<a href="\{\{PORTFOLIO_URL\}\}">\{\{PORTFOLIO_DISPLAY\}\}<\/a>/g, () => portfolio);

  const competencies = resume.competencies.map((tag) => fillPartial(partials.competencies, { TAG: esc(tag) })).join('\n');
  const experience = resume.experience.map((entry) => fillPartial(partials.experience, {
    ROLE: esc(entry.role),
    COMPANY: esc(entry.company),
    PERIOD: esc(entry.period),
    LOCATION: esc(entry.location),
    CONTEXT: esc(entry.context),
    BULLETS: entry.bullets.map((bullet) => `<li>${esc(bullet)}</li>`).join(''),
  }, { LOCATION_BLOCK: Boolean(entry.location), CONTEXT_BLOCK: Boolean(entry.context) })).join('\n');
  const projects = resume.projects.map((entry) => fillPartial(partials.projects, {
    NAME: esc(entry.name),
    BADGE: esc(entry.badge),
    DESC: esc(entry.description),
    TECH: esc(entry.tech),
  }, { BADGE_BLOCK: Boolean(entry.badge), DESC_BLOCK: Boolean(entry.description), TECH_BLOCK: Boolean(entry.tech) })).join('\n');
  const education = resume.education.map((entry) => fillPartial(partials.education, {
    TITLE: esc(entry.title),
    ORG: esc(entry.org),
    YEAR: esc(entry.year),
    DESC: esc(entry.description),
  }, { ORG_BLOCK: Boolean(entry.org), DESC_BLOCK: Boolean(entry.description) })).join('\n');
  const certifications = resume.certifications.map((entry) => fillPartial(partials.certifications, {
    TITLE: esc(entry.title),
    ORG: esc(entry.org),
    YEAR: esc(entry.year),
  }, { ORG_BLOCK: Boolean(entry.org), YEAR_BLOCK: Boolean(entry.year) })).join('\n');
  const awards = resume.awards.map((entry) => fillPartial(partials.awards, {
    TITLE: esc(entry.title),
    ORG: esc(entry.org),
    YEAR: esc(entry.year),
  }, { ORG_BLOCK: Boolean(entry.org), YEAR_BLOCK: Boolean(entry.year) })).join('\n');
  const skillEntries = resume.skills.map((entry) => fillPartial(partials.skills, {
    CATEGORY: esc(entry.category),
    ITEMS_TEXT: esc(entry.items.join(', ')),
  }, { CATEGORY_BLOCK: Boolean(entry.category) })).join('\n');
  const skills = skillEntries ? `<div class="skills-grid">\n${skillEntries}\n</div>` : '';

  const sectionTitle = (label, content) => (String(content).trim() ? esc(label) : '');
  const values = {
    LANG: esc(resume.lang),
    NAME: esc(resume.name),
    PAGE_WIDTH,
    TITLE_BLOCK: resume.title.trim() ? `<div class="header-title">${esc(resume.title)}</div>` : '',
    LOCATION: esc(resume.location),
    SUMMARY_TEXT: esc(resume.summary),
    SECTION_SUMMARY: sectionTitle(SECTION_LABELS.summary, resume.summary),
    SECTION_COMPETENCIES: sectionTitle(SECTION_LABELS.competencies, competencies),
    SECTION_EXPERIENCE: sectionTitle(SECTION_LABELS.experience, experience),
    SECTION_PROJECTS: sectionTitle(SECTION_LABELS.projects, projects),
    SECTION_EDUCATION: sectionTitle(SECTION_LABELS.education, education),
    SECTION_CERTIFICATIONS: sectionTitle(SECTION_LABELS.certifications, certifications),
    SECTION_AWARDS: sectionTitle(SECTION_LABELS.awards, awards),
    SECTION_SKILLS: sectionTitle(SECTION_LABELS.skills, skills),
    COMPETENCIES: competencies,
    EXPERIENCE: experience,
    PROJECTS: projects,
    EDUCATION: education,
    CERTIFICATIONS: certifications,
    AWARDS: awards,
    SKILLS: skills,
  };
  tpl = tpl.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (key === 'TELEFONE' || key === 'EMAIL') return match;
    if (key === 'PHONE') return '{{TELEFONE}}';
    if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
    return '';
  });
  return rewriteFontUrls(tpl, htmlOutAbs);
}

export function findOfflineViolations(html) {
  // docs/PDF-FASE5.md: http(s)://, //, @import remoto e tags ativas são bloqueados em qualquer parte do HTML final, inclusive href.
  const s = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  const violations = [];
  const add = (rule) => { if (!violations.includes(rule)) violations.push(rule); };
  if (/https?:\/\//i.test(s)) add('http-url');
  if (s.includes('//')) add('protocol-relative-url');
  if (/<script\b/i.test(s)) add('script-tag');
  if (/<iframe\b/i.test(s)) add('iframe-tag');
  if (/<object\b/i.test(s)) add('object-tag');
  if (/<embed\b/i.test(s)) add('embed-tag');
  if (/<link\b/i.test(s)) add('link-tag');
  if (/<img\b/i.test(s)) add('img-tag');
  if (/\bsrcset\s*=/i.test(s)) add('srcset');
  if (/http-equiv\s*=\s*["']?\s*refresh/i.test(s)) add('meta-refresh');
  if (/@import\b/i.test(s)) add('css-import');
  if (/url\(\s*['"]?\s*(?:https?:|\/\/)/i.test(s)) add('css-url-external');
  if (/javascript\s*:/i.test(s)) add('javascript-uri');
  if (/data\s*:\s*text\/html/i.test(s)) add('data-html-uri');
  return violations;
}

function parseArgs(argv) {
  const opts = {
    input: null, output: null, htmlOut: null, source: null, facts: null,
    template: DEFAULT_TEMPLATE, browser: null, htmlOnly: false, force: false,
    strict: false, verifyPython: false, json: false, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = (flag) => {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Error(`faltou valor para ${flag}`);
      i += 1;
      return next;
    };
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--html-only') opts.htmlOnly = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--verify-python') opts.verifyPython = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--input' || a === '-i') opts.input = value(a);
    else if (a.startsWith('--input=')) opts.input = a.slice(8);
    else if (a === '--output' || a === '-o') opts.output = value(a);
    else if (a.startsWith('--output=')) opts.output = a.slice(9);
    else if (a === '--html-out') opts.htmlOut = value(a);
    else if (a.startsWith('--html-out=')) opts.htmlOut = a.slice(11);
    else if (a === '--source') opts.source = value(a);
    else if (a.startsWith('--source=')) opts.source = a.slice(9);
    else if (a === '--facts') opts.facts = value(a);
    else if (a.startsWith('--facts=')) opts.facts = a.slice(8);
    else if (a === '--template') opts.template = value(a);
    else if (a.startsWith('--template=')) opts.template = a.slice(11);
    else if (a === '--browser') opts.browser = value(a);
    else if (a.startsWith('--browser=')) opts.browser = a.slice(10);
    else if (a === '--stdout') throw new Error('--stdout não é permitido: a saída é gravada em arquivo');
    else if (a.startsWith('-')) throw new Error(`opção não reconhecida: ${a}`);
    else if (!opts.input) opts.input = a;
    else throw new Error('mais de um arquivo de entrada foi informado');
  }
  if (opts.help) return opts;
  if (!opts.input) throw new Error('informe o arquivo .json de currículo');
  if (!opts.output) throw new Error('informe -o/--output <caminho.pdf>');
  return opts;
}

function deriveHtmlOut(outputAbs, htmlOutOpt) {
  if (htmlOutOpt) return resolve(htmlOutOpt);
  if (/\.pdf$/i.test(outputAbs)) return outputAbs.replace(/\.pdf$/i, '.html');
  return `${outputAbs}.html`;
}

function timestampSuffix() {
  return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function writeAtomic(filePath, data, force) {
  const destination = resolve(filePath);
  try { mkdirSync(dirname(destination), { recursive: true, mode: 0o700 }); }
  catch { throw new Error('não foi possível preparar o diretório de saída'); }
  if (existsSync(destination) && !force) throw new Error('arquivo de saída já existe; use --force');
  const temporary = join(dirname(destination), `.anbu-pdf-cv-${timestampSuffix()}.tmp`);
  try {
    writeFileSync(temporary, data, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, destination);
  } catch {
    try { if (existsSync(temporary)) unlinkSync(temporary); } catch { /* best effort */ }
    throw new Error('não foi possível gravar o arquivo de saída');
  }
}

function findBrowser(explicit) {
  if (explicit) {
    if (!existsSync(explicit)) throw new Error('navegador informado em --browser não encontrado');
    return explicit;
  }
  const envBrowser = process.env.ANBU_BROWSER;
  if (envBrowser) {
    if (!existsSync(envBrowser)) throw new Error('ANBU_BROWSER aponta para caminho inexistente');
    return envBrowser;
  }
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ...(local ? [join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error('nenhum navegador Chromium encontrado (Chrome/Edge/Brave)');
}

function findPypdfPython() {
  const candidates = [process.env.ANBU_PYTHON, 'python', 'python3'].filter(Boolean);
  for (const exe of candidates) {
    const probe = spawnSync(exe, ['-c', 'import pypdf,sys;sys.stdout.write(getattr(pypdf,"__version__","?"))'], {
      encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout && probe.stdout.trim()) return exe;
  }
  return null;
}

function emit(result, code, jsonMode) {
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    const parts = [`pdf-cv: ${result.status}`];
    if (result.step) parts.push(`[${result.step}]`);
    if (result.message) parts.push(`- ${result.message}`);
    if (result.html && result.html.written) parts.push(`html=${result.html.bytes}B`);
    if (result.pdf && result.pdf.written) parts.push(`pdf=${result.pdf.bytes}B`);
    if (result.verification) parts.push(`verification=${result.verification}`);
    if (result.pages !== undefined && result.pages !== null) parts.push(`pages=${result.pages}`);
    if (result.mode === 'html-only' && result.status === 'pass') {
      parts.push('abra o HTML e use Ctrl+P > Salvar como PDF sem cabeçalho/rodapé');
    }
    process.stdout.write(`${parts.join(' ')}\n`);
  }
  process.exitCode = code;
}

function runPipeline(opts) {
  const result = {
    status: 'pass',
    mode: opts.htmlOnly ? 'html-only' : 'pdf',
    template: opts.template,
    contactInjected: false,
    steps: {},
  };
  const stop = (status, code, step, message) => {
    result.status = status;
    result.step = step;
    if (message) result.message = message;
    emit(result, code, opts.json);
  };

  const inputAbs = resolve(process.cwd(), opts.input);
  if (!existsSync(inputAbs)) return stop('error', 2, 'args', 'arquivo de entrada não encontrado');
  let resume;
  try {
    resume = validateResume(JSON.parse(readFileSync(inputAbs, 'utf8')));
  } catch (error) {
    return stop('error', 2, 'schema', error.message);
  }
  result.steps.schema = { status: 'pass' };

  let templatePath;
  let templateText;
  let partials;
  try {
    templatePath = resolveTemplate(opts.template);
    partials = loadPartials();
    templateText = readFileSync(templatePath, 'utf8');
  } catch (error) {
    return stop('error', 2, 'template', error.message);
  }

  const outputAbs = resolve(process.cwd(), opts.output);
  const htmlOutAbs = deriveHtmlOut(outputAbs, opts.htmlOut);
  if (htmlOutAbs === outputAbs) return stop('error', 2, 'args', 'HTML e PDF não podem usar o mesmo caminho');
  if (!opts.force && (existsSync(htmlOutAbs) || (!opts.htmlOnly && existsSync(outputAbs)))) {
    return stop('error', 2, 'output', 'arquivo de saída já existe; use --force');
  }

  let precontactHtml;
  try {
    precontactHtml = renderResumeHtml({ resume, templateText, partials, htmlOutAbs });
  } catch (error) {
    return stop('error', 2, 'render', error.message);
  }
  result.steps.render = { status: 'pass', bytes: Buffer.byteLength(precontactHtml, 'utf8') };

  const preViolations = findOfflineViolations(precontactHtml);
  if (preViolations.length) {
    return stop('fail', 1, 'offline', `recurso externo bloqueado: ${preViolations.join(', ')}`);
  }
  result.steps.offline = { status: 'pass' };

  const workDir = mkdtempSync(join(tmpdir(), 'anbu-pdf-cv-work-'));
  try {
    const precontactPath = join(workDir, 'cv-precontact.html');
    // Placeholders de contato não são fatos: neutraliza para o check-facts não tratá-los como siglas.
    const factsHtml = precontactHtml
      .replace(/\{\{TELEFONE\}\}/g, 'telefone')
      .replace(/\{\{EMAIL\}\}/g, 'e-mail');
    writeFileSync(precontactPath, factsHtml, 'utf8');

    const cfArgs = [join(HERE, 'check-facts-ptbr.mjs'), precontactPath, '--json'];
    if (opts.source) cfArgs.push('--source', opts.source);
    if (opts.facts) cfArgs.push('--facts', opts.facts);
    const cf = spawnSync(process.execPath, cfArgs, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    let cfJson = null;
    try { cfJson = JSON.parse(cf.stdout); } catch { /* handled below */ }
    if (!cfJson) {
      const detail = (cf.stderr || '').trim().split(/\r?\n/)[0].slice(0, 200) || 'check-facts falhou sem JSON';
      return stop('error', cf.status === 2 ? 2 : 1, 'checkFacts', detail);
    }
    result.steps.checkFacts = {
      status: cfJson.verdict === 'pass' && cf.status === 0 ? 'pass' : 'fail',
      verdict: cfJson.verdict,
      checked: cfJson.checked,
      violations: (cfJson.violations || []).map(({ kind, text }) => ({ kind, text })),
      warnings: (cfJson.warnings || []).map(({ kind, text }) => ({ kind, text })),
    };
    if (cfJson.verdict !== 'pass' || cf.status !== 0) return stop('fail', cf.status === 2 ? 2 : 1, 'checkFacts');

    const scanDir = join(workDir, 'scan');
    const scanName = 'cv-precontact.html';
    mkdirSync(scanDir);
    writeFileSync(join(scanDir, scanName), precontactHtml, 'utf8');
    const lsArgs = [join(HERE, 'leak-scan.mjs'), '--root', scanDir, '--json'];
    if (opts.strict) lsArgs.push('--strict');
    const ls = spawnSync(process.execPath, lsArgs, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    let lsJson = null;
    try { lsJson = JSON.parse(ls.stdout); } catch { /* handled below */ }
    if (!lsJson) {
      const detail = (ls.stderr || '').trim().split(/\r?\n/)[0].slice(0, 200) || 'leak-scan falhou sem JSON';
      return stop('error', ls.status === 2 ? 2 : 1, 'leakScan', detail);
    }
    const fileFindings = (lsJson.findings || []).filter((finding) => finding.path === scanName);
    const leakErrors = fileFindings.filter((finding) => finding.severity === 'error').length;
    const leakWarnings = fileFindings.filter((finding) => finding.severity === 'warning').length;
    const leakBlocked = leakErrors > 0 || (opts.strict && leakWarnings > 0);
    result.steps.leakScan = {
      status: leakBlocked ? 'fail' : 'pass',
      errors: leakErrors,
      warnings: leakWarnings,
      findings: fileFindings.map(({ line, id, severity }) => ({ line, id, severity })),
    };
    if (leakBlocked) return stop('fail', 1, 'leakScan');

    let finalHtml = precontactHtml;
    const contactPath = process.env.CAREER_CONTACT_FILE || DEFAULT_CONTACT;
    if (existsSync(contactPath)) {
      try {
        const contact = resolveContact(contactPath);
        finalHtml = renderTemplate(precontactHtml, {
          telefone: escapeHtml(contact.telefone),
          email: escapeHtml(contact.email),
        });
        result.contactInjected = true;
      } catch (error) {
        return stop('error', 2, 'contact', error.message);
      }
    }
    const finalViolations = findOfflineViolations(finalHtml);
    if (finalViolations.length) {
      return stop('fail', 1, 'offline', `recurso externo bloqueado: ${finalViolations.join(', ')}`);
    }
    try {
      writeAtomic(htmlOutAbs, finalHtml, opts.force);
    } catch (error) {
      return stop('error', 2, 'write', error.message);
    }
    result.html = { written: true, bytes: Buffer.byteLength(finalHtml, 'utf8') };
    result.steps.writeHtml = { status: 'pass', bytes: result.html.bytes };

    if (opts.htmlOnly) {
      result.steps.browser = { status: 'skipped' };
      return stop('pass', 0);
    }

    let browserPath;
    try {
      browserPath = findBrowser(opts.browser);
    } catch (error) {
      return stop('error', 2, 'browser', `${error.message}; use --html-only e Ctrl+P (Salvar como PDF) como fallback, sem instalar nada`);
    }

    const profileDir = join(workDir, 'profile');
    mkdirSync(profileDir, { recursive: true });
    const pdfTemp = join(workDir, 'cv-print.pdf');
    const browserArgs = [
      '--headless=new',
      '--disable-gpu',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profileDir}`,
      `--print-to-pdf=${pdfTemp}`,
      '--no-pdf-header-footer',
      pathToFileURL(htmlOutAbs).href,
    ];
    const br = spawnSync(browserPath, browserArgs, { encoding: 'utf8', windowsHide: true, timeout: BROWSER_TIMEOUT_MS });
    if (br.error || br.status !== 0 || !existsSync(pdfTemp)) {
      result.steps.browser = { status: 'fail', exit: typeof br.status === 'number' ? br.status : null };
      const suffix = br.error && br.error.code ? ` (${br.error.code})` : '';
      return stop('fail', 1, 'browser', `navegador não gerou o PDF${suffix}; use --html-only e Ctrl+P como fallback`);
    }
    let pdfBytes;
    try { pdfBytes = readFileSync(pdfTemp); }
    catch { return stop('fail', 1, 'browser', 'não foi possível ler o PDF temporário'); }
    const header = pdfBytes.length >= 5 ? pdfBytes.subarray(0, 5).toString('latin1') : '';
    if (header !== '%PDF-') {
      result.steps.browser = { status: 'pass', exit: br.status, bytes: pdfBytes.length };
      return stop('fail', 1, 'verify', 'PDF inválido: cabeçalho %PDF- ausente');
    }
    result.steps.browser = { status: 'pass', exit: br.status, bytes: pdfBytes.length };

    let verification = 'manual-required';
    let pages = null;
    let textExtracted = null;
    let headerFooterLeak = null;
    const pythonExe = opts.verifyPython ? findPypdfPython() : null;
    if (pythonExe) {
      const verify = spawnSync(pythonExe, ['-c', PDF_VERIFY_SCRIPT, pdfTemp, basename(htmlOutAbs)], {
        encoding: 'utf8', windowsHide: true, timeout: 20000,
      });
      let parsed = null;
      try { parsed = JSON.parse(verify.stdout); } catch { /* best effort */ }
      if (verify.status === 0 && parsed && typeof parsed.pages === 'number') {
        verification = 'pypdf';
        pages = parsed.pages;
        textExtracted = parsed.chars > 0;
        headerFooterLeak = Boolean(parsed.headerFooterLeak);
      }
    }
    result.verification = verification;
    result.pages = pages;
    result.pageLimitExceeded = pages === null ? null : pages > 2;
    result.textExtracted = textExtracted;
    result.headerFooterLeak = headerFooterLeak;

    if (pages !== null && pages > 2) {
      result.steps.verify = { status: 'fail', verification, pages, pageLimitExceeded: true };
      result.pdf = { written: false, bytes: pdfBytes.length, header };
      return stop('fail', 1, 'verify', 'PDF excede o limite de 2 páginas; revise o conteúdo ou aprove explicitamente');
    }
    if (pages !== null && (headerFooterLeak || !textExtracted)) {
      result.steps.verify = { status: 'fail', verification, pages, pageLimitExceeded: false, headerFooterLeak, textExtracted };
      result.pdf = { written: false, bytes: pdfBytes.length, header };
      const reason = headerFooterLeak ? 'cabeçalho/rodapé contém URL ou nome de arquivo' : 'PDF sem texto extraível (não selecionável)';
      return stop('fail', 1, 'verify', reason);
    }
    try {
      writeAtomic(outputAbs, pdfBytes, opts.force);
    } catch (error) {
      return stop('error', 2, 'write', error.message);
    }
    result.pdf = { written: true, bytes: pdfBytes.length, header };
    result.steps.verify = {
      status: 'pass', verification, pages,
      pageLimitExceeded: pages === null ? null : false, headerFooterLeak, textExtracted,
    };
    return stop('pass', 0);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function main() {
  const rawArgs = process.argv.slice(2);
  const jsonHint = rawArgs.includes('--json');
  let opts;
  try { opts = parseArgs(rawArgs); }
  catch (error) {
    emit({ status: 'error', step: 'args', message: error.message }, 2, jsonHint);
    return;
  }
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  runPipeline(opts);
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}
if (isMain()) main();
