# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![Platforms](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-0078D6?logo=windows&logoColor=white)](#compatibilidade-com-agentes) [![Version](https://img.shields.io/badge/Version-0.2.0-2563EB)](#estado-do-projeto) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#estado-do-projeto) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

Kit local-first para apoiar candidaturas em tecnologia: verificação de vagas, pesquisa e importação segura de vagas públicas, preparação de currículo ATS em Markdown, humanização de texto, validação de fatos e classificação de deslocamento. O projeto prioriza dados locais e conteúdo verificável, sem inventar experiências, métricas ou competências.

**[Documentação em inglês](README-EN.md)** · **[Segurança e privacidade](docs/SEGURANCA.md)** · **[Licença](LICENSE)**

## O que o projeto oferece

| Área | Ferramenta | Função |
|---|---|---|
| Pesquisa de vagas | `job-search.mjs` | Importa JSON, JSONL, RSS 2.0, Atom 1.0 e HTML salvo; modo offline por padrão e rede HTTPS pública opcional com `--allow-network`; aplica gate de privacidade, deduplicação, flags opt-in `--history`/`--record-seen` e passagem obrigatória pelo `posting-guard.mjs` (apoiado por `job-search-net.mjs` e `job-search-parse.mjs`). |
| Histórico de vagas | `job-history.mjs` | Mantém JSONL local em `career-data/vagas-historico.local.jsonl` com dedupe, TTL de 60 dias para `vista`/`descartada` (`inscrita` nunca expira), `--force-status` e escrita atômica `0o600` em POSIX. |
| Verificação de vagas | `posting-guard.mjs` | Examina texto e HTML em busca de caracteres invisíveis, marcações suspeitas e instruções embutidas. |
| Currículo | Fluxo ATS | Estrutura o currículo em Markdown e reformula palavras-chave somente quando sustentadas por fatos reais. |
| Humanização | `skills/li-human/` | Revisa linguagem em português brasileiro usando o léxico local. |
| Integridade factual | `check-facts-ptbr.mjs` | Verifica números, cargas horárias e siglas após a humanização. |
| Deslocamento | `commute-class.mjs` | Classifica oportunidades conforme regras de trajeto configuradas pelo usuário. |
| Contato local | `render-cv-local.mjs` | Insere telefone e e-mail no documento final sem exigir que sejam enviados no prompt do agente. |
| Integração com agentes | `sync-agents.mjs` | Gera arquivos de integração que apontam para `AGENTS.md`. |
| Privacidade | `leak-scan.mjs` | Procura possíveis dados pessoais e credenciais em arquivos compartilháveis e no stage do Git. |

## Como funciona

Da entrada de uma vaga pública até o currículo final em Markdown — sem scraping autenticado e sem candidatura automática. Cada parte tem um papel claro:

* **Scripts locais:** protegem a entrada (gate de privacidade, sanitização e `posting-guard`), evitam vagas repetidas no histórico, classificam o trajeto, validam fatos, inserem seus contatos só na renderização local e varrem vazamentos.
* **Você (checkpoint):** revisa link, resumo, trajeto e lacunas antes de qualquer currículo ser gerado — e confirma manualmente quando se candidatar.
* **Agente:** executa o matching e escreve o rascunho apenas após a sua aprovação.

**1. Entrada e triagem**

```mermaid
flowchart LR
    A["Entrada / fontes +<br/>gate de privacidade pré-fetch<br/>(job-search.mjs)"] --> P["Sanitização +<br/>posting-guard.mjs<br/>(job-search-parse.mjs)"]
    P --> S["Dedupe, filtros,<br/>--history e --limit<br/>(job-history.mjs)"]
    S --> O["Saída e --out<br/>(approved / flagged)"]
    O -->|Flagged| H["Revisão humana"]
    O -->|Approved| R["--record-seen<br/>(vista)"]
    O -->|Approved| C["commute-class.mjs<br/>→ Checkpoint humano<br/>(segue na etapa 2)"]
```

**2. Preparação do currículo (pós-aprovação)**

```mermaid
flowchart LR
    M["Matching e rascunho<br/>(agente)"] --> H["Humanizador local<br/>(li-human)"]
    H --> F["Fact Checker<br/>(check-facts-ptbr.mjs)"]
    F -->|Falha| M
    F -->|Fatos válidos| R["Renderização local<br/>(render-cv-local.mjs)"]
    R --> L["leak-scan.mjs +<br/>Markdown final"]
```

Candidatura é sempre manual: só após sua confirmação a vaga muda para `inscrita` no `job-history.mjs`.

## Começo rápido

### Requisitos

- Node.js 22.
- Python 3.12 para os recursos Python, incluindo o humanizador. O restante do kit que não depende de Python pode ser utilizado sem ele.
- Git para a verificação de arquivos rastreados, conteúdo preparado no stage e auditoria opcional do histórico.

