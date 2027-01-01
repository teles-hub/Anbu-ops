#!/usr/bin/env node
// [CT/GX] Onboarding local: coleta contato sem eco em TTY e grava config/contato fora do Git.
// Entrada: perguntas interativas no terminal (readHidden/mergeConfig).
// Saída: config.local.json e career-data/contato.local.json (ignorados pelo Git).
// Anbu-ops setup — sensitive contact fields are read without terminal echo.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const CONFIG_PATH = join(REPO_ROOT, 'config.local.json');
const CONTACT_DIR = join(REPO_ROOT, 'career-data');
const CONTACT_PATH = join(CONTACT_DIR, 'contato.local.json');
const NIVEIS = ['uso bem', 'básico', 'estudando'];

function isStoreStub(candidate) {
  return /microsoft[\\/]windowsapps/i.test(candidate);
}
function tryPython(candidate) {
  if (!candidate || isStoreStub(candidate)) return null;
  const result = spawnSync(candidate, ['-c', 'print(1)'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  return result.status === 0 ? candidate : null;
}
function probePython() {
  const candidates = [process.env.ANBU_PYTHON, 'python3', 'python',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Python', 'bin', 'python.exe') : null].filter(Boolean);
  for (const candidate of candidates) {
    const found = tryPython(candidate);
    if (found) return found;
  }
  return null;
}
async function ask(rl, question, { fallback = '' } = {}) {
  const suffix = fallback ? ` [${fallback}]` : '';
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  return answer || fallback;
}
function parsePrefixes(value) {
  return value.split(/[,\s;]+/).map((item) => item.replace(/\D/g, '').slice(0, 3)).filter((item) => item.length === 3);
}
function parseLimited(value) {
  return value.split(/[,\s;]+/).map((item) => item.trim()).filter(Boolean).map((item) => {
    const [prefix, maximum] = item.split(':');
    const days = Number.parseInt(maximum, 10);
    return { prefixo: (prefix || '').replace(/\D/g, '').slice(0, 3), max_dias: Number.isInteger(days) && days > 0 ? days : 2 };
  }).filter((item) => item.prefixo.length === 3);
}
function parseList(value) { return value.split(/[,;]+/).map((item) => item.trim()).filter(Boolean); }

// Entrada oculta só em TTY; sem TTY retorna null e não coleta contato.
export async function readHidden(question) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    process.stdout.write('Entrada segura de contato exige um terminal interativo. Contato não coletado.\n');
    return null;
  }
  return new Promise((resolvePromise, rejectPromise) => {
    let value = '';
    let finished = false;
    const wasRaw = Boolean(input.isRaw);
    const decoder = new TextDecoder('utf-8');
    const terminalState = process.platform === 'win32' ? null : spawnSync('stty', ['-g'], {
      encoding: 'utf8', stdio: ['inherit', 'pipe', 'ignore'], timeout: 2000,
    });
    const restoreTerminal = terminalState && terminalState.status === 0 ? terminalState.stdout.trim() : null;
    const finish = (error = null) => {
      if (finished) return;
      finished = true;
      input.removeListener('data', onData);
      try { input.setRawMode(wasRaw); } catch { /* best-effort restore */ }
      if (restoreTerminal) {
        spawnSync('stty', [restoreTerminal], { stdio: ['inherit', 'ignore', 'ignore'], timeout: 2000 });
      }
      input.pause();
      process.stdout.write('\n');
      if (error) rejectPromise(error); else resolvePromise(value.trim());
    };
    const onData = (chunk) => {
      const text = decoder.decode(chunk, { stream: true });
      for (const char of text) {
        if (char === '\u0003') { finish(new Error('Operação cancelada pelo usuário.')); return; }
        if (char === '\r' || char === '\n') { finish(); return; }
        if (char === '\u0004') { finish(); return; }
        if (char === '\u007f' || char === '\b') {
          const points = Array.from(value);
          points.pop();
          value = points.join('');
          continue;
        }
        if (char >= ' ' && char !== '\u007f') value += char;
      }
    };
    try {
      input.setRawMode(true);
      if (process.platform !== 'win32' && restoreTerminal) {
        const echoOff = spawnSync('stty', ['-echo'], { stdio: ['inherit', 'ignore', 'ignore'], timeout: 2000 });
        if (echoOff.status !== 0) throw new Error('terminal echo mode could not be disabled');
      }
      process.stdout.write(`${question}: `);
      input.on('data', onData);
      input.resume();
    } catch {
      finish(new Error('Não foi possível ativar a entrada oculta no terminal.'));
    }
  });
}
// Validação mínima de telefone e e-mail antes de gravar contato fora do Git.
function validateContact(phone, email) {
  const phoneDigits = phone.replace(/\D/g, '');
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  return phoneDigits.length >= 8 && phoneDigits.length <= 15 && emailPattern.test(email) && email.length <= 254;
}
async function askContact(rl) {
  if (existsSync(CONTACT_PATH)) {
    const overwrite = (await ask(rl, 'Já existe um contato local. Substituir? (s/N)')).toLowerCase();
    if (!['s', 'sim'].includes(overwrite)) {
      process.stdout.write('Contato existente preservado.\n');
      return null;
    }
  }
  // readline must be closed before switching stdin to raw mode.
  rl.close();
  process.stdout.write('\nContato: os caracteres digitados não serão exibidos.\n');
  const telefone = await readHidden('Telefone');
  if (telefone === null || !telefone) {
    process.stdout.write('Contato não coletado; nenhum arquivo de contato foi alterado.\n');
    return null;
  }
  const email = await readHidden('E-mail');
  if (email === null || !email || !validateContact(telefone, email)) {
    process.stdout.write('Contato inválido ou incompleto; nenhum arquivo de contato foi alterado.\n');
    return null;
  }
  return { telefone, email };
}
function writeJsonAtomically(path, value, { privateFile = false } = {}) {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: privateFile ? 0o700 : 0o755 });
  // A temporary file must remain covered by the *.local.json ignore rule even
  // if the process is interrupted before the atomic rename.
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}.local.json`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: 'utf8', mode: privateFile ? 0o600 : 0o644, flag: 'wx',
    });
    renameSync(temporary, path);
  } catch (error) {
    try { if (existsSync(temporary)) unlinkSync(temporary); } catch { /* cleanup best effort */ }
    throw error;
  }
}
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeMergeKey(key) {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function mergeHorarios(oldHorarios, nextHorarios) {
  const oldValue = isPlainObject(oldHorarios) ? oldHorarios : {};
  const nextValue = isPlainObject(nextHorarios) ? nextHorarios : {};
  const merged = {};
  for (const [key, value] of Object.entries(oldValue)) {
    if (safeMergeKey(key)) merged[key] = value;
  }
  for (const [key, value] of Object.entries(nextValue)) {
    if (safeMergeKey(key)) merged[key] = value;
  }
  return merged;
}

function mergeTrajeto(oldTrajeto, nextTrajeto) {
  const oldValue = isPlainObject(oldTrajeto) ? oldTrajeto : {};
  const nextValue = isPlainObject(nextTrajeto) ? nextTrajeto : {};
  const merged = {};

  for (const [key, value] of Object.entries(oldValue)) {
    if (safeMergeKey(key)) merged[key] = value;
  }
  for (const [key, value] of Object.entries(nextValue)) {
    if (!safeMergeKey(key)) continue;
    if (key === 'horarios') {
      if (isPlainObject(value)) {
        merged.horarios = mergeHorarios(merged.horarios, value);
      } else if (value === null && isPlainObject(merged.horarios)) {
        // Merge padrão não apaga horários existentes com null acidental; reset total substitui o arquivo.
        continue;
      } else {
        merged.horarios = value;
      }
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

// Mescla a configuração existente com os novos valores coletados.
export function mergeConfig(existing, next) {
  const oldRoot = isPlainObject(existing) ? existing : {};
  const nextRoot = isPlainObject(next) ? next : {};
  const merged = {};

  for (const [key, value] of Object.entries(oldRoot)) {
    if (safeMergeKey(key) && key !== 'trajeto') merged[key] = value;
  }
  for (const [key, value] of Object.entries(nextRoot)) {
    if (safeMergeKey(key) && key !== 'trajeto') merged[key] = value;
  }
  merged.trajeto = mergeTrajeto(oldRoot.trajeto, nextRoot.trajeto);
  return merged;
}

function writeConfig(python, pdfEngine, city, state, targetRole, commute, technologies, { reset = false } = {}) {
  const config = { cidade: city, uf: state.toUpperCase().slice(0, 2), cargo_alvo: targetRole,
    tecnologias: technologies, trajeto: commute, pdf_engine: pdfEngine };
  if (python) config.python = python;

  let finalConfig = config;
  if (!reset && existsSync(CONFIG_PATH)) {
    const existing = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    finalConfig = mergeConfig(existing, config);
  }
  writeJsonAtomically(CONFIG_PATH, finalConfig, { privateFile: true });
  process.stdout.write(reset ? 'config.local.json substituído (reset).\n' : 'config.local.json gravado e mesclado.\n');
}
async function main() {
  const resetConfig = process.argv.includes('--reset-config') || process.argv.includes('--reset');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    process.stdout.write('=== Anbu-ops — setup ===\n');
    process.stdout.write('Configurações locais são gravadas neste computador.\n');
    process.stdout.write('\n[1/5] Pré-requisitos\nNode.js: ok.\n');
    let python = probePython();
    if (!python) python = await ask(rl, 'Python não encontrado. Caminho do Python (vazio = sem Python)');
    if (python) python = tryPython(python) || '';
    process.stdout.write(python ? 'Python: ok.\n' : 'Python: ausente; recursos Python ficarão indisponíveis.\n');
    const pdfEngine = await ask(rl, 'Motor de PDF (opcional, padr\u00e3o: nenhum \u2014 Fase 5, ainda sem compila\u00e7\u00e3o embutida) [playwright|pypdf|latex|nenhum]', { fallback: 'nenhum' });
    process.stdout.write('\n[2/5] Alvos de busca\n');
    const city = await ask(rl, 'Cidade');
    const state = await ask(rl, 'UF');
    const targetRole = await ask(rl, 'Cargo alvo');
    process.stdout.write('\n[3/5] Regras de trajeto (deixe em branco o que não utilizar)\n');
    const commute = {
      verde_prefixos: parsePrefixes(await ask(rl, 'Prefixos de CEP verdes (3 dígitos, separados por vírgula)')),
      amarelo_prefixos: parsePrefixes(await ask(rl, 'Prefixos amarelos')),
      vermelho_prefixos: parsePrefixes(await ask(rl, 'Prefixos vermelhos')),
      verde_limitado: parseLimited(await ask(rl, 'Verde limitado PREFIXO:MAX_DIAS')),
      bairros: {
        verde: parseList(await ask(rl, 'Bairros verdes')),
        amarelo: parseList(await ask(rl, 'Bairros amarelos')),
        vermelho: parseList(await ask(rl, 'Bairros vermelhos')),
      },
    };
    process.stdout.write('\n[4/5] Inventário de tecnologias\n');
    const technologies = [];
    for (;;) {
      const name = await ask(rl, `Tecnologia ${technologies.length + 1} (vazio = terminar)`);
      if (!name) break;
      let level = '';
      while (!NIVEIS.includes(level)) level = (await ask(rl, `Nível (${NIVEIS.join(' / ')})`)).toLowerCase();
      technologies.push({ nome: name, nivel: level });
    }
    if (existsSync(CONFIG_PATH)) {
      if (resetConfig) {
        process.stdout.write('Flag de reset ativa: config.local.json será substituído; chaves extras não serão preservadas.\n');
        writeConfig(python, pdfEngine, city, state, targetRole, commute, technologies, { reset: true });
      } else {
        const update = (await ask(rl, 'config.local.json já existe. Atualizar e mesclar preservando chaves extras? (s/N)')).toLowerCase();
        if (!['s', 'sim'].includes(update)) {
          process.stdout.write('Configuração existente preservada.\n');
        } else {
          writeConfig(python, pdfEngine, city, state, targetRole, commute, technologies, { reset: false });
        }
      }
    } else {
      writeConfig(python, pdfEngine, city, state, targetRole, commute, technologies, { reset: resetConfig });
    }
    process.stdout.write('\n[5/5] Contato local\n');
    const contact = await askContact(rl);
    if (contact) {
      writeJsonAtomically(CONTACT_PATH, contact, { privateFile: true });
      process.stdout.write('contato.local.json gravado com permissões restritas quando suportadas pelo sistema.\n');
    }
    process.stdout.write('\nSetup concluído. Execute node career-tools/sync-agents.mjs para sincronizar as pontes.\n');
  } finally {
    try { rl.close(); } catch { /* already closed before hidden input */ }
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}
if (isMain()) {
  main().catch(() => {
    // Do not print raw exception text: filesystem errors can contain private paths.
    process.stderr.write('setup: operação interrompida ou falha local; nenhum valor de contato foi exibido.\n');
    process.exitCode = 2;
  });
}
