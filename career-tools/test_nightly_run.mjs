#!/usr/bin/env node
// [CT/GX] Suíte offline do runner noturno (lock, timeouts, logs e allowlist).
// Entrada: node career-tools/test_nightly_run.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Testes do runner noturno: tudo em diretório temporário, sem career-data real,
// output, Agendador do Windows ou rede.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decide } from './autonomy-policy.mjs';
import {
  acquireLock,
  buildSchedulePlan,
  collectMissingConfigKeys,
  evaluateLeakScanResult,
  isPathInsideHome,
  redactForLog,
  releaseLock,
  renderScheduleCommand,
  scheduleScriptToken,
  runNightly,
  terminateChildTree,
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
  assert.equal(decide(3, 'config.write', { path: 'config.local.json' }).decision, 'deny');
  assert.equal(decide(3, 'schedule.register').decision, 'deny');

  // Schedule padrão fica desabilitado e comando impresso não registra nada.
  const schedule = buildSchedulePlan();
  assert.equal(schedule.enabled, false);
  assert.equal(schedule.maxConcurrency, 1);
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const command = renderScheduleCommand(schedule);
  assert.match(command, /schtasks/);
  assert.match(command, /--run/);
  const insideHome = isPathInsideHome(repoRoot, homedir());
  assert.match(command, insideHome ? /%USERPROFILE%/ : /<repo>/);
  assert.match(command, /(?:%USERPROFILE%|<repo>)(?:[\\/][^"\\/]+)*[\\/]career-tools[\\/]nightly-run\.mjs/);
  assert.doesNotMatch(command, /C:\\Users/);
  assert.equal((command.match(/\\"/g) || []).length, 2);

  // Regressão determinística: home dentro do perfil e repositório em outro drive.
  const insideToken = scheduleScriptToken({
    home: 'C:\\Users\\demo',
    repoRoot: 'C:\\Users\\demo\\Anbu-ops',
    pathApi: win32,
  });
  assert.equal(insideToken, win32.join('%USERPROFILE%', 'Anbu-ops', 'career-tools', 'nightly-run.mjs'));
  const insideCommand = renderScheduleCommand(schedule, { scriptToken: insideToken });
  assert.match(insideCommand, /node \\"%USERPROFILE%\\Anbu-ops\\career-tools\\nightly-run\.mjs\\"/);
  assert.equal((insideCommand.match(/\\"/g) || []).length, 2);
  assert.doesNotMatch(insideCommand, /C:\\Users/);

  const outsideToken = scheduleScriptToken({
    home: 'C:\\Users\\demo',
    repoRoot: 'D:\\a\\Anbu-ops\\Anbu-ops',
    pathApi: win32,
  });
  assert.equal(outsideToken, win32.join('<repo>', 'career-tools', 'nightly-run.mjs'));
  const outsideCommand = renderScheduleCommand(schedule, { scriptToken: outsideToken });
  assert.match(outsideCommand, /node \\"<repo>\\career-tools\\nightly-run\.mjs\\"/);
  assert.match(outsideCommand, /<repo>\\career-tools\\nightly-run\.mjs/);
  assert.doesNotMatch(outsideCommand, /<repo>\\"career-tools/);
  assert.equal((outsideCommand.match(/\\"/g) || []).length, 2);
  assert.doesNotMatch(outsideCommand, /C:\\Users/);

  const scriptPath = resolve(dirname(fileURLToPath(import.meta.url)), 'nightly-run.mjs');
  const cli = spawnSync(process.execPath, [scriptPath, '--print-schedule', '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  const parsedSchedule = JSON.parse(cli.stdout);
  assert.equal(parsedSchedule.registered, false);
  assert.equal(parsedSchedule.enabled, false);
  assert.match(parsedSchedule.command, /schtasks/);

  // Flags numéricas inválidas falham com exit 2.
  {
    const zero = spawnSync(process.execPath, [scriptPath, '--dry-run', '--timeout-ms', '0'], { encoding: 'utf8' });
    assert.equal(zero.status, 2);
    assert.match(zero.stderr, /número positivo/);
    const nan = spawnSync(process.execPath, [scriptPath, '--dry-run', '--global-timeout-ms=abc'], { encoding: 'utf8' });
    assert.equal(nan.status, 2);
    assert.match(nan.stderr, /número positivo/);
    const ok = spawnSync(
      process.execPath,
      [scriptPath, '--dry-run', '--json', '--timeout-ms', '1500', '--global-timeout-ms=3000'],
      { encoding: 'utf8' },
    );
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);
    const parsed = JSON.parse(ok.stdout);
    assert.equal(parsed.dryRun, true);
    assert.ok(Array.isArray(parsed.missingConfigKeys));
  }

  // Redação de logs cobre caminhos, URL file, UNC e dados sensíveis sintéticos.
  {
    const repo = 'C:\\Trabalho\\Anbu-ops';
    const runtime = 'C:\\Trabalho\\Anbu-ops\\career-data\\runtime';
    const syntheticUserDir = ['Us', 'ers'].join('');
    const syntheticEmail = ['pessoa', 'example.com'].join('@');
    const syntheticCpf = ['123.456.789', '01'].join('-');
    const syntheticPhone = ['(11)', ['98765', '4321'].join('-')].join(' ');
    const redacted = redactForLog(
      `erro em C:/Trabalho/Anbu-ops/career-data/cv.md e ${runtime}\\x.json `
      + `file:///C:/${syntheticUserDir}/Alguem/segredo.txt D:\\Pessoa\\segredo.txt `
      + `\\\\servidor\\share\\pasta\\arquivo.txt ${syntheticEmail} ${syntheticCpf} ${syntheticPhone}`,
      repo,
      runtime,
    );
    assert.doesNotMatch(redacted, /Trabalho|Alguem|Pessoa|servidor|pessoa@example|123\.456|98765/);
    assert.match(redacted, /<repo>/);
    assert.match(redacted, /<runtime>/);
    assert.match(redacted, /\[file-url\]/);
    assert.match(redacted, /\[path\]/);
    assert.match(redacted, /\[unc-path\]/);
    assert.match(redacted, /\[email\]/);
    assert.match(redacted, /\[cpf\]/);
    assert.match(redacted, /\[telefone\]/);
  }

  // Markdown de resumo não aceita quebra de linha/heading injetado pelo motivo.
  {
    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['tests'],
      runtimeDir,
      repoRoot: root,
      run: true,
      handleSignals: false,
      registry: {
        tests: async () => {
          throw new Error('falha\n## Injeção\nmais');
        },
      },
    });
    assert.equal(result.status, 'failed');
    const markdown = readFileSync(join(runtimeDir, 'latest-summary.md'), 'utf8');
    assert.doesNotMatch(markdown, /\n## Injeção/);
    assert.match(markdown, /falha ## Injeção mais/);
  }

  // writeJsonAtomic remove temporário quando o rename falha.
  {
    const dir = nextDir();
    const target = join(dir, 'destino');
    mkdirSync(target);
    assert.throws(() => writeJsonAtomic(target, { ok: true }));
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('destino.tmp-')), []);
  }

  // Lock corrompido falha; lock expirado com PID vivo é considerado obsoleto.
  {
    const runtimeDir = nextDir();
    writeFileSync(join(runtimeDir, 'nightly.lock'), '{quebrado', 'utf8');
    assert.throws(() => acquireLock(runtimeDir), (error) => error.code === 'LOCK_INVALID');
  }
  {
    const runtimeDir = nextDir();
    const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    writeJsonAtomic(join(runtimeDir, 'nightly.lock'), {
      pid: process.pid,
      token: 'antigo',
      startedAt: old,
    });
    const lock = acquireLock(runtimeDir);
    try {
      assert.notEqual(lock.token, 'antigo');
    } finally {
      releaseLock(lock);
    }
    assert.ok(!existsSync(join(runtimeDir, 'nightly.lock')));
  }

  // Prontidão de config reporta apenas nomes de chaves ausentes.
  {
    const repoDir = nextDir();
    const allKeys = ['formatura', 'turno', 'carga_diaria', 'inglês', 'senioridades', 'prioridades_areas'];
    assert.deepEqual(collectMissingConfigKeys(repoDir), allKeys);
    writeJsonAtomic(join(repoDir, 'config.local.json'), {
      formatura: '2027',
      turno: 'noite',
      carga_diaria: '6h',
      ingles: ['básico'],
      senioridades: ['estagio'],
      prioridades_areas: ['backend'],
    });
    assert.deepEqual(collectMissingConfigKeys(repoDir), []);

    const runtimeDir = nextDir();
    const result = await runNightly({
      tasks: ['runtime-summary'],
      runtimeDir,
      repoRoot: repoDir,
      run: true,
      handleSignals: false,
      registry: { 'runtime-summary': async () => ({ status: 'ok' }) },
    });
    assert.equal(result.exitCode, 0);
    const latest = JSON.parse(readFileSync(join(runtimeDir, 'latest-summary.json'), 'utf8'));
    assert.deepEqual(latest.missingConfigKeys, []);

    writeJsonAtomic(join(repoDir, 'config.local.json'), { formatura: '2027' });
    assert.deepEqual(collectMissingConfigKeys(repoDir), ['turno', 'carga_diaria', 'inglês', 'senioridades', 'prioridades_areas']);
    writeFileSync(join(repoDir, 'config.local.json'), '{ invalido', 'utf8');
    assert.deepEqual(collectMissingConfigKeys(repoDir), allKeys);
  }

  // Triagem ignora arquivos sensíveis, diretórios e extensões não-JSON.
  {
    const runtimeDir = nextDir();
    const researchDir = nextDir();
    writeFileSync(
      join(researchDir, 'publicas.json'),
      JSON.stringify([{ url: 'https://example.com/vaga/1', title: 'Vaga pública', sourceId: 's1' }]),
      'utf8',
    );
    for (const [name, marker] of [
      ['config.local.json', 'NAO_VAZAR_CONFIG'],
      ['contato.local.json', 'NAO_VAZAR_CONTATO'],
      ['app.local.json', 'NAO_VAZAR_LOCAL'],
      ['.env.json', 'NAO_VAZAR_ENV'],
      ['token.json', 'NAO_VAZAR_TOKEN'],
      ['secret.json', 'NAO_VAZAR_SECRET'],
      ['credential.json', 'NAO_VAZAR_CRED'],
      ['cookie.json', 'NAO_VAZAR_COOKIE'],
    ]) {
      writeFileSync(
        join(researchDir, name),
        JSON.stringify([{ url: 'https://example.com/sensivel', title: marker }]),
        'utf8',
      );
    }
    writeFileSync(join(researchDir, 'notas.txt'), 'NAO_VAZAR_TXT', 'utf8');
    mkdirSync(join(researchDir, 'dir.json'));

    const result = await runNightly({
      tasks: ['public-research-triage'],
      runtimeDir,
      researchDir,
      run: true,
      handleSignals: false,
    });
    assert.equal(result.exitCode, 0, JSON.stringify(result.events));
    assert.equal(result.events[0].status, 'ok');
    assert.equal(result.events[0].metrics.entries, 1);
    const report = readFileSync(join(runtimeDir, `research-triage-${result.runId}.json`), 'utf8');
    assert.match(report, /example\.com\/vaga\/1/);
    assert.doesNotMatch(report, /NAO_VAZAR/);

    writeFileSync(join(researchDir, 'invalida.json'), JSON.stringify({ title: 'sem url' }), 'utf8');
    const runtimeDir2 = nextDir();
    const second = await runNightly({
      tasks: ['public-research-triage'],
      runtimeDir: runtimeDir2,
      researchDir,
      run: true,
      handleSignals: false,
    });
    assert.equal(second.exitCode, 1);
    assert.equal(second.events[0].status, 'failed');
    assert.equal(second.events[0].metrics.invalid, 1);
  }

  // Avaliação do leak-scan falha também para achados fora de third_party mesmo com warnings.
  {
    const base = (findings, code = 0, errors = 0) => evaluateLeakScanResult({
      code,
      stdout: JSON.stringify({ summary: { errors, warnings: findings.length }, findings }),
    });
    const onlyThirdParty = base([{ path: 'third_party/x.md', severity: 'warning' }]);
    assert.equal(onlyThirdParty.status, 'ok');
    assert.equal(onlyThirdParty.metrics.outsideThirdParty, 0);
    const outside = base([{ path: 'career-tools/x.mjs', severity: 'warning' }]);
    assert.equal(outside.status, 'failed');
    assert.match(outside.reason, /fora de third_party/);
    assert.equal(outside.metrics.outsideThirdParty, 1);
    const withErrors = base([{ path: 'third_party/x.md', severity: 'error' }], 1, 1);
    assert.equal(withErrors.status, 'failed');
    assert.equal(base([], 2, 0).status, 'failed');
    const invalidJson = evaluateLeakScanResult({ code: 0, stdout: 'não-json' });
    assert.equal(invalidJson.status, 'failed');
    assert.match(invalidJson.reason, /JSON válido/);
  }

  // Encerramento de árvore de processo filho não deixa o processo pendurado.
  {
    await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* já encerrado */ }
        rejectPromise(new Error('processo filho não encerrou após terminateChildTree'));
      }, 5_000);
      child.once('error', (error) => {
        clearTimeout(timer);
        rejectPromise(error);
      });
      child.once('spawn', () => terminateChildTree(child));
      child.once('close', () => {
        clearTimeout(timer);
        resolvePromise();
      });
    });
  }

  console.log('test_nightly_run: ok');
} finally {
  rmSync(root, { recursive: true, force: true });
}
