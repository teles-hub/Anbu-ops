#!/usr/bin/env node
// [CT/GX] Política determinística de níveis de autonomia (allow, ask, deny).
// Entrada: nível 1–3 + ação + contexto (caminho, comando, aprovação).
// Saída: decisão allow|ask|deny via decide()/assertAllowed(); sem efeitos colaterais.
// autonomy-policy.mjs — política determinística de níveis de autonomia do Anbu-ops.
// Sem dependências externas. Este módulo não executa ações; ele apenas responde
// allow | ask | deny para que runners, sync e testes compartilhem a mesma regra.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_SEGMENTS = REPO_ROOT.replaceAll('\\', '/').split('/').filter(Boolean).map((part) => part.toLowerCase());
const REPO_PREFIXES = REPO_SEGMENTS[0]?.endsWith(':')
  ? [REPO_SEGMENTS, REPO_SEGMENTS.slice(1)]
  : [REPO_SEGMENTS];

// Níveis de autonomia: 1 assistido, 2 supervisionado, 3 autônomo restrito.
export const AUTONOMY_LEVELS = Object.freeze({
  1: Object.freeze({ id: 'assistido', label: 'Assistido' }),
  2: Object.freeze({ id: 'supervisionado', label: 'Supervisionado' }),
  3: Object.freeze({ id: 'autonomo-restrito', label: 'Autônomo restrito' }),
});

export const NIGHTLY_ALLOWED_TASKS = Object.freeze([
  'tests',
  'leak-scan',
  'runtime-summary',
  'public-research-triage',
]);

// Caminhos relativos ao repositório que não podem ser expostos, copiados,
// commitados ou enviados externamente. A leitura interna mínima pode ser
// autorizada pelo AGENTS.md, mas a exposição continua proibida.
export const PROTECTED_PATH_RULES = Object.freeze([
  'config.local.json',
  'career-data/config.local.json',
  'career-data/contato.local.json',
  'contato.local.json',
  'output/',
  '.env',
]);

const EXTERNAL_ACTIONS = new Set([
  'application.submit',
  'application.apply',
  'publish',
  'message.send',
  'contact.send',
]);

const SAFE_CHECK_ACTIONS = new Set([
  'test.run',
  'validation.run',
  'leak.scan',
  'guard.run',
]);

