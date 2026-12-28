# NOTICE

Anbu-ops — código próprio sob licença MIT (ver `LICENSE`), com componentes de terceiros
incluídos em `third_party/` e adaptações creditadas abaixo.

## Componentes de terceiros (vendored em `third_party/`, licenças originais preservadas)

| Componente | Origem | Licença | Status |
|---|---|---|---|
| `third_party/career-ops` | https://github.com/career-ops-hq/career-ops — v2.0.0, commit `540be9dd85a55de85a0855c60cbfeefb35552bab` — © 2026 Santiago Fernández de Valderrama | MIT | Vendored (motor de referência; não modificado) |
| `third_party/ai-job-search` | https://github.com/ai-job-search-dev/ai-job-search — commit `a964396` — © 2026 Mads Lorentzen and ai-job-search contributors | MIT | Vendored (referência de critérios CV/ATS; não modificado) |
| `third_party/linkedin-agent-skill` | https://github.com/Jakeschincariol/linkedin-agent-skill — commit `add2c23882fe79180737d242ff80a5da205eda6a` — © 2026 Jake Schincariol | MIT | Vendored (skills LinkedIn/humanizador originais; não modificado) |

Os dados de `third_party/career-ops/employers/` (boards e contributions) têm licença
própria **CC BY 4.0**, reproduzida em `third_party/career-ops/employers/LICENSE`, com
atribuição sugerida: "Employer registry by the career-ops contributors, CC BY 4.0,
https://github.com/career-ops-hq/career-ops".

## Arquivos adaptados a partir de terceiros (mantidos em `career-tools/` e `skills/`)

- `career-tools/posting-guard.mjs`, `career-tools/lib/is-main-module.mjs`, `career-tools/lib/jd-archive-section.mjs` e `career-tools/path-resolver.mjs` — cópias integrais dos módulos correspondentes de `third_party/career-ops/`
  (MIT, © Santiago Fernández de Valderrama), incluídas para uso direto do guard sem depender do pacote inteiro.
  O `posting-guard.mjs` é derivado de `tools/posting_guard.py` do `ai-job-search` (MIT, © Mads Lorentzen and ai-job-search contributors; https://github.com/ai-job-search-dev/ai-job-search), conforme o cabeçalho do arquivo.
- `skills/li-human/humanize.py`, `skills/li-human/detect.py` — adaptados de
  `third_party/linkedin-agent-skill/skills/li-human/` (MIT, © Jake Schincariol): caminhos,
  docstrings pt-BR e encoding UTF-8 forçado.
- `skills/li-human/slop.json` — léxico pt-BR derivado do original (MIT, © Jake Schincariol):
  mesma estrutura (invisíveis/tipografia/termos/estruturas), vocabulário traduzido e ampliado
  para português do Brasil.

## Código autoral

`career-tools/check-facts-ptbr.mjs`, `render-cv-local.mjs`, `commute-class.mjs`,
`run-python.mjs`, `setup.mjs`, `sync-agents.mjs`, `leak-scan.mjs`, `AGENTS.md`, `examples/`
e testes — autoria própria deste projeto, licenciados sob a MIT do repositório (ver `LICENSE`).

## Uso de marcas

LinkedIn é marca da Microsoft; este projeto não é afiliado. Menções a agentes (OpenCode,
Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code, Aider) são
apenas de compatibilidade.