### Configuração

Na raiz do repositório, execute:

```sh
node career-tools/setup.mjs
node career-tools/sync-agents.mjs
```

O setup cria `config.local.json` e, quando executado em um terminal interativo, permite cadastrar telefone e e-mail com entrada oculta. Em ambientes sem TTY, a coleta de contato é ignorada; não há fallback para entrada visível. Os arquivos locais são ignorados pelo Git, mas isso **não** é uma barreira de acesso para processos ou agentes que tenham permissão de ler o sistema de arquivos.

### Pesquisa e importação de vagas

O modo padrão é offline e aceita arquivos JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML salvo via `--input`:

```sh
node career-tools/job-search.mjs --input caminho/vagas.json --query "node backend" --city "São Paulo" --state SP --modality remoto --limit 20 --json
node career-tools/job-search.mjs --sources caminho/manifesto.json --dry-run --json
```

O `--dry-run` valida o manifesto e o gate de privacidade sem rede nem escrita. Para consultar feeds HTTPS públicos definidos em um manifesto JSON, use `--sources caminho/manifesto.json`; a rede só é habilitada com `--allow-network`. `--modality` aceita `remoto`, `hibrido`, `presencial` ou `qualquer` (padrão); `--limit` tem padrão 20 (máximo 100) e `--max-requests`, padrão 10 (máximo 30). `--use-config` lê somente `cargo_alvo`, `cidade` e `uf` públicos de `config.local.json`, e `--out` só grava em pasta ignorada pelo Git ou temporária.

O projeto não faz scraping autenticado (LinkedIn, Indeed, Gupy etc.) nem usa login, cookies ou contorno de anti-bot. Coletores externos opcionais, como `Reach`, ficam fora deste repositório e entram apenas via `--input`.

O `job-search.mjs` aceita `--history <arquivo>` para ignorar vagas vistas nos últimos 60 dias (contadas em `summary.skippedSeen`) e `--record-seen` para gravar as vagas aprovadas como `vista` — nunca `inscrita`, nunca em `--dry-run` e nunca quando o comando falha. O histórico é opt-in (`--history` ausente não cria arquivo) e usa por padrão `career-data/vagas-historico.local.jsonl`.

### Histórico local de vagas

`node career-tools/job-history.mjs` mantém um JSONL local ignorado pelo Git, com metadados mínimos (`id`, URL canônica, empresa, título, chaves normalizadas, status e datas UTC), sem descrição, currículo ou PII. O dedupe ocorre por id, URL ou empresa + título; `vista`/`descartada` expiram após 60 dias (ajustável com `--ttl-days`) e `inscrita` nunca expira. Caminhos rastreados, arquivos privados/protegidos, caminhos não ignorados e symlinks são recusados; JSONL corrompido falha sem sobrescrever. A escrita é atômica (temporário no mesmo diretório + rename), com permissão `0o600` em POSIX. O `record` manual exige `--force-status` para rebaixar `inscrita` para `vista`/`descartada`, e o `--record-seen` preserva status ativo e `updatedAt` (sem renovar TTL).

```sh
node career-tools/job-history.mjs check --json
node career-tools/job-history.mjs record --status vista --url "https://example.invalid/vaga/1" --company "Empresa Exemplo" --title "Dev Exemplo"
node career-tools/job-history.mjs list --json
node career-tools/job-search.mjs --input caminho/vagas.json --history career-data/vagas-historico.local.jsonl --record-seen --json
```

O repositório não embute o coletor externo `Reach`: ele fica fora do repositório, sem cookies, login ou credenciais, e pode entregar JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML salvo via `--input`; todo resultado passa pelo `job-search.mjs` e pelo `posting-guard.mjs`. O contrato detalhado e o checklist de adoção estão em [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md). Não há URLs reais inventadas no repositório; exemplos usam domínios reservados (`example.invalid`, `example.test`).

### Verificação de vaga

```sh
node career-tools/posting-guard.mjs --in caminho/da-vaga.txt --strict --verdict
```

Para HTML salvo localmente, acrescente `--html`. O código de saída `0` permite continuar; `3` indica conteúdo suspeito e exige revisão humana; outros códigos indicam erro de execução ou uso.

### Renderização do currículo

O renderizador exige um destino de arquivo para evitar que dados de contato sejam enviados acidentalmente ao stdout:

```sh
node career-tools/render-cv-local.mjs caminho/curriculo-template.md -o output/curriculo-final.md
```

O arquivo de saída é criado com permissão restrita em sistemas POSIX quando suportado. Se o destino já existir, escolha outro nome ou use `--force` conscientemente. `--stdout` existe apenas como opção explícita para uso local controlado e imprime um aviso, pois a saída pode conter dados pessoais.

