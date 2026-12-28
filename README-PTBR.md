# Anbu-ops — Kit de carreira local-first

**Currículo ATS, triagem de vagas, humanização de texto e proteção de dados pessoais, em PT-BR e EN.**

> Versão em inglês: [README.md](README.md).

Kit portátil para candidaturas em tecnologia, usado junto com um agente de IA. Reúne regras e scripts em Node.js e Python para analisar vagas, adaptar o currículo sem inventar fatos e manter telefone e e-mail fora do chat.

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE)
[![Platform Windows](https://img.shields.io/badge/Platform-Windows-0078D6?logo=windows&logoColor=white)](https://www.microsoft.com/windows)
![Version 0.1.0](https://img.shields.io/badge/Version-0.1.0-2563EB)
![Status In Development](https://img.shields.io/badge/Status-In%20Development-yellow)

## 1. Sobre o projeto

O Anbu-ops ajuda quem procura vaga a decidir se vale aplicar e a preparar o material da candidatura. `AGENTS.md` é a fonte única de regras para o agente de IA; os scripts em `career-tools/` fazem as verificações locais.

## 2. Projetos de origem e créditos

| Projeto | Autor | Licença | Uso |
|---|---|---|---|
| [career-ops](https://github.com/career-ops-hq/career-ops) | Santiago Fernández de Valderrama | MIT | Guard de vaga e módulos auxiliares |
| [ai-job-search](https://github.com/ai-job-search-dev/ai-job-search) | Mads Lorentzen e contribuidores | MIT | Referência de critérios ATS |
| [linkedin-agent-skill](https://github.com/Jakeschincariol/linkedin-agent-skill) | Jake Schincariol | MIT | Base do humanizador `li-human` |

Detalhes, commits de origem e arquivos adaptados: [NOTICE.md](NOTICE.md).

## 3. Objetivo e escopo

- Currículo de 1 página, ATS-safe, entregue em **Markdown**.
- Keywords reformuladas a partir de fatos reais, nunca fabricadas.
- Triagem da vaga antes de a IA ler o texto.
- Contato guardado em arquivos `*.local.json`.

Fora do escopo atual: geração de PDF e envio automático de candidaturas.

## 4. Começo rápido

```sh
git clone https://github.com/teles-hub/Anbu-ops.git
cd Anbu-ops
node career-tools/setup.mjs
node career-tools/sync-agents.mjs
```

`setup.mjs` checa os pré-requisitos (Node.js e Python 3) e grava a configuração e o contato direto no disco. `sync-agents.mjs` gera as pontes para o agente de IA.

## 5. Pipeline do currículo

A ordem é obrigatória:

| Etapa | Ferramenta | O que faz |
|---|---|---|
| 1. Ingresso | `posting-guard.mjs --in <arquivo> --strict --verdict` | Barra caracteres invisíveis, markup malicioso e instruções embutidas (`exit 3` pede revisão humana) |
| 2. Rascunho | Agente de IA | Usa só `cv.md`, projetos e o inventário de tecnologias |
| 3. Humanização | `run-python.mjs skills/li-human/humanize.py` | Aplica o léxico pt-BR `slop.json` |
| 4. Fatos | `check-facts-ptbr.mjs` | Barra números, cargas horárias e siglas sem fonte |
| 5. Contato | `render-cv-local.mjs` | Substitui `{{TELEFONE}}` e `{{EMAIL}}` e grava o Markdown final |

Se um fato não tem fonte, o agente deve perguntar.

## 6. Fluxos

- [Verificação de vaga, empresa e portal](skills/verificacao-vaga.md): anti-spam, resumo da empresa e veredito (Vale aplicar / Risco / Pular).
- [LinkedIn](skills/linkedin-fluxo.md): auditoria de perfil, posts e comentários.
- [Banca de 8 avaliadores](skills/banca-8-avaliadores.md): crítica do currículo, gap analysis, reescrita e perguntas de entrevista.

## 7. Agentes suportados

OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code e Aider. No OpenCode há uma única skill, `anbu-ops`. Política de permissões opcional: [docs/opencode-permissions.md](docs/opencode-permissions.md).

Os arquivos `AGENTS.md`, `CLAUDE.md` e `GEMINI.md` dentro de `third_party/` pertencem aos projetos de origem e devem ser ignorados; vale o `AGENTS.md` da raiz.

## 8. Stack e layout

Node.js (scripts e testes), Python 3 (humanizador) e GitHub Actions (CI em Linux e Windows).

| Pasta | Conteúdo |
|---|---|
| `career-tools/` | Scripts e testes |
| `skills/` | Fluxos e humanizador |
| `examples/` | Dados fictícios |
| `third_party/` | Fontes de terceiros |
| `docs/` | Documentação complementar |

## 9. Desenvolvimento e validação

```sh
node career-tools/sync-agents.mjs
export ANBU_PYTHON=python3   # PowerShell: $env:ANBU_PYTHON="python"
node career-tools/test_check_facts_ptbr.mjs
node career-tools/test_commute_class.mjs
node career-tools/test_run_python.mjs
node career-tools/test_render_cv_local.mjs
node career-tools/test_li_skills.mjs
node career-tools/test_sync_agents.mjs
node career-tools/leak-scan.mjs
```

Num clone novo (Linux, Node 22, Python 3.12), as seis suítes passaram e o `leak-scan` terminou com 0 falhas e avisos para revisão manual. `test_li_skills` precisa de `ANBU_PYTHON` ou do `config.local.json` criado pelo `setup.mjs`. O CI roda os mesmos passos.

## 10. Limitações atuais

- Não gera PDF; `pdf_engine` é apenas um metadado salvo.
- O limite de 1 página é um critério: confira no PDF que você gerar.
- A proibição de o agente ler o arquivo de contato é uma regra de instrução; o bloqueio real depende das permissões da sua ferramenta.
- Os scripts rodam localmente, mas o que o agente de IA lê (currículo, vaga) pode ser enviado ao provedor do modelo.

## 11. Licença e atribuição

Código próprio sob [MIT](LICENSE). Componentes de terceiros mantêm suas licenças:

- [Licença do career-ops](third_party/career-ops/LICENSE) (MIT, © Santiago Fernández de Valderrama)
- [Licença do ai-job-search](third_party/ai-job-search/LICENSE) (MIT, © Mads Lorentzen e contribuidores)
- [Licença do linkedin-agent-skill](third_party/linkedin-agent-skill/LICENSE) (MIT, © Jake Schincariol)

Os dados de `third_party/career-ops/employers/` são [CC BY 4.0](third_party/career-ops/employers/LICENSE): "Employer registry by the career-ops contributors, CC BY 4.0, https://github.com/career-ops-hq/career-ops".

## 12. Aviso

Projeto independente, sem afiliação com LinkedIn, portais de vaga ou fabricantes dos agentes citados. As avaliações não garantem entrevista nem contratação.

## 13. Contribuição e reporte de bugs

Use o [issue tracker](https://github.com/teles-hub/Anbu-ops/issues). **Nunca** anexe dados pessoais. Antes de commitar, rode o `leak-scan` e adicione os arquivos por caminho (sem `git add -A`). Não versione `*.local.json`, `.env`, PDFs gerados ou segredos.
