# Changelog

Todas as mudanças relevantes do Anbu-ops são registradas aqui. O formato segue datas de release e agrupa Added, Changed, Fixed e Known Issues.

## [1.3.1] - 2027-01-01

### Changed

- Testes: placeholders em fixtures (`test_check_facts_ptbr.mjs`, `test_setup.mjs` e `examples/career-data/contato.local.json`) substituídos por valores sintéticos, mantendo os mesmos formatos de padrão (semver, CEP mascarado, `mmm/aaaa`, telefone).
- Código: documentação leve de navegação nos arquivos próprios de `career-tools/` — cabeçalho de 3 linhas (o que faz, entrada, saída) e comentários curtos em constantes, fluxos, regex e flags.
- Código: marca autoral literal `CT/GX` restrita a arquivos e trechos comprovadamente próprios; `third_party/` e arquivos adaptados de terceiros permanecem intocados.
- Sem mudança de lógica, assinaturas, regex de produção, exit codes, contrato `--json` ou CLI.

## [1.3.0] - 2026-12-31

### Added

- `test_li_skills.mjs`: regressões do `hashtag-wall` (`slop.json` structures) em execução real — 7 hashtags não formam muro, 8 formam e o caso realista com acentos e vírgulas também conta; preservação de URLs `http`/`https` pelo `humanize.py` durante a reescrita; modo before/after (2 arquivos) do `detect.py` com lista JSON, vereditos e delta.
- `test_linkedin_draft.mjs`: bordas sem teste anterior — `title` vazio, label acima de 80 caracteres, template sem `{{CARDS}}`, `--template` custom válida com marcadores substituídos e `-o` sem valor.

### Fixed

- `skills/li-human/slop.json`: o regex do `hashtag-wall` passou a aceitar vírgula além de espaço entre hashtags; antes, um muro de 8+ hashtags separadas por vírgula não era sinalizado (falso negativo confirmado em execução real pelo novo teste).

### Changed

- `README.md`: o item `v1.3` do roadmap descreve o estado real do módulo visual LinkedIn (cobertura de testes do `linkedin-draft`/`li-human`/`hashtag-wall` com inspeção final manual guiada por `templates/linkedin-playbook.md`); `v1.4` continua explicitamente não implementada.

## [1.2.0] - 2026-12-31

### Added

- `autonomy-policy.mjs`: política determinística de três níveis (Assistido, Supervisionado e Autônomo restrito) com decisões `allow`/`ask`/`deny`, bloqueios de PII/segredos, ações externas, comandos destrutivos e tarefas noturnas allowlistadas.
- `opencode-permissions.mjs`: schema conservador de permissões do OpenCode, merge profundo seguro e parser com erro explícito para JSON inválido.
- `sync-agents.mjs`: passa a gerir o objeto `permission` no `opencode.json` ignorado do projeto, sem alterar o config global do usuário.
- Testes para a política de autonomia e para o merge/parser de permissões.
- `nightly-run.mjs`: runner noturno local restrito ao Nível 3, com allowlist de tarefas, dry-run padrão, lock atômico/PID stale, timeouts por tarefa/global, cancelamento de filho, logs JSONL, resumos JSON/Markdown sem PII e `--print-schedule` sem registro no Agendador.
- Testes dedicados do runner para tarefa fora da allowlist, lock ativo/stale, timeout, cancelamento, erro, dry-run, triagem local e schedule.

### Changed

- `AGENTS.md` documenta os três níveis, os bloqueios absolutos, o escopo das permissões OpenCode, a ausência de limite nativo de concorrência verificado e o contrato do runner noturno.
- A CI passa a incluir `test_nightly_run.mjs`, totalizando 16 suítes por sistema operacional; no release a matriz Ubuntu + Windows (Node 22/Python 3.12) ficou verde em 32/32 checagens.

### Fixed

- Auditoria v1.2: política de autonomia normaliza caminhos relativos/absolutos/UNC/`file://` e bloqueia metacaracteres de shell; permissões OpenCode negam `config.local.json` e `contato.local.json` da raiz; `nightly-run.mjs` ganhou retry/limpeza em escrita atômica, lock com idade/retry, término de árvore de processo no Windows, falha para achados fora de `third_party/`, filtro de arquivos sensíveis na triagem, validação numérica de flags e prontidão de chaves sem valores; exemplos/docs alinhados à raiz.
- `leak-scan --file`: o rótulo relativo trata caminho absoluto entre drives no Windows como fora do repositório e usa o nome base; regressão determinística com `path.win32`.
- `pdf-cv`: descoberta de Chromium/Chrome em Linux/POSIX e macOS; saída HTML em volume diferente copia as fontes `.woff2` referenciadas para um diretório `fonts/` relativo; fixture de overflow do cenário 16 estabilizada para métricas de fonte FreeType/DirectWrite.
- `nightly-run --print-schedule`: a verificação de diretório home normaliza separadores e rejeita caminho absoluto, `..` e `../` entre drives; o token `<repo>` fora do perfil e as aspas escapadas do comando passam a ter teste determinístico nos dois branches.

