#!/usr/bin/env node
// Auto-checagem do commute-class.mjs PARAMETRIZADO (tabela vem do config; zero
// dados reais — prefixos/bairros 100% fictícios).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'commute-class.mjs');
const dir = mkdtempSync(join(tmpdir(), 'commute-anbu-'));
const configPath = join(dir, 'config.local.json');

const trajeto = {
  verde_prefixos: ['111'],
  amarelo_prefixos: ['222'],
  vermelho_prefixos: ['333'],
  verde_limitado: [{ prefixo: '444', max_dias: 2 }],
  bairros: {
    verde: ['vila exemplo', 'centro exemplo'],
    amarelo: ['bairro amarelo'],
    vermelho: ['bairro vermelho'],
  },
};
writeFileSync(configPath, JSON.stringify({ cidade: 'Exemplolândia', uf: 'EX', trajeto }), 'utf8');

function run(args) {
  const r = spawnSync(process.execPath, [runner, ...args, '--config', configPath, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}

function expect(args, classe) {
  const json = run(args);
  assert.equal(json.classe, classe, JSON.stringify(json));
  assert.ok(Array.isArray(json.alertas));
  return json;
}

// Remoto sempre verde
expect(['--modalidade', 'remoto', '--cep', '99999-999'], 'verde');
expect(['--modalidade', 'remoto'], 'verde');

// Prefixos da tabela fictícia
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '11111-000'], 'verde');
expect(['--modalidade', 'hibrido', '--dias-presenciais', '2', '--cep', '22222-000'], 'amarelo');
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '22222-000'], 'vermelho');
expect(['--modalidade', 'hibrido', '--dias-presenciais', '1', '--cep', '33333-000'], 'amarelo');
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '33333-000'], 'vermelho');

// verde_limitado: 444 até 2 dias verde; acima vira amarelo
expect(['--modalidade', 'hibrido', '--dias-presenciais', '2', '--cep', '44444-000'], 'verde');
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '44444-000'], 'amarelo');

// Bairros sem CEP
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--bairro', 'Vila Exemplo'], 'verde');
expect(['--modalidade', 'hibrido', '--dias-presenciais', '2', '--bairro', 'Bairro Amarelo'], 'amarelo');
expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--bairro', 'Bairro Vermelho'], 'vermelho');

// Sem CEP/bairro → indefinido (nunca chutar)
const indef = expect(['--modalidade', 'hibrido', '--dias-presenciais', '2'], 'indefinido');
assert.ok(/CEP|bairro/i.test(indef.motivo), indef.motivo);

// CEP fora da tabela → amarelo revisar (nunca verde)
const desconhecido = expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '55555-000'], 'amarelo');
assert.ok(/revis/i.test(desconhecido.motivo), desconhecido.motivo);

// Modalidade ausente → alerta de confirmação
const semMod = run(['--dias-presenciais', '2', '--cep', '11111-000']);
assert.ok(semMod.alertas.join(' ').toLowerCase().includes('modalidade'), JSON.stringify(semMod));

// Config ausente/inválida → exit 2 (fail-closed)
const noCfg = spawnSync(process.execPath, [runner, '--modalidade', 'remoto', '--config', join(dir, 'nao-existe.json'), '--json'], { encoding: 'utf8' });
assert.equal(noCfg.status, 2, noCfg.stdout + noCfg.stderr);
const badCfg = join(dir, 'bad.json');
writeFileSync(badCfg, '{ traveto: null }', 'utf8');
const noTrajeto = spawnSync(process.execPath, [runner, '--modalidade', 'remoto', '--config', badCfg, '--json'], { encoding: 'utf8' });
assert.equal(noTrajeto.status, 2, noTrajeto.stdout + noTrajeto.stderr);

rmSync(dir, { recursive: true, force: true });
console.log('test_commute_class: ok');
