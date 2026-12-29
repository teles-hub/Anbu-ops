# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![Platforms](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-0078D6?logo=windows&logoColor=white)](#agent-compatibility) [![Version](https://img.shields.io/badge/Version-0.2.0-2563EB)](#project-status) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#project-status) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

A local-first career toolkit for technology job applications: job-posting checks, secure public job search/import (offline-first, with SSRF blocking and a privacy gate), ATS-friendly résumé preparation in Markdown, text humanization, fact validation, and commute classification. The project prioritizes local data handling and verifiable content, without fabricating experience, metrics, or skills.

**[Documentação em português](README.md)** · **[Security and privacy](docs/SECURITY.md)** · **[License](LICENSE)**

## Features

| Area | Tool | Purpose |
|---|---|---|
| Job search | `job-search.mjs` | Imports JSON, JSONL, RSS 2.0, Atom 1.0, and saved HTML; offline mode by default and optional public HTTPS network access with `--allow-network`; applies a privacy gate, deduplication, opt-in `--history`/`--record-seen` flags, and mandatory `posting-guard.mjs` screening (backed by `job-search-net.mjs` and `job-search-parse.mjs`). |
| Job history | `job-history.mjs` | Maintains a local JSONL file at `career-data/vagas-historico.local.jsonl` with deduplication, a 60-day TTL for `vista`/`descartada` (`inscrita` never expires), `--force-status`, and atomic `0o600` writes on POSIX. |
| Job verification | `posting-guard.mjs` | Checks text and saved HTML for invisible characters, suspicious markup, and embedded instructions. |
| Résumé | ATS workflow | Structures a Markdown résumé and reformulates keywords only when supported by real evidence. |
| Humanization | `skills/li-human/` | Revises Brazilian Portuguese wording using the local lexicon. |
| Fact integrity | `check-facts-ptbr.mjs` | Checks numbers, course hours, and acronyms after humanization. |
| Commute | `commute-class.mjs` | Classifies opportunities according to user-configured commute rules. |
| Local contact | `render-cv-local.mjs` | Inserts phone and e-mail into the final document without requiring them in the agent prompt. |
| Agent integration | `sync-agents.mjs` | Generates integration files that point to `AGENTS.md`. |
| Privacy checks | `leak-scan.mjs` | Searches shareable files and the Git index for possible personal data and credentials. |

## Workflow

From public job intake to final Markdown resume — no authenticated scraping and no auto-apply. Each layer has a clear role:

* **Local scripts:** guard inputs (privacy gate, sanitization, and `posting-guard`), deduplicate job history, classify commute, check facts, inject contact details only during local rendering, and scan for leaks.
* **You (checkpoint):** review link, summary, commute, and gaps before any resume is drafted — and confirm manually when you apply.
* **Agent:** runs matching and writes the draft only after your approval.

**1. Intake and triage**

```mermaid
flowchart LR
    A["Input / sources +<br/>pre-fetch privacy gate<br/>(job-search.mjs)"] --> P["Sanitization +<br/>posting-guard.mjs<br/>(job-search-parse.mjs)"]
    P --> S["Dedupe, filters,<br/>--history and --limit<br/>(job-history.mjs)"]
    S --> O["Output and --out<br/>(approved / flagged)"]
    O -->|Flagged| H["Human review"]
    O -->|Approved| R["--record-seen<br/>(vista)"]
    O -->|Approved| C["commute-class.mjs<br/>→ Human checkpoint<br/>(continues in step 2)"]
```

**2. Resume preparation (post-approval)**

```mermaid
flowchart LR
    M["Matching and draft<br/>(agent)"] --> H["Local humanizer<br/>(li-human)"]
    H --> F["Fact Checker<br/>(check-facts-ptbr.mjs)"]
    F -->|Failed| M
    F -->|Valid facts| R["Local rendering<br/>(render-cv-local.mjs)"]
    R --> L["leak-scan.mjs +<br/>final Markdown"]
```

Applying is always manual: only after your confirmation does the posting change to `inscrita` in `job-history.mjs`.

## Quick start

