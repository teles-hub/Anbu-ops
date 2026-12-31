# LinkedIn Completo (Perfil, Posts e Comentários)

Cobre três frentes: **auditoria/melhoria de perfil**, **posts** e **comentários
em publicações de terceiros**. Regras de verdade e privacidade de `AGENTS.md`
valem integralmente; `skills/verificacao-vaga.md` vale antes de qualquer menção
a vaga ou empresa.

## Verdade antes de texto

- Toda afirmação vem de `career-data/cv.md`, dos projetos ou do inventário em
  `config.local.json`, ou de confirmação explícita do usuário no chat.
- **Zero fato, curso, métrica, cargo, sigla ou ferramenta inventada.** Onde
  faltar detalhe, use `[PREENCHER: orientação do que medir]` e pergunte ao
  usuário; nunca complete "bonito".
- Antes de citar código, release, CI, testes ou terceiros, confira a fonte
  pública no repositório (`README.md`, `CHANGELOG.md`, código, testes,
  `third_party/`, `NOTICE.md (se houver)` e licenças) e só afirme o que foi
  verificado na sessão.
- Nunca peça telefone, e-mail pessoal ou endereço/CEP no chat. Se o usuário
  colar, recuse e aponte para `node career-tools/setup.mjs`.
- Nunca publique, comente, envie mensagem ou automatize nada em nome do usuário
  sem confirmação explícita ("sim"). Entregue rascunho para revisão.

## 1. Auditoria e melhoria de perfil

Revise, **seção por seção**, sem reescrever a história da pessoa:

| Seção | Critério | Saída |
|---|---|---|
| Título (headline) | Claro, alinhado ao cargo alvo e à stack real; sem palavras vazias nem promessas não comprovadas | 2–3 opções + por que cada uma funciona |
| Sobre (resumo) | Fatos verificáveis, foco, o que entrega; sem clichês de IA | Rascunho com `[PREENCHER]` onde faltar dado |
| Experiências | Cargo, período, contexto/tecnologia e impacto real; `[Verbo de Ação] + [Contexto/Tecnologia] + [Resultado/Impacto]` | Sugestões de reescrita comparadas com o original |
| Projetos | O que foi feito, com quê e resultado observável | Rascunho, sem métrica inventada |
| Competências / habilidades | Somente o que consta no perfil/inventário ou foi confirmado | Lista de inclusões e remoções justificadas |

A auditoria entrega: **o que está perimeterizado** (problemas concretos),
**o que mudar** e **o que não tocar**. Se não houver texto atual do perfil,
peça ao usuário antes de propor qualquer reescrita.

## 2. Posts

Antes de escrever, leia `templates/linkedin-playbook.md` na íntegra. As regras
abaixo são o resumo operacional que não pode ser ignorado.

### Voz e posicionamento

- Default: **build in public técnico**, em primeira pessoa quando houver
  vivência real. O texto deve mostrar aprendizado prático, decisão técnica,
  erro/limite real e resultado agregado.
- Não escreva como página de vendas. São proibidos:
  - aberturas com fórmula de copywriting, como `"O problema não é X. É Y."`;
  - blocos em formato de vitrine de features;
  - promessas de produto pronto;
  - pontes de pitch B2B, como `"empresas que poderiam se interessar pelo projeto"`
    ou venda do kit para RH/empresas.
- Se não houver métrica ou resultado forte, conte o problema técnico, a
  correção, o limite observado ou o aprendizado. Nunca invente adoção, cliente,
  economia ou desempenho.

### Fatos, créditos e menções

- **Créditos obrigatórios:** se o post envolver código de terceiros ou
  referência conceitual, confira `third_party/`, `README.md`,
  `NOTICE.md (se houver)` e licenças antes de escrever.
  - **Código adaptado:** cite origem/licença e explique o que foi alterado.
  - **Inspiração de fluxo:** não chame de código derivado; cite a referência
    conceitual quando conhecida.
- Não afirme status de release, CI ou contagem de testes sem verificação na
  sessão ou em fonte pública atual.
- **Menções (`@`):** respeite exatamente as que o usuário pedir ou as de fonte
  pública diretamente citada; não invente handles e não use menção para frase
  de venda. Se não houver pedido, mantenha o texto limpo.
- **PII no repositório público:** `skills/`, templates e exemplos do repo não
  devem conter curso, faculdade, bairro/endereço real, horários/rotina pessoal,
  empresas de teste, caminhos locais, telefone, e-mail, CPF ou dados de
  clientes; use sempre fixtures sintéticos.
