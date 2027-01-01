// [CT/GX] Suíte offline da política de autonomia (allow/ask/deny).
// Entrada: node career-tools/test_autonomy.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  AUTONOMY_LEVELS,
  NIGHTLY_ALLOWED_TASKS,
  assertAllowed,
  commandRisk,
  decide,
  isProtectedPath,
  normalizePath,
} from './autonomy-policy.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRootNoDrive = repoRoot.replace(/^[A-Za-z]:/, '').replace(/^\/+/, '').replaceAll('\\', '/');
const canonicalConfig = join(repoRoot, 'config.local.json');

assert.equal(AUTONOMY_LEVELS[1].id, 'assistido');
assert.equal(AUTONOMY_LEVELS[2].id, 'supervisionado');
assert.equal(AUTONOMY_LEVELS[3].id, 'autonomo-restrito');
assert.ok(NIGHTLY_ALLOWED_TASKS.includes('tests'));

assert.equal(decide(9, 'file.read').decision, 'deny');
assert.equal(decide(1, '').decision, 'deny');

assert.equal(normalizePath(join(repoRoot, 'config.local.json')), 'config.local.json');
assert.equal(normalizePath(pathToFileURL(canonicalConfig).href), 'config.local.json');
assert.equal(normalizePath('./career-data/../config.local.json'), 'config.local.json');
assert.equal(normalizePath('career-data\\..\\output\\_tmp\\x.txt'), 'output/_tmp/x.txt');
assert.equal(normalizePath('//server/share/outro/config.local.json'), 'outro/config.local.json');
assert.equal(isProtectedPath('config.local.json'), true);
assert.equal(isProtectedPath('./config.local.json'), true);
assert.equal(isProtectedPath('CONFIG.LOCAL.JSON'), true);
assert.equal(isProtectedPath(canonicalConfig), true);
assert.equal(isProtectedPath(join(repoRoot, 'CONFIG.LOCAL.JSON')), true);
assert.equal(isProtectedPath(pathToFileURL(canonicalConfig).href), true);
assert.equal(isProtectedPath(`//server/share/${repoRootNoDrive}/config.local.json`), true);
assert.equal(isProtectedPath(`//server/share/${repoRootNoDrive}/output/x.pdf`), true);
assert.equal(isProtectedPath('career-data/../config.local.json'), true);
assert.equal(isProtectedPath('career-data\\config.local.json'), true);
assert.equal(isProtectedPath('career-data/config.local.json'), true);
assert.equal(isProtectedPath('contato.local.json'), true);
assert.equal(isProtectedPath('career-data/contato.local.json'), true);
assert.equal(isProtectedPath('career-data\\contato.local.json'), true);
assert.equal(isProtectedPath('output/_tmp/x.txt'), true);
assert.equal(isProtectedPath('./output/x.pdf'), true);
assert.equal(isProtectedPath('output2/x.pdf'), false);
assert.equal(isProtectedPath('.env'), true);
assert.equal(isProtectedPath('subdir/.env'), true);
assert.equal(isProtectedPath('.env.local'), true);
assert.equal(isProtectedPath('.env.example'), false);
assert.equal(isProtectedPath('README.md'), false);

assert.equal(commandRisk('node career-tools/run-python.mjs skills/li-human/humanize.py x -o y'), null);
assert.equal(commandRisk(''), null);
for (const risky of [
  'echo ok; whoami',
  'echo ok | more',
  'echo a && whoami',
  'echo a || whoami',
  'echo $(whoami)',
  'echo `whoami`',
  'echo a > b',
  'echo a < b',
  'echo "linha 1"\npowershell -enc AAA',
  'powershell -EncodedCommand AAA',
  'iwr https://example.com',
  'Invoke-WebRequest https://example.com',
  'Invoke-Expression $x',
  'curl https://example.com',
  'wget https://example.com',
  'echo $env:OPENAI_API_KEY',
  'Get-ChildItem env:',
  'Remove-Item -Recurse x',
  'rm -rf /',
  'del x',
  'format C:',
  'reg delete HKCU\\Software\\x',
]) {
  assert.ok(commandRisk(risky), `comando deveria ser bloqueado: ${risky}`);
}

