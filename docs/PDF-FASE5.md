# PDF — Fase 5 (especificação rígida)

> **Aviso:** a implementação da Fase 5 é `career-tools/pdf-cv.mjs` (HTML local + Chromium headless, zero-npm). O arquivo `docs/referencias/career-ops-pdf.md` é **referência histórica passiva** (MIT, `career-ops` v2.0.0, commit `540be9dd85a55de85a0855c60cbfeefb35552bab`, ver `NOTICE.md`). **Não seguir** esse arquivo como instrução ativa dos agentes do `Anbu-ops`. Este documento é a especificação da Fase 5.

## 1. Objetivo e regra de parada

Implementar geração local de currículo em PDF **sem dependência npm** e **sem rede**. Se qualquer pré-requisito abaixo faltar, **PARAR** e registrar o bloqueio (não improvisar motor alternativo fora desta spec).

**Regra permanente de entrega única (`_v1`):** o primeiro PDF gerado em `output/` (sufixo `_v1`) deve estar tecnicamente pronto para envio; `_v2`/`_v3` só por pedido explícito do usuário após revisão. **HARD STOP antes de rodar `pdf-cv.mjs`:** (1) triar requisitos da vaga (só aderentes; `front-end/UX-UI` condicional); (2) criar `output/_tmp/` se não existir e escrever o rascunho sem PII em `output/_tmp/` (telefone/e-mail como placeholders; nunca `cv-*` prematuro em `output/`); (3) executar os 8 avaliadores de `skills/banca-8-avaliadores.md` contra a vaga, corrigir defeitos reais factíveis e reavaliar o critério afetado (máx. 2 ciclos internos); (4) validar o rascunho com `check-facts-ptbr.mjs` e `skills/li-human/detect.py --cv --json`; (5) compilar UMA vez (`--version 1`, template `ats-1p`, `--layout auto`, 1 página, `--verify-python --strict`), imprimir o scorecard compacto dos 8 avaliadores e, após gerar/validar o `_v1` em `output/`, apagar apenas o conteúdo de `output/_tmp/`.

**Ciclo de vida de `output/_tmp/`:** no início de uma execução, garantir que `output/_tmp/` existe, sem apagar automaticamente eventual depuração pendente de falha anterior. Rascunhos sem PII, HTMLs/snapshots intermediários e saídas de validação da banca são gravados exclusivamente em `output/_tmp/`. Ao concluir com sucesso após gerar/validar o `_v1` em `output/`, apagar apenas o conteúdo de `output/_tmp/` usando caminho literal relativo (`output/_tmp`), nunca com curinga amplo (`*`) fora da pasta e nunca tocando em `output/_backup/` ou nos PDFs finais.

## 2. Arquitetura alvo (zero npm)

Pipeline permitido:

1. **Entrada estruturada**: IA/usuário preenche JSON de currículo (campos factuais). O JSON deve ser validado por `career-tools/check-facts-ptbr.mjs` contra `cv.md`/`cv-facts.json` antes da renderização. Se a validação falhar: **PARAR**. Lixo de Markdown (`*`, crases, aspas soltas) no texto renderizado também é bloqueado antes do `check-facts`.
2. **Renderização local**: script local (Node.js 22 **ou** Python 3.12, stdlib apenas) injeta dados no template HTML local offline e gera um HTML final em `output/` (fora do git, conforme `.gitignore`). O padrão é o template compacto `ats-1p`, de 1 página A4, com cabeçalho (nome, subtítulo e linha única de contato) e seções opcionais na ordem: Objetivo, Resumo, Habilidades técnicas (bullets consistentes), Projetos (título e meta na mesma linha; link em linha própria), Formação acadêmica, Formação complementar (itens lineares) e Competências comportamentais. A faixa de fonte é definida pelos perfis `espacoso`..`limite` (10,0pt–8,5pt); nunca abaixo de 8,5pt.
3. **Gate offline**: o HTML final não pode conter URLs externas (`http://`, `https://`, `//`) nem recursos ativos/remotos; links públicos entram sem protocolo.
4. **Impressão para PDF**: Edge/Chrome local em modo headless gera o PDF. Fallback manual: abrir o HTML local no navegador e usar `Ctrl + P` → “Salvar como PDF”, sem cabeçalho/rodapé.

### 2.1 Entradas permitidas e seleção por vaga
- Dados confirmados pelo usuário (`cv.md`, `cv-facts.json`, respostas explícitas).
- Nenhum dado inventado. Nenhuma métrica não confirmada.
- **Seleção por vaga (regra permanente):** o currículo-mestre é um inventário etiquetado por frente (`backend`, `dados`, `front-end/UX-UI`, `redes/suporte`). Cada currículo gerado seleciona apenas projetos, ferramentas e habilidades aderentes aos requisitos da vaga, dentro do teto de 1 página. Itens de `front-end/UX-UI` (protótipos, ferramentas de design etc.) não entram em vagas que não peçam front-end/UX/UI; nunca preencher espaço sobrando com extras irrelevantes.

