#!/usr/bin/env node
// [CT/GX] Suíte offline do wrapper finalize-cv (check-facts, render local, leak-scan).
// Entrada: node career-tools/test_finalize_cv.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Testes do wrapper da Etapa 2 com contato sintético apenas em diretório temporário.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const wrapper = join(here, 'finalize-cv.mjs');
const dir = mkdtempSync(join(tmpdir(), 'anbu-finalize-cv-'));
const contactPath = join(dir, 'contato.local.json');
const contact = { telefone: '+55 (00) 00000-0000', email: 'fixture@example.invalid' };
const env = { ...process.env, CAREER_CONTACT_FILE: contactPath };
const run = (args) => spawnSync(process.execPath, [wrapper, ...args], { encoding: 'utf8', env });
const sourcePath = join(dir, 'fonte.md');
const factsPath = join(dir, 'facts.json');
const draftPath = join(dir, 'cv-limpo.md');
const outPath = join(dir, 'cv-final.local.md');

try {
  writeFileSync(contactPath, JSON.stringify(contact), 'utf8');
  writeFileSync(sourcePath, 'Curso de 440 horas em 5 módulos.\n{{TELEFONE}} {{EMAIL}}', 'utf8');
  writeFileSync(factsPath, JSON.stringify({ allow_metrics: [], allow_siglas: [], forbidden_phrases: [], warn_phrases: [] }), 'utf8');
  writeFileSync(draftPath, 'Curso de 440 horas em 5 módulos.\nContato: {{TELEFONE}} / {{EMAIL}}\n', 'utf8');

  // Caminho feliz: check-facts -> render -> leak-scan, JSON enxuto e zero PII no stdout.
  const okArgs = [draftPath, '-o', outPath, '--source', sourcePath, '--facts', factsPath];
  let r = run(okArgs);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ok = JSON.parse(r.stdout);
  assert.equal(ok.status, 'pass');
  assert.equal(ok.steps.checkFacts.status, 'pass');
  assert.equal(ok.steps.render.status, 'pass');
  assert.ok(ok.steps.render.bytes > 0);
  assert.equal(ok.steps.render.placeholdersRemaining, 0);
  assert.equal(ok.steps.leakScan.status, 'pass');
  assert.ok(existsSync(outPath));
  assert.ok(!r.stdout.includes(contact.email) && !r.stdout.includes(contact.telefone));
  assert.ok(!r.stderr.includes(contact.email) && !r.stderr.includes(contact.telefone));

  // Saída existente sem --force falha no render (exit 2), sem vazar PII.
  r = run(okArgs);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  let parsed = JSON.parse(r.stdout);
  assert.equal(parsed.status, 'fail');
  assert.equal(parsed.steps.render.status, 'fail');
  assert.ok(!parsed.steps.leakScan);

  // Com --force passa.
  r = run([...okArgs, '--force']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'pass');

  // Violação de fatos interrompe antes do render e não cria saída.
  const badDraft = join(dir, 'cv-ruim.md');
  const badOut = join(dir, 'nao-criar.local.md');
  writeFileSync(badDraft, 'Curso de 80 horas.\nContato: {{TELEFONE}} / {{EMAIL}}\n', 'utf8');
  r = run([badDraft, '-o', badOut, '--source', sourcePath, '--facts', factsPath]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  parsed = JSON.parse(r.stdout);
  assert.equal(parsed.status, 'fail');
  assert.equal(parsed.steps.checkFacts.status, 'fail');
  assert.ok(parsed.steps.checkFacts.violations.some((v) => v.text === '80h'));
  assert.ok(!parsed.steps.render);
  assert.ok(!existsSync(badOut));
  assert.ok(!r.stdout.includes(contact.email) && !r.stdout.includes(contact.telefone));

  // Erros de uso retornam exit 2 e JSON.
  r = run([draftPath]);
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).step, 'args');
  r = run([join(dir, 'inexistente.md'), '-o', outPath]);
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).step, 'args');

  console.log('test_finalize_cv: ok');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
