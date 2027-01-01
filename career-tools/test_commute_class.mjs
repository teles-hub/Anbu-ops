#!/usr/bin/env node
// [CT/GX] Suíte offline do commute-class parametrizado (config sintética).
// Entrada: node career-tools/test_commute_class.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Auto-checagem do commute-class.mjs PARAMETRIZADO (tabela vem do config; zero
// dados reais — prefixos/bairros 100% fictícios).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extractPublicCep, extractScheduleWindow, detectSchedulePeriod, buildScheduleAlerts } from './commute-class.mjs';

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
  horarios: { aula_termina: '18:00' },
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

// Prefixo desconhecido não pode impedir fallback seguro por bairro cadastrado.
const cepBairroConhecido = run(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '55555-000', '--bairro', 'Vila Exemplo']);
assert.equal(cepBairroConhecido.classe, 'verde', JSON.stringify(cepBairroConhecido));
assert.equal(cepBairroConhecido.selo_local, 'estimado_por_bairro');
assert.ok(cepBairroConhecido.alertas.some((alerta) => /prefixo fora da tabela/i.test(alerta)), JSON.stringify(cepBairroConhecido.alertas));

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

// Bairro fora da tabela, sem CEP: não lança TypeError e nunca fica verde.
const bairroFora = expect(['--modalidade', 'presencial', '--dias-presenciais', '5', '--bairro', 'Bairro Inexistente'], 'amarelo');
assert.equal(bairroFora.selo_local, 'indeterminado');
assert.match(bairroFora.motivo, /Bairro fora da tabela/);