O pipeline atual produz Markdown. O campo `pdf_engine` é metadado de configuração; não existe compilador PDF integrado neste repositório.

## Pipeline e integridade factual

A ordem de trabalho é:

1. `job-search.mjs` importa ou pesquisa a vaga e aplica sanitização, gate de privacidade, deduplicação e `posting-guard.mjs`; itens bloqueados são descartados, suspeitos vão para revisão humana e aprovados seguem no fluxo.
2. `posting-guard.mjs` examina a entrada (ou uma vaga avulsa) antes da análise pelo agente.
3. O agente compara a vaga com o currículo, projetos e inventário de tecnologias disponíveis.
4. `li-human` humaniza o rascunho localmente.
5. `check-facts-ptbr.mjs` verifica fatos, números, cargas horárias e siglas depois da humanização.
6. `render-cv-local.mjs` substitui `{{TELEFONE}}` e `{{EMAIL}}` e grava o Markdown final em arquivo local.

Se um fato não tiver fonte no perfil, nos projetos ou nas evidências configuradas, ele deve ser perguntado ou omitido. Palavras-chave podem ser reorganizadas; experiências e resultados não podem ser inventados.

Na orquestração definida em `AGENTS.md`, o padrão é analisar uma vaga formal por vez (descartando posts informais), parar em um checkpoint humano com link, resumo, veredito, trajeto e gaps, e só então seguir para matching/rascunho. São proibidos scraping autenticado, cookies/sessões, leitura autenticada de LinkedIn/GitHub e auto-candidatura.

## Compatibilidade com agentes

`AGENTS.md` é a fonte única das instruções do projeto. `career-tools/sync-agents.mjs` mantém pontes para OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code e Aider. A compatibilidade deve ser entendida como geração de instruções/arquivos de integração; não significa que todos os recursos ou permissões sejam idênticos entre os agentes.

No OpenCode, o repositório expõe uma única skill chamada `anbu-ops`. Os documentos em `skills/` são fluxos internos de apoio, não skills independentes expostas pelo OpenCode.

## Segurança e privacidade

O Anbu-ops é local-first, não uma garantia de isolamento contra o sistema operacional ou o provedor do modelo de IA. O `.gitignore` reduz o risco de versionamento acidental; não impede que um agente, terminal, antivírus, backup ou outro processo com permissão leia arquivos locais. Ao usar um modelo remoto, o conteúdo incluído nos prompts pode ser transmitido e processado pelo provedor correspondente.

A pesquisa de vagas é offline por padrão: fontes remotas só são acessadas com `--allow-network` e apenas por HTTPS público. O transporte bloqueia credenciais na URL, não envia cookies nem cabeçalhos de autorização, valida DNS/SSRF (rejeitando faixas privadas IPv4/IPv6, incluindo `::/96` e NAT64), revalida cada redirect (máximo de 3), aplica timeout de 10 s, teto de 2 MiB por resposta, allowlist de `Content-Type` (JSON, XML/RSS/Atom, HTML e texto plano), uma requisição em andamento por host com intervalo mínimo de 500 ms e nenhum retry automático em 429/503. O gate de privacidade bloqueia CPF, CNPJ, e-mail e telefone brasileiro em parâmetros e URLs com código de saída 2, sem ecoar os valores. O `--out` recusa arquivos rastreados, privados (`contato.local.json`, `config.local.json`), protegidos, não ignorados e symlinks de arquivo, além de symlinks de diretório pai que resolvam para qualquer destino não permitido; XML com `DOCTYPE`/`ENTITY` ou `CDATA` não fechado é rejeitado, e saída inválida ou exceção do `posting-guard.mjs` torna a vaga `blocked` (falha fechada).

O histórico local de vagas fica em `career-data/vagas-historico.local.jsonl` (ignorado pelo Git), guarda apenas metadados sem descrição, currículo ou PII, passa pelo gate de privacidade e recusa symlinks, arquivos privados/protegidos, rastreados e caminhos não ignorados; a escrita é atômica, com `0o600` em POSIX. Ainda assim, o arquivo não é barreira contra processos com acesso ao sistema de arquivos.

O renderizador separa a leitura do contato da etapa de redação e, por padrão, grava a saída em arquivo em vez de imprimi-la. Ainda assim, a proteção efetiva depende das permissões do usuário, do agente, do terminal e do diretório de saída. Consulte **[docs/SEGURANCA.md](docs/SEGURANCA.md)** antes de usar dados reais.

O scanner não substitui revisão humana ou ferramentas especializadas de secret scanning. Ele não inspeciona o conteúdo de PDFs, imagens, arquivos compactados e outros binários ignorados; a opção `--history` faz uma varredura por padrões no histórico Git disponível localmente. A varredura do histórico pode sinalizar credenciais antigas, mesmo que já tenham sido removidas da versão atual.

