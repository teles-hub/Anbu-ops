// [CT/GX] Suíte offline de opencode-permissions (schema, merge e parse).
// Entrada: node career-tools/test_opencode_permissions.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
import assert from 'node:assert/strict';
import {
  ANBU_PERMISSION,
  buildAnbuPermission,
  mergeOpencodeConfig,
  parseOpencodeConfig,
  renderOpencodeConfig,
} from './opencode-permissions.mjs';

const permission = buildAnbuPermission();
permission.read['*'] = 'deny';
assert.equal(ANBU_PERMISSION.read['*'], 'allow');

const merged = mergeOpencodeConfig({
  skills: ['.opencode/skills'],
  custom: { keep: true },
  permission: {
    bash: 'allow',
    read: { 'custom.md': 'allow' },
  },
});

assert.deepEqual(merged.skills, ['.opencode/skills']);
assert.equal(merged.custom.keep, true);
assert.equal(merged.permission['*'], 'ask');
assert.equal(merged.permission.bash, 'ask');
assert.equal(merged.permission.read['custom.md'], 'allow');
assert.equal(merged.permission.read['*.env'], 'ask');
assert.equal(merged.permission.read['config.local.json'], 'deny');
assert.equal(merged.permission.read['career-data/config.local.json'], 'deny');
assert.equal(merged.permission.read['contato.local.json'], 'deny');
assert.equal(merged.permission.read['career-data/contato.local.json'], 'deny');
assert.equal(merged.permission.read['output/**'], 'deny');
assert.equal(merged.permission.task['*'], 'deny');
assert.equal(merged.permission.skill['anbu-ops'], 'allow');

const polluted = mergeOpencodeConfig(
  JSON.parse('{"__proto__":{"polluted":true},"permission":{"__proto__":{"x":1}}}'),
);
assert.equal({}.polluted, undefined);
assert.equal(Object.prototype.polluted, undefined);
assert.equal(polluted.permission.x, undefined);

assert.throws(
  () => parseOpencodeConfig('{ invalid', 'opencode.json'),
  (error) => error.code === 'OPENCODE_CONFIG_INVALID',
);
assert.throws(
  () => parseOpencodeConfig('[]', 'opencode.json'),
  (error) => error.code === 'OPENCODE_CONFIG_INVALID',
);

const parsed = parseOpencodeConfig('{"skills":[".opencode/skills"]}');
assert.deepEqual(parsed.skills, ['.opencode/skills']);

const rendered = renderOpencodeConfig({ skills: ['.opencode/skills'] });
assert.ok(rendered.endsWith('\n'));
assert.doesNotThrow(() => JSON.parse(rendered));
assert.equal(JSON.parse(rendered).permission.read['output/**'], 'deny');

console.log('test_opencode_permissions: ok');
