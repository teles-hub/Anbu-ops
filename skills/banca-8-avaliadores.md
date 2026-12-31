# Banca de 8 Avaliadores

Protocolo de rigor máximo para currículo: a banca **tenta reprovar**, não elogiar. Siga as
etapas em ordem; não pule a Etapa 0, a banca nem o HARD STOP antes de rodar `pdf-cv.mjs`.

## Regra permanente de entrega única (`_v1`)

- O primeiro PDF gerado em `output/` (`Curriculo_..._v1.pdf`) deve estar tecnicamente pronto
  para envio. Não gerar `_v2`, `_v3` etc. por conta própria; nova versão só por pedido
  explícito do usuário após revisão da `_v1`.
- A banca avalia um rascunho **sem PII** em `output/_tmp/`, com telefone/e-mail como
  `{{TELEFONE}}`/`{{EMAIL}}`; nunca crie `cv-*` prematuro em `output/`.
- Ao final, registre o **scorecard compacto de 8 linhas**: uma por avaliador, com
  `avaliador — nota/veredito — ação aplicada ou ok`.
- **Ciclo de vida de `output/_tmp/`:** no início da execução, garantir que `output/_tmp/`
  existe (não apagar automaticamente se houver depuração pendente de falha anterior);
  gravar rascunhos sem PII, HTMLs/snapshots intermediários e saídas de validação da banca
  exclusivamente em `output/_tmp/`; ao concluir com sucesso após gerar/validar o `_v1` em
  `output/`, apagar apenas o conteúdo de `output/_tmp/` usando caminho literal relativo
  (`output/_tmp`), nunca com curinga amplo (`*`) fora da pasta e nunca tocando em
  `output/_backup/` ou nos PDFs finais.

## HARD STOP — ordem obrigatória antes de rodar `pdf-cv.mjs`

**Execução da banca:** as 8 perspectivas da Etapa 1 são 8 passos sequenciais dentro de **1 único subagente/sessão**, com contexto e scorecard únicos. Não dispare 8 subagentes paralelos; se a ferramenta exigir divisão, use no máximo 4 subagentes, apenas com justificativa explícita, e preserve a ordem e a consolidação final.

1. **Triar requisitos da vaga**: incluir só itens aderentes ao perfil; `front-end/UX-UI` é
   condicional e só entra se a vaga pedir front-end/UX/UI. Nunca preencher espaço sobrando.
2. **Rascunhar sem PII em `output/_tmp/`**: sem telefone, e-mail ou endereço; zero fato
   novo. Nenhum arquivo `cv-*` deve ser criado em `output/` antes do passo 6.
3. **Humanizar o rascunho**: rodar `skills/li-human/humanize.py` antes da banca.
4. **Executar as 8 perspectivas/avaliadores** sobre o rascunho humanizado contra a vaga
   (Etapa 1), em sequência no mesmo subagente/sessão. Corrigir defeitos reais factíveis e
   reavaliar o critério afetado; máximo de 2 ciclos internos.
5. **Validar a versão final pós-banca**: se houver edição de prosa, reaplicar o humanizador;
   depois rodar `check-facts-ptbr.mjs` (`exit 0`) e
   `skills/li-human/detect.py <rascunho> --cv --json` (`PASS`). Falha = corrigir antes do PDF.
6. **Compilar UMA vez**: `--version 1`, template `ats-1p`, `--layout auto`, 1 página,
   `--verify-python --strict`; conferir `status=pass`, `pages=1`, `pageLimitExceeded=false`,
   `contactInjected=true`, `headerFooterLeak=false`, `verification` e `pageSize`/MediaBox;
   imprimir o scorecard compacto dos 8 e, após gerar/validar o `_v1`, apagar apenas o
   conteúdo de `output/_tmp/`.

## Privacidade e limites técnicos

- **Nunca pedir telefone, e-mail pessoal ou endereço/CEP no chat.** Se o usuário colar esses
  dados, não os repita nem os copie para arquivos; oriente o uso local de
  `node career-tools/setup.mjs`.
- O setup lê telefone/e-mail sem eco apenas em terminal interativo. Em ambientes sem TTY,
  a coleta é ignorada, sem fallback para entrada visível.
- O `.gitignore` impede commits acidentais, mas não impede leitura por processos/agentes com
  acesso ao sistema de arquivos. A instrução de privacidade é uma regra de comportamento, não
  uma barreira técnica; use sandbox/permissões reais para proteger o que continua bloqueado.
