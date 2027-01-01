#!/usr/bin/env node
// [CT/GX] Suíte offline do job-history (JSONL, TTL, status e caminhos).
// Entrada: node career-tools/test_job_history.mjs.
// Saída: exit 0 se todas as asserções passarem (SKIP honesto onde aplicável).
// Offline test suite for job-history (Fase 3B). Synthetic PII is generated at
// runtime; fixtures live only in a temporary directory. No real network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_HISTORY_REL, DEFAULT_TTL_DAYS, HistoryError, STATUSES,
  entriesMatch, filterActiveEntries, isEntryActive, isPostingSeen, loadActiveHistory, readHistory,
  recordHistoryEntries, recordHistoryEntry, recordPostingsSeen, validateHistoryPath,
} from './job-history.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(here, '..');
const CLI = join(here, 'job-history.mjs');
const tmpRoot = mkdtempSync(join(tmpdir(), 'anbu-job-history-'));
const fixedNow = '2026-01-02T03:04:05.000Z';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('ok - ' + name);
  } catch (err) {
    console.error('not ok - ' + name);
    throw err;
  }
}
function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 20000 });
}
function tmpFile(name) {
  return join(tmpRoot, name);
}
function makeEmail() {
  return ['pessoa', 'privada'].join('') + '@' + ['example', 'invalid'].join('.');
}
function entriesOf(file) {
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

try {
  await test('constants and path validation (ignored career-data, temp, private, protected, tracked, not ignored)', async () => {
    assert.deepEqual(STATUSES, ['vista', 'descartada', 'inscrita']);
    assert.equal(DEFAULT_TTL_DAYS, 60);
    assert.equal(DEFAULT_HISTORY_REL, 'career-data/vagas-historico.local.jsonl');
    const def = validateHistoryPath(DEFAULT_HISTORY_REL, { repoRoot: REPO_ROOT, cwd: REPO_ROOT });
    assert.ok(def.replace(/\\/g, '/').endsWith('/career-data/vagas-historico.local.jsonl'));
    const safe = validateHistoryPath(tmpFile('safe.jsonl'), { repoRoot: REPO_ROOT, cwd: REPO_ROOT });
    assert.equal(basename(safe), 'safe.jsonl');

    const repoCases = [
      ['README.md', 'HISTORY_TRACKED'],
      ['AGENTS.md', 'HISTORY_PROTECTED_PATH'],
      ['contato.local.json', 'HISTORY_PRIVATE_PATH'],
      ['config.local.json', 'HISTORY_PRIVATE_PATH'],
      ['career-data/contato.local.json', 'HISTORY_PRIVATE_PATH'],
      ['docs/vagas-historico.local.jsonl', 'HISTORY_NOT_IGNORED'],
    ];
    for (const [rel, code] of repoCases) {
      assert.throws(
        () => validateHistoryPath(join(REPO_ROOT, rel), { repoRoot: REPO_ROOT, cwd: REPO_ROOT }),
        (e) => e instanceof HistoryError && e.code === code,
        rel,
      );
    }
    assert.throws(
      () => validateHistoryPath(join(REPO_ROOT, '..', 'anbu-fora-temp.jsonl'), { repoRoot: REPO_ROOT, cwd: REPO_ROOT }),
      (e) => e instanceof HistoryError && e.code === 'HISTORY_OUTSIDE_TEMP',
    );
    const dir = tmpFile('dir-history');
    mkdirSync(dir);
    assert.throws(() => validateHistoryPath(dir), (e) => e instanceof HistoryError && e.code === 'HISTORY_DIR');
    const notDir = tmpFile('not-dir');
    writeFileSync(notDir, 'x', 'utf8');
    assert.throws(() => validateHistoryPath(join(notDir, 'x.jsonl')), (e) => e instanceof HistoryError && e.code === 'HISTORY_PATH');
  });

  await test('path validation rejects symlinks when the OS allows creating them', async () => {
    const target = tmpFile('sym-target.jsonl');
    writeFileSync(target, '', 'utf8');
    const link = tmpFile('sym-link.jsonl');
    let created = false;
    try {
      symlinkSync(target, link, 'file');
      created = true;
    } catch (err) {
      if (process.platform === 'win32' && (err.code === 'EPERM' || err.code === 'EACCES')) {
        console.log('SKIP - symlink nao permitido pelo SO (' + err.code + ')');
      } else {
        throw err;
      }
    }
    if (created) {
      try {
        assert.throws(
          () => validateHistoryPath(link),
          (e) => e instanceof HistoryError && e.code === 'HISTORY_SYMLINK',
        );
      } finally {
        rmSync(link, { force: true });
      }
    }
  });

  await test('entriesMatch requires non-empty identifiers and matches id/url/company+title', async () => {
    const blank = { id: '', canonicalUrl: '', companyKey: '', titleKey: '' };
    assert.equal(entriesMatch(blank, { ...blank }), false);
    assert.equal(entriesMatch({ ...blank, id: 'x' }, { ...blank, id: 'x' }), true);
    assert.equal(entriesMatch({ ...blank, canonicalUrl: 'https://jobs.example.test/1' }, { ...blank, canonicalUrl: 'https://jobs.example.test/1' }), true);
    assert.equal(entriesMatch({ ...blank, companyKey: 'acme', titleKey: 'dev' }, { ...blank, companyKey: 'acme', titleKey: 'dev' }), true);
    assert.equal(entriesMatch({ ...blank, companyKey: 'acme' }, { ...blank, companyKey: 'acme' }), false);
    assert.equal(entriesMatch({ ...blank, id: 'x' }, { ...blank, id: 'y' }), false);
  });

  await test('record writes JSONL schema without BOM/CR, canonical URL and dedupes by id, URL and company+title', async () => {
    const file = tmpFile('dedupe.jsonl');
    const first = recordHistoryEntry({
      id: 'posting-a', url: 'https://jobs.example.test/vaga/1?utm_source=x#frag',
      company: 'Acme', title: 'Backend Node.js', status: 'vista',
    }, file, { now: '2026-01-01T00:00:00.000Z' });
    assert.equal(first.created, 1);
    assert.equal(first.total, 1);
    const buf = readFileSync(file);
    assert.notEqual(buf[0], 0xEF);
    const raw = buf.toString('utf8');
    assert.ok(!raw.includes('\r'));
    assert.ok(raw.endsWith('\n'));
    let entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.deepEqual(Object.keys(entries[0]), ['id', 'canonicalUrl', 'companyKey', 'titleKey', 'company', 'title', 'status', 'seenAt', 'updatedAt']);
    assert.equal(entries[0].canonicalUrl, 'https://jobs.example.test/vaga/1');
    assert.equal(entries[0].companyKey, 'acme');
    assert.equal(entries[0].titleKey, 'backend node js');
    assert.equal(entries[0].status, 'vista');

    const byId = recordHistoryEntry({
      id: 'posting-a', company: 'Outra', title: 'Outro Cargo', status: 'descartada',
    }, file, { now: '2026-01-03T00:00:00.000Z' });
    assert.equal(byId.updated, 1);
    assert.equal(byId.total, 1);
    entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'posting-a');
    assert.equal(entries[0].company, 'Acme');
    assert.equal(entries[0].status, 'descartada');
    assert.equal(entries[0].seenAt, '2026-01-01T00:00:00.000Z');
    assert.equal(entries[0].updatedAt, '2026-01-03T00:00:00.000Z');

    const byUrl = recordHistoryEntry({
      id: 'posting-b', url: 'https://jobs.example.test/vaga/1?utm_source=y',
      company: 'Acme', title: 'Backend Node.js', status: 'inscrita',
    }, file, { now: '2026-01-04T00:00:00.000Z' });
    assert.equal(byUrl.total, 1);
    entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'posting-a');
    assert.equal(entries[0].status, 'inscrita');
    assert.equal(entries[0].updatedAt, '2026-01-04T00:00:00.000Z');

    const byCompanyTitle = recordHistoryEntry({
      id: 'posting-c', company: 'Acme', title: 'Backend Node.js', status: 'vista',
    }, file, { now: '2026-01-05T00:00:00.000Z', allowDowngrade: true });
    assert.equal(byCompanyTitle.total, 1);
    entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'posting-a');
    assert.equal(entries[0].status, 'vista');

    const separate = recordHistoryEntry({ id: 'posting-d', status: 'vista' }, file, { now: '2026-01-06T00:00:00.000Z' });
    assert.equal(separate.created, 1);
    assert.equal(separate.total, 2);
  });

  await test('TTL expires vista/descartada but never inscrita and prune removes expired entries', async () => {
    const file = tmpFile('ttl.jsonl');
    const old = '2025-01-01T00:00:00.000Z';
    recordHistoryEntries([
      { id: 'v', url: 'https://jobs.example.test/v', company: 'V', title: 'Vista', status: 'vista' },
      { id: 'd', url: 'https://jobs.example.test/d', company: 'D', title: 'Descartada', status: 'descartada' },
      { id: 'i', url: 'https://jobs.example.test/i', company: 'I', title: 'Inscrita', status: 'inscrita' },
    ], file, { now: old });
    const now = '2026-01-01T00:00:00.000Z';
    const active = loadActiveHistory(file, { now, ttlDays: 60 });
    assert.deepEqual(active.map((e) => e.id), ['i']);
    assert.equal(readHistory(file).entries.length, 3);

    const sample = { ...readHistory(file).entries[0], status: 'vista', updatedAt: '2026-01-01T00:00:00.000Z' };
    assert.equal(isEntryActive(sample, { now: '2026-03-02T00:00:00.000Z', ttlDays: 60 }), true);
    assert.equal(isEntryActive(sample, { now: '2026-03-02T00:00:00.001Z', ttlDays: 60 }), false);
    assert.equal(isEntryActive({ ...sample, status: 'inscrita' }, { now: '2036-01-01T00:00:00.000Z', ttlDays: 0 }), true);
    assert.deepEqual(filterActiveEntries([sample], { now: '2026-03-03T00:00:00.000Z', ttlDays: 60 }), []);

    recordHistoryEntry({ id: 'n', url: 'https://jobs.example.test/n', company: 'N', title: 'Nova', status: 'vista' }, file, { now });
    assert.deepEqual(readHistory(file).entries.map((e) => e.id), ['i', 'n']);
  });

  await test('recordPostingsSeen stores approved only as vista, never stores description, and preserves inscrita', async () => {
    const file = tmpFile('seen.jsonl');
    const approved = {
      id: 'p1', sourceUrl: 'https://jobs.example.test/p1?utm_source=x', title: 'Dev', company: 'Acme',
      status: 'approved', descriptionText: 'texto completo da vaga que nao deve ser gravado',
    };
    const flagged = {
      id: 'p2', sourceUrl: 'https://jobs.example.test/p2', title: 'Flag', company: 'Bad',
      status: 'flagged', descriptionText: 'outro texto que nao deve ser gravado',
    };
    const res = recordPostingsSeen([approved, flagged], file, { now: fixedNow });
    assert.equal(res.total, 1);
    assert.equal(res.created, 1);
    const raw = readFileSync(file, 'utf8');
    assert.ok(!raw.includes('texto completo da vaga'));
    assert.ok(!raw.includes('p2'));
    let entries = readHistory(file).entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'p1');
    assert.equal(entries[0].status, 'vista');
    assert.equal(isPostingSeen(approved, entries), true);
    assert.equal(isPostingSeen({ ...approved, id: 'other', sourceUrl: 'https://jobs.example.test/p1', company: 'X', title: 'Y' }, entries), true);
    assert.equal(isPostingSeen({ id: 'nope', sourceUrl: 'https://jobs.example.test/nope', company: 'X', title: 'Y' }, entries), false);

    recordHistoryEntry({ id: 'p1', url: 'https://jobs.example.test/p1', company: 'Acme', title: 'Dev', status: 'inscrita' }, file, { now: fixedNow });
    const res2 = recordPostingsSeen([approved], file, { now: '2026-02-01T00:00:00.000Z' });
    assert.equal(res2.total, 1);
    entries = readHistory(file).entries;
    assert.equal(entries[0].status, 'inscrita');
    assert.equal(entries[0].seenAt, fixedNow);
    assert.equal(entries[0].updatedAt, fixedNow);

    const flaggedOnly = tmpFile('seen-flagged-only.jsonl');
    const res3 = recordPostingsSeen([flagged], flaggedOnly, { now: fixedNow });
    assert.equal(res3.total, 0);
    assert.equal(existsSync(flaggedOnly), false);
  });

  await test('recordPostingsSeen preserves active updatedAt/status and reactivates expired descartada as vista', async () => {
    const activeAt = '2025-12-20T00:00:00.000Z';
    const later = '2026-01-02T00:00:00.000Z';
    const old = '2025-01-01T00:00:00.000Z';
    const makePosting = (id) => ({
      id, sourceUrl: `https://jobs.example.test/${id}`, company: 'Acme', title: id, status: 'approved',
    });
    const cases = [
      ['descartada-active', 'descartada', activeAt, 'descartada', activeAt],
      ['vista-active', 'vista', activeAt, 'vista', activeAt],
      ['inscrita-active', 'inscrita', old, 'inscrita', old],
      ['descartada-expired', 'descartada', old, 'vista', later],
    ];
    for (const [name, initialStatus, initialUpdatedAt, expectedStatus, expectedUpdatedAt] of cases) {
      const file = tmpFile(`seen-${name}.jsonl`);
      const id = `case-${name}`;
      recordHistoryEntry({
        id, url: `https://jobs.example.test/${id}`, company: 'Acme', title: id,
        status: initialStatus, seenAt: initialUpdatedAt, updatedAt: initialUpdatedAt,
      }, file, { now: initialUpdatedAt });
      const before = readFileSync(file, 'utf8');
      recordPostingsSeen([makePosting(id)], file, { now: later });
      const after = readFileSync(file, 'utf8');
      const entry = readHistory(file).entries[0];
      assert.equal(entry.status, expectedStatus, name);
      assert.equal(entry.updatedAt, expectedUpdatedAt, name);
      if (expectedUpdatedAt === initialUpdatedAt) assert.equal(after, before, name);
    }
  });

  await test('manual record blocks inscrita downgrade without --force-status and leaves file untouched', async () => {
    const file = tmpFile('downgrade.jsonl');
    const initial = '2026-01-02T03:04:05.000Z';
    recordHistoryEntry({
      id: 'ins-1', url: 'https://jobs.example.test/ins-1', company: 'Acme', title: 'Dev', status: 'inscrita',
    }, file, { now: initial });
    const before = readFileSync(file);
    assert.throws(
      () => recordHistoryEntry({ id: 'ins-1', status: 'vista' }, file, { now: '2026-01-03T00:00:00.000Z' }),
      (err) => err instanceof HistoryError && err.code === 'HISTORY_USAGE' && err.message.includes('--force-status'),
    );
    assert.deepEqual(readFileSync(file), before);
    for (const status of ['vista', 'descartada']) {
      let r = runCli(['record', '--file', file, '--status', status, '--id', 'ins-1', '--json']);
      assert.equal(r.status, 2, status);
      assert.equal(r.stdout, '', status);
      assert.ok(r.stderr.includes('--force-status'), r.stderr);
      assert.deepEqual(readFileSync(file), before, status);
    }
    let r = runCli(['record', '--file', file, '--status', 'descartada', '--id', 'ins-1', '--force-status', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(r.stdout);
    assert.equal(data.entry.status, 'descartada');
    assert.notEqual(data.entry.updatedAt, initial);
    assert.equal(readHistory(file).entries[0].status, 'descartada');
  });

  await test('corrupted JSONL and unknown fields fail without overwriting the file', async () => {
    const file = tmpFile('corrupt.jsonl');
    const original = '{"id":"ok","status":"vista","seenAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"}\n{nao-json}\n';
    writeFileSync(file, original, 'utf8');
    assert.throws(
      () => recordHistoryEntry({ id: 'new', status: 'vista' }, file, { now: fixedNow }),
      (e) => e instanceof HistoryError && e.code === 'HISTORY_CORRUPT',
    );
    assert.equal(readFileSync(file, 'utf8'), original);
    assert.throws(() => readHistory(file), (e) => e instanceof HistoryError && e.code === 'HISTORY_CORRUPT');

    const unknown = tmpFile('corrupt-field.jsonl');
    const line = { id: 'x', status: 'vista', seenAt: fixedNow, updatedAt: fixedNow, description: 'no' };
    writeFileSync(unknown, JSON.stringify(line) + '\n', 'utf8');
    assert.throws(() => readHistory(unknown), (e) => e instanceof HistoryError && e.code === 'HISTORY_CORRUPT');
  });

  await test('PII gate blocks record before writing and CLI exits 2 without echoing the value', async () => {
    const email = makeEmail();
    const file = tmpFile('pii.jsonl');
    assert.throws(
      () => recordHistoryEntry({ id: 'pii-1', company: 'Acme', title: email, status: 'vista' }, file, { now: fixedNow }),
      (e) => e?.name === 'PrivacyGateError' && !e.message.includes(email),
    );
    assert.equal(existsSync(file), false);

    const cliFile = tmpFile('pii-cli.jsonl');
    const r = runCli(['record', '--file', cliFile, '--status', 'vista', '--company', 'Acme', '--title', email, '--json']);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.length > 0);
    assert.ok(!r.stderr.includes(email));
    assert.ok(r.stderr.includes('gate de privacidade'));
    assert.equal(existsSync(cliFile), false);
  });

  await test('PII gate blocks discard reason before writing and CLI exits 2 without echoing', async () => {
    const cpf = ['123', '456', '78909'].join('');
    const file = tmpFile('pii-motivo.jsonl');
    assert.throws(
      () => recordHistoryEntry(
        { id: 'pii-motivo', company: 'Acme', title: 'Dev', status: 'descartada', motivo: `Documento ${cpf}` },
        file,
        { now: fixedNow },
      ),
      (e) => e?.name === 'PrivacyGateError' && !e.message.includes(cpf),
    );
    assert.equal(existsSync(file), false);

    const cliFile = tmpFile('pii-motivo-cli.jsonl');
    const r = runCli([
      'record', '--file', cliFile, '--status', 'descartada', '--company', 'Acme',
      '--title', 'Dev', '--motivo', `Documento ${cpf}`, '--json',
    ]);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.length > 0);
    assert.ok(!r.stderr.includes(cpf));
    assert.ok(r.stderr.includes('gate de privacidade'));
    assert.equal(existsSync(cliFile), false);
  });

  await test('atomic write leaves no temp files and applies 0600 on POSIX', async () => {
    const file = tmpFile('atomic.jsonl');
    recordHistoryEntry({ id: 'atomic-1', url: 'https://jobs.example.test/a1', company: 'Acme', title: 'Dev', status: 'vista' }, file, { now: fixedNow });
    recordHistoryEntry({ id: 'atomic-1', url: 'https://jobs.example.test/a1', company: 'Acme', title: 'Dev', status: 'descartada' }, file, { now: '2026-01-03T00:00:00.000Z' });
    const leftovers = readdirSync(tmpRoot).filter((name) => name.includes('atomic.jsonl') && name.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
    const raw = readFileSync(file, 'utf8');
    assert.ok(raw.endsWith('\n'));
    assert.ok(!raw.includes('\r'));
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  });

  await test('CLI --help, missing file check, record/check/list/stats --json purity and error exit codes', async () => {
    let r = runCli(['--help']);
    assert.equal(r.status, 0, r.stderr);
    for (const token of ['check', 'record', 'list', 'stats', '--status', '--ttl-days', '--file', '--history', '--force-status', '--json']) {
      assert.ok(r.stdout.includes(token), token);
    }
    const badArgs = [
      [],
      ['--comando'],
      ['check', '--desconhecido'],
      ['record', '--file', tmpFile('bad-status.jsonl'), '--status', 'invalido'],
      ['check', '--ttl-days', '9999'],
    ];
    for (const args of badArgs) {
      r = runCli(args);
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
      assert.ok(r.stderr.length > 0, args.join(' '));
    }

    const history = tmpFile('cli.jsonl');
    r = runCli(['check', '--history', history, '--json']);
    assert.equal(r.status, 0, r.stderr);
    let data = JSON.parse(r.stdout);
    assert.equal(data.ok, true);
    assert.equal(data.exists, false);
    assert.equal(existsSync(history), false);

    r = runCli(['record', '--file', history, '--status', 'vista', '--id', 'cli-1', '--url', 'https://jobs.example.test/cli/1?utm_source=abc', '--company', 'Acme', '--title', 'Dev', '--json']);
    assert.equal(r.status, 0, r.stderr);
    data = JSON.parse(r.stdout);
    assert.equal(data.ok, true);
    assert.equal(data.action, 'created');
    assert.equal(data.entry.status, 'vista');
    assert.equal(data.entry.canonicalUrl, 'https://jobs.example.test/cli/1');

    r = runCli(['record', '--file', history, '--status', 'descartada', '--id', 'cli-1', '--json']);
    assert.equal(r.status, 0, r.stderr);
    data = JSON.parse(r.stdout);
    assert.equal(data.action, 'updated');
    assert.equal(data.entry.status, 'descartada');

    r = runCli(['record', '--history', history, '--status', 'inscrita', '--id', 'cli-2', '--url', 'https://jobs.example.test/cli/2', '--company', 'Beta', '--title', 'Analista', '--json']);
    assert.equal(r.status, 0, r.stderr);
    data = JSON.parse(r.stdout);
    assert.equal(data.action, 'created');
    assert.equal(data.total, 2);

    r = runCli(['check', '--file', history, '--json']);
    assert.equal(r.status, 0, r.stderr);
    data = JSON.parse(r.stdout);
    assert.equal(data.total, 2);
    assert.equal(data.active, 2);
    assert.equal(data.expired, 0);
    assert.equal(data.vista, 0);
    assert.equal(data.descartada, 1);
    assert.equal(data.inscrita, 1);
    assert.equal(data.byStatus.inscrita, 1);

    r = runCli(['list', '--file', history, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const list = JSON.parse(r.stdout);
    assert.equal(list.length, 2);
    for (const entry of list) {
      assert.deepEqual(Object.keys(entry), ['id', 'canonicalUrl', 'companyKey', 'titleKey', 'company', 'title', 'status', 'seenAt', 'updatedAt']);
    }

    r = runCli(['stats', '--file', history, '--ttl-days', '60']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes('vista=0'));
    assert.ok(r.stdout.includes('descartada=1'));
    assert.ok(r.stdout.includes('inscrita=1'));
  });

  await test('motivo opcional de descarte é persistido, mesclado e aceito via CLI', async () => {
    const file = tmpFile('motivo.jsonl');
    const reason = 'Vaga fechada antes da triagem';
    recordHistoryEntry({
      id: 'motivo-1', company: 'Acme', title: 'Dev', status: 'descartada', motivo: reason,
    }, file, { now: fixedNow });

    let entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].motivo, reason);
    assert.deepEqual(Object.keys(entries[0]), [
      'id', 'canonicalUrl', 'companyKey', 'titleKey', 'company', 'title', 'motivo',
      'status', 'seenAt', 'updatedAt',
    ]);

    recordHistoryEntry({
      id: 'motivo-1', status: 'descartada', motivo: 'Motivo atualizado na revisão',
    }, file, { now: '2026-01-03T00:00:00.000Z' });
    entries = entriesOf(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].motivo, 'Motivo atualizado na revisão');

    const cliFile = tmpFile('motivo-cli.jsonl');
    let r = runCli([
      'record', '--file', cliFile, '--status', 'descartada', '--id', 'cli-motivo',
      '--company', 'Acme', '--title', 'Dev', '--motivo', 'Sem aderência de horário', '--json',
    ]);
    assert.equal(r.status, 0, r.stderr);
    let data = JSON.parse(r.stdout);
    assert.equal(data.entry.motivo, 'Sem aderência de horário');

    r = runCli([
      'record', '--file', cliFile, '--status', 'descartada', '--id', 'cli-motivo',
      '--reason', 'Duplicada de outra fonte', '--json',
    ]);
    assert.equal(r.status, 0, r.stderr);
    data = JSON.parse(r.stdout);
    assert.equal(data.entry.motivo, 'Duplicada de outra fonte');
    assert.equal(entriesOf(cliFile)[0].motivo, 'Duplicada de outra fonte');
  });

  console.log(`test_job_history: ${passed} testes ok`);
} finally {
  try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* best effort */ }
}
