# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![Platforms](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-0078D6?logo=windows&logoColor=white)](#agent-compatibility) [![Version](https://img.shields.io/badge/Version-0.1.0-2563EB)](#project-status) [![Status](https://img.shields.io/badge/Status-In%20Development-yellow)](#project-status) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

A local-first career toolkit for technology job applications: job-posting checks, ATS-friendly résumé preparation in Markdown, text humanization, fact validation, and commute classification. The project prioritizes local data handling and verifiable content, without fabricating experience, metrics, or skills.

**[Documentação em português](README.md)** · **[Security and privacy](docs/SECURITY.md)** · **[License](LICENSE)**

## Features

| Area | Tool | Purpose |
|---|---|---|
| Job verification | `posting-guard.mjs` | Checks text and saved HTML for invisible characters, suspicious markup, and embedded instructions. |
| Résumé | ATS workflow | Structures a Markdown résumé and reformulates keywords only when supported by real evidence. |
| Humanization | `skills/li-human/` | Revises Brazilian Portuguese wording using the local lexicon. |
| Fact integrity | `check-facts-ptbr.mjs` | Checks numbers, course hours, and acronyms after humanization. |
| Commute | `commute-class.mjs` | Classifies opportunities according to user-configured commute rules. |
| Local contact | `render-cv-local.mjs` | Inserts phone and e-mail into the final document without requiring them in the agent prompt. |
| Agent integration | `sync-agents.mjs` | Generates integration files that point to `AGENTS.md`. |
| Privacy checks | `leak-scan.mjs` | Searches shareable files and the Git index for possible personal data and credentials. |

## Workflow

The diagram represents the documented résumé workflow. Matching and drafting are performed by the agent; local scripts provide guards and validation steps.

```mermaid
flowchart TD
    A[Job posting text or file] --> B[Posting Guard]
    B -->|Passed| C[Agent matching and draft]
    B -->|Suspicious| H[Human review]
    C --> D[Local humanizer]
    D --> E[Fact Checker]
    E -->|Valid facts| F[Local rendering]
    E -->|Failed| C
    F --> G[Final Markdown with local contact]
```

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

1. `posting-guard.mjs` checks the input before agent analysis.
2. The agent compares the posting with the résumé, projects, and technology inventory.
3. `li-human` humanizes the draft locally.
4. `check-facts-ptbr.mjs` checks facts, numbers, course hours, and acronyms after humanization.
5. `render-cv-local.mjs` replaces `{{TELEFONE}}` and `{{EMAIL}}` and writes the final Markdown to a local file.

If a fact has no source in the profile, projects, or configured evidence, it must be asked about or omitted. Keywords may be reorganized; experience and outcomes must never be fabricated.

## Agent compatibility

`AGENTS.md` is the single source of project instructions. `career-tools/sync-agents.mjs` maintains bridges for OpenCode, Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline/Roo Code, and Aider. Compatibility means that integration instructions/files are generated; it does not imply identical features or permissions across agents.

OpenCode exposes one skill named `anbu-ops`. Documents under `skills/` are internal workflow references, not separate OpenCode skills.

## Security and privacy

Anbu-ops is local-first, not a guarantee of isolation from the operating system or the AI model provider. `.gitignore` reduces accidental commits; it does not prevent an agent, terminal, antivirus, backup process, or other process with filesystem permission from reading local files. When a remote AI model is used, content included in prompts may be transmitted to and processed by that provider.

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
node career-tools/leak-scan.mjs --json
```

CI runs the suite on Ubuntu and Windows. Scanner warnings require review; use `--strict` when project policy requires warnings to fail the run as well.

## Repository layout

- `career-tools/` — scripts, validators, and tests.
- `skills/` — internal workflow instructions and resources.
- `.opencode/` — the single OpenCode skill.
- `examples/` — synthetic data for examples and tests.
- `third_party/` — minimal reference core (Phase 1B, 90 tracked files), with original licenses preserved (MIT/OFL 1.1; see `NOTICE.md`).
- `AGENTS.md` — single source of truth for agents.
- `NOTICE.md` — credits and attributions for imported components.
- Size: tracked tree ~1.32 MiB (139 files; `third_party/` with 90). Full clone still carries ~33.2 MiB of history (`git clone --depth 1` for a lean download).

## Capability status

| Capability | Status | Notes |
|---|---|---|
| Job posting integrity check (`posting-guard`) | Implemented | Local, no network; flags suspicious patterns. |
| Factual validation (`check-facts-ptbr`) | Implemented | Compares résumé/HTML against source facts. |
| Local HTML/Markdown rendering (no network) | Implemented | Generates local output; no built-in PDF compiler. |
| `leak-scan` (privacy) | Implemented | File/Git read failures now surface as errors (not silent passes). |
| `sync-agents` | Implemented | Generates/syncs agent bridges from `AGENTS.md`. |
| Test suite + CI (Ubuntu/Windows) | Implemented | 8 suites + bridge check + JSON scan. |
| `setup.mjs` (`pdf_engine`) | Partial | `pdf_engine` is metadata only; default `nenhum` (Phase 5). |
| OpenCode permissions | Partial | Optional example in `docs/opencode-permissions.md`; depends on local config. |
| Running without Python 3.12 | Partial | Not every utility runs on Node alone (e.g., Python humanizer). |
| `leak-scan` (coverage/limits) | Partial | Does not read binaries; `third_party/` is downgraded to `warning` by default; `--history` is optional; `--strict` makes warnings blocking; requires a `.git/` repository (outside one, e.g. ZIP without Git, it fails with `git-check-unavailable`). |
| Local zero-npm PDF compiler | Planned | **Phase 5** (spec in `docs/PDF-FASE5.md`); not in current state. |
| Public job-search agent | Planned | **Phase 3** — out of current scope. |

## Project status

**Version:** `0.1.0` · **Status:** `In Development`.

The project is under active development. Features, integrations, and security checks may change; review current tests and documentation before relying on the toolkit in production workflows.

## License and credits

Original project code is distributed under the MIT License. `third_party/` contains a minimal reference core under its original preserved licenses (MIT and, where kept, OFL 1.1 for fonts). The passive historical PDF reference is in `docs/referencias/career-ops-pdf.md`, and the active Phase 5 specification is in `docs/PDF-FASE5.md`. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for complete details and attributions.
