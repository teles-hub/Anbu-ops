# Changelog

Todas as mudanças relevantes do Anbu-ops são registradas aqui. O formato segue datas de release e agrupa Added, Changed, Fixed e Known Issues.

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
