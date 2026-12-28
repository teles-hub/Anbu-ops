---
name: li-human
description: >-
  Remove a impressão de texto gerado por IA de qualquer rascunho — travessões,
  vícios de linguagem, caracteres invisíveis — e pontua com um painel de cinco
  checagens antes de publicar. Use quando o texto precisar soar humano, quando
  o usuário pedir "humaniza", "isso parece IA?", "tira os travessões", "tira o
  papo de IA" ou antes de mostrar qualquer rascunho de post, comentário,
  resposta, DM ou carta.
---

# li-human

Há duas ferramentas nesta pasta e ambas rodam de verdade. Use-as; não confie só
no olho. Sempre invoque pelo caminho seguro (Python resolvido por
`career-tools/run-python.mjs`, nunca `python`/`python3` solto do PATH):

```bash
node career-tools/run-python.mjs skills/li-human/humanize.py draft.txt --report
node career-tools/run-python.mjs skills/li-human/detect.py draft.txt
node career-tools/run-python.mjs skills/li-human/detect.py before.txt after.txt
```

Os dois leem `slop.json`, o léxico pt-BR: centenas de palavras e expressões
batidas com substitutos simples, caracteres invisíveis, substituições
tipográficas e estruturas delatoras. É feito para editar: se o usuário usa uma
palavra que o léxico remove e gosta dela, tire do arquivo.

## O que é corrigido automaticamente

**1. Caracteres invisíveis.** Espaços de largura zero, joiners, hífens suaves,
BOMs, caracteres de tag Unicode, espaços não quebráveis e finos. Teclado humano
não produz isso. `humanize.py` apaga todos, inclusive qualquer outro caractere
de formato Unicode sem nome.

**2. Tipografia.** Travessão vira vírgula, meia-risca vira hífen, aspas curvas
viram retas, reticências viram três pontos, marcador vira hífen.

**3. Léxico de vícios (pt-BR).** "mergulhar", "aprimorar", "robusto",
"abrangente", "crucial", "transformador", "no mundo atual", "em constante
evolução", "alavancar", "desbloquear", "elevar", "proporcionar", "paisagem",
"escalável", "não é apenas" e o resto, trocados por palavra simples,
preservando maiúsculas e deixando URLs intactas.

## O que NÃO é corrigido automaticamente

Estruturas são **sinalizadas, não reescritas**: "Não é só X, é Y", tríades,
pergunta retórica de uma linha, emojis de foguete/fogo/lâmpada, muros de
hashtag, isca de engajamento ("E você?", "Concorda?"), tamanho uniforme de
frases e bullets. Isso é trabalho seu: reescreva cada linha sinalizada à mão,
mantendo o sentido, e rode `detect.py` de novo.

## As cinco checagens

`detect.py` pontua cinco sinais de 0 a 100 (maior = mais humano): BURSTINESS
(variação do tamanho das frases), SPECIFICITY (números e nomes concretos), SLOP
DENSITY (densidade do léxico), FINGERPRINT (invisíveis/travessões/aspas
curtas) e VOICE (pronomes pessoais e estruturas delatoras; contrações
coloquiais como `pra`/`tá`/`tô`/`cê`/`a gente` são **preferência opcional**,
não requisito — naturais em post casual, não force em texto técnico).

Veredito: média ponderada 60% e a checagem mais fraca 40%. `PASS` exige geral
70+ e nenhuma checagem abaixo de 55.

## Ordem das operações

1. `run-python.mjs ... humanize.py draft.txt -o clean.txt --report`
2. Leia as estruturas sinalizadas e reescreva essas linhas.
3. `detect.py draft.txt clean.txt` para mostrar antes e depois.
4. Se o veredito não for `PASS`, corrija a checagem mais fraca e repita.
5. Mostre ao usuário o texto limpo e a nota — nunca só a nota.
6. **Depois da humanização**, rode o check de fatos (`career-tools/check-facts-ptbr.mjs`) no texto final — a humanização não pode ter alterado ou inventado números, cargas horárias ou siglas. Fatos só de `career-data/cv.md` e `config.local.json` (inventário); nunca invente métricas nem cite dados não confirmados.

Adaptado de `linkedin-agent-skill` (Jake Schincariol, MIT) — ver `NOTICE.md`.
