#!/usr/bin/env node
// [CT/GX] Suíte offline do sync-agents (pontes, skills e AGENTS.md intocado).
// Entrada: node career-tools/test_sync_agents.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Auto-checagem do sync-agents.mjs: pontes geradas/verificadas, skills em
// sincronia e AGENTS.md (fonte única) intocado.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const runner = join(here, 'sync-agents.mjs');

const hash = (p) => readFileSync(p, 'utf8').length + ':' + readFileSync(p, 'utf8').slice(0, 64);

// AGENTS.md não pode ser alterado pelo sync
const agentsPath = join(root, 'AGENTS.md');
const before = hash(agentsPath);

// 1. Modo write gera pontes sem erro
const w = spawnSync(process.execPath, [runner], { encoding: 'utf8', cwd: root });
assert.equal(w.status, 0, w.stdout + w.stderr);
assert.ok(w.stdout.includes('gerado:') || w.stdout.includes('sync-agents'), w.stdout);

// 2. Pontes existem e apontam para AGENTS.md
for (const bridge of [
  'CLAUDE.md',
  'GEMINI.md',
  'CONVENTIONS.md',
  '.clinerules',
  '.cursor/rules/anbu.mdc',
  '.windsurf/rules/anbu.md',
  '.github/copilot-instructions.md',
  'opencode.json',
]) {
  const p = join(root, bridge);
  assert.ok(existsSync(p), 'ponte ausente: ' + bridge);
  const content = readFileSync(p, 'utf8');
  if (bridge !== 'opencode.json') assert.ok(content.includes('AGENTS.md'), bridge + ' deve apontar para AGENTS.md');
}
const oc = JSON.parse(readFileSync(join(root, 'opencode.json'), 'utf8'));
assert.deepEqual(oc.skills, ['.opencode/skills'], 'opencode.json deve expor somente .opencode/skills');
assert.ok(!oc.skills.paths, 'opencode.json ainda usa forma V1 skills.paths');
const ocSkills = readdirSync(join(root, '.opencode', 'skills'));
assert.deepEqual(ocSkills, ['anbu-ops'], 'OpenCode deve expor somente anbu-ops');
const ocSkill = readFileSync(join(root, '.opencode', 'skills', 'anbu-ops', 'SKILL.md'), 'utf8');
assert.match(ocSkill, /^---\nname: anbu-ops\n/);
assert.match(ocSkill, /^description: .+/m);

// 3. Skills sincronizadas para Claude Code (.claude/skills)
const src = readFileSync(join(root, 'skills', 'li-human', 'SKILL.md'), 'utf8');
const dst = readFileSync(join(root, '.claude', 'skills', 'li-human', 'SKILL.md'), 'utf8');
assert.equal(src, dst, '.claude/skills fora de sincronia com skills/');

// 4. AGENTS.md intacto
assert.equal(hash(agentsPath), before, 'sync-agents não deve alterar AGENTS.md');

// 5. Modo --check limpa a suíte (pontas em sincronia)
const c = spawnSync(process.execPath, [runner, '--check'], { encoding: 'utf8', cwd: root });
assert.equal(c.status, 0, c.stdout + c.stderr);
assert.ok(c.stdout.includes('sync-agents: ok'), c.stdout);

console.log('test_sync_agents: ok');
