# Playbook de posts — LinkedIn (Anbu-ops)

ultima_atualizacao: 2026-12-30

Contrato padrão para todo post. Ler antes de escrever; não pesquisar regras na web a cada post.

**Validade:** se passar de 30 dias de `ultima_atualizacao` (ou se o usuário pedir para atualizar um tema), solte 1 linha de aviso sugerindo colar 2–3 posts públicos de referência direto no chat ou copiar o modelo de `templates/linkedin-refs.example.md` para `output/linkedin-refs.local.md` (git-ignorado) e preencher lá; use-os só para atualizar padrões estruturais (gancho, ritmo, emojis, hashtags, formato visual), sem copiar conteúdo de terceiros.

## 1. Posicionamento e voz

- **Default:** build in public técnico, em primeira pessoa quando houver vivência real do usuário. O post deve parecer um registro de aprendizado: contexto pequeno, decisão técnica, erro ou limite encontrado, correção e resultado agregado.
- O foco é **aprendizado prático**, não vitrine comercial. Mostre o que foi testado, o que quebrou, o que foi medido e o que ainda está incompleto.
- **Proibido** abrir com fórmulas de copywriting como `"O problema não é X. É Y."`, `"Não é sobre X, é sobre Y"`, `"Aqui está o que eu aprendi"` ou revelações encenadas. Comece por um fato concreto, um erro real, uma decisão ou um limite técnico.
- **Proibido** transformar o projeto em vitrine de features: não liste funcionalidades como anúncio de SaaS, não prometa produto pronto e não use linguagem de venda B2B.
- **Proibido** criar pontes de pitch como `"empresas que poderiam se interessar pelo projeto"`, vender o kit para RH/empresas, oferecer implementação, consultoria ou licenciamento sem pedido explícito do usuário.
- Se não houver resultado forte, conte o aprendizado, a dúvida técnica ou o bastidor de uma correção. Não invente cliente, adoção, economia, desempenho ou métrica.
- Resultados precisam ser agregados e verificáveis: número de testes, arquivos, comandos, páginas, avisos ou comportamento observado. Não use janela parcial como se fosse resultado consolidado.

## 2. Fatos, créditos e status

- Toda afirmação vem de arquivos públicos do repositório, de comando executado na sessão, de `career-data/cv.md`/`config.local.json` quando a tarefa permitir leitura local, ou de confirmação explícita do usuário.
- **Créditos obrigatórios:** quando o post envolver código de terceiros ou referência conceitual, antes de escrever confira `third_party/`, `README.md`, `NOTICE.md (se houver)` e a licença aplicável.
  - **Código adaptado:** quando houve cópia ou modificação de código upstream, cite a origem e a licença, e deixe claro o que foi alterado.
  - **Inspiração de fluxo:** quando só o desenho, padrão ou ideia foi usado, não afirme que existe código derivado; cite a referência conceitual quando a origem for conhecida.
  - **Autoria própria:** só classifique como implementação original quando os arquivos e o histórico do repositório sustentarem isso.
- **Status de release, CI e testes:** só afirme `"release"`, `"CI verde"`, `"testes passando"` ou contagens como `13/13` se isso foi verificado na sessão ou em fonte pública atual. Sem verificação, use `"em desenvolvimento"` ou omita o status.
- **PII no repositório público:** `skills/`, templates e exemplos do repo não devem conter curso, faculdade, bairro/endereço real, CEP pessoal, horários/rotina, nomes de empresas de teste, caminhos locais, telefone, e-mail, CPF ou dados de clientes; use sempre fixtures sintéticos.
- **Contexto acadêmico no texto do LinkedIn:** curso, faculdade e área podem aparecer no post apenas se confirmados pelo usuário ou presentes no CV quando a tarefa permitir leitura local. Continuam proibidos telefone, e-mail, CPF, endereço/bairro, horários/rotina detalhada, caminhos locais, empresas de teste não autorizadas e dados de clientes.
- Se citar vaga, empresa ou notícia, aplique `skills/verificacao-vaga.md` e o `posting-guard.mjs` quando houver texto de anúncio.

## 3. Estrutura, linguagem e hashtags

