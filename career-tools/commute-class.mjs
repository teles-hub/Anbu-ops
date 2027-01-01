#!/usr/bin/env node
// [CT/GX] Classifica trajeto (verde/amarelo/vermelho/indefinido) via config local.
// Entrada: modalidade, dias, CEP/bairro e texto da vaga (--in).
// Saída: veredito + alertas (--json); exit 2 se faltar config/tabela.
// Classificador de trajeto 100% PARAMETRIZADO: Verde / Amarelo / Vermelho / Indefinido.
// Nenhuma cidade, prefixo de CEP ou dado pessoal embutido: a tabela vem de config.local.json
// (chave "trajeto"), criada pelo setup.mjs ou fornecida via --config.
// Uso: node career-tools/commute-class.mjs --modalidade <remoto|hibrido|presencial>
//      [--dias-presenciais N] [--cep CEP] [--bairro BAIRRO] [--in <arquivo-vaga>]
//      [--config <config.local.json>] [--json]
// Exit: 0 com veredicto; 2 se faltar config/tabela (fail-closed: rode setup.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_CONFIG = process.env.ANBU_CONFIG || resolve(REPO_ROOT, 'config.local.json');
const GENERIC_SCHEDULE_ALERT = 'Confirmar encaixe com aulas/compromissos fixos do usuário (ver config.local.json).';

function fail(msg) {
  console.error(`commute-class: ${msg}`);
  process.exit(2);
}

// Carrega a tabela de trajeto do config local; erro claro se ausente.
export function loadTrajeto(configPath = DEFAULT_CONFIG) {
  if (!existsSync(configPath)) {
    throw new Error(`config não encontrado: ${configPath}. Rode "node career-tools/setup.mjs" primeiro.`);
  }
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (e) {
    throw new Error(`config inválido (${configPath}): ${e.message}`);
  }
  const t = cfg && cfg.trajeto;
  if (!t || typeof t !== 'object') {
    throw new Error(`config sem tabela "trajeto" (${configPath}). Rode "node career-tools/setup.mjs".`);
  }
  const setOf = (v) => new Set(Array.isArray(v) ? v.map((x) => String(x).replace(/\D/g, '')).filter(Boolean) : []);
  const limitados = Array.isArray(t.verde_limitado) ? t.verde_limitado : [];
  for (const l of limitados) {
    if (!l || !l.prefixo || !(l.max_dias >= 1)) {
      throw new Error('trajeto.verde_limitado exige { "prefixo": "NNN", "max_dias": N } em cada item.');
    }
  }
  return {
    verde: setOf(t.verde_prefixos),
    amarelo: setOf(t.amarelo_prefixos),
    vermelho: setOf(t.vermelho_prefixos),
    limitado: limitados.map((l) => ({ prefixo: String(l.prefixo).replace(/\D/g, ''), max_dias: Number(l.max_dias) })),
    bairros: t.bairros && typeof t.bairros === 'object' ? t.bairros : {},
    horarios: t.horarios && typeof t.horarios === 'object' && !Array.isArray(t.horarios) ? t.horarios : {},
  };
}

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function jsonLdBlockRegex() {
  return /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
}

function isJobPostingNode(node) {
  const type = node && node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((value) => String(value || '').toLowerCase() === 'jobposting');
}

function collectPostalCodes(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectPostalCodes(item, out);
    return;
  }
  if (typeof node.postalCode === 'string') {
    const digits = node.postalCode.replace(/\D/g, '');
    if (/^\d{8}$/.test(digits)) out.push(digits);
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') collectPostalCodes(value, out);
  }
}

function collectJobPostingPostalCodes(root, out) {
  if (!root || typeof root !== 'object') return;
  if (Array.isArray(root)) {
    for (const item of root) collectJobPostingPostalCodes(item, out);
    return;
  }
  if (isJobPostingNode(root)) collectPostalCodes(root, out);
  if (root['@graph']) collectJobPostingPostalCodes(root['@graph'], out);
  for (const [key, value] of Object.entries(root)) {
    if (key === '@graph' || !value || typeof value !== 'object') continue;
    collectJobPostingPostalCodes(value, out);
  }
}

