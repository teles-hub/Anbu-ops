# Banca de 8 Avaliadores

Protocolo de rigor máximo para currículo: a banca **tenta reprovar**, não
elogiar. Siga as etapas em ordem; não pule a Etapa 0 nem o pipeline da Etapa 3.

## Privacidade (inviolável)

- **Nunca pedir telefone, e-mail pessoal ou endereço/CEP no chat.** Se o
  usuário colar, recuse educadamente e aponte para
  `node career-tools/setup.mjs` (grava `career-data/contato.local.json` direto
  no disco, sem eco).
- O currículo usa apenas os marcadores `{{TELEFONE}}` e `{{EMAIL}}`.
  `career-tools/render-cv-local.mjs` injeta esses valores localmente e grava o
  **Markdown** final (sem expor o contato para a IA). **A IA nunca lê
  `career-data/contato.local.json`.**
- A compilação para **PDF de 1 página ATS** é uma etapa separada do
  `render-cv-local.mjs` e exige um motor configurado (`pdf_engine` diferente de
  `"nenhum"`); o kit atual não implementa esse motor.
- Nenhum dado pessoal real entra no texto analisado, no diff ou no commit.

## Etapa 0 — Verificação obrigatória (antes da banca)

Acione `skills/verificacao-vaga.md` **antes de qualquer avaliação**:

1. `node career-tools/posting-guard.mjs --in <arquivo> [--html] --strict --verdict`
   (ou `--strict --json`; mutuamente exclusivos). `exit 0` segue; `exit 3`
   para e pede revisão humana; outro exit é erro. Se o site bloquear leitura
   automática, **pedir o texto da vaga e parar até receber**.
2. Conferir portal confiável (LinkedIn, Gupy, Indeed, Glassdoor, Catho,
   Vagas.com, InfoJobs, Greenhouse, Lever, Workday ou site oficial de carreiras);
   alertar sobre link encurtado, formulário estranho ou site desconhecido.
3. Checagem anti-spam / vaga fantasma (empresa existe? site/LinkedIn oficial?
   repost suspeito?).
4. **Resumo curto da empresa** (o que faz, setor/produto principal) antes de
   decidir se vale gerar currículo.
5. Veredito preliminar sincero: **Vale aplicar / Risco / Pular** com nota real.
   Se for **Pular**, pare aqui e diga ao usuário para não perder tempo.

## Etapa 1 — Banca de 8 Avaliadores (rigor máximo: tentar REPROVAR)

Avalie o currículo **atual** contra a vaga verificada, sem benefício da dúvida.

### Avaliador 1 — ATS / Triagem Automática

Tabela obrigatória:

| Palavra-chave da Vaga | Status: PRESENTE / AUSENTE / SINÔNIMO |
|---|---|

- **Nota:** 0–100% (cobertura real das palavras-chave relevantes, ponderada
  pelas exigências centrais da vaga).
- **Veredito:** `[PASSA]` ou `[BARRADO]` + **motivo em 1 frase**.
- Regra: palavra-chave só conta como `PRESENTE` se estiver ligada a um fato
  real; `SINÔNIMO` exige equivalência legítima e deve ser justificada.

### Avaliador 2 — Gestora / Líder Técnica (Scanner de 30s)

Em 30 segundos de leitura:

- **O que chamou atenção imediata** (máximo 3 itens, concretos).
- **O que passou despercebido** (informação relevante escondida ou ausente).
- **Veredito:** `[CHAMARIA PARA ENTREVISTA]` ou `[NÃO CHAMARIA]` +
  **justificativa** objetiva.

### Avaliadores 3 a 8 — Cada um com nota 0–10 + impressão inicial em 1 frase + 3 maiores problemas

| # | Avaliador | Foco do ataque |
|---|---|---|
| 3 | Futuro Chefe Direto | Entrega real, autonomia, proximidade com o dia a dia da equipe |
| 4 | Dev/Analista Sênior | Profundidade técnica, qualidade do que foi feito, consistência da stack |
| 5 | Recrutadora de RH | Clareza, aderência ao pedido, coerência de trajetória e expectativa |
| 6 | Candidato Concorrente | O que outro candidato com o mesmo perfil tem a mais |
| 7 | Gestor de Orçamento/Diretor | Custo de contratação x retorno, senioridade e risco de ramp-up |
| 8 | Especialista em Cultura & Soft Skills | Comunicação, colaboração e evidências de comportamento (sem inventar) |

Formato de cada um:

```text
Avaliador N — <nome>: <nota>/10
Impressão inicial: <1 frase>
3 maiores problemas:
1. <problema concreto, ligado à vaga>
2. <problema concreto, ligado à vaga>
3. <problema concreto, ligado à vaga>
```

## Etapa 2 — Diagnóstico Unificado

1. **Matriz de Incompatibilidade** com nível **Alta / Média / Baixa** por item
   (ex.: requisito técnico, senioridade, modalidade/trajeto, setor, expectativa
   de portfólio), com a evidência que sustenta cada nível.
2. **Gap Analysis sincero:** o que falta de verdade, separando
   "falta no currículo (mas existe no perfil)" de "não possui / não comprovado".
   Nunca disfarce lacuna com palavra bonita.
3. **Veredito final:** **Vale aplicar / Risco / Pular**, com nota real e
   justificativa. Se a banca reprovar por incompatibilidade alta e não
   remediável, recomende **Pular** — não otimize currículo para vaga que não
   compensa.

## Etapa 3 — Reestruturação do Currículo (versão otimizada para a empresa)

Só execute se o veredito não for **Pular**.

- **Zero fato, curso, métrica ou sigla inventada.** Onde faltar número ou
  detalhe, escreva literalmente `[PREENCHER: orientação do que medir]`.
- **Palavras-chave da vaga entram apenas se forem reais** (baterem com
  `career-data/cv.md`, projetos ou inventário de `config.local.json`).
  Se faltar tecnologia pedida pela vaga, **perguntar antes**:
  `Sim / Básico / Não` — e só incluir após confirmação; nunca assumir.
- Formato de cada bullet: `[Verbo de Ação] + [Contexto/Tecnologia] + [Resultado/Impacto]`,
  com resultado comprovável ou `[PREENCHER: orientação do que medir]`.
- Contato permanece `{{TELEFONE}}` e `{{EMAIL}}` (nunca no chat).
- Saída do pipeline: **Markdown** UTF-8 seguro no Windows; o alvo é **PDF de
  1 página ATS-safe**, compilado em etapa separada com motor configurado
  (`pdf_engine` diferente de `"nenhum"`).

**Pipeline obrigatório antes de entregar (ordem fixa):**

```sh
# 1. Humanizador (li-human / slop.json pt-BR)
node career-tools/run-python.mjs skills/li-human/humanize.py <rascunho> -o <limpo>

# 2. Checagem de fatos DEPOIS da humanização
node career-tools/check-facts-ptbr.mjs <limpo> --source <cv.md> --facts <cv-facts.json> --json

# 3. Injeção local de {{TELEFONE}} / {{EMAIL}} e gravação do Markdown final
node career-tools/render-cv-local.mjs <limpo> -o <final.md>
```

`check-facts` `exit 0` libera, `exit 1` corrija, `exit 2` erro de config.
`render-cv-local.mjs` falha fechada (`exit 2`) se o contato local faltar, sem
imprimir valores e sem expor o contato para a IA. Os três passos entregam o
**Markdown final**. A compilação para **PDF de 1 página ATS** é uma etapa
separada, fora do `render-cv-local.mjs`, e exige um motor configurado
(`pdf_engine` diferente de `"nenhum"`); o kit atual não implementa esse motor.
Nunca entregue o currículo final sem os três passos.

## Etapa 4 — Reavaliação (Antes vs. Depois)

Tabela comparativa **somente com Avaliadores 1 e 2**:

| Avaliador | Antes | Depois | Delta |
|---|---|---|---|
| 1 — ATS / Triagem Automática | <nota 0–100%, [PASSA]/[BARRADO]> | <nota 0–100%, [PASSA]/[BARRADO]> | <mudança real> |
| 2 — Gestora / Líder Técnica (30s) | <nota/veredito> | <nota/veredito> | <mudança real> |

Se o delta não melhorou de verdade, diga isso e não finja sucesso.

## Etapa 5 — Preparação para Entrevista

**5 perguntas prováveis** da vaga verificada, cada uma com roteiro **STAR**
(Situação, Tarefa, Ação, Resultado) usando **apenas fatos reais** do perfil:

```text
Pergunta 1: <pergunta provável, ligada à vaga>
- Situação: <fato real ou [PREENCHER: contexto vivido]>
- Tarefa: <fato real ou [PREENCHER: responsabilidade assumida]>
- Ação: <fato real ou [PREENCHER: o que fez, com qual tecnologia]>
- Resultado: <fato com fonte ou [PREENCHER: orientação do que medir]>
```

Nenhuma resposta STAR inventa projeto, cargo, métrica ou método que o usuário
não tenha confirmado.