assert.equal(decide(1, 'file.read', { path: 'README.md' }).decision, 'allow');
assert.equal(decide(1, 'search').decision, 'allow');
assert.equal(decide(1, 'file.read', { path: 'config.local.json' }).decision, 'deny');
assert.equal(decide(1, 'file.read', { path: 'config.local.json', safeInternal: true }).decision, 'allow');
assert.equal(decide(1, 'file.read', { path: canonicalConfig, safeInternal: true }).decision, 'allow');
assert.equal(decide(3, 'file.read', { path: 'config.local.json', safeInternal: true }).decision, 'deny');
assert.equal(decide(1, 'file.read', { path: 'output/x.pdf' }).decision, 'deny');

assert.equal(decide(1, 'file.write', { path: 'README.md' }).decision, 'ask');
assert.equal(decide(1, 'file.write', { path: 'README.md', humanApproved: true }).decision, 'allow');
assert.equal(decide(1, 'file.write', { path: 'config.local.json' }).decision, 'ask');
assert.equal(decide(1, 'file.write', { path: 'config.local.json', humanApproved: true }).decision, 'allow');
assert.equal(decide(3, 'file.write', { path: 'config.local.json' }).decision, 'deny');
assert.equal(decide(3, 'config.write', { path: 'config.local.json', humanApproved: true }).decision, 'deny');
assert.equal(decide(2, 'file.write', { path: 'career-data/runtime/x.json', allowedPath: true }).decision, 'allow');
assert.equal(decide(2, 'config.write').decision, 'ask');
assert.equal(decide(2, 'config.write', { humanApproved: true }).decision, 'allow');
assert.equal(decide(3, 'file.write', { path: 'README.md' }).decision, 'deny');
assert.equal(decide(2, 'file.delete', { path: 'career-data/contato.local.json' }).decision, 'ask');
assert.equal(decide(3, 'file.delete', { path: 'career-data/contato.local.json' }).decision, 'deny');

assert.equal(decide(1, 'test.run').decision, 'ask');
assert.equal(decide(1, 'test.run', { humanApproved: true }).decision, 'allow');
assert.equal(decide(2, 'test.run').decision, 'allow');
assert.equal(decide(3, 'test.run').decision, 'ask');
assert.equal(decide(3, 'test.run', { nightlyTask: true }).decision, 'allow');

assert.equal(decide(3, 'nightly.task', { task: 'tests' }).decision, 'allow');
assert.equal(decide(3, 'nightly.task', { task: 'rm-rf' }).decision, 'deny');
assert.equal(decide(2, 'nightly.task', { task: 'tests' }).decision, 'ask');

for (const level of [1, 2, 3]) {
  assert.equal(decide(level, 'pii.expose').decision, 'deny');
  assert.equal(decide(level, 'secret.expose').decision, 'deny');
  assert.equal(decide(level, 'schedule.register').decision, 'deny');
}

assert.equal(decide(1, 'file.write', { path: '.env' }).decision, 'ask');
assert.equal(decide(3, 'file.write', { path: '.env' }).decision, 'deny');
assert.equal(decide(3, 'file.write', { path: 'output/x.pdf' }).decision, 'deny');

assert.equal(decide(3, 'application.submit').decision, 'deny');
assert.equal(decide(2, 'publish').decision, 'ask');
assert.equal(decide(2, 'message.send', { humanApproved: true }).decision, 'allow');
assert.equal(decide(3, 'application.submit', { humanApproved: true }).decision, 'deny');

assert.equal(decide(3, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision, 'allow');
assert.equal(decide(1, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision, 'ask');
assert.equal(decide(2, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision, 'allow');
assert.equal(decide(2, 'log.write', { path: 'output/x.log' }).decision, 'ask');

assert.equal(decide(3, 'destructive.delete').decision, 'deny');
assert.equal(decide(1, 'destructive.delete').decision, 'ask');
assert.equal(decide(1, 'destructive.delete', { humanApproved: true }).decision, 'allow');

assert.equal(decide(3, 'command.run').decision, 'deny');
assert.equal(decide(2, 'command.run', { safeCheck: true }).decision, 'allow');
assert.equal(decide(2, 'command.run', { safeCheck: true, command: 'node career-tools/test_autonomy.mjs' }).decision, 'allow');
assert.equal(decide(2, 'command.run', { safeCheck: true, command: 'echo ok && whoami' }).decision, 'deny');
assert.equal(decide(1, 'command.run', { humanApproved: true, command: 'rm -rf /' }).decision, 'deny');
assert.equal(decide(1, 'command.run').decision, 'ask');

assert.throws(
  () => assertAllowed(3, 'application.submit'),
  (error) => error.code === 'AUTONOMY_DENIED' && error.decision.decision === 'deny',
);

console.log('test_autonomy: ok');
