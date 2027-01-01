#!/usr/bin/env node
// [CT/GX] Injeta contato local nos placeholders apenas na renderização final.
// Entrada: template Markdown + contato local (CAREER_CONTACT_FILE ou caminho padrão).
// Saída: arquivo privado por padrão (-o); --stdout só explícito.
// Injects local contact placeholders. Default output is a private file, never stdout.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_CONTACT = resolve(REPO_ROOT, 'career-data', 'contato.local.json');
const PLACEHOLDERS = ['{{TELEFONE}}', '{{EMAIL}}'];

// Carrega e valida o contato local (CAREER_CONTACT_FILE ou caminho padrão).
export function resolveContact(contactPath = process.env.CAREER_CONTACT_FILE || DEFAULT_CONTACT) {
  if (!existsSync(contactPath)) throw new Error('contato local ausente; execute o setup localmente.');
  let config;
  try { config = JSON.parse(readFileSync(contactPath, 'utf8')); }
  catch { throw new Error('contato local inválido; revise o JSON local sem compartilhar seu conteúdo.'); }
  const telefone = typeof config.telefone === 'string' ? config.telefone.trim() : '';
  const email = typeof config.email === 'string' ? config.email.trim() : '';
  if (!telefone) throw new Error('contato local incompleto: chave "telefone" ausente ou vazia.');
  if (!email) throw new Error('contato local incompleto: chave "email" ausente ou vazia.');
  if (telefone.replace(/\D/g, '').length < 8 || telefone.replace(/\D/g, '').length > 15) {
    throw new Error('contato local inválido: formato de telefone não reconhecido.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
    throw new Error('contato local inválido: formato de e-mail não reconhecido.');
  }
  return { telefone, email };
}

export function renderTemplate(template, contact) {
  return String(template)
    .replaceAll('{{TELEFONE}}', contact.telefone)
    .replaceAll('{{EMAIL}}', contact.email);
}

// Flags: <entrada> -o <saida> [--force] [--stdout]; --stdout e -o são exclusivos.
function parseArgs(args) {
  const options = { input: null, output: null, stdout: false, force: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-o' || arg === '--out') {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('falta o caminho após -o/--out.');
      options.output = args[++i];
    } else if (arg === '--stdout') options.stdout = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('-')) throw new Error(`opção não reconhecida: ${arg}`);
    else if (!options.input) options.input = arg;
    else throw new Error('mais de um arquivo de entrada foi informado.');
  }
  if (options.stdout && options.output) throw new Error('use --stdout ou -o, não os dois.');
  if (!options.stdout && !options.output && !options.help) throw new Error('informe -o <arquivo>; stdout exige --stdout explícito.');
  return options;
}

// Escrita atômica com permissão restrita; sobrescrever só com --force.
function writePrivateOutput(path, content, force) {
  const destination = resolve(path);
  try { mkdirSync(dirname(destination), { recursive: true, mode: 0o700 }); }
  catch { throw new Error('não foi possível preparar o diretório de saída.'); }
  if (existsSync(destination) && !force) throw new Error('arquivo de saída já existe; escolha outro nome ou use --force.');
  // Keep interrupted private renders ignored by the repository's *.local.json rule.
  const temporary = resolve(dirname(destination), `.anbu-render-${process.pid}-${Date.now()}.local.json`);
  try {
    writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    // rename replaces an existing destination on supported Node.js filesystems.
    // Keep the old file intact if the replacement operation itself fails.
    renameSync(temporary, destination);
  } catch {
    try { if (existsSync(temporary)) unlinkSync(temporary); } catch { /* best-effort cleanup */ }
    throw new Error('não foi possível gravar o arquivo local; verifique permissões e espaço disponível.');
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}
function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`render-cv-local: ${error.message}\n`); process.exit(2); }
  if (options.help) {
    process.stdout.write('Uso: node career-tools/render-cv-local.mjs <entrada> -o <saída> [--force]\n       node career-tools/render-cv-local.mjs <entrada> --stdout  (uso local explícito)\n');
    return;
  }
  if (!options.input || !existsSync(options.input)) {
    process.stderr.write('render-cv-local: arquivo de entrada ausente ou não encontrado.\n');
    process.exit(2);
  }
  let template;
  try { template = readFileSync(options.input, 'utf8'); }
  catch { process.stderr.write('render-cv-local: não foi possível ler o arquivo de entrada.\n'); process.exit(2); }
  let rendered = template;
  if (PLACEHOLDERS.some((placeholder) => template.includes(placeholder))) {
    try { rendered = renderTemplate(template, resolveContact()); }
    catch (error) { process.stderr.write(`render-cv-local: ${error.message}\n`); process.exit(2); }
  }
  if (options.stdout) {
    process.stderr.write('AVISO: stdout contém o currículo renderizado e pode incluir dados pessoais.\n');
    process.stdout.write(rendered);
    return;
  }
  try {
    writePrivateOutput(options.output, rendered, options.force);
    process.stdout.write('render-cv-local: documento local gravado; conteúdo e caminho omitidos por privacidade.\n');
  } catch (error) {
    process.stderr.write(`render-cv-local: ${error.message}\n`);
    process.exit(2);
  }
}
if (isMain()) main();
