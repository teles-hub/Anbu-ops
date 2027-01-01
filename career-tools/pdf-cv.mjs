#!/usr/bin/env node
// [CT/GX] Compila currículo JSON em HTML local + PDF A4 zero-npm via Chromium.
// Entrada: cv.json + flags (--template, --layout, --verify-python, --strict, --json...).
// Saída: HTML/PDF em output/ + status JSON; gates de fatos/privacidade/offline.
// Compila currículo JSON em HTML local offline e PDF via Chromium headless, sem dependências npm.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderTemplate, resolveContact } from './render-cv-local.mjs';
import { parsePythonCommand } from './run-python.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const TEMPLATES_DIR = join(REPO_ROOT, 'third_party', 'career-ops', 'templates');
const FONTS_DIR = join(REPO_ROOT, 'third_party', 'career-ops', 'fonts');
const SECTIONS_DIR = join(TEMPLATES_DIR, 'ats', 'sections');
const DEFAULT_CONTACT = join(REPO_ROOT, 'career-data', 'contato.local.json');
const COMPACT_TEMPLATE_NAME = 'ats-1p';
const DEFAULT_TEMPLATE = COMPACT_TEMPLATE_NAME;
// Layout adaptativo tenta do mais espaçoso ao mais compacto (piso 8,5pt).
const LAYOUT_ORDER = ['espacoso', 'padrao', 'compacto', 'limite'];
const LAYOUT_PROFILES = {
  espacoso: { bodyFontPt: 10.0, lineHeight: 1.42, marginVmm: 14, marginHmm: 15, nameFontPt: 19, sectionGapPt: 13, itemGapPt: 4.5 },
  padrao: { bodyFontPt: 9.5, lineHeight: 1.36, marginVmm: 12, marginHmm: 14, nameFontPt: 18, sectionGapPt: 10.5, itemGapPt: 3.5 },
  compacto: { bodyFontPt: 9.0, lineHeight: 1.30, marginVmm: 10.5, marginHmm: 12.5, nameFontPt: 16.5, sectionGapPt: 8.5, itemGapPt: 2.5 },
  limite: { bodyFontPt: 8.5, lineHeight: 1.24, marginVmm: 10, marginHmm: 12, nameFontPt: 15.5, sectionGapPt: 7, itemGapPt: 2 },
};
const PT_PER_MM = 72 / 25.4;
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const LAYOUT_TARGET_RATIO = 0.92;
// Templates permitidos; o padrão compacto é ats-1p.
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
const USAGE = 'Uso: node career-tools/pdf-cv.mjs <cv.json> [-o <cv.pdf> | --out-dir <dir> --company <empresa> --role <vaga> [--version <N>]] [--html-out <cv.html>] [--source <cv.md>] [--facts <cv-facts.json>] [--template <nome>] [--layout auto|espacoso|padrao|compacto|limite] [--max-pages <N>] [--browser <caminho>] [--html-only] [--force] [--strict] [--verify-python] [--json]';
const BROWSER_TIMEOUT_MS = 30000;
// Script pypdf que confere páginas, MediaBox A4 e vazamento de caminho no PDF.
const PDF_VERIFY_SCRIPT = [
  'import json, os, sys',
  'import pypdf',
  'path = sys.argv[1]',
  'html_name = sys.argv[2]',
  'reader = pypdf.PdfReader(path)',
  'box = reader.pages[0].mediabox',
  'page_width = float(box[2]) - float(box[0])',
  'page_height = float(box[3]) - float(box[1])',
  'text = "\\n".join((page.extract_text() or "") for page in reader.pages)',
  'leak = ("file:///" in text) or (html_name in text) or (os.path.basename(path) in text)',
  'print(json.dumps({"pages": len(reader.pages), "chars": len(text), "headerFooterLeak": leak, "pageWidthPt": page_width, "pageHeightPt": page_height}))',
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
  const stringKeys = ['name', 'title', 'subtitulo', 'lang', 'location', 'linkedin', 'portfolio', 'objetivo', 'summary'];
  const listKeys = ['competencias', 'formacaoComplementar', 'competencies', 'experience', 'projects', 'education', 'certifications', 'awards', 'skills'];
  for (const key of Object.keys(input)) {
    if (!stringKeys.includes(key) && !listKeys.includes(key)) throw new Error(`campo desconhecido: ${key}`);
  }
  const resume = {};
  for (const key of stringKeys) resume[key] = expectString(input[key], key);
  if (!resume.name.trim()) throw new Error('campo obrigatório ausente: name');
  resume.lang = resume.lang.trim() || 'pt-BR';
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(resume.lang)) throw new Error('lang inválido');
  resume.competencias = expectStringArray(input.competencias, 'competencias');
  resume.formacaoComplementar = expectStringArray(input.formacaoComplementar, 'formacaoComplementar');
  resume.competencies = expectStringArray(input.competencies, 'competencies');
  resume.experience = expectEntries(input.experience, 'experience', ['role', 'company', 'period', 'location', 'context', 'bullets'], (e, p) => ({
    role: expectString(e.role, `${p}.role`),
    company: expectString(e.company, `${p}.company`),
    period: expectString(e.period, `${p}.period`),
    location: expectString(e.location, `${p}.location`),
    context: expectString(e.context, `${p}.context`),
    bullets: expectStringArray(e.bullets, `${p}.bullets`),
  }));
  resume.projects = expectEntries(input.projects, 'projects', ['name', 'badge', 'meta', 'description', 'tech', 'url'], (e, p) => ({
    name: expectString(e.name, `${p}.name`),
    badge: expectString(e.badge, `${p}.badge`),
    meta: expectString(e.meta, `${p}.meta`),
    description: expectString(e.description, `${p}.description`),
    tech: expectString(e.tech, `${p}.tech`),
    url: expectString(e.url, `${p}.url`),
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
  if (typeof name !== 'string' || (name !== COMPACT_TEMPLATE_NAME && !ALLOWED_TEMPLATES.has(name))) {
    throw new Error('template fora da allowlist da Fase 5');
  }
  if (name === COMPACT_TEMPLATE_NAME) return null;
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

export function rewriteFontUrls(html, htmlOutAbs, deps = {}) {
  const pathApi = deps.pathApi || { basename, dirname, isAbsolute, join, relative, resolve };
  const fontsDir = deps.fontsDir || FONTS_DIR;
  const exists = deps.exists || existsSync;
  const mkdir = deps.mkdir || ((dir) => mkdirSync(dir, { recursive: true }));
  const copyFile = deps.copyFile || copyFileSync;
  return html.replace(/url\(\s*(['"]?)\.\/fonts\/([A-Za-z0-9._-]+\.woff2)\1\s*\)/g, (_, _quote, file) => {
    const fontAbs = pathApi.join(fontsDir, file);
    const fromFonts = pathApi.relative(pathApi.resolve(fontsDir), pathApi.resolve(fontAbs));
    if (pathApi.basename(fontAbs) !== file || !fromFonts || fromFonts === '..' || fromFonts.startsWith(`..${pathApi.sep}`) || pathApi.isAbsolute(fromFonts)) {
      throw new Error(`fonte fora do diretório local: ${file}`);
    }
    if (!exists(fontAbs)) throw new Error(`fonte local ausente: ${file}`);
    const outDir = pathApi.dirname(pathApi.resolve(htmlOutAbs));
    const rel = pathApi.relative(outDir, fontAbs);
    if (pathApi.isAbsolute(rel)) {
      const fontsOutDir = pathApi.join(outDir, 'fonts');
      mkdir(fontsOutDir);
      copyFile(fontAbs, pathApi.join(fontsOutDir, file));
      return `url('fonts/${file}')`;
    }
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
  tpl = ensureA4PageCss(tpl);
  return rewriteFontUrls(tpl, htmlOutAbs);
}

function formatNumber(value) {
  return String(Math.round(value * 100) / 100);
}

function roundPt(value) {
  return Math.round(value * 10) / 10;
}

function ensureA4PageCss(html) {
  const text = String(html || '');
  if (/@page\s*\{[^}]*size\s*:\s*A4\b/i.test(text)) return text;
  const style = '<style>@page { size: A4; }</style>';
  if (/<\/head>/i.test(text)) {
    return text.replace(/<\/head>/i, style + '\n</head>');
  }
  return style + '\n' + text;
}

export function inspectPdfPageSize(widthPt, heightPt, tolerance = 3) {
  const w = Number(widthPt);
  const h = Number(heightPt);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { ok: false, size: 'unknown', widthPt: null, heightPt: null, reason: 'MediaBox ausente ou inválido' };
  }
  const close = (value, expected) => Math.abs(value - expected) <= tolerance;
  const isA4 = (close(w, 595.28) && close(h, 841.89)) || (close(w, 841.89) && close(h, 595.28));
  if (isA4) return { ok: true, size: 'A4', widthPt: w, heightPt: h };
  const isLetter = (close(w, 612) && close(h, 792)) || (close(w, 792) && close(h, 612));
  if (isLetter) {
    return {
      ok: false,
      size: 'Letter',
      widthPt: w,
      heightPt: h,
      reason: 'Página em Letter; esperado A4 (595.28 x 841.89 pt)',
    };
  }
  return {
    ok: false,
    size: 'other',
    widthPt: w,
    heightPt: h,
    reason: 'Tamanho de página fora do A4: ' + w.toFixed(1) + ' x ' + h.toFixed(1) + ' pt',
  };
}

export function normalizeContactItem(value) {
  return String(value ?? '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildContactItems(resume) {
  return [resume.location, '{{TELEFONE}}', '{{EMAIL}}', resume.linkedin, resume.portfolio]
    .map(normalizeContactItem)
    .filter(Boolean);
}

function normalizeProjectMeta(entry) {
  const explicit = String(entry.meta ?? '').trim();
  const raw = explicit || [String(entry.badge ?? '').trim(), String(entry.tech ?? '').trim()].filter(Boolean).join(' — ');
  return raw.replace(/\s+/g, ' ').replace(/^[—–-]\s*/, '').trim();
}

function compactStyle(presetName) {
  const profile = LAYOUT_PROFILES[presetName];
  const headingFontPt = profile.bodyFontPt;
  const subtitleFontPt = Math.max(8.5, roundPt(profile.bodyFontPt + 0.2));
  const contactFontPt = Math.max(8.5, roundPt(profile.bodyFontPt - 0.5));
  return `
@page { size: A4; margin: ${formatNumber(profile.marginVmm)}mm ${formatNumber(profile.marginHmm)}mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: "Segoe UI", Arial, Helvetica, sans-serif; font-size: ${formatNumber(profile.bodyFontPt)}pt; line-height: ${formatNumber(profile.lineHeight)}; color: #1a1a1a; font-weight: 400; }
.cv-header { margin-bottom: 4pt; }
h1 { font-size: ${formatNumber(profile.nameFontPt)}pt; line-height: 1.15; margin: 0; font-weight: 700; letter-spacing: 0.2pt; color: #111111; }
.subtitle { font-size: ${formatNumber(subtitleFontPt)}pt; font-weight: 600; margin-top: 1pt; color: #111111; }
.contact { font-size: ${formatNumber(contactFontPt)}pt; line-height: 1.25; margin-top: 2pt; white-space: nowrap; color: #1a1a1a; font-weight: 400; }
.contact .sep { color: #111111; }
section { margin-top: ${formatNumber(profile.sectionGapPt)}pt; }
h2 { font-size: ${formatNumber(headingFontPt)}pt; line-height: 1.25; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3pt; margin: 0 0 2.5pt 0; padding-bottom: 1pt; border-bottom: 0.6pt solid #111111; color: #111111; break-after: avoid; page-break-after: avoid; }
p { margin: 0 0 2pt 0; }
ul { margin: 0; padding-left: 13pt; list-style: disc outside; }
li { margin: 0 0 ${formatNumber(profile.itemGapPt)}pt 0; break-inside: avoid; page-break-inside: avoid; }
.project, .edu-entry { margin-bottom: ${formatNumber(profile.itemGapPt)}pt; break-inside: avoid; page-break-inside: avoid; }
.project-head, .edu-line { font-weight: 400; }
strong { font-weight: 600; color: #111111; }
.project-meta { color: #1a1a1a; font-weight: 400; }
.project-desc, .edu-desc { margin-top: 0.5pt; }
.project-link { margin-top: 0.5pt; white-space: nowrap; }
`.trim();
}

function estimatedWrappedLines(text, widthPt, fontPt) {
  const paragraphs = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!paragraphs.length) return 0;
  const charPt = fontPt * 0.52;
  let total = 0;
  for (const paragraph of paragraphs) {
    const words = paragraph.split(' ');
    let used = 0;
    let lines = 1;
    for (const word of words) {
      const wordWidth = word.length * charPt;
      const placeWord = () => {
        if (wordWidth <= widthPt) {
          used = wordWidth;
          return;
        }
        const extra = Math.ceil(wordWidth / widthPt);
        lines += extra - 1;
        used = wordWidth - (extra - 1) * widthPt;
        if (used <= 0) used = widthPt;
      };
      if (used === 0) placeWord();
      else if (used + charPt + wordWidth <= widthPt) used += charPt + wordWidth;
      else {
        lines += 1;
        placeWord();
      }
    }
    total += lines;
  }
  return total;
}

export function estimateCompactLayout(resume, presetName) {
  const profile = LAYOUT_PROFILES[presetName];
  if (!profile) throw new Error(`layout desconhecido: ${presetName}`);
  const widthPt = (A4_WIDTH_MM - 2 * profile.marginHmm) * PT_PER_MM;
  const heightPt = (A4_HEIGHT_MM - 2 * profile.marginVmm) * PT_PER_MM;
  const lineHeightPt = profile.bodyFontPt * profile.lineHeight;
  const sectionHeadPt = profile.sectionGapPt + profile.bodyFontPt * 1.25 + 3.5;
  const subtitleFontPt = Math.max(8.5, roundPt(profile.bodyFontPt + 0.2));
  const contactFontPt = Math.max(8.5, roundPt(profile.bodyFontPt - 0.5));
  let height = profile.nameFontPt * 1.15 + 2;
  const subtitle = String(resume.subtitulo || '').trim() || String(resume.title || '').trim();
  if (subtitle) height += subtitleFontPt * 1.25 + 1;
  const contactText = buildContactItems(resume).join(' | ');
  if (contactText) height += estimatedWrappedLines(contactText, widthPt, contactFontPt) * contactFontPt * 1.25 + 2;
  height += 4;

  const addParagraphSection = (value) => {
    const text = String(value || '').trim();
    if (!text) return;
    height += sectionHeadPt + estimatedWrappedLines(text, widthPt, profile.bodyFontPt) * lineHeightPt + 2;
  };
  addParagraphSection(resume.objetivo);
  addParagraphSection(resume.summary);

  const skills = (Array.isArray(resume.skills) ? resume.skills : []).map((entry) => {
    const category = String(entry.category || '').trim();
    const items = (Array.isArray(entry.items) ? entry.items : []).map((item) => String(item || '').trim()).filter(Boolean);
    if (!category && !items.length) return '';
    return `${category ? `${category}: ` : ''}${items.join(', ')}`;
  }).filter(Boolean);
  if (skills.length) {
    height += sectionHeadPt;
    for (const line of skills) height += estimatedWrappedLines(line, widthPt - 13, profile.bodyFontPt) * lineHeightPt + profile.itemGapPt;
  }

  const projects = (Array.isArray(resume.projects) ? resume.projects : []).map((entry) => {
    const name = String(entry.name || '').trim();
    const description = String(entry.description || '').trim();
    if (!name && !description) return null;
    return { name, description, meta: normalizeProjectMeta(entry), url: String(entry.url || '').trim() };
  }).filter(Boolean);
  if (projects.length) {
    height += sectionHeadPt;
    for (const project of projects) {
      const head = [project.name, project.meta].filter(Boolean).join(' — ');
      height += estimatedWrappedLines(head, widthPt, profile.bodyFontPt) * lineHeightPt;
      if (project.description) height += 0.5 + estimatedWrappedLines(project.description, widthPt, profile.bodyFontPt) * lineHeightPt;
      if (project.url) {
        const label = `${/github\.com\//i.test(project.url) ? 'GitHub' : 'Link'}: ${project.url}`;
        height += 0.5 + estimatedWrappedLines(label, widthPt, profile.bodyFontPt) * lineHeightPt;
      }
      height += profile.itemGapPt;
    }
  }

  const education = (Array.isArray(resume.education) ? resume.education : []).map((entry) => {
    const title = String(entry.title || '').trim();
    const org = String(entry.org || '').trim();
    const year = String(entry.year || '').trim();
    const description = String(entry.description || '').trim();
    if (!title && !org && !description) return null;
    return { title, org, year, description };
  }).filter(Boolean);
  if (education.length) {
    height += sectionHeadPt;
    for (const entry of education) {
      const head = `${entry.title}${entry.org ? ` — ${entry.org}` : ''}${entry.year ? ` (${entry.year})` : ''}`;
      height += estimatedWrappedLines(head, widthPt, profile.bodyFontPt) * lineHeightPt;
      if (entry.description) height += 0.5 + estimatedWrappedLines(entry.description, widthPt, profile.bodyFontPt) * lineHeightPt;
      height += profile.itemGapPt;
    }
  }

  const addListSection = (items) => {
    const lines = (Array.isArray(items) ? items : []).map((item) => String(item || '').trim()).filter(Boolean);
    if (!lines.length) return;
    height += sectionHeadPt;
    for (const line of lines) height += estimatedWrappedLines(line, widthPt - 13, profile.bodyFontPt) * lineHeightPt + profile.itemGapPt;
  };
  addListSection(resume.formacaoComplementar);
  addListSection(resume.competencias);

  const usableHeightPt = roundPt(heightPt);
  return {
    preset: presetName,
    bodyFontPt: profile.bodyFontPt,
    lineHeight: profile.lineHeight,
    estimatedHeightPt: roundPt(height),
    usableHeightPt,
    maxEstimatedHeightPt: roundPt(heightPt * LAYOUT_TARGET_RATIO),
  };
}

export function selectCompactLayout(resume, mode = 'auto') {
  if (mode !== 'auto') {
    if (!Object.prototype.hasOwnProperty.call(LAYOUT_PROFILES, mode)) throw new Error(`layout inválido: ${mode}`);
    return estimateCompactLayout(resume, mode);
  }
  for (const preset of LAYOUT_ORDER) {
    const estimate = estimateCompactLayout(resume, preset);
    if (estimate.estimatedHeightPt <= estimate.maxEstimatedHeightPt) return estimate;
  }
  return estimateCompactLayout(resume, 'limite');
}

function compactSection(title, bodyHtml) {
  if (!bodyHtml) return '';
  return `<section>\n<h2>${escapeHtml(title)}</h2>\n${bodyHtml}\n</section>`;
}

function renderCompactHtml({ resume, layoutPreset }) {
  const esc = escapeHtml;
  const preset = layoutPreset || selectCompactLayout(resume, 'auto').preset;
  const subtitle = resume.subtitulo.trim() || resume.title.trim();
  const contactHtml = buildContactItems(resume).map(esc).join('<span class="sep"> | </span>');

  const objective = resume.objetivo.trim() ? `<p>${esc(resume.objetivo.trim())}</p>` : '';
  const summary = resume.summary.trim() ? `<p>${esc(resume.summary.trim())}</p>` : '';

  const skillLines = resume.skills.map((entry) => {
    const category = entry.category.trim();
    const items = entry.items.map((item) => item.trim()).filter(Boolean);
    if (!category && !items.length) return '';
    const head = category ? `<strong>${esc(category)}:</strong> ` : '';
    return `<li>${head}${esc(items.join(', '))}</li>`;
  }).filter(Boolean);
  const skills = skillLines.length ? `<ul>\n${skillLines.join('\n')}\n</ul>` : '';

  const projectBlocks = resume.projects.map((entry) => {
    const name = entry.name.trim();
    const description = entry.description.trim();
    if (!name && !description) return '';
    const meta = normalizeProjectMeta(entry);
    const head = `<div class="project-head"><strong>${esc(name)}</strong>${meta ? ` <span class="project-meta">— ${esc(meta)}</span>` : ''}</div>`;
    const desc = description ? `<div class="project-desc">${esc(description)}</div>` : '';
    const url = entry.url.trim();
    const label = /github\.com\//i.test(url) ? 'GitHub' : 'Link';
    const link = url ? `<div class="project-link"><strong>${label}:</strong> ${esc(url)}</div>` : '';
    return `<div class="project">${head}${desc}${link}</div>`;
  }).filter(Boolean);
  const projects = projectBlocks.length ? `<div class="project-list">\n${projectBlocks.join('\n')}\n</div>` : '';

  const educationLines = resume.education.map((entry) => {
    const title = entry.title.trim();
    const org = entry.org.trim();
    const year = entry.year.trim();
    const description = entry.description.trim();
    if (!title && !org && !description) return '';
    const head = `<div class="edu-line"><strong>${esc(title)}</strong>${org ? ` — ${esc(org)}` : ''}${year ? ` <span class="edu-year">(${esc(year)})</span>` : ''}</div>`;
    const desc = description ? `<div class="edu-desc">${esc(description)}</div>` : '';
    return `<div class="edu-entry">${head}${desc}</div>`;
  }).filter(Boolean);
  const education = educationLines.length ? `<div class="edu-list">\n${educationLines.join('\n')}\n</div>` : '';

  const extraLines = resume.formacaoComplementar.map((item) => item.trim()).filter(Boolean);
  const extraEducation = extraLines.length ? `<ul>\n${extraLines.map((item) => `<li>${esc(item)}</li>`).join('\n')}\n</ul>` : '';
  const competencyLines = resume.competencias.map((item) => item.trim()).filter(Boolean);
  const competencies = competencyLines.length ? `<ul>\n${competencyLines.map((item) => `<li>${esc(item)}</li>`).join('\n')}\n</ul>` : '';

  const sections = [
    compactSection('Objetivo', objective),
    compactSection('Resumo', summary),
    compactSection('Habilidades técnicas', skills),
    compactSection('Projetos', projects),
    compactSection('Formação acadêmica', education),
    compactSection('Formação complementar', extraEducation),
    compactSection('Competências comportamentais', competencies),
  ].filter(Boolean).join('\n');

  return [
    '<!doctype html>',
    `<html lang="${esc(resume.lang)}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(resume.name.trim())} - CV</title>`,
    `<style>\n${compactStyle(preset)}\n</style>`,
    '</head>',
    '<body>',
    '<header class="cv-header">',
    `<h1>${esc(resume.name.trim())}</h1>`,
    ...(subtitle ? [`<div class="subtitle">${esc(subtitle)}</div>`] : []),
    `<div class="contact">${contactHtml}</div>`,
    '</header>',
    ...(sections ? [sections] : []),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function decodeVisibleEntities(text) {
  return String(text).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordf: 'ª', ordm: 'º' };
    return Object.prototype.hasOwnProperty.call(entities, body.toLowerCase()) ? entities[body.toLowerCase()] : match;
  });
}

function extractVisibleText(html) {
  const raw = String(html ?? '');
  const bodyMatch = raw.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const scoped = bodyMatch ? bodyMatch[1] : raw;
  return decodeVisibleEntities(scoped
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, '\n'));
}

export function findMarkdownArtifacts(html) {
  const text = extractVisibleText(html);
  const artifacts = [];
  if (text.includes('*')) artifacts.push('asterisk');
  if (text.includes('`')) artifacts.push('backtick');
  if (/\(\s*['"][A-Za-zÀ-ÿ][^'"\n)]*\)/.test(text)) artifacts.push('loose-quote');
  return artifacts;
}

export function findFormatViolations(html) {
  const text = extractVisibleText(html);
  const violations = [];
  let depth = 0;
  let unbalancedParens = false;
  for (const char of text) {
    if (char === '(') depth += 1;
    else if (char === ')') {
      if (depth === 0) {
        unbalancedParens = true;
        break;
      }
      depth -= 1;
    }
  }
  if (depth !== 0) unbalancedParens = true;
  if (unbalancedParens) violations.push('unbalanced-parens');

  const contactMatch = String(html ?? '').match(/<div class="contact">([\s\S]*?)<\/div>/i);
  if (contactMatch) {
    const contactText = decodeVisibleEntities(contactMatch[1].replace(/<[^>]+>/g, '')).trim();
    const items = contactText.split(' | ');
    const contactBad = !contactText
      || contactText.startsWith('|')
      || contactText.endsWith('|')
      || contactText.includes('||')
      || items.some((item) => !item.trim() || item.includes('|') || /\s{2,}/.test(item) || item !== item.trim());
    if (contactBad) violations.push('contact-separator');
  }
  return violations;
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

function parsePositiveInt(raw, flag) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) throw new Error(`${flag} exige inteiro >= 1`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${flag} exige inteiro >= 1`);
  return parsed;
}

function parseArgs(argv) {
  const opts = {
    input: null, output: null, htmlOut: null, source: null, facts: null,
    template: DEFAULT_TEMPLATE, browser: null, htmlOnly: false, force: false,
    strict: false, verifyPython: false, json: false, help: false,
    maxPages: 1, outDir: 'output', company: null, role: null, version: null,
    layout: 'auto',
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
    else if (a === '--layout') opts.layout = value(a);
    else if (a.startsWith('--layout=')) opts.layout = a.slice(9);
    else if (a === '--max-pages') opts.maxPages = parsePositiveInt(value(a), '--max-pages');
    else if (a.startsWith('--max-pages=')) opts.maxPages = parsePositiveInt(a.slice(12), '--max-pages');
    else if (a === '--out-dir') opts.outDir = value(a);
    else if (a.startsWith('--out-dir=')) opts.outDir = a.slice(10);
    else if (a === '--company') opts.company = value(a);
    else if (a.startsWith('--company=')) opts.company = a.slice(10);
    else if (a === '--role') opts.role = value(a);
    else if (a.startsWith('--role=')) opts.role = a.slice(7);
    else if (a === '--version') opts.version = parsePositiveInt(value(a), '--version');
    else if (a.startsWith('--version=')) opts.version = parsePositiveInt(a.slice(10), '--version');
    else if (a === '--stdout') throw new Error('--stdout não é permitido: a saída é gravada em arquivo');
    else if (a.startsWith('-')) throw new Error(`opção não reconhecida: ${a}`);
    else if (!opts.input) opts.input = a;
    else throw new Error('mais de um arquivo de entrada foi informado');
  }
  if (opts.help) return opts;
  if (!opts.input) throw new Error('informe o arquivo .json de currículo');
  opts.layout = opts.layout.trim();
  if (opts.layout !== 'auto' && !Object.prototype.hasOwnProperty.call(LAYOUT_PROFILES, opts.layout)) {
    throw new Error('--layout exige um de: auto, espacoso, padrao, compacto, limite');
  }
  if (opts.company !== null) opts.company = opts.company.trim();
  if (opts.role !== null) opts.role = opts.role.trim();
  if (opts.outDir !== null) opts.outDir = opts.outDir.trim();
  if (opts.company === '') throw new Error('--company não pode ser vazio');
  if (opts.role === '') throw new Error('--role não pode ser vazio');
  if (!opts.outDir) throw new Error('--out-dir não pode ser vazio');
  if (!opts.output && (!opts.company || !opts.role)) {
    throw new Error('informe -o/--output <caminho.pdf> ou --company e --role');
  }
  return opts;
}

function deriveHtmlOut(outputAbs, htmlOutOpt) {
  if (htmlOutOpt) return resolve(htmlOutOpt);
  if (/\.pdf$/i.test(outputAbs)) return outputAbs.replace(/\.pdf$/i, '.html');
  return `${outputAbs}.html`;
}

function sanitizeFileSegment(value, label) {
  const cleaned = String(value ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/[_-]{2,}/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '');
  if (!cleaned) throw new Error(`não foi possível derivar nome de arquivo a partir de ${label}`);
  return cleaned;
}

function deriveOutputPaths(opts, resume) {
  if (opts.output) {
    const outputAbs = resolve(process.cwd(), opts.output);
    return { outputAbs, htmlOutAbs: deriveHtmlOut(outputAbs, opts.htmlOut) };
  }
  const outDirAbs = resolve(process.cwd(), opts.outDir);
  const nameParts = String(resume.name).trim().split(/\s+/).slice(0, 2).join(' ');
  const segments = [
    'Curriculo',
    sanitizeFileSegment(nameParts, 'nome'),
    sanitizeFileSegment(opts.company, 'empresa'),
    sanitizeFileSegment(opts.role, 'vaga'),
  ];
  if (opts.version !== null) segments.push(`v${opts.version}`);
  const base = segments.join('_');
  const outputAbs = join(outDirAbs, `${base}.pdf`);
  const htmlOutAbs = opts.htmlOut ? resolve(process.cwd(), opts.htmlOut) : join(outDirAbs, `${base}.html`);
  return { outputAbs, htmlOutAbs };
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

export function findBrowser(explicit, { platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (explicit) {
    if (!exists(explicit)) throw new Error('navegador informado em --browser não encontrado');
    return explicit;
  }
  const envBrowser = env.ANBU_BROWSER;
  if (envBrowser) {
    if (!exists(envBrowser)) throw new Error('ANBU_BROWSER aponta para caminho inexistente');
    return envBrowser;
  }
  const candidates = [];
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = env.LOCALAPPDATA || '';
    candidates.push(
      join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(local ? [join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
      join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
    );
  }
  for (const candidate of candidates) {
    if (candidate && exists(candidate)) return candidate;
  }
  throw new Error('nenhum navegador Chromium encontrado (Chrome/Edge/Brave)');
}

function findPypdfPython() {
  const candidates = [];
  const addCandidate = (raw) => {
    if (!raw || !String(raw).trim()) return;
    try {
      const parsed = parsePythonCommand(raw);
      const key = `${parsed.command}\u0000${parsed.prefixArgs.join('\u0000')}`;
      if (!candidates.some((candidate) => candidate.key === key)) {
        candidates.push({ ...parsed, key });
      }
    } catch { /* comando configurado inválido não derruba o PDF */ }
  };

  addCandidate(process.env.ANBU_PYTHON);
  try {
    const configPath = join(REPO_ROOT, 'config.local.json');
    if (existsSync(configPath)) {
      const config = JSON.parse(readFileSync(configPath, 'utf8'));
      addCandidate(config && config.python);
    }
  } catch { /* config ausente/inválido segue para PATH */ }
  if (process.platform === 'win32') addCandidate('py -3');
  addCandidate('python');
  addCandidate('python3');

  for (const candidate of candidates) {
    const probe = spawnSync(candidate.command, [...candidate.prefixArgs, '-c', 'import pypdf,sys;sys.stdout.write(getattr(pypdf,"__version__","?"))'], {
      encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout && probe.stdout.trim()) {
      return { command: candidate.command, prefixArgs: candidate.prefixArgs };
    }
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
    if (result.pageSize && Number.isFinite(result.pageSize.widthPt) && Number.isFinite(result.pageSize.heightPt)) {
      parts.push(`MediaBox: ${result.pageSize.widthPt.toFixed(2)} x ${result.pageSize.heightPt.toFixed(2)} pt`);
    }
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
    maxPages: opts.maxPages,
    layoutMode: opts.layout,
    layoutPreset: null,
    layoutScore: null,
    layoutAttempts: 0,
    bodyFontPt: null,
    lineHeight: null,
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
    if (templatePath) {
      partials = loadPartials();
      templateText = readFileSync(templatePath, 'utf8');
    }
  } catch (error) {
    return stop('error', 2, 'template', error.message);
  }

  let outputAbs;
  let htmlOutAbs;
  try {
    ({ outputAbs, htmlOutAbs } = deriveOutputPaths(opts, resume));
  } catch (error) {
    return stop('error', 2, 'args', error.message);
  }
  if (htmlOutAbs === outputAbs) return stop('error', 2, 'args', 'HTML e PDF não podem usar o mesmo caminho');
  if (!opts.force && (existsSync(htmlOutAbs) || (!opts.htmlOnly && existsSync(outputAbs)))) {
    return stop('error', 2, 'output', 'arquivo de saída já existe; use --force');
  }

  const isCompact = opts.template === COMPACT_TEMPLATE_NAME;
  let layoutIndex = 0;
  if (isCompact) {
    try {
      const startPreset = opts.layout === 'auto' ? selectCompactLayout(resume, 'auto').preset : opts.layout;
      layoutIndex = LAYOUT_ORDER.indexOf(startPreset);
    } catch (error) {
      return stop('error', 2, 'args', error.message);
    }
  }

  const workDir = mkdtempSync(join(tmpdir(), 'anbu-pdf-cv-work-'));
  try {
    let attemptCount = 0;
    let browserPath = null;
    let pythonExe = null;
    let pythonChecked = false;
    while (true) {
      attemptCount += 1;
      result.layoutAttempts = attemptCount;
      const preset = isCompact ? LAYOUT_ORDER[layoutIndex] : null;
      if (isCompact) {
        const estimate = estimateCompactLayout(resume, preset);
        result.layoutPreset = preset;
        result.bodyFontPt = estimate.bodyFontPt;
        result.lineHeight = estimate.lineHeight;
        result.layoutScore = {
          estimatedHeightPt: estimate.estimatedHeightPt,
          usableHeightPt: estimate.usableHeightPt,
          maxEstimatedHeightPt: estimate.maxEstimatedHeightPt,
        };
      }
      const attemptDir = join(workDir, `attempt-${attemptCount}`);
      mkdirSync(attemptDir);

      let precontactHtml;
      try {
        precontactHtml = isCompact
          ? renderCompactHtml({ resume, layoutPreset: preset })
          : renderResumeHtml({ resume, templateText, partials, htmlOutAbs });
      } catch (error) {
        return stop('error', 2, 'render', error.message);
      }
      result.steps.render = { status: 'pass', bytes: Buffer.byteLength(precontactHtml, 'utf8') };

      const preViolations = findOfflineViolations(precontactHtml);
      if (preViolations.length) {
        return stop('fail', 1, 'offline', `recurso externo bloqueado: ${preViolations.join(', ')}`);
      }
      result.steps.offline = { status: 'pass' };

      const markdownArtifacts = findMarkdownArtifacts(precontactHtml);
      result.steps.markdown = { status: markdownArtifacts.length ? 'fail' : 'pass', artifacts: markdownArtifacts };
      if (markdownArtifacts.length) {
        return stop('fail', 1, 'markdown', `lixo de Markdown detectado: ${markdownArtifacts.join(', ')}`);
      }

      const formatViolations = findFormatViolations(precontactHtml);
      result.steps.format = { status: formatViolations.length ? 'fail' : 'pass', violations: formatViolations };
      if (formatViolations.length) {
        return stop('fail', 1, 'format', `defeito de forma detectado: ${formatViolations.join(', ')}`);
      }

      const precontactPath = join(attemptDir, 'cv-precontact.html');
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

      const scanDir = join(attemptDir, 'scan');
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
            telefone: escapeHtml(normalizeContactItem(contact.telefone)),
            email: escapeHtml(normalizeContactItem(contact.email)),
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
      const finalFormatViolations = findFormatViolations(finalHtml);
      if (finalFormatViolations.length) {
        result.steps.format = { status: 'fail', violations: finalFormatViolations };
        return stop('fail', 1, 'format', `defeito de forma detectado: ${finalFormatViolations.join(', ')}`);
      }
      try {
        writeAtomic(htmlOutAbs, finalHtml, opts.force || attemptCount > 1);
      } catch (error) {
        return stop('error', 2, 'write', error.message);
      }
      result.html = { written: true, bytes: Buffer.byteLength(finalHtml, 'utf8') };
      result.steps.writeHtml = { status: 'pass', bytes: result.html.bytes };

      if (opts.htmlOnly) {
        result.steps.browser = { status: 'skipped' };
        return stop('pass', 0);
      }

      if (!browserPath) {
        try {
          browserPath = findBrowser(opts.browser);
        } catch (error) {
          return stop('error', 2, 'browser', `${error.message}; use --html-only e Ctrl+P (Salvar como PDF) como fallback, sem instalar nada`);
        }
      }

      const profileDir = join(attemptDir, 'profile');
      mkdirSync(profileDir, { recursive: true });
      const pdfTemp = join(attemptDir, 'cv-print.pdf');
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
      let pageSize = null;
      if (!pythonChecked) {
        pythonChecked = true;
        pythonExe = opts.verifyPython ? findPypdfPython() : null;
      }
      if (pythonExe) {
        const verify = spawnSync(pythonExe.command, [...pythonExe.prefixArgs, '-c', PDF_VERIFY_SCRIPT, pdfTemp, basename(htmlOutAbs)], {
          encoding: 'utf8', windowsHide: true, timeout: 20000,
        });
        let parsed = null;
        try { parsed = JSON.parse(verify.stdout); } catch { /* best effort */ }
        if (verify.status === 0 && parsed && typeof parsed.pages === 'number') {
          verification = 'pypdf';
          pages = parsed.pages;
          textExtracted = parsed.chars > 0;
          headerFooterLeak = Boolean(parsed.headerFooterLeak);
          if (Number.isFinite(Number(parsed.pageWidthPt)) && Number.isFinite(Number(parsed.pageHeightPt))) {
            pageSize = inspectPdfPageSize(parsed.pageWidthPt, parsed.pageHeightPt);
          }
        }
      }
      result.verification = verification;
      result.pages = pages;
      result.pageLimitExceeded = pages === null ? null : pages > opts.maxPages;
      result.textExtracted = textExtracted;
      result.headerFooterLeak = headerFooterLeak;
      result.pageSize = pageSize;

      if (pages !== null && pages > opts.maxPages) {
        const canFallback = isCompact
          && opts.layout === 'auto'
          && Boolean(pythonExe)
          && opts.maxPages === 1
          && layoutIndex < LAYOUT_ORDER.length - 1;
        if (canFallback) {
          rmSync(attemptDir, { recursive: true, force: true });
          layoutIndex += 1;
          continue;
        }
        result.steps.verify = { status: 'fail', verification, pages, maxPages: opts.maxPages, pageLimitExceeded: true };
        result.pdf = { written: false, bytes: pdfBytes.length, header };
        return stop('fail', 1, 'verify', `PDF excede o limite de ${opts.maxPages} página(s); revise o conteúdo ou use --max-pages para aprovar explicitamente`);
      }
      if (pages !== null && (headerFooterLeak || !textExtracted)) {
        result.steps.verify = { status: 'fail', verification, pages, maxPages: opts.maxPages, pageLimitExceeded: false, headerFooterLeak, textExtracted };
        result.pdf = { written: false, bytes: pdfBytes.length, header };
        const reason = headerFooterLeak ? 'cabeçalho/rodapé contém URL ou nome de arquivo' : 'PDF sem texto extraível (não selecionável)';
        return stop('fail', 1, 'verify', reason);
      }
      if (pageSize && !pageSize.ok) {
        result.steps.verify = {
          status: 'fail', verification, pages, maxPages: opts.maxPages,
          pageLimitExceeded: false, headerFooterLeak, textExtracted, pageSize,
        };
        result.pdf = { written: false, bytes: pdfBytes.length, header };
        return stop('fail', 1, 'verify', 'Tamanho de página inválido: ' + pageSize.reason);
      }
      try {
        writeAtomic(outputAbs, pdfBytes, opts.force);
      } catch (error) {
        return stop('error', 2, 'write', error.message);
      }
      result.pdf = { written: true, bytes: pdfBytes.length, header };
      result.steps.verify = {
        status: 'pass', verification, pages, maxPages: opts.maxPages,
        pageLimitExceeded: pages === null ? null : false, headerFooterLeak, textExtracted, pageSize,
      };
      return stop('pass', 0);
    }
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