## Testes

Execute as verificações disponíveis com Node.js 22 e Python 3.12:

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
node career-tools/leak-scan.mjs --json
```

O CI executa as 10 suítes em Ubuntu e Windows (incluindo `test_job_search.mjs` com 49 testes e `test_job_history.mjs` com 12 testes). Avisos do scanner exigem revisão; use `--strict` quando a política do projeto exigir que avisos também bloqueiem a execução.

## Estrutura

- `career-tools/` — scripts, validações e testes.
- `skills/` — instruções e recursos internos do fluxo.
- `.opencode/` — skill única do OpenCode.
- `docs/` — documentação de apoio: [SEGURANCA.md](docs/SEGURANCA.md), [SECURITY.md](docs/SECURITY.md), [opencode-permissions.md](docs/opencode-permissions.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md) e [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).
- `examples/` — dados sintéticos para demonstração e testes.
- `third_party/` — núcleo mínimo de referência (Fase 1B, 90 arquivos rastreados), com licenças preservadas (MIT/OFL 1.1; ver `NOTICE.md`).
- `AGENTS.md` — fonte única da verdade para agentes.
- `NOTICE.md` — créditos e atribuições dos componentes incorporados.
- Tamanho: árvore rastreada ~1,53 MiB (146 arquivos; `third_party/` com 90). O clone completo ainda traz ~33,8 MiB de histórico (`git clone --depth 1` para download enxuto).

## Status por capacidade

| Capacidade | Status | Observação |
|---|---|---|
| Checagem de integridade de vagas (`posting-guard`) | Implementado | Local, sem rede; sinaliza padrões suspeitos. |
| Validação factual (`check-facts-ptbr`) | Implementado | Compara currículo/HTML com fatos de origem. |
| Renderização local HTML/Markdown (sem rede) | Implementado | Gera saída local; sem compilação PDF integrada. |
| `leak-scan` (privacidade) | Implementado | Falha de leitura/Git agora vira erro (não passa silenciosamente). |
| `sync-agents` | Implementado | Gera/sincroniza pontes de agentes a partir de `AGENTS.md`. |
| Suíte de testes + CI (Ubuntu/Windows) | Implementado | 10 suítes + verificação de pontes + scan JSON. |
| `setup.mjs` (`pdf_engine`) | Parcial | `pdf_engine` é apenas metadado; padrão `nenhum` (Fase 5). |
| Permissões do OpenCode | Parcial | Exemplo opcional em `docs/opencode-permissions.md`; depende da config local. |
| Execução sem Python 3.12 | Parcial | Nem todos os utilitários rodam só com Node (ex.: humanizador Python). |
| `leak-scan` (cobertura/limites) | Parcial | Não lê binários; `third_party/` sai como `warning` por padrão; `--history` é opcional; `--strict` torna warnings bloqueantes; exige repositório `.git/` (fora dele, ex.: ZIP sem Git, falha com `git-check-unavailable`). |
| Compilador de PDF local zero-npm | Planejado | **Fase 5** (spec em `docs/PDF-FASE5.md`); fora do estado atual. |
| Agente de pesquisa de vagas pública | Implementado (Fases 3A + 3B) | Offline-first, feeds HTTPS públicos com `--allow-network`, guardas de SSRF/PII, deduplicação, `--history`/`--record-seen` e suíte offline com 49 testes; sem scraping logado e sem coletor externo embutido. |
| Histórico local de vagas (`job-history.mjs`) | Implementado | **Fase 3B** — JSONL em `career-data/vagas-historico.local.jsonl`, dedupe por id/URL/empresa + título, TTL de 60 dias para `vista`/`descartada`, `inscrita` sem expiração, `--force-status` e escrita atômica `0o600` em POSIX; 12 testes. |
| Validação ponta a ponta com vaga real (próxima) | Planejado | **Fase 4** — próxima etapa após a Fase 3 (3A + 3B) concluída; ainda não executada. |

## Estado do projeto

**Versão:** `0.2.0` · **Status:** `In Development`.

O projeto está em desenvolvimento. Recursos, integrações e verificações de segurança podem mudar; consulte os testes e a documentação atual antes de depender deles em um fluxo de produção.

## Licença e créditos

O código próprio é distribuído sob a licença MIT. `third_party/` contém um núcleo mínimo de referência sob licenças originais preservadas (MIT e, quando mantidas, OFL 1.1 para fontes). A referência histórica passiva de PDF está em `docs/referencias/career-ops-pdf.md`, e a especificação ativa da Fase 5 está em `docs/PDF-FASE5.md`. Consulte [`LICENSE`](LICENSE) e [`NOTICE.md`](NOTICE.md) para detalhes e atribuições completos.
