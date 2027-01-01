#!/usr/bin/env node
// [CT/GX] Suíte offline do check-facts-ptbr (números, cargas, siglas e ruído).
// Entrada: node career-tools/test_check_facts_ptbr.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Auto-checagem do check-facts-ptbr (TDD: rode antes e depois de implementar).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const checker = join(here, 'check-facts-ptbr.mjs');
const dir = mkdtempSync(join(tmpdir(), 'facts-ptbr-'));

function run(docName, docContent, opts = {}) {
  const docPath = join(dir, docName);
  writeFileSync(docPath, docContent, 'utf8');
  const args = [checker, docPath, '--json'];
  if (opts.source !== undefined) {
    const srcPath = join(dir, opts.sourceName || 'src.md');
    writeFileSync(srcPath, opts.source, 'utf8');
    args.push('--source', srcPath);
  }
  if (opts.facts !== undefined) {
    const factsPath = join(dir, opts.factsName || 'facts.json');
    writeFileSync(factsPath, typeof opts.facts === 'string' ? opts.facts : JSON.stringify(opts.facts), 'utf8');
    args.push('--facts', factsPath);
  }
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: dir });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* erro de execução pode não ter JSON */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

// 1. HTML com tag no meio e entidade: 3 projetos com fonte → pass
let r = run('ok.html', '<p>Tenho 3 <strong>projetos</strong> e 40% de conclusão.</p>', {
  source: 'Tenho 3 projetos e 40% de conclusão.',
});
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'pass');
assert.ok(r.json.checked >= 2);

// 2. "5 projetos" sem fonte → fail exit 1
r = run('bad.html', '<p>Tenho 5 projetos.</p>', { source: 'Tenho 3 projetos.' });
assert.equal(r.status, 1, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'fail');
assert.ok(r.json.violations.length >= 1);

// 3. R$ 5.000 e 40% com fonte → pass; valores diferentes sem fonte → fail
r = run('brl-ok.md', 'Recebi R$ 5.000 e 40% de desconto.', { source: 'R$ 5.000 e 40% de desconto.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('brl-bad.md', 'Recebi R$ 7.000 e 55% de desconto.', { source: 'R$ 5.000 e 40% de desconto.' });
assert.equal(r.status, 1);
assert.ok(r.json.violations.length >= 2);

// 4. Frase proibida → fail mesmo com fonte
r = run('forbidden.md', 'Profissional com anos de experiência.', {
  source: 'Profissional com anos de experiência.',
  facts: { forbidden_phrases: ['anos de experiência'], warn_phrases: [] },
});
assert.equal(r.status, 1);
assert.equal(r.json.verdict, 'fail');

// 5. warn_phrases → warning mas exit 0
r = run('warn.md', 'Experiência sólida em Java.', {
  source: 'Experiência sólida em Java.',
  facts: { forbidden_phrases: [], warn_phrases: ['experiência sólida'] },
});
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'pass');
assert.ok(r.json.warnings.length >= 1);

// 6. Ruído: versões, datas, CEP, telefone → sem falso positivo
const noise = 'Java 21, ExemploMod 2.4.1, MySQL 8, Engine 3.2.1, CEP 000xx, jun/2031, +55 00 00000-0000, v2.4.1.';
r = run('noise.md', noise, { source: noise });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.checked, 0, JSON.stringify(r.json));