// Extrai CEP público do texto ou JSON-LD, sem estimar dígitos.
export function extractPublicCep(text) {
  const source = String(text ?? '');
  const digits = (value) => String(value).replace(/\D/g, '');
  const distinct = (values) => [...new Set(values.map(digits).filter((value) => /^\d{8}$/.test(value)))];

  const jsonCandidates = [];
  for (const match of source.matchAll(jsonLdBlockRegex())) {
    try {
      collectJobPostingPostalCodes(JSON.parse(match[1]), jsonCandidates);
    } catch { /* bloco JSON-LD inválido não vira CEP */ }
  }
  const jsonLd = distinct(jsonCandidates);
  if (jsonLd.length === 1) return { cep: jsonLd[0], ambiguo: false, candidatos: 1, origem: 'json-ld' };
  if (jsonLd.length > 1) return { cep: null, ambiguo: true, candidatos: jsonLd.length, origem: 'json-ld' };

  // CEPs dentro de JSON-LD que não é JobPosting são ignorados no fallback de texto.
  const visibleSource = source.replace(jsonLdBlockRegex(), ' ');

  const labeled = distinct([...visibleSource.matchAll(/\bCEP\b[:\s]*(\d{5}-?\d{3})(?!\d)/gi)].map((match) => match[1]));
  if (labeled.length === 1) return { cep: labeled[0], ambiguo: false, candidatos: 1, origem: 'rotulo-cep' };
  if (labeled.length > 1) return { cep: null, ambiguo: true, candidatos: labeled.length, origem: 'rotulo-cep' };

  const isolated = distinct([...visibleSource.matchAll(/(?<!\d)(\d{5}-\d{3})(?!\d)/g)].map((match) => match[1]));
  if (isolated.length === 1) return { cep: isolated[0], ambiguo: false, candidatos: 1, origem: 'cep-isolado' };
  if (isolated.length > 1) return { cep: null, ambiguo: true, candidatos: isolated.length, origem: 'multiplos' };

  return { cep: null, ambiguo: false, candidatos: 0, origem: 'ausente' };
}

export function parseTimeToMinutes(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 24 ? Math.round(value) : Math.round(value * 60);
  }
  const match = String(value).trim().match(/^(\d{1,2})(?::?(\d{2}))?h?$/i);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function extractScheduleWindow(text) {
  const source = String(text ?? '');
  const time = '(\\d{1,2})(?:h(\\d{2})?|:(\\d{2}))';
  const match = new RegExp(`${time}\\s*(?:às|as|até|–|—|-)\\s*${time}`, 'i').exec(source);
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMinute = Number(match[2] || match[3] || 0);
  const endHour = Number(match[4]);
  const endMinute = Number(match[5] || match[6] || 0);
  const startMin = startHour * 60 + startMinute;
  const endMin = endHour * 60 + endMinute;
  if (startHour > 23 || endHour > 23 || startMinute > 59 || endMinute > 59 || endMin <= startMin) return null;
  return { startMin, endMin, raw: match[0].replace(/\s+/g, ' ').trim() };
}

export function detectSchedulePeriod(text) {
  const source = String(text ?? '');
  const contexts = source.match(/(?:hor[aá]rio|turno|per[ií]odo|jornada|expediente)[^\n.]{0,80}/gi) || [];
  const haystack = contexts.length ? contexts.join('\n') : '';
  const match = /(manhã|manha|matutino|tarde|vespertino|noite|noturno)/i.exec(haystack);
  if (!match) return null;
  const token = norm(match[1]);
  if (token.includes('manh') || token === 'matutino') return 'manhã';
  if (token === 'tarde' || token === 'vespertino') return 'tarde';
  if (token === 'noite' || token === 'noturno') return 'noite';
  return null;
}

export function buildScheduleAlerts(text, horarios = {}) {
  const source = String(text ?? '');
  const window = extractScheduleWindow(source);
  const period = detectSchedulePeriod(source);
  const config = horarios && typeof horarios === 'object' ? horarios : {};
  const aulaTermina = parseTimeToMinutes(config.aula_termina);
  const saidaOrigem = parseTimeToMinutes(config.saida_origem);
  const deslocamento = Number.isFinite(Number(config.deslocamento_min)) ? Number(config.deslocamento_min) : null;

  if (!window) {
    if (period) {
      return [`Turno público informado: ${period}, sem horário exato. Confirmar encaixe com aulas/compromissos e deslocamento.`];
    }
    return [GENERIC_SCHEDULE_ALERT];
  }

  if (aulaTermina === null && saidaOrigem === null && deslocamento === null) {
    return [`Horário público da vaga: ${window.raw}. Confirmar encaixe com aulas/compromissos e deslocamento real.`];
  }

  const alerts = [];
  if (aulaTermina !== null && window.startMin < aulaTermina && window.endMin > aulaTermina) {
    alerts.push(`Conflito potencial de horário: vaga ${window.raw} sobrepõe compromisso/aula até ${String(config.aula_termina)}.`);
  } else if (aulaTermina !== null && deslocamento !== null && window.startMin >= aulaTermina) {
    const gap = window.startMin - aulaTermina;
    if (gap < deslocamento) {
      alerts.push(`Margem curta: ${gap} min entre aula/compromisso e o início da vaga; deslocamento configurado em ${deslocamento} min.`);
    }
  }

  if (saidaOrigem !== null && deslocamento !== null) {
    const arrival = saidaOrigem + deslocamento;
    if (arrival > window.startMin) {
      alerts.push(`Saída da origem às ${String(config.saida_origem)} mais ${deslocamento} min de deslocamento pode chegar após o início ${window.raw}.`);
    }
  } else if (saidaOrigem !== null && deslocamento === null) {
    alerts.push('Saída da origem configurada; informe deslocamento_min para comparar com o horário de início.');
  }

  if (alerts.length) alerts.push('Horário e deslocamento são estimativas configuráveis; o script não calcula rota ou transporte real.');
  return alerts;
}