- Para matching, avaliação e guards, a leitura local de `config.local.json` e
  `career-data/cv.md` é obrigatória quando o fluxo precisar ancorar o perfil; ela não autoriza
  enviar PII a serviços externos, imprimir PII no chat/relatório ou commitar dados pessoais.
- Continuam bloqueados `career-data/contato.local.json`, `.env`, tokens/chaves/cookies/segredos
  e o diretório de saída com currículo final renderizado.
- A avaliação é feita sobre rascunho em `output/_tmp/` sem telefone/e-mail; não peça, leia, exiba
  nem transcreva contato real. O contato só é injetado pelo compilador local
  `pdf-cv.mjs`/`render-cv-local.mjs` a partir de `career-data/contato.local.json` (ou
  `CAREER_CONTACT_FILE`), após os gates, e nunca entra no JSON/logs.
- O pipeline final entrega JSON sem contato + HTML/PDF local via `career-tools/pdf-cv.mjs`
  (template `ats-1p`, 1 página). `render-cv-local.mjs`/`finalize-cv.mjs` seguem disponíveis
  para uma entrega Markdown explicitamente pedida.
- Não use `--stdout` em fluxo de agente, não abra nem transmita o documento final
  renderizado; ele é destinado ao usuário.
- Quando um modelo remoto é utilizado, conteúdo enviado em prompts/anexos pode ser processado
  pelo provedor correspondente. Não prometa processamento exclusivamente local.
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

Avalie o rascunho em `output/_tmp/` (sem telefone/e-mail) contra a vaga verificada, sem
benefício da dúvida. O rascunho deve estar em `output/_tmp/`, sem PII; o relatório da banca
também não reproduz dados pessoais reais.

### Régua de nota e integridade (obrigatória)

1. **Escala realista:** âncora de estágio honesto, sem experiência formal e com requisitos
   parciais = **`6.0–7.2/10`** (ATS proporcional ao que a vaga realmente exige). `8.0+`
   reservado apenas para alta aderência com experiência comprovada ou cobertura quase total dos
   requisitos. `9.0+` raríssimo.
2. **Penalidades obrigatórias:** cada requisito **obrigatório** ausente (linguagem principal da
   vaga, idioma obrigatório, nível de formação exigido) aplica desconto explícito no
   **Avaliador 1 (ATS)** e no **Avaliador 4 (Dev/Analista Sênior)** e entra listado como
   **Gap real**. Projetos acadêmicos, pessoais ou sem testes automatizados não equivalem a
   experiência profissional real.
3. **Separar duas dimensões no veredito:** **Forma e honestidade do CV** (0–10) e
   **Competitividade real na vaga** (0–10). As duas notas devem aparecer no diagnóstico/veredito.
4. **Crítica obrigatória no scorecard compacto:** cada um dos 8 avaliadores deve listar
   **1 risco/fraqueza concreta** (ou limitação factual que não se resolve só editando texto).
   Se a competitividade geral for `>= 7.5` com gap obrigatório ou perfil de 1º semestre,
   justificar explicitamente (senão reavaliar para baixo).
5. **Justificativa sob demanda:** na entrega padrão do `_v1`, exibir apenas o scorecard
   compacto (8 linhas). **Somente** quando o usuário perguntar explicitamente o motivo das
   notas (ex.: *"por que essas notas?"*), responder por avaliador com: (a) o que falta para uma
   nota maior, (b) por que ainda há chance de passar na triagem, e (c) o que melhorar (separando
   ajustes de currículo de evolução técnica/portfólio, sem inventar fatos).

### Avaliador 1 — ATS / Triagem Automática

Tabela obrigatória:

| Palavra-chave da Vaga | Status: PRESENTE / AUSENTE / SINÔNIMO |
|---|---|