// Padrões de comando considerados arriscados pela política.
const COMMAND_RISKS = Object.freeze([
  { id: 'shell-chain', reason: 'encadeamento, pipe ou redirecionamento de shell', re: /(?:&&|\|\||;|\||`|\$\(|\r?\n|[<>])/ },
  { id: 'encoded-powershell', reason: 'PowerShell codificado', re: /(?:^|\s)-(?:enc|encodedcommand)\b/i },
  { id: 'download-exec', reason: 'download ou execução remota', re: /\b(?:invoke-webrequest|invoke-expression|iwr|iex|curl|wget)\b/i },
  { id: 'env-exfiltration', reason: 'coleta de ambiente ou segredos', re: /\$env:|get-childitem\s+env:/i },
  { id: 'destructive-command', reason: 'comando destrutivo', re: /\b(?:remove-item|rmdir|del|rm|format|reg\s+delete)\b/i },
]);

function canonicalSegments(value) {
  let text = String(value ?? '').trim().replaceAll('\\', '/');
  if (!text) return [];
  if (text.startsWith('file://')) text = text.replace(/^file:\/\/\/?/i, '');
  if (/^\/\/[^/]+\/[^/]+(?:\/|$)/.test(text)) {
    text = text.replace(/^\/\/[^/]+\/[^/]+/, '');
  } else {
    text = text.replace(/^\/+/, '');
  }

  const output = [];
  for (const segment of text.split('/').filter(Boolean)) {
    if (segment === '.') continue;
    if (segment === '..') {
      if (output.length > 0 && output[output.length - 1] !== '..') output.pop();
      else output.push('..');
    } else {
      output.push(segment);
    }
  }
  return output;
}

// Converte caminhos relativos, absolutos, UNC ou file:// para um caminho
// relativo ao repositório quando o prefixo do repositório é reconhecido.
export function normalizePath(value) {
  const segments = canonicalSegments(value);
  if (segments.length === 0) return '';
  const lower = segments.map((segment) => segment.toLowerCase());

  for (const prefix of REPO_PREFIXES) {
    if (prefix.length === 0) continue;
    for (let index = 0; index + prefix.length <= lower.length; index += 1) {
      const matchesRepo = prefix.every((segment, offset) => lower[index + offset] === segment);
      if (matchesRepo) return segments.slice(index + prefix.length).join('/');
    }
  }
  return segments.join('/');
}

export function isProtectedPath(value) {
  const path = normalizePath(value).toLowerCase();
  if (!path) return false;

  const segments = path.split('/').filter(Boolean);
  const base = segments[segments.length - 1] || '';
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) return true;
  if (segments[0] === 'output') return true;

  return path === 'config.local.json'
    || path === 'career-data/config.local.json'
    || path === 'career-data/contato.local.json'
    || path === 'contato.local.json';
}

export function commandRisk(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  for (const rule of COMMAND_RISKS) {
    if (rule.re.test(command)) return { id: rule.id, reason: rule.reason };
  }
  return null;
}

function decision(decisionName, reason) {
  return { decision: decisionName, reason };
}

function approved(context) {
  return context?.humanApproved === true;
}

function pathAllowed(context) {
  return context?.allowedPath === true || context?.pathAllowed === true;
}

// decide(level, action, context) -> { decision: 'allow'|'ask'|'deny', reason }
// Decisão central: cruza nível, ação, caminho e aprovação humana.
export function decide(level, action, context = {}) {
  const lvl = Number(level);
  if (!AUTONOMY_LEVELS[lvl]) {
    return decision('deny', `Nível de autonomia inválido: ${String(level)}`);
  }
  if (!action || typeof action !== 'string') {
    return decision('deny', 'Ação não informada.');
  }

  const path = normalizePath(context.path);
  const protectedPath = isProtectedPath(path);

  // Bloqueios absolutos para qualquer nível.
  if (action === 'pii.expose' || action === 'secret.expose') {
    return decision('deny', 'Exposição de PII/segredos é proibida.');
  }
  if (action === 'schedule.register') {
    return decision('deny', 'Registro real no Agendador do Windows exige opt-in humano explícito.');
  }
  if (protectedPath && /(^|\.)(write|delete|remove|expose|copy|commit|send|upload)$/.test(action)) {
    if (lvl === 3) return decision('deny', 'Nível 3 não pode alterar, expor ou remover dados protegidos.');
    if (approved(context)) return decision('allow', 'Ação em dado protegido aprovada explicitamente pelo humano.');
    return decision('ask', 'Ação em dado protegido exige aprovação humana explícita.');
  }
  if (protectedPath && action === 'file.read' && context.safeInternal !== true) {
    return decision('deny', 'Leitura de dado protegido sem contexto interno autorizado.');
  }

  // Ações externas: Nível 3 nunca; Níveis 1/2 só com aprovação explícita.
  if (EXTERNAL_ACTIONS.has(action) || action.startsWith('external.')) {
    if (lvl === 3) return decision('deny', 'Rotina autônoma não pode candidatar, publicar, mensagear ou contatar.');
    if (approved(context)) return decision('allow', 'Ação externa aprovada explicitamente pelo humano.');
    return decision('ask', 'Ação externa sensível exige aprovação explícita antes de qualquer envio.');
  }

  // Rotina noturna Nível 3.
  if (action === 'nightly.run' || action === 'nightly.task') {
    const task = String(context.task || '');
    if (lvl !== 3) return decision('ask', 'Rotina noturna é definida para o Nível 3 restrito.');
    if (!NIGHTLY_ALLOWED_TASKS.includes(task)) {
      return decision('deny', `Tarefa noturna fora da allowlist: ${task || '(não informada)'}`);
    }
    return decision('allow', `Tarefa noturna allowlistada: ${task}`);
  }

  if (action === 'runtime.write' || action === 'log.write' || action === 'report.write') {
    if (path.startsWith('career-data/runtime/') || pathAllowed(context)) {
      return lvl === 1 && !approved(context)
        ? decision('ask', 'Escrita local exige aprovação no Nível 1.')
        : decision('allow', 'Escrita em área operacional local permitida.');
    }
    return decision('ask', 'Escrita fora da área runtime permitida exige aprovação.');
  }

  if (SAFE_CHECK_ACTIONS.has(action) || action === 'command.test') {
    if (lvl === 1) return approved(context) ? decision('allow', 'Check aprovado.') : decision('ask', 'Check local exige aprovação no Nível 1.');
    if (lvl === 2) return decision('allow', 'Check local determinístico permitido no Nível 2.');
    return context.nightlyTask ? decision('allow', 'Check allowlistado na rotina noturna.') : decision('ask', 'Check no Nível 3 só ocorre dentro de tarefa allowlistada.');
  }

  if (action === 'file.read' || action === 'search' || action === 'analysis' || action === 'network.fetch') {
    if (protectedPath && context.safeInternal === true) {
      return lvl === 3
        ? decision('deny', 'Nível 3 não lê dados protegidos da carreira.')
        : decision('allow', 'Leitura interna mínima autorizada pelo fluxo do repositório.');
    }
    if (action === 'network.fetch' && context.public !== true && lvl === 3) {
      return decision('ask', 'Rede no Nível 3 exige fonte pública allowlistada.');
    }
    return decision('allow', 'Leitura, pesquisa e análise não destrutivas permitidas.');
  }

  if (action === 'file.write' || action === 'config.write' || action === 'draft.write') {
    if (lvl === 1) return approved(context) ? decision('allow', 'Escrita aprovada.') : decision('ask', 'Nível 1 exige aprovação antes de modificar arquivos/config.');
    if (lvl === 2) {
      if (action === 'config.write') return approved(context) ? decision('allow', 'Configuração aprovada.') : decision('ask', 'Mudança de config exige aprovação.');
      return pathAllowed(context) ? decision('allow', 'Escrita em área operacional permitida.') : decision('ask', 'Escrita relevante exige aprovação.');
    }
    return decision('deny', 'Nível 3 não faz escrita geral; use apenas runtime/logs da rotina.');
  }

  if (action === 'destructive.delete' || action === 'file.delete') {
    if (lvl === 3) return decision('deny', 'Exclusão fora do gerenciamento interno de lock é proibida no Nível 3.');
    return approved(context) ? decision('allow', 'Exclusão aprovada pelo humano.') : decision('ask', 'Exclusão exige aprovação humana.');
  }

  if (action === 'command.run') {
    const risk = commandRisk(context.command);
    if (risk) {
      return decision('deny', `Comando bloqueado (${risk.id}): ${risk.reason}.`);
    }
    if (lvl === 1) return approved(context) ? decision('allow', 'Comando aprovado.') : decision('ask', 'Execução de comando exige aprovação no Nível 1.');
    if (lvl === 2) return context.safeCheck ? decision('allow', 'Comando de check validado.') : decision('ask', 'Comando não reconhecido como check seguro exige aprovação.');
    return decision('deny', 'Nível 3 não executa comando arbitrário.');
  }

  return decision('ask', `Ação não classificada automaticamente: ${action}`);
}

export function assertAllowed(level, action, context = {}) {
  const result = decide(level, action, context);
  if (result.decision === 'deny') {
    const error = new Error(result.reason);
    error.code = 'AUTONOMY_DENIED';
    error.decision = result;
    throw error;
  }
  return result;
}
