# Fase 3 — Pesquisa pública de vagas (MVP)

MVP local-first para importar e pesquisar vagas públicas sem login, cookies ou
anti-bot. A busca roda 100% offline por padrão; rede é opt-in e passa por
validações de privacidade, SSRF, transporte e parsing. Todo anúncio continua
sendo **dado não confiável** (`untrusted: true`) e passa pelo `posting-guard`
real antes de qualquer uso.

## Escopo

- `career-tools/job-search.mjs` — CLI e orquestração (`parseArgs`, `runJobSearch`, `main`).
- `career-tools/job-search-parse.mjs` — gate de privacidade, sanitização, parsing RSS/Atom/JSON/JSONL/HTML, normalização, `posting-guard`, dedupe e filtros.
- `career-tools/job-search-net.mjs` — HTTPS público com SSRF, redirects revalidados, stream com teto, timeout, Content-Type allowlist, rate limit por host e sem retry em 429/503.
- `career-tools/test_job_search.mjs` — suíte offline (sem rede real, fixtures sintéticas em runtime).

Fora do escopo: LinkedIn/Indeed/Gupy logados, scraping com cookies, CAPTCHA,
retry automático, envio de currículo, automação de `matching -> humanizador ->
check-facts -> render-cv-local`.

## CLI

```sh
node career-tools/job-search.mjs --input <arquivo> [--query ...] [--city ...] [--state ...] \
  [--modality remoto|hibrido|presencial|qualquer] [--limit 20] [--json] [--out <caminho>]

node career-tools/job-search.mjs --sources <manifesto.json> --dry-run --json
node career-tools/job-search.mjs --sources <manifesto.json> --allow-network --query "node backend" --limit 10
```

| Flag | Comportamento |
|---|---|
| `--input <arquivo>` | Importa JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML salvo. |
| `--sources <arquivo.json>` | Manifesto de fontes locais e/ou remotas (schema abaixo). |
| `--query`, `--city`, `--state` | Parâmetros públicos da busca; passam pelo gate de privacidade. |
| `--modality` | `remoto`, `hibrido`, `presencial` ou `qualquer` (padrão). |
| `--limit <n>` | Padrão 20, máximo 100. |
| `--max-requests <n>` | Padrão 10, máximo 30 (conta requisições de rede, inclusive redirects ficam dentro de cada requisição). |
| `--out <caminho>` | Grava JSON só em pasta ignorada pelo Git ou temporária; recusa rastreado, `contato.local.json`, `config.local.json`, `career-data/`, `third_party/` e arquivos protegidos. |
| `--dry-run` | Valida flags, manifesto, URLs (sintaxe) e gate de privacidade com zero rede e zero escrita; não grava `--out`. |
| `--allow-network` | Sem esta flag, fontes remotas são ignoradas (`skipped`). |
| `--json` | stdout contém apenas JSON; erros e avisos vão para stderr. |
| `--use-config` | Lê só `cargo_alvo`, `cidade` e `uf` de `config.local.json`; nunca lê contato/PII. Flags da CLI têm prioridade. |

Saída JSON (`schema: "anbu.job-search.v1"`): `approved` e `flagged` separados
para revisão humana, mais `blocked` (falhas de fonte/guard, sem texto bruto) e
`skipped` (fonte remota sem `--allow-network` ou além de `--max-requests`).
`--json` — determinístico na ordem das chaves, ordenação e ids; `fetchedAt` e
`generatedAt` usam o relógio (injetável em testes via `now`).

## Manifesto de fontes

```json
{
  "sources": [
    { "name": "local-json", "type": "local-file", "path": "vagas.json", "format": "auto" },
    { "name": "feed-rss", "type": "rss", "url": "https://vagas.example.test/rss.xml" },
    { "name": "feed-atom", "type": "atom", "url": "https://vagas.example.test/atom.xml" },
    {
      "name": "api-json",
      "type": "json-api",
      "url": "https://vagas.example.test/api/jobs",
      "params": { "keywords": "q", "city": "cidade", "state": "uf", "modality": "modalidade" },
      "mapping": {
        "items": "data.jobs",
        "title": "cargo",
        "company": "empresa.nome",
        "location": "local",
        "modality": "regime",
        "description": "descricao",
        "url": "link",
        "postedAt": "publicado_em",
        "id": "id"
      }
    }
  ]
}
```

- `local-file`: `path` relativo ao manifesto; `format` em `auto|json|jsonl|rss|atom|xml|html`; `mapping` opcional para JSON/JSONL.
- `rss`, `atom`, `json-feed`, `json-api`: exigem `url` `https:` pública; `mapping` restrito a caminhos simples (`a.b.c`) e campos allowlisted, sem `eval`. `params` só aceita as chaves lógicas `keywords`, `city`, `state`, `modality` e nomes `[a-z][a-z0-9_]{0,31}`. `json-api` adiciona os parâmetros por padrão; feeds só os adicionam quando `params` — declarado.
- Chaves desconhecidas (incluindo `headers`, `cookie`, `authorization`) são rejeitadas.

