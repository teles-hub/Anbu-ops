#!/usr/bin/env node
// Non-TTY environments must never fall back to visible input for private contact fields.
import assert from 'node:assert/strict';
import { readHidden, mergeConfig } from './setup.mjs';

const merged = mergeConfig(
  {
    cidade: 'Cidade Antiga',
    formatura: '2028-12',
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
assert.equal(merged.formatura, '2028-12');
assert.equal(merged['inglês'], 'intermediário');
assert.deepEqual(merged.senioridades, ['estagio']);
assert.deepEqual(merged.prioridades_areas, [{ nivel: 1, areas: ['backend'] }]);
assert.equal(merged.trajeto.chave_extra_trajeto, 'preservar');
assert.deepEqual(merged.trajeto.verde_prefixos, ['111']);
assert.deepEqual(merged.trajeto.amarelo_prefixos, ['222']);
assert.deepEqual(merged.trajeto.bairros, { verde: ['novo'] }, 'arrays/objetos do novo trajeto substituem o antigo');

const value = await readHidden('Contato de teste');
assert.equal(value, null, 'sem TTY, o setup deve pular a coleta e não aceitar entrada visível');
console.log('test_setup: ok (merge config + non-TTY skips sensitive input)');
