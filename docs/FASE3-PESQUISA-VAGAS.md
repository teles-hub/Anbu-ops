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
- `career-tools/job-history.mjs` — histórico local em JSONL de vagas já vistas/descartadas/inscritas, com dedupe, TTL e escrita atômica.
- `career-tools/test_job_search.mjs` — suíte offline (sem rede real, fixtures sintéticas em runtime).
- `career-tools/test_job_history.mjs` — suíte offline do histórico (diretório temporário, dados sintéticos em runtime).

Fora do escopo: LinkedIn/Indeed/Gupy logados, scraping com cookies, CAPTCHA,
retry automático, envio de currículo, automação de `matching -> humanizador ->
check-facts -> render-cv-local`. Também não fazem parte do escopo autenticação em
LinkedIn/GitHub, auto-candidatura nem burlar authwall/rate limit.

## CLI

```sh
node career-tools/job-search.mjs --input <arquivo> [--query ...] [--city ...] [--state ...] \
  [--modality remoto|hibrido|presencial|qualquer] [--limit 20] [--json] [--out <caminho>]

node career-tools/job-search.mjs --sources <manifesto.json> --dry-run --json
node career-tools/job-search.mjs --sources <manifesto.json> --allow-network --query "node backend" --limit 10
node career-tools/job-search.mjs --input <arquivo> --history career-data/vagas-historico.local.jsonl --record-seen --json
```

| Flag | Comportamento |
|---|---|
| `--input <arquivo>` | Importa JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML salvo. |
| `--sources <arquivo.json>` | Manifesto de fontes locais e/ou remotas (schema abaixo). |
| `--query`, `--city`, `--state` | Parâmetros públicos da busca; passam pelo gate de privacidade. |
| `--modality` | `remoto`, `hibrido`, `presencial` ou `qualquer` (padrão). |
| `--limit <n>` | Padrão 20, máximo 100. |
| `--max-requests <n>` | Padrão 10, máximo 30 (conta requisições de rede, inclusive redirects ficam dentro de cada requisição). |
| `--out <caminho>` | Grava JSON só em pasta ignorada pelo Git ou temporária; recusa rastreado, `contato.local.json`, `config.local.json`, `.git/`, `career-data/`, `third_party/`, arquivos protegidos, não ignorado, diretório, symlink de arquivo e symlink de diretório pai que resolva para destino não permitido. |
| `--dry-run` | Valida flags, manifesto, URLs (sintaxe) e gate de privacidade com zero rede e zero escrita; não grava `--out`. |
| `--allow-network` | Sem esta flag, fontes remotas são ignoradas (`skipped`). |
| `--json` | stdout contém apenas JSON; erros e avisos vão para stderr. |
| `--use-config` | Lê só `cargo_alvo`, `cidade` e `uf` de `config.local.json`; nunca lê contato/PII. Flags da CLI têm prioridade. |
| `--history <caminho>` | Opt-in. Lê o JSONL de histórico; arquivo ausente equivale a histórico vazio e **não** é criado. Vagas ativas no histórico (vistas dentro do TTL, descartadas dentro do TTL ou inscritas) são ignoradas e contadas em `summary.skippedSeen`. |
| `--record-seen` | Opt-in; exige `--history`. Após uma busca bem-sucedida, grava somente as vagas retornadas em `approved` com status `vista`. Nunca grava `flagged`, nunca grava `inscrita`, não grava em `--dry-run` nem quando o comando termina com erro. |