- **Nota:** 0–100% (cobertura real das palavras-chave relevantes, ponderada pelas exigências
  centrais da vaga). Aplicar desconto explícito por requisito obrigatório ausente (linguagem
  principal, idioma obrigatório, formação exigida) e registrar cada um como **Gap real**.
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
Risco/fraqueza concreta: <1 limitação factual que não se resolve só editando texto>
```

O Avaliador 4 aplica o mesmo desconto explícito por requisito obrigatório ausente e lista o
item como **Gap real**.

### Scorecard compacto (8 linhas)

Use ao final da banca, após os ciclos de correção/reavaliação (máx. 2 ciclos internos). Na
entrega padrão do `_v1`, exibir apenas este scorecard (8 linhas); não incluir justificativas
longas, a menos que o usuário peça explicitamente o motivo das notas.

```text
1. ATS/Triagem — <nota 0–100% / [PASSA] ou [BARRADO]> — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
2. Gestora/Líder Técnica (30s) — <[CHAMARIA] ou [NÃO CHAMARIA]> — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
3. Futuro Chefe Direto — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
4. Dev/Analista Sênior — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
5. Recrutadora de RH — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
6. Candidato Concorrente — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
7. Gestor de Orçamento/Diretor — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
8. Especialista em Cultura & Soft Skills — <nota>/10 — risco: <1 risco/fraqueza concreta> — <ação aplicada ou ok>
```

## Etapa 2 — Diagnóstico Unificado

1. **Matriz de Incompatibilidade** com nível **Alta / Média / Baixa** por item, sustentada por
   evidências.
2. **Gap Analysis sincero:** separar "falta no currículo (mas existe no perfil)" de
   "não possui / não comprovado". Nunca disfarçar lacunas. Requisitos obrigatórios ausentes
   (linguagem principal, idioma obrigatório, formação exigida) entram sempre como **Gap real**.
3. **Veredito final (duas dimensões):** registrar **Forma e honestidade do CV** (0–10) e
   **Competitividade real na vaga** (0–10), além do veredito **Vale aplicar / Risco / Pular**
   com justificativa. Se a incompatibilidade for alta e não remediável, recomende **Pular**.
   Se a competitividade geral for `>= 7.5` com gap obrigatório ou perfil de 1º semestre,
   justificar explicitamente; caso contrário, reavaliar para baixo.

## Etapa 3 — Reestruturação do Currículo

Execute somente se o veredito não for **Pular**.

- Zero fatos, cursos, métricas ou siglas inventadas. Onde faltar evidência, use
  `[PREENCHER: orientação do que medir]`.
- Palavras-chave entram apenas se forem confirmadas no currículo, projetos ou inventário.
  Pergunte `Sim / Básico / Não` antes de incluir tecnologia não confirmada.
- Cada bullet deve seguir `[Verbo de Ação] + [Contexto/Tecnologia] + [Resultado/Impacto]`, com
  resultado comprovável ou placeholder explícito.
- O rascunho fica em `output/_tmp/`, sem telefone/e-mail (`{{TELEFONE}}`/`{{EMAIL}}`), e não é
  gravado em `output/` como `cv-*` antes da compilação final.

**Pipeline obrigatório (HARD STOP antes do PDF):**

1. Rascunho em `output/_tmp/` sem PII, com triagem de requisitos já aplicada.
2. Humanizar o rascunho com `skills/li-human/humanize.py`.
3. Banca da Etapa 1 contra a vaga, em 8 passos sequenciais no mesmo subagente/sessão;
   corrigir defeitos reais factíveis e reavaliar o critério afetado (máx. 2 ciclos internos).
4. Se a banca alterar a prosa, reaplicar o humanizador ao texto final; depois validar a
   versão pós-banca:

```sh
node career-tools/check-facts-ptbr.mjs <rascunho> --source <cv.md> --facts <cv-facts.json> --json
node career-tools/run-python.mjs skills/li-human/detect.py <rascunho> --cv --json
```

`check-facts` `exit 0` libera, `exit 1` exige correção e `exit 2` indica erro de configuração.
`detect.py --cv --json` deve retornar `PASS`.

5. Compilar uma única vez:

```sh
node career-tools/pdf-cv.mjs --input <cv.local.json> --out-dir output --company <Empresa> --role <Vaga> --version 1 --template ats-1p --layout auto --source <cv.md> --facts <cv-facts.json> --verify-python --strict --json
```

O contato real só é injetado aqui, depois dos gates, a partir de
`career-data/contato.local.json` (ou `CAREER_CONTACT_FILE`). A saída final é
`output/Curriculo_<Nome>_<Empresa>_<Vaga>_v1.pdf`; não gerar `_v2`/`_v3` sem pedido explícito.
`render-cv-local.mjs`/`finalize-cv.mjs` continuam disponíveis para entrega Markdown
explicitamente pedida; `--stdout` é proibido no fluxo de agente porque pode expor contato em
contexto, terminal ou logs. O agente não deve abrir, ler ou transmitir o arquivo final
renderizado.

## Etapa 4 — Reavaliação (Antes vs. Depois)

Cada correção exige reavaliação do critério/avaliador afetado, com no máximo 2 ciclos
internos. Atualize o scorecard compacto de 8 linhas ao final. Para os avaliadores afetados
(inclua sempre 1 e 2 quando o ajuste tocar ATS ou primeira impressão), registre:

| Avaliador | Antes | Depois | Delta |
|---|---|---|---|
| <afetado> | <nota/veredito> | <nota/veredito> | <mudança real> |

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
