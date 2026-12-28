# Banca de 8 Avaliadores

Protocolo de rigor máximo para currículo: a banca **tenta reprovar**, não elogiar. Siga as
etapas em ordem; não pule a Etapa 0 nem o pipeline da Etapa 3.

## Privacidade e limites técnicos

- **Nunca pedir telefone, e-mail pessoal ou endereço/CEP no chat.** Se o usuário colar esses
  dados, não os repita nem os copie para arquivos; oriente o uso local de
  `node career-tools/setup.mjs`.
- O setup lê telefone/e-mail sem eco apenas em terminal interativo. Em ambientes sem TTY,
  a coleta é ignorada, sem fallback para entrada visível.
- O `.gitignore` impede commits acidentais, mas não impede leitura por processos/agentes com
  acesso ao sistema de arquivos. A instrução de não ler arquivos privados é uma regra de
  comportamento, não uma barreira técnica. Use sandbox/permissões reais para negar acesso a
  `career-data/**`, `*.local.json`, `config.local.json` e ao diretório de saída.
- O currículo usa `{{TELEFONE}}` e `{{EMAIL}}`. `render-cv-local.mjs` injeta os valores e grava
  em arquivo local por padrão. Não use `--stdout` em fluxo de agente, não abra nem transmita o
  documento final renderizado; ele é destinado ao usuário.
- Quando um modelo remoto é utilizado, conteúdo enviado em prompts/anexos pode ser processado
  pelo provedor correspondente. Não prometa processamento exclusivamente local.
- O pipeline atual entrega Markdown. `pdf_engine` é metadado; não há compilador PDF integrado.
- Nenhum dado pessoal real deve entrar no diff, stage ou commit.

## Etapa 0 — Verificação obrigatória (antes da banca)

Acione `skills/verificacao-vaga.md` **antes de qualquer avaliação**:

1. `node career-tools/posting-guard.mjs --in <arquivo> [--html] --strict --verdict`
   (ou `--strict --json`; mutuamente exclusivos). `exit 0` segue; `exit 3` para e pede revisão
   humana; outro exit é erro. Se o site bloquear leitura automática, pedir o texto da vaga.
2. Conferir portal confiável (LinkedIn, Gupy, Indeed, Glassdoor, Catho, Vagas.com, InfoJobs,
   Greenhouse, Lever, Workday ou site oficial de carreiras); alertar sobre link encurtado,
   formulário estranho ou site desconhecido.
3. Checagem anti-spam / vaga fantasma (empresa existe? site/LinkedIn oficial? repost suspeito?).
4. **Resumo curto da empresa** (o que faz, setor/produto principal) antes de decidir se vale
   gerar currículo.
5. Veredito preliminar sincero: **Vale aplicar / Risco / Pular** com nota real. Se for
   **Pular**, pare aqui e diga ao usuário para não perder tempo.

## Etapa 1 — Banca de 8 Avaliadores (rigor máximo: tentar REPROVAR)

Avalie o currículo **atual** contra a vaga verificada, sem benefício da dúvida.

### Avaliador 1 — ATS / Triagem Automática

Tabela obrigatória:

| Palavra-chave da Vaga | Status: PRESENTE / AUSENTE / SINÔNIMO |
|---|---|

- **Nota:** 0–100% (cobertura real das palavras-chave relevantes, ponderada pelas exigências
  centrais da vaga).
- **Veredito:** `[PASSA]` ou `[BARRADO]` + motivo em uma frase.
- Palavra-chave só conta como `PRESENTE` se estiver ligada a um fato real; `SINÔNIMO` exige
  equivalência legítima e justificativa.

### Avaliador 2 — Gestora / Líder Técnica (Scanner de 30s)

Em 30 segundos de leitura:

- O que chamou atenção imediata (máximo 3 itens concretos).
- O que passou despercebido (informação relevante escondida ou ausente).
- **Veredito:** `[CHAMARIA PARA ENTREVISTA]` ou `[NÃO CHAMARIA]` com justificativa objetiva.

### Avaliadores 3 a 8 — Nota 0–10 + impressão inicial + 3 maiores problemas