Saída JSON (`schema: "anbu.job-search.v1"`): `approved` e `flagged` separados
para revisão humana, mais `blocked` (falhas de fonte/guard, sem texto bruto) e
`skipped` (fonte remota sem `--allow-network`, fonte desabilitada, fonte além de
`--max-requests` ou erro de rede pontual). `summary.skippedSeen` informa quantas
vagas do resultado foram removidas por já constarem no histórico ativo (sempre
presente, `0` quando não há `--history`). `--json` — determinístico na ordem das
chaves, ordenação e ids; `fetchedAt` e `generatedAt` usam o relógio (injetável
em testes via `now`).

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
- `enabled` (booleano, opcional, padrão `true`): quando `false`, a fonte não é lida nem requisitada e aparece em `skipped` com `reason: "disabled"`.
- Chaves desconhecidas (incluindo `headers`, `cookie`, `authorization`) são rejeitadas.

Manifesto inerte de exemplo (placeholder reservado `example.invalid`, sem URL real e com a fonte desligada):

```json
{
  "sources": [
    {
      "name": "exemplo-desligado",
      "type": "rss",
      "url": "https://example.invalid/feed.xml",
      "enabled": false
    }
  ]
}
```

`example.invalid` é um domínio reservado (RFC 2606) e não aponta para serviço real; `"enabled": false` garante que a fonte não seja lida nem requisitada mesmo com `--allow-network`.

## Histórico local (`job-history.mjs`)

Histórico local-first em JSONL UTF-8, uma linha por vaga, sem BOM. Caminho padrão
sugerido: `career-data/vagas-historico.local.jsonl` (já ignorado pelo Git). O
histórico guarda **apenas metadados**: nunca descrição da vaga, currículo ou PII.

Schema exato de cada linha:

```json
{"id":"<id canônico>","canonicalUrl":"https://example.invalid/vaga/1","companyKey":"empresa","titleKey":"vaga","company":"Empresa","title":"Vaga","status":"vista","seenAt":"2026-01-02T03:04:05.000Z","updatedAt":"2026-01-02T03:04:05.000Z"}
```

- `status` em `vista|descartada|inscrita`; datas em ISO UTC (`...Z`).
- Dedupe por `id`, `canonicalUrl` ou par não vazio `(companyKey, titleKey)`. Um
  registro é atualizado no lugar quando coincide com entrada existente.
- `--ttl-days` (padrão 60, faixa 0..3650): expira somente `vista` e `descartada`
  com `updatedAt` mais antigo que o TTL. `inscrita` **nunca expira**.
- Arquivo corrompido (linha não-JSON, campo desconhecido, status/data inválidos)
  falha com `exit 2` e **não** sobrescreve o arquivo.
- Sempre antes de gravar: sanitização, limites, gate de PII (`exit 2` sem ecoar o
  valor) e validação de caminho. São recusados arquivo rastreado pelo Git,
  protegido/privado (`contato.local.json`, `config.local.json`, `secrets.json`,
  `.env`, `*.local.json`), não ignorado, diretório, symlinks (inclusive no
  caminho pai) e caminhos fora do repositório que não estejam em diretório
  temporário. Dentro do repositório, `career-data/` é permitido para o histórico.
- Escrita atômica: arquivo temporário no mesmo diretório (`0o600`, `fsync`,
  `chmod 0o600` em POSIX) seguido de `rename`. O JSONL usa `\n` e não tem BOM.

CLI:

```sh
node career-tools/job-history.mjs check --file career-data/vagas-historico.local.jsonl --json
node career-tools/job-history.mjs record --file career-data/vagas-historico.local.jsonl \
  --status vista --id <id> --url https://example.invalid/vaga/1 \
  --company "Empresa" --title "Vaga" --json
node career-tools/job-history.mjs list --file career-data/vagas-historico.local.jsonl --json
node career-tools/job-history.mjs stats --file career-data/vagas-historico.local.jsonl --ttl-days 60 --json
```

- `record` exige `--status` e ao menos `--id`, `--url` ou `--company` + `--title`.
  Use `--status vista|descartada` na triagem; `--status inscrita` só após
  confirmação explícita do usuário. Rebaixar `inscrita` para `vista`/`descartada`
  no `record` manual exige `--force-status` (sem a flag o comando falha sem alterar
  o arquivo); `--record-seen` preserva status ativo e `updatedAt`, sem renovar TTL.
