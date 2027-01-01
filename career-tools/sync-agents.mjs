#!/usr/bin/env node
// [CT/GX] Gera/sincroniza pontes curtas de agentes a partir de AGENTS.md, sem symlinks.
// Entrada: --check, --agent <id> ou sem flags para gerar.
// Saída: pontes por agente + opencode.json; exit 1 em --check se faltar/diferir.
// sync-agents.mjs — gera/sincroniza as pontes de configuração para os agentes suportados.
// Uso: node career-tools/sync-agents.mjs [--check] [--agent <id>]
//   --check  apenas verifica se as pontes estão presentes/sincronizadas (exit 1 se faltar algo)
// Sem symlinks (quebram no Windows): toda ponte é um arquivo curto que aponta para AGENTS.md.
// AGENTS.md é a fonte única da verdade e nunca é sobrescrito por este script.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOpencodeConfig, renderOpencodeConfig } from './opencode-permissions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

const BRIDGE_TEXT = [
  '# Anbu-ops — ponte de agente',
  '',
  'Este arquivo é gerado por `career-tools/sync-agents.mjs`. A fonte única da verdade é',
  '`AGENTS.md` na raiz deste repositório: leia-o antes de qualquer tarefa.',
  '',
  'Regras que valem para todos os agentes (resumo; detalhes em AGENTS.md):',
  '- Onboarding: se faltar `config.local.json`, pausa tarefas de vaga e orienta rodar `setup.mjs`.',
  '- Nunca ler `career-data/contato.local.json`; contato é injetado só por `pdf-cv.mjs`/`render-cv-local.mjs`.',
  '- HARD STOP antes do PDF: rascunho sem PII em `output/_tmp/` -> banca 8 avaliadores -> check-facts/detect -> `pdf-cv.mjs` (_v1, `ats-1p`, `--layout auto`, 1 página); apagar só o conteúdo de `output/_tmp/` ao validar o `_v1` (nunca `output/_backup/` ou PDFs finais).',
  '- Entrega única `_v1` em `output/`; `_v2`/`_v3` só por pedido explícito do usuário.',
  '- Keywords do currículo: só do perfil/projetos/inventário; nunca inventar (pergunte antes).',
  '- Skills compartilhadas: `skills/`.',
].join('\n') + '\n';

const MDC_TEXT = [
  '---',
  'description: Anbu-ops (regras completas em AGENTS.md)',
  'alwaysApply: true',
  '---',
  '',
  BRIDGE_TEXT,
].join('\n');

// Mapa extensível de agentes: { id, file (ponte a gerar), skills (copiar skills/ para cá) }
// Agentes suportados e a ponte de cada um (arquivo curto, sem symlink).
export const AGENTS = [
  { id: 'opencode', file: 'opencode.json', json: true },
  { id: 'claude-code', file: null, skills: join('.claude', 'skills') },
  { id: 'codex', file: null, native: 'AGENTS.md' }, // AGENTS.md já é a config nativa do Codex
  { id: 'cursor', file: join('.cursor', 'rules', 'anbu.mdc'), text: MDC_TEXT },
  { id: 'gemini-cli', file: 'GEMINI.md', text: BRIDGE_TEXT },
  { id: 'github-copilot', file: join('.github', 'copilot-instructions.md'), text: BRIDGE_TEXT },
  { id: 'windsurf', file: join('.windsurf', 'rules', 'anbu.md'), text: BRIDGE_TEXT },
  { id: 'cline-roo', file: '.clinerules', text: BRIDGE_TEXT },
  { id: 'aider', file: 'CONVENTIONS.md', text: BRIDGE_TEXT },
];

export function bridgeFor(agent, root = REPO_ROOT) {
  if (agent.json) {
    const path = join(root, agent.file);
    let cfg = {};
    if (existsSync(path)) {
      cfg = parseOpencodeConfig(readFileSync(path, 'utf8'), agent.file);
    }
    // OpenCode V2: "skills" é array (não objeto {paths} deprecated).
    // Expõe somente .opencode/skills (skill única anbu-ops); skills/ é interna.
    cfg.skills = ['.opencode/skills'];
    return { file: agent.file, content: renderOpencodeConfig(cfg) };
  }
  if (agent.text) return { file: agent.file, content: agent.text };
  return null;
}

function copyDir(src, dst, report) {
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, entry.name);
    const d = join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d, report);
    else {
      copyFileSync(s, d);
      report.push(relative(REPO_ROOT, d));
    }
  }
}

function sameContent(abs, expected) {
  return existsSync(abs) && readFileSync(abs, 'utf8') === expected;
}

// Gera todas as pontes ou apenas verifica (--check), sem tocar em AGENTS.md.
export function syncAll(root = REPO_ROOT, { check = false, only = null } = {}) {
  const written = [];
  const problems = [];
  for (const agent of AGENTS) {
    if (only && agent.id !== only) continue;
    const bridge = bridgeFor(agent, root);
    if (bridge) {
      const abs = join(root, bridge.file);
      if (check) {
        if (!sameContent(abs, bridge.content)) problems.push(`${bridge.file} ausente ou dessincronizado`);
      } else {
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, bridge.content, 'utf8');
        written.push(bridge.file);
      }
    }
    if (agent.skills) {
      const src = join(root, 'skills');
      if (!existsSync(src)) {
        problems.push('skills/ não existe');
        continue;
      }
      if (check) {
        for (const entry of readdirSync(src, { recursive: true })) {
          const s = join(src, String(entry));
          if (!statSync(s).isFile()) continue;
          const d = join(root, agent.skills, String(entry));
          if (!existsSync(d) || !readFileSync(d).equals(readFileSync(s))) {
            problems.push(`${agent.skills}/${entry} dessincronizado`);
          }
        }
      } else {
        copyDir(src, join(root, agent.skills), written);
      }
    }
    if (agent.native) {
      if (!existsSync(join(root, agent.native))) problems.push(`${agent.native} ausente`);
    }
  }
  return { written, problems };
}

// CLI: --check e --agent <id>; --check retorna exit 1 se alguma ponte faltar/diferir.
function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const onlyIdx = args.indexOf('--agent');
  const only = onlyIdx !== -1 ? args[onlyIdx + 1] : null;
  const { written, problems } = syncAll(REPO_ROOT, { check, only });
  if (check) {
    if (problems.length) {
      for (const p of problems) console.error(`sync-agents: ${p}`);
      process.exit(1);
    }
    console.log('sync-agents: ok (todas as pontes presentes e sincronizadas)');
    return;
  }
  for (const f of written) console.log(`gerado: ${f}`);
  console.log('sync-agents: concluído. AGENTS.md permanece a fonte única da verdade.');
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isMain()) main();
