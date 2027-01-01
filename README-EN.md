# Anbu-ops

[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-0A7F42?logo=opensourceinitiative&logoColor=white)](LICENSE) [![CI](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/teles-hub/Anbu-ops/actions/workflows/ci.yml)

[![Version](https://img.shields.io/badge/Version-1.3.1-16A34A)](#status-and-roadmap) [![Status](https://img.shields.io/badge/Status-stable-brightgreen)](#status-and-roadmap) ![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Ubuntu-0078D6?logo=windows&logoColor=white)

## Overview

Technology job applications involve repetitive posting triage and careful handling of personal data. Anbu-ops combines local scripts and AI-agent instructions to take a public posting to a final resume (Markdown or a locally rendered A4 PDF), reviewed and with contact details injected only during local rendering. The flow combines offline-first search and import, `posting-guard`, local job history, commute classification, humanization, fact checking, leak scanning, and zero-npm local PDF compilation — with a human checkpoint before any resume is drafted and manual-only application.

The project is local-first, has no npm dependencies, no authenticated scraping, and no auto-apply. The stable version `1.3.0` (release 2026-12-31) expands real test coverage of the LinkedIn visual module — `hashtag-wall`, URL preservation, `detect.py` before/after mode, and `linkedin-draft` edge cases — while keeping publishing manual; `1.2.0` (tag `v1.2.0`) consolidated three-level autonomy, synchronized OpenCode permissions, and a restricted nightly runner, with a Ubuntu + Windows CI matrix of 16 suites per OS (32/32 checks) on Node 22 and Python 3.12. The operational hardening from `1.1.0` and earlier history remain documented; the tags `v0.2.3`, `v0.3.0`, `v1.0.0`, `v1.1.0`, and `v1.2.0` are preserved. The `1.3.1` patch (release 2027-01-01) sanitizes test placeholders, adds lightweight navigation documentation in the code, and applies the `CT/GX` mark only to original code, with no behavior change.

**[Português](README.md)** · **[Security and privacy](docs/SECURITY.md)** · **[License](LICENSE)**

## Features and tools

| Tool | Purpose |
|---|---|
| `job-search.mjs` | Local search and import of JSON, JSONL, RSS 2.0, Atom 1.0, and saved job-page HTML (JSON-LD `JobPosting`); opt-in public HTTPS network access with `--allow-network`; splits `approved`/`flagged`; `--history` and `--record-seen` flags; configurable CLI `--limit`. |
| `job-history.mjs` | Local JSONL history (`career-data/vagas-historico.local.jsonl`) with deduplication, a 60-day TTL for `vista`/`descartada`, non-expiring `inscrita`, `--force-status`, and atomic `0o600` writes on POSIX. |
| `posting-guard.mjs` | Checks text and HTML for invisible characters, suspicious markup, and embedded instructions; `exit 0` continues and `exit 3` requires human review. |
| `check-facts-ptbr.mjs` | Validates numbers, course hours, and acronyms against profile sources after humanization. |
| `commute-class.mjs` | Classifies postal code/neighborhood according to local rules and compares the posting's schedule window with optional user-configured commitments. |
| `skills/li-human/` | Humanizes drafts in Brazilian Portuguese using the local lexicon; `detect.py --cv` evaluates resumes without requiring first-person voice. |
| `pdf-cv.mjs` | Compiles JSON → local HTML + A4 PDF (1 page) zero-npm; `ats-1p` template; adaptive presets (`espacoso`, `padrao`, `compacto`, `limite`, 8.5pt floor, fixed weights) and deterministic layout fallback; `--verify-python` with `pypdf` confirms pages and the A4 MediaBox; offline/facts/privacy/Markdown/contact gates. |
| `finalize-cv.mjs` | Single pipeline check-facts → local rendering → leak-scan with lean JSON output and no content echo. |
| `linkedin-draft.mjs` | Generates the HTML visual draft of a post in `output/` from a local JSON file (1–3 cards), with a PII guard that blocks generation. |
| `render-cv-local.mjs` | Inserts phone and e-mail only into the final rendered file; writes to a file by default and requires explicit `--stdout` to print. |
| `sync-agents.mjs` and `leak-scan.mjs` | Generate agent bridges from `AGENTS.md` and search shareable files, the Git index, single files (`--file`), or history for possible personal data or credentials. |
| `autonomy-policy.mjs` | Deterministic three-level policy (`allow`/`ask`/`deny`) for reading, writing, commands, network, protected data, external actions, and nightly routines. |
| `opencode-permissions.mjs` | Generates and safely merges the OpenCode `permission` object into the project's ignored `opencode.json`; the user's global config is not modified. |
| `nightly-run.mjs` | Level 3 nightly runner with an allowlist, dry-run, atomic lock, timeouts, logs/summaries in `career-data/runtime/`, and schedule printing without Windows Task Scheduler registration. |

## Quick start

Requirements: Node.js 22 (no `npm install`), Git, and a Chromium/Edge browser for the PDF. For humanization, `--verify-python`, and PDF checks, use Python 3.12+ with `pypdf` (`py -3 -m pip install pypdf` on Windows). `run-python.mjs` accepts an absolute path or a compound command such as `py -3` in `config.python`; `pdf-cv.mjs` resolves it in the order `ANBU_PYTHON` → `config.python` → `py -3` on Windows → `python`/`python3`.

```sh
git clone https://github.com/teles-hub/Anbu-ops.git && cd Anbu-ops

# Generate agent bridges (not versioned)
node career-tools/sync-agents.mjs

# Non-interactive local verification
node career-tools/job-search.mjs --help
node career-tools/test_job_search.mjs

# Optional local setup (interactive; stores contact outside Git)
node career-tools/setup.mjs
```

Bridges generated by `sync-agents.mjs` are ignored by Git; rerun it after editing `AGENTS.md`. `node career-tools/sync-agents.mjs --check` only verifies the bridges without overwriting files (used by CI). `setup.mjs` collects phone and e-mail through hidden input only in an interactive terminal (without a TTY, collection is skipped) and writes `config.local.json` and `career-data/contato.local.json`, both outside Git. The remaining suites and `leak-scan.mjs` are listed under [Development, tests, and license](#development-tests-and-license).

The project does not perform authenticated scraping (login, cookies, or anti-bot bypass). Optional external collectors such as `Reach` live outside this repository and enter only through `--input`; the contract is in [`docs/FASE3-PESQUISA-VAGAS.md`](docs/FASE3-PESQUISA-VAGAS.md).

## Workflow

From public job intake to final resume — no authenticated scraping and no auto-apply. Each layer has a clear role:

* **Local scripts:** guard inputs (privacy gate, sanitization, and `posting-guard`), deduplicate job history, classify commute, check facts, inject contact details only during local rendering, compile the local PDF, and scan for leaks.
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

- **Network and transport:** offline by default; remote sources only with `--allow-network`, over public HTTPS only, without cookies, URL credentials, or authorization headers. The transport blocks private IPv4/IPv6 ranges (including `::/96`, IPv4-compatible, and NAT64), revalidates up to 3 redirects, caps time (10 s), size (2 MiB), `Content-Type`, and per-host rate, and does not retry 429/503; XML with `DOCTYPE`/`ENTITY` or unclosed `CDATA` is rejected and a `posting-guard.mjs` failure marks the posting `blocked` (fail closed). Details: [SSRF and transport](docs/FASE3-PESQUISA-VAGAS.md#ssrf-e-transporte-job-search-netmjs), [parsing and limits](docs/FASE3-PESQUISA-VAGAS.md#parsing-e-limites), [posting-guard integration](docs/FASE3-PESQUISA-VAGAS.md#integração-com-posting-guard), and [network and local writes](docs/SECURITY.md#network-and-local-writes).
- **Privacy and writes:** the gate blocks Brazilian CPF, CNPJ, e-mail, and phone data in parameters and URLs (`exit 2`, without echoing values). `--out` and local history refuse tracked, private/protected, non-ignored, directory, and symlink paths; history stores only metadata without PII, with atomic writes and `0o600` on POSIX. `inscrita` never expires, downgrading requires `--force-status`, and `--record-seen` preserves active status and `updatedAt` without renewing TTL. The renderer writes to a file by default and injects contact details only at the end; `--stdout` is explicit and warned. Details: [privacy](docs/FASE3-PESQUISA-VAGAS.md#privacidade), [local history](docs/FASE3-PESQUISA-VAGAS.md#histórico-local-job-historymjs), and [local writes](docs/SECURITY.md#network-and-local-writes).
- **Human control:** there is no auto-apply; the agent writes a draft only after checkpoint approval and never records `inscrita` on its own. `leak-scan.mjs` is heuristic, does not inspect PDFs, images, archives, or other binaries, and does not replace human review or specialized secret-scanning tools; `--history` is optional and may flag old credentials already removed. Details: [agent limitations](docs/SECURITY.md#agent-limitations) and [scanner](docs/SECURITY.md#leak-scanner).

Technical details: [SECURITY.md](docs/SECURITY.md) and [SEGURANCA.md](docs/SEGURANCA.md) (agent limits, hidden setup input, and scanner), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md) (SSRF, parsing, history, and `--input` contract), and [opencode-permissions.md](docs/opencode-permissions.md) (permissions contract).

## Status and roadmap

**Stable version:** `1.3.1` (release 2027-01-01) · **Previous tags:** `v1.2.0` and `v1.1.0` (2026-12-31) and `v1.0.0` (2026-12-30) · **Status:** `Stable`; `v1.2.0` closed with green CI 32/32 on Ubuntu + Windows (Node 22.24.0; Python 3.12.16/3.12.10), the `v1.3.1` CI is validated by the PR workflow, and the manual 6-step smoke test (`docs/opencode-permissions.md:114-122`) remains pending.

### v1.3.1 — 2027-01-01

- Tests: synthetic placeholders in `test_check_facts_ptbr.mjs`, `test_setup.mjs`, and `examples/career-data/contato.local.json`, preserving the pattern formats (semver, masked postal code, `mmm/yyyy`, phone).
- Code: navigation headers and short comments in original `career-tools/` files, with the `CT/GX` mark restricted to original code; `third_party/` and third-party-adapted files untouched.
- No change to logic, signatures, production regex, exit codes, `--json` contract, or CLI; `v1.4` remains not implemented, the manual 6-step smoke test (`docs/opencode-permissions.md:114-122`) is pending, and the `v1.3.1` CI is validated by the PR workflow.

### v1.3.0 — 2026-12-31

- Real `hashtag-wall` regressions via `humanize.py --json` and `detect.py --json`: 7 hashtags do not form a wall and 8 do, including accented tags separated by commas (minimal regex fix in `skills/li-human/slop.json`: `\s*` → `[\s,]*`).
- `humanize.py` preserves `http`/`https` URLs byte-for-byte during lexical rewriting; `detect.py` covers the before/after (2-file) mode with verdicts and delta.
- Five `linkedin-draft.mjs` edge cases tested — empty `title`, label over 80 characters, template missing `{{CARDS}}`, a valid custom `--template`, and `-o` without a value — all correct on the first run, with no production changes.
- Release validation: 16/16 local suites green, `sync-agents.mjs --check` ok, and `leak-scan` with `errors=0` and `outsideThirdParty=0` (baseline `warnings=5`, `ignored=68`); remote CI is validated by the PR workflow.
- Final post inspection remains manual via `templates/linkedin-playbook.md`; `v1.4` is still not implemented and the manual 6-step smoke test (`docs/opencode-permissions.md:114-122`) remains a pending operational gate.

### v1.2.0 — 2026-12-31

- Deterministic three-level policy in `autonomy-policy.mjs`, with tests.
- Conservative OpenCode permissions generated by `opencode-permissions.mjs` and integrated into `sync-agents.mjs` in the project's ignored `opencode.json`.
- Restricted nightly runner in `nightly-run.mjs`, with lock, timeouts, cancellation, PII-free logs/summaries, schedule printing only, and dedicated tests.
- Matrix CI with 16 suites per OS (32/32 checks), including `test_nightly_run.mjs`, `test_autonomy.mjs`, and `test_opencode_permissions.mjs`.
- Portability fixes validated on CI: cross-drive paths in `leak-scan`, POSIX browsers in `pdf-cv`, cross-drive HTML fonts, and the nightly schedule token/quoting.
- The manual permissions smoke test on OpenCode Desktop remains a human gate after the release.

| Item | Status | Notes |
|---|---|---|
| Local base (Phases 1–2) | Implemented | `posting-guard`, `check-facts-ptbr`, `li-human`, `commute-class`, `render-cv-local`, `sync-agents`, `leak-scan`, and `setup`. |
| Phase 3A — public job search | Implemented | `job-search.mjs` offline-first, privacy/SSRF/`posting-guard` guards, and 52 tests. |
| Phase 3B — local history and orchestration | Implemented (`0.2.0`) | `job-history.mjs` with deduplication, TTL, non-expiring `inscrita`, `--force-status`, and 14 tests; orchestration in `AGENTS.md`. |
| v0.2.1 — HTML intake, `finalize-cv`, and `--cv` | Implemented | Single-HTML/JSON-LD intake in `job-search.mjs`, `finalize-cv.mjs` wrapper, `--cv` mode in `detect.py`, and PT-BR fixes (`check-facts-ptbr.mjs`/`posting-guard.mjs`). |
| v0.2.2 — LinkedIn build-in-public module | Implemented | `linkedin-draft.mjs`, `templates/linkedin-playbook.md`, `templates/linkedin-refs.example.md`, and `templates/linkedin-visual-draft.html`. |
| v0.2.3 — acronyms/ATS, voice, and modality | Implemented | Alphanumeric/ATS acronyms in `check-facts-ptbr.mjs`, phone and mod-11 CPF detection in `linkedin-draft.mjs`, `REPORT_VERBS`/`VOICE` cap in `detect.py`, `modalitySource`/`modalityHints` in `job-search-parse.mjs`, and `/third_party/career-ops/examples/` anchor in `.gitignore`. |
| v0.3.0 — PDF Phase 5, strict panel, and search rules | Implemented (checkpoint) | `pdf-cv.mjs` (`ats-1p`, adaptive presets, `pypdf` fallback), temporaries in `output/_tmp/`, 8-reviewer panel with a realistic scale/2 dimensions/real gaps, 7-item package, capability fallback + 3-level allowlist + live-posting/Top 3–5 hygiene (section 6). |
| v1.0.0 — Consolidated release | Implemented and validated locally | Commute postal-code/neighborhood hardening, leak-scan history interval/dedupe, and PDF A4/MediaBox verification; 13/13 suites green with Python/pypdf; PDF E2E with fictional data and public triage with guards. |
| v1.1.0 — Hardening and documentation | Implemented and validated locally | Sequential panel, anti-bot/circuit breaker, safe config merge, Python `py -3`, schedule alerts, history discard reason, leak `--file`, hostnames, LinkedIn labels, and CI with 13 suites + `pypdf`. |
| v1.2.0 — Autonomy and nightly execution | Implemented and validated on CI | Three-level policy, OpenCode permissions, and a restricted nightly runner; `v1.2.0` release with CI 32/32. Desktop manual smoke pending; real scheduling remains manual opt-in. |
| v1.3.0 — LinkedIn visual | Implemented and validated locally | Real `hashtag-wall` regressions (7 vs. 8, accents and commas, with the `slop.json` fix), URL preservation in `humanize.py`, `detect.py` before/after mode, and `linkedin-draft.mjs` edge cases; final inspection manual via `templates/linkedin-playbook.md`; release CI validated by the PR workflow. |
| v1.3.1 — Test hygiene and navigation | Implemented and validated locally | Synthetic placeholders in fixtures, navigation headers/comments, and the `CT/GX` mark in original code; no behavior change; release CI validated by the PR workflow. |
| OpenCode permissions and Python | Partially automated | `sync-agents.mjs` generates the `permission` object in the project's `opencode.json`; `docs/opencode-permissions.md` documents the contract. Humanizer and PDF use Python 3.12+; `ANBU_PYTHON` takes precedence, followed by `config.python`, `py -3` on Windows, and `python`/`python3`; `run-python.mjs` accepts a compound command. |
| `leak-scan` and `pdf_engine` | Implemented with limits | `--history-range`, `--file`, and history dedupe; the scanner does not read binaries; `pdf_engine` is metadata only (default `nenhum`). |
| LinkedIn build-in-public | Local tool | Generates a local draft/HTML with a PII guard and removes redundant label numbering; publishing is manual and was not executed in the release. |

### Roadmap

- `v1.3.1` — current release (2027-01-01): test hygiene (synthetic placeholders) and lightweight code navigation with the `CT/GX` mark in original code; no behavior change; `v1.4` remains not implemented and the manual smoke test pending.
- `v1.3.0` — previous release (2026-12-31): real visual coverage of the LinkedIn module — `hashtag-wall` (7 vs. 8 hashtags, accents and commas), URL preservation in `humanize.py`, `detect.py` before/after mode, and `linkedin-draft.mjs` edge cases; final inspection stays manual, guided by `templates/linkedin-playbook.md`, with no automation, publishing, auto-application, or automatic LinkedIn messaging.
- `v1.4` — **not implemented**: reverse funnel and opt-in `READ-ONLY` Gmail integration; a dedicated professional account is recommended.
- `v1.2.0` — previous release (2026-12-31): three-level autonomy, synchronized OpenCode permissions, and a restricted nightly runner with lock, timeouts, logs, and schedule printing only.
- `v1.1.0` — previous release (2026-12-31), with config/Python/commute/leak/history hardening, full CI, and schedule documentation.
- `v1.0.0` — previous release (2026-12-30), consolidating the `v0.3.x` line, the search/PDF guards, and A4 verification.
- `v2.0` — heavy code polish.
- `v3.0` — native search-agent integration.

## Development, tests, and license

Run the 16 suites and the scanner with Node.js 22; for the Python/PDF suites, use Python 3.12+ with `pypdf` and `ANBU_PYTHON` configured:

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

CI uses Node 22 and Python 3.12, installs `pypdf`, and runs the 16 suites on Ubuntu and Windows (32/32 checks on the `v1.2.0` release); locally, with Node 22+, Python 3.12+, and `pypdf`, the same set passes. The `unreadable-file` test (`chmod 000`) runs on Ubuntu CI and is skipped on Windows/root. `leak-scan.mjs` warnings require review; use `--strict` when project policy requires warnings to fail the run as well. `AGENTS.md` is the single source of agent instructions; `sync-agents.mjs` generates the bridges, and OpenCode exposes one skill named `anbu-ops`.

Layout: `career-tools/` (scripts, validators, and tests), `skills/` (internal workflow references), `.opencode/` (OpenCode skill), `examples/` (synthetic fixtures used by tests), `third_party/` (minimal reference core with preserved licenses), and `AGENTS.md` (single source for agents). Under `docs/`: [SECURITY.md](docs/SECURITY.md), [SEGURANCA.md](docs/SEGURANCA.md), [FASE3-PESQUISA-VAGAS.md](docs/FASE3-PESQUISA-VAGAS.md), [PDF-FASE5.md](docs/PDF-FASE5.md), [opencode-permissions.md](docs/opencode-permissions.md), and [referencias/career-ops-pdf.md](docs/referencias/career-ops-pdf.md).

Original project code is distributed under the [MIT](LICENSE) license. `third_party/` keeps its original licenses (MIT and OFL 1.1 for fonts); see [`NOTICE.md`](NOTICE.md) for credits and attributions. File sizes and counts change with each release; prefer measuring them locally with Git and the file system.
