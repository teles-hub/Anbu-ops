# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

[![Version](https://img.shields.io/badge/Version-0.2.3-2563EB)](#status-e-roadmap) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#status-e-roadmap) ![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Ubuntu-0078D6?logo=windows&logoColor=white)

## Visão geral

Candidaturas em tecnologia envolvem triagem repetitiva de vagas e cuidado com dados pessoais. O Anbu-ops reúne scripts locais e instruções para agentes de IA para levar uma vaga pública até um currículo final em Markdown, revisado e com o contato injetado apenas na renderização local. O fluxo combina pesquisa e importação offline por padrão, `posting-guard`, histórico local de vagas, classificação de trajeto, humanização, checagem de fatos e varredura de vazamentos — com checkpoint humano antes de gerar o currículo e candidatura sempre manual.

O projeto é local-first, sem dependências npm, sem scraping autenticado e sem candidatura automática. As Fases 4 (validação ponta a ponta em vaga real) e 5 (PDF local) ainda estão planejadas e não fazem parte do estado atual.

**[English](README-EN.md)** · **[Segurança e privacidade](docs/SEGURANCA.md)** · **[Licença](LICENSE)**

## Funcionalidades e ferramentas

| Ferramenta | Função |
|---|---|
| `job-search.mjs` | Pesquisa e importação local de JSON, JSONL, RSS 2.0, Atom 1.0 e HTML salvo de página de vaga (JSON-LD `JobPosting`); rede pública HTTPS opt-in com `--allow-network`; separa `approved`/`flagged`; flags `--history` e `--record-seen`; `--limit` ajustável no CLI. |
| `job-history.mjs` | Histórico local em JSONL (`career-data/vagas-historico.local.jsonl`) com dedupe, TTL de 60 dias para `vista`/`descartada`, `inscrita` sem expiração, `--force-status` e escrita atômica `0o600` em POSIX. |
| `posting-guard.mjs` | Examina texto e HTML em busca de caracteres invisíveis, marcações suspeitas e instruções embutidas; `exit 0` segue e `exit 3` exige revisão humana. |
| `check-facts-ptbr.mjs` | Valida números, cargas horárias e siglas contra as fontes do perfil depois da humanização. |
| `commute-class.mjs` | Classifica o trajeto conforme as regras locais configuradas pelo usuário. |
| `skills/li-human/` | Humaniza o rascunho em português brasileiro com o léxico local; `detect.py --cv` avalia currículos sem exigir voz de 1ª pessoa. |
| `finalize-cv.mjs` | Pipeline único check-facts → renderização local → leak-scan com saída JSON enxuta e sem ecoar conteúdo. |
| `linkedin-draft.mjs` | Gera rascunho visual HTML do post em `output/` a partir de JSON local (1–3 cards), com guarda de PII que bloqueia a geração. |
| `render-cv-local.mjs` | Insere telefone e e-mail somente no arquivo final renderizado; grava em arquivo por padrão e exige `--stdout` explícito para imprimir. |
| `sync-agents.mjs` e `leak-scan.mjs` | Geram pontes de agentes a partir de `AGENTS.md` e procuram possíveis dados pessoais ou credenciais em arquivos compartilháveis e no stage do Git. |

## Início rápido

Requisitos: Node.js 22, Python 3.12 (humanizador e utilitários Python) e Git. O restante do kit não depende de Python.

```sh
git clone https://github.com/teles-hub/Anbu-ops.git && cd Anbu-ops

# Gera as pontes de agentes (não versionadas)
node career-tools/sync-agents.mjs

# Verificação local não interativa
node career-tools/job-search.mjs --help
node career-tools/test_job_search.mjs

# Configuração local opcional (interativa; salva contato fora do Git)
node career-tools/setup.mjs
```

As pontes geradas pelo `sync-agents.mjs` são ignoradas pelo Git; rode-o novamente após editar `AGENTS.md`. `node career-tools/sync-agents.mjs --check` apenas verifica as pontes sem sobrescrever arquivos (usado pelo CI). O `setup.mjs` coleta telefone e e-mail com entrada oculta somente em terminal interativo (sem TTY, a coleta é ignorada) e grava `config.local.json` e `career-data/contato.local.json`, ambos fora do Git. As demais suítes e o `leak-scan.mjs` estão em [Desenvolvimento, testes e licença](#desenvolvimento-testes-e-licença).

O projeto não faz scraping autenticado (login, cookies ou contorno de anti-bot). Coletores externos opcionais, como `Reach`, ficam fora do repositório e entram apenas via `--input`; o contrato está em [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md).

## Como funciona

Da entrada de uma vaga pública até o currículo final em Markdown — sem scraping autenticado e sem candidatura automática. Cada parte tem um papel claro:

* **Scripts locais:** protegem a entrada (gate de privacidade, sanitização e `posting-guard`), evitam vagas repetidas no histórico, classificam o trajeto, validam fatos, inserem seus contatos só na renderização local e varrem vazamentos.
* **Você (checkpoint):** revisa link, resumo, trajeto e lacunas antes de qualquer currículo ser gerado — e confirma manualmente quando se candidatar.
* **Agente:** executa o matching e escreve o rascunho apenas após a sua aprovação.

No agente, o padrão é analisar **1 vaga formal por vez** (posts informais são descartados); no CLI, `job-search.mjs --limit` pode listar mais de uma oportunidade antes da escolha humana. Nenhum fato, métrica ou tecnologia é inventado: o que não tiver fonte no perfil, projetos ou evidências é perguntado ou omitido.

**1. Entrada e triagem**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-intake-pt-dark.svg">
  <img alt="Fluxo 1: entrada de vagas públicas, sanitização, posting-guard, deduplicação, histórico e triagem até a escolha humana" src="docs/assets/workflow-intake-pt-light.svg" width="100%">
</picture>

**2. Preparação do currículo (pós-aprovação)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-resume-pt-dark.svg">
  <img alt="Fluxo 2: matching e rascunho pelo agente, humanização local, fact check, renderização local e leak-scan até o Markdown final" src="docs/assets/workflow-resume-pt-light.svg" width="100%">
</picture>

Candidatura é sempre manual: só após sua confirmação a vaga muda para `inscrita` no `job-history.mjs`.

## Segurança e privacidade

O Anbu-ops é local-first, mas não é uma barreira de isolamento contra o sistema operacional ou o provedor do modelo de IA. O `.gitignore` reduz commits acidentais e não impede leitura por processos com permissão; prompts enviados a um modelo remoto podem ser processados pelo provedor. O uso de dados reais depende de permissões locais (sandbox do agente, sistema operacional e diretório de saída).

- **Rede e transporte:** offline por padrão; fontes remotas só com `--allow-network`, apenas HTTPS público, sem cookies, credenciais na URL ou cabeçalhos de autorização. O transporte bloqueia faixas privadas IPv4/IPv6 (incluindo `::/96`, IPv4-compatible e NAT64), revalida no máximo 3 redirects, limita tempo (10 s), tamanho (2 MiB), `Content-Type` e taxa por host e não repete 429/503; XML com `DOCTYPE`/`ENTITY` ou `CDATA` não fechado é rejeitado e falha do `posting-guard.mjs` marca a vaga `blocked` (falha fechada). Detalhes: [SSRF e transporte](docs/FASE3-PESQUISA-VAGAS.md#ssrf-e-transporte-job-search-netmjs), [parsing e limites](docs/FASE3-PESQUISA-VAGAS.md#parsing-e-limites), [integração com posting-guard](docs/FASE3-PESQUISA-VAGAS.md#integração-com-posting-guard) e [rede e escrita local](docs/SEGURANCA.md#rede-e-escrita-local).
- **Privacidade e escrita:** o gate bloqueia CPF, CNPJ, e-mail e telefone brasileiro em parâmetros e URLs (`exit 2`, sem ecoar valores). `--out` e o histórico local recusam caminhos rastreados, privados/protegidos, não ignorados, diretórios e symlinks; o histórico guarda só metadados sem PII, com escrita atômica e `0o600` em POSIX. `inscrita` nunca expira, rebaixar exige `--force-status` e `--record-seen` preserva status ativo e `updatedAt` sem renovar TTL. O renderizador grava em arquivo por padrão e injeta o contato só no fim; `--stdout` é explícito e avisado. Detalhes: [privacidade](docs/FASE3-PESQUISA-VAGAS.md#privacidade), [histórico local](docs/FASE3-PESQUISA-VAGAS.md#histórico-local-job-historymjs) e [escrita local](docs/SEGURANCA.md#rede-e-escrita-local).
- **Controle humano:** nenhuma candidatura é automática; o agente só escreve o rascunho após aprovação no checkpoint e nunca registra `inscrita` sozinho. O `leak-scan.mjs` é heurístico, não inspeciona PDFs, imagens, arquivos compactados ou outros binários e não substitui revisão humana nem ferramentas de secret scanning; `--history` é opcional e pode sinalizar credenciais antigas já removidas. Detalhes: [limites dos agentes](docs/SEGURANCA.md#limites-dos-agentes) e [scanner](docs/SEGURANCA.md#scanner-anti-vazamento).

Detalhes técnicos: [SEGURANCA.md](docs/SEGURANCA.md) e [SECURITY.md](docs/SECURITY.md) (limites dos agentes, entrada oculta do setup e scanner), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md) (SSRF, parsing, histórico e contrato `--input`) e [opencode-permissions.md](docs/opencode-permissions.md) (exemplo de permissões).

## Status e roadmap

**Versão:** `0.2.3` · **Status:** `In Development`.

| Item | Status | Observação |
|---|---|---|
| Base local (Fases 1–2) | Implementado | `posting-guard`, `check-facts-ptbr`, `li-human`, `commute-class`, `render-cv-local`, `sync-agents`, `leak-scan` e `setup`. |
| Fase 3A — pesquisa pública de vagas | Implementado | `job-search.mjs` offline-first, guardas de privacidade/SSRF/`posting-guard` e 52 testes. |
| Fase 3B — histórico e orquestração local | Implementado (`0.2.0`) | `job-history.mjs` com dedupe, TTL, `inscrita` sem expiração, `--force-status` e 12 testes; orquestração em `AGENTS.md`. |
| v0.2.1 — HTML intake, `finalize-cv` e `--cv` | Implementado | Ingestão de HTML único/JSON-LD no `job-search.mjs`, wrapper `finalize-cv.mjs`, modo `--cv` em `detect.py` e ajustes PT-BR (`check-facts-ptbr.mjs`/`posting-guard.mjs`). |
| v0.2.2 — módulo LinkedIn build-in-public | Implementado | `linkedin-draft.mjs`, `templates/linkedin-playbook.md`, `templates/linkedin-refs.example.md` e `templates/linkedin-visual-draft.html`. |
| v0.2.3 — siglas/ATS, voz e modalidade | Implementado | Siglas alfanuméricas/ATS em `check-facts-ptbr.mjs`, telefone e CPF mod-11 em `linkedin-draft.mjs`, `REPORT_VERBS`/teto de `VOICE` em `detect.py`, `modalitySource`/`modalityHints` em `job-search-parse.mjs` e âncora `/third_party/career-ops/examples/` no `.gitignore`. |
| Permissões do OpenCode e execução sem Python | Parcial | Exemplo opcional em `docs/opencode-permissions.md`; humanizador e utilitários Python exigem Python 3.12. |
| `leak-scan` e `pdf_engine` | Parcial | O scanner não lê binários e `--history` é opcional; `pdf_engine` é apenas metadado (padrão `nenhum`). |
| Fase 4 — validação ponta a ponta em vaga real | Planejado | Validação ponta a ponta em vaga real; ainda pendente de fechamento formal antes/junto da Fase 5. |
| Fase 5 — compilador PDF local zero-npm | Planejado | Especificação em [PDF-FASE5.md](docs/PDF-FASE5.md); fora do estado atual. |

## Desenvolvimento, testes e licença

Rode as 12 suítes e o scanner com Node.js 22 e Python 3.12:

```sh
node career-tools/test_check_facts_ptbr.mjs
node career-tools/test_commute_class.mjs
node career-tools/test_run_python.mjs
node career-tools/test_render_cv_local.mjs
node career-tools/test_setup.mjs
node career-tools/test_leak_scan.mjs
node career-tools/test_li_skills.mjs
node career-tools/test_sync_agents.mjs
node career-tools/test_job_search.mjs
node career-tools/test_job_history.mjs
node career-tools/test_finalize_cv.mjs
node career-tools/test_linkedin_draft.mjs
node career-tools/leak-scan.mjs --json
```

O CI executa as 12 suítes em Ubuntu e Windows (incluindo `test_job_search.mjs` com 52 testes e `test_job_history.mjs` com 12 testes). O teste `unreadable-file` (`chmod 000`) roda no CI Ubuntu e é pulado em Windows/root. Avisos do `leak-scan.mjs` exigem revisão; use `--strict` quando a política do projeto exigir que avisos também bloqueiem a execução. `AGENTS.md` é a fonte única de instruções dos agentes; `sync-agents.mjs` gera as pontes, e o OpenCode expõe uma única skill chamada `anbu-ops`.

Estrutura: `career-tools/` (scripts, validações e testes), `skills/` (fluxos internos de apoio), `.opencode/` (skill do OpenCode), `examples/` (fixtures sintéticos usados pelos testes), `third_party/` (núcleo mínimo de referência com 90 arquivos rastreados e licenças preservadas) e `AGENTS.md` (fonte única para agentes). Em `docs/`: [SEGURANCA.md](docs/SEGURANCA.md), [SECURITY.md](docs/SECURITY.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md), [opencode-permissions.md](docs/opencode-permissions.md) e [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).

O código próprio é distribuído sob a licença [MIT](LICENSE). `third_party/` mantém as licenças originais (MIT e OFL 1.1 para fontes); consulte [`NOTICE.md`](NOTICE.md) para créditos e atribuições. A árvore rastreada tem ~1,57 MiB (154 arquivos; `third_party/` com 90); o clone completo traz ~33,8 MiB de histórico (`git clone --depth 1` para download enxuto).
