# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

[![Version](https://img.shields.io/badge/Version-1.3.1-16A34A)](#status-e-roadmap) [![Status](https://img.shields.io/badge/Status-stable-brightgreen)](#status-e-roadmap) ![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Ubuntu-0078D6?logo=windows&logoColor=white)

## Visão geral

Candidaturas em tecnologia envolvem triagem repetitiva de vagas e cuidado com dados pessoais. O Anbu-ops reúne scripts locais e instruções para agentes de IA para levar uma vaga pública até um currículo final (Markdown ou PDF A4 local), revisado e com o contato injetado apenas na etapa final local. O fluxo combina pesquisa/importação offline por padrão, `posting-guard`, histórico local de vagas, classificação de trajeto, humanização, checagem de fatos, varredura de vazamentos e compilação PDF local zero-npm — com checkpoint humano antes de gerar o currículo e candidatura sempre manual.

O projeto é local-first, sem dependências npm, sem scraping autenticado e sem candidatura automática. A versão estável `1.3.0` (release de 2026-12-31) amplia a cobertura de testes reais do módulo visual LinkedIn — `hashtag-wall`, preservação de URLs, modo before/after do `detect.py` e bordas do `linkedin-draft` — mantendo a publicação manual; a `1.2.0` (tag `v1.2.0`) consolida autonomia em três níveis, permissões OpenCode sincronizadas e runner noturno restrito, com CI matricial Ubuntu + Windows de 16 suítes por SO (32/32 checks) no Node 22 e Python 3.12. O endurecimento operacional da `1.1.0` e o histórico anterior permanecem documentados; as tags `v0.2.3`, `v0.3.0`, `v1.0.0`, `v1.1.0` e `v1.2.0` estão preservadas. A `1.3.1` (release de 2027-01-01) sanitiza placeholders de testes, adiciona documentação leve de navegação no código e a marca autoral `CT/GX`, sem mudança de comportamento.

**[English](README-EN.md)** · **[Segurança e privacidade](docs/SEGURANCA.md)** · **[Licença](LICENSE)**

## Funcionalidades e ferramentas

| Ferramenta | Função |
|---|---|
| `job-search.mjs` | Pesquisa e importação local de JSON, JSONL, RSS 2.0, Atom 1.0 e HTML salvo de página de vaga (JSON-LD `JobPosting`); rede pública HTTPS opt-in com `--allow-network`; separa `approved`/`flagged`; flags `--history` e `--record-seen`; `--limit` ajustável no CLI. |
| `job-history.mjs` | Histórico local em JSONL (`career-data/vagas-historico.local.jsonl`) com dedupe, TTL de 60 dias para `vista`/`descartada`, `inscrita` sem expiração, motivo opcional de descarte (`--motivo`/`--reason`), `--force-status` e escrita atômica `0o600` em POSIX. |
| `posting-guard.mjs` | Examina texto e HTML em busca de caracteres invisíveis, marcações suspeitas e instruções embutidas; `exit 0` segue e `exit 3` exige revisão humana. |
| `check-facts-ptbr.mjs` | Valida números, cargas horárias e siglas contra as fontes do perfil depois da humanização. |
| `commute-class.mjs` | Classifica CEP/bairro conforme as regras locais e compara a janela de horário da vaga com compromissos opcionais configurados pelo usuário. |
| `skills/li-human/` | Humaniza o rascunho em português brasileiro com o léxico local; `detect.py --cv` avalia currículos sem exigir voz de 1ª pessoa. |
| `pdf-cv.mjs` | Compila JSON → HTML local + PDF A4 (1 página) zero-npm; template `ats-1p`; presets adaptativos (`espacoso`, `padrao`, `compacto`, `limite`, piso `8.5pt`, pesos fixos) e fallback determinístico de layout; a verificação `--verify-python` com `pypdf` confirma páginas e MediaBox A4; gates offline/fatos/privacidade/Markdown/contato. |
| `finalize-cv.mjs` | Pipeline único check-facts → renderização local → leak-scan com saída JSON enxuta e sem ecoar conteúdo. |
| `linkedin-draft.mjs` | Gera rascunho visual HTML do post em `output/` a partir de JSON local (1-3 cards), com guarda de PII que bloqueia a geração. |
| `render-cv-local.mjs` | Insere telefone e e-mail somente no arquivo final renderizado; grava em arquivo por padrão e exige `--stdout` explícito para imprimir. |
| `sync-agents.mjs` e `leak-scan.mjs` | Geram pontes de agentes a partir de `AGENTS.md` e procuram possíveis dados pessoais ou credenciais em arquivos compartilháveis, no stage do Git, em arquivo único (`--file`) ou no histórico. |
| `autonomy-policy.mjs` | Política determinística de três níveis (`allow`/`ask`/`deny`) para leitura, escrita, comandos, rede, dados protegidos, ações externas e rotinas noturnas. |
| `opencode-permissions.mjs` | Gera e faz merge seguro do objeto `permission` do OpenCode no `opencode.json` ignorado do projeto; não altera o config global. |
| `nightly-run.mjs` | Runner noturno Nível 3 com allowlist, dry-run, lock atômico, timeouts, logs/resumos em `career-data/runtime/` e impressão de schedule sem registro no Windows. |

## Início rápido

Requisitos: Node.js 22 (sem `npm install`), Git e um navegador Chromium/Edge para o PDF. Para humanização, `--verify-python` e checagens de PDF, use Python 3.12+ com `pypdf` (`py -3 -m pip install pypdf` no Windows). O `run-python.mjs` aceita caminho absoluto ou comando composto como `py -3` em `config.python`; o `pdf-cv.mjs` usa a mesma resolução na ordem `ANBU_PYTHON` → `config.python` → `py -3` no Windows → `python`/`python3`.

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

```powershell
# Windows: instale o verificador e aponte o ANBU_PYTHON para o Python real
py -3 -m pip install pypdf
$env:ANBU_PYTHON = (py -3 -c "import sys; print(sys.executable)")
```

As pontes geradas pelo `sync-agents.mjs` são ignoradas pelo Git; rode-o novamente após editar `AGENTS.md`. `node career-tools/sync-agents.mjs --check` apenas verifica as pontes sem sobrescrever arquivos (usado pelo CI). O `setup.mjs` coleta telefone e e-mail com entrada oculta somente em terminal interativo (sem TTY, a coleta é ignorada) e grava `config.local.json` na raiz e `career-data/contato.local.json` (contato real), ambos fora do Git. As regras do OpenCode também protegem `contato.local.json` na raiz e o alias legado `career-data/config.local.json`. Por padrão, o `setup.mjs` faz merge do `config.local.json` e preserva chaves manuais; use `node career-tools/setup.mjs --reset-config` apenas quando quiser substituir o arquivo completo (ainda assim, faça backup antes). As demais suítes e o `leak-scan.mjs` estão em [Desenvolvimento, testes e licença](#desenvolvimento-testes-e-licença).

O projeto não faz scraping autenticado (login, cookies ou contorno de anti-bot). Portais como LinkedIn, CIEE e Nube podem exigir login, cookie ou anti-bot; não há bypass. Nesses casos, pare no login/429 e use texto/HTML público salvo manualmente em `career-data/vagas-manuais/` (ignorado pelo Git), com `job-search.mjs --input`, `posting-guard --in` e `commute-class --in`. Coletores externos opcionais, como `Reach`, ficam fora do repositório e entram apenas via `--input`; o contrato está em [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md).

### Horário opcional do commute

Chaves críticas de perfil em `config.local.json` (raiz; arquivo ignorado pelo Git): `formatura`, `turno`, `carga_diaria`, `inglês` (aceita também o alias `ingles`), `senioridades` e `prioridades_areas`. O `nightly-run.mjs` reporta apenas os nomes dessas chaves quando faltam, sem expor valores. Importante: nenhum script de `career-tools/` lê os valores de `inglês`, `turno` ou `carga_diaria`; são metadados para o agente/humano e checagem de prontidão. `senioridades` usa uma lista de rótulos (ex.: `["estagio", "junior"]`) e `prioridades_areas` usa níveis por área (ex.: `[{ "nivel": 1, "areas": ["backend"] }]`). O exemplo fictício completo está em [`examples/career-data/config.local.json`](examples/career-data/config.local.json), cuja cópia de trabalho deve ficar na raiz como `config.local.json`.

O `commute-class.mjs` pode comparar a janela de horário extraída do texto público da vaga com compromissos locais em `config.local.json` (chaves privadas, não versionadas):

| Chave em `trajeto.horarios` | Formato | Uso no alerta |
|---|---|---|
| `aula_termina` | `HH:MM` ou minutos | Fim de aula/compromisso fixo; avisa sobre sobreposição com a janela da vaga. |
| `deslocamento_min` | número em minutos | Margem mínima entre o compromisso e o início; também usada com `saida_origem`. |
| `saida_origem` | `HH:MM` | Horário de saída da origem; somado a `deslocamento_min` para estimativa conservadora de chegada. |

Os alertas são conservadores e **não calculam rota, trânsito ou tempo real de porta a porta**; CEP/bairro continuam sendo a base de classificação logística.

## Como funciona

Da entrada de uma vaga pública até o currículo final local — sem scraping autenticado e sem candidatura automática. Cada parte tem um papel claro:

* **Scripts locais:** protegem a entrada (gate de privacidade, sanitização e `posting-guard`), evitam vagas repetidas no histórico, classificam o trajeto, validam fatos, compilam o PDF local e varrem vazamentos.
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

## Arquitetura e fluxo real (atual)

- **PDF local A4 (1 página):** `career-tools/pdf-cv.mjs` (HTML local + Chromium/Edge headless, zero-npm). Template padrão `ats-1p`, presets adaptativos `espacoso`, `padrao`, `compacto`, `limite` (piso `8.5pt`, pesos fixos) e fallback determinístico de layout; com `--verify-python`, o `pypdf` confirma páginas, texto, rodapé e MediaBox A4 (conforme `docs/PDF-FASE5.md`).
- **Temporários internos:** rascunhos sem PII, HTMLs/snapshots intermediários e saídas de validação ficam em `output/_tmp/` (não em `%TEMP%`). O conteúdo de `output/_tmp/` é limpo após gerar/validar o `_v1`; `output/_backup/` e PDFs finais não são tocados.
- **HARD STOP antes do PDF:** triagem de requisitos da vaga → rascunho sem PII em `output/_tmp/` → `humanize.py` → banca de 8 perspectivas em uma única sessão/subagente → `check-facts-ptbr.mjs` + `detect.py --cv --json` (com nova humanização se a banca editar a prosa) → compilação única do `_v1` (`--version 1`, `--layout auto`, 1 página, `--verify-python --strict`) → scorecard compacto.
- **Banca editorial (8 avaliadores):** escala realista (`6.0–7.2/10` para estágio honesto sem experiência formal e requisitos parciais), separação entre **Forma e honestidade do CV** e **Competitividade real na vaga**, crítica/risco obrigatório por avaliador, penalidade para gaps reais obrigatórios e justificativa sob demanda (ver `skills/banca-8-avaliadores.md`).
- **Pacote obrigatório de 7 itens:** após aprovação no `HARD STOP`/geração do `_v1`, a resposta traz currículo (caminho + scorecard + nota `detect.py --cv`), vaga/link oficial aprovado por `posting-guard`, resumo da empresa, aderência (Atendido/Parcial/Gap real), logística/bolsa/`commute-class`, status/alertas e preparação rápida.
- **Busca de vagas (AGENTS.md, seção 6):** fallback por capacidade (`websearch` → recursos dedicados da sessão, exceto `firecrawl` → checagem segura no `PATH` → `firecrawl` por último → snapshot/manifesto local offline); allowlist em 3 níveis (Nível 1 direto, Nível 2 só com confirmação oficial/ATS Nível 1, Nível 3 descartado); regras de “vaga viva” (`datePosted` > 60 dias sem prazo futuro explícito descartada, sem Banco de Talentos por padrão, checagem da página mãe em links diretos) e higiene do Top 3–5.
- **Privacidade local-first:** `config.local.json`, `career-data/` e `output/` são ignorados pelo Git. Pontes geradas por `node career-tools/sync-agents.mjs` não são rastreadas/ignoradas. Contato real só é injetado na etapa final local.

## Segurança e privacidade

O Anbu-ops é local-first, mas não é uma barreira de isolamento contra o sistema operacional ou o provedor do modelo de IA. O `.gitignore` reduz commits acidentais e não impede leitura por processos com permissão; prompts enviados a um modelo remoto podem ser processados pelo provedor. O uso de dados reais depende de permissões locais (sandbox do agente, sistema operacional e diretório de saída).

- **Rede e transporte:** offline por padrão; fontes remotas só com `--allow-network`, apenas HTTPS público, sem cookies, credenciais na URL ou cabeçalhos de autorização. O transporte bloqueia faixas privadas IPv4/IPv6 (incluindo `::/96`, IPv4-compatible e NAT64), revalida no máximo 3 redirects, limita tempo (10 s), tamanho (2 MiB), `Content-Type` e taxa por host e não repete 429/503; XML com `DOCTYPE`/`ENTITY` ou `CDATA` não fechado é rejeitado e falha do `posting-guard.mjs` marca a vaga `blocked` (falha fechada). Detalhes: [SSRF e transporte](docs/FASE3-PESQUISA-VAGAS.md#ssrf-e-transporte-job-search-netmjs), [parsing e limites](docs/FASE3-PESQUISA-VAGAS.md#parsing-e-limites), [integração com posting-guard](docs/FASE3-PESQUISA-VAGAS.md#integração-com-posting-guard) e [rede e escrita local](docs/SEGURANCA.md#rede-e-escrita-local).
- **Privacidade e escrita:** o gate bloqueia CPF, CNPJ, e-mail e telefone brasileiro em parâmetros e URLs (`exit 2`, sem ecoar valores). `--out` e o histórico local recusam caminhos rastreados, privados/protegidos, não ignorados, diretórios e symlinks; o histórico guarda só metadados sem PII, com escrita atômica e `0o600` em POSIX. `inscrita` nunca expira, rebaixar exige `--force-status` e `--record-seen` preserva status ativo e `updatedAt` sem renovar TTL. O renderizador grava em arquivo por padrão e injeta o contato só no fim; `--stdout` é explícito e avisado. Detalhes: [privacidade](docs/FASE3-PESQUISA-VAGAS.md#privacidade), [histórico local](docs/FASE3-PESQUISA-VAGAS.md#histórico-local-job-historymjs) e [escrita local](docs/SEGURANCA.md#rede-e-escrita-local).
- **Controle humano:** nenhuma candidatura é automática; o agente só escreve o rascunho após aprovação no checkpoint e nunca registra `inscrita` sozinho. O `leak-scan.mjs` é heurístico, não inspeciona PDFs, imagens, arquivos compactados ou outros binários e não substitui revisão humana nem ferramentas de secret scanning; `--history` é opcional e pode sinalizar credenciais antigas já removidas. Detalhes: [limites dos agentes](docs/SEGURANCA.md#limites-dos-agentes) e [scanner](docs/SEGURANCA.md#scanner-anti-vazamento).

Detalhes técnicos: [SEGURANCA.md](docs/SEGURANCA.md) e [SECURITY.md](docs/SECURITY.md) (limites dos agentes, entrada oculta do setup e scanner), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md) (SSRF, parsing, histórico e contrato `--input`), [PDF-FASE5.md](docs/PDF-FASE5.md) (PDF local) e [opencode-permissions.md](docs/opencode-permissions.md) (contrato de permissões do OpenCode).

## Autonomia e permissões (v1.2.0)

A v1.2 separa política executável de instruções em prosa. O `autonomy-policy.mjs` responde `allow`, `ask` ou `deny` para três níveis:

| Nível | Uso típico | Limite principal |
|---|---|---|
| 1 — Assistido | Pesquisa, leitura, análise e rascunhos | Escrita relevante, config, comandos e ações externas exigem aprovação. |
| 2 — Supervisionado | Testes, guards, leak-scan e dados operacionais | Config, exclusões, externas sensíveis e irreversíveis continuam `ask`. |
| 3 — Autônomo restrito | Rotina noturna allowlistada, checks e resumos em `career-data/runtime/` | Sem candidatura, publicação, mensagem, alteração de dados protegidos/output ou comando arbitrário. |

Bloqueios absolutos: exposição de PII/segredos, `config.local.json` e `contato.local.json` na raiz, `career-data/config.local.json` (alias legado de config), `career-data/contato.local.json` (contato real), `output/`, `.env`, candidaturas/publicações/mensagens automáticas e registro real no Agendador do Windows sem opt-in. O `sync-agents.mjs` grava o objeto `permission` no `opencode.json` do projeto (ignorado pelo Git) usando `opencode-permissions.mjs`; o config global do OpenCode não é modificado. Não há limite nativo de concorrência de subagentes verificado nesta instalação, então a regra continua sendo uma sessão/subagente por vez e o runner noturno usa lock local com concorrência máxima 1.

### Runner noturno local

O `nightly-run.mjs` é estritamente Nível 3. Sem `--run`, ele apenas simula:

```sh
node career-tools/nightly-run.mjs --dry-run --all
node career-tools/nightly-run.mjs --run --task leak-scan --task runtime-summary
node career-tools/nightly-run.mjs --print-schedule
```

Tarefas allowlistadas: `tests`, `leak-scan`, `runtime-summary` e `public-research-triage`. Lock, logs JSONL e resumos JSON/Markdown ficam em `career-data/runtime/`, diretório ignorado pelo Git. O lock recusa uma segunda execução e remove apenas lock órfão com PID morto; timeouts encerram o filho e registram `timeout`; SIGINT/SIGTERM registram `interrupted`. A triagem pública local lê apenas entradas já salvas em `career-data/runtime/research-inbox/` (ou `--research-dir`), não busca rede, não aplica vagas e não envia mensagens. `--print-schedule` imprime um modelo `schtasks` com `%USERPROFILE%`, mas não registra tarefa no Windows. Se o usuário optar por registrar a tarefa manualmente, execute o comando `schtasks` com `%USERPROFILE%` no **cmd.exe**; no PowerShell, aspas e expansão de variáveis podem divergir. O repositório não executa `/Create` automaticamente.

## Status e roadmap

**Versão estável:** `1.3.1` (release de 2027-01-01) · **Tags anteriores:** `v1.2.0` e `v1.1.0` (2026-12-31) e `v1.0.0` (2026-12-30) · **Status:** `Stable`; a `v1.2.0` fechou com CI verde 32/32 em Ubuntu + Windows (Node 22.24.0; Python 3.12.16/3.12.10), a CI da `v1.3.1` é validada pelo workflow do PR e o smoke test manual de 6 passos (`docs/opencode-permissions.md:114-122`) segue pendente.

### v1.3.1 — 2027-01-01

- Testes: placeholders sintéticos em `test_check_facts_ptbr.mjs`, `test_setup.mjs` e `examples/career-data/contato.local.json`, preservando os formatos de padrão (semver, CEP mascarado, `mmm/aaaa`, telefone).
- Código: cabeçalho de navegação e comentários curtos nos arquivos próprios de `career-tools/`, com a marca autoral `CT/GX` restrita a trechos próprios; `third_party/` e arquivos adaptados de terceiros intocados.
- Sem mudança de lógica, assinaturas, regex de produção, exit codes, contrato `--json` ou CLI; `v1.4` segue não implementada, smoke test manual de 6 passos (`docs/opencode-permissions.md:114-122`) pendente e a CI da `v1.3.1` validada pelo workflow do PR.

### v1.3.0 — 2026-12-31

- Regressões reais de `hashtag-wall` via `humanize.py --json` e `detect.py --json`: 7 hashtags não formam muro e 8 formam, inclusive com acentos e separadas por vírgula (fix mínimo do regex em `skills/li-human/slop.json`: `\s*` → `[\s,]*`).
- `humanize.py` preserva URLs `http`/`https` byte a byte durante a reescrita lexical; `detect.py` cobre o modo before/after (2 arquivos) com vereditos e delta.
- Cinco bordas do `linkedin-draft.mjs` testadas — `title` vazio, label acima de 80 caracteres, template sem `{{CARDS}}`, `--template` custom válida e `-o` sem valor — todas corretas no primeiro teste, sem alteração de produção.
- Validação da release: 16/16 suítes locais verdes, `sync-agents.mjs --check` ok e `leak-scan` com `errors=0` e `outsideThirdParty=0` (baseline `warnings=5`, `ignored=68`); a CI remota da release é validada pelo workflow do PR.
- A inspeção final do post permanece manual via `templates/linkedin-playbook.md`; `v1.4` segue não implementada e o smoke test manual de 6 passos (`docs/opencode-permissions.md:114-122`) continua como gate operacional pendente.

### v1.2.0 — 2026-12-31

- Política determinística de três níveis em `autonomy-policy.mjs`, com testes.
- Permissões OpenCode conservadoras geradas por `opencode-permissions.mjs` e integradas ao `sync-agents.mjs` no `opencode.json` ignorado do projeto.
- Runner noturno restrito em `nightly-run.mjs`, com lock, timeouts, cancelamento, logs/resumos sem PII, schedule apenas impresso e testes dedicados.
- CI matricial com 16 suítes por SO (32/32 checks), incluindo `test_nightly_run.mjs`, `test_autonomy.mjs` e `test_opencode_permissions.mjs`.
- Correções de portabilidade validadas no CI: caminhos cross-drive no `leak-scan`, navegadores POSIX no `pdf-cv`, fontes HTML cross-drive e token/aspas do schedule noturno.
- O smoke-test manual das permissões no OpenCode Desktop permanece como gate humano pós-release.

### v1.1.0 — 2026-12-31

- Banca em oito perspectivas sequenciais em uma única sessão/subagente, com ordem humanização → banca → `check-facts` → `detect` → PDF e re-humanização após edições.
- Endurece busca com circuit breaker para cota/402/auth, parada em 429/login/authwall/JS-cookie, pré-filtro de localidade e entrada manual em pasta ignorada.
- Adiciona merge seguro de config, comando Python composto, fallback `py -3`, MediaBox no modo texto, fallback CEP-bairro, alertas de horário/turno, motivo de descarte, leak `--file`, comparação de domínios por hostname e limpeza de labels do LinkedIn.
- CI passa a instalar `pypdf` e executar as 13 suítes locais.

| Item | Status | Observação |
|---|---|---|
| Base local (Fases 1-2) | Implementado | `posting-guard`, `check-facts-ptbr`, `li-human`, `commute-class`, `render-cv-local`, `sync-agents`, `leak-scan` e `setup`. |
| Fase 3A - pesquisa pública de vagas | Implementado | `job-search.mjs` offline-first, guardas de privacidade/SSRF/`posting-guard` e testes. |
| Fase 3B - histórico e orquestração local | Implementado | `job-history.mjs` com dedupe, TTL, `inscrita` sem expiração, `--force-status`; orquestração em `AGENTS.md`. |
| v0.2.1 - HTML intake, `finalize-cv` e `--cv` | Implementado | Ingestão de HTML único/JSON-LD no `job-search.mjs`, wrapper `finalize-cv.mjs`, modo `--cv` em `detect.py` e ajustes PT-BR. |
| v0.2.2 - módulo LinkedIn build-in-public | Implementado | `linkedin-draft.mjs`, `templates/linkedin-playbook.md`, `templates/linkedin-refs.example.md` e `templates/linkedin-visual-draft.html`. |
| v0.2.3 - siglas/ATS, voz e modalidade | Implementado | Siglas alfanuméricas/ATS em `check-facts-ptbr.mjs`, `REPORT_VERBS`/teto de `VOICE` em `detect.py`, `modalitySource`/`modalityHints` em `job-search-parse.mjs` e âncora `/third_party/career-ops/examples/` no `.gitignore`. |
| v0.3.0 - PDF Fase 5, banca estrita e regras de busca | Implementado (checkpoint) | `pdf-cv.mjs` (`ats-1p`, presets adaptativos, fallback `pypdf`), temporários em `output/_tmp/`, banca 8 avaliadores com escala realista/2 dimensões/gaps reais, pacote 7 itens, fallback por capacidade + allowlist 3 níveis + vaga viva/higiene Top 3–5 (seção 6). |
| v1.0.0 - Release consolidada | Implementado e validado localmente | Endurecimento de CEP/bairro no commute, intervalo/dedupe no histórico do leak-scan e verificação A4/MediaBox no PDF; 13/13 suítes verdes com Python/pypdf; E2E de PDF com dados fictícios e triagem pública com guards. |
| v1.1.0 - Hardening e documentação | Implementado e validado localmente | Banca sequencial, anti-bot/circuit breaker, merge seguro de config, Python `py -3`, alertas de horário, motivo no histórico, leak `--file`, domínios por hostname, labels LinkedIn e CI com 13 suítes + `pypdf`. |
| v1.2.0 - Autonomia e execução noturna | Implementado e validado em CI | Política de três níveis, permissões OpenCode e runner noturno restrito; release `v1.2.0` com CI 32/32. Smoke manual do Desktop pendente; agendamento real continua opt-in manual. |
| v1.3.0 - LinkedIn visual | Implementado e validado localmente | Regressões reais de `hashtag-wall` (7 vs. 8, acentos e vírgulas, com fix do `slop.json`), preservação de URLs no `humanize.py`, modo before/after do `detect.py` e bordas do `linkedin-draft.mjs`; inspeção final manual pelo `templates/linkedin-playbook.md`; CI da release validada pelo workflow do PR. |
| v1.3.1 - Higiene de testes e navegação | Implementado e validado localmente | Placeholders sintéticos em fixtures, cabeçalhos/comentários de navegação e marca `CT/GX` em código próprio; sem mudança de comportamento; CI da release validada pelo workflow do PR. |
| Permissões do OpenCode e Python | Parcialmente automatizado | `sync-agents.mjs` gera o objeto `permission` no `opencode.json` do projeto; `docs/opencode-permissions.md` documenta o contrato. Humanizador e PDF usam Python 3.12+; `ANBU_PYTHON` tem precedência, seguido de `config.python`, `py -3` no Windows e `python`/`python3`; `run-python.mjs` aceita comando composto. |
| `leak-scan` e `pdf_engine` | Implementado com limites | `--history-range`, `--file` e dedupe histórica; o scanner não lê binários; `pdf_engine` é apenas metadado (padrão `nenhum`). |
| LinkedIn build-in-public | Ferramenta local | Gera rascunho/HTML local com guarda de PII e remove numeração redundante do label; a publicação é manual e não foi executada na release. |

### Limitações conhecidas (honestas)

- A banca de 8 avaliadores é um protocolo manual do agente, sem comando autônomo no CLI; a execução em uma única sessão/subagente depende de o agente seguir o `AGENTS.md`.
- LinkedIn, CIEE e Nube podem ter login/anti-bot; não há bypass. Em 429/login, use texto/HTML público salvo manualmente em `career-data/vagas-manuais/`.
- A busca web pode falhar por cota/provedor; o fallback por CLI pública, Firecrawl e manifesto offline é manual conforme `AGENTS.md`. O circuit breaker é regra operacional para o agente, não um serviço/estado compartilhado entre execuções.
- O `commute-class.mjs` compara a janela da vaga com `aula_termina`, `deslocamento_min` e `saida_origem` opcionais e classifica CEP/bairro; os alertas são conservadores e não calculam tempo real de porta a porta, trânsito ou todos os compromissos do usuário.
- O `leak-scan.mjs` é heurístico, não inspeciona binários/PDFs; `--history` completo pode ser lento, então prefira `--history-range` em releases.
- A integração nativa com agente externo de pesquisa ainda não faz parte de `career-tools/` (`v3.0`).

### Roadmap

- `v1.3.1` — release atual (2027-01-01): higiene de testes (placeholders sintéticos) e navegação leve no código com a marca `CT/GX` em código próprio; sem mudança de comportamento; `v1.4` segue não implementada e o smoke test manual pendente.
- `v1.3.0` — release anterior (2026-12-31): checagens visuais do módulo LinkedIn com regressões reais de `hashtag-wall` (7 vs. 8 hashtags, acentos e vírgulas), preservação de URLs no `humanize.py`, modo before/after do `detect.py` e bordas do `linkedin-draft.mjs` (título vazio, label longo, template custom); a inspeção final permanece manual, guiada por `templates/linkedin-playbook.md`, sem automação, publicação, candidatura ou mensagem automática no LinkedIn.
- `v1.4` — **não implementado**: funil reverso e integração Gmail `READ-ONLY` opt-in; recomenda-se usar uma conta profissional dedicada.
- `v1.2.0` — release anterior (2026-12-31): autonomia em três níveis, permissões OpenCode sincronizadas e runner noturno restrito com lock, timeouts, logs e schedule apenas impresso/simulado.
- `v1.1.0` — release anterior (2026-12-31), com hardening de config/Python/commute/leak/histórico, CI completo e documentação de horários.
- `v1.0.0` — release anterior (2026-12-30), consolidando a linha `v0.3.x`, os guards de busca/PDF e a verificação A4.
- `v2.0` — polimento pesado de código.
- `v3.0` — integração nativa do agente de pesquisa.

## Desenvolvimento, testes e licença

Rode as 16 suítes e o scanner com Node.js 22; para as suítes Python/PDF, use Python 3.12+ com `pypdf` e `ANBU_PYTHON` configurado:

```sh
node career-tools/test_check_facts_ptbr.mjs
node career-tools/test_commute_class.mjs
node career-tools/test_run_python.mjs
node career-tools/test_render_cv_local.mjs
node career-tools/test_setup.mjs
node career-tools/test_leak_scan.mjs
node career-tools/test_li_skills.mjs
node career-tools/test_sync_agents.mjs
node career-tools/test_autonomy.mjs
node career-tools/test_opencode_permissions.mjs
node career-tools/test_job_search.mjs
node career-tools/test_job_history.mjs
node career-tools/test_finalize_cv.mjs
node career-tools/test_linkedin_draft.mjs
node career-tools/test_pdf_cv.mjs
node career-tools/test_nightly_run.mjs
node career-tools/leak-scan.mjs --json
```

O CI usa Node 22 e Python 3.12, instala `pypdf` e executa as 16 suítes em Ubuntu e Windows (32/32 checks na release `v1.2.0`); localmente, com Node 22+, Python 3.12+ e `pypdf`, o mesmo conjunto passa. O teste `unreadable-file` (`chmod 000`) roda no CI Ubuntu e é pulado em Windows/root. Avisos do `leak-scan.mjs` exigem revisão; use `--strict` quando a política do projeto exigir que avisos também bloqueiem a execução. `AGENTS.md` é a fonte única de instruções dos agentes; `sync-agents.mjs` gera as pontes, e o OpenCode expõe uma única skill chamada `anbu-ops`.

Estrutura: `career-tools/` (scripts, validações e testes), `skills/` (fluxos internos de apoio), `.opencode/` (skill do OpenCode), `examples/` (fixtures sintéticos usados pelos testes), `third_party/` (núcleo mínimo de referência com licenças preservadas) e `AGENTS.md` (fonte única para agentes). Em `docs/`: [SEGURANCA.md](docs/SEGURANCA.md), [SECURITY.md](docs/SECURITY.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md), [opencode-permissions.md](docs/opencode-permissions.md) e [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).

O código próprio é distribuído sob a licença [MIT](LICENSE). `third_party/` mantém as licenças originais (MIT e OFL 1.1 para fontes); consulte [`NOTICE.md`](NOTICE.md) para créditos e atribuições. Os tamanhos e contagens de arquivos mudam a cada release; prefira medi-los localmente com Git e o sistema de arquivos.
