#!/usr/bin/env node
// Testes da Fase 5 (pdf-cv) com dados 100% sintéticos em diretório temporário.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { findOfflineViolations } from './pdf-cv.mjs';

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
  assert.equal(run.json.template, 'ats/cv-template.ats.html');
  assert.equal(run.json.contactInjected, true);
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
  for (const secret of [contact.telefone, contact.email, 'Ana Clara']) {
    assert.ok(!run.stdout.includes(secret), `resumo JSON não pode conter ${secret}`);
  }
  if (pypdfPython) {
    assert.equal(run.json.verification, 'pypdf');
    assert.equal(typeof run.json.pages, 'number');
    assert.ok(run.json.pages >= 1 && run.json.pages <= 2, `páginas=${run.json.pages}`);
    assert.equal(run.json.pageLimitExceeded, false);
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
  const entry = () => ({
    role: 'Analista de Dados',
    company: 'Empresa Exemplo',
    period: '2022 – 2024',
    location: 'João Pessoa',
    context: 'Equipe de dados e automação',
    bullets: [
      'Criação de relatórios em SQL e planilhas.',
      'Automação de processos com scripts locais.',
    ],
  });
  resumeData.experience = Array.from({ length: 30 }, entry);
  const resume = writeJson('s10/cv.json', resumeData);
  const pdf = fixturePath('s10', 'cv.pdf');
  const html = fixturePath('s10', 'cv.html');
  const run = runJson([resume, '--output', pdf, '--verify-python', '--source', sourcePath, '--facts', factsPath]);
  if (pypdfPython) {
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.equal(run.json.status, 'fail');
    assert.equal(run.json.step, 'verify');
    assert.equal(run.json.pageLimitExceeded, true);
    assert.ok(run.json.pages > 2, `páginas=${run.json.pages}`);
    assert.equal(run.json.pdf.written, false);
    assert.ok(!existsSync(pdf));
    assert.ok(existsSync(html));
    notes.push(`10: pages=${run.json.pages} pageLimitExceeded=true PDF não gravado`);
  } else {
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.json.status, 'pass');
    assert.equal(run.json.verification, 'manual-required');
    assert.equal(run.json.pages, null);
    assert.equal(run.json.pageLimitExceeded, null);
    assert.ok(existsSync(pdf) && existsSync(html));
    notes.push('10: pypdf ausente; verification=manual-required e PDF gravado');
  }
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
