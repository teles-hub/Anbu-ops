import assert from 'node:assert/strict';
import {
  AUTONOMY_LEVELS,
  NIGHTLY_ALLOWED_TASKS,
  assertAllowed,
  decide,
  isProtectedPath,
} from './autonomy-policy.mjs';

assert.equal(AUTONOMY_LEVELS[1].id, 'assistido');
assert.equal(AUTONOMY_LEVELS[2].id, 'supervisionado');
assert.equal(AUTONOMY_LEVELS[3].id, 'autonomo-restrito');
assert.ok(NIGHTLY_ALLOWED_TASKS.includes('tests'));

assert.equal(decide(9, 'file.read').decision, 'deny');
assert.equal(decide(1, '').decision, 'deny');

assert.equal(isProtectedPath('career-data/config.local.json'), true);
assert.equal(isProtectedPath('career-data\\contato.local.json'), true);
assert.equal(isProtectedPath('output/_tmp/x.txt'), true);
assert.equal(isProtectedPath('.env'), true);
assert.equal(isProtectedPath('.env.local'), true);
assert.equal(isProtectedPath('.env.example'), false);
assert.equal(isProtectedPath('README.md'), false);

assert.equal(decide(1, 'file.read', { path: 'README.md' }).decision, 'allow');
assert.equal(decide(1, 'search').decision, 'allow');
assert.equal(decide(1, 'file.read', { path: 'career-data/config.local.json' }).decision, 'deny');
assert.equal(
  decide(1, 'file.read', { path: 'career-data/config.local.json', safeInternal: true }).decision,
  'allow',
);
assert.equal(
  decide(3, 'file.read', { path: 'career-data/config.local.json', safeInternal: true }).decision,
  'deny',
);

assert.equal(decide(1, 'file.write', { path: 'README.md' }).decision, 'ask');
assert.equal(
  decide(1, 'file.write', { path: 'README.md', humanApproved: true }).decision,
  'allow',
);
assert.equal(decide(2, 'config.write').decision, 'ask');
assert.equal(
  decide(2, 'config.write', { humanApproved: true }).decision,
  'allow',
);
assert.equal(
  decide(2, 'file.write', { path: 'career-data/runtime/x.json', allowedPath: true }).decision,
  'allow',
);
assert.equal(decide(3, 'file.write', { path: 'README.md' }).decision, 'deny');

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

assert.equal(
  decide(3, 'file.write', { path: 'career-data/config.local.json' }).decision,
  'deny',
);
assert.equal(
  decide(1, 'file.write', { path: 'career-data/config.local.json' }).decision,
  'ask',
);
assert.equal(
  decide(1, 'file.write', {
    path: 'career-data/config.local.json',
    humanApproved: true,
  }).decision,
  'allow',
);
assert.equal(
  decide(2, 'file.delete', { path: 'career-data/contato.local.json' }).decision,
  'ask',
);

assert.equal(decide(3, 'application.submit').decision, 'deny');
assert.equal(decide(2, 'publish').decision, 'ask');
assert.equal(
  decide(2, 'message.send', { humanApproved: true }).decision,
  'allow',
);

assert.equal(
  decide(3, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision,
  'allow',
);
assert.equal(
  decide(1, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision,
  'ask',
);
assert.equal(
  decide(2, 'log.write', { path: 'career-data/runtime/run.jsonl' }).decision,
  'allow',
);
assert.equal(decide(2, 'log.write', { path: 'output/x.log' }).decision, 'ask');

assert.equal(decide(3, 'destructive.delete').decision, 'deny');
assert.equal(decide(1, 'destructive.delete').decision, 'ask');
assert.equal(
  decide(1, 'destructive.delete', { humanApproved: true }).decision,
  'allow',
);

assert.equal(decide(3, 'command.run').decision, 'deny');
assert.equal(decide(2, 'command.run', { safeCheck: true }).decision, 'allow');
assert.equal(decide(1, 'command.run').decision, 'ask');

assert.throws(
  () => assertAllowed(3, 'application.submit'),
  (error) => error.code === 'AUTONOMY_DENIED' && error.decision.decision === 'deny',
);

console.log('test_autonomy: ok');
