# NOTICE

Anbu-ops — código próprio sob licença MIT (ver `LICENSE`), com componentes de terceiros
incluídos em `third_party/` e adaptações creditadas abaixo.

## Componentes de terceiros (vendored em `third_party/`, licenças originais preservadas)

| Componente | Origem | Licença | Status |
|---|---|---|---|
| `third_party/career-ops` | https://github.com/career-ops-hq/career-ops — v2.0.0, commit `540be9dd85a55de85a0855c60cbfeefb35552bab` — © 2026 Santiago Fernández de Valderrama | MIT | Núcleo mínimo de referência (Fase 1B, 90 arquivos rastreados em `third_party/`; licenças preservadas) |
| `third_party/ai-job-search` | https://github.com/ai-job-search-dev/ai-job-search — commit `a964396` — © 2026 Mads Lorentzen and ai-job-search contributors | MIT | Núcleo mínimo de referência (Fase 1B, 90 arquivos rastreados em `third_party/`; licenças preservadas) |
| `third_party/linkedin-agent-skill` | https://github.com/Jakeschincariol/linkedin-agent-skill — commit `add2c23882fe79180737d242ff80a5da205eda6a` — © 2026 Jake Schincariol | MIT | Núcleo mínimo de referência (Fase 1B, 90 arquivos rastreados em `third_party/`; licenças preservadas) |

## Fontes de terceiros (vendored em `third_party/career-ops/fonts/`, OFL 1.1 preservada)

- `DM Sans` — Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts) — Licença: SIL Open Font License 1.1 (ver `third_party/career-ops/fonts/dm-sans-OFL.txt`).
- `Space Grotesk` — Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) — Licença: SIL Open Font License 1.1 (ver `third_party/career-ops/fonts/space-grotesk-OFL.txt`).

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
- `docs/referencias/career-ops-pdf.md` — cópia movida de `third_party/career-ops/modes/pdf.md` (MIT, © Santiago Fernández de Valderrama, commit `540be9dd85a55de85a0855c60cbfeefb35552bab`), mantida como referência histórica passiva; não é instrução ativa dos agentes.
- `docs/PDF-FASE5.md` — especificação ativa da Fase 5 (PDF), criada neste repositório; resume restrições históricas do fluxo `career-ops` (MIT, commit acima) sem copiar o pipeline removido.

## Código autoral

`career-tools/check-facts-ptbr.mjs`, `render-cv-local.mjs`, `commute-class.mjs`,
`run-python.mjs`, `setup.mjs`, `sync-agents.mjs`, `leak-scan.mjs`, `AGENTS.md`, `examples/`
e testes — autoria própria deste projeto, licenciados sob a MIT do repositório (ver `LICENSE`).

## Uso de marcas

LinkedIn é marca da Microsoft; este projeto não é afiliado. Menções a agentes (OpenCode,
Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code, Aider) são
apenas de compatibilidade.