### Requirements

- Node.js 22.
- Python 3.12 for Python-based features, including the humanizer. Other toolkit features that do not depend on Python can run without it.
- Git for checking tracked files, staged content, and optional history scanning.

### Setup

From the repository root, run:

```sh
node career-tools/setup.mjs
node career-tools/sync-agents.mjs
```

The setup creates `config.local.json`. When run in an interactive terminal, it can collect phone and e-mail through hidden input. In non-TTY environments, contact collection is skipped; it never falls back to visible input. Local files are ignored by Git, but this is **not** an access-control boundary against processes or agents that can read the filesystem.

### Job search and import

Offline mode is the default and accepts JSON, JSONL, RSS 2.0, Atom 1.0, or saved HTML files via `--input`:

```sh
node career-tools/job-search.mjs --input path/vagas.json --query "node backend" --city "São Paulo" --state SP --modality remoto --limit 20 --json
node career-tools/job-search.mjs --sources path/manifest.json --dry-run --json
```

`--dry-run` validates the manifest and privacy gate without network access or writes. To query public HTTPS feeds defined in a JSON manifest, use `--sources path/manifest.json`; network access is enabled only with `--allow-network`. `--modality` accepts `remoto`, `hibrido`, `presencial`, or `qualquer` (default); `--limit` defaults to 20 (maximum 100), and `--max-requests` defaults to 10 (maximum 30). `--use-config` reads only public `cargo_alvo`, `cidade`, and `uf` fields from `config.local.json`, and `--out` writes only to a Git-ignored or temporary directory.

The project does not perform authenticated scraping (LinkedIn, Indeed, Gupy, etc.) or use login, cookies, or anti-bot bypass. Optional external collectors such as `Reach` live outside this repository and enter only through `--input`.

`job-search.mjs` accepts `--history <file>` to skip postings seen in the last 60 days (reported as `summary.skippedSeen`) and `--record-seen` to record approved postings as `vista` — never `inscrita`, never in `--dry-run`, and never when the command fails. History is opt-in (`--history` absent does not create a file) and defaults to `career-data/vagas-historico.local.jsonl`.

### Local job history

`node career-tools/job-history.mjs` maintains a Git-ignored local JSONL file with minimal metadata (`id`, canonical URL, company, title, normalized keys, status, and UTC dates), without descriptions, résumé content, or PII. Deduplication uses id, URL, or company + title; `vista`/`descartada` expire after 60 days (adjustable with `--ttl-days`) and `inscrita` never expires. Tracked paths, private/protected files, non-ignored paths, and symlinks are rejected; corrupted JSONL fails without overwriting. Writes are atomic (temporary file in the same directory + rename), with `0o600` permissions on POSIX. Manual `record` requires `--force-status` to downgrade `inscrita` to `vista`/`descartada`, and `--record-seen` preserves active status and `updatedAt` (without renewing TTL).

```sh
node career-tools/job-history.mjs check --json
node career-tools/job-history.mjs record --status vista --url "https://example.invalid/vaga/1" --company "Empresa Exemplo" --title "Dev Exemplo"
node career-tools/job-history.mjs list --json
node career-tools/job-search.mjs --input path/vagas.json --history career-data/vagas-historico.local.jsonl --record-seen --json
```

The repository does not embed the `Reach` external collector: it runs outside the repository, without cookies, login, or credentials, and can deliver JSON, JSONL, RSS 2.0, Atom 1.0, or saved HTML via `--input`; every result goes through `job-search.mjs` and `posting-guard.mjs`. The detailed contract and adoption checklist are in [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md). The repository contains no invented real URLs; examples use reserved domains (`example.invalid`, `example.test`).

### Check a job posting

```sh
node career-tools/posting-guard.mjs --in path/to/posting.txt --strict --verdict
```

For locally saved HTML, add `--html`. Exit code `0` allows the workflow to continue; `3` means suspicious content requiring human review; other exit codes indicate usage or execution errors.

### Render a résumé

The renderer requires an output file to avoid accidentally sending contact details to stdout:

```sh
node career-tools/render-cv-local.mjs path/to/cv-template.md -o output/final-cv.md
```

The output file is created with restricted permissions on POSIX systems when supported. If the destination already exists, choose another name or use `--force` deliberately. `--stdout` is available only as an explicit local option and prints a warning because the output may contain personal data.

The current pipeline produces Markdown. `pdf_engine` is configuration metadata; this repository does not include a PDF compiler.

## Pipeline and factual integrity

The workflow order is:

1. `job-search.mjs` imports or searches the posting and applies sanitization, a privacy gate, deduplication, and `posting-guard.mjs`; blocked items are discarded, flagged items go to human review, and approved items continue through the workflow.
2. `posting-guard.mjs` checks the input (or an individual posting) before agent analysis.
3. The agent compares the posting with the résumé, projects, and available technology inventory.
4. `li-human` humanizes the draft locally.
5. `check-facts-ptbr.mjs` checks facts, numbers, course hours, and acronyms after humanization.
6. `render-cv-local.mjs` replaces `{{TELEFONE}}` and `{{EMAIL}}` and writes the final Markdown to a local file.

If a fact has no source in the profile, projects, or configured evidence, it must be asked about or omitted. Keywords may be reorganized; experience and outcomes must never be fabricated.

In the orchestration defined in `AGENTS.md`, the default is one formal posting at a time (informal posts are discarded), stopping at a human checkpoint with link, summary, verdict, commute, and gaps before matching/drafting. Authenticated scraping, cookies/sessions, authenticated LinkedIn/GitHub access, and auto-apply are prohibited.

## Agent compatibility

`AGENTS.md` is the single source of project instructions. `career-tools/sync-agents.mjs` maintains bridges for OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code, and Aider. Compatibility means that integration instructions/files are generated; it does not imply identical features or permissions across agents.

OpenCode exposes one skill named `anbu-ops`. Documents under `skills/` are internal workflow references, not separate OpenCode skills.

## Security and privacy

Anbu-ops is local-first, not a guarantee of isolation from the operating system or the AI model provider. `.gitignore` reduces accidental commits; it does not prevent an agent, terminal, antivirus, backup process, or other process with filesystem permission from reading local files. When a remote AI model is used, content included in prompts may be transmitted to and processed by that provider.

Job search is offline by default: remote sources are accessed only with `--allow-network`, over public HTTPS only. The transport blocks credentials in the URL, sends no cookies or authorization headers, validates DNS/SSRF (rejecting private IPv4/IPv6 ranges, including `::/96` and NAT64), revalidates every redirect (maximum 3), applies a 10 s timeout, a 2 MiB response cap, a `Content-Type` allowlist (JSON, XML/RSS/Atom, HTML, and plain text), one in-flight request per host with a minimum 500 ms interval, and no automatic retry on 429/503. The privacy gate blocks Brazilian CPF, CNPJ, e-mail, and phone data in parameters and URLs with exit code 2, without echoing the values. `--out` refuses tracked, private (`contato.local.json`, `config.local.json`), protected, and non-ignored files, as well as file symlinks and parent-directory symlinks that resolve to any disallowed destination; XML with `DOCTYPE`/`ENTITY` or unclosed `CDATA` is rejected, and invalid output or an exception from `posting-guard.mjs` marks the posting `blocked` (fail closed).

The local job history lives at `career-data/vagas-historico.local.jsonl` (Git-ignored), stores only metadata without descriptions, résumé content, or PII, passes through the privacy gate, and refuses symlinks, private/protected files, tracked paths, and non-ignored paths; writes are atomic, with `0o600` on POSIX. Even so, the file is not a barrier against processes with filesystem access.

The renderer separates contact-file access from the drafting step and writes to a file by default instead of stdout. Effective protection still depends on user, agent, terminal, and output-directory permissions. Read **[docs/SECURITY.md](docs/SECURITY.md)** before using real personal data.

The scanner is not a replacement for human review or specialized secret-scanning tools. It does not inspect PDFs, images, archives, and other skipped binary formats. `--history` scans detectable patterns in the locally available Git history. Historical scanning may find old credentials even when they have been removed from the current version.

