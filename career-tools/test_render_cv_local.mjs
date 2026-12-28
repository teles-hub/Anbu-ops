#!/usr/bin/env node
// Auto-checagem do render-cv-local.mjs — usa SOMENTE fixture FICTÍCIA em temp via
// env CAREER_CONTACT_FILE; nunca lê o career-data/contato.local.json real.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'render-cv-local.mjs');
const { resolveContact, renderTemplate } = await import('./render-cv-local.mjs');

const dir = mkdtempSync(join(tmpdir(), 'render-cv-'));
const contactPath = join(dir, 'contato.local.json');
const FIXTURE = { telefone: '+55 11 00000-0000', email: 'fixture-teste@example.invalid' };
const goodEnv = { ...process.env, CAREER_CONTACT_FILE: contactPath };

const run = (args, env = goodEnv) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', env });

// 1. Substituição correta (stdout), incluindo placeholder repetido
writeFileSync(contactPath, JSON.stringify(FIXTURE), 'utf8');
const tpl = join(dir, 'cv.md');
writeFileSync(tpl, 'Tel: {{TELEFONE}} / Email: {{EMAIL}} / repetido: {{EMAIL}}', 'utf8');
let r = run([tpl]);
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.ok(r.stdout.includes('+55 11 00000-0000'), r.stdout);
assert.ok(r.stdout.includes('fixture-teste@example.invalid'), r.stdout);
assert.ok(!r.stdout.includes('{{TELEFONE}}') && !r.stdout.includes('{{EMAIL}}'), r.stdout);
assert.equal(r.stdout.split('fixture-teste@example.invalid').length - 1, 2, r.stdout);

// 2. Config inexistente -> exit 2 sem vazar valores
r = run([tpl], { ...process.env, CAREER_CONTACT_FILE: join(dir, 'nao-existe.json') });
assert.equal(r.status, 2, r.stderr + r.stdout);
assert.ok(!r.stderr.includes('00000-0000') && !r.stderr.includes('example.invalid'), r.stderr);
assert.ok(r.stderr.includes('nao-existe.json'), r.stderr);

// 3. Chave ausente -> exit 2 mencionando só o NOME da chave
writeFileSync(contactPath, JSON.stringify({ telefone: '+55 11 00000-0000' }), 'utf8');
r = run([tpl]);
assert.equal(r.status, 2, r.stderr + r.stdout);
assert.ok(r.stderr.includes('"email"'), r.stderr);
assert.ok(!r.stderr.includes('example.invalid'), r.stderr);

// 4. Chave vazia -> exit 2 (mesmo caminho da ausente)
writeFileSync(contactPath, JSON.stringify({ telefone: '', email: 'x@example.invalid' }), 'utf8');
r = run([tpl]);
assert.equal(r.status, 2, r.stderr + r.stdout);
assert.ok(r.stderr.includes('"telefone"'), r.stderr);

// 5. JSON inválido -> exit 2
writeFileSync(contactPath, '{nao sou json', 'utf8');
r = run([tpl]);
assert.equal(r.status, 2, r.stderr + r.stdout);
assert.ok(/json/i.test(r.stderr), r.stderr);

// 6. Sem placeholders -> exit 0 e texto preservado
writeFileSync(contactPath, JSON.stringify(FIXTURE), 'utf8');
const plain = join(dir, 'plain.md');
writeFileSync(plain, 'Texto comum sem marcadores.', 'utf8');
r = run([plain]);
assert.equal(r.status, 0, r.stderr);
assert.equal(r.stdout, 'Texto comum sem marcadores.');

// 7. -o grava o arquivo renderizado
const out = join(dir, 'out.md');
r = run([tpl, '-o', out]);
assert.equal(r.status, 0, r.stderr);
assert.ok(existsSync(out), 'arquivo de saída não foi criado');
assert.ok(readFileSync(out, 'utf8').includes('+55 11 00000-0000'));

// 8. Entrada inexistente -> exit 2
r = run([join(dir, 'entrada-que-nao-existe.md')]);
assert.equal(r.status, 2, r.stderr + r.stdout);
assert.ok(r.stderr.includes('não encontrado'), r.stderr);

// 9. Sem argumentos -> exit 2 (uso)
r = run([]);
assert.equal(r.status, 2, r.stderr);

// 10. Exports: resolveContact valida e renderTemplate substitui (fixture, nunca o real)
assert.throws(() => resolveContact(join(dir, 'ausente.json')), /não encontrado/);
const contact = resolveContact(contactPath);
assert.equal(contact.email, FIXTURE.email);
assert.equal(contact.telefone, FIXTURE.telefone);
const rendered = renderTemplate('T={{TELEFONE}} E={{EMAIL}}', contact);
assert.ok(rendered.includes(FIXTURE.telefone) && rendered.includes(FIXTURE.email), rendered);
assert.ok(!rendered.includes('{{'), rendered);

rmSync(dir, { recursive: true, force: true });
console.log('test_render_cv_local: ok');