// Núcleo da classificação: modalidade + CEP/bairro + janela de horário.
export function classify({ modalidade, dias, cep, bairro, trajeto, scheduleText = '' }) {
  const alertas = [];
  const mod = norm(modalidade);
  let days = Number.isFinite(dias) ? dias : (Number(dias) || 0);

  const rawCep = cep === undefined || cep === null ? '' : String(cep).trim();
  const cepDigits = rawCep.replace(/\D/g, '');
  let cepSelo = null;
  let prefix = '';

  if (rawCep) {
    if (/^\d{5}-?\d{3}$/.test(rawCep)) {
      cepSelo = 'cep_exato_vaga';
      prefix = cepDigits.slice(0, 3);
    } else if (/^\d{3}$/.test(rawCep)) {
      cepSelo = 'cep_prefixo';
      prefix = cepDigits;
    } else {
      alertas.push('CEP inválido ou incompleto: use 8 dígitos (com ou sem hífen) ou 3 dígitos de prefixo; o valor não foi usado para classificação.');
    }
  }

  if (mod === 'remoto') {
    return {
      classe: 'verde',
      motivo: 'Vaga remota: localização irrelevante.',
      acao: 'Seguir o fluxo normal.',
      alertas,
      selo_local: 'remoto',
    };
  }
  if (!mod) {
    alertas.push('Modalidade não informada: tratada como presencial 5x. Confirmar modalidade com a empresa.');
  }
  if (!days) days = 5;

  alertas.push(...buildScheduleAlerts(scheduleText, trajeto && trajeto.horarios ? trajeto.horarios : {}));

  let prefixZone = null;
  if (cepSelo && prefix) {
    if (trajeto.verde.has(prefix)) prefixZone = 'verde';
    else {
      const lim = trajeto.limitado.find((item) => item.prefixo === prefix);
      if (lim) prefixZone = { limite: lim };
      else if (trajeto.amarelo.has(prefix)) prefixZone = 'amarelo';
      else if (trajeto.vermelho.has(prefix)) prefixZone = 'vermelho';
      else prefixZone = 'desconhecido';
    }
  }

  const cepForaTabela = prefixZone === 'desconhecido';
  let zone = cepForaTabela ? null : prefixZone;

  const b = norm(bairro);
  let bairroMatch = false;
  if (!zone && b) {
    for (const [zona, nomes] of Object.entries(trajeto.bairros)) {
      if ((Array.isArray(nomes) ? nomes : []).some((nome) => norm(nome) === b)) {
        zone = zona === 'verde_limitado' ? { limite: { max_dias: 2 } } : zona;
        bairroMatch = true;
        break;
      }
    }
  }

  if (cepForaTabela && bairroMatch) {
    alertas.push('CEP com prefixo fora da tabela; classificação por bairro cadastrado.');
  }

  const seloLocal = bairroMatch ? 'estimado_por_bairro' : (cepSelo || 'indeterminado');

  if (cepForaTabela && !bairroMatch) {
    return {
      classe: 'amarelo',
      motivo: 'CEP fora da tabela do usuário: revisar manualmente (padrão seguro, nunca verde).',
      acao: 'Avaliar tempo de deslocamento, custo e encaixe de horário antes de seguir.',
      alertas,
      selo_local: cepSelo || 'indeterminado',
    };
  }

  if (!zone && !b) {
    return {
      classe: 'indefinido',
      motivo: 'Localização não informada (sem CEP/bairro).',
      acao: 'Pedir CEP ou bairro antes de decidir; nunca classificar às cegas.',
      alertas,
      selo_local: cepSelo || 'indeterminado',
    };
  }

  if (!zone && b) {
    return {
      classe: 'amarelo',
      motivo: 'Bairro fora da tabela do usuário: revisar manualmente ou informar CEP exato (padrão seguro, nunca verde).',
      acao: 'Confirmar CEP, tempo de deslocamento e custo antes de seguir.',
      alertas,
      selo_local: 'indeterminado',
    };
  }

  if (zone && typeof zone === 'object') {
    if (days > zone.limite.max_dias) {
      return {
        classe: 'amarelo',
        motivo: 'Faixa com limite: presencial ' + days + 'x/semana excede o máximo configurado (' + zone.limite.max_dias + 'x).',
        acao: 'Avaliar custo, tempo e encaixe de horário antes de decidir.',
        alertas,
        selo_local: seloLocal,
      };
    }
    return {
      classe: 'verde',
      motivo: 'Faixa alcançável até ' + zone.limite.max_dias + 'x/semana presencial.',
      acao: 'Seguir o fluxo normal.',
      alertas,
      selo_local: seloLocal,
    };
  }

  if (zone === 'verde') {
    return {
      classe: 'verde',
      motivo: 'Localização na faixa alcançável configurada.',
      acao: 'Seguir o fluxo normal.',
      alertas,
      selo_local: seloLocal,
    };
  }

  if (zone === 'amarelo') {
    if (days <= 2) {
      return {
        classe: 'amarelo',
        motivo: 'Híbrido ' + days + 'x/semana em faixa de avaliação: exige custo, tempo e horário.',
        acao: 'Avaliar custo/tempo e encaixe de horário antes de decidir.',
        alertas,
        selo_local: seloLocal,
      };
    }
    return {
      classe: 'vermelho',
      motivo: days + 'x/semana presencial em faixa de avaliação é proibitivo.',
      acao: 'Só seguir se for 100% remoto.',
      alertas,
      selo_local: seloLocal,
    };
  }

  if (zone === 'vermelho') {
    if (days <= 2) {
      return {
        classe: 'amarelo',
        motivo: 'Faixa proibitiva, mas 1-2x/semana ainda é avaliável.',
        acao: 'Avaliar custo/tempo antes de decidir.',
        alertas,
        selo_local: seloLocal,
      };
    }
    return {
      classe: 'vermelho',
      motivo: 'Faixa proibitiva configurada pelo usuário.',
      acao: 'Só seguir se for 100% remoto.',
      alertas,
      selo_local: seloLocal,
    };
  }

  return {
    classe: 'indefinido',
    motivo: 'Não classificável com os dados fornecidos.',
    acao: 'Pedir mais detalhes de localização.',
    alertas,
    selo_local: 'indeterminado',
  };
}

