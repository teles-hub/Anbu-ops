#!/usr/bin/env node
// [CT/GX] Suíte offline das skills li-human (humanize->check-facts, fixtures em %TEMP%).
// Entrada: node career-tools/test_li_skills.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Auto-checagem das skills/ + AGENTS.md + guarda funcional + encadeado
// humanize→check-facts (tudo com fixtures fictícias em %TEMP%).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const tmp = mkdtempSync(join(tmpdir(), 'li-skills-anbu-'));
const runPy = (args) => spawnSync(process.execPath, [join(here, 'run-python.mjs'), ...args], { encoding: 'utf8' });
const runNode = (args, opts = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: opts.cwd || root, input: opts.input });
const { resolvePython } = await import('./run-python.mjs');

try {
  // 1. skills/li-human completa e coerente
  const skill = readFileSync(join(root, 'skills', 'li-human', 'SKILL.md'), 'utf8');
  assert.ok(/^---\nname: li-human\n/m.test(skill), 'frontmatter name: li-human');
  assert.ok(skill.includes('description:'), 'frontmatter description');
  assert.ok(skill.includes('run-python.mjs'), 'invoca via run-python');
  assert.ok(!/python3\s+\w/.test(skill), 'sem python3 solto');
  assert.ok(!/python\s+humanize/.test(skill), 'sem python solto');
  for (const f of ['humanize.py', 'detect.py', 'slop.json']) {
    assert.ok(existsSync(join(root, 'skills', 'li-human', f)), 'falta ' + f);
  }
  const slop = JSON.parse(readFileSync(join(root, 'skills', 'li-human', 'slop.json'), 'utf8'));
  assert.ok(slop.words.length + slop.phrases.length >= 100, 'léxico >= 100 termos');
  const lexicon = JSON.stringify(slop).toLowerCase();
  for (const term of ['robusto', 'escalável', 'mergulhe', 'transformador', 'alavancar']) {
    assert.ok(lexicon.includes(term), 'léxico sem: ' + term);
  }
  assert.ok(slop.structures.length >= 11, 'estruturas >= 11');

  // 2. AGENTS.md com os 4 mandatos
  const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  assert.ok(/onboarding/i.test(agents), 'AGENTS: onboarding');
  assert.ok(/1ª|primeira/i.test(agents), 'AGENTS: 1ª execução');
  assert.ok(agents.includes('contato.local.json'), 'AGENTS: proibição contato');
  assert.ok(agents.includes('posting-guard'), 'AGENTS: pipeline guard');
  assert.ok(agents.includes('render-cv-local'), 'AGENTS: pipeline render');
  assert.ok(agents.includes('check-facts'), 'AGENTS: pipeline check-facts');
  assert.ok(agents.includes('humanize'), 'AGENTS: pipeline humanizador');
  assert.ok(agents.includes('Sim / Básico / Não') || agents.includes('Sim/Básico/Não'), 'AGENTS: perguntar antes de keyword');
  assert.ok(/nunca\W+(pe[çc]a|pedir|solicit[ea])|n[ãa]o\s+(pedir|pe[çc]a|solicit[ea])/i.test(agents), 'AGENTS: nunca pedir contato no chat');

  // 3. Guarda funcional com limpeza do temporário (HTML malicioso fictício)
  const malicioso = join(tmp, 'malicioso.html');
  writeFileSync(malicioso, '<html><body><p>Vaga de dev com\u200Bcaractere invisível.</p></body></html>', 'utf8');
  const g = runNode([join(here, 'posting-guard.mjs'), '--in', malicioso, '--html', '--strict', '--json']);
  assert.equal(g.status, 3, g.stdout + g.stderr);
  assert.equal(JSON.parse(g.stdout).integrity, 'flagged');
  rmSync(malicioso, { force: true });
  assert.ok(!existsSync(malicioso), 'temporário deve ser removido após o veredito');
  const g2 = runNode([join(here, 'posting-guard.mjs'), '--in', join(tmp, 'nao-existe.txt'), '--strict', '--verdict']);
  assert.equal(g2.status, 2, g2.stdout + g2.stderr);
  const relName = 'relativo.html';
  writeFileSync(join(tmp, relName), '<html><body><p>Vaga limpa.</p></body></html>', 'utf8');
  const g3 = runNode([join(here, 'posting-guard.mjs'), '--in', relName, '--html', '--strict', '--verdict'], { cwd: tmp });
  assert.equal(g3.status, 0, g3.stdout + g3.stderr);

  // 3b. detect.py --cv: sem exigência de 1ª pessoa e sem falso positivo de tríade técnica
  const cvText = 'Curso de 440 horas em Java, Python e SQL. Projeto com Node.js 22 e ExemploMod 2.4.1 em Windows e Ubuntu. '
    + 'Análise de dados com Pandas, NumPy e Matplotlib. Documentação ABNT para a disciplina Usabilidade, Interface e UX no Senac. '
    + 'Repositório em github.com/teles-hub com integração contínua e validação factual. Inglês intermediário.';
  const cvDetectFile = join(tmp, 'cv-detect.txt');
  writeFileSync(cvDetectFile, cvText, 'utf8');
  const detDefault = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), cvDetectFile, '--json']).stdout);
  const detCv = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), cvDetectFile, '--cv', '--json']).stdout);
  assert.ok(detDefault.checks.VOICE.score < 55, 'sem --cv a voz sem pronomes deve ser penalizada');
  assert.ok(detCv.checks.VOICE.score >= 55, '--cv não deve penalizar currículo técnico');
  const randCv = 'Projeto prioriza itens, fluidos e energia.';
  const randDetectFile = join(tmp, 'rand-detect.txt');
  writeFileSync(randDetectFile, randCv + ' ' + cvText, 'utf8');
  const detCv2 = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), randDetectFile, '--cv', '--json']).stdout);
  assert.ok(detCv2.checks.VOICE.score < detCv.checks.VOICE.score, 'tríade real de palavras comuns continua tell no modo --cv');

  // 3b-2. --cv: tríades de stack minúsculas não são tell; modo padrão continua estrito
  const stackText = 'Stack atual: python, sql e git no dia a dia. Automação com java, spring e docker nas rotinas de deploy. '
    + 'Front com html, css e js nas telas internas. Versionamento, testes e integração contínua no repositório privado.';
  const stackFile = join(tmp, 'stack-detect.txt');
  writeFileSync(stackFile, stackText, 'utf8');
  const stackDefault = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), stackFile, '--json']).stdout);
  const stackCv = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), stackFile, '--cv', '--json']).stdout);
  assert.ok(stackDefault.checks.VOICE.score < 55, 'sem --cv as tríades contam como tell');
  assert.ok(stackCv.checks.VOICE.score >= 55, '--cv não deve penalizar listas técnicas minúsculas');

  // 3b-3. Determinístico sem --cv: BURST/SPEC bons, 0 marcas de 1ª pessoa → não pode PASS
  const neutro = 'O time da Contabilize fechou o relatório de março em 3 dias. Ficou pronto agora. '
    + 'A fila de chamados caiu de 120 para 40 em duas semanas, sem retrabalho. Sem bug novo. '
    + 'O cliente da Vila Prudente aprovou o orçamento de R$ 12 mil na reunião de sexta. Duas entregas seguidas.';
  const neutroFile = join(tmp, 'neutro-detect.txt');
  writeFileSync(neutroFile, neutro, 'utf8');
  const neutroDet = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), neutroFile, '--json']).stdout);
  assert.equal(neutroDet.checks.BURSTINESS.score, 91.9);
  assert.equal(neutroDet.checks.SPECIFICITY.score, 100.0);
  assert.equal(neutroDet.checks.VOICE.score, 54.0, '0 marcas de 1ª pessoa → VOICE limitada a 54');
  assert.equal(neutroDet.human_score, 75.1);
  assert.equal(neutroDet.verdict, 'REVIEW');
  console.log('detect sem --cv (neutro 0 voz): antes VOICE=60.0 nota=78.2 PASS -> depois VOICE='
    + neutroDet.checks.VOICE.score + ' nota=' + neutroDet.human_score + ' ' + neutroDet.verdict);

  // 3b-4. PT-BR com 1ª pessoa implícita (sem "eu") não é punido por falta de voz
  const implicito = 'Testei o fluxo da Contabilize e fiz o relatório de março em 3 dias. Ficou pronto agora. '
    + 'Ajustei a fila de chamados e caí de 120 para 40 em duas semanas, sem retrabalho. Sem bug novo. '
    + 'Criei o orçamento de R$ 12 mil para o cliente da Vila Prudente na reunião de sexta. Duas entregas seguidas.';
  assert.ok(!/\beu\b/i.test(implicito), 'fixture não deve conter "eu"');
  const implicitoFile = join(tmp, 'implicito-detect.txt');
  writeFileSync(implicitoFile, implicito, 'utf8');
  const implicitoDet = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), implicitoFile, '--json']).stdout);
  assert.ok(implicitoDet.checks.VOICE.score > 60, 'verbos de 1ª pessoa implícita contam como voz: ' + implicitoDet.checks.VOICE.score);
  assert.equal(implicitoDet.verdict, 'PASS');
  console.log('detect sem --cv (1ª pessoa implícita, sem "eu"): VOICE=' + implicitoDet.checks.VOICE.score
    + ' nota=' + implicitoDet.human_score + ' ' + implicitoDet.verdict);

  // 3b-5. --cv não penaliza ausência de 1ª pessoa (mesmo texto neutro)
  const neutroCv = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), neutroFile, '--cv', '--json']).stdout);
  assert.ok(neutroCv.checks.VOICE.score >= 55, '--cv sem 1ª pessoa não é penalizado');
  assert.equal(neutroCv.verdict, 'PASS');
  console.log('detect --cv (neutro): VOICE=' + neutroCv.checks.VOICE.score + ' nota=' + neutroCv.human_score + ' ' + neutroCv.verdict);

  // 3b-6. hashtag-wall (slop.json structures) em execução real:
  // 7 hashtags não formam muro; 8 formam; caso realista com acentos e vírgulas conta.
  const wallStructures = (text, name) => {
    const p = join(tmp, name);
    writeFileSync(p, text, 'utf8');
    const out = JSON.parse(runPy([join(root, 'skills', 'li-human', 'humanize.py'), p, '--json']).stdout);
    return (out.report.structures || []).filter((s) => s.name === 'Muro de hashtags');
  };
  const tags7 = ['#Fila', '#Suporte', '#Atendimento', '#Estágio', '#Júnior', '#TI', '#Vagas'];
  const tags8 = [...tags7, '#Carreira'];
  const tagsReal = ['#Programação', '#Java', '#Estágio', '#Júnior', '#Suporte', '#Vagas', '#Carreira', '#DevBR'];
  const wallBase = 'Post do time sobre o app interno de atendimento da fila. ';
  assert.equal(wallStructures(wallBase + tags7.join(' '), 'wall7.txt').length, 0, '7 hashtags não formam muro');
  assert.equal(wallStructures(wallBase + tags8.join(' '), 'wall8.txt').length, 1, '8 hashtags formam muro');
  assert.equal(wallStructures(wallBase + tagsReal.join(', '), 'wall-real.txt').length, 1, 'muro com vírgulas e acentos deve contar');
  // detect.py aplica a mesma regra: 8 hashtags somam exatamente 1 tell estrutural.
  const tellsOf = (text, name) => {
    const p = join(tmp, name);
    writeFileSync(p, text, 'utf8');
    const det = JSON.parse(runPy([join(root, 'skills', 'li-human', 'detect.py'), p, '--json']).stdout);
    const m = /(\d+) tell\(s\) estrutural/.exec(det.checks.VOICE.detail);
    assert.ok(m, 'VOICE deve reportar tells estruturais: ' + det.checks.VOICE.detail);
    return Number(m[1]);
  };
  const tellBase = neutro + ' ';
  const t7 = tellsOf(tellBase + tags7.join(' '), 'tell7.txt');
  const t8 = tellsOf(tellBase + tags8.join(' '), 'tell8.txt');
  assert.equal(t8, t7 + 1, '8 hashtags adicionam exatamente 1 tell (hashtag-wall)');

  // 3b-7. detect.py em modo before/after (2 arquivos): lista JSON, vereditos e delta.
  const pair = runPy([join(root, 'skills', 'li-human', 'detect.py'), neutroFile, implicitoFile, '--json']);
  assert.equal(pair.status, 0, pair.stdout + pair.stderr);
  const pairJson = JSON.parse(pair.stdout);
  assert.ok(Array.isArray(pairJson) && pairJson.length === 2, 'modo 2 arquivos devolve lista de 2 payloads');
  assert.equal(pairJson[0].verdict, 'REVIEW');
  assert.equal(pairJson[1].verdict, 'PASS');
  assert.ok(pairJson[1].human_score > pairJson[0].human_score, 'after deve superar before');

  // 3c. humanize.py grava LF mesmo no Windows
  const hIn = join(tmp, 'lf-in.txt');
  const hOut = join(tmp, 'lf-out.txt');
  writeFileSync(hIn, 'Linha um.\nLinha dois.\n', 'utf8');
  const hLf = runPy([join(root, 'skills', 'li-human', 'humanize.py'), hIn, '-o', hOut]);
  assert.equal(hLf.status, 0, hLf.stdout + hLf.stderr);
  assert.ok(!readFileSync(hOut).includes(0x0d), 'humanize deve gravar LF no Windows');

  // 3c-2. humanize.py preserva URLs http/https mesmo reescrevendo o texto ao redor.
  const urlIn = join(tmp, 'url-in.txt');
  const urlOut = join(tmp, 'url-out.txt');
  const urlHttps = 'https://exemplo.com.br/vagas/123?origem=linkedin&utm_source=post';
  const urlHttp = 'http://git-espelho.local/repo.git';
  writeFileSync(urlIn, 'Documentação robusta e escalável em ' + urlHttps + ' com espelho em ' + urlHttp + '.\n', 'utf8');
  const hUrl = runPy([join(root, 'skills', 'li-human', 'humanize.py'), urlIn, '-o', urlOut]);
  assert.equal(hUrl.status, 0, hUrl.stdout + hUrl.stderr);
  const urlTxt = readFileSync(urlOut, 'utf8');
  assert.ok(urlTxt.includes(urlHttps), 'URL https deve sair intacta');
  assert.ok(urlTxt.includes(urlHttp), 'URL http deve sair intacta');

  // 4. Encadeado humanize → check-facts (números intactos após humanização)
  const fonte = 'Curso de 440 horas em 5 módulos para 1.000 usuários.';
  const fontePath = join(tmp, 'cadeia-fonte.md');
  writeFileSync(fontePath, fonte, 'utf8');
  const chain = (draftBody, expectExit, label, nums) => {
    const draft = join(tmp, label + '.md');
    const clean = join(tmp, label + '-limpo.md');
    writeFileSync(draft, draftBody, 'utf8');
    const h = runPy([join(root, 'skills', 'li-human', 'humanize.py'), draft, '-o', clean]);
    assert.equal(h.status, 0, h.stdout + h.stderr);
    const cleanTxt = readFileSync(clean, 'utf8');
    for (const n of nums) assert.ok(cleanTxt.includes(n), `número ${n} alterado pela humanização`);
    const cf = runNode([join(here, 'check-facts-ptbr.mjs'), clean, '--source', fontePath, '--json']);
    assert.equal(cf.status, expectExit, cf.stdout + cf.stderr);
  };
  const vicios = ' Experiência robusta e transformadora, no mundo atual.';
  chain('Curso de 440 horas em 5 módulos para 1.000 usuários.' + vicios + '\u200B', 0, 'cadeia-ok', ['440', '5', '1.000']);
  chain('Curso de 80 horas em 5 módulos para 1.000 usuários.' + vicios, 1, 'cadeia-bad', ['80', '5', '1.000']);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log('test_li_skills: ok');
