# Security and privacy

This document describes the intended protections and their limits. Anbu-ops is a local-first set of scripts and agent instructions; it is not a sandbox, a secrets manager, or a guarantee that data will never leave the computer.

## Data model

- `config.local.json`, real `*.local.json` files, and `career-data/` are local data and must stay out of Git.
- `examples/` contains synthetic fixtures for documentation and tests.
- `career-data/contato.local.json` is read by `render-cv-local.mjs` to replace `{{TELEFONE}}` and `{{EMAIL}}`.
- The renderer writes to a file by default. Use `--stdout` only in a controlled local session: stdout may be captured by a terminal, agent, shell, logs, or automation.

## Agent limitations

Instructions in `AGENTS.md`, skills, and agent rules guide behavior but are not operating-system access controls. `.gitignore` prevents accidental commits; it does not prevent filesystem reads by processes that already have permission.

To reduce agent access:

1. Configure the agent sandbox/permissions to deny reads of `career-data/**`, `*.local.json`, `config.local.json`, and the output directory containing the rendered résumé.
2. Run `render-cv-local.mjs` outside the agent context when the agent must not access the contact file.
3. Do not send the final résumé containing personal data to an agent or remote model unless you accept the provider's data processing.
4. Keep the output directory outside indexed, synced, or shared folders unless needed.

The availability and semantics of these restrictions vary across OpenCode, Claude Code, Codex, Cursor, and other agents. Do not assume that a prompt instruction is equivalent to a technical restriction.

## Hidden setup input

In an interactive terminal, phone and e-mail are read without character echo. In non-TTY environments, contact collection is skipped; there is no visible-input fallback. Terminal input hiding does not protect against keyloggers, monitoring software, external terminal history, or a compromised system.

Contact files are written with restrictive mode bits on POSIX systems when supported. On Windows, effective permissions depend on inherited directory ACLs and the user account.

## Network and local writes

- Network access is opt-in with `--allow-network`; sources must use public `https:` URLs without credentials or `localhost`, `*.localhost`, `*.local`, and `*.internal` hosts. DNS lookup must return only public addresses.
- SSRF checks reject private IPv4 ranges and IPv6 `::/96` (including `::`, `::1`, and IPv4-compatible addresses), NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, `fc00::/7`, `fe80::/10`, and `ff00::/8`; IPv4-mapped `::ffff:a.b.c.d` is allowed only when the embedded IPv4 address is public.
- Remote fetches use `credentials: 'omit'`, manual redirects (at most 3, each revalidated), a 10 s timeout, a 2 MiB response cap even without `Content-Length`, a `Content-Type` allowlist, one in-flight request per host with a minimum 500 ms interval, and no automatic retry on 429/503.
- XML rejects `DOCTYPE`/`ENTITY` and unclosed `CDATA` or comments. Invalid `posting-guard` output or a guard/source error sends the posting to `blocked` without exposing raw text (fail closed; nothing becomes `approved`).
- The privacy gate blocks Brazilian CPF, CNPJ, e-mail, and phone data in query parameters and URLs with `exit 2`, without echoing values. Inputs refuse `contato.local.json`, `config.local.json`, `secrets.json`, `.env`, and `career-data/` paths.
- `--out` refuses tracked files, `contato.local.json`/`config.local.json`, protected files, directories, `.git/`, `career-data/`, `third_party/`, non-ignored paths, file symlinks, and parent-directory symlinks resolving to a disallowed destination; outside the repository, only temporary directories are allowed. Local history refuses tracked paths, private/protected files (`contato.local.json`, `config.local.json`, `secrets.json`, `.env`, `*.local.json`), non-ignored paths, directories, symlinks (including parent-directory symlinks), and locations outside the repository except temporary directories; inside the repository, `career-data/` is allowed. History stores metadata only (no description, résumé content, or PII), with atomic writes and `0o600` on POSIX; `inscrita` never expires, downgrading requires `--force-status`, and `--record-seen` preserves active status and `updatedAt` without renewing the TTL.
- The renderer writes to a file by default and injects contact details only at the final step; `--stdout` is explicit and warned.

## Leak scanner

Run:

```sh
node career-tools/leak-scan.mjs
node career-tools/leak-scan.mjs --strict
node career-tools/leak-scan.mjs --history
```

The scanner reports only relative path, line, rule, and category; it must not print matched values. It checks shareable text files, detects private files present in the Git index (tracked or newly staged), and scans staged content so a sanitized working copy cannot hide a sensitive blob already in the index.

`--strict` turns warnings into failures. Warnings can be false positives and must be reviewed; do not silence entire categories with broad allowlist entries. Allowlist entries must be restricted to a file, rule, and content hash, with a reason.

`--history` examines paths changed in commits available locally. Detection is heuristic; it does not guarantee detection of every secret, does not fetch remote history missing from the clone, and does not replace specialized tools. Binary formats such as PDFs, images, archives, and executables are not content-scanned. `--history` is optional and may flag old credentials that are no longer present in the current version.

If a real credential appears in the repository or its history, treat it as compromised: revoke/rotate it with the provider before considering history cleanup. Removing the value from the current commit does not invalidate the credential or erase clones, caches, or forks.

## Threat model and limitations

- An agent with broad filesystem access can read local files regardless of `.gitignore` or `AGENTS.md`.
- A remote model may receive content included in prompts or attached files, subject to the product and provider settings.
- The renderer can create a file containing personal data; protecting that file and controlling who reads it remain local configuration responsibilities.
- The scanner does not OCR images/PDFs and does not interpret every binary format or encoding.
- CPF/CNPJ syntax/check-digit validation does not establish ownership or prove that an identifier belongs to a real person.
- No heuristic tool removes the need for human review before publishing changes.

## Before publishing

1. Review `git status --short`.
2. Run the test suite.
3. Run `node career-tools/leak-scan.mjs --strict` and review all warnings.
4. Inspect `git diff --cached` before committing.
5. Stage explicit paths; avoid `git add .` and `git add -A`.
6. Never publish credentials or local data files.
