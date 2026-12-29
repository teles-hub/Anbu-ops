# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

[![Version](https://img.shields.io/badge/Version-0.2.0-2563EB)](#status-and-roadmap) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#status-and-roadmap) ![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Ubuntu-0078D6?logo=windows&logoColor=white)

## Overview

Technology job applications involve repetitive posting triage and careful handling of personal data. Anbu-ops combines local scripts and AI-agent instructions to take a public posting to a final Markdown resume, reviewed and with contact details injected only during local rendering. The flow combines offline-first search and import, `posting-guard`, local job history, commute classification, humanization, fact checking, and leak scanning — with a human checkpoint before any resume is drafted and manual-only application.

The project is local-first, has no npm dependencies, no authenticated scraping, and no auto-apply. Phases 4 (end-to-end validation with a real posting) and 5 (local PDF) are still planned and are not part of the current state.

**[Português](README.md)** · **[Security and privacy](docs/SECURITY.md)** · **[License](LICENSE)**

## Features and tools

| Tool | Purpose |
|---|---|
| `job-search.mjs` | Local search and import of JSON, JSONL, RSS 2.0, Atom 1.0, and saved HTML; opt-in public HTTPS network access with `--allow-network`; splits `approved`/`flagged`; `--history` and `--record-seen` flags; configurable CLI `--limit`. |
| `job-history.mjs` | Local JSONL history (`career-data/vagas-historico.local.jsonl`) with deduplication, a 60-day TTL for `vista`/`descartada`, non-expiring `inscrita`, `--force-status`, and atomic `0o600` writes on POSIX. |
| `posting-guard.mjs` | Checks text and HTML for invisible characters, suspicious markup, and embedded instructions; `exit 0` continues and `exit 3` requires human review. |
| `check-facts-ptbr.mjs` | Validates numbers, course hours, and acronyms against profile sources after humanization. |
| `commute-class.mjs` | Classifies commute according to user-configured local rules. |
| `skills/li-human/` | Humanizes drafts in Brazilian Portuguese using the local lexicon. |
| `render-cv-local.mjs` | Inserts phone and e-mail only into the final rendered file; writes to a file by default and requires explicit `--stdout` to print. |
| `sync-agents.mjs` and `leak-scan.mjs` | Generate agent bridges from `AGENTS.md` and search shareable files and the Git index for possible personal data or credentials. |

## Quick start

Requirements: Node.js 22, Python 3.12 (humanizer and Python utilities), and Git. The rest of the toolkit does not depend on Python.

```sh
git clone https://github.com/teles-hub/Anbu-ops.git && cd Anbu-ops

# Non-interactive local verification
node career-tools/sync-agents.mjs --check
node career-tools/job-search.mjs --help
node career-tools/test_job_search.mjs

# Optional local setup (interactive; stores contact outside Git)
node career-tools/setup.mjs

# Only to regenerate bridges after editing AGENTS.md
node career-tools/sync-agents.mjs
```

`setup.mjs` collects phone and e-mail through hidden input only in an interactive terminal (without a TTY, collection is skipped) and writes `config.local.json` and `career-data/contato.local.json`, both outside Git. The remaining suites and `leak-scan.mjs` are listed under [Development, tests, and license](#development-tests-and-license).

The project does not perform authenticated scraping (login, cookies, or anti-bot bypass). Optional external collectors such as `Reach` live outside this repository and enter only through `--input`; the contract is in [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md).

## Workflow

From public job intake to final Markdown resume — no authenticated scraping and no auto-apply. Each layer has a clear role:

* **Local scripts:** guard inputs (privacy gate, sanitization, and `posting-guard`), deduplicate job history, classify commute, check facts, inject contact details only during local rendering, and scan for leaks.
* **You (checkpoint):** review link, summary, commute, and gaps before any resume is drafted — and confirm manually when you apply.
* **Agent:** runs matching and writes the draft only after your approval.

For the agent, the default is **one formal posting at a time** (informal posts are discarded); on the CLI, `job-search.mjs --limit` can list more than one opportunity before human choice. No fact, metric, or technology is fabricated: anything without a source in the profile, projects, or evidence is asked about or omitted.

**1. Intake and triage**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-intake-en-dark.svg">
  <img alt="Flow 1: public job intake, sanitization, posting-guard, deduplication, history, and triage up to human choice" src="docs/assets/workflow-intake-en-light.svg" width="100%">
</picture>

**2. Resume preparation (post-approval)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-resume-en-dark.svg">
  <img alt="Flow 2: agent matching and draft, local humanization, fact check, local rendering, and leak-scan to the final Markdown" src="docs/assets/workflow-resume-en-light.svg" width="100%">
</picture>

Applying is always manual: only after your confirmation does the posting change to `inscrita` in `job-history.mjs`.

## Security and privacy

Anbu-ops is local-first, but it is not an isolation barrier against the operating system or the AI model provider. `.gitignore` reduces accidental commits and does not prevent reads by processes with permission; prompts sent to a remote model may be processed by that provider. Using real data depends on local permissions (agent sandbox, operating system, and output directory).

- **Network and transport:** offline by default; remote sources only with `--allow-network`, over public HTTPS only, without cookies, URL credentials, or authorization headers. The transport validates DNS/SSRF (rejecting private IPv4/IPv6 ranges, including `::/96` and NAT64), revalidates every redirect (maximum of 3), applies a 10 s timeout, a 2 MiB response cap, a `Content-Type` allowlist, one in-flight request per host with a minimum 500 ms interval, and no automatic retry on 429/503. XML with `DOCTYPE`/`ENTITY` or unclosed `CDATA` is rejected; invalid output or an exception from `posting-guard.mjs` marks the posting `blocked` (fail closed).
- **Privacy and writes:** the gate blocks Brazilian CPF, CNPJ, e-mail, and phone data in parameters and URLs (`exit 2`, without echoing values). `--out` refuses tracked, private (`contato.local.json`, `config.local.json`), protected, and non-ignored files, plus file symlinks and parent-directory symlinks resolving to a disallowed destination; local history refuses tracked paths, private/protected files, non-ignored paths, and symlinks. History stores only metadata without descriptions, resume content, or PII, with atomic writes and `0o600` on POSIX; `inscrita` never expires, downgrading requires `--force-status`, and `--record-seen` preserves active status and `updatedAt` without renewing TTL. The renderer writes the resume to a file by default and injects contact details only at the end; `--stdout` is explicit and warned.
- **Human control:** there is no auto-apply; the agent writes a draft only after checkpoint approval and never records `inscrita` on its own. `leak-scan.mjs` is heuristic, does not inspect PDFs, images, archives, or other binaries, and does not replace human review or specialized secret-scanning tools; `--history` is optional and may flag old credentials already removed from the current version.

Technical details: [SECURITY.md](docs/SECURITY.md) and [SEGURANCA.md](docs/SEGURANCA.md) (agent limits, hidden setup input, and scanner), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md) (SSRF, parsing, history, and `--input` contract), and [opencode-permissions.md](docs/opencode-permissions.md) (permissions example).

## Status and roadmap

**Version:** `0.2.0` · **Status:** `In Development`.

| Item | Status | Notes |
|---|---|---|
| Local base (Phases 1–2) | Implemented | `posting-guard`, `check-facts-ptbr`, `li-human`, `commute-class`, `render-cv-local`, `sync-agents`, `leak-scan`, and `setup`. |
| Phase 3A — public job search | Implemented | `job-search.mjs` offline-first, privacy/SSRF/`posting-guard` guards, and 49 tests. |
| Phase 3B — local history and orchestration | Implemented (`0.2.0`) | `job-history.mjs` with deduplication, TTL, non-expiring `inscrita`, `--force-status`, and 12 tests; orchestration in `AGENTS.md`. |
| OpenCode permissions and running without Python | Partial | Optional example in `docs/opencode-permissions.md`; humanizer and Python utilities require Python 3.12. |
| `leak-scan` and `pdf_engine` | Partial | The scanner does not read binaries and `--history` is optional; `pdf_engine` is metadata only (default `nenhum`). |
| Phase 4 — end-to-end validation with a real posting | Planned | Next step after Phase 3 (3A + 3B); not yet executed. |
| Phase 5 — zero-npm local PDF compiler | Planned | Specification in [PDF-FASE5.md](docs/PDF-FASE5.md); outside the current state. |

## Development, tests, and license

Run the 10 suites and the scanner with Node.js 22 and Python 3.12:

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

CI runs the 10 suites on Ubuntu and Windows (including `test_job_search.mjs` with 49 tests and `test_job_history.mjs` with 12 tests). `leak-scan.mjs` warnings require review; use `--strict` when project policy requires warnings to fail the run as well. `AGENTS.md` is the single source of agent instructions; `sync-agents.mjs` generates the bridges, and OpenCode exposes one skill named `anbu-ops`.

Layout: `career-tools/` (scripts, validators, and tests), `skills/` (internal workflow references), `.opencode/` (OpenCode skill), `examples/` (synthetic fixtures used by tests), `third_party/` (minimal reference core with 90 tracked files and preserved licenses), and `AGENTS.md` (single source for agents). Under `docs/`: [SECURITY.md](docs/SECURITY.md), [SEGURANCA.md](docs/SEGURANCA.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md), [opencode-permissions.md](docs/opencode-permissions.md), and [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).

Original project code is distributed under the [MIT](LICENSE) license. `third_party/` keeps its original licenses (MIT and OFL 1.1 for fonts); see [`NOTICE.md`](NOTICE.md) for credits and attributions. The tracked tree is ~1.57 MiB (154 files; `third_party/` with 90); a full clone still carries ~33.8 MiB of history (`git clone --depth 1` for a lean download).