function isMain() {
  if (!process.argv[1]) return false;
  return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isMain()) {
  const args = process.argv.slice(2);
  const flag = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.error('Uso: node career-tools/commute-class.mjs --modalidade <remoto|hibrido|presencial> [--dias-presenciais N] [--cep CEP] [--bairro BAIRRO] [--in <arquivo-vaga>] [--config <arquivo>] [--json]');
    process.exit(2);
  }
  let trajeto;
  try {
    trajeto = loadTrajeto(flag('--config'));
  } catch (e) {
    fail(e.message);
  }
  let cepArg = flag('--cep');
  const inputFile = flag('--in');
  let inputAlerta = null;
  let scheduleText = '';
  if (!cepArg && inputFile) {
    try {
      const textoVaga = readFileSync(resolve(inputFile), 'utf8');
      scheduleText = textoVaga;
      const extraido = extractPublicCep(textoVaga);
      if (extraido.cep) cepArg = extraido.cep;
      else if (extraido.ambiguo) inputAlerta = 'CEP ambíguo no arquivo (' + extraido.origem + '): ' + extraido.candidatos + ' candidatos distintos; informe --cep.';
      else inputAlerta = 'Nenhum CEP público encontrado no arquivo; informe --cep ou --bairro.';
    } catch {
      fail('não foi possível ler o arquivo público passado em --in.');
    }
  }

  const out = classify({
    modalidade: flag('--modalidade'),
    dias: Number(flag('--dias-presenciais')) || undefined,
    cep: cepArg,
    bairro: flag('--bairro'),
    trajeto,
    scheduleText,
  });
  if (inputAlerta && out.selo_local !== 'remoto') out.alertas.push(inputAlerta);
  if (args.includes('--json')) console.log(JSON.stringify(out, null, 2));
  else console.log(`Classe: ${out.classe}\nMotivo: ${out.motivo}\nAção: ${out.acao}${out.alertas.length ? `\nAlertas:\n- ${out.alertas.join('\n- ')}` : ''}`);
}