| # | Avaliador | Foco do ataque |
|---|---|---|
| 3 | Futuro Chefe Direto | Entrega real, autonomia e proximidade com o dia a dia da equipe |
| 4 | Dev/Analista Sênior | Profundidade técnica, qualidade do que foi feito e consistência da stack |
| 5 | Recrutadora de RH | Clareza, aderência ao pedido e coerência de trajetória |
| 6 | Candidato Concorrente | O que outro candidato com perfil semelhante tem a mais |
| 7 | Gestor de Orçamento/Diretor | Custo de contratação, retorno, senioridade e risco de ramp-up |
| 8 | Especialista em Cultura & Soft Skills | Comunicação, colaboração e evidências comportamentais |

Formato:

```text
Avaliador N — <nome>: <nota>/10
Impressão inicial: <1 frase>
3 maiores problemas:
1. <problema concreto ligado à vaga>
2. <problema concreto ligado à vaga>
3. <problema concreto ligado à vaga>
```

## Etapa 2 — Diagnóstico Unificado

1. **Matriz de Incompatibilidade** com nível **Alta / Média / Baixa** por item, sustentada por
   evidências.
2. **Gap Analysis sincero:** separar "falta no currículo (mas existe no perfil)" de
   "não possui / não comprovado". Nunca disfarçar lacunas.
3. **Veredito final:** **Vale aplicar / Risco / Pular**, com nota real e justificativa. Se a
   incompatibilidade for alta e não remediável, recomende **Pular**.

## Etapa 3 — Reestruturação do Currículo

Execute somente se o veredito não for **Pular**.

- Zero fatos, cursos, métricas ou siglas inventadas. Onde faltar evidência, use
  `[PREENCHER: orientação do que medir]`.
- Palavras-chave entram apenas se forem confirmadas no currículo, projetos ou inventário.
  Pergunte `Sim / Básico / Não` antes de incluir tecnologia não confirmada.
- Cada bullet deve seguir `[Verbo de Ação] + [Contexto/Tecnologia] + [Resultado/Impacto]`, com
  resultado comprovável ou placeholder explícito.
- Contato permanece como `{{TELEFONE}}` e `{{EMAIL}}` até a renderização local.

**Pipeline obrigatório:**

```sh
node career-tools/run-python.mjs skills/li-human/humanize.py <rascunho> -o <limpo>
node career-tools/check-facts-ptbr.mjs <limpo> --source <cv.md> --facts <cv-facts.json> --json
node career-tools/render-cv-local.mjs <limpo> -o <final.md>
```

`check-facts` `exit 0` libera, `exit 1` exige correção e `exit 2` indica erro de configuração.
O renderizador grava em arquivo local. O agente não deve abrir, ler ou transmitir esse arquivo.
`--stdout` é proibido no fluxo de agente porque pode expor contato em contexto, terminal ou logs.
A saída é Markdown; a compilação PDF não está implementada neste repositório.

## Etapa 4 — Reavaliação (Antes vs. Depois)

Tabela comparativa somente com Avaliadores 1 e 2:

| Avaliador | Antes | Depois | Delta |
|---|---|---|---|
| 1 — ATS / Triagem Automática | <nota 0–100%, [PASSA]/[BARRADO]> | <nota 0–100%, [PASSA]/[BARRADO]> | <mudança real> |
| 2 — Gestora / Líder Técnica (30s) | <nota/veredito> | <nota/veredito> | <mudança real> |

Se o delta não melhorou de verdade, diga isso; não finja sucesso.

## Etapa 5 — Preparação para Entrevista

Crie cinco perguntas prováveis da vaga verificada, com roteiro STAR e somente fatos reais:

```text
Pergunta 1: <pergunta provável>
- Situação: <fato real ou [PREENCHER: contexto vivido]>
- Tarefa: <fato real ou [PREENCHER: responsabilidade assumida]>
- Ação: <fato real ou [PREENCHER: o que fez e com qual tecnologia]>
- Resultado: <fato com fonte ou [PREENCHER: orientação do que medir]>
```

Nenhuma resposta pode inventar projeto, cargo, métrica ou método que o usuário não confirmou.