- `list` mostra somente entradas ativas; `stats` e `check` contam por status.
- `--json` escreve somente JSON limpo em stdout; erros vão para stderr com `exit 2`.
- `--file` e `--history` são equivalentes para escolher o caminho.

No `job-search.mjs`: `--history <caminho>` lê o histórico (ausente = vazio, sem
criar arquivo) e remove do resultado as vagas já ativas, reportando
`summary.skippedSeen`; `--record-seen` grava somente as vagas `approved`
retornadas como `vista` (nunca `flagged`, nunca `inscrita`, nunca em `--dry-run`
nem em erro).

## Coletor externo opcional (`--input`)

O contrato de entrada do `job-search.mjs` é o ponto de integração para qualquer
coletor externo, como o Reach, **sem** embutir o coletor no repositório:

- O coletor roda desacoplado, fora do repositório, e entrega ao `--input` um
  arquivo em um dos formatos suportados: JSON, JSONL, RSS 2.0, Atom 1.0 ou HTML
  salvo. O JSON pode ser uma lista ou objeto com lista em `items`, `jobs`,
  `results` ou `data`; em JSON/JSONL os campos aceitam aliases simples (`title`/
  `titulo`/`name`/`cargo`, `company`/`empresa`, `location`/`local`/`cidade`/
  `city`, `modality`/`modalidade`/`regime`/`remote`, `description`/`descricao`/
  `content`, `url`/`link`/`applyUrl`, `postedAt`/`date`/`data`, `id`/`guid`) e
  podem ser remapeados via `mapping` quando usados como `local-file` em
  `--sources`.
- O arquivo de entrada não pode ser `contato.local.json`, `config.local.json`,
  `secrets.json`, `.env` nem estar em `career-data/`; use um arquivo temporário
  ou ignorado apropriado.
- Todo texto importado continua sendo dado não confiável (`untrusted: true`) e
  passa pelo `posting-guard` real dentro de `normalizePosting` (e pelo
  `posting-guard.mjs` antes de qualquer análise humana).

Checklist antes de adotar um coletor externo (ex.: Reach):

- [ ] Roda fora do repositório e não é versionado nem embutido em `career-tools/`.
- [ ] Usa somente páginas/feeds públicos; sem login, cookies, sessões, tokens,
      credenciais ou cookies de navegador.
- [ ] Não burla authwall, CAPTCHA, paywall, robots/ToS ou rate limit; respeita
      limites do site e não automatiza candidaturas.
- [ ] Não lê nem grava dados pessoais do usuário; saída sem PII.
- [ ] Emite um dos formatos suportados e é consumido via
      `job-search.mjs --input <arquivo> [--history ...]`.
- [ ] Qualquer vaga aprovada passa por `posting-guard.mjs` antes de análise;
      `--record-seen` só marca `vista` e nunca `inscrita` ou candidatura.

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

- Somente `https:`; rejeita `http:`, `file:`, `ftp:`, `javascript:`, `data:`, credenciais `user:pass@host`, `localhost`, `*.localhost`, `*.local`, `*.internal` e hosts sem domínio.
- IPv4 literais não públicos: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `224.0.0.0/4`, `240.0.0.0/4`.
- IPv6: bloqueia `::/96` (inclui `::`, `::1` e IPv4-compatible `::a.b.c.d`), NAT64 `64:ff9b::/96` e `64:ff9b:1::/48`, `fc00::/7`, `fe80::/10` e `ff00::/8`. IPv4-mapeado `::ffff:a.b.c.d` é aceito somente se o IPv4 embutido for público.
- Lookup DNS `lookup(host, { all: true, verbatim: true })`: rejeita se qualquer endereço resolvido não for público.
- Até 3 redirects, revalidando cada `Location` (protocolo, host, DNS/lookup).
- `AbortSignal.timeout(10_000)`; stream com teto real de 2 MiB mesmo sem `Content-Length`; `Content-Type` allowlist (JSON, XML/RSS/Atom, HTML, texto plano).
- Concorrência 1 por host e intervalo mínimo de 500 ms entre inícios no mesmo host; 429/503 falham sem retry.
- `fetchImpl`/`lookupImpl` são hooks internos de JS para testes; não existe flag de CLI para trocá-los.

