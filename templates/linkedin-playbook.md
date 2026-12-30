# Playbook de posts — LinkedIn (Anbu-ops)

ultima_atualizacao: 2026-12-29

Contrato padrão para todo post. Ler antes de escrever; não pesquisar regras na web a cada post.

**Validade:** se passar de 30 dias de `ultima_atualizacao` (ou se o usuário pedir para atualizar um tema), solte 1 linha de aviso sugerindo colar 2–3 posts públicos de referência direto no chat ou copiar o modelo de `templates/linkedin-refs.example.md` para `output/linkedin-refs.local.md` (git-ignorado) e preencher lá; use-os só para atualizar padrões estruturais (gancho, ritmo, emojis, hashtags, formato visual), sem copiar conteúdo de terceiros.

## Estrutura
- **Gancho nas 2 primeiras linhas** (antes do "ver mais"): fato concreto, número ou tensão. Sem aquecimento genérico.
- **Linguagem acessível:** se citar jargão interno, explique em 1 frase. Sem sigla solta.
- **Emojis:** 2 a 4, pontuais, no máximo 1 por bloco (padrão fixo).
- **Hashtags (campo configurável — atualize aqui periodicamente):** `#BuildInPublic #Python #NodeJS #OpenSource` (3–4, no fim do post).
- **Fechamento:** pergunta curta de engajamento.

## Regra de métricas
- Proibido destacar janela parcial (ex.: snapshot pós-compactação ou último trecho) como "dado forte" quando houver múltiplos modelos ou resets. Use o total consolidado ou rotule o recorte com honestidade.

## Pacote visual obrigatório (1 a 3 ideias; nunca só texto)
Ordem preferida:
1. **Código real** — recorte curto, sem PII.
2. **Árvore do repositório/projeto** — preferida a fluxograma.
3. **Interação ou fluxo real** — passo a passo observado.

Sempre lembrar de conferir PII antes de postar (nomes, e-mail, telefone, caminhos com usuário, dados de clientes). Rascunho local: `node career-tools/linkedin-draft.mjs --input <rascunho.json>` gera HTML ilustrativo em `output/`; prefira print real quando possível.