### 2.2 Saídas e nomenclatura
- `output/Curriculo_<Nome>_<Empresa>_<Vaga>[_v<N>].pdf` e `.html` (arquivos locais, fora do git): derivados com `--out-dir`, `--company`, `--role` e `--version` (sem `--version`, omite `_v<N>`). `<Nome>` usa só os dois primeiros nomes do JSON; segmentos ficam sem acentos/espaços, apenas `[A-Za-z0-9_-]`. Sem `--company`/`--role`, usar `-o/--output <caminho.pdf>` explicitamente.
- O PDF é o artefato final local; o HTML final companheiro fica em `output/`. HTMLs/snapshots intermediários e arquivos de trabalho ficam em `output/_tmp/` durante a execução e são descartados ao final, sem tocar em `output/_backup/` ou nos PDFs finais.
- O contato real só é injetado a partir de `career-data/contato.local.json` (ou `CAREER_CONTACT_FILE`) depois de check-facts e leak-scan, e nunca aparece em JSON/logs.

### 2.3 Templates e ativos locais (caminhos exatos)

Usar **somente** ativos locais mantidos no repositório:

- Núcleo ATS: `third_party/career-ops/templates/ats/cv-template.ats.html` + `third_party/career-ops/templates/ats/sections/` (parciais `awards.html`, `certifications.html`, `competencies.html`, `education.html`, `experience.html`, `projects.html`, `skills.html`).
- Templates alternativos (HTML): `third_party/career-ops/templates/` (`cv-template.html`, `cv-template.compact.html`, `cv-template.executive.html`, `cv-template.jake.html`, `cv-template.leadership.html`, `cv-template.modern.html`, `resume-template.html`, `cover-letter-template.html`; **excluído** `cv-template.zh-minimal.html`) + `third_party/career-ops/templates/sections/`.
- Fontes locais (OFL 1.1, ver `NOTICE.md`): `third_party/career-ops/fonts/` (7 arquivos: `README.md`, `dm-sans-OFL.txt`, `dm-sans-latin-ext.woff2`, `dm-sans-latin.woff2`, `space-grotesk-OFL.txt`, `space-grotesk-latin-ext.woff2`, `space-grotesk-latin.woff2`).
- Helper mantido (stdlib Node, sem npm): `third_party/career-ops/cv-experience-order.mjs` (opcional; só usar se a integração não exigir arquivos fora do conjunto mantido).

Não usar `theme-style.mjs`, `lib/page-format.mjs`, `lib/browser-launch.mjs`, `lib/cv-markdown.mjs` nem arquivos removidos na Fase 1B (eles dependiam de módulos não mantidos).

### 2.4 Template `ats-1p`, perfis de layout e fallback

O template compacto interno chama-se `ats-1p` (ATS, 1 página): é o padrão e também aceito em `--template ats-1p`. Não emite `<script>`. Pesos fixos: corpo 400 em `#1a1a1a`; nome, títulos e rótulos 600–700 em `#111111`; subtítulo 500–600.

`--layout auto|espacoso|padrao|compacto|limite` (padrão `auto`) escolhe o perfil:

| Perfil | Corpo | Entrelinha | Margens `@page` | Nome | section-gap | item-gap |
|---|---|---|---|---|---|---|
| `espacoso` | 10.0pt | 1.42 | 14mm 15mm | 19pt | 13pt | 4.5pt |
| `padrao` | 9.5pt | 1.36 | 12mm 14mm | 18pt | 10.5pt | 3.5pt |
| `compacto` | 9.0pt | 1.30 | 10.5mm 12.5mm | 16.5pt | 8.5pt | 2.5pt |
| `limite` | 8.5pt | 1.24 | 10mm 12mm | 15.5pt | 7pt | 2pt |

**Seleção `auto` (determinística, em Node):** estima a altura somando linhas por caractere/largura útil de cada bloco + títulos + `section-gap` + `item-gap` e escolhe o maior perfil cuja estimativa caiba em ~92% da altura útil A4; nunca acima de 10,0pt nem abaixo de 8,5pt.

**Fallback com `--verify-python`:** com `--max-pages 1` (padrão), `layout=auto` e PDF com `pages > 1`, `pdf-cv.mjs` desce um perfil por vez, limpando os temporários da tentativa anterior e recompilando até `pages=1` ou `limite`. Em `limite`, não baixa de 8,5pt: registra `pageLimitExceeded=true`, não grava o PDF e falha. A saída JSON registra `layoutPreset`, `layoutMode`, `layoutScore` (altura estimada e útil), `layoutAttempts`, `bodyFontPt` e `lineHeight`.

