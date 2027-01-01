#!/usr/bin/env node
// [CT/GX] Runner noturno local restrito ao Nível 3 (allowlist, lock, timeouts, logs).
// Entrada: --dry-run/--run/--print-schedule e opções de tarefas.
// Saída: logs/resumos em career-data/runtime/ + JSON enxuto; nunca publica nem agenda.
// nightly-run.mjs — rotina noturna local, determinística e restrita ao Nível 3.
// Sem dependências externas. Este runner não candidata, publica, envia mensagens,
// altera config/contato/output nem registra tarefa no Agendador do Windows.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, win32 as win32Path } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { decide, NIGHTLY_ALLOWED_TASKS } from './autonomy-policy.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_REL = join('career-data', 'runtime');
// Nome do lock atômico que impede execuções simultâneas.
const LOCK_NAME = 'nightly.lock';

// Timeouts padrão: 2 min por tarefa e 15 min no total.
const DEFAULT_TASK_TIMEOUT_MS = 120_000;
const DEFAULT_GLOBAL_TIMEOUT_MS = 900_000;
const TASK_TIMEOUTS = Object.freeze({
  tests: 600_000,
  'leak-scan': 180_000,
  'runtime-summary': 30_000,
  'public-research-triage': 30_000,
});

// Agendamento apenas impresso/simulado; nunca registra no Agendador do Windows.
export const DEFAULT_SCHEDULE = Object.freeze({
  enabled: false,
  frequency: 'daily',
  at: '02:30',
  window: Object.freeze({ start: '02:00', end: '05:00' }),
  tasks: Object.freeze(['leak-scan', 'runtime-summary']),
  maxConcurrency: 1,
  taskTimeoutMs: 120_000,
  globalTimeoutMs: 900_000,
});

const VALID_STATUSES = new Set(['ok', 'blocked', 'failed', 'timeout', 'interrupted']);
const LOCK_MAX_AGE_MS = 6 * 60 * 60 * 1000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function displayRelativePath(target, root) {
  const rel = relative(root, target);
  if (!rel || rel.startsWith('..')) return target.split(/[\\/]/).pop() || '.';
  return rel.replaceAll('\\', '/');
}

// Redige caminhos e valores sensíveis antes de gravar logs/resumos.
export function redactForLog(value, repoRoot = REPO_ROOT, runtimeDir = '') {
  let text = value instanceof Error ? value.message : String(value ?? '');
  if (runtimeDir) {
    text = text.split(runtimeDir).join('<runtime>');
    text = text.split(runtimeDir.replaceAll('\\', '/')).join('<runtime>');
  }
  if (repoRoot) {
    text = text.split(repoRoot).join('<repo>');
    text = text.split(repoRoot.replaceAll('\\', '/')).join('<repo>');
  }
  text = text.replace(/file:\/\/\/[^\s)]+/gi, '[file-url]');
  text = text.replace(/(?<![A-Za-z])[A-Za-z]:[\\/][^\s:'")]+/g, '[path]');
  text = text.replace(/\\\\[^\s\\/]+[\\/][^\s]+/g, '[unc-path]');
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]');
  text = text.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]');
  text = text.replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b/g, '[telefone]');
  return text.slice(0, 800);
}

function markdownSafe(value) {
  return redactForLog(value).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function renameWithRetry(tmp, target) {
  const delays = [25, 50, 100, 200];
  let lastError = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      renameSync(tmp, target);
      return;
    } catch (error) {
      lastError = error;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code) || attempt === delays.length) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delays[attempt]);
    }
  }
  throw lastError;
}

export function writeJsonAtomic(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    renameWithRetry(tmp, filePath);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* arquivo temporário pode não existir */ }
    throw error;
  }
}

