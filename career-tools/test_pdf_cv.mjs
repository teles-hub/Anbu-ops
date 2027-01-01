#!/usr/bin/env node
// [CT/GX] Suíte offline do pdf-cv (HTML/PDF, layouts, pypdf e gates).
// Entrada: node career-tools/test_pdf_cv.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Testes da Fase 5 (pdf-cv) com dados 100% sintéticos em diretório temporário.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  buildContactItems, findBrowser, findFormatViolations, findMarkdownArtifacts, findOfflineViolations,
  inspectPdfPageSize, normalizeContactItem, rewriteFontUrls, selectCompactLayout,
} from './pdf-cv.mjs';
import { checkFacts, extractClaims, extractText } from './check-facts-ptbr.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'pdf-cv.mjs');
const FONTS_DIR = resolve(HERE, '..', 'third_party', 'career-ops', 'fonts');
const WORK = mkdtempSync(join(tmpdir(), 'anbu-pdf-cv-test-'));
const notes = [];

function detectPypdfPython() {
  const candidates = [process.env.ANBU_PYTHON, 'python', 'python3'].filter(Boolean);
  for (const exe of candidates) {
    const probe = spawnSync(exe, ['-c', 'import pypdf; print(pypdf.__version__)'], {
      encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    if (probe.status === 0) return exe;
  }
  return null;
}

const pypdfPython = detectPypdfPython();

function fixturePath(...parts) {
  return join(WORK, ...parts);
}

function writeText(rel, content) {
  const file = fixturePath(rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  return file;
}

function writeJson(rel, value) {
  return writeText(rel, JSON.stringify(value, null, 2));
}

const contact = {
  telefone: ['+55', '(00)', `${'0'.repeat(5)}-${'0'.repeat(4)}`].join(' '),
  email: ['fixture', 'example.invalid'].join('@'),
};
const contactPath = writeJson('contato.local.json', contact);
const BASE_ENV = { ...process.env, CAREER_CONTACT_FILE: contactPath };
delete BASE_ENV.ANBU_BROWSER;
if (pypdfPython) BASE_ENV.ANBU_PYTHON = pypdfPython;
else delete BASE_ENV.ANBU_PYTHON;

const sourcePath = writeText('fontes/cv.source.md', [
  'Ana Clara Souza',
  'Analista de Dados',
  'João Pessoa',
  'Experiência em análise de dados, automação de processos e desenvolvimento web.',
  'SQL, Python, JavaScript, HTML e CSS.',
  'Formação em Tecnologia em Análise e Desenvolvimento de Sistemas.',
  '',
].join('\n'));
const factsPath = writeJson('fontes/cv-facts.json', {
  allow_metrics: [], allow_siglas: [], forbidden_phrases: [], warn_phrases: [],
});

function runCli(args, extraEnv = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8', env: { ...BASE_ENV, ...extraEnv }, timeout: 90000, windowsHide: true,
  });
}

function runJson(args, extraEnv = {}) {
  const run = runCli([...args, '--json'], extraEnv);
  let json = null;
  try { json = JSON.parse(run.stdout); } catch { /* asserted below */ }
  assert.ok(json, `esperava JSON do pdf-cv; exit=${run.status}; stdout=${run.stdout.slice(0, 300)}; stderr=${run.stderr.slice(0, 300)}`);
  return { ...run, json };
}

function baseResume() {
  return {
    name: 'Ana Clara Souza',
    title: 'Analista de Dados',
    lang: 'pt-BR',
    location: 'João Pessoa',
    linkedin: '',
    portfolio: '',
    summary: 'Profissional com experiência em análise de dados, automação de processos e desenvolvimento web. Comunicação clara e foco em resultados.',
    competencies: ['Análise de dados', 'Automação de processos', 'Comunicação clara'],
    experience: [{
      role: 'Analista de Dados',
      company: 'Empresa Exemplo',
      period: '2022 – 2024',
      location: 'João Pessoa',
      context: 'Equipe de dados e automação',
      bullets: [
        'Criação de relatórios em SQL e planilhas.',
        'Automação de processos com scripts locais.',
      ],
    }],
    projects: [{
      name: 'Painel de indicadores',
      badge: 'Projeto interno',
      description: 'Construção de painel para acompanhamento de indicadores.',
      tech: 'HTML, CSS e SQL',
    }],
    education: [{
      title: 'Tecnologia em Análise e Desenvolvimento de Sistemas',
      org: 'Instituição Exemplo',
      year: '2021',
      description: 'Formação voltada a sistemas e desenvolvimento web.',
    }],
    certifications: [{ title: 'Certificação em Análise de Dados', org: 'Escola Exemplo', year: '2023' }],
    awards: [{ title: 'Destaque em automação', org: 'Empresa Exemplo', year: '2023' }],
    skills: [
      { category: 'Linguagens', items: ['SQL', 'Python', 'JavaScript'] },
      { category: 'Ferramentas', items: ['Planilhas', 'Git'] },
    ],
  };
}

const EXTRACT_SCRIPT = [
  'import json, sys, pypdf',
  'reader = pypdf.PdfReader(sys.argv[1])',
  'text = "\\n".join((page.extract_text() or "") for page in reader.pages)',
  'print(json.dumps({"pages": len(reader.pages), "text": text}))',
].join('\n');

function extractPdfText(pdfPath) {
  const run = spawnSync(pypdfPython, ['-c', EXTRACT_SCRIPT, pdfPath], {
    encoding: 'utf8', timeout: 30000, windowsHide: true,
  });
  assert.equal(run.status, 0, `falha ao extrair texto do PDF: ${run.stderr}`);
  return JSON.parse(run.stdout);
}

function syntheticCpf() {
  const base = ['529', '982', '247'].join('');
  const digits = base.split('').map(Number);
  const checkDigit = (partial) => {
    const factor = partial.length + 1;
    const sum = partial.reduce((acc, digit, index) => acc + digit * (factor - index), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const first = checkDigit(digits);
  const second = checkDigit([...digits, first]);
  return [...digits, first, second].join('');
}

function scenario1HappyPdf() {
  const resume = writeJson('s1/cv.json', baseResume());
  const pdf = fixturePath('s1', 'cv.pdf');
  const html = fixturePath('s1', 'cv.html');
  const run = runJson([resume, '--output', pdf, '--source', sourcePath, '--facts', factsPath, '--verify-python']);
  assert.equal(run.status, 0, `cenário 1 deveria passar: ${run.stdout} ${run.stderr}`);
  assert.equal(run.json.status, 'pass');
  assert.equal(run.json.template, 'ats-1p');
  assert.equal(run.json.maxPages, 1);
  assert.equal(run.json.layoutMode, 'auto');
  assert.equal(run.json.layoutPreset, 'espacoso');
  assert.equal(run.json.bodyFontPt, 10);
  assert.equal(run.json.lineHeight, 1.42);
  assert.equal(run.json.layoutAttempts, 1);
  assert.equal(run.json.layoutScore.usableHeightPt > run.json.layoutScore.estimatedHeightPt, true);
  assert.equal(run.json.contactInjected, true);
  assert.deepEqual(run.json.steps.markdown.artifacts, []);
  assert.deepEqual(run.json.steps.format.violations, []);
  assert.ok(existsSync(html) && existsSync(pdf));
  const pdfBytes = readFileSync(pdf);
  assert.equal(pdfBytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdfBytes.length > 0);
  assert.equal(run.json.pdf.bytes, pdfBytes.length);
  assert.equal(run.json.html.bytes, statSync(html).size);
  const finalHtml = readFileSync(html, 'utf8');
  assert.ok(finalHtml.includes(contact.telefone), 'telefone sintético deveria ser injetado no HTML final');
  assert.ok(finalHtml.includes(contact.email), 'e-mail sintético deveria ser injetado no HTML final');
  assert.ok(!finalHtml.includes('{{'), 'HTML final não deve manter placeholders');
  assert.ok(!finalHtml.includes('<script'), 'HTML final não pode conter script');
  assert.ok(finalHtml.includes('<span class="project-meta">— Projeto interno — HTML, CSS e SQL</span>'));
  const contactLine = finalHtml.match(/<div class="contact">([\s\S]*?)<\/div>/);
  assert.ok(contactLine, 'HTML compacto deve ter uma linha de contato');
  assert.ok(!/\|\s*\|/.test(contactLine[1]), 'campos vazios não podem deixar separador sobrando');
  assert.equal((contactLine[1].match(/\|/g) || []).length, 2, 'cidade, telefone e e-mail geram dois separadores');
  const contactText = contactLine[1].replace(/<[^>]+>/g, '');
  assert.equal(contactText, `João Pessoa | ${contact.telefone} | ${contact.email}`);
  assert.ok(!contactText.includes('  ') && !contactText.startsWith('|') && !contactText.endsWith('|'));
  for (const secret of [contact.telefone, contact.email, 'Ana Clara']) {
    assert.ok(!run.stdout.includes(secret), `resumo JSON não pode conter ${secret}`);
  }
  if (pypdfPython) {
    assert.equal(run.json.verification, 'pypdf');
    assert.equal(typeof run.json.pages, 'number');
    assert.ok(run.json.pages >= 1 && run.json.pages <= 1, `páginas=${run.json.pages}`);
    assert.equal(run.json.pageLimitExceeded, false);
    assert.equal(run.json.steps.verify.maxPages, 1);
    assert.equal(run.json.textExtracted, true);
    assert.equal(run.json.headerFooterLeak, false);
    const extracted = extractPdfText(pdf);
    assert.equal(extracted.pages, run.json.pages);
    const text = extracted.text.replace(/\s+/g, ' ');
    assert.ok(text.includes('João Pessoa'), 'texto extraído deveria manter acentos em João Pessoa');
    assert.ok(text.toLowerCase().includes('experiência'), 'texto extraído deveria manter acentos em Experiência');
    assert.ok(!text.includes('file:///'), 'texto extraído não pode conter file:///');
    assert.ok(!text.includes(basename(html)), 'texto extraído não pode conter o nome do HTML');
    notes.push(`1: bytes=${pdfBytes.length} pages=${run.json.pages} verification=pypdf acentos=ok`);
  } else {
    assert.equal(run.json.verification, 'manual-required');
    assert.equal(run.json.pages, null);
    assert.equal(run.json.pageLimitExceeded, null);
    notes.push(`1: bytes=${pdfBytes.length} pages=null verification=manual-required (pypdf ausente)`);
  }
}

function scenario2InventedFacts() {
  const resumeData = baseResume();
  resumeData.summary = 'Reduzi custos em 87% com a sigla KXZQ.';
  const resume = writeJson('s2/cv.json', resumeData);
  const run = runJson([resume, '--output', fixturePath('s2', 'cv.pdf'), '--source', sourcePath, '--facts', factsPath]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.equal(run.json.status, 'fail');
  assert.equal(run.json.step, 'checkFacts');
  assert.equal(run.json.steps.checkFacts.status, 'fail');
  const violations = run.json.steps.checkFacts.violations;
  assert.ok(violations.some((v) => v.kind === 'unsupported_metric' && v.text === '87%'), JSON.stringify(violations));
  assert.ok(violations.some((v) => v.kind === 'unsupported_sigla' && v.text === 'KXZQ'), JSON.stringify(violations));
  assert.ok(!existsSync(fixturePath('s2', 'cv.html')) && !existsSync(fixturePath('s2', 'cv.pdf')));
  notes.push('2: checkFacts bloqueou métrica 87% e sigla KXZQ sem criar HTML/PDF');
}

function scenario3XssEscaping() {
  const resumeData = baseResume();
  resumeData.summary = '<script>alert(1)</script>';
  resumeData.title = '"><img src=x onerror=alert(1)>';
  const resume = writeJson('s3/cv.json', resumeData);
  const run = runJson([resume, '--output', fixturePath('s3', 'cv.pdf'), '--html-only', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const html = readFileSync(fixturePath('s3', 'cv.html'), 'utf8');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.deepEqual(findOfflineViolations(html), []);
  assert.ok(findOfflineViolations('<script>alert(1)</script>').includes('script-tag'));
  assert.ok(findOfflineViolations('<img src="x" onerror="alert(1)">').includes('img-tag'));
  assert.ok(findOfflineViolations('<a href="javascript:alert(1)">x</a>').includes('javascript-uri'));
  assert.ok(findOfflineViolations('<a href="data:text/html,<b>x</b>">x</a>').includes('data-html-uri'));
  assert.ok(!existsSync(fixturePath('s3', 'cv.pdf')));
  notes.push('3: campos XSS escapados no HTML e travas de elemento ativo atuando');
}

function scenario4ExternalResources() {
  const cases = [
    ['css-import', '@import url("https://exemplo.invalid/a.css");', ['css-import', 'http-url']],
    ['css-url', '.x{background:url(http://exemplo.invalid/x.png)}', ['css-url-external', 'http-url']],
    ['img-srcset', '<img src="x.png" srcset="https://exemplo.invalid/x.png 2x">', ['img-tag', 'srcset', 'http-url']],
    ['script-src', '<script src="https://exemplo.invalid/x.js"></script>', ['script-tag', 'http-url']],
    ['link-href', '<link rel="stylesheet" href="https://exemplo.invalid/a.css">', ['link-tag', 'http-url']],
    ['iframe-protocol-relative', '<iframe src="//exemplo.invalid/x"></iframe>', ['iframe-tag', 'protocol-relative-url']],
    ['meta-refresh', '<meta http-equiv="refresh" content="0;url=https://exemplo.invalid">', ['meta-refresh', 'http-url']],
    ['object-embed', '<object data="x"></object><embed src="x">', ['object-tag', 'embed-tag']],
    ['protocol-relative', '<a href="//exemplo.invalid/x">x</a>', ['protocol-relative-url']],
  ];
  for (const [label, sample, expected] of cases) {
    const found = findOfflineViolations(sample);
    for (const rule of expected) {
      assert.ok(found.includes(rule), `${label}: esperava ${rule} em ${JSON.stringify(found)}`);
    }
  }
  assert.deepEqual(
    findOfflineViolations('<a href="tel:+550000000000">x</a><a href="mailto:fixture@example.invalid">y</a>'),
    [],
  );
  assert.deepEqual(findOfflineViolations('<!-- <img src="x"> -->'), []);

  const resumeData = baseResume();
  resumeData.linkedin = `${'https'}://exemplo.invalid/perfil`;
  const resume = writeJson('s4/cv.json', resumeData);
  const run = runJson([resume, '--output', fixturePath('s4', 'cv.pdf'), '--source', sourcePath, '--facts', factsPath]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.equal(run.json.status, 'fail');
  assert.equal(run.json.step, 'offline');
  assert.ok((run.json.message || '').includes('recurso externo bloqueado'), run.json.message);
  assert.ok((run.json.message || '').includes('http-url'), run.json.message);
  assert.ok(!existsSync(fixturePath('s4', 'cv.html')) && !existsSync(fixturePath('s4', 'cv.pdf')));
  notes.push('4: recursos externos bloqueados antes do navegador (unitário + e2e)');
}

function scenario5TemplateAllowlist() {
  const resume = writeJson('s5/cv.json', baseResume());
  const templates = ['cv-template.zh-minimal.html', '../career-tools/leak-scan.mjs', 'ats/../cv-template.ats.html'];
  for (const template of templates) {
    const tag = template.replace(/[^a-z0-9]/gi, '_');
    const run = runJson([
      resume, '--output', fixturePath('s5', `${tag}.pdf`), '--template', template, '--html-only',
      '--source', sourcePath, '--facts', factsPath,
    ]);
    assert.equal(run.status, 2, `${template}: ${run.stdout} ${run.stderr}`);
    assert.equal(run.json.step, 'template');
    assert.ok(!existsSync(fixturePath('s5', `${tag}.pdf`)) && !existsSync(fixturePath('s5', `${tag}.html`)));
  }
  notes.push('5: allowlist bloqueou zh-minimal e travessia de caminho');
}

function scenario6OverwriteProtection() {
  const resume = writeJson('s6/cv.json', baseResume());
  const pdf = fixturePath('s6', 'cv.pdf');
  const html = fixturePath('s6', 'cv.html');
  const first = runCli([resume, '--output', pdf, '--html-only', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(first.stdout.includes('Ctrl+P'), first.stdout);
  assert.ok(existsSync(html) && !existsSync(pdf));
  const before = readFileSync(html, 'utf8');

  const blocked = runJson([resume, '--output', pdf, '--html-only', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(blocked.status, 2, blocked.stdout + blocked.stderr);
  assert.equal(blocked.json.step, 'output');
  assert.ok((blocked.json.message || '').includes('--force'), blocked.json.message);
  assert.equal(readFileSync(html, 'utf8'), before);

  const forced = runJson([resume, '--output', pdf, '--html-only', '--force', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(forced.status, 0, forced.stdout + forced.stderr);
  assert.equal(forced.json.status, 'pass');
  assert.equal(readFileSync(html, 'utf8'), before);
  assert.ok(!existsSync(pdf));
  notes.push('6: sobrescrita recusada sem --force e aceita com --force');
}

function scenario7HtmlOnlyFontRewrite() {
  const resume = writeJson('s7/cv.json', baseResume());
  const pdf = fixturePath('s7', 'deep', 'cv.pdf');
  const html = fixturePath('s7', 'deep', 'cv.html');
  const run = runJson([
    resume, '--output', pdf, '--template', 'resume-template.html', '--html-only',
    '--browser', fixturePath('s7', 'does-not-exist.exe'), '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(run.json.status, 'pass');
  assert.equal(run.json.mode, 'html-only');
  assert.equal(run.json.steps.browser.status, 'skipped');
  assert.ok(!existsSync(pdf) && existsSync(html));
  const text = readFileSync(html, 'utf8');
  assert.ok(!text.includes('{{'), 'HTML final não deve conter placeholders');
  assert.ok(!text.includes('./fonts/'), 'urls ./fonts/ devem ser reescritas');
  assert.ok(!text.includes('C:/') && !text.includes('C:\\'), 'HTML não pode conter caminho absoluto Windows');
  const fontUrls = [...text.matchAll(/url\(\s*['"]([^'"]+\.woff2)['"]\s*\)/g)].map((match) => match[1]);
  assert.equal(fontUrls.length, 4, JSON.stringify(fontUrls));
  for (const rel of fontUrls) {
    assert.ok(!/^[a-zA-Z]+:/.test(rel) && !rel.startsWith('/'), rel);
    const abs = resolve(dirname(html), rel);
    assert.ok(abs.endsWith('.woff2'), abs);
    assert.ok(existsSync(abs), `fonte reescrita não existe: ${rel} -> ${abs}`);
  }
  assert.equal(run.json.contactInjected, true);
  notes.push(`7: html-only sem navegador; ${fontUrls.length} fontes woff2 relativas resolvidas a partir da saída`);
}

function scenario8SyntheticPiiLeakScan() {
  const syntheticEmail = `${['pessoa', 'sintetica'].join('.')}${String.fromCharCode(64)}${['correio', 'teste'].join('')}.com`;

  const emailResume = baseResume();
  emailResume.summary = `Contato de teste: ${syntheticEmail} para validação.`;
  const emailPath = writeJson('s8a/cv.json', emailResume);
  const emailRun = runJson([
    emailPath, '--output', fixturePath('s8a', 'cv.pdf'), '--html-only', '--strict',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(emailRun.status, 1, emailRun.stdout + emailRun.stderr);
  assert.equal(emailRun.json.step, 'leakScan');
  assert.equal(emailRun.json.steps.leakScan.status, 'fail');
  assert.equal(emailRun.json.steps.leakScan.errors, 0);
  assert.ok(emailRun.json.steps.leakScan.warnings >= 1);
  assert.ok(emailRun.json.steps.leakScan.findings.some((f) => f.id === 'email' && f.severity === 'warning'));
  assert.ok(!emailRun.stdout.includes(syntheticEmail) && !emailRun.stderr.includes(syntheticEmail));
  assert.ok(!existsSync(fixturePath('s8a', 'cv.html')) && !existsSync(fixturePath('s8a', 'cv.pdf')));

  const cpfValue = syntheticCpf();
  assert.equal(cpfValue.length, 11);
  const cpfResume = baseResume();
  cpfResume.summary = `Documento sintético de teste: ${cpfValue}.`;
  const cpfPath = writeJson('s8b/cv.json', cpfResume);
  const cpfRun = runJson([
    cpfPath, '--output', fixturePath('s8b', 'cv.pdf'), '--html-only',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(cpfRun.status, 1, cpfRun.stdout + cpfRun.stderr);
  assert.equal(cpfRun.json.step, 'leakScan');
  assert.equal(cpfRun.json.steps.leakScan.status, 'fail');
  assert.ok(cpfRun.json.steps.leakScan.errors >= 1);
  assert.ok(cpfRun.json.steps.leakScan.findings.some((f) => f.id === 'cpf' && f.severity === 'error'));
  assert.ok(!cpfRun.stdout.includes(cpfValue) && !cpfRun.stderr.includes(cpfValue));
  assert.ok(!existsSync(fixturePath('s8b', 'cv.html')) && !existsSync(fixturePath('s8b', 'cv.pdf')));
  notes.push('8: leak-scan pré-contato abortou e-mail (--strict) e CPF sem vazar PII na saída');
}

function scenario9BrowserFallback() {
  const resume = writeJson('s9/cv.json', baseResume());
  const run = runJson([
    resume, '--output', fixturePath('s9', 'cv.pdf'),
    '--browser', fixturePath('s9', 'no-browser.exe'), '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.equal(run.json.step, 'browser');
  const message = run.json.message || '';
  assert.ok(message.includes('--html-only') && message.includes('Ctrl+P'), message);
  assert.ok(existsSync(fixturePath('s9', 'cv.html')));
  assert.ok(!existsSync(fixturePath('s9', 'cv.pdf')));
  notes.push('9: navegador inválido gera erro limpo com fallback --html-only/Ctrl+P');
}

function scenario10LongResumePageLimit() {
  const resumeData = baseResume();
  const project = (i) => ({
    name: `Projeto Exemplo ${i + 1}`,
    badge: '',
    meta: 'Python — Dados',
    description: 'Projeto de exemplo com descrição longa para ocupar espaço no PDF de teste, usando apenas dados sintéticos e sem métricas.',
    tech: '',
    url: `github.com/exemplo/projeto-${i + 1}`,
  });
  resumeData.projects = Array.from({ length: 30 }, (_, i) => project(i));
  const resume = writeJson('s10/cv.json', resumeData);
  const pdf = fixturePath('s10', 'cv.pdf');
  const html = fixturePath('s10', 'cv.html');
  const run = runJson([resume, '--output', pdf, '--verify-python', '--source', sourcePath, '--facts', factsPath]);
  if (pypdfPython) {
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.equal(run.json.status, 'fail');
    assert.equal(run.json.step, 'verify');
    assert.equal(run.json.maxPages, 1);
    assert.equal(run.json.pageLimitExceeded, true);
    assert.ok(run.json.pages > 1, `páginas=${run.json.pages}`);
    assert.equal(run.json.layoutPreset, 'limite');
    assert.equal(run.json.bodyFontPt, 8.5);
    assert.equal(run.json.lineHeight, 1.24);
    assert.ok(run.json.layoutAttempts >= 1);
    assert.equal(run.json.steps.verify.maxPages, 1);
    assert.equal(run.json.pdf.written, false);
    assert.ok(!existsSync(pdf));
    assert.ok(existsSync(html));
    const widened = runJson([
      resume, '--output', fixturePath('s10', 'cv-max.pdf'), '--max-pages', '10', '--verify-python',
      '--source', sourcePath, '--facts', factsPath,
    ]);
    assert.equal(widened.status, 0, widened.stdout + widened.stderr);
    assert.equal(widened.json.maxPages, 10);
    assert.ok(widened.json.pages <= 10, `páginas=${widened.json.pages}`);
    assert.equal(widened.json.pageLimitExceeded, false);
    assert.equal(widened.json.layoutPreset, 'limite');
    assert.equal(widened.json.bodyFontPt, 8.5);
    assert.equal(widened.json.steps.verify.maxPages, 10);
    assert.ok(existsSync(fixturePath('s10', 'cv-max.pdf')));
    notes.push(`10: pages=${run.json.pages} pageLimitExceeded=true; --max-pages 10 passou (pages=${widened.json.pages})`);
  } else {
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.json.status, 'pass');
    assert.equal(run.json.verification, 'manual-required');
    assert.equal(run.json.pages, null);
    assert.equal(run.json.pageLimitExceeded, null);
    assert.equal(run.json.layoutPreset, 'limite');
    assert.equal(run.json.bodyFontPt, 8.5);
    assert.ok(existsSync(pdf) && existsSync(html));
    const widened = runJson([
      resume, '--output', fixturePath('s10', 'cv-max.pdf'), '--max-pages', '10', '--html-only',
      '--source', sourcePath, '--facts', factsPath,
    ]);
    assert.equal(widened.status, 0, widened.stdout + widened.stderr);
    assert.equal(widened.json.maxPages, 10);
    notes.push('10: pypdf ausente; verification=manual-required e --max-pages registrado');
  }
}

function scenario11DerivedOutputName() {
  const resume = writeJson('s11/cv.json', baseResume());
  const outDir = fixturePath('s11', 'out');
  const versioned = runJson([
    resume, '--out-dir', outDir, '--company', 'EmpresaX', '--role', 'Estagio_Dados', '--version', '1',
    '--html-only', '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(versioned.status, 0, versioned.stdout + versioned.stderr);
  assert.equal(versioned.json.mode, 'html-only');
  assert.ok(existsSync(join(outDir, 'Curriculo_Ana_Clara_EmpresaX_Estagio_Dados_v1.html')));
  assert.ok(!existsSync(join(outDir, 'Curriculo_Ana_Clara_EmpresaX_Estagio_Dados_v1.pdf')));

  const plain = runJson([
    resume, '--out-dir', outDir, '--company', 'Empresa X', '--role', 'Estágio Dados',
    '--html-only', '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  assert.ok(existsSync(join(outDir, 'Curriculo_Ana_Clara_Empresa_X_Estagio_Dados.html')));

  const missingRole = runCli([resume, '--out-dir', outDir, '--company', 'EmpresaX', '--html-only', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(missingRole.status, 2, missingRole.stdout + missingRole.stderr);
  notes.push('11: nome Curriculo_<Nome>_<Empresa>_<Vaga>[_vN] derivado e sanitizado sem nome fixo');
}

function scenario12MarkdownArtifacts() {
  assert.ok(findMarkdownArtifacts('<p>**negrito**</p>').includes('asterisk'));
  assert.ok(findMarkdownArtifacts('<p>`código`</p>').includes('backtick'));
  assert.ok(findMarkdownArtifacts("<p>('palavra)</p>").includes('loose-quote'));
  assert.deepEqual(findMarkdownArtifacts('<p>texto limpo (com parênteses)</p>'), []);

  const resumeData = baseResume();
  resumeData.summary = "**Resumo** com `código` e ('aspas).";
  const resume = writeJson('s12/cv.json', resumeData);
  const run = runJson([resume, '--output', fixturePath('s12', 'cv.pdf'), '--html-only', '--source', sourcePath, '--facts', factsPath]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.equal(run.json.status, 'fail');
  assert.equal(run.json.step, 'markdown');
  assert.deepEqual(run.json.steps.markdown.artifacts, ['asterisk', 'backtick', 'loose-quote']);
  assert.ok(!existsSync(fixturePath('s12', 'cv.html')) && !existsSync(fixturePath('s12', 'cv.pdf')));
  notes.push('12: lixo de Markdown (asterisco, crase, aspas soltas) bloqueado antes do checkFacts');
}

function scenario13CheckFactsBlockBreakRegression() {
  const html = '<section><p>Conclusão prevista: 12/2028</p><h2>Certificações</h2><p>Curso exemplo</p></section>';
  const text = extractText(html, true);
  assert.ok(text.includes('\n'), 'extractText deve preservar quebra entre blocos HTML');
  const claims = extractClaims(text);
  assert.ok(!claims.includes('2028 certificacoes'), `claim cruzando blocos: ${JSON.stringify(claims)}`);
  assert.ok(extractClaims(extractText('<p>Concluiu 440 h em 2025</p>', true)).includes('440h'));
  const result = checkFacts({ docText: html, isHtml: true, sourceText: 'Curso concluído em 12/2028', config: {} });
  assert.equal(result.verdict, 'pass', JSON.stringify(result.violations));
  notes.push('13: check-facts não atravessa blocos HTML (regressão "2028 certificacoes")');
}

function scenario14AdaptiveLayoutProfiles() {
  const project = (i) => ({
    name: `Projeto Exemplo ${i + 1}`,
    badge: '',
    meta: 'Python — Dados',
    description: 'Projeto de exemplo com descrição longa para ocupar espaço no PDF de teste, usando apenas dados sintéticos e sem métricas.',
    tech: '',
    url: `github.com/exemplo/projeto-${i + 1}`,
  });
  const withProjects = (count) => ({ ...baseResume(), projects: Array.from({ length: count }, (_, i) => project(i)) });
  assert.equal(selectCompactLayout(baseResume(), 'auto').preset, 'espacoso');
  assert.equal(selectCompactLayout(withProjects(8), 'auto').preset, 'padrao');
  assert.equal(selectCompactLayout(withProjects(9), 'auto').preset, 'compacto');
  assert.equal(selectCompactLayout(withProjects(30), 'auto').preset, 'limite');

  const profiles = [
    ['espacoso', 10, 1.42, '14mm 15mm', 19],
    ['padrao', 9.5, 1.36, '12mm 14mm', 18],
    ['compacto', 9, 1.3, '10.5mm 12.5mm', 16.5],
    ['limite', 8.5, 1.24, '10mm 12mm', 15.5],
  ];
  for (const [preset, bodyFontPt, lineHeight, margin, nameFontPt] of profiles) {
    const resume = writeJson(`s14/${preset}/cv.json`, baseResume());
    const run = runJson([
      resume, '--output', fixturePath('s14', preset, 'cv.pdf'), '--layout', preset, '--html-only',
      '--source', sourcePath, '--facts', factsPath,
    ]);
    assert.equal(run.status, 0, `${preset}: ${run.stdout} ${run.stderr}`);
    assert.equal(run.json.layoutMode, preset);
    assert.equal(run.json.layoutPreset, preset);
    assert.equal(run.json.bodyFontPt, bodyFontPt);
    assert.equal(run.json.lineHeight, lineHeight);
    assert.equal(run.json.layoutAttempts, 1);
    assert.equal(run.json.steps.format.status, 'pass');
    const html = readFileSync(fixturePath('s14', preset, 'cv.html'), 'utf8');
    assert.ok(html.includes(`@page { size: A4; margin: ${margin}; }`), preset);
    assert.ok(html.includes(`font-size: ${bodyFontPt}pt; line-height: ${lineHeight}; color: #1a1a1a; font-weight: 400;`), preset);
    assert.ok(html.includes(`font-size: ${nameFontPt}pt; line-height: 1.15; margin: 0; font-weight: 700;`), preset);
    assert.ok(html.includes('color: #111111;'), preset);
    assert.ok(!html.includes('<script'), preset);
    const fontSizes = [...html.matchAll(/font-size:\s*([0-9.]+)pt/g)].map((match) => Number(match[1]));
    assert.ok(fontSizes.length >= 4, preset);
    assert.ok(fontSizes.every((value) => value >= 8.5), `${preset}: piso 8.5pt violado em ${JSON.stringify(fontSizes)}`);
  }

  const medium = writeJson('s14/medium.json', withProjects(8));
  const mediumRun = runJson([
    medium, '--output', fixturePath('s14', 'medium.pdf'), '--html-only', '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(mediumRun.status, 0, mediumRun.stdout + mediumRun.stderr);
  assert.equal(mediumRun.json.layoutMode, 'auto');
  assert.equal(mediumRun.json.layoutPreset, 'padrao');

  const dense = writeJson('s14/dense.json', withProjects(30));
  const denseRun = runJson([
    dense, '--output', fixturePath('s14', 'dense.pdf'), '--html-only', '--layout', 'auto', '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(denseRun.status, 0, denseRun.stdout + denseRun.stderr);
  assert.equal(denseRun.json.layoutPreset, 'limite');
  assert.equal(denseRun.json.bodyFontPt, 8.5);
  const denseHtml = readFileSync(fixturePath('s14', 'dense.html'), 'utf8');
  const denseSizes = [...denseHtml.matchAll(/font-size:\s*([0-9.]+)pt/g)].map((match) => Number(match[1]));
  assert.ok(denseSizes.every((value) => value >= 8.5), `piso 8.5pt violado: ${JSON.stringify(denseSizes)}`);

  const override = runJson([
    dense, '--output', fixturePath('s14', 'override.pdf'), '--layout', 'espacoso', '--html-only',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(override.status, 0, override.stdout + override.stderr);
  assert.equal(override.json.layoutPreset, 'espacoso');
  assert.equal(override.json.bodyFontPt, 10);
  assert.equal(override.json.layoutAttempts, 1);

  const invalid = runJson([
    dense, '--output', fixturePath('s14', 'invalid.pdf'), '--layout', 'invalido', '--html-only',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(invalid.status, 2, invalid.stdout + invalid.stderr);
  assert.equal(invalid.json.step, 'args');
  assert.ok(!existsSync(fixturePath('s14', 'invalid.html')) && !existsSync(fixturePath('s14', 'invalid.pdf')));
  notes.push('14: perfis ats-1p (auto curto/medio/denso, override, piso 8.5pt e pesos fixos)');
}

function scenario15FormatContactAndMetaGuards() {
  assert.deepEqual(findFormatViolations('<p>Curso (incompleto</p>'), ['unbalanced-parens']);
  assert.deepEqual(findFormatViolations('<p>Curso incompleto)</p>'), ['unbalanced-parens']);
  assert.deepEqual(findFormatViolations('<p>Curso (ok) e (também)</p>'), []);
  assert.deepEqual(findFormatViolations('<style>.x{color:red}</style><p>Texto (ok)</p>'), []);
  assert.equal(normalizeContactItem('  João   Pessoa | Centro  '), 'João Pessoa Centro');
  assert.deepEqual(
    buildContactItems({ location: '  João   Pessoa | Centro  ', linkedin: ' | linkedin.com/in/exemplo ', portfolio: '   ' }),
    ['João Pessoa Centro', '{{TELEFONE}}', '{{EMAIL}}', 'linkedin.com/in/exemplo'],
  );
  assert.deepEqual(buildContactItems({ location: '', linkedin: '', portfolio: '' }), ['{{TELEFONE}}', '{{EMAIL}}']);

  const contactResumeData = baseResume();
  contactResumeData.location = '  João   Pessoa | Centro  ';
  contactResumeData.linkedin = ' linkedin.com/in/exemplo ';
  contactResumeData.projects[0].meta = '— Python, pandas, Matplotlib, seaborn';
  const contactResume = writeJson('s15/contact.json', contactResumeData);
  const contactRun = runJson([
    contactResume, '--output', fixturePath('s15', 'contact.pdf'), '--html-only',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(contactRun.status, 0, contactRun.stdout + contactRun.stderr);
  const contactHtmlFile = readFileSync(fixturePath('s15', 'contact.html'), 'utf8');
  const contactLine = contactHtmlFile.match(/<div class="contact">([\s\S]*?)<\/div>/);
  assert.ok(contactLine);
  const contactText = contactLine[1].replace(/<[^>]+>/g, '');
  assert.equal(contactText, `João Pessoa Centro | ${contact.telefone} | ${contact.email} | linkedin.com/in/exemplo`);
  assert.ok(!contactText.includes('  ') && !contactText.includes('||') && !contactText.startsWith('|') && !contactText.endsWith('|'));
  assert.ok(contactHtmlFile.includes('<span class="project-meta">— Python, pandas, Matplotlib, seaborn</span>'));
  assert.ok(!contactHtmlFile.includes('— —'));
  assert.ok(!contactHtmlFile.includes('Matplotlib.'));
  assert.deepEqual(findFormatViolations(contactHtmlFile), []);
  assert.deepEqual(contactRun.json.steps.format.violations, []);

  const parenResumeData = baseResume();
  parenResumeData.summary = 'Curso (incompleto sem fechar.';
  const parenResume = writeJson('s15/paren.json', parenResumeData);
  const parenRun = runJson([
    parenResume, '--output', fixturePath('s15', 'paren.pdf'), '--html-only',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(parenRun.status, 1, parenRun.stdout + parenRun.stderr);
  assert.equal(parenRun.json.status, 'fail');
  assert.equal(parenRun.json.step, 'format');
  assert.deepEqual(parenRun.json.steps.format.violations, ['unbalanced-parens']);
  assert.ok(!existsSync(fixturePath('s15', 'paren.html')) && !existsSync(fixturePath('s15', 'paren.pdf')));
  notes.push('15: parênteses, separador de contato e meta de projeto validados (unitário + e2e)');
}

function scenario16AutoFallbackToLimite() {
  if (!pypdfPython) {
    notes.push('16: fallback auto pulado sem pypdf');
    return;
  }
  const resumeData = baseResume();
  // 920 mantém o preset inicial em compacto; @@@@ é mais largo que mmmm e garante overflow no limite em FreeType/DirectWrite.
  resumeData.summary = Array.from({ length: 920 }, () => '@@@@').join(' ');
  const resume = writeJson('s16/cv.json', resumeData);
  const run = runJson([
    resume, '--output', fixturePath('s16', 'cv.pdf'), '--layout', 'auto', '--verify-python',
    '--source', sourcePath, '--facts', factsPath,
  ]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.equal(run.json.step, 'verify');
  assert.equal(run.json.layoutPreset, 'limite');
  assert.equal(run.json.bodyFontPt, 8.5);
  assert.ok(run.json.layoutAttempts >= 2, `tentativas=${run.json.layoutAttempts}`);
  assert.ok(run.json.pages > 1, `páginas=${run.json.pages}`);
  assert.equal(run.json.pageLimitExceeded, true);
  assert.equal(run.json.pdf.written, false);
  assert.ok(!existsSync(fixturePath('s16', 'cv.pdf')));
  const html = readFileSync(fixturePath('s16', 'cv.html'), 'utf8');
  const sizes = [...html.matchAll(/font-size:\s*([0-9.]+)pt/g)].map((match) => Number(match[1]));
  assert.ok(sizes.every((value) => value >= 8.5));
  notes.push(`16: fallback auto desceu para limite (tentativas=${run.json.layoutAttempts}, pages=${run.json.pages}) sem reduzir abaixo de 8.5pt`);
}

function scenario17PageSizeGuard() {
  const a4Portrait = inspectPdfPageSize(595.28, 841.89);
  assert.equal(a4Portrait.ok, true);
  assert.equal(a4Portrait.size, 'A4');
  const a4Landscape = inspectPdfPageSize(841.89, 595.28);
  assert.equal(a4Landscape.ok, true);
  assert.equal(a4Landscape.size, 'A4');

  const letter = inspectPdfPageSize(612, 792);
  assert.equal(letter.ok, false);
  assert.equal(letter.size, 'Letter');
  assert.match(letter.reason, /Letter/);

  const other = inspectPdfPageSize(400, 600);
  assert.equal(other.ok, false);
  assert.equal(other.size, 'other');
  assert.match(other.reason, /fora do A4/);

  const invalid = inspectPdfPageSize(undefined, Number.NaN);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.size, 'unknown');
  assert.equal(invalid.widthPt, null);
  assert.equal(invalid.heightPt, null);

  notes.push('17: guard de MediaBox A4/Letter/outro/inválido validado offline');
}

function scenario18BrowserResolution() {
  const linuxCandidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];
  const macCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ];
  const only = (...paths) => (candidate) => paths.includes(candidate);
  for (const candidate of linuxCandidates) {
    assert.equal(findBrowser(undefined, { platform: 'linux', env: {}, exists: only(candidate) }), candidate);
  }
  assert.equal(findBrowser(undefined, { platform: 'linux', env: {}, exists: only(linuxCandidates[3], linuxCandidates[0]) }), linuxCandidates[0]);
  for (const candidate of macCandidates) {
    assert.equal(findBrowser(undefined, { platform: 'darwin', env: {}, exists: only(candidate) }), candidate);
  }
  assert.equal(
    findBrowser(undefined, { platform: 'linux', env: { ANBU_BROWSER: '/opt/custom/chrome' }, exists: only('/opt/custom/chrome', linuxCandidates[0]) }),
    '/opt/custom/chrome',
  );
  assert.equal(
    findBrowser('/opt/explicit/chrome', { platform: 'linux', env: { ANBU_BROWSER: '/opt/custom/chrome' }, exists: only('/opt/explicit/chrome', '/opt/custom/chrome') }),
    '/opt/explicit/chrome',
  );
  assert.throws(() => findBrowser(undefined, { platform: 'linux', env: {}, exists: () => false }), /nenhum navegador Chromium/);
  notes.push('18: resolução POSIX/macOS e prioridade de ANBU_BROWSER validadas sem executar navegador');
}

function scenario19CrossDriveFontRewrite() {
  const fontsDir = 'C:\\repo\\third_party\\career-ops\\fonts';
  const html = '<style>@font-face{src:url("./fonts/dm-sans-latin.woff2")}@font-face{src:url(\'./fonts/space-grotesk-latin.woff2\')}</style>';
  const dirs = [];
  const copied = [];
  const out = rewriteFontUrls(html, 'Q:\\out\\cv.html', {
    pathApi: win32,
    fontsDir,
    exists: () => true,
    mkdir: (dir) => dirs.push(dir),
    copyFile: (src, dest) => copied.push([src, dest]),
  });
  assert.equal(out, '<style>@font-face{src:url(\'fonts/dm-sans-latin.woff2\')}@font-face{src:url(\'fonts/space-grotesk-latin.woff2\')}</style>');
  assert.ok(!out.includes('./fonts/'));
  assert.deepEqual(dirs, ['Q:\\out\\fonts', 'Q:\\out\\fonts']);
  assert.deepEqual(copied, [
    [win32.join(fontsDir, 'dm-sans-latin.woff2'), 'Q:\\out\\fonts\\dm-sans-latin.woff2'],
    [win32.join(fontsDir, 'space-grotesk-latin.woff2'), 'Q:\\out\\fonts\\space-grotesk-latin.woff2'],
  ]);
  const local = rewriteFontUrls(html, 'C:\\out\\cv.html', {
    pathApi: win32,
    fontsDir: 'C:\\repo\\fonts',
    exists: () => true,
    mkdir: () => { throw new Error('mkdir não deve ser chamado no mesmo volume'); },
    copyFile: () => { throw new Error('copyFile não deve ser chamado no mesmo volume'); },
  });
  assert.ok(local.includes("url('../repo/fonts/dm-sans-latin.woff2')"));
  assert.ok(local.includes("url('../repo/fonts/space-grotesk-latin.woff2')"));
  notes.push('19: cross-drive copia woff2 referenciadas para fonts/ e emite URLs relativas; mesmo volume preservado');
}

let failure = null;
try {
  scenario1HappyPdf();
  scenario2InventedFacts();
  scenario3XssEscaping();
  scenario4ExternalResources();
  scenario5TemplateAllowlist();
  scenario6OverwriteProtection();
  scenario7HtmlOnlyFontRewrite();
  scenario8SyntheticPiiLeakScan();
  scenario9BrowserFallback();
  scenario10LongResumePageLimit();
  scenario11DerivedOutputName();
  scenario12MarkdownArtifacts();
  scenario13CheckFactsBlockBreakRegression();
  scenario14AdaptiveLayoutProfiles();
  scenario15FormatContactAndMetaGuards();
  scenario16AutoFallbackToLimite();
  scenario17PageSizeGuard();
  scenario18BrowserResolution();
  scenario19CrossDriveFontRewrite();
} catch (error) {
  failure = error;
} finally {
  try { rmSync(WORK, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } catch { /* best effort */ }
}

if (failure) {
  console.error(failure.stack || String(failure));
  process.exit(1);
}
for (const note of notes) console.log(`- ${note}`);
console.log('test_pdf_cv: ok');