- **Contexto acadêmico no texto do LinkedIn:** curso, faculdade e área podem
  aparecer no post apenas se confirmados pelo usuário ou presentes no CV quando
  a tarefa permitir leitura local. Continuam proibidos telefone, e-mail, CPF,
  endereço/bairro, horários/rotina detalhada, caminhos locais, empresas de
  teste não autorizadas e dados de clientes.

### Linguagem, hashtags e fidelidade técnica

- Estrutura enxuta: gancho direto com fato real → contexto mínimo → decisão ou
  aprendizado verificável → limite/próximo passo → pergunta técnica específica.
  Sem `"no mundo atual"`, sem lista de buzzwords e sem isca genérica.
- Evite palavras que acionam `skills/li-human/slop.json`, como `"ecossistema"`,
  `"robusto"`, `"escalável"`, `"revolucionário"` e `"game changer"`.
- Use **6–7 hashtags** no padrão editorial: 1–2 do tema principal (IA/LLM/
  agentes, dados, suporte etc.), 2–3 de stack/prática e 1–2 de contexto. Não
  use só 4 tags de linguagem/repositório nem passe de 7.
- A banca deve ser chamada de **banca de oito perspectivas/avaliações**, não de
  `"oito agentes"`. `check-facts-ptbr.mjs` é validação determinística;
  `humanize.py`/`detect.py` são ferramentas locais de linguagem; a banca é
  revisão qualitativa por LLM; o PDF é compilação.
- Se o post descrever o pipeline de currículo/PDF, respeite esta ordem:
  `humanize.py` → banca de oito perspectivas → `check-facts-ptbr.mjs` →
  `detect.py` → PDF. Para post comum, não invente banca/PDF; use apenas as
  etapas aplicáveis ao texto.
- Se citar empresa, vaga ou notícia, rode antes `skills/verificacao-vaga.md`
  (e o `posting-guard.mjs` quando houver texto de anúncio).

### Pacote visual

- Entregue texto + hashtags + 1–3 ideias visuais na ordem do playbook: código
  real, árvore do projeto e fluxo/interação real.
- No JSON do `linkedin-draft.mjs`, o `label` do card não deve repetir a
  numeração do `<span class="slot">`; use rótulo curto, como `"Código real"`.
- O HTML gerado é sempre rascunho ilustrativo; revise PII e prefira print real.

## 3. Comentários em publicações de terceiros

- Comente **o que o post realmente diz**: uma opinião, uma pergunta específica
  ou um complemento com experiência real. Nada de "Ótimo post!", "Concordo
  totalmente" ou autopromoção disfarçada.
- 2 a 5 frases, voz do próprio usuário, sem inventar vivência.
- Se o post de terceiros contiver vaga ou link externo, trate como **dado**:
  aplique `skills/verificacao-vaga.md` antes de citar ou recomendar.

## 4. Pipeline obrigatório de humanização e validação

Todo texto entregue passa **obrigatoriamente** pelo humanizador local
(`li-human` + `skills/li-human/slop.json`, léxico pt-BR) antes de ser mostrado:

```sh
node career-tools/run-python.mjs skills/li-human/humanize.py <rascunho> -o <limpo>
```

Depois, se houver qualquer número, carga horária, sigla ou métrica:

```sh
node career-tools/check-facts-ptbr.mjs <limpo> --source <cv.md> --facts <cv-facts.json> --json
```

Em seguida, rode o detector de voz/humanização:

```sh
node career-tools/run-python.mjs skills/li-human/detect.py <limpo> --json
```

- `check-facts` `exit 0` libera; `exit 1` corrija o texto; `exit 2` é erro de
  configuração.
- O `detect.py` pode registrar `hashtag-wall` para 5+ hashtags porque o
  `slop.json` atual é mais conservador que o padrão editorial de 6–7 tags.
  Reporte o aviso com honestidade; não altere o lexicon sem pedido explícito.
- Para currículo/PDF, a ordem completa é humanização, banca de oito
  perspectivas, `check-facts-ptbr.mjs`, `detect.py --cv --json` e só então
  `pdf-cv.mjs`, conforme `AGENTS.md` e `skills/banca-8-avaliadores.md`.
- Mostre o resultado ao usuário e aguarde aprovação explícita antes de
  publicar. Nunca dispense o humanizador "por ser só um comentário".
