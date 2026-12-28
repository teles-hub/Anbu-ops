# Anbu-ops — Local-First Career Kit

**ATS résumé, job-posting screening, text humanization and personal-data protection, in PT-BR and EN.**

> Versão em português: [README-PTBR.md](README-PTBR.md).

A portable kit for tech job applications, used alongside an AI agent. It bundles rules and Node.js/Python scripts to screen postings, tailor a résumé without inventing facts, and keep phone and e-mail out of the chat.

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE)
[![Platform Windows](https://img.shields.io/badge/Platform-Windows-0078D6?logo=windows&logoColor=white)](https://www.microsoft.com/windows)
![Version 0.1.0](https://img.shields.io/badge/Version-0.1.0-2563EB)
![Status In Development](https://img.shields.io/badge/Status-In%20Development-yellow)

## 1. About the Project

Anbu-ops helps job seekers decide whether to apply and prepare their application material. `AGENTS.md` is the single source of rules for the AI agent; scripts in `career-tools/` run the local checks.

## 2. Upstream Projects and Credits

| Project | Author | License | Role |
|---|---|---|---|
| [career-ops](https://github.com/career-ops-hq/career-ops) | Santiago Fernández de Valderrama | MIT | Posting guard and helper modules |
| [ai-job-search](https://github.com/ai-job-search-dev/ai-job-search) | Mads Lorentzen and contributors | MIT | ATS criteria reference |
| [linkedin-agent-skill](https://github.com/Jakeschincariol/linkedin-agent-skill) | Jake Schincariol | MIT | Base of the `li-human` humanizer |

Details, source commits and adapted files: [NOTICE.md](NOTICE.md).

## 3. Goals and Scope

- One-page, ATS-safe résumé delivered as **Markdown**.
- Keywords reworded from real facts, never fabricated.
- Posting screened before the AI reads it.
- Contact details stored in `*.local.json` files.

Currently out of scope: PDF generation and automatic application submission.

## 4. Quick Start

```sh
git clone https://github.com/teles-hub/Anbu-ops.git
cd Anbu-ops
node career-tools/setup.mjs
node career-tools/sync-agents.mjs
```

`setup.mjs` checks prerequisites (Node.js and Python 3) and writes configuration and contact data straight to disk. `sync-agents.mjs` generates the AI agent bridges.

## 5. Résumé Pipeline

The order is mandatory:

| Step | Tool | What it does |
|---|---|---|
| 1. Ingest | `posting-guard.mjs --in <file> --strict --verdict` | Blocks invisible characters, malicious markup and embedded instructions (`exit 3` asks for human review) |
| 2. Draft | AI agent | Uses only `cv.md`, projects and the technology inventory |
| 3. Humanize | `run-python.mjs skills/li-human/humanize.py` | Applies the pt-BR `slop.json` lexicon |
| 4. Facts | `check-facts-ptbr.mjs` | Blocks unsourced numbers, course hours and acronyms |
| 5. Contact | `render-cv-local.mjs` | Replaces `{{TELEFONE}}` and `{{EMAIL}}` and writes the final Markdown |

If a fact has no source, the agent must ask.

## 6. Workflows

The workflow documents are written in Portuguese.

- [Job, company and portal verification](skills/verificacao-vaga.md): anti-spam check, company summary and verdict (Apply / Risk / Skip).
- [LinkedIn](skills/linkedin-fluxo.md): profile audit, posts and comments.
- [8-evaluator panel](skills/banca-8-avaliadores.md): résumé critique, gap analysis, rewrite and interview questions.

## 7. Supported Agents

OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code and Aider. OpenCode sees a single `anbu-ops` skill. Optional permission policy: [docs/opencode-permissions.md](docs/opencode-permissions.md).

The `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` files under `third_party/` belong to upstream projects and must be ignored; only the root `AGENTS.md` applies.

## 8. Stack and Layout

Node.js (scripts and tests), Python 3 (humanizer) and GitHub Actions (CI on Linux and Windows).

| Folder | Contents |
|---|---|
| `career-tools/` | Scripts and tests |
| `skills/` | Workflows and humanizer |
| `examples/` | Fictional data |
| `third_party/` | Third-party sources |
| `docs/` | Supplementary documentation |

## 9. Development and Validation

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

On a fresh clone (Linux, Node 22, Python 3.12), all six suites passed and `leak-scan` finished with 0 failures plus warnings for manual review. `test_li_skills` needs `ANBU_PYTHON` or the `config.local.json` created by `setup.mjs`. CI runs the same steps.

## 10. Current Limitations

- No PDF output; `pdf_engine` is saved metadata only.
- The one-page limit is a criterion: check it on the PDF you produce.
- Forbidding the agent to read the contact file is an instruction rule; actual blocking depends on your tool's permissions.
- Scripts run locally, but whatever the AI agent reads (résumé, posting) may be sent to the model provider.

## 11. License and Attribution

Original code is [MIT](LICENSE). Third-party components keep their own licenses:

- [career-ops license](third_party/career-ops/LICENSE) (MIT, © Santiago Fernández de Valderrama)
- [ai-job-search license](third_party/ai-job-search/LICENSE) (MIT, © Mads Lorentzen and contributors)
- [linkedin-agent-skill license](third_party/linkedin-agent-skill/LICENSE) (MIT, © Jake Schincariol)

Data under `third_party/career-ops/employers/` is [CC BY 4.0](third_party/career-ops/employers/LICENSE): "Employer registry by the career-ops contributors, CC BY 4.0, https://github.com/career-ops-hq/career-ops".

## 12. Disclaimer

Independent project, not affiliated with LinkedIn, job boards or the vendors of the agents listed. Evaluations do not guarantee interviews or hiring.

## 13. Contributing and Bug Reports

Use the [issue tracker](https://github.com/teles-hub/Anbu-ops/issues). **Never** attach personal data. Before committing, run `leak-scan` and stage explicit paths (no `git add -A`). Do not commit `*.local.json`, `.env`, generated PDFs or secrets.