function appendJsonl(filePath, entry) {
  mkdirSync(dirname(filePath), { recursive: true });
  appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function acquireLock(runtimeDir, { now = new Date(), pid = process.pid } = {}) {
  mkdirSync(runtimeDir, { recursive: true });
  const lockPath = join(runtimeDir, LOCK_NAME);
  const lock = {
    pid,
    token: randomUUID(),
    startedAt: now.toISOString(),
    scope: 'anbu-nightly',
  };

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let fd;
    try {
      fd = openSync(lockPath, 'wx');
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      lastError = error;

      let existing = null;
      let readError = null;
      for (let readAttempt = 0; readAttempt < 3; readAttempt += 1) {
        try {
          existing = JSON.parse(readFileSync(lockPath, 'utf8'));
          readError = null;
          break;
        } catch (error) {
          readError = error;
          if (error?.code === 'ENOENT') break;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        }
      }
      if (readError?.code === 'ENOENT') continue;
      if (!isPlainObject(existing)) {
        const invalid = new Error('Lock inválido ou corrompido; remoção manual necessária.');
        invalid.code = 'LOCK_INVALID';
        throw invalid;
      }

      const startedMs = Date.parse(existing?.startedAt || '');
      const expired = Number.isFinite(startedMs) && (now.getTime() - startedMs) > LOCK_MAX_AGE_MS;
      if (!expired && isProcessAlive(existing?.pid)) {
        const active = new Error('Execução noturna já está ativa.');
        active.code = 'LOCK_ACTIVE';
        active.lockPid = existing.pid;
        throw active;
      }

      try {
        unlinkSync(lockPath);
      } catch (unlinkError) {
        if (unlinkError?.code !== 'ENOENT') throw unlinkError;
      }
      continue;
    }

    try {
      writeSync(fd, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    } catch (error) {
      try { closeSync(fd); } catch { /* descritor já fechado */ }
      try { unlinkSync(lockPath); } catch { /* melhor esforço */ }
      throw error;
    }
    closeSync(fd);
    return { ...lock, lockPath };
  }

  const contention = new Error('Não foi possível adquirir o lock após contenção simultânea.');
  contention.code = lastError?.code || 'LOCK_CONTENTION';
  throw contention;
}

export function releaseLock(lock) {
  if (!lock?.lockPath || !lock?.token) return;
  try {
    const current = JSON.parse(readFileSync(lock.lockPath, 'utf8'));
    if (current.token === lock.token) unlinkSync(lock.lockPath);
  } catch {
    // Lock pode ter sido removido por limpeza externa; nunca derruba o resumo.
  }
}

export function terminateChildTree(child) {
  if (!child || !Number.isInteger(child.pid)) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('error', () => {});
    } catch {
      // taskkill indisponível; tenta o encerramento direto abaixo.
    }
    try { child.kill('SIGTERM'); } catch { /* processo já encerrado */ }
    return;
  }
  try { child.kill('SIGTERM'); } catch { /* processo já encerrado */ }
}

function spawnCaptured(command, args, { cwd, env = process.env, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 2_000_000) stdout = stdout.slice(-2_000_000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 2_000_000) stderr = stderr.slice(-2_000_000);
    });

    signal?.addEventListener(
      'abort',
      () => {
        terminateChildTree(child);
      },
      { once: true },
    );

    child.on('error', reject);
    child.on('close', (code, childSignal) => {
      resolve({ code, signal: childSignal, stdout, stderr });
    });
  });
}

function taskTimeoutFor(task, options = {}) {
  if (Number.isFinite(options.timeoutMs) && options.timeoutMs > 0) return options.timeoutMs;
  if (Number.isFinite(options.taskTimeouts?.[task]) && options.taskTimeouts[task] > 0) {
    return options.taskTimeouts[task];
  }
  return TASK_TIMEOUTS[task] || DEFAULT_TASK_TIMEOUT_MS;
}

function executeTask(handler, context, timeoutMs, globalSignal) {
  const taskController = new AbortController();

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      globalSignal?.removeEventListener('abort', onGlobalAbort);
      fn(value);
    };

    const onGlobalAbort = () => {
      taskController.abort(globalSignal.reason);
      finish(reject, globalSignal.reason instanceof Error
        ? globalSignal.reason
        : new Error('execução global cancelada'));
    };

    const timer = setTimeout(() => {
      taskController.abort(new Error('timeout da tarefa'));
      const error = new Error(`Timeout da tarefa após ${timeoutMs}ms.`);
      error.code = 'TASK_TIMEOUT';
      finish(reject, error);
    }, timeoutMs);

    globalSignal?.addEventListener('abort', onGlobalAbort, { once: true });

    Promise.resolve()
      .then(() => handler({ ...context, signal: taskController.signal }))
      .then((result) => finish(resolve, result))
      .catch((error) => finish(reject, error));
  });
}