### Known Issues

- O limite nativo de concorrência de subagentes do OpenCode e o PR `#63227` permanecem não verificados nesta instalação; a garantia de execução única é procedural e, no runner noturno, por lock local.
- O registro real no Agendador do Windows continua fora do escopo automático; o runner só simula ou imprime o schedule até opt-in explícito.
- `public-research-triage` é uma triagem local de entradas públicas já salvas; não faz busca em rede, fetch automático, candidatura ou contato.
- O smoke-test manual das permissões no OpenCode Desktop permanece PENDENTE; a CI valida scripts, permissões geradas e compatibilidade Node/Python, mas não a UI/CLI real do OpenCode.

## [1.1.0] - 2026-12-31

### Added

- `job-history.mjs`: campo opcional `motivo` para descarte, com flags `--motivo` e `--reason`, sanitização, merge, PII gate e testes.
- `leak-scan.mjs --file <arquivo>`: varredura de arquivo único, sem walk/histórico nesse modo; ajuda documenta o custo do `--history` completo e o uso de `--history-range`.
- `commute-class.mjs`: suporte opcional a `trajeto.horarios.aula_termina`, `trajeto.horarios.deslocamento_min` e `trajeto.horarios.saida_origem`; extrai janelas em `08h às 12h` e `13:30-19:30`, identifica turno público (`manhã`/`tarde`/`noite`) e emite alertas conservadores de sobreposição, margem curta e chegada estimada. O cálculo não inclui rota/trânsito real.
- `commute-class.mjs`: fallback de bairro mesmo quando o prefixo do CEP é desconhecido, com selo `estimado_por_bairro`; extração de CEP em JSON-LD restrita a `JobPosting` (incluindo `@graph` e arrays), ignorando `Organization` e outros nós.
- `setup.mjs`: merge por padrão do `config.local.json`, preservando chaves extras e fazendo merge profundo seguro de `trajeto.horarios`; flag `--reset-config`/`--reset` para substituição completa.
- `run-python.mjs`: parser seguro de comando Python sem shell, suportando `py -3`, aspas e caminhos com espaço.
- `pdf-cv.mjs`: `findPypdfPython()` passa a ler `config.python` após `ANBU_PYTHON`, inclui fallback `py -3` no Windows e o modo texto imprime `MediaBox` quando a verificação com `pypdf` está ativa.
- `job-search-parse.mjs`: helper `isSameOrSubdomain()` para comparação de hostname exato ou subdomínio, com testes para falso positivo de domínios parecidos, userinfo, porta e ponto final.
- `linkedin-draft.mjs`: `normalizeCardLabel()` remove numeração redundante de cards (`1.`, `Card 2:`, etc.) sem apagar números relevantes como `10 dicas`, `1.5GB`, `2ª etapa` ou `3x por semana`.
- `skills/verificacao-vaga.md`: fluxo documentado para entrada manual de texto/HTML público em `career-data/vagas-manuais/`.
- CI: instala `pypdf` e passa a executar as 13 suítes locais, incluindo `test_finalize_cv.mjs`, `test_linkedin_draft.mjs` e `test_pdf_cv.mjs`.

### Changed

- A banca de oito avaliadores passa a ser explicitamente executada como oito perspectivas em uma única sessão/subagente, sem oito execuções paralelas; teto de quatro só com justificativa.
- A ordem documentada para currículo/PDF passa a ser humanização → banca → `check-facts-ptbr.mjs` → `detect.py` → PDF, com nova humanização se a banca editar a prosa.
- As regras de busca incluem circuit breaker para 402/cota/auth/rate limit, proibição de chamadas paralelas aos provedores e pré-filtro de cidade/UF/modalidade antes de baixar páginas completas.
- As regras anti-bot de LinkedIn/CIEE/Nube passam a proibir explicitamente spoof de User-Agent, Googlebot falso, bypass de desafio, endpoints internos e uso de cookies/sessão.
- O `slop.json` passa a tratar paredão de hashtags a partir de 8 tags; o padrão editorial do LinkedIn permanece 6–7.
- README atualizado para a release `1.1.0`, com configuração de horários do commute, resolução Python, HARD STOP, CI completo e limitações remanescentes.

