#!/usr/bin/env node
// [CT/GX] Gera/mescla o objeto permission conservador do OpenCode no projeto.
// Entrada: config existente do projeto (opcional).
// Saída: JSON de opencode.json do projeto; nunca altera o config global.
// opencode-permissions.mjs — schema conservador de permissões do OpenCode para o Anbu-ops.
// O OpenCode não expõe neste repositório um contrato executável de níveis de autonomia;
// a política determinística fica em autonomy-policy.mjs. Este módulo apenas gera/sincroniza
// chaves de permissão compatíveis com o schema público e com o formato observado no config real.

// Schema conservador: '*' ask; contato/config/segredos deny; task deny.
export const ANBU_PERMISSION = Object.freeze({
  '*': 'ask',
  read: Object.freeze({
    '*': 'allow',
    '*.env': 'ask',
    '*.env.*': 'ask',
    '*.env.example': 'allow',
    'config.local.json': 'deny',
    'career-data/config.local.json': 'deny',
    'contato.local.json': 'deny',
    'career-data/contato.local.json': 'deny',
    'output/**': 'deny',
  }),
  glob: 'allow',
  grep: 'allow',
  bash: 'ask',
  edit: 'ask',
  webfetch: 'ask',
  skill: Object.freeze({
    '*': 'ask',
    'anbu-ops': 'allow',
  }),
  task: Object.freeze({
    '*': 'deny',
  }),
  external_directory: Object.freeze({
    '*': 'ask',
  }),
});

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// Merge profundo só em objetos; arrays são substituídos.
function mergeDeep(target, source) {
  if (!isPlainObject(target)) target = {};
  if (!isPlainObject(source)) return target;
  for (const [key, value] of Object.entries(source)) {
    if (BLOCKED_KEYS.has(key)) continue;
    if (isPlainObject(value) && isPlainObject(target[key])) {
      target[key] = mergeDeep(target[key], value);
    } else {
      target[key] = clone(value);
    }
  }
  return target;
}

export function buildAnbuPermission() {
  return clone(ANBU_PERMISSION);
}

// Preserva chaves existentes do opencode.json do projeto e aplica as permissões
// mínimas do Anbu-ops. O merge é profundo apenas em objetos; arrays são substituídos.
export function mergeOpencodeConfig(existing = {}) {
  const cfg = isPlainObject(existing) ? clone(existing) : {};
  cfg.permission = mergeDeep(isPlainObject(cfg.permission) ? cfg.permission : {}, ANBU_PERMISSION);
  return cfg;
}

// JSON inválido falha com erro claro (código OPENCODE_CONFIG_INVALID).
export function parseOpencodeConfig(text, file = 'opencode.json') {
  try {
    const parsed = JSON.parse(text);
    if (parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
      throw new Error('raiz deve ser um objeto JSON');
    }
    return parsed || {};
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const wrapped = new Error(`JSON inválido em ${file}: ${message}`);
    wrapped.code = 'OPENCODE_CONFIG_INVALID';
    throw wrapped;
  }
}

export function renderOpencodeConfig(existing = {}) {
  return JSON.stringify(mergeOpencodeConfig(existing), null, 2) + '\n';
}