- **Gancho nas 2 primeiras linhas** (antes do "ver mais"): fato concreto, erro, decisão, limite ou número verificado. Sem aquecimento genérico.
- **Corpo:** contexto mínimo → decisão ou implementação → evidência/resultado agregado → limite, erro real ou próximo passo.
- **Fechamento:** pergunta técnica específica ou convite para troca sobre o problema. Evite isca genérica como `"Concorda?"`, `"E você?"` ou `"Quem mais?"`.
- **Linguagem acessível:** se citar jargão interno, explique em 1 frase. Sem sigla solta.
- **Emojis:** 2 a 4, pontuais, no máximo 1 por bloco. Evite foguete, fogo, lâmpada, brilho e alvo como muleta.
- **Linguagem:** evite termos que `skills/li-human/slop.json` marca, como `"ecossistema"`, `"robusto"`, `"escalável"`, `"revolucionário"`, `"transformador"` e `"game changer"`. Prefira descrição concreta do que o código faz.
- **Hashtags (padrão editorial de 6–7):**
  - 1–2 do tema principal do post, por exemplo IA/LLM/agentes, suporte, dados, front-end ou carreira;
  - 2–3 de stack, ferramenta ou prática, como Python, Node.js, Git, testes ou open source;
  - 1–2 de contexto, como build in public ou carreira técnica.
  - Não fique preso a 4 tags só de linguagem/repositório quando o assunto principal for IA, dados, suporte ou outro tema. Também não passe de 7; 10+ tags formam parede.
  - Ressalva técnica: o `slop.json` atual marca 5+ hashtags consecutivas como `hashtag-wall`. O `detect.py` pode registrar esse aviso; trate como conflito de régua editorial, não como prova automática de que o post está ruim. Não altere o léxico numa tarefa de conteúdo sem pedido explícito.
- **Menções (`@`):** só inclua menções que o usuário pedir explicitamente ou de fonte pública diretamente citada; respeite a grafia fornecida. Não invente handles e não transforme a menção em frase de venda. Se o usuário não pedir, priorize texto limpo, sem excesso de tags.

## 4. Fidelidade técnica e ordem do fluxo

- A banca é uma **banca de oito perspectivas/avaliações**, não `"oito agentes"`. Não atribua autonomia ou execução paralela que o protocolo do repositório não descreve.
- `check-facts-ptbr.mjs` é um script determinístico de checagem de fatos, cargas, números e siglas; não é uma revisão por LLM. `humanize.py` e `detect.py` são ferramentas locais de linguagem; a banca é a revisão qualitativa por LLM. O `pdf-cv.mjs` compila o material validado.
- Quando o post descrever o pipeline de currículo/PDF, a ordem a representar é:
  1. rascunho factual sem PII;
  2. `humanize.py`;
  3. banca de oito perspectivas/avaliações;
  4. `check-facts-ptbr.mjs`;
  5. `detect.py`;
  6. `pdf-cv.mjs` / PDF final.
- Para um post comum do LinkedIn, não invente etapa de banca ou PDF: o fluxo aplicável é rascunho factual → humanização → `check-facts` quando houver número, carga ou sigla → `detect.py` → revisão e aprovação humana.
- Não diga que `detect.py`, `check-facts-ptbr.mjs` ou `pdf-cv.mjs` escrevem o conteúdo; eles validam, medem ou compilam.

## 5. Pacote visual obrigatório (1 a 3 ideias; nunca só texto)

Ordem preferida:

1. **Código real** — recorte curto, sem PII.
2. **Árvore do repositório/projeto** — preferida a fluxograma.
3. **Interação ou fluxo real** — passo a passo observado.

- O `<span class="slot">` do template já numera cada card. O `label` do JSON deve ser curto e **não repetir** `"1."`, `"Card 1"` ou outra numeração.
- Se um card de fluxo mostrar etapas do pipeline de currículo/PDF, use a ordem da seção 4; não crie etapa nova nem omita a natureza determinística dos scripts.
- Sempre conferir PII antes de postar (nomes, e-mail, telefone, caminhos com usuário, dados de clientes). O rascunho local com `node career-tools/linkedin-draft.mjs --input <rascunho.json>` gera HTML ilustrativo em `output/`; prefira print real quando possível.

## 6. Checagem final antes de entregar

- O texto está em primeira pessoa quando apropriado, com tom de build in public e sem pitch comercial?
- Há fato, erro, limite ou decisão real, sem métrica e status inventados?
- Créditos de terceiros, licenças e diferença entre código adaptado e inspiração de fluxo estão claros?
- Não há contato, documento, endereço/bairro, rotina detalhada, caminho local, empresa de teste não autorizada ou dado de cliente? Curso/faculdade/área só aparecem se confirmados pelo usuário ou pelo CV permitido?
- Hashtags estão em 6–7, com o tema principal representado, e menções só aparecem se pedidas?
- A ordem técnica e os nomes das ferramentas estão corretos?
- O texto passou por humanização e `detect.py`; `check-facts-ptbr.mjs` foi rodado quando havia números, cargas ou siglas?
- A publicação só ocorre após aprovação explícita do usuário.