## Privacidade

- Gate antes de montar URL/fetch e antes de qualquer escrita: bloqueia `exit 2`
  com zero rede se `query`, `city`, `state`, URL do manifesto ou URL final contiver
  CPF, CNPJ, e-mail ou telefone brasileiro. A mensagem cita só o campo e o tipo,
  nunca o valor.
- Parâmetros públicos permitidos: apenas os quatro campos lógicos acima.
- Requisições usam `credentials: 'omit'`, `redirect: 'manual'`, sem `Cookie` ou
  `Authorization`; User-Agent fixo `AnbuOps-LocalSearch/0.1 (+local-only)`.
- Entradas `--input`, `--sources` e fontes `local-file` recusam `contato.local.json`,
  `config.local.json`, `secrets.json`, `.env` e qualquer caminho em `career-data/`.

## SSRF e transporte (`job-search-net.mjs`)

- Somente `https:`; rejeita `http:`, `file:`, `ftp:`, `javascript:`, `data:`, credenciais `user:pass@host`, `localhost`, `*.local`, `*.internal` e hosts sem domínio.
- IPv4 literais não públicos: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `224.0.0.0/4`, `240.0.0.0/4`.
- IPv6: `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8` e IPv4-mapeado `::ffff:a.b.c.d` (valida o IPv4 embutido).
- Lookup DNS `lookup(host, { all: true, verbatim: true })`: rejeita se qualquer endereço resolvido não for público.
- Até 3 redirects, revalidando cada `Location` (protocolo, host, DNS/lookup).
- `AbortSignal.timeout(10_000)`; stream com teto real de 2 MiB mesmo sem `Content-Length`; `Content-Type` allowlist (JSON, XML/RSS/Atom, HTML, texto plano).
- Concorrência 1 por host e intervalo mínimo de 500 ms entre inícios no mesmo host; 429/503 falham sem retry.
- `fetchImpl`/`lookupImpl` são hooks internos de JS para testes; não existe flag de CLI para trocá-los.

## Parsing e limites

- XML (RSS/Atom) rejeita `<!DOCTYPE` e `<!ENTITY` e usa varredura manual sem regex ReDoS.
- HTML remove `script`, `style`, `noscript`, `template`, `svg`, comentários e tags; decodifica entidades básicas; remove ANSI, controles, zero-width e bidi overrides/isolates.
- Limites: `title<=200`, `company<=160`, `location<=160`, `sourceUrl<=1024` (remove `utm_*`, `fbclid`, `gclid`, `ref` e fragmento), `descriptionText<=15000`.
- Campos canônicos: `id` (SHA-256 curto), `source`, `sourceUrl`, `fetchedAt`, `postedAt`, `title`, `company`, `location`, `modality`, `descriptionText`, `keywordScore`, `status`, `untrusted: true`, `guard`, `duplicatesMerged`, `sources`.
- Dedupe por `id` (URL canônica ou título/empresa/local); `duplicatesMerged` e `sources` agregam ocorrências. Se qualquer duplicata for sinalizada, o registro mesclado continua `flagged`.

## Integração com posting-guard

`normalizePosting` chama `guardPosting` importado de `posting-guard.mjs` para a
descrição e para os metadados. `guard` guarda os resultados reais
(`integrity`, `verdict`, `description`, `metadata`); a descrição normalizada usa
o texto limpo do guard. Vai para `approved` somente `integrity === 'clean'` sem
`hidden_blocks`; qualquer sinal ou bloco oculto vai para `flagged` (revisão humana). Erro de guard/fonte vai para
`blocked` sem expor o texto bruto. O fluxo obrigatório
`matching -> humanizador -> check-facts -> render-cv-local` continua manual e
não é automatizado nem pulado.

## Testes

```sh
node career-tools/test_job_search.mjs
```

A suíte é 100% offline (fixtures em diretório temporário, `fetchImpl` e
`lookupImpl` injetados, sem rede real) e gera CPF/CNPJ/telefone/e-mail
sintéticos em runtime para não gravar PII no repositório. Cobre importação
local (JSON, JSONL, RSS, Atom, HTML), rejeição de DOCTYPE/ENTITY, sanitização e
teto de descrição, todos os casos SSRF e redirects, transporte mockado
(timeout, stream acima de 2 MiB sem `Content-Length`, Content-Type inválido, 429
sem loop, JSON malformado), gate de privacidade (`exit 2`, zero chamadas),
dedupe entre fontes, `--dry-run`/sem `--allow-network` sem rede ou escrita,
proteção de `--out` e integração real com `posting-guard` (limpa vs suspeita).
