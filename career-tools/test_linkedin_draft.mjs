#!/usr/bin/env node
// [CT/GX] Suíte offline do linkedin-draft (cards, PII, template e CLI).
// Entrada: node career-tools/test_linkedin_draft.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Testes do gerador de rascunho visual do LinkedIn (fixtures sintéticas em %TEMP%).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { normalizeDraft } from './linkedin-draft.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'linkedin-draft.mjs');
const dir = mkdtempSync(join(tmpdir(), 'anbu-linkedin-draft-'));
const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: dir });
const writeJson = (name, value) => {
  const target = join(dir, name);
  writeFileSync(target, JSON.stringify(value), 'utf8');
  return target;
};

try {
  // 1. Caminho feliz: 3 cards, saída padrão em output/, LF, escape HTML e aviso de rascunho.
  const clean = {
    title: 'Anbu-ops v0.2.1',
    subtitle: 'Menos passos, menos tokens',
    cards: [
      { kind: 'code', content: 'const x = "<ok> & pronto";\r\nconsole.log(x);' },
      { kind: 'tree', content: 'career-tools/\n  linkedin-draft.mjs\n  test_linkedin_draft.mjs' },
      { kind: 'flow', content: 'Escrever rascunho\nRodar detect.py\nRevisar antes de postar' },
    ],
  };
  const cleanPath = writeJson('clean.json', clean);
  let result = run(['--input', cleanPath]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const outPath = join(dir, 'output', 'linkedin-rascunho.html');
  assert.ok(existsSync(outPath), 'saída padrão deve ser output/linkedin-rascunho.html');
  const bytes = readFileSync(outPath);
  assert.ok(!bytes.includes(0x0d), 'HTML deve ser gravado em LF, sem CRLF');
  assert.notEqual(bytes[0], 0xef, 'HTML não deve ter BOM');
  const html = bytes.toString('utf8');
  assert.ok(html.includes('RASCUNHO ILUSTRATIVO'), 'aviso de rascunho ausente');
  assert.ok(html.includes('prefira print real'), 'lembrete de print real ausente');
  assert.ok(html.includes('Anbu-ops v0.2.1'));
  assert.ok(html.includes('&lt;ok&gt; &amp; pronto'), 'código deve ser escapado');
  assert.equal((html.match(/class="slot"/g) || []).length, 3);
  assert.ok(html.includes('<li>Rodar detect.py</li>'));
  assert.ok(!html.includes('{{'), 'placeholder não substituído');
  assert.ok(!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(html), 'saída limpa não deve conter e-mail');
  assert.ok(result.stdout.includes('Rascunho ilustrativo gravado em output/linkedin-rascunho.html'));

  // 2. PII sintética bloqueia a geração, não cria arquivo e não ecoa o valor.
  const at = String.fromCharCode(64);
  const cases = [
    { label: 'e-mail', value: ['pessoa', 'empresa.com'].join(at), card: { kind: 'code', content: ['pessoa', 'empresa.com'].join(at) } },
    { label: 'telefone', value: ['11', '99999', '8888'].join(' '), card: { kind: 'flow', content: ['Ligar', '11', '99999', '8888'].join(' ') } },
    { label: 'CPF', value: ['123', '456', '789-09'].join('.'), card: { kind: 'tree', content: ['123', '456', '789-09'].join('.') } },
    { label: 'caminho com usuário', value: ['C:', 'Users', 'fulano'].join('\\'), card: { kind: 'code', content: ['C:', 'Users', 'fulano'].join('\\') + '\\projeto' } },
    { label: 'telefone', value: ['(11)', ['99999', '0000'].join('-')].join(' '), card: { kind: 'flow', content: ['Ligar (11)', ['99999', '0000'].join('-')].join(' ') } },
    { label: 'telefone', value: ['11', ['99999', '0000'].join('-')].join('-'), card: { kind: 'flow', content: ['Ramal 11', ['99999', '0000'].join('-')].join('-') } },
    { label: 'telefone', value: ['99999', '9999'].join('-'), card: { kind: 'flow', content: ['Celular', ['99999', '9999'].join('-')].join(' ') } },
    { label: 'telefone', value: ['9999', '9999'].join('-'), card: { kind: 'flow', content: ['Fixo', ['9999', '9999'].join('-')].join(' ') } },
    { label: 'telefone', value: ['+55', '11', ['99999', '0000'].join('-')].join(' '), card: { kind: 'flow', content: ['Ligar +55', '11', ['99999', '0000'].join('-')].join(' ') } },
    { label: 'CPF', value: ['123', '456', '78909'].join(''), card: { kind: 'tree', content: ['ID', ['123', '456', '78909'].join(''), 'no sistema'].join(' ') } },
  ];
  for (const item of cases) {
    const input = writeJson('pii.json', { title: 'Teste', cards: [item.card] });
    const out = join(dir, 'pii-out.html');
    result = run(['--input', input, '-o', out]);
    assert.equal(result.status, 2, `${item.label}: esperado exit 2`);
    assert.ok(!existsSync(out), `${item.label}: arquivo não deve ser criado`);
    const output = result.stdout + result.stderr;
    assert.ok(output.includes(item.label), `${item.label}: erro deve citar o tipo`);
    assert.ok(!output.includes(item.value), `${item.label}: valor não pode ser ecoado`);
  }

  // 2b. Não-bloqueios: corrido de 8 dígitos, CPF repetido e CPF com DV inválido passam.
  const allowed = [
    { label: 'corrido-8-digitos', content: ['Batch', ['2026', '1229'].join(''), 'concluído.'].join(' ') },
    { label: 'cpf-repetido', content: ['Protocolo', '1'.repeat(11), 'arquivado.'].join(' ') },
    { label: 'cpf-dv-invalido', content: ['Nota fiscal', ['123', '456', '78900'].join(''), 'registrada.'].join(' ') },
    { label: 'cpf-formatado-repetido', content: ['Coluna', [['111', '111', '111'].join('.'), '11'].join('-'), 'somada.'].join(' ') },
  ];
  for (const item of allowed) {
    const input = writeJson('allow.json', { title: 'Teste', cards: [{ kind: 'flow', content: item.content }] });
    const out = join(dir, 'allow-out.html');
    result = run(['--input', input, '-o', out]);
    assert.equal(result.status, 0, `${item.label}: esperado exit 0`);
    assert.ok(existsSync(out), `${item.label}: arquivo deve ser criado`);
  }

  // 3. Validação de entrada e argumentos.
  const zero = writeJson('zero.json', { cards: [] });
  assert.equal(run(['--input', zero]).status, 2);
  const four = writeJson('four.json', { cards: Array.from({ length: 4 }, () => ({ kind: 'flow', content: 'passo' })) });
  assert.equal(run(['--input', four]).status, 2);
  const badKind = writeJson('bad-kind.json', { cards: [{ kind: 'grafico', content: 'x' }] });
  result = run(['--input', badKind]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('kind inválido'));
  assert.equal(run([]).status, 2);
  assert.equal(run(['--input', join(dir, 'nao-existe.json')]).status, 2);
  result = run(['--help']);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('--input'));

  // 4. Labels não repetem a numeração já renderizada no <span class="slot">.
  const labeled = normalizeDraft({
    title: 'Teste',
    cards: [{ kind: 'code', label: '1. Código real', content: 'x' }],
  });
  assert.equal(labeled.cards[0].label, 'Código real');
  const cardPrefix = normalizeDraft({
    title: 'Teste',
    cards: [{ kind: 'tree', label: 'Card 2: Árvore', content: 'x' }],
  });
  assert.equal(cardPrefix.cards[0].label, 'Árvore');
  const keepRelevantNumber = normalizeDraft({
    title: 'Teste',
    cards: [{ kind: 'flow', label: '10 dicas', content: 'x' }],
  });
  assert.equal(keepRelevantNumber.cards[0].label, '10 dicas');
  for (const label of ['1.5GB de RAM', '2ª etapa', '3x por semana']) {
    const kept = normalizeDraft({ title: 'Teste', cards: [{ kind: 'code', label, content: 'x' }] });
    assert.equal(kept.cards[0].label, label);
  }
  for (const [raw, expected] of [
    ['1) Código', 'Código'],
    ['1: Código', 'Código'],
    ['1 - Código', 'Código'],
    ['1 · Código', 'Código'],
  ]) {
    const cleaned = normalizeDraft({ title: 'Teste', cards: [{ kind: 'code', label: raw, content: 'x' }] });
    assert.equal(cleaned.cards[0].label, expected, raw);
  }

  // 5. Bordas sem teste anterior: title vazio, label > 80, template sem {{CARDS}},
  // --template custom válida e -o sem valor.
  result = run(['--input', writeJson('no-title.json', { title: '', cards: [{ kind: 'flow', content: 'passo' }] })]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('title não pode ficar vazio'), result.stderr);
  result = run(['--input', writeJson('long-label.json', { title: 'Teste', cards: [{ kind: 'code', label: 'X'.repeat(81), content: 'x' }] })]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('label inválido'), result.stderr);

  const tplBroken = join(dir, 'tpl-broken.html');
  writeFileSync(tplBroken, '<html><body>{{TITLE}}|{{SUBTITLE}}|{{GENERATED_AT}}</body></html>', 'utf8');
  result = run(['--input', cleanPath, '--template', tplBroken]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('template sem o marcador {{CARDS}}'), result.stderr);

  const tplCustom = join(dir, 'tpl-custom.html');
  writeFileSync(tplCustom, '<html><body id="tpl-custom">{{TITLE}}|{{SUBTITLE}}|{{CARDS}}|{{GENERATED_AT}}</body></html>', 'utf8');
  const customOut = join(dir, 'custom-out.html');
  result = run(['--input', cleanPath, '--template', tplCustom, '-o', customOut]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const customHtml = readFileSync(customOut, 'utf8');
  assert.ok(customHtml.includes('id="tpl-custom"'), 'saída deve usar o template custom');
  assert.ok(!customHtml.includes('{{'), 'marcadores do template custom devem ser substituídos');

  result = run(['--input', cleanPath, '-o']);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('faltou valor para -o'), result.stderr);

  console.log('test_linkedin_draft: ok');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