### Fixed

- Prefixo de CEP desconhecido não impede mais o fallback para bairro cadastrado; quando o bairro bate, a classificação usa a tabela local com selo `estimado_por_bairro` e alerta de CEP fora da tabela.
- JSON-LD de `Organization` deixa de ser aceito como fonte de CEP de vaga.
- Reexecução do `setup.mjs` deixa de remover chaves manuais por padrão; o merge de horários é protegido contra chaves perigosas de protótipo.
- O verificador de PDF passa a reconhecer o Python configurado em `config.local.json`, incluindo `py -3` no Windows, e a saída textual mostra o MediaBox medido.
- Labels de cards do LinkedIn não duplicam mais a numeração já renderizada pelo `<span class="slot">`.

### Known Issues

- A banca continua sendo um protocolo manual do agente, sem comando autônomo no CLI.
- LinkedIn, CIEE e Nube podem exigir login/anti-bot; a coleta automática é interrompida e a entrada manual pública é o fallback suportado.
- O circuit breaker de busca é uma regra operacional do agente, não um estado compartilhado por código.
- O commute não calcula tempo real de porta a porta; os alertas de horário dependem de configuração opcional e do horário/turno publicado na vaga.
- O leak-scan não inspeciona binários/PDFs e o histórico completo pode ser lento; prefira `--history-range` em releases.

## 1.0.0 - 2026-12-30

### Added

- `commute-class.mjs --in`: leitura de texto público local para extrair CEP de JSON-LD, rótulo `CEP:` ou CEP hifenado isolado, com selos `cep_exato_vaga`, `cep_prefixo`, `estimado_por_bairro`, `remoto` e `indeterminado`.
- `leak-scan.mjs --history-range <intervalo>`: varredura histórica limitada a um intervalo Git, com dedupe por arquivo, regra e hash do valor para reduzir repetições entre commits.
- `pdf-cv.mjs`: trava de tamanho de página A4/MediaBox na verificação com `pypdf`, função `inspectPdfPageSize` e injeção de `@page { size: A4; }` nos templates HTML alternativos.
- Testes automatizados para CEP/bairro, intervalo/dedupe histórico e tamanho de página.
- `CHANGELOG.md` e documentação de release com requisitos Python/PDF, `ANBU_PYTHON`, CI e limitações conhecidas.

### Changed

- `README.md` atualizado para a release `1.0.0`, com status estável, requisitos reais, nota sobre portais com login/anti-bot, CI de 10 suítes e backlog `v1.1`.
- Alertas de CEP ambíguo/ausente no `commute-class.mjs` agora incluem a origem da extração e não poluem o resultado remoto com alerta de CEP ausente.
- A validação local completa passa a ser documentada como 13 suítes; o CI continua executando um subconjunto sem instalar `pypdf`.

### Fixed

- Corrigido o erro do `commute-class.mjs` quando um bairro era informado mas não existia na tabela e o CEP estava ausente; agora o resultado é seguro (`amarelo`/`indeterminado`) em vez de quebrar.
- A validação de CEP agora ocorre antes do retorno remoto; datas, telefones e sequências longas não são mais interpretados como CEP.
- Templates PDF alternativos passam a declarar A4 no CSS injetado, e a verificação falha quando o MediaBox não corresponde a A4.
- A varredura histórica do leak-scan deixa de repetir o mesmo achado em múltiplos commits do mesmo arquivo/valor.

### Known Issues

- `pdf-cv.mjs` não lê `python` do `config.local.json`; use `ANBU_PYTHON`, `python` ou `python3` com `pypdf`. `run-python.mjs` aceita caminho absoluto em `config.python`, mas não divide `py -3`.
- `setup.mjs` grava config novo sem merge; faça backup antes de reexecutá-lo sobre chaves manuais.
- `commute-class.mjs` não modela horário de aula/saída; prefixo desconhecido pode sobrepor bairro conhecido com resultado amarelo seguro, e CEP de JSON-LD não valida `@type`.
- `leak-scan.mjs` só aceita diretório em `--root`; o histórico completo pode ser lento, e a varredura não inspeciona binários/PDFs.
- `job-history.mjs` não tem campo dedicado para motivo de descarte.
- A banca de 8 avaliadores é um protocolo manual do agente, sem comando autônomo.
- LinkedIn, CIEE e Nube podem exigir login/anti-bot; não há bypass. Use texto/HTML público salvo manualmente.
