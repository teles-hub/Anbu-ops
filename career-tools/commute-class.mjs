#!/usr/bin/env node
// Classificador de trajeto 100% PARAMETRIZADO: Verde / Amarelo / Vermelho / Indefinido.
// Nenhuma cidade, prefixo de CEP ou dado pessoal embutido: a tabela vem de config.local.json
// (chave "trajeto"), criada pelo setup.mjs ou fornecida via --config.
// Uso: node career-tools/commute-class.mjs --modalidade <remoto|hibrido|presencial>
//      [--dias-presenciais N] [--cep CEP] [--bairro BAIRRO] [--config <config.local.json>] [--json]
// Exit: 0 com veredicto; 2 se faltar config/tabela (fail-closed: rode setup.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DEFAULT_CONFIG = process.env.ANBU_CONFIG || resolve(REPO_ROOT, 'config.local.json');

function fail(msg) {
  console.error(`commute-class: ${msg}`);
  process.exit(2);
}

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
  };
}

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function classify({ modalidade, dias, cep, bairro, trajeto }) {
  const alertas = [];
  const mod = norm(modalidade);
  let days = Number.isFinite(dias) ? dias : (Number(dias) || 0);
  if (mod === 'remoto') {
    return { classe: 'verde', motivo: 'Vaga remota: localização irrelevante.', acao: 'Seguir o fluxo normal.', alertas };
  }
  if (!mod) {
    alertas.push('Modalidade não informada: tratada como presencial 5x. Confirmar modalidade com a empresa.');
  }
  if (!days) days = 5;
  const digits = String(cep ?? '').replace(/\D/g, '');
  const prefix = digits ? digits.slice(0, 3) : '';
  let zone = null;
  if (prefix) {
    if (trajeto.verde.has(prefix)) zone = 'verde';
    else {
      const lim = trajeto.limitado.find((l) => l.prefixo === prefix);
      if (lim) zone = { limite: lim };
      else if (trajeto.amarelo.has(prefix)) zone = 'amarelo';
      else if (trajeto.vermelho.has(prefix)) zone = 'vermelho';
      else zone = 'desconhecido';
    }
  }
  const b = norm(bairro);
  if (!zone && b) {
    for (const [zona, nomes] of Object.entries(trajeto.bairros)) {
      if ((Array.isArray(nomes) ? nomes : []).some((n) => norm(n) === b)) {
        zone = zona === 'verde_limitado' ? { limite: { max_dias: 2 } } : zona;
        break;
      }
    }
  }
  if (!zone && !b) {
    return {
      classe: 'indefinido',
      motivo: 'Localização não informada (sem CEP/bairro).',
      acao: 'Pedir CEP ou bairro antes de decidir; nunca classificar às cegas.',
      alertas,
    };
  }
  if (zone === 'desconhecido') {
    return {
      classe: 'amarelo',
      motivo: 'CEP fora da tabela do usuário: revisar manualmente (padrão seguro, nunca verde).',
      acao: 'Avaliar tempo de deslocamento, custo e encaixe de horário antes de seguir.',
      alertas,
    };
  }
  const aula = `Confirmar encaixe com aulas/compromissos fixos do usuário (ver config.local.json).`;
  if (typeof zone === 'object') {
    if (days > zone.limite.max_dias) {
      return {
        classe: 'amarelo',
        motivo: `Faixa com limite: presencial ${days}x/semana excede o máximo configurado (${zone.limite.max_dias}x).`,
        acao: 'Avaliar custo, tempo e encaixe de horário antes de decidir.',
        alertas: [...alertas, aula],
      };
    }
    return {
      classe: 'verde',
      motivo: `Faixa alcançável até ${zone.limite.max_dias}x/semana presencial.`,
      acao: 'Seguir o fluxo normal.',
      alertas,
    };
  }
  if (zone === 'verde') {
    return { classe: 'verde', motivo: 'Localização na faixa alcançável configurada.', acao: 'Seguir o fluxo normal.', alertas: [...alertas, aula] };
  }
  if (zone === 'amarelo') {
    if (days <= 2) {
      return {
        classe: 'amarelo',
        motivo: `Híbrido ${days}x/semana em faixa de avaliação: exige custo, tempo e horário.`,
        acao: 'Avaliar custo/tempo e encaixe de horário antes de decidir.',
        alertas: [...alertas, aula],
      };
    }
    return { classe: 'vermelho', motivo: `${days}x/semana presencial em faixa de avaliação é proibitivo.`, acao: 'Só seguir se for 100% remoto.', alertas };
  }
  if (zone === 'vermelho') {
    if (days <= 2) {
      return { classe: 'amarelo', motivo: 'Faixa proibitiva, mas 1-2x/semana ainda é avaliável.', acao: 'Avaliar custo/tempo antes de decidir.', alertas: [...alertas, aula] };
    }
    return { classe: 'vermelho', motivo: 'Faixa proibitiva configurada pelo usuário.', acao: 'Só seguir se for 100% remoto.', alertas };
  }
  return { classe: 'indefinido', motivo: 'Não classificável com os dados fornecidos.', acao: 'Pedir mais detalhes de localização.', alertas };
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
    console.error('Uso: node career-tools/commute-class.mjs --modalidade <remoto|hibrido|presencial> [--dias-presenciais N] [--cep CEP] [--bairro BAIRRO] [--config <arquivo>] [--json]');
    process.exit(2);
  }
  let trajeto;
  try {
    trajeto = loadTrajeto(flag('--config'));
  } catch (e) {
    fail(e.message);
  }
  const out = classify({
    modalidade: flag('--modalidade'),
    dias: Number(flag('--dias-presenciais')) || undefined,
    cep: flag('--cep'),
    bairro: flag('--bairro'),
    trajeto,
  });
  if (args.includes('--json')) console.log(JSON.stringify(out, null, 2));
  else console.log(`Classe: ${out.classe}\nMotivo: ${out.motivo}\nAção: ${out.acao}${out.alertas.length ? `\nAlertas:\n- ${out.alertas.join('\n- ')}` : ''}`);
}