## Tests

Run the available checks with Node.js 22 and Python 3.12:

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

CI runs the 10 suites on Ubuntu and Windows (including `test_job_search.mjs` with 49 tests and `test_job_history.mjs` with 12 tests). Scanner warnings require review; use `--strict` when project policy requires warnings to fail the run as well.

## Repository layout

- `career-tools/` — scripts, validators, and tests.
- `skills/` — internal workflow instructions and resources.
- `.opencode/` — the single OpenCode skill.
- `docs/` — supporting documentation: [SEGURANCA.md](docs/SEGURANCA.md), [SECURITY.md](docs/SECURITY.md), [opencode-permissions.md](docs/opencode-permissions.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md), and [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).
- `examples/` — synthetic data for examples and tests.
- `third_party/` — minimal reference core (Phase 1B, 90 tracked files), with original licenses preserved (MIT/OFL 1.1; see `NOTICE.md`).
- `AGENTS.md` — single source of truth for agents.
- `NOTICE.md` — credits and attributions for imported components.
- Size: tracked tree ~1.53 MiB (146 files; `third_party/` with 90). Full clone still carries ~33.8 MiB of history (`git clone --depth 1` for a lean download).

## Capability status

| Capability | Status | Notes |
|---|---|---|
| Job posting integrity check (`posting-guard`) | Implemented | Local, no network; flags suspicious patterns. |
| Factual validation (`check-facts-ptbr`) | Implemented | Compares résumé/HTML against source facts. |
| Local HTML/Markdown rendering (no network) | Implemented | Generates local output; no built-in PDF compiler. |
| `leak-scan` (privacy) | Implemented | File/Git read failures now surface as errors (not silent passes). |
| `sync-agents` | Implemented | Generates/syncs agent bridges from `AGENTS.md`. |
| Test suite + CI (Ubuntu/Windows) | Implemented | 10 suites + bridge check + JSON scan. |
| `setup.mjs` (`pdf_engine`) | Partial | `pdf_engine` is metadata only; default `nenhum` (Phase 5). |
| OpenCode permissions | Partial | Optional example in `docs/opencode-permissions.md`; depends on local config. |
| Running without Python 3.12 | Partial | Not every utility runs on Node alone (e.g., Python humanizer). |
| `leak-scan` (coverage/limits) | Partial | Does not read binaries; `third_party/` is downgraded to `warning` by default; `--history` is optional; `--strict` makes warnings blocking; requires a `.git/` repository (outside one, e.g. ZIP without Git, it fails with `git-check-unavailable`). |
| Local zero-npm PDF compiler | Planned | **Phase 5** (spec in `docs/PDF-FASE5.md`); not in current state. |
| Public job search agent | Implemented (Phases 3A + 3B) | Offline-first, public HTTPS feeds with `--allow-network`, SSRF/PII guards, deduplication, `--history`/`--record-seen`, and offline suite with 49 tests; no authenticated scraping and no embedded external collector. |
| Local job history (`job-history.mjs`) | Implemented | **Phase 3B** — JSONL at `career-data/vagas-historico.local.jsonl`, deduplication by id/URL/company + title, 60-day TTL for `vista`/`descartada`, non-expiring `inscrita`, `--force-status`, and atomic `0o600` writes on POSIX; 12 tests. |
| End-to-end validation with a real job posting (next) | Planned | **Phase 4** — next step after Phase 3 (3A + 3B) is complete; not yet executed. |

## Project status

**Version:** `0.2.0` · **Status:** `In Development`.

The project is under active development. Features, integrations, and security checks may change; review current tests and documentation before relying on the toolkit in production workflows.

## License and credits

Original project code is distributed under the MIT License. `third_party/` contains a minimal reference core under its original preserved licenses (MIT and, where kept, OFL 1.1 for fonts). The passive historical PDF reference is in `docs/referencias/career-ops-pdf.md`, and the active Phase 5 specification is in `docs/PDF-FASE5.md`. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for complete details and attributions.
