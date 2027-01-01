#!/usr/bin/env node
// [CT/GX] Suíte offline do leak-scan (PII/segredos sintéticos em repositórios temporários).
// Entrada: node career-tools/test_leak_scan.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Scanner tests use generated synthetic values in temporary repositories only.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeFileLabel } from './leak-scan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const scanner = join(here, 'leak-scan.mjs');
const root = mkdtempSync(join(tmpdir(), 'anbu-leak-scan-'));
const run = (...args) => spawnSync(process.execPath, [scanner, '--root', root, ...args], { encoding: 'utf8' });
const runGit = (args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
function makeCpf(base) {
  const digits = base.replace(/\D/g, '').slice(0, 9);
  const calc = (text, weight) => {
    let sum = 0;
    for (const ch of text) sum += Number(ch) * weight--;
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  const first = calc(digits, 10);
  const second = calc(digits + first, 11);
  return digits + first + second;
}
function makeCnpj(base) {
  const digits = base.replace(/\D/g, '').slice(0, 12);
  const digit = (text, weights) => {
    const sum = [...text].reduce((total, ch, i) => total + Number(ch) * weights[i], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const first = digit(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = digit(digits + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digits + first + second;
}
function assertMasked(result, secret) {
  assert.ok(!result.stdout.includes(secret), 'stdout não pode conter o valor detectado');
  assert.ok(!result.stderr.includes(secret), 'stderr não pode conter o valor detectado');
}

try {
  mkdirSync(join(root, 'career-tools'), { recursive: true });
  runGit(['init']);
  const cpf = makeCpf(['987', '654', '321'].join(''));
  const cnpj = makeCnpj(['1122', '2333', '0001'].join(''));

  // --root é respeitado e CPF/CNPJ são identificados sem revelar os valores.
  writeFileSync(join(root, 'sample.txt'), `CPF sintético: ${cpf}\nCNPJ sintético: ${cnpj}\n`, 'utf8');
  let result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('[cpf]'));
  assert.ok(result.stdout.includes('[cnpj]'));
  assertMasked(result, cpf);
  assertMasked(result, cnpj);

  // Tokens e e-mails não reservados são detectados e nunca exibidos.
  const token = `ghp_${'A'.repeat(36)}`;
  const email = 'candidate@private-mail' + '.corp';
  writeFileSync(join(root, 'sample.txt'), `token=${token}\ne-mail=${email}\n`, 'utf8');
  result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('[token-github]'));
  assert.ok(result.stdout.includes('[email]'));
  assertMasked(result, token);
  assertMasked(result, email);

  const gitlabToken = `glpat-${'B'.repeat(28)}`;
  const googleKey = `AIza${'C'.repeat(35)}`;
  writeFileSync(join(root, 'sample.txt'), `gitlab=${gitlabToken}\ngoogle=${googleKey}\n`, 'utf8');
  result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('[gitlab-token]'));
  assert.ok(result.stdout.includes('[google-api-key]'));
  assertMasked(result, gitlabToken);
  assertMasked(result, googleKey);

  // Additional heuristic classes cover credentials, private-key markers and personal paths.
  const genericSecret = `password=${'synthetic-secret-' + 'Z'.repeat(16)}`;
  const privateKeyHeader = ['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ');
  const personalPath = ['C:', 'Users', 'synthetic-user', 'Documents', 'cv.md'].join(String.fromCharCode(92));
  const phone = '+' + '55 ' + '(11) ' + ['9', '1234', '5678'].join('');
  const postalCode = ['12345', '678'].join('-');
  writeFileSync(join(root, 'sample.txt'), [genericSecret, privateKeyHeader, personalPath, phone, postalCode].join('\n'), 'utf8');
  result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  for (const id of ['credential-assignment', 'private-key', 'caminho-windows', 'br-phone', 'br-cep']) {
    assert.ok(result.stdout.includes(`[${id}]`), `regra ausente: ${id}`);
  }
  for (const value of [genericSecret, privateKeyHeader, personalPath, phone, postalCode]) assertMasked(result, value);

  // Dados de contato local são ignorados pelo conteúdo scanner.
  mkdirSync(join(root, 'career-data'), { recursive: true });
  const privateValue = 'private-contact-value-must-not-be-read-or-printed';
  writeFileSync(join(root, 'career-data', 'contato.local.json'), JSON.stringify({ email: privateValue }), 'utf8');
  writeFileSync(join(root, 'sample.txt'), 'Somente texto público de exemplo.\n', 'utf8');
  result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assertMasked(result, privateValue);

  // Um arquivo privado preparado no Git é denunciado pelo nome, sem abrir seu conteúdo.
  runGit(['add', 'career-data/contato.local.json']);
  result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('private-file'));
  assertMasked(result, privateValue);

  // Conteúdo staged é examinado mesmo quando a cópia de trabalho já foi sanitizada.
  runGit(['reset', '--', 'career-data/contato.local.json']);

  // A staged deletion removes the private blob from the index and must be allowed.
  const removedPrivate = join(root, 'career-data', 'removed.local.json');
  writeFileSync(removedPrivate, JSON.stringify({ email: privateValue }), 'utf8');
  runGit(['add', 'career-data/removed.local.json']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'add local fixture'], { cwd: root, stdio: 'ignore' });
  rmSync(removedPrivate, { force: true });
  runGit(['add', '-u', 'career-data/removed.local.json']);
  result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assertMasked(result, privateValue);

  writeFileSync(join(root, 'staged.txt'), `valor=${cpf}\n`, 'utf8');
  runGit(['add', 'staged.txt']);
  writeFileSync(join(root, 'staged.txt'), 'conteúdo atual sem dado sensível\n', 'utf8');
  result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('[staged-cpf]'));
  assertMasked(result, cpf);

  // --strict transforma avisos em falhas; e-mails reservados são ignorados.
  runGit(['reset', '--', 'staged.txt']);
  writeFileSync(join(root, 'sample.txt'), 'Contato: ' + 'person@company' + '.corp\n', 'utf8');
  result = run('--strict');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assertMasked(result, ['person@company', '.corp'].join(''));
  writeFileSync(join(root, 'sample.txt'), 'Contato: alex@example.invalid\n', 'utf8');
  result = run('--strict');
  assert.equal(result.status, 0, result.stdout + result.stderr);

  // --json retorna metadados e nunca valores capturados.
  writeFileSync(join(root, 'sample.txt'), `CPF=${cpf}\n`, 'utf8');
  result = run('--json');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.findings.some((item) => item.id === 'cpf'));
  assertMasked(result, cpf);

  // Allowlist malformada é erro de configuração, nunca sucesso silencioso.
  writeFileSync(join(root, 'career-tools', 'leak-allowlist.json'), '{bad json', 'utf8');
  result = run();
  assert.equal(result.status, 2, result.stdout + result.stderr);
  writeFileSync(join(root, 'career-tools', 'leak-allowlist.json'), JSON.stringify({ entries: [] }), 'utf8');

  // Git indisponível/inacessível torna o scan incompleto => erro (exit 1).
  {
    const noPathEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'path'));
    noPathEnv.PATH = '';
    const r = spawnSync(process.execPath, [scanner, '--root', root, '--json'], {
      cwd: root,
      encoding: 'utf8',
      env: noPathEnv,
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const pj = JSON.parse(r.stdout);
    assert.ok(pj.findings.some((item) => item.id === 'git-check-unavailable' && item.severity === 'error'));
  }

  // Pasta sem .git/ (cen\u00e1rio ZIP extra\u00eddo): git dispon\u00edvel no PATH, mas sem reposit\u00f3rio => erro.
  {
    const noGitDir = mkdtempSync(join(tmpdir(), 'anbu-nogit-'));
    try {
      const probe = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: noGitDir, encoding: 'utf8' });
      if (probe.status === 0) {
        throw new Error('tmpdir inesperadamente dentro de um reposit\u00f3rio Git; teste no-git-dir n\u00e3o seria confi\u00e1vel');
      }
      writeFileSync(join(noGitDir, 'sample.txt'), 'Somente texto p\u00fablico de exemplo.\n', 'utf8');
      const r = spawnSync(process.execPath, [scanner, '--root', noGitDir, '--json'], {
        cwd: noGitDir,
        encoding: 'utf8',
        env: process.env,
      });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      const pj = JSON.parse(r.stdout);
      assert.ok(pj.findings.some((item) => item.id === 'git-check-unavailable' && item.severity === 'error'));
    } finally {
      rmSync(noGitDir, { recursive: true, force: true });
    }
  }

  // unreadable-file: em POSIX n\u00e3o-root, arquivo sem permiss\u00e3o de leitura deve virar erro.
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const unreadablePath = join(root, 'unreadable.txt');
    try {
      writeFileSync(unreadablePath, 'conteudo de leitura bloqueada\n', 'utf8');
      chmodSync(unreadablePath, 0o000);
      const r = spawnSync(process.execPath, [scanner, '--root', root, '--json'], { cwd: root, encoding: 'utf8' });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      const pj = JSON.parse(r.stdout);
      assert.ok(pj.findings.some((item) => item.id === 'unreadable-file' && item.severity === 'error'));
      console.log('test_leak_scan: unreadable-file ok (POSIX chmod 000 executado)');
    } finally {
      try { chmodSync(unreadablePath, 0o644); } catch {}
      rmSync(unreadablePath, { force: true });
    }
  } else {
    console.log('test_leak_scan: unreadable-file SKIP (ambiente Windows ou root n\u00e3o bloqueia leitura via chmod 000)');
  }

  // Arquivos ignorados pelo Git (ex.: output/) são separados e não derrubam o scan nem com --strict.
  writeFileSync(join(root, '.gitignore'), 'output/\n', 'utf8');
  mkdirSync(join(root, 'output'), { recursive: true });
  const ignoredWarning = 'pessoa@empresa' + '.corp';
  writeFileSync(join(root, 'output', 'render.local.md'), `Contato local: ${ignoredWarning}\n`, 'utf8');
  writeFileSync(join(root, 'sample.txt'), 'Somente texto público de exemplo.\n', 'utf8');
  result = run('--strict', '--json');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  let ignoredJson = JSON.parse(result.stdout);
  assert.equal(ignoredJson.summary.status, 'clean');
  assert.equal(ignoredJson.summary.ignored, 1);
  assert.ok(ignoredJson.findings.every((item) => !item.path.startsWith('output/')));
  assert.ok(ignoredJson.ignoredFindings.some((item) => item.path === 'output/render.local.md' && item.id === 'email'));
  assertMasked(result, ignoredWarning);
  rmSync(join(root, 'output'), { recursive: true, force: true });

  // --history encontra um valor presente somente em commit anterior.
  writeFileSync(join(root, 'history.txt'), `CPF=${cpf}\n`, 'utf8');
  runGit(['add', 'history.txt']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'synthetic fixture'], { cwd: root, stdio: 'ignore' });
  writeFileSync(join(root, 'history.txt'), 'arquivo sanitizado\n', 'utf8');
  result = run('--history');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes('[history-cpf]'));
  assertMasked(result, cpf);

  // --history-range limita o rev-list ao intervalo informado.
  const cpfRangeOld = makeCpf(['111', '222', '333'].join(''));
  writeFileSync(join(root, 'range-old.txt'), 'CPF_OLD=' + cpfRangeOld + '\n', 'utf8');
  runGit(['add', 'range-old.txt']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'range old'], { cwd: root, stdio: 'ignore' });
  const rangeBase = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const cpfRangeNew = makeCpf(['444', '555', '666'].join(''));
  writeFileSync(join(root, 'range-new.txt'), 'CPF_NEW=' + cpfRangeNew + '\n', 'utf8');
  runGit(['add', 'range-new.txt']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'range new'], { cwd: root, stdio: 'ignore' });
  writeFileSync(join(root, 'range-old.txt'), 'old sanitizado\n', 'utf8');
  writeFileSync(join(root, 'range-new.txt'), 'new sanitizado\n', 'utf8');
  result = run('--history-range', rangeBase + '..HEAD', '--json');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const rangeJson = JSON.parse(result.stdout);
  assert.ok(rangeJson.findings.some((item) => item.path === 'range-new.txt' && item.id === 'history-cpf'), 'range novo ausente');
  assert.ok(!rangeJson.findings.some((item) => item.path === 'range-old.txt'), 'commit fora do range foi escaneado');
  assertMasked(result, cpfRangeOld);
  assertMasked(result, cpfRangeNew);

  // O histórico deduplica o mesmo achado exato entre commits.
  const dedupeBase = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const dedupeEmail = ['dedupe', '@', 'example.corp'].join('');
  writeFileSync(join(root, 'dedupe.txt'), 'email=' + dedupeEmail + '\n', 'utf8');
  runGit(['add', 'dedupe.txt']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'dedupe 1'], { cwd: root, stdio: 'ignore' });
  writeFileSync(join(root, 'dedupe.txt'), 'email=' + dedupeEmail + '\nsegunda linha\n', 'utf8');
  runGit(['add', 'dedupe.txt']);
  execFileSync('git', ['-c', 'user.name=Anbu Test', '-c', 'user.email=anbu@example.invalid', 'commit', '-m', 'dedupe 2'], { cwd: root, stdio: 'ignore' });
  writeFileSync(join(root, 'dedupe.txt'), 'dedupe sanitizado\n', 'utf8');
  result = run('--history-range', dedupeBase + '..HEAD', '--json');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const dedupeJson = JSON.parse(result.stdout);
  const dedupeFindings = dedupeJson.findings.filter((item) => item.path === 'dedupe.txt' && item.id === 'history-email');
  assert.equal(dedupeFindings.length, 1, JSON.stringify(dedupeFindings));
  assertMasked(result, dedupeEmail);

  // O modo historico completo tambem deduplica.
  result = run('--history', '--json');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const fullHistoryJson = JSON.parse(result.stdout);
  const fullDedupeFindings = fullHistoryJson.findings.filter((item) => item.path === 'dedupe.txt' && item.id === 'history-email');
  assert.equal(fullDedupeFindings.length, 1, JSON.stringify(fullDedupeFindings));

  // Range invalido vira erro de uso.
  result = run('--history-range', '--all');
  assert.equal(result.status, 2, result.stdout + result.stderr);
  result = run('--history-range=--all');
  assert.equal(result.status, 2, result.stdout + result.stderr);

  // Regressão cross-drive: caminho absoluto de outro drive não pode virar relativo dentro do repo.
  const winRoot = 'D:\\a\\Anbu-ops\\Anbu-ops';
  assert.equal(relativeFileLabel(winRoot, 'C:\\Users\\runner\\Temp\\single-file.txt', win32), 'single-file.txt');
  assert.equal(relativeFileLabel(winRoot, 'Q:\\Temp\\single-file.txt', win32), 'single-file.txt');
  assert.equal(relativeFileLabel(winRoot, win32.join(winRoot, 'career-data', 'sample.txt'), win32), 'career-data/sample.txt');
  assert.equal(relativeFileLabel(winRoot, 'D:\\a\\Anbu-ops\\outside.txt', win32), 'outside.txt');
  assert.equal(relativeFileLabel('C:\\repo\\sub', 'C:\\repo', win32), 'repo');
  assert.equal(relativeFileLabel('C:\\repo', 'C:\\repo', win32), 'repo');

  // --file escaneia um arquivo único sem percorrer diretório ou histórico.
  const singleDirty = join(root, 'single-file.txt');
  const singleEmail = ['single', '@', 'example.corp'].join('');
  writeFileSync(singleDirty, `email=${singleEmail}\n`, 'utf8');
  result = spawnSync(process.execPath, [scanner, '--file', singleDirty, '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  let singleJson = JSON.parse(result.stdout);
  assert.equal(singleJson.summary.status, 'warnings');
  assert.equal(singleJson.summary.warnings, 1);
  assert.equal(singleJson.summary.filesScanned, 1);
  assert.equal(singleJson.summary.historyScanned, false);
  assert.ok(singleJson.findings.some((item) => item.path === 'single-file.txt' && item.id === 'email'));
  assertMasked(result, singleEmail);
  result = spawnSync(process.execPath, [scanner, '--file', singleDirty, '--strict', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stdout + result.stderr);

  const singleClean = join(root, 'single-clean.txt');
  writeFileSync(singleClean, 'conteudo sem dados sensiveis\n', 'utf8');
  result = spawnSync(process.execPath, [scanner, '--file', singleClean, '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  singleJson = JSON.parse(result.stdout);
  assert.equal(singleJson.summary.status, 'clean');
  assert.equal(singleJson.summary.filesScanned, 1);

  result = spawnSync(process.execPath, [scanner, '--file', join(root, 'missing-file.txt')], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  result = spawnSync(process.execPath, [scanner, '--file', singleClean, '--history'], { encoding: 'utf8' });
  assert.equal(result.status, 2);

  // Argumentos inválidos e raiz inexistente falham com exit 2.
  result = spawnSync(process.execPath, [scanner, '--unknown'], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  result = spawnSync(process.execPath, [scanner, '--root', join(root, 'missing')], { encoding: 'utf8' });
  assert.equal(result.status, 2);

  console.log('test_leak_scan: ok');
} finally {
  rmSync(root, { recursive: true, force: true });
}
