#!/usr/bin/env node
// setup.mjs — onboarding interativo do Anbu-ops (rode: node career-tools/setup.mjs)
//
// Cria:
//   config.local.json              (raiz do repo; cidade/UF, cargo alvo, trajeto, stack, python, pdf)
//   career-data/contato.local.json (telefone/e-mail — gravado DIRETO no disco, nunca via chat de IA)
//
// Os dois arquivos são *.local.json: ficam só no seu PC e são bloqueados pelo .gitignore.
// Este script nunca imprime os valores de contato de volta na tela.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

function isStoreStub(p) {
  return /microsoft[\\/]windowsapps/i.test(p);
}

function tryPython(candidate) {
  if (!candidate || isStoreStub(candidate)) return null;
  const r = spawnSync(candidate, ['-c', 'print(1)'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? candidate : null;
}

function probePython(rl) {
  const candidates = [
    process.env.ANBU_PYTHON,
    'python3',
    'python',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Python', 'bin', 'python.exe') : null,
  ].filter(Boolean);
  for (const c of candidates) {
    const found = tryPython(c);
    if (found) return found;
  }
  return null;
}

async function ask(rl, question, { fallback = '' } = {}) {
  const suffix = fallback ? ` [${fallback}]` : '';
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  return answer || fallback;
}

function parsePrefixes(s) {
  return s.split(/[,\s;]+/).map((x) => x.replace(/\D/g, '').slice(0, 3)).filter((x) => x.length === 3);
}

function parseLimited(s) {
  return s.split(/[,\s;]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const [prefixo, max] = x.split(':');
    return { prefixo: (prefixo || '').replace(/\D/g, '').slice(0, 3), max_dias: Math.max(1, parseInt(max, 10) || 2) };
  }).filter((x) => x.prefixo.length === 3);
}

function parseList(s) {
  return s.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
}

async function askContact(rl) {
  console.log('\nContato (gravação local no disco; os valores não aparecem de volta na tela).');
  const telefone = await ask(rl, 'Telefone (formato livre; "pular" para não gravar agora)');
  if (telefone.toLowerCase() === 'pular') return null;
  const email = await ask(rl, 'E-mail');
  if (!telefone || !email) {
    console.log('Telefone/e-mail vazios: contato NÃO gravado. Rode este setup de novo quando quiser.');
    return null;
  }
  return { telefone, email };
}

async function main() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log('=== Anbu-ops — setup ===');
  console.log('Tudo que este setup grava fica apenas no seu computador (*.local.json são gitignored).');

  // 1. Pré-requisitos
  console.log('\n[1/5] Pré-requisitos');
  console.log('  Node: ok (você está rodando este script com Node).');
  let python = probePython();
  if (!python) {
    python = await ask(rl, 'Python não achado no PATH. Caminho completo do python (vazio = sem Python)');
  }
  if (python) python = tryPython(python) || '';
  console.log(python ? '  Python: ok' : '  Python: ausente (humanizador/check-facts em Python ficam indisponíveis)');
  const pdfEngine = await ask(rl, '  Motor de PDF (playwright | pypdf | latex | nenhum) — apenas metadado; nenhum código compila PDF', { fallback: 'nenhum' });

  // 2. Identidade de busca (baixo risco)
  console.log('\n[2/5] Alvos (dados de baixo risco)');
  const cidade = await ask(rl, 'Cidade');
  const uf = await ask(rl, 'UF (sigla)');
  const cargoAlvo = await ask(rl, 'Cargo alvo (ex.: Dev Backend Júnior)');

  // 3. Regra de trajeto (parametrizada; nada é pré-preenchido)
  console.log('\n[3/5] Regra de trajeto (CEPs e bairros são SEUS; deixe vazio o que não usar)');
  const trajeto = {
    verde_prefixos: parsePrefixes(await ask(rl, 'Prefixos de CEP verdes (3 dígitos, vírgula)')),
    amarelo_prefixos: parsePrefixes(await ask(rl, 'Prefixos amarelos (híbrido 1–2x ok, 3+ vira vermelho)')),
    vermelho_prefixos: parsePrefixes(await ask(rl, 'Prefixos vermelhos (só remoto)')),
    verde_limitado: parseLimited(await ask(rl, 'Verde limitado PREFIXO:MAX_DIAS (ex.: 111:2 — além disso vira amarelo)')),
    bairros: {
      verde: parseList(await ask(rl, 'Bairros verdes')),
      amarelo: parseList(await ask(rl, 'Bairros amarelos')),
      vermelho: parseList(await ask(rl, 'Bairros vermelhos')),
    },
  };

  // 4. Inventário de tecnologias
  console.log('\n[4/5] Inventário de tecnologias (nome + nível: uso bem | básico | estudando)');
  const tecnologias = [];
  for (;;) {
    const nome = await ask(rl, `Tech ${tecnologias.length + 1} (vazio = terminar)`);
    if (!nome) break;
    let nivel = '';
    while (!NIVEIS.includes(nivel)) {
      nivel = (await ask(rl, `  Nível de "${nome}" (${NIVEIS.join(' / ')})`)).toLowerCase();
    }
    tecnologias.push({ nome, nivel });
  }

  // 5. Contato — gravado direto no disco
  console.log('\n[5/5] Contato');
  const contato = await askContact(rl);

  // Gravações
  if (existsSync(CONFIG_PATH)) {
    const sobrescrever = (await ask(rl, 'config.local.json já existe. Sobrescrever? (s/N)')).toLowerCase();
    if (!['s', 'sim'].includes(sobrescrever)) {
      console.log('config.local.json mantido sem alterações.');
    } else {
      writeConfig(python, pdfEngine, cidade, uf, cargoAlvo, trajeto, tecnologias);
    }
  } else {
    writeConfig(python, pdfEngine, cidade, uf, cargoAlvo, trajeto, tecnologias);
  }

  if (contato) {
    mkdirSync(CONTACT_DIR, { recursive: true });
    writeFileSync(CONTACT_PATH, JSON.stringify(contato, null, 2) + '\n', 'utf8');
    console.log(`contato.local.json gravado em ${join('career-data', 'contato.local.json')} (valores não exibidos).`);
  }

  console.log('\nSetup concluído. Rode `node career-tools/sync-agents.mjs` para gerar as pontes do seu agente.');
  rl.close();
}

function writeConfig(python, pdfEngine, cidade, uf, cargoAlvo, trajeto, tecnologias) {
  const config = {
    cidade,
    uf: uf.toUpperCase().slice(0, 2),
    cargo_alvo: cargoAlvo,
    tecnologias,
    trajeto,
    pdf_engine: pdfEngine,
  };
  if (python) config.python = python;
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
  console.log(`config.local.json gravado (${join('.', 'config.local.json')}).`);
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isMain()) {
  main().catch((e) => {
    console.error(`setup: ${e.message}`);
    process.exit(2);
  });
}