// 6b. Cargas horárias são fatos verificáveis: com fonte passam, inventadas (80h) falham
r = run('carga-ok.md', 'Curso de 440 horas e suporte 24h.', { source: 'Carga horária: 440 horas; suporte 24h.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'pass');
assert.ok(r.json.checked >= 2, JSON.stringify(r.json));

r = run('carga-bad.md', 'Curso de 80 horas.', { source: 'Curso de 440h.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.equal(r.json.verdict, 'fail');
assert.ok(r.json.violations.some((v) => v.text === '80h'), JSON.stringify(r.json));

r = run('carga-allow.md', 'Curso de 80h.', {
  source: 'Nada declarado.',
  facts: { allow_metrics: [{ claim: '80h', source: 'certificado-curso.pdf' }] },
});
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('carga-allow-no-source.md', 'Curso de 80h.', {
  source: 'Nada declarado.',
  facts: { allow_metrics: [{ claim: '80h' }] },
});
assert.equal(r.status, 2, r.stdout + r.stderr);

// 6c. "módulos"
r = run('modulos-ok.md', 'Curso em 5 módulos.', { source: 'Curso em 5 módulos.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('modulos-bad.md', 'Curso em 7 módulos.', { source: 'Curso em 5 módulos.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === '7 modulos'), JSON.stringify(r.json));

// 6d. Decimais e milhares pt-BR: 1,5x e 1.000
r = run('decimal-ok.md', 'Ganho de 1,5x no tempo.', { source: 'Ganho de 1,5x no tempo.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('decimal-bad.md', 'Ganho de 1,5x no tempo.', { source: 'Ganho de 2x no tempo.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
r = run('milhar-ok.md', 'Atendi 1.000 usuários.', { source: 'Atendi 1000 usuários.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('milhar-bad.md', 'Atendi 2.000 usuários.', { source: 'Atendi 1.000 usuários.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === '2000 usuarios'), JSON.stringify(r.json));
r = run('brl-milhar-ok.md', 'Bolsa de R$ 1.000.', { source: 'Bolsa de R$ 1.000.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('brl-milhar-bad.md', 'Bolsa de R$ 1.000.', { source: 'Bolsa de R$ 500.' });
assert.equal(r.status, 1, r.stdout + r.stderr);

// 6e. HTML com métrica/carga válida + e-mail/URL/telefone vizinhos: checked >= 1 e pass
const htmlMix = '<p>Contato: <a href="mailto:contato@example.com">contato@example.com</a>; '
  + 'site <a href="https://example.com/x">https://example.com/x</a>; tel +55 00 00000-0000. '
  + 'Curso de 440h em 5 módulos, ganho de 1,5x com 1.000 usuários.</p>';
r = run('html-valido.html', htmlMix, { source: 'Curso de 440h em 5 módulos, ganho de 1,5x com 1.000 usuários.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'pass');
assert.ok(r.json.checked >= 4, JSON.stringify(r.json));

// 7. Números por extenso normalizam contra a fonte ("três projetos" ~ "3 projetos")
r = run('words-ok.md', 'Desenvolvi três projetos.', { source: 'Desenvolvi 3 projetos.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('words-bad.md', 'Desenvolvi cinco projetos.', { source: 'Desenvolvi 3 projetos.' });
assert.equal(r.status, 1);

// 8. "dois anos" com e sem fonte
r = run('anos-ok.md', 'Tenho dois anos de estudo.', { source: '2 anos de estudo.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('anos-bad.md', 'Tenho dois anos de estudo.', { source: 'Sem histórico.' });
assert.equal(r.status, 1);

// 9. Quantificador vago "dezenas de projetos"
r = run('vague-bad.md', 'Já ajudei dezenas de projetos.', { source: 'Projetos acadêmicos.' });
assert.equal(r.status, 1, r.stdout);
r = run('vague-ok.md', 'Já ajudei dezenas de projetos.', { source: 'Ajudei dezenas de projetos.' });
assert.equal(r.status, 0, r.stderr + r.stdout);

// 10. allow_metrics com source/evidência libera; sem source ou string crua → exit 2
r = run('allow.md', 'Tenho 5 projetos.', {
  source: 'Nada aqui.',
  facts: { allow_metrics: [{ claim: '5 projetos', source: 'cv.md: seção Projetos' }] },
});
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('allow-no-source.md', 'Tenho 5 projetos.', {
  source: 'Nada.',
  facts: { allow_metrics: [{ claim: '5 projetos' }] },
});
assert.equal(r.status, 2, r.stdout + r.stderr);
r = run('allow-string.md', 'Tenho 5 projetos.', {
  source: 'Nada.',
  facts: { allow_metrics: ['5 projetos'] },
});
assert.equal(r.status, 2, r.stdout + r.stderr);

// 11. Entidades HTML e markdown fence
r = run('entities.html', '<p>Tenho 3&nbsp;projetos.</p>', { source: 'Tenho 3 projetos.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('fence.md', 'Texto real.\n```\n99 projetos inventados\n```\nFim.', { source: 'Texto real e fim.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.checked, 0);

// 12. Erros de execução → exit 2
r = spawnSync(process.execPath, [checker, join(dir, 'nao-existe.html'), '--json'], { encoding: 'utf8' });
assert.equal(r.status, 2);
r = run('badjson.md', '3 projetos', { source: '3 projetos', facts: '{ not json' });
assert.equal(r.status, 2, r.stdout + r.stderr);

// 13. Siglas ALL-CAPS: fonte (case-insensitive), allow_siglas com evidência ou whitelist
r = run('sigla-ok.md', 'Trabalho com AWS.', { source: 'Trabalho com AWS na equipe.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.verdict, 'pass');
assert.ok(r.json.checked >= 1, JSON.stringify(r.json));
r = run('sigla-bad.md', 'Dominei K8S.', { source: 'Uso Docker Compose.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === 'K8S'), JSON.stringify(r.json));
r = run('sigla-allow.md', 'Dominei K8S.', {
  source: 'Uso Docker Compose.',
  facts: { allow_siglas: [{ name: 'K8S', source: 'certificado-k8s.pdf' }] },
});
assert.equal(r.status, 0, r.stderr + r.stdout);
r = run('sigla-allow-no-source.md', 'Dominei K8S.', {
  source: 'Uso Docker Compose.',
  facts: { allow_siglas: [{ name: 'K8S' }] },
});
assert.equal(r.status, 2, r.stdout + r.stderr);
r = run('sigla-whitelist.md', 'PDF de 1 página pelo CEP dos Correios.', { source: 'Documento padrão.' });
assert.equal(r.status, 0, r.stderr + r.stdout);
assert.equal(r.json.checked, 0, JSON.stringify(r.json));

// 13b. Equivalência controlada: AI↔IA, CI↔integração contínua, ATS↔rastreamento de candidaturas
r = run('equiv-ai-ok.md', 'Estudo AI aplicada.', { source: 'Estudo IA aplicada.' });
assert.equal(r.status, 0, r.stdout + r.stderr);
r = run('equiv-ai-bad.md', 'Estudo AI aplicada.', { source: 'Estudo backend.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
r = run('equiv-ci-ok.md', 'Uso CI no projeto.', { source: 'Uso integração contínua no projeto.' });
assert.equal(r.status, 0, r.stdout + r.stderr);
r = run('equiv-ats-ok.md', 'Currículo pensado para ATS.', { source: 'Sistema de rastreamento de candidaturas.' });
assert.equal(r.status, 0, r.stdout + r.stderr);
r = run('equiv-ats-bad.md', 'Currículo pensado para ATS.', { source: 'Currículo em Markdown.' });
assert.equal(r.status, 1, r.stdout + r.stderr);

// 13c. Siglas mistas (K8s, S3, EC2, ES6, E2E, B2B), ATS +"rastreamento de candidatos", 'iu'->'u' para OS vs "os sistemas"
r = run('sigla-k8s-bad.md', 'Deploy em K8s no cluster.', { source: 'Deploy em Docker.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === 'K8s'), JSON.stringify(r.json));

r = run('sigla-k8s-ok.md', 'Deploy em K8s no cluster.', { source: 'Cluster K8s em produção.' });
assert.equal(r.status, 0, r.stdout + r.stderr);

r = run('siglas-mistas-ok.md', 'Uso S3, EC2, ES6, E2E e B2B.', { source: 'Arquitetura com S3, EC2, ES6, testes E2E e modelo B2B.' });
assert.equal(r.status, 0, r.stdout + r.stderr);

r = run('ruido-versoes-datas.md', 'Versão v1.0 e v0.2 em 2026 com 2kg e 50MB.', { source: 'Texto genérico.' });
assert.equal(r.status, 0, r.stdout + r.stderr);
assert.equal(r.json.checked, 0, JSON.stringify(r.json));

r = run('equiv-ats-candidatos-ok.md', 'Otimizado para ATS.', { source: 'Sistema de rastreamento de candidatos.' });
assert.equal(r.status, 0, r.stdout + r.stderr);

r = run('sigla-os-case-sensitive-bad.md', 'Suporte a OS variado.', { source: 'Testamos os sistemas no servidor.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === 'OS'), JSON.stringify(r.json));

// 13d. Siglas com dígito/minúscula aceitam fonte em caixa baixa, preservando fronteiras
r = run('sigla-k8s-lower-ok.md', 'Deploy em K8s no cluster.', { source: 'Cluster k8s em produção.' });
assert.equal(r.status, 0, r.stdout + r.stderr);

r = run('siglas-mistas-lower-ok.md', 'Uso S3, EC2 e E2E.', { source: 'Arquitetura com s3, ec2 e testes e2e.' });
assert.equal(r.status, 0, r.stdout + r.stderr);

r = run('sigla-k8s-boundary-bad.md', 'Deploy em K8s no cluster.', { source: 'Cluster k8sx em produção.' });
assert.equal(r.status, 1, r.stdout + r.stderr);
assert.ok(r.json.violations.some((v) => v.text === 'K8s'), JSON.stringify(r.json));

// 14. Multiplicador "2x" sem fonte falha; com fonte passa
r = run('mult-bad.md', 'API 2x mais rápida.', { source: 'API rápida.' });
assert.equal(r.status, 1);
r = run('mult-ok.md', 'API 2x mais rápida.', { source: 'API 2x mais rápida.' });
assert.equal(r.status, 0, r.stderr + r.stdout);

// 15. Fonte padrão (career-data/cv.md) e config padrão não quebram sem flags explícitas
const defaultFacts = JSON.parse(readFileSync(join(here, 'templates', 'cv-facts.example.json'), 'utf8'));
assert.ok(Array.isArray(defaultFacts.allow_metrics));
assert.ok(Array.isArray(defaultFacts.allow_siglas));

rmSync(dir, { recursive: true, force: true });
console.log('test_check_facts_ptbr: ok');
