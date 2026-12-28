# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![Platforms](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-0078D6?logo=windows&logoColor=white)](#compatibilidade-com-agentes) [![Version](https://img.shields.io/badge/Version-0.1.0-2563EB)](#estado-do-projeto) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#estado-do-projeto) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

Kit local-first para apoiar candidaturas em tecnologia: verificação de vagas, preparação de currículo ATS em Markdown, humanização de texto, validação de fatos e classificação de deslocamento. O projeto prioriza dados locais e conteúdo verificável, sem inventar experiências, métricas ou competências.

**[Documentação em inglês](README-EN.md)** · **[Segurança e privacidade](docs/SEGURANCA.md)** · **[Licença](LICENSE)**

## O que o projeto oferece

| Área | Ferramenta | Função |
|---|---|---|
| Verificação de vagas | `posting-guard.mjs` | Examina texto e HTML em busca de caracteres invisíveis, marcações suspeitas e instruções embutidas. |
| Currículo | Fluxo ATS | Estrutura o currículo em Markdown e reformula palavras-chave somente quando sustentadas por fatos reais. |
| Humanização | `skills/li-human/` | Revisa linguagem em português brasileiro usando o léxico local. |
| Integridade factual | `check-facts-ptbr.mjs` | Verifica números, cargas horárias e siglas após a humanização. |
| Deslocamento | `commute-class.mjs` | Classifica oportunidades conforme regras de trajeto configuradas pelo usuário. |
| Contato local | `render-cv-local.mjs` | Insere telefone e e-mail no documento final sem exigir que sejam enviados no prompt do agente. |
| Integração com agentes | `sync-agents.mjs` | Gera arquivos de integração que apontam para `AGENTS.md`. |
| Privacidade | `leak-scan.mjs` | Procura possíveis dados pessoais e credenciais em arquivos compartilháveis e no stage do Git. |

## Como funciona

O fluxo abaixo representa a sequência documentada para preparar um currículo a partir de uma vaga. A análise de compatibilidade e a redação são realizadas pelo agente; os scripts fornecem guardas e verificações locais.

```mermaid
flowchart TD
    A[Texto ou arquivo da vaga] --> B[Posting Guard]
    B -->|Aprovado| C[Matching e rascunho pelo agente]
    B -->|Suspeito| H[Revisão humana]
    C --> D[Humanizador local]
    D --> E[Fact Checker]
    E -->|Fatos válidos| F[Renderização local]
    E -->|Falha| C
    F --> G[Markdown final com contato local]
```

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

1. `posting-guard.mjs` examina a entrada antes da análise pelo agente.
2. O agente compara a vaga com o currículo, projetos e inventário de tecnologias disponíveis.
3. `li-human` humaniza o rascunho localmente.
4. `check-facts-ptbr.mjs` verifica fatos, números, cargas horárias e siglas depois da humanização.
5. `render-cv-local.mjs` substitui `{{TELEFONE}}` e `{{EMAIL}}` e grava o Markdown final em arquivo local.

Se um fato não tiver fonte no perfil, nos projetos ou nas evidências configuradas, ele deve ser perguntado ou omitido. Palavras-chave podem ser reorganizadas; experiências e resultados não podem ser inventados.

## Compatibilidade com agentes

`AGENTS.md` é a fonte única das instruções do projeto. `career-tools/sync-agents.mjs` mantém pontes para OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code e Aider. A compatibilidade deve ser entendida como geração de instruções/arquivos de integração; não significa que todos os recursos ou permissões sejam idênticos entre os agentes.

No OpenCode, o repositório expõe uma única skill chamada `anbu-ops`. Os documentos em `skills/` são fluxos internos de apoio, não skills independentes expostas pelo OpenCode.

## Segurança e privacidade

O Anbu-ops é local-first, não uma garantia de isolamento contra o sistema operacional ou o provedor do modelo de IA. O `.gitignore` reduz o risco de versionamento acidental; não impede que um agente, terminal, antivírus, backup ou outro processo com permissão leia arquivos locais. Ao usar um modelo remoto, o conteúdo incluído nos prompts pode ser transmitido e processado pelo provedor correspondente.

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
node career-tools/leak-scan.mjs --json
```

O CI executa a suíte em Ubuntu e Windows. Avisos do scanner exigem revisão; use `--strict` quando a política do projeto exigir que avisos também bloqueiem a execução.

## Estrutura

- `career-tools/` — scripts, validações e testes.
- `skills/` — instruções e recursos internos do fluxo.
- `.opencode/` — skill única do OpenCode.
- `examples/` — dados sintéticos para demonstração e testes.
- `third_party/` — núcleo mínimo de referência (Fase 1B, 90 arquivos rastreados), com licenças preservadas (MIT/OFL 1.1; ver `NOTICE.md`).
- `AGENTS.md` — fonte única da verdade para agentes.
- `NOTICE.md` — créditos e atribuições dos componentes incorporados.
- Tamanho: árvore rastreada ~1,32 MiB (139 arquivos; `third_party/` com 90). O clone completo ainda traz ~33,2 MiB de histórico (`git clone --depth 1` para download enxuto).

## Status por capacidade

| Capacidade | Status | Observação |
|---|---|---|
| Checagem de integridade de vagas (`posting-guard`) | Implementado | Local, sem rede; sinaliza padrões suspeitos. |
| Validação factual (`check-facts-ptbr`) | Implementado | Compara currículo/HTML com fatos de origem. |
| Renderização local HTML/Markdown (sem rede) | Implementado | Gera saída local; sem compilação PDF integrada. |
| `leak-scan` (privacidade) | Implementado | Falha de leitura/Git agora vira erro (não passa silenciosamente). |
| `sync-agents` | Implementado | Gera/sincroniza pontes de agentes a partir de `AGENTS.md`. |
| Suíte de testes + CI (Ubuntu/Windows) | Implementado | 8 suítes + verificação de pontes + scan JSON. |
| `setup.mjs` (`pdf_engine`) | Parcial | `pdf_engine` é apenas metadado; padrão `nenhum` (Fase 5). |
| Permissões do OpenCode | Parcial | Exemplo opcional em `docs/opencode-permissions.md`; depende da config local. |
| Execução sem Python 3.12 | Parcial | Nem todos os utilitários rodam só com Node (ex.: humanizador Python). |
| `leak-scan` (cobertura/limites) | Parcial | Não lê binários; `third_party/` sai como `warning` por padrão; `--history` é opcional; `--strict` torna warnings bloqueantes; exige repositório `.git/` (fora dele, ex.: ZIP sem Git, falha com `git-check-unavailable`). |
| Compilador de PDF local zero-npm | Planejado | **Fase 5** (spec em `docs/PDF-FASE5.md`); fora do estado atual. |
| Agente de pesquisa de vagas pública | Planejado | **Fase 3** — fora do escopo atual. |

## Estado do projeto

**Versão:** `0.1.0` · **Status:** `In Development`.

O projeto está em desenvolvimento. Recursos, integrações e verificações de segurança podem mudar; consulte os testes e a documentação atual antes de depender deles em um fluxo de produção.

## Licença e créditos

O código próprio é distribuído sob a licença MIT. `third_party/` contém um núcleo mínimo de referência sob licenças originais preservadas (MIT e, quando mantidas, OFL 1.1 para fontes). A referência histórica passiva de PDF está em `docs/referencias/career-ops-pdf.md`, e a especificação ativa da Fase 5 está em `docs/PDF-FASE5.md`. Consulte [`LICENSE`](LICENSE) e [`NOTICE.md`](NOTICE.md) para detalhes e atribuições completos.