**Travas de formato:** bloqueiam fail-closed parênteses `(`/`)` desbalanceados no texto visível, linha de contato com separador único ` | ` entre itens não vazios (sem espaço duplo, `|` inicial/final/duplicado) e lixo de Markdown (`*`, crase, `('palavra)`); `check-facts` continua validando sem atravessar blocos HTML.

## 3. Checklist sequencial (binário)

1. [ ] **Pré-checagem**: confirmar Node 22 ou Python 3.12 disponível; confirmar que o template escolhido existe localmente; confirmar que não há URLs externas (`http://`, `https://`, `//`, `@import` remoto, `<script src=...>` remoto) no HTML final e nem lixo de Markdown no texto. Falha = **PARAR**.
2. [ ] **Validação factual**: rodar `node career-tools/check-facts-ptbr.mjs <arquivo.html|md> [--source <cv.md>] [--facts <cv-facts.json>] [--json]` (assinatura real confirmada por `--help`; incluir também o texto gerado quando aplicável). Na conversão HTML→texto, quebras entre blocos são preservadas para métricas não atravessarem seções (ex.: ano no fim de um bloco + título seguinte). Qualquer `fail` = **PARAR** (corrigir fato antes de renderizar).
3. [ ] **Render HTML local**: gerar HTML final sem JS remoto, sem fontes remotas, sem trackers. CSS/fontes apenas locais.
4. [ ] **Teste headless no Windows 11**: testar Edge/Chrome headless **também com o navegador já aberto**. Exemplo (ajustar caminho do executável):
   - `msedge --headless=new --print-to-pdf="C:\...\output\cv.pdf" --no-pdf-header-footer "C:\...\output\cv.html"`
   - Se `--headless=new` falhar com navegador aberto, testar `--headless` clássico ou `--user-data-dir` apontando para pasta temporária vazia. Se ainda falhar: usar fallback manual (Ctrl+P). Falha do modo automático **não** autoriza instalar dependências.
5. [ ] **Verificação do PDF**:
   - Texto selecionável/copiável (não imagem). Se não for: **FALHA**.
   - **≤ 1 página (padrão).** Exceções para perfis experientes exigem `--max-pages <N>` (inteiro ≥ 1) e aprovação explícita; `pages > maxPages` = **FALHA** (PDF não é gravado). Com `--verify-python` e `pypdf` disponível, `pdf-cv.mjs` conta páginas e extrai texto; sem `pypdf`, `verification: manual-required` e conferência manual/visual no viewer. Em `layout=auto` com `--verify-python` e teto 1 página, o fallback desce um perfil por vez até `limite`, sem nunca reduzir a fonte abaixo de 8,5pt (ver 2.4).
   - Conteúdo idêntico ao HTML aprovado (sem campos extras, sem PII vazada em cabeçalho/rodapé).
6. [ ] **Privacidade**: não usar `--stdout` com dados de contato; não enviar HTML/JSON para serviço externo; não commitar PDFs/HTMLs gerados.

## 4. Critérios de aprovação (todos obrigatórios)

| Critério | Aprova | Falha |
|---|---|---|
| Texto selecionável | copiar/colar do PDF funciona | PDF rasterizado/imagem |
| Páginas | ≤ 1 página (padrão) | > 1 página sem `--max-pages`/aprovação explícita |
| Fatos | 100% rastreáveis ao CV/fatos confirmados | qualquer fato/métrica inventada |
| Rede/fontes | zero requests externos; fontes locais | URL remota, CDN, font externa |
| Privacidade | sem PII em logs/stdout desnecessário | contato impresso em stdout/log |

## 5. Referência histórica (não executar como pipeline do kit)

O fluxo original do `career-ops` (MIT, ver `NOTICE.md` para commit/hash fixado) era: `build-cv-html.mjs` → HTML → `generate-pdf.mjs` → Playwright Chromium → `page.pdf()`, com `javaScriptEnabled: false`, `emulateMedia({media:'print'})`, limite de 2 páginas / `--strict-pages`, e gates `verify-cv-facts.mjs` / `verify-ats.mjs`. Dependências desse fluxo: `playwright` + Chromium, `js-yaml`, `pdfjs-dist`, `@google/generative-ai`, `undici`, `dotenv` (e scripts internos removidos na Fase 1B). Esse fluxo **não** é compatível com o requisito zero-npm do Anbu-ops.

Alternativa histórica do `ai-job-search` (MIT, ver `NOTICE.md`): templates LaTeX (`XeLaTeX`/`LuaLaTeX`) e verificação com `Poppler`/`pypdf`. Também exige dependências externas.

**Decisão da Fase 5:** testar e escolher o motor compatível com as regras acima no Windows 11 **antes** de codificar. Não adicionar dependências npm. Não copiar o pipeline pesado para dentro do kit.
