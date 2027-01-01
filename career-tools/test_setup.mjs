#!/usr/bin/env node
// [CT/GX] Suíte offline do setup (merge de config e entrada oculta sem TTY).
// Entrada: node career-tools/test_setup.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Non-TTY environments must never fall back to visible input for private contact fields.
import assert from 'node:assert/strict';
import { readHidden, mergeConfig } from './setup.mjs';

const merged = mergeConfig(
  {
    cidade: 'Cidade Antiga',
    formatura: '2031-12',
    'inglês': 'intermediário',
    senioridades: ['estagio'],
    prioridades_areas: [{ nivel: 1, areas: ['backend'] }],
    trajeto: {
      verde_prefixos: ['111'],
      chave_extra_trajeto: 'preservar',
      bairros: { verde: ['antigo'] },
    },
  },
  {
    cidade: 'Cidade Nova',
    cargo_alvo: 'Pessoa Desenvolvedora',
    trajeto: {
      amarelo_prefixos: ['222'],
      bairros: { verde: ['novo'] },
    },
  },
);

assert.equal(merged.cidade, 'Cidade Nova');
assert.equal(merged.cargo_alvo, 'Pessoa Desenvolvedora');
assert.equal(merged.formatura, '2031-12');
assert.equal(merged['inglês'], 'intermediário');
assert.deepEqual(merged.senioridades, ['estagio']);
assert.deepEqual(merged.prioridades_areas, [{ nivel: 1, areas: ['backend'] }]);
assert.equal(merged.trajeto.chave_extra_trajeto, 'preservar');
assert.deepEqual(merged.trajeto.verde_prefixos, ['111']);
assert.deepEqual(merged.trajeto.amarelo_prefixos, ['222']);
assert.deepEqual(merged.trajeto.bairros, { verde: ['novo'] }, 'arrays/objetos do novo trajeto substituem o antigo');

const mergedHorarios = mergeConfig(
  { trajeto: { horarios: { aula_termina: '18:00', deslocamento_min: 30 } } },
  { trajeto: { horarios: { saida_origem: '19:00' } } },
);
assert.deepEqual(
  mergedHorarios.trajeto.horarios,
  { aula_termina: '18:00', deslocamento_min: 30, saida_origem: '19:00' },
  'horarios deve ter merge profundo',
);

const preservedNullHorarios = mergeConfig(
  { trajeto: { horarios: { aula_termina: '18:00' } } },
  { trajeto: { horarios: null } },
);
assert.deepEqual(preservedNullHorarios.trajeto.horarios, { aula_termina: '18:00' });

const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"x":1},"prototype":{"y":2}}');
const safeMerged = mergeConfig({}, malicious);
assert.equal({}.polluted, undefined);
assert.equal(Object.prototype.polluted, undefined);
assert.equal(Object.hasOwn(safeMerged, '__proto__'), false);
assert.equal(Object.hasOwn(safeMerged, 'constructor'), false);
assert.equal(Object.hasOwn(safeMerged, 'prototype'), false);

const value = await readHidden('Contato de teste');
assert.equal(value, null, 'sem TTY, o setup deve pular a coleta e não aceitar entrada visível');
console.log('test_setup: ok (merge config + non-TTY skips sensitive input)');