export function evaluateLeakScanResult(result) {
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return {
      status: 'failed',
      reason: 'leak-scan não retornou JSON válido.',
      metrics: { exitCode: result.code },
    };
  }

  const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
  const outsideThirdParty = findings.filter((finding) => {
    const file = String(finding?.path || '').replaceAll('\\', '/');
    return file && !file.startsWith('third_party/');
  }).length;

  const errors = Number(parsed.summary?.errors || 0);
  const ok = result.code === 0 && errors === 0 && outsideThirdParty === 0;
  let reason;
  if (errors > 0) reason = `leak-scan encontrou ${errors} erro(s).`;
  else if (outsideThirdParty > 0) reason = `leak-scan encontrou ${outsideThirdParty} achado(s) fora de third_party/.`;
  else if (result.code !== 0) reason = `leak-scan terminou com exit ${result.code}.`;

  return {
    status: ok ? 'ok' : 'failed',
    reason,
    metrics: {
      exitCode: result.code,
      summary: parsed.summary || null,
      outsideThirdParty,
    },
  };
}

async function runLeakScanTask(ctx) {
  const script = join(ctx.repoRoot, 'career-tools', 'leak-scan.mjs');
  const result = await spawnCaptured(
    process.execPath,
    [script, '--root', ctx.repoRoot, '--json'],
    { cwd: ctx.repoRoot, signal: ctx.signal },
  );
  return evaluateLeakScanResult(result);
}

async function runTestsTask(ctx) {
  const toolsDir = join(ctx.repoRoot, 'career-tools');
  const files = readdirSync(toolsDir)
    .filter((name) => /^test_.*\.mjs$/.test(name))
    .sort();

  const failures = [];
  let passed = 0;

  for (const file of files) {
    if (ctx.signal?.aborted) throw new Error('testes interrompidos pelo sinal global.');
    const testPath = join(toolsDir, file);
    const result = await spawnCaptured(process.execPath, [testPath], {
      cwd: ctx.repoRoot,
      signal: ctx.signal,
    });
    if (result.code === 0) {
      passed += 1;
    } else {
      failures.push({ file, exitCode: result.code });
    }
  }

  return {
    status: failures.length === 0 ? 'ok' : 'failed',
    reason: failures.length ? `${failures.length} suíte(s) falharam.` : undefined,
    metrics: { suites: files.length, passed, failed: failures.length, failures },
  };
}

