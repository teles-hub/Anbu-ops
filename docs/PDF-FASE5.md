# PDF — Fase 5 (especificação rígida)

> **Aviso (obrigatório):** o kit `Anbu-ops` atual **NÃO compila PDF**. O arquivo `docs/referencias/career-ops-pdf.md` é **referência histórica passiva** (MIT, `career-ops` v2.0.0, commit `540be9dd85a55de85a0855c60cbfeefb35552bab`, ver `NOTICE.md`). **Não seguir** esse arquivo como instrução ativa dos agentes do `Anbu-ops`. Este documento é a especificação da Fase 5.

## 1. Objetivo e regra de parada

Implementar geração local de currículo em PDF **sem dependência npm** e **sem rede**. Se qualquer pré-requisito abaixo faltar, **PARAR** e registrar o bloqueio (não improvisar motor alternativo fora desta spec).

## 2. Arquitetura alvo (zero npm)

Pipeline permitido:

1. **Entrada estruturada**: IA/usuário preenche JSON de currículo (campos factuais). O JSON deve ser validado por `career-tools/check-facts-ptbr.mjs` contra `cv.md`/`cv-facts.json` antes da renderização. Se a validação falhar: **PARAR**.
2. **Renderização local**: script local (Node.js 22 **ou** Python 3.12, stdlib apenas) injeta dados no template HTML local offline e gera um HTML final em `output/` (fora do git, conforme `.gitignore`).
3. **Impressão para PDF**: Edge/Chrome local em modo headless gera o PDF. Fallback manual: abrir o HTML local no navegador e usar `Ctrl + P` → “Salvar como PDF”, sem cabeçalho/rodapé.

### 2.1 Entradas permitidas
- Dados confirmados pelo usuário (`cv.md`, `cv-facts.json`, respostas explícitas).
- Nenhum dado inventado. Nenhuma métrica não confirmada.

### 2.2 Saídas
- `output/<nome>-cv.html` (intermediário local, descartável).
- `output/<nome>-cv.pdf` (artefato final local).

### 2.3 Templates e ativos locais (caminhos exatos)

Usar **somente** ativos locais mantidos no repositório:

- Núcleo ATS: `third_party/career-ops/templates/ats/cv-template.ats.html` + `third_party/career-ops/templates/ats/sections/` (parciais `awards.html`, `certifications.html`, `competencies.html`, `education.html`, `experience.html`, `projects.html`, `skills.html`).
- Templates alternativos (HTML): `third_party/career-ops/templates/` (`cv-template.html`, `cv-template.compact.html`, `cv-template.executive.html`, `cv-template.jake.html`, `cv-template.leadership.html`, `cv-template.modern.html`, `resume-template.html`, `cover-letter-template.html`; **excluído** `cv-template.zh-minimal.html`) + `third_party/career-ops/templates/sections/`.
- Fontes locais (OFL 1.1, ver `NOTICE.md`): `third_party/career-ops/fonts/` (7 arquivos: `README.md`, `dm-sans-OFL.txt`, `dm-sans-latin-ext.woff2`, `dm-sans-latin.woff2`, `space-grotesk-OFL.txt`, `space-grotesk-latin-ext.woff2`, `space-grotesk-latin.woff2`).
- Helper mantido (stdlib Node, sem npm): `third_party/career-ops/cv-experience-order.mjs` (opcional; só usar se a integração não exigir arquivos fora do conjunto mantido).

Não usar `theme-style.mjs`, `lib/page-format.mjs`, `lib/browser-launch.mjs`, `lib/cv-markdown.mjs` nem arquivos removidos na Fase 1B (eles dependiam de módulos não mantidos).

## 3. Checklist sequencial (binário)

1. [ ] **Pré-checagem**: confirmar Node 22 ou Python 3.12 disponível; confirmar que o template escolhido existe localmente; confirmar que não há URLs externas (`http://`, `https://`, `//`, `@import` remoto, `<script src=...>` remoto) no HTML final. Falha = **PARAR**.
2. [ ] **Validação factual**: rodar `node career-tools/check-facts-ptbr.mjs <arquivo.html|md> [--source <cv.md>] [--facts <cv-facts.json>] [--json]` (assinatura real confirmada por `--help`; incluir também o texto gerado quando aplicável). Qualquer `fail` = **PARAR** (corrigir fato antes de renderizar).
3. [ ] **Render HTML local**: gerar HTML final sem JS remoto, sem fontes remotas, sem trackers. CSS/fontes apenas locais.
4. [ ] **Teste headless no Windows 11**: testar Edge/Chrome headless **também com o navegador já aberto**. Exemplo (ajustar caminho do executável):
   - `msedge --headless=new --print-to-pdf="C:\...\output\cv.pdf" --no-pdf-header-footer "C:\...\output\cv.html"`
   - Se `--headless=new` falhar com navegador aberto, testar `--headless` clássico ou `--user-data-dir` apontando para pasta temporária vazia. Se ainda falhar: usar fallback manual (Ctrl+P). Falha do modo automático **não** autoriza instalar dependências.
5. [ ] **Verificação do PDF**:
   - Texto selecionável/copiável (não imagem). Se não for: **FALHA**.
   - ≤ 2 páginas (padrão). Contagem automática exige motor dedicado (ex.: Playwright/pdfjs) que **não** faz parte do kit zero-npm; portanto a checagem padrão é **manual/visual** no viewer. Se o projeto adotar um contador local stdlib confiável, documentar. Overflow = **FALHA** salvo aprovação explícita do usuário.
   - Conteúdo idêntico ao HTML aprovado (sem campos extras, sem PII vazada em cabeçalho/rodapé).
6. [ ] **Privacidade**: não usar `--stdout` com dados de contato; não enviar HTML/JSON para serviço externo; não commitar PDFs/HTMLs gerados.

## 4. Critérios de aprovação (todos obrigatórios)

| Critério | Aprova | Falha |
|---|---|---|
| Texto selecionável | copiar/colar do PDF funciona | PDF rasterizado/imagem |
| Páginas | ≤ 2 páginas | > 2 páginas sem aprovação explícita |
| Fatos | 100% rastreáveis ao CV/fatos confirmados | qualquer fato/métrica inventada |
| Rede/fontes | zero requests externos; fontes locais | URL remota, CDN, font externa |
| Privacidade | sem PII em logs/stdout desnecessário | contato impresso em stdout/log |

## 5. Referência histórica (não executar como pipeline do kit)

O fluxo original do `career-ops` (MIT, ver `NOTICE.md` para commit/hash fixado) era: `build-cv-html.mjs` → HTML → `generate-pdf.mjs` → Playwright Chromium → `page.pdf()`, com `javaScriptEnabled: false`, `emulateMedia({media:'print'})`, limite de 2 páginas / `--strict-pages`, e gates `verify-cv-facts.mjs` / `verify-ats.mjs`. Dependências desse fluxo: `playwright` + Chromium, `js-yaml`, `pdfjs-dist`, `@google/generative-ai`, `undici`, `dotenv` (e scripts internos removidos na Fase 1B). Esse fluxo **não** é compatível com o requisito zero-npm do Anbu-ops.

Alternativa histórica do `ai-job-search` (MIT, ver `NOTICE.md`): templates LaTeX (`XeLaTeX`/`LuaLaTeX`) e verificação com `Poppler`/`pypdf`. Também exige dependências externas.

**Decisão da Fase 5:** testar e escolher o motor compatível com as regras acima no Windows 11 **antes** de codificar. Não adicionar dependências npm. Não copiar o pipeline pesado para dentro do kit.
