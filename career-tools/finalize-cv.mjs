#!/usr/bin/env node
// [CT/GX] Fecha a Etapa 2 num CLI: check-facts -> render local -> leak-scan.
// Entrada: currículo .md + -o e --source/--facts opcionais.
// Saída: JSON enxuto de status/alertas, sem PII nem conteúdo renderizado.
// Fecha a Etapa 2 num CLI: check-facts -> render local -> leak-scan.
// Saída: JSON enxuto de status/alertas; nunca imprime o conteúdo renderizado nem PII.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const USAGE = 'Uso: node career-tools/finalize-cv.mjs <curriculo.md> -o <saida.local.md> [--source <cv.md>] [--facts <cv-facts.json>] [--force] [--strict]';

function parseArgs(argv) {
  const opts = { input: null, out: null, source: null, facts: null, force: false, strict: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '-o' || a === '--out' || a === '--source' || a === '--facts') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error(`faltou valor para ${a}`);
      const key = a === '-o' ? 'out' : a.replace(/^--/, '');
      if (opts[key]) throw new Error(`${a} repetido`);
      opts[key] = v;
    } else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a.startsWith('--source=')) opts.source = a.slice(9);
    else if (a.startsWith('--facts=')) opts.facts = a.slice(8);
    else if (a.startsWith('-')) throw new Error(`opção não reconhecida: ${a}`);
    else if (!opts.input) opts.input = a;
    else throw new Error('mais de um arquivo de entrada foi informado');
  }
  if (opts.help) return opts;
  if (!opts.input) throw new Error('informe o currículo de entrada (.md)');
  if (!opts.out) throw new Error('informe -o <saida.local.md>; o wrapper nunca imprime o currículo renderizado');
  return opts;
}

function runNode(script, args) {
  const r = spawnSync(process.execPath, [resolve(HERE, script), ...args], { encoding: 'utf8', cwd: process.cwd(), windowsHide: true });
  return {
    code: typeof r.status === 'number' ? r.status : 2,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
  };
}

function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function emit(payload, code) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exitCode = code;
}

// Orquestra os três passos e emite JSON enxuto sem PII.
function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (e) { emit({ status: 'error', step: 'args', message: e.message }, 2); return; }
  if (opts.help) { process.stdout.write(`${USAGE}\n`); return; }

  const inputAbs = resolve(process.cwd(), opts.input);
  if (!existsSync(inputAbs)) {
    emit({ status: 'error', step: 'args', message: 'arquivo de entrada não encontrado' }, 2);
    return;
  }
  const result = { status: 'pass', steps: {} };

  // 1. check-facts-ptbr
  const cfArgs = [opts.input, '--json'];
  if (opts.source) cfArgs.push('--source', opts.source);
  if (opts.facts) cfArgs.push('--facts', opts.facts);
  const cf = runNode('check-facts-ptbr.mjs', cfArgs);
  const cfJson = parseJson(cf.stdout);
  if (!cfJson) {
    result.status = 'error';
    result.steps.checkFacts = { status: 'error', exit: cf.code };
    emit(result, cf.code === 2 ? 2 : 1);
    return;
  }
  result.steps.checkFacts = {
    status: cfJson.verdict === 'pass' && cf.code === 0 ? 'pass' : 'fail',
    verdict: cfJson.verdict,
    checked: cfJson.checked,
    violations: cfJson.violations.map(({ kind, text }) => ({ kind, text })),
    warnings: cfJson.warnings.map(({ kind, text }) => ({ kind, text })),
  };
  if (cfJson.verdict !== 'pass' || cf.code !== 0) {
    result.status = 'fail';
    emit(result, cf.code === 2 ? 2 : 1);
    return;
  }

  // 2. render-cv-local (nunca --stdout; o arquivo privado é a única saída com PII)
  const renderArgs = [opts.input, '-o', opts.out];
  if (opts.force) renderArgs.push('--force');
  const rr = runNode('render-cv-local.mjs', renderArgs);
  if (rr.code !== 0) {
    result.status = 'fail';
    result.steps.render = { status: 'fail', exit: rr.code, message: rr.stderr.trim().split(/\r?\n/)[0].slice(0, 200) };
    emit(result, rr.code === 2 ? 2 : 1);
    return;
  }
  const outAbs = resolve(process.cwd(), opts.out);
  let bytes = 0;
  let placeholdersRemaining = 0;
  try {
    const rendered = readFileSync(outAbs, 'utf8');
    bytes = Buffer.byteLength(rendered, 'utf8');
    placeholdersRemaining = (rendered.match(/\{\{(?:TELEFONE|EMAIL)\}\}/g) || []).length;
  } catch { /* bytes=0 marks failure below */ }
  result.steps.render = {
    status: bytes > 0 && placeholdersRemaining === 0 ? 'pass' : 'fail',
    bytes,
    placeholdersRemaining,
  };
  if (result.steps.render.status !== 'pass') {
    result.status = 'fail';
    emit(result, 1);
    return;
  }

  // 3. leak-scan (arquivos ignorados pelo Git, como output/, viram renderedAlerts sem valores)
  const lsArgs = ['--json'];
  if (opts.strict) lsArgs.push('--strict');
  const ls = runNode('leak-scan.mjs', lsArgs);
  const lsJson = parseJson(ls.stdout);
  if (!lsJson) {
    result.status = 'error';
    result.steps.leakScan = { status: 'error', exit: ls.code };
    emit(result, ls.code === 2 ? 2 : 1);
    return;
  }
  const rel = relative(REPO_ROOT, outAbs).split('\\').join('/');
  const inRepo = Boolean(rel) && !rel.startsWith('..') && !rel.startsWith('/') && !/^[A-Za-z]:/.test(rel);
  const all = [...(lsJson.findings || []), ...(lsJson.ignoredFindings || [])];
  const renderedAlerts = inRepo
    ? all.filter((f) => f.path === rel).map(({ line, id, severity }) => ({ line, id, severity }))
    : [];
  const alerts = (lsJson.findings || [])
    .filter((f) => !String(f.path).startsWith('third_party/'))
    .map(({ path, line, id, severity }) => ({ path, line, id, severity }));
  result.steps.leakScan = {
    status: ls.code === 0 ? 'pass' : 'fail',
    summary: lsJson.summary,
    alerts,
    renderedAlerts,
  };
  if (ls.code !== 0) result.status = 'fail';
  emit(result, ls.code === 2 ? 2 : ls.code === 0 ? 0 : 1);
}

main();