export function writeRuntimeSummary(runtimeDir) {
  mkdirSync(runtimeDir, { recursive: true });
  const files = readdirSync(runtimeDir)
    .filter((name) => /^run-.*\.json$/.test(name))
    .sort();

  const statusCounts = {};
  const taskCounts = {};
  let runs = 0;

  for (const file of files) {
    try {
      const run = JSON.parse(readFileSync(join(runtimeDir, file), 'utf8'));
      runs += 1;
      statusCounts[run.status] = (statusCounts[run.status] || 0) + 1;
      for (const task of run.tasks || []) {
        taskCounts[task.task] = taskCounts[task.task] || { ok: 0, blocked: 0, failed: 0, timeout: 0, interrupted: 0 };
        const bucket = VALID_STATUSES.has(task.status) ? task.status : 'failed';
        taskCounts[task.task][bucket] += 1;
      }
    } catch {
      // Ignora run JSON parcial/corrompido no agregado.
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    runs,
    statusCounts,
    taskCounts,
    note: 'Resumo local sem PII; logs completos permanecem no diretório runtime ignorado pelo Git.',
  };

  writeJsonAtomic(join(runtimeDir, 'runtime-summary.json'), summary);
  const markdown = [
    '# Resumo da execução noturna',
    '',
    `- Execuções agregadas: ${runs}`,
    `- Status: ${Object.entries(statusCounts).map(([k, v]) => `${markdownSafe(k)}=${Number(v) || 0}`).join(', ') || 'nenhum'}`,
    '',
    '## Tarefas',
    ...Object.entries(taskCounts).map(([task, counts]) =>
      `- ${markdownSafe(task)}: ok=${counts.ok || 0}, blocked=${counts.blocked || 0}, failed=${counts.failed || 0}, timeout=${counts.timeout || 0}, interrupted=${counts.interrupted || 0}`),
    '',
  ].join('\n');
  writeFileSync(join(runtimeDir, 'runtime-summary.md'), markdown, 'utf8');
  return summary;
}

function runRuntimeSummaryTask(ctx) {
  const summary = writeRuntimeSummary(ctx.runtimeDir);
  return { status: 'ok', metrics: { runs: summary.runs, statusCounts: summary.statusCounts } };
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSensitiveResearchFile(name) {
  const lower = String(name || '').toLowerCase();
  return lower.startsWith('.env')
    || lower === 'config.local.json'
    || lower === 'contato.local.json'
    || lower.includes('.local.')
    || lower.includes('secret')
    || lower.includes('token')
    || lower.includes('credential')
    || lower.includes('cookie');
}

function runResearchTriageTask(ctx) {
  const researchDir = ctx.researchDir || join(ctx.runtimeDir, 'research-inbox');
  if (!existsSync(researchDir)) {
    return {
      status: 'ok',
      outcome: 'deferred',
      reason: 'Nenhuma entrada pública local autorizada; rede e candidatura continuam desabilitadas.',
      metrics: { entries: 0, deferred: 1 },
    };
  }

  const files = readdirSync(researchDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !isSensitiveResearchFile(entry.name))
    .map((entry) => entry.name)
    .sort();
  const entries = [];
  const invalid = [];

  for (const file of files) {
    try {
      const parsed = JSON.parse(readFileSync(join(researchDir, file), 'utf8'));
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : [parsed];
      for (const item of list) {
        if (!isPlainObject(item) || !isHttpUrl(item.url)) {
          invalid.push({ file, reason: 'entrada sem URL http(s) válida' });
          continue;
        }
        entries.push({
          sourceId: typeof item.sourceId === 'string' ? item.sourceId.slice(0, 120) : null,
          host: new URL(item.url).hostname,
          url: item.url,
          title: typeof item.title === 'string' ? item.title.slice(0, 200) : null,
          hasPublicText: Boolean(item.textFile),
        });
      }
    } catch (error) {
      invalid.push({ file, reason: redactForLog(error, ctx.repoRoot, ctx.runtimeDir) });
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    runId: ctx.runId,
    mode: 'local-public-intake-only',
    network: 'disabled',
    applications: 'disabled',
    entries,
    invalidCount: invalid.length,
    invalid,
    nextStep: 'Revisão humana, posting-guard, commute e Top 3–5 antes de qualquer candidatura.',
  };
  writeJsonAtomic(join(ctx.runtimeDir, `research-triage-${ctx.runId}.json`), report);

  return {
    status: invalid.length ? 'failed' : 'ok',
    reason: invalid.length ? `${invalid.length} entrada(s) inválida(s).` : undefined,
    metrics: { entries: entries.length, invalid: invalid.length, deferredToHuman: entries.length },
  };
}

export const DEFAULT_TASK_HANDLERS = Object.freeze({
  'leak-scan': runLeakScanTask,
  tests: runTestsTask,
  'runtime-summary': runRuntimeSummaryTask,
  'public-research-triage': runResearchTriageTask,
});

function mergeSchedule(base, custom) {
  if (!isPlainObject(custom)) return { ...base };
  const merged = {
    ...base,
    ...custom,
    window: { ...base.window, ...(isPlainObject(custom.window) ? custom.window : {}) },
    tasks: Array.isArray(custom.tasks) ? custom.tasks.filter((t) => NIGHTLY_ALLOWED_TASKS.includes(t)) : base.tasks,
  };
  if (!Array.isArray(merged.tasks) || merged.tasks.length === 0) merged.tasks = [...base.tasks];
  return merged;
}

export function parseScheduleConfig(text) {
  const parsed = JSON.parse(text);
  if (!isPlainObject(parsed)) throw new Error('schedule config deve ser um objeto JSON.');
  return mergeSchedule(DEFAULT_SCHEDULE, parsed);
}

export function buildSchedulePlan(custom = {}) {
  return mergeSchedule(DEFAULT_SCHEDULE, custom);
}

const platformPathApi = { isAbsolute, join, relative, resolve };

export function isPathInsideHome(target, home, pathApi = platformPathApi) {
  const rel = pathApi.relative(pathApi.resolve(home), pathApi.resolve(target));
  const normalized = rel.replace(/\\/g, '/');
  return normalized !== ''
    && !pathApi.isAbsolute(rel)
    && normalized !== '..'
    && !normalized.startsWith('../');
}

export function scheduleScriptToken({ home = homedir(), repoRoot = REPO_ROOT, pathApi = win32Path } = {}) {
  if (isPathInsideHome(repoRoot, home, pathApi)) {
    const rel = pathApi.relative(pathApi.resolve(home), pathApi.resolve(repoRoot)).replace(/\\/g, '/');
    return pathApi.join('%USERPROFILE%', ...rel.split('/'), 'career-tools', 'nightly-run.mjs');
  }
  return pathApi.join('<repo>', 'career-tools', 'nightly-run.mjs');
}

export function renderScheduleCommand(schedule = DEFAULT_SCHEDULE, options = {}) {
  const script = options.scriptToken || scheduleScriptToken(options);
  const tasks = schedule.tasks.map((task) => `--task ${task}`).join(' ');
  const frequency = schedule.frequency === 'weekly' ? 'WEEKLY' : 'DAILY';
  return `schtasks /Create /TN "AnbuOpsNightly" /TR "node \\"${script}\\" --run ${tasks}" /SC ${frequency} /ST ${schedule.at} /F`;
}

function installProcessSignals(controller) {
  const onInt = () => controller.abort(new Error('SIGINT'));
  const onTerm = () => controller.abort(new Error('SIGTERM'));
  process.once('SIGINT', onInt);
  process.once('SIGTERM', onTerm);
  return () => {
    process.removeListener('SIGINT', onInt);
    process.removeListener('SIGTERM', onTerm);
  };
}

export const CONFIG_REQUIRED_KEYS = Object.freeze([
  'formatura',
  'turno',
  'carga_diaria',
  'inglês',
  'senioridades',
  'prioridades_areas',
]);

function hasConfigValue(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

// Reporta apenas nomes de chaves críticas ausentes; nunca lê nem expõe valores.
export function collectMissingConfigKeys(repoRoot = REPO_ROOT) {
  let config = {};
  try {
    const parsed = JSON.parse(readFileSync(join(repoRoot, 'config.local.json'), 'utf8'));
    if (isPlainObject(parsed)) config = parsed;
  } catch {
    // Config ausente ou inválido: todas as chaves críticas ficam pendentes.
  }
  return CONFIG_REQUIRED_KEYS.filter((key) => {
    if (key === 'inglês' && hasConfigValue(config.ingles)) return false;
    return !hasConfigValue(config[key]);
  });
}

const EXIT_CODE_FOR_STATUS = Object.freeze({
  ok: 0,
  blocked: 2,
  failed: 1,
  timeout: 1,
  interrupted: 130,
});

function worstExit(currentCode, nextStatus) {
  const nextCode = EXIT_CODE_FOR_STATUS[nextStatus] ?? 1;
  return Math.max(Number(currentCode) || 0, nextCode);
}

export async function runNightly(options = {}) {
  const repoRoot = resolve(options.repoRoot || REPO_ROOT);
  const runtimeDir = resolve(options.runtimeDir || join(repoRoot, RUNTIME_REL));
  const execute = options.run === true || options.execute === true;
  const dryRun = options.dryRun === true || !execute;
  const registry = options.registry || DEFAULT_TASK_HANDLERS;
  const now = options.now instanceof Date ? options.now : new Date();

  let tasks = Array.isArray(options.tasks) ? options.tasks.filter(Boolean).map(String) : [];
  if (options.all === true) tasks = [...NIGHTLY_ALLOWED_TASKS];
  if (tasks.length === 0) tasks = [...DEFAULT_SCHEDULE.tasks];
  tasks = [...new Set(tasks)];

  const missingConfigKeys = Array.isArray(options.missingConfigKeys)
    ? options.missingConfigKeys.map(String)
    : collectMissingConfigKeys(repoRoot);
  const taskTimeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : null;
  const globalTimeoutMs = Number(options.globalTimeoutMs) > 0
    ? Number(options.globalTimeoutMs)
    : DEFAULT_GLOBAL_TIMEOUT_MS;

  const plan = tasks.map((task) => ({
    task,
    policy: decide(3, 'nightly.task', { task, nightlyTask: true }),
    hasHandler: Boolean(registry[task]),
  }));

  if (dryRun) {
    return {
      ok: true,
      exitCode: 0,
      dryRun: true,
      runtime: displayRelativePath(runtimeDir, repoRoot),
      schedule: buildSchedulePlan(options.schedule),
      tasks: plan,
      missingConfigKeys,
    };
  }

  mkdirSync(runtimeDir, { recursive: true });

  let lock;
  try {
    lock = acquireLock(runtimeDir, { now });
  } catch (error) {
    return {
      ok: false,
      exitCode: error?.code === 'LOCK_ACTIVE' ? 3 : 4,
      status: 'blocked',
      reason: redactForLog(error, repoRoot, runtimeDir),
      lockPid: error?.lockPid || null,
      runtime: displayRelativePath(runtimeDir, repoRoot),
    };
  }

  const runId = `run-${now.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  const eventsPath = join(runtimeDir, `events-${runId}.jsonl`);
  const globalEventsPath = join(runtimeDir, 'nightly.jsonl');
  const runPath = join(runtimeDir, `${runId}.json`);
  const events = [];

  const globalController = new AbortController();
  const removeSignals = options.handleSignals === true
    ? installProcessSignals(globalController)
    : () => {};

  if (options.signal) {
    if (options.signal.aborted) globalController.abort(new Error('external-abort'));
    else options.signal.addEventListener('abort', () => globalController.abort(new Error('external-abort')), { once: true });
  }

  const globalTimer = setTimeout(() => {
    globalController.abort(new Error('global-timeout'));
  }, globalTimeoutMs);
  globalTimer.unref?.();

  let status = 'ok';
  let exitCode = 0;
  let stopReason = null;

  const record = (event) => {
    events.push(event);
    appendJsonl(eventsPath, event);
    appendJsonl(globalEventsPath, event);
  };

  try {
    for (const task of tasks) {
      if (globalController.signal.aborted) {
        stopReason = globalController.signal.reason?.message || 'global-abort';
        status = stopReason === 'SIGINT' || stopReason === 'SIGTERM' ? 'interrupted' : 'timeout';
        exitCode = stopReason === 'SIGINT' ? 130 : stopReason === 'SIGTERM' ? 143 : 1;
        record({ runId, task, at: new Date().toISOString(), status, reason: stopReason, durationMs: 0 });
        break;
      }

      const started = Date.now();
      const base = { runId, task, startedAt: new Date().toISOString() };
      const policy = decide(3, 'nightly.task', { task, nightlyTask: true });

      if (policy.decision === 'deny' || !registry[task]) {
        const reason = policy.decision === 'deny'
          ? policy.reason
          : `Tarefa sem handler registrado: ${task}`;
        const event = { ...base, finishedAt: new Date().toISOString(), durationMs: Date.now() - started, status: 'blocked', reason };
        record(event);
        status = 'blocked';
        exitCode = worstExit(exitCode, 'blocked');
        continue;
      }

      const context = {
        repoRoot,
        runtimeDir,
        researchDir: options.researchDir ? resolve(options.researchDir) : undefined,
        runId,
        now,
      };

      try {
        const result = await executeTask(
          registry[task],
          context,
          taskTimeoutFor(task, { timeoutMs: taskTimeoutMs }),
          globalController.signal,
        );
        const taskStatus = VALID_STATUSES.has(result?.status) ? result.status : 'ok';
        const event = {
          ...base,
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          status: taskStatus,
          reason: result?.reason ? redactForLog(result.reason, repoRoot, runtimeDir) : undefined,
          metrics: result?.metrics || {},
        };
        record(event);
        if (taskStatus !== 'ok') {
          status = taskStatus === 'interrupted' ? 'interrupted' : taskStatus === 'timeout' ? 'timeout' : 'failed';
          exitCode = worstExit(exitCode, taskStatus);
        }
      } catch (error) {
        const globalAborted = globalController.signal.aborted;
        const reasonMessage = error?.message || String(error);
        let taskStatus = 'failed';
        if (globalAborted) {
          const globalReason = globalController.signal.reason?.message || reasonMessage;
          if (globalReason === 'SIGINT' || globalReason === 'SIGTERM' || globalReason === 'external-abort') {
            taskStatus = 'interrupted';
            stopReason = globalReason;
            exitCode = globalReason === 'SIGINT' ? 130 : globalReason === 'SIGTERM' ? 143 : 130;
          } else {
            taskStatus = 'timeout';
            stopReason = globalReason;
            exitCode = 1;
          }
          status = taskStatus;
        } else if (error?.code === 'TASK_TIMEOUT') {
          taskStatus = 'timeout';
          status = 'timeout';
          exitCode = 1;
        } else {
          status = 'failed';
          exitCode = worstExit(exitCode, 'failed');
        }

        record({
          ...base,
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          status: taskStatus,
          reason: redactForLog(error, repoRoot, runtimeDir),
        });

        if (globalAborted) break;
      }
    }
  } finally {
    clearTimeout(globalTimer);
    removeSignals();

    const finishedAt = new Date().toISOString();
    const summary = {
      runId,
      status,
      exitCode,
      startedAt: now.toISOString(),
      finishedAt,
      runtime: displayRelativePath(runtimeDir, repoRoot),
      tasks: events,
      blockedOrDeferred: events
        .filter((event) => event.status === 'blocked' || event.metrics?.deferred)
        .map((event) => ({ task: event.task, status: event.status, reason: event.reason || event.metrics?.reason || null })),
      humanDecisions: [
        'Nenhuma candidatura, publicação ou mensagem é enviada pelo runner.',
        'Pesquisa pública local exige revisão humana, posting-guard, commute e Top 3–5.',
      ],
      missingConfigKeys,
    };

    try {
      writeJsonAtomic(runPath, summary);
      writeJsonAtomic(join(runtimeDir, 'latest-summary.json'), summary);
      const markdown = [
        `# Nightly ${runId}`,
        '',
        `- Status: ${status}`,
        `- Exit code: ${exitCode}`,
        `- Início: ${summary.startedAt}`,
        `- Fim: ${finishedAt}`,
        '',
        '## Tarefas',
        ...events.map((event) => `- ${markdownSafe(event.task)}: ${event.status} (${event.durationMs}ms)${event.reason ? ` — ${markdownSafe(event.reason)}` : ''}`),
        '',
        '## Decisão humana',
        ...summary.humanDecisions.map((line) => `- ${line}`),
        '',
      ].join('\n');
      writeFileSync(join(runtimeDir, 'latest-summary.md'), markdown, 'utf8');
    } catch (error) {
      // Última tentativa: não mascarar o status original.
      process.stderr.write(`nightly-run: falha ao gravar resumo: ${redactForLog(error, repoRoot, runtimeDir)}\n`);
    } finally {
      releaseLock(lock);
    }
  }

  return {
    ok: exitCode === 0,
    exitCode,
    status,
    runId,
    runtime: displayRelativePath(runtimeDir, repoRoot),
    events,
  };
}

const USAGE = `nightly-run.mjs — rotina noturna local restrita (Nível 3)

Uso:
  node career-tools/nightly-run.mjs --dry-run [--task nome] [--all]
  node career-tools/nightly-run.mjs --run [--task nome] [--all] [--runtime-dir DIR]
  node career-tools/nightly-run.mjs --print-schedule [--schedule-config FILE]

Opções:
  --task <nome>          Tarefa allowlistada (repetível): ${NIGHTLY_ALLOWED_TASKS.join(', ')}
  --all                  Seleciona todas as tarefas allowlistadas
  --run                  Executa de verdade; sem esta flag o modo é dry-run
  --dry-run              Simula sem lock, logs ou efeitos
  --runtime-dir <dir>    Diretório runtime (padrão: career-data/runtime)
  --research-dir <dir>   Caixa de entrada local de pesquisa pública
  --timeout-ms <n>       Timeout por tarefa
  --global-timeout-ms <n> Timeout global da execução
  --schedule-config <f>  JSON opcional de horário/frequência (padrão desabilitado)
  --print-schedule        Imprime plano e comando schtasks sem registrar nada
  --json                 Saída JSON
  --help, -h             Esta ajuda

Tarefas proibidas por design: candidatura, publicação, mensagem, alteração de
config/contato/output, comando arbitrário e registro real no Agendador.`;

function parseCliArgs(argv) {
  const args = { tasks: [], run: false, dryRun: false, all: false, json: false, help: false, printSchedule: false };
  const takeValue = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Flag ${flag} exige valor.`);
    return value;
  };
  const takePositiveNumber = (raw, flag) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`Flag ${flag} exige número positivo.`);
    return value;
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--run') args.run = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--all') args.all = true;
    else if (arg === '--print-schedule') args.printSchedule = true;
    else if (arg === '--task') { args.tasks.push(takeValue(i, arg)); i += 1; }
    else if (arg.startsWith('--task=')) args.tasks.push(arg.slice('--task='.length));
    else if (arg === '--runtime-dir') { args.runtimeDir = takeValue(i, arg); i += 1; }
    else if (arg.startsWith('--runtime-dir=')) args.runtimeDir = arg.slice('--runtime-dir='.length);
    else if (arg === '--research-dir') { args.researchDir = takeValue(i, arg); i += 1; }
    else if (arg.startsWith('--research-dir=')) args.researchDir = arg.slice('--research-dir='.length);
    else if (arg === '--timeout-ms') { args.timeoutMs = takePositiveNumber(takeValue(i, arg), arg); i += 1; }
    else if (arg.startsWith('--timeout-ms=')) args.timeoutMs = takePositiveNumber(arg.slice('--timeout-ms='.length), '--timeout-ms');
    else if (arg === '--global-timeout-ms') { args.globalTimeoutMs = takePositiveNumber(takeValue(i, arg), arg); i += 1; }
    else if (arg.startsWith('--global-timeout-ms=')) args.globalTimeoutMs = takePositiveNumber(arg.slice('--global-timeout-ms='.length), '--global-timeout-ms');
    else if (arg === '--schedule-config') { args.scheduleConfig = takeValue(i, arg); i += 1; }
    else if (arg.startsWith('--schedule-config=')) args.scheduleConfig = arg.slice('--schedule-config='.length);
    else throw new Error(`Flag desconhecida: ${arg}`);
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseCliArgs(process.argv);
  } catch (error) {
    process.stderr.write(`nightly-run: ${error.message}\n\n${USAGE}\n`);
    process.exitCode = 2;
    return;
  }

  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  if (args.printSchedule) {
    let schedule = buildSchedulePlan();
    if (args.scheduleConfig) {
      try {
        schedule = parseScheduleConfig(readFileSync(resolve(args.scheduleConfig), 'utf8'));
      } catch (error) {
        process.stderr.write(`nightly-run: schedule inválido: ${error.message}\n`);
        process.exitCode = 2;
        return;
      }
    }
    const output = {
      registered: false,
      warning: 'Nenhuma tarefa foi registrada no Agendador do Windows.',
      ...schedule,
      command: renderScheduleCommand(schedule),
    };
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return;
  }

  const result = await runNightly({ ...args, handleSignals: true });
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const statusLabel = result.dryRun ? 'dry-run' : result.status;
    process.stdout.write(`nightly-run: status=${statusLabel} exit=${result.exitCode} run=${result.runId || 'dry-run'} runtime=${result.runtime}\n`);
    for (const event of result.events || []) {
      process.stdout.write(`- ${markdownSafe(event.task)}: ${event.status} (${event.durationMs}ms)${event.reason ? ` — ${markdownSafe(event.reason)}` : ''}\n`);
    }
    if (result.dryRun) {
      process.stdout.write('Modo dry-run: nenhuma tarefa foi executada. Use --run para execução local.\n');
    }
  }
  process.exitCode = result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`nightly-run: falha inesperada: ${redactForLog(error)}\n`);
    process.exitCode = 1;
  });
}
