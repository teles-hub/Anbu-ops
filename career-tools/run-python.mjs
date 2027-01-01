#!/usr/bin/env node
// [CT/GX] Localiza Python real e executa scripts com UTF-8 forçado, sem shell.
// Entrada: ANBU_PYTHON ou config.local.json ("python") + argumentos do script.
// Saída: código do filho ou exit 2 fail-closed; nunca usa o python do PATH.
// Roda Python REAL: env ANBU_PYTHON (caminho ou comando) OU config.local.json (chave "python").
// Aceita comando composto simples como `py -3` e caminho entre aspas; nunca usa shell.
// Nunca faz fallback para `python` do PATH: sem configuração, erro fail-closed (exit 2).
// Uso: node career-tools/run-python.mjs <script.py|-c|-m> [args...]
// Exit: código do filho; 2 para erro de config/uso.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_CONFIG = process.env.ANBU_CONFIG || resolve(REPO_ROOT, 'config.local.json');
// Stub da Microsoft Store não é Python real: rejeitado na resolução.
const STORE_STUB_RE = /[\\/]Microsoft[\\/]WindowsApps[\\/]python.*\.exe$/i;

function bad(msg) {
  const e = new Error(msg);
  e.code = 'ECONFIG';
  throw e;
}

export function buildPythonEnv(baseEnv = process.env) {
  return { ...baseEnv, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
}

// Parser mínimo de linha de comando, sem shell: preserva caminhos com espaço e
// argumentos como `-3`, mas não interpreta operadores, pipes ou variáveis.
// Parser sem shell: aceita comando composto (ex.: py -3) ou caminho entre aspas.
export function parsePythonCommand(value) {
  const raw = String(value ?? '').trim();
  if (!raw) bad('comando Python vazio.');

  const tokens = [];
  let current = '';
  let quote = null;
  let hasToken = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && quote === '"' && raw[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch)) {
      if (current || hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
    } else {
      current += ch;
      hasToken = true;
    }
  }

  if (quote) bad('comando Python com aspas não fechadas.');
  if (current || hasToken) tokens.push(current);
  if (!tokens.length) bad('comando Python inválido.');
  return { command: tokens[0], prefixArgs: tokens.slice(1) };
}

// Valida execução real: stub da Store e comandos inexistentes falham aqui, não só por regex/existsSync.
function verifyPythonCommand(parsed, label) {
  const p = parsed.command;
  if (STORE_STUB_RE.test(p)) bad(`${label} aponta para o stub da Microsoft Store: ${p}`);
  if (isAbsolute(p) || p.includes('\\') || p.includes('/')) {
    if (!existsSync(p) || !statSync(p).isFile()) bad(`${label} não existe: ${p}`);
  }
  const probe = spawnSync(p, [...parsed.prefixArgs, '-c', 'import sys; print("Python " + str(sys.version_info[0]) + "." + str(sys.version_info[1]))'], {
    encoding: 'utf8',
    env: buildPythonEnv(),
  });
  if (probe.error || probe.status !== 0 || !/^Python 3\./.test((probe.stdout || '').trim())) {
    bad(`${label} não é um Python 3 executável válido: ${p}${parsed.prefixArgs.length ? ` ${parsed.prefixArgs.join(' ')}` : ''}`);
  }
  return parsed;
}

function verifyPythonExecutable(value, label) {
  return verifyPythonCommand(parsePythonCommand(value), label);
}

// Ordem: ANBU_PYTHON -> config.local.json ("python"); sem fallback para o PATH.
export function resolvePython(configPath = DEFAULT_CONFIG, { ignoreEnv = false } = {}) {
  const envPy = ignoreEnv ? '' : process.env.ANBU_PYTHON;
  if (envPy && envPy.trim()) return verifyPythonExecutable(envPy.trim(), 'ANBU_PYTHON');
  if (!existsSync(configPath)) bad(`config não encontrado: ${configPath}. Rode "node career-tools/setup.mjs" ou exporte ANBU_PYTHON.`);
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (e) {
    bad(`config inválido (${configPath}): ${e.message}`);
  }
  const p = cfg && typeof cfg.python === 'string' ? cfg.python.trim() : '';
  if (!p) bad('config.local.json sem chave "python". Rode "node career-tools/setup.mjs" ou exporte ANBU_PYTHON.');
  return verifyPythonExecutable(p, 'python configurado');
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isMain()) {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === '--help' || args[0] === '-h') {
    console.error('Uso: node career-tools/run-python.mjs <script.py|-c|-m> [args...]');
    process.exit(2);
  }
  const first = args[0];
  if (first !== '-c' && first !== '-m' && !existsSync(resolve(first))) {
    console.error(`run-python: arquivo/script não encontrado: ${first}`);
    process.exit(2);
  }
  if ((first === '-c' || first === '-m') && args.length < 2) {
    console.error(`run-python: falta o argumento de ${first}`);
    process.exit(2);
  }
  let python;
  try {
    python = resolvePython();
  } catch (e) {
    console.error(`run-python: ${e.message}`);
    process.exit(2);
  }
  const r = spawnSync(python.command, [...python.prefixArgs, ...args], { stdio: 'inherit', env: buildPythonEnv() });
  if (r.error) {
    console.error(`run-python: ${r.error.message}`);
    process.exit(2);
  }
  process.exit(typeof r.status === 'number' ? r.status : 1);
}
