#!/usr/bin/env node
// Injeta {{TELEFONE}} e {{EMAIL}} no CV/rascunho lendo career-data/contato.local.json
// SOMENTE em runtime (fail-closed: sem arquivo/valor -> aborta sem vazar nada).
// Uso: node career-tools/render-cv-local.mjs <entrada> [-o saída]
// Exit: 0 ok; 2 = contato ausente/inválido/incompleto, entrada ausente ou uso errado.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_CONTACT = resolve(REPO_ROOT, 'career-data', 'contato.local.json');

export function resolveContact(contactPath = process.env.CAREER_CONTACT_FILE || DEFAULT_CONTACT) {
  if (!existsSync(contactPath)) {
    throw new Error(`contato local não encontrado: ${contactPath} (crie o arquivo localmente; a IA nunca lê nem recebe esse conteúdo)`);
  }
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(contactPath, 'utf8'));
  } catch (e) {
    throw new Error(`contato local inválido (JSON): ${e.message}`);
  }
  const telefone = typeof cfg.telefone === 'string' ? cfg.telefone.trim() : '';
  const email = typeof cfg.email === 'string' ? cfg.email.trim() : '';
  // Mensagens citam só o NOME da chave; valores nunca aparecem em logs/erros.
  if (!telefone) throw new Error('contato local incompleto: chave "telefone" ausente ou vazia');
  if (!email) throw new Error('contato local incompleto: chave "email" ausente ou vazia');
  return { telefone, email };
}

export function renderTemplate(text, contact) {
  return String(text)
    .replaceAll('{{TELEFONE}}', contact.telefone)
    .replaceAll('{{EMAIL}}', contact.email);
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

function main() {
  const args = process.argv.slice(2);
  const usage = 'Uso: node career-tools/render-cv-local.mjs <entrada> [-o saída]';
  if (!args.length || args[0] === '--help' || args[0] === '-h') {
    console.error(usage);
    process.exit(2);
  }
  const input = args[0];
  const outIdx = Math.max(args.indexOf('-o'), args.indexOf('--out'));
  const out = outIdx >= 0 ? args[outIdx + 1] : null;
  if (outIdx >= 0 && !out) {
    console.error('render-cv-local: falta o caminho depois de -o/--out');
    process.exit(2);
  }
  if (!existsSync(input)) {
    console.error(`render-cv-local: arquivo de entrada não encontrado: ${input}`);
    process.exit(2);
  }
  let contact;
  try {
    contact = resolveContact();
  } catch (e) {
    console.error(`render-cv-local: ${e.message}`);
    process.exit(2);
  }
  const rendered = renderTemplate(readFileSync(input, 'utf8'), contact);
  if (out) {
    writeFileSync(out, rendered, 'utf8');
    console.error(`render-cv-local: escrito ${out}`);
  } else {
    process.stdout.write(rendered);
  }
}

if (isMain()) main();
