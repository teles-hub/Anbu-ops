#!/usr/bin/env node
// [CT/GX] Suíte offline do render-cv-local (contato sintético e saída privada).
// Entrada: node career-tools/test_render_cv_local.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Regression tests for local rendering; synthetic contacts exist only in a temp directory.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'render-cv-local.mjs');
const { resolveContact, renderTemplate } = await import('./render-cv-local.mjs');
const directory = mkdtempSync(join(tmpdir(), 'render-cv-local-'));
const contactPath = join(directory, 'contato.local.json');
const fixture = { telefone: '+55 (00) 00000-0000', email: 'fixture@example.invalid' };
const env = { ...process.env, CAREER_CONTACT_FILE: contactPath };
const run = (args, overrides = {}) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', env: { ...env, ...overrides } });
const templatePath = join(directory, 'cv.md');
const template = 'Tel: {{TELEFONE}} / E-mail: {{EMAIL}} / repetido: {{EMAIL}}';

try {
  writeFileSync(contactPath, JSON.stringify(fixture), 'utf8');
  writeFileSync(templatePath, template, 'utf8');

  // stdout is denied unless the caller explicitly opts in.
  let result = run([templatePath]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('--stdout explícito'));
  assert.ok(!result.stdout.includes(fixture.telefone));

  // Explicit stdout mode preserves the legacy capability and warns first.
  result = run([templatePath, '--stdout']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stderr.includes('pode incluir dados pessoais'));
  assert.ok(result.stdout.includes(fixture.telefone));
  assert.equal(result.stdout.split(fixture.email).length - 1, 2);

  // Default output writes a private local file and does not echo content or paths.
  const output = join(directory, 'rendered.md');
  result = run([templatePath, '-o', output]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(output));
  const rendered = readFileSync(output, 'utf8');
  assert.ok(rendered.includes(fixture.telefone) && rendered.includes(fixture.email));
  assert.ok(!result.stdout.includes(fixture.telefone) && !result.stderr.includes(fixture.email));

  // Existing output is not overwritten without explicit --force.
  result = run([templatePath, '-o', output]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('já existe'));
  result = run([templatePath, '-o', output, '--force']);
  assert.equal(result.status, 0, result.stderr);

  // Missing/invalid contact never leaks values or parser excerpts.
  result = run([templatePath, '--stdout'], { CAREER_CONTACT_FILE: join(directory, 'missing.json') });
  assert.equal(result.status, 2);
  assert.ok(!result.stderr.includes(fixture.telefone) && !result.stderr.includes(fixture.email));
  writeFileSync(contactPath, '{bad json', 'utf8');
  result = run([templatePath, '-o', join(directory, 'bad.md')]);
  assert.equal(result.status, 2);
  assert.ok(/json/i.test(result.stderr));
  assert.ok(!result.stderr.includes('bad json'));

  // Missing keys are reported by key name only.
  writeFileSync(contactPath, JSON.stringify({ telefone: fixture.telefone }), 'utf8');
  result = run([templatePath, '--stdout']);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('email'));
  assert.ok(!result.stderr.includes(fixture.telefone));

  // Input errors do not expose absolute paths.
  result = run([join(directory, 'not-found.md'), '-o', join(directory, 'x.md')]);
  assert.equal(result.status, 2);
  assert.ok(!result.stderr.includes(directory));

  // Plain template without placeholders does not require a contact file.
  const plainPath = join(directory, 'plain.md');
  const plainOutput = join(directory, 'plain-out.md');
  writeFileSync(plainPath, 'Texto sem placeholders.', 'utf8');
  result = run([plainPath, '-o', plainOutput], { CAREER_CONTACT_FILE: join(directory, 'not-found.json') });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(plainOutput, 'utf8'), 'Texto sem placeholders.');

  assert.throws(() => resolveContact(join(directory, 'missing.json')), /contato local ausente/);
  writeFileSync(contactPath, JSON.stringify(fixture), 'utf8');
  const validContact = resolveContact(contactPath);
  const renderedDirect = renderTemplate('T={{TELEFONE}} E={{EMAIL}}', validContact);
  assert.ok(renderedDirect.includes(fixture.telefone) && renderedDirect.includes(fixture.email));
  assert.ok(!renderedDirect.includes('{{'));

  console.log('test_render_cv_local: ok');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