// CEP malformado, telefone ou prefixo truncado não podem virar lookup falso.
// Fragmentos evitam que fixtures sintéticas de teste virem achado literal no leak-scan.
const fakePhone = ['11', '98765', '432'].join('');
const telefone = run(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', fakePhone]);
assert.equal(telefone.classe, 'indefinido', JSON.stringify(telefone));
assert.equal(telefone.selo_local, 'indeterminado');
assert.ok(telefone.alertas.some((alerta) => /CEP inválido/i.test(alerta)), JSON.stringify(telefone.alertas));

const truncado = run(['--modalidade', 'presencial', '--dias-presenciais', '5', '--cep', '1111']);
assert.equal(truncado.classe, 'indefinido', JSON.stringify(truncado));
assert.ok(truncado.alertas.some((alerta) => /CEP inválido/i.test(alerta)), JSON.stringify(truncado.alertas));

const remoteCepInvalido = run(['--modalidade', 'remoto', '--cep', '1234']);
assert.equal(remoteCepInvalido.selo_local, 'remoto');
assert.ok(remoteCepInvalido.alertas.some((alerta) => /CEP inválido/i.test(alerta)), JSON.stringify(remoteCepInvalido.alertas));

// Extração determinística de CEP público, sem rede e sem chute.
const cepA = ['01310', '100'].join('-');
const cepAFlat = cepA.replace('-', '');
const cepB = ['20040', '000'].join('-');
assert.equal(extractPublicCep('{"address":{"postalCode":"' + cepA + '"}}').cep, cepAFlat);
assert.equal(extractPublicCep('CEP: ' + cepA).cep, cepAFlat);
assert.equal(extractPublicCep('Endereço público: ' + cepA).cep, cepAFlat);
const codigoVaga = ['12345', '678'].join('');
const dataFalsa = ['2026', '1230'].join('');
const numericNoise = extractPublicCep('Código da vaga ' + codigoVaga + ' em ' + dataFalsa);
assert.equal(numericNoise.cep, null);
assert.equal(numericNoise.origem, 'ausente');
const cepRotuladoLongo = ['01310', '1009'].join('');
const cepLongoRotulado = extractPublicCep('CEP: ' + cepRotuladoLongo);
assert.equal(cepLongoRotulado.cep, null);
assert.equal(cepLongoRotulado.origem, 'ausente');
assert.deepEqual(extractPublicCep('texto sem CEP'), { cep: null, ambiguo: false, candidatos: 0, origem: 'ausente' });
const multiplos = extractPublicCep(cepA + ' e ' + cepB);
assert.equal(multiplos.cep, null);
assert.equal(multiplos.ambiguo, true);
assert.equal(multiplos.candidatos, 2);

// JSON-LD: só JobPosting é fonte de local; Organization é ignorada.
const jobPostingLd = '<script type="application/ld+json">{"@type":"JobPosting","jobLocation":{"address":{"postalCode":"' + cepA + '"}}}</script>';
const jobPostingCep = extractPublicCep(jobPostingLd);
assert.equal(jobPostingCep.cep, cepAFlat);
assert.equal(jobPostingCep.origem, 'json-ld');
const organizationLd = '<script type="application/ld+json">{"@type":"Organization","address":{"postalCode":"' + cepB + '"}}</script>';
const organizationCep = extractPublicCep(organizationLd);
assert.equal(organizationCep.cep, null);
assert.equal(organizationCep.origem, 'ausente');
const graphLd = '<script type="application/ld+json">{"@graph":[{"@type":"Organization","address":{"postalCode":"' + cepB + '"}},{"@type":"JobPosting","jobLocation":{"address":{"postalCode":"' + cepA + '"}}}]}</script>';
assert.equal(extractPublicCep(graphLd).cep, cepAFlat);

// Horário público da vaga é comparado com aula_termina configurável.
assert.deepEqual(extractScheduleWindow('Horário: 14h às 20h.'), { startMin: 14 * 60, endMin: 20 * 60, raw: '14h às 20h' });
assert.deepEqual(extractScheduleWindow('Jornada: 13:30-19:30'), { startMin: 13 * 60 + 30, endMin: 19 * 60 + 30, raw: '13:30-19:30' });
assert.equal(detectSchedulePeriod('Horário: tarde, das 13h às 19h.'), 'tarde');
assert.ok(buildScheduleAlerts('Horário: noite', {}).some((a) => /Turno público informado: noite/i.test(a)));
assert.ok(
  buildScheduleAlerts('Horário: 18:10-22:00', { aula_termina: '18:00', deslocamento_min: 30 })
    .some((a) => /Margem curta/i.test(a)),
);
assert.ok(
  buildScheduleAlerts('Horário: 08:30-12:00', { saida_origem: '08:00', deslocamento_min: 60 })
    .some((a) => /pode chegar após o início/i.test(a)),
);
const scheduleFile = join(dir, 'vaga-horario.txt');
writeFileSync(scheduleFile, 'Vaga fictícia.\nHorário: 14h às 20h.\n', 'utf8');
const scheduleRun = run(['--modalidade', 'presencial', '--dias-presenciais', '5', '--in', scheduleFile]);
assert.ok(scheduleRun.alertas.some((alerta) => /Conflito potencial de horário/i.test(alerta)), JSON.stringify(scheduleRun.alertas));

// CLI --in lê texto público local e classifica CEP exato.
const vacancyFile = join(dir, 'vaga-publica.txt');
const cepCli = ['11111', '000'].join('-');
writeFileSync(vacancyFile, 'Vaga pública fictícia.\nCEP: ' + cepCli + '\n', 'utf8');
const fromFile = run(['--modalidade', 'presencial', '--dias-presenciais', '5', '--in', vacancyFile]);
assert.equal(fromFile.classe, 'verde', JSON.stringify(fromFile));
assert.equal(fromFile.selo_local, 'cep_exato_vaga');

const remoteSemCepFile = join(dir, 'vaga-remota-sem-cep.txt');
writeFileSync(remoteSemCepFile, 'Vaga remota fictícia sem CEP.\n', 'utf8');
const remoteSemCep = run(['--modalidade', 'remoto', '--in', remoteSemCepFile]);
assert.equal(remoteSemCep.selo_local, 'remoto');
assert.equal(
  remoteSemCep.alertas.some((alerta) => /Nenhum CEP público/i.test(alerta)),
  false,
  JSON.stringify(remoteSemCep.alertas)
);

rmSync(dir, { recursive: true, force: true });
console.log('test_commute_class: ok');
