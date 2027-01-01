#!/usr/bin/env node
// [CT/GX] Suíte offline do run-python (resolução de Python real e UTF-8 forçado).
// Entrada: node career-tools/test_run_python.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Auto-checagem do run-python.mjs (Python real via ANBU_PYTHON/config; UTF-8 forçado).
// Se nenhum Python real estiver disponível, faz SKIP honesto (exit 0).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, isAbsolute, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'run-python.mjs');
const { resolvePython, buildPythonEnv, parsePythonCommand } = await import('./run-python.mjs');

// Helpers exportados
assert.equal(typeof resolvePython, 'function');
assert.equal(typeof buildPythonEnv, 'function');
assert.equal(typeof parsePythonCommand, 'function');
assert.deepEqual(parsePythonCommand('py -3'), { command: 'py', prefixArgs: ['-3'] });
assert.deepEqual(
  parsePythonCommand('"C:\\Program Files\\Python\\python.exe" -X utf8'),
  { command: 'C:\\Program Files\\Python\\python.exe', prefixArgs: ['-X', 'utf8'] },
);
assert.throws(() => parsePythonCommand('"C:\\caminho\\quebrado'));
const env = buildPythonEnv({ PATH: 'x', PYTHONUTF8: '0' });
assert.equal(env.PYTHONUTF8, '1');
assert.equal(env.PYTHONIOENCODING, 'utf-8');

const dir = mkdtempSync(join(tmpdir(), 'run-python-anbu-'));
const fakeConfig = (python) => {
  const p = join(dir, `cfg-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(p, JSON.stringify({ python }), 'utf8');
  return p;
};

// Config inválida (isolada de ANBU_PYTHON): stub da Store, vazio, inexistente, não-Python
const cfg = (python) => resolvePython(fakeConfig(python), { ignoreEnv: true });
if (isAbsolute('C:\\Users\\x\\Microsoft\\WindowsApps\\python.exe')) {
  // caminho absoluto Windows: resolvePython precisa recusar o stub
  assert.throws(() => cfg('C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe'));
}
assert.throws(() => cfg(''));
assert.throws(() => cfg(join(dir, 'nao-existe.exe')));
assert.throws(() => resolvePython(join(dir, 'nao-existe-config.json'), { ignoreEnv: true }));
writeFileSync(join(dir, 'nao-e-python.exe'), 'nao e python', 'utf8');
assert.throws(() => cfg(join(dir, 'nao-e-python.exe')));

// Python real 3.x executável (ANBU_PYTHON > python3 > python) — senão SKIP honesto
let realPython = null;
let realPythonSource = '';
for (const candidate of [process.env.ANBU_PYTHON, 'python3', 'python'].filter(Boolean)) {
  try { realPython = cfg(candidate); realPythonSource = candidate; break; } catch { /* tenta próximo */ }
}
if (!realPython) {
  rmSync(dir, { recursive: true, force: true });
  console.log('test_run_python: ok (SKIP — nenhum Python 3 real disponível)');
  process.exit(0);
}
process.env.ANBU_PYTHON = realPythonSource;

const probe = join(dir, 'probe.py');
writeFileSync(probe, [
  'import sys',
  'data = sys.stdin.read()',
  'print(data)',
  'print("|".join(["São Paulo", "Nações Unidas", "currículo", "é", "ç"]))',
].join('\n'), 'utf8');

// Round-trip UTF-8 com acentos pt-BR + stdin
const text = 'São Paulo — Nações Unidas — currículo — é — ç';
const r = spawnSync(process.execPath, [runner, probe], { encoding: 'utf8', input: text });
assert.equal(r.status, 0, r.stderr);
assert.ok(r.stdout.includes(text), r.stdout);
assert.ok(r.stdout.includes('São Paulo|Nações Unidas|currículo|é|ç'), r.stdout);
assert.ok(!r.stdout.includes('\uFFFD'), r.stdout);

// -c funciona; exit code do filho propaga; script ausente/config quebrada → exit 2
const rc = spawnSync(process.execPath, [runner, '-c', 'print("ação çãé")'], { encoding: 'utf8' });
assert.equal(rc.status, 0, rc.stderr);
assert.equal(rc.stdout.trim(), 'ação çãé');
const failScript = join(dir, 'fail.py');
writeFileSync(failScript, 'import sys\nsys.exit(7)\n', 'utf8');
const rf = spawnSync(process.execPath, [runner, failScript], { encoding: 'utf8' });
assert.equal(rf.status, 7, `${rf.status}: ${rf.stderr}`);
const missing = spawnSync(process.execPath, [runner, join(dir, 'sumiu.py')], { encoding: 'utf8' });
assert.equal(missing.status, 2, missing.stderr);
const noargs = spawnSync(process.execPath, [runner], { encoding: 'utf8' });
assert.equal(noargs.status, 2, noargs.stderr);
const badCfgEnv = spawnSync(process.execPath, [runner, '-c', 'print(1)'], {
  encoding: 'utf8',
  env: { ...process.env, ANBU_PYTHON: join(dir, 'nao-existe-python') },
});
assert.equal(badCfgEnv.status, 2, badCfgEnv.stderr);

rmSync(dir, { recursive: true, force: true });
console.log('test_run_python: ok');
