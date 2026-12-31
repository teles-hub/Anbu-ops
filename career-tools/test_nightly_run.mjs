#!/usr/bin/env node
// Testes do runner noturno: tudo em diretório temporário, sem career-data real,
// output, Agendador do Windows ou rede.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decide } from './autonomy-policy.mjs';
import {
  acquireLock,
  buildSchedulePlan,
  releaseLock,
  renderScheduleCommand,
  runNightly,
  writeJsonAtomic,
  writeRuntimeSummary,
} from './nightly-run.mjs';

const root = mkdtempSync(join(tmpdir(), 'anbu-nightly-test-'));
let caseNumber = 0;
const nextDir = () => {
  caseNumber += 1;
  const dir = join(root, `case-${caseNumber}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const slowTask = ({ signal }) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new Error('task abortada')), { once: true });
});

try {
  // Tarefa fora da allowlist é bloqueada, registrada e sai com código 2.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['tarefa-desconhecida'],
      runtimeDir,
      repoRoot: root,
      run: true,
      handleSignals: false,
      globalTimeoutMs: 5_000,
    });
    assert.equal(result.exitCode, 2);
    assert.equal(result.status, 'blocked');
    assert.equal(result.events[0].status, 'blocked');
    assert.ok(existsSync(join(runtimeDir, 'nightly.jsonl')));
    assert.ok(readdirSync(runtimeDir).some((name) => /^run-.*\.json$/.test(name)));
  }

  // Dry-run não cria runtime nem executa handler.
  {
    const runtimeDir = join(root, 'dry-run-should-not-exist');
    const result = await runNightly({
      tasks: ['leak-scan'],
      runtimeDir,
      dryRun: true,
    });
    assert.equal(result.dryRun, true);
    assert.equal(result.exitCode, 0);
    assert.equal(existsSync(runtimeDir), false);
    assert.equal(result.tasks[0].policy.decision, 'allow');
  }

  // Execução mockada ok grava resumo e libera lock.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['runtime-summary'],
      runtimeDir,
      repoRoot: root,
      run: true,
      handleSignals: false,
      registry: {
        'runtime-summary': async () => ({ status: 'ok', metrics: { mocked: 1 } }),
      },
    });
    assert.equal(result.exitCode, 0);
    assert.equal(result.status, 'ok');
    assert.equal(result.events[0].status, 'ok');
    assert.ok(!existsSync(join(runtimeDir, 'nightly.lock')));

    const latest = JSON.parse(readFileSync(join(runtimeDir, 'latest-summary.json'), 'utf8'));
    assert.equal(latest.tasks.length, 1);
    assert.equal(latest.tasks[0].metrics.mocked, 1);
    const markdown = readFileSync(join(runtimeDir, 'latest-summary.md'), 'utf8');
    assert.match(markdown, /Nightly/);
    assert.doesNotMatch(markdown, /C:\\Users/);

    const aggregate = writeRuntimeSummary(runtimeDir);
    assert.ok(aggregate.runs >= 1);
    assert.ok(existsSync(join(runtimeDir, 'runtime-summary.json')));
  }

  // Lock ativo de processo vivo é recusado.
  {
    const runtimeDir = nextDir();
    const lock = acquireLock(runtimeDir);
    try {
      const result = await runNightly({
        tasks: ['runtime-summary'],
        runtimeDir,
        run: true,
        handleSignals: false,
        registry: { 'runtime-summary': async () => ({ status: 'ok' }) },
      });
      assert.equal(result.exitCode, 3);
      assert.equal(result.status, 'blocked');
      assert.match(result.reason, /já está ativa/);
    } finally {
      releaseLock(lock);
    }
  }

  // Lock órfão com PID morto é removido e a execução prossegue.
  {
    const runtimeDir = nextDir();
    writeJsonAtomic(join(runtimeDir, 'nightly.lock'), {
      pid: 999_999,
      token: 'stale-token',
      startedAt: new Date().toISOString(),
    });
    const result = await runNightly({
      tasks: ['runtime-summary'],
      runtimeDir,
      run: true,
      handleSignals: false,
      registry: { 'runtime-summary': async () => ({ status: 'ok' }) },
    });
    assert.equal(result.exitCode, 0);
    assert.equal(result.status, 'ok');
    assert.ok(!existsSync(join(runtimeDir, 'nightly.lock')));
  }

  // Timeout de tarefa é registrado sem deixar lock.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['leak-scan'],
      runtimeDir,
      run: true,
      handleSignals: false,
      timeoutMs: 25,
      globalTimeoutMs: 5_000,
      registry: { 'leak-scan': slowTask },
    });
    assert.equal(result.status, 'timeout');
    assert.equal(result.exitCode, 1);
    assert.equal(result.events[0].status, 'timeout');
    assert.ok(!existsSync(join(runtimeDir, 'nightly.lock')));
  }

  // Erro de handler vira failed sem corromper resumo.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['tests'],
      runtimeDir,
      run: true,
      handleSignals: false,
      registry: {
        tests: async () => {
          throw new Error('falha controlada de teste');
        },
      },
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.exitCode, 1);
    assert.equal(result.events[0].status, 'failed');
    assert.ok(existsSync(join(runtimeDir, 'latest-summary.json')));
  }

  // Cancelamento externo é classificado como interrompido.
  {
    const runtimeDir = nextDir();
    const controller = new AbortController();
    const pending = runNightly({
      tasks: ['leak-scan'],
      runtimeDir,
      run: true,
      handleSignals: false,
      signal: controller.signal,
      globalTimeoutMs: 10_000,
      registry: { 'leak-scan': slowTask },
    });
    setTimeout(() => controller.abort(), 20);
    const result = await pending;
    assert.equal(result.status, 'interrupted');
    assert.equal(result.exitCode, 130);
    assert.ok(!existsSync(join(runtimeDir, 'nightly.lock')));
  }

  // Triagem pública local sem entrada é adiada, sem rede.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['public-research-triage'],
      runtimeDir,
      run: true,
      handleSignals: false,
    });
    assert.equal(result.exitCode, 0);
    assert.equal(result.events[0].status, 'ok');
    assert.equal(result.events[0].metrics.entries, 0);
    assert.equal(result.events[0].outcome || result.events[0].reason?.includes('Nenhuma'), true);
  }

  // Política de Nível 3 mantém proibições absolutas.
  assert.equal(decide(3, 'application.submit').decision, 'deny');
  assert.equal(decide(3, 'publish').decision, 'deny');
  assert.equal(decide(3, 'message.send').decision, 'deny');
  assert.equal(decide(3, 'file.write', { path: 'output/linkedin-post.md' }).decision, 'deny');
  assert.equal(decide(3, 'config.write', { path: 'career-data/config.local.json' }).decision, 'deny');
  assert.equal(decide(3, 'schedule.register').decision, 'deny');

  // Schedule padrão fica desabilitado e comando impresso não registra nada.
  const schedule = buildSchedulePlan();
  assert.equal(schedule.enabled, false);
  assert.equal(schedule.maxConcurrency, 1);
  const command = renderScheduleCommand(schedule);
  assert.match(command, /schtasks/);
  assert.match(command, /--run/);
  assert.match(command, /%USERPROFILE%/);
  assert.doesNotMatch(command, /C:\\Users/);

  const scriptPath = resolve(dirname(fileURLToPath(import.meta.url)), 'nightly-run.mjs');
  const cli = spawnSync(process.execPath, [scriptPath, '--print-schedule', '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  const parsedSchedule = JSON.parse(cli.stdout);
  assert.equal(parsedSchedule.registered, false);
  assert.equal(parsedSchedule.enabled, false);
  assert.match(parsedSchedule.command, /schtasks/);

  console.log('test_nightly_run: ok');
} finally {
  rmSync(root, { recursive: true, force: true });
}