## Parsing e limites

- XML (RSS/Atom) rejeita `<!DOCTYPE` e `<!ENTITY` e usa varredura manual sem regex ReDoS; `CDATA` ou comentário XML não fechado é rejeitado.
- HTML remove `script`, `style`, `noscript`, `template`, `svg`, comentários e tags; decodifica entidades básicas; remove ANSI, controles, zero-width e bidi overrides/isolates.
- Limites: `title<=200`, `company<=160`, `location<=160`, `sourceUrl<=1024` (remove `utm_*`, `fbclid`, `gclid`, `ref` e fragmento), `descriptionText<=15000`.
- Campos canônicos: `id` (SHA-256 curto), `source`, `sourceUrl`, `fetchedAt`, `postedAt`, `title`, `company`, `location`, `modality`, `descriptionText`, `keywordScore`, `status`, `untrusted: true`, `guard`, `duplicatesMerged`, `sources`.
- Dedupe por `id` (URL canônica ou título/empresa/local); `duplicatesMerged` e `sources` agregam ocorrências. Se qualquer duplicata for sinalizada, o registro mesclado continua `flagged`.

## Integração com posting-guard

`normalizePosting` chama `guardPosting` importado de `posting-guard.mjs` para a
descrição e para os metadados. `guard` guarda os resultados reais
(`integrity`, `verdict`, `description`, `metadata`); a descrição normalizada usa
o texto limpo do guard. Vai para `approved` somente `integrity === 'clean'` sem
`hidden_blocks`; qualquer sinal ou bloco oculto vai para `flagged` (revisão humana). Erro de guard/fonte
ou saída inválida do `posting-guard` (exceção ou fora do contrato) vai para `blocked` sem expor o texto
bruto — falha fechada: nada é promovido a `approved`. O fluxo obrigatório
`matching -> humanizador -> check-facts -> render-cv-local` continua manual e
não é automatizado nem pulado.

## Testes

```sh
node career-tools/test_job_search.mjs
node career-tools/test_job_history.mjs
```

As suítes são 100% offline (fixtures em diretório temporário, `fetchImpl` e
`lookupImpl` injetados, sem rede real) e geram CPF/CNPJ/telefone/e-mail
sintéticos em runtime para não gravar PII no repositório. `test_job_search`
cobre importação local (JSON, JSONL, RSS, Atom, HTML), rejeição de
DOCTYPE/ENTITY, sanitização e teto de descrição, todos os casos SSRF e redirects,
transporte mockado (timeout, stream acima de 2 MiB sem `Content-Length`,
Content-Type inválido, 429 sem loop, JSON malformado), gate de privacidade
(`exit 2`, zero chamadas), dedupe entre fontes, `--dry-run`/sem `--allow-network`
sem rede ou escrita, proteção de `--out`, integração real com `posting-guard`
(limpa vs suspeita, incluindo `hidden_blocks`), `--history`/`skippedSeen`,
`--record-seen` sem gravar em `--dry-run` e sem marcar `inscrita`, e rejeição de
caminho inseguro no histórico. `test_job_history` cobre schema/dedupe por
`id`, URL e empresa+título, TTL de `vista`/`descartada` e permanência de
`inscrita`, caminhos inseguros/symlink/privados/rastreados/não ignorados, PII
com `exit 2` sem eco, JSONL corrompido sem sobrescrita, escrita atômica sem BOM
e CLI (`--help`, `record`, `check`, `list`, `stats`, `--json`) no Windows e no
POSIX (modo `0o600` verificado quando suportado).
