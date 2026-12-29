# Segurança e privacidade

Este documento descreve as proteções pretendidas e seus limites. O Anbu-ops é um conjunto local-first de scripts e instruções para agentes; não é um sandbox, um gerenciador de segredos nem uma garantia de que dados nunca sairão do computador.

## Modelo de dados

- `config.local.json`, `*.local.json` reais e `career-data/` são dados locais e devem permanecer fora do Git.
- `examples/` contém fixtures sintéticas versionadas para demonstração e testes.
- O conteúdo de `career-data/contato.local.json` é lido pelo processo `render-cv-local.mjs` para substituir `{{TELEFONE}}` e `{{EMAIL}}`.
- O renderizador grava em arquivo por padrão. Use `--stdout` somente em uma sessão local controlada: stdout pode ser capturado por terminal, agente, shell, logs ou automação.

## Limites dos agentes

Instruções em `AGENTS.md`, skills e regras de agente orientam o comportamento, mas não são controle de acesso do sistema operacional. `.gitignore` evita que arquivos sejam adicionados acidentalmente ao Git, mas não impede leitura por processos que já tenham permissão no diretório.

Para reduzir o acesso por agentes:

1. Configure as permissões/sandbox do agente para negar leitura de `career-data/**`, `*.local.json`, `config.local.json` e do diretório de saída que contenha o currículo final.
2. Execute o `render-cv-local.mjs` fora do contexto do agente quando o agente não puder ter acesso ao arquivo de contato.
3. Não envie o currículo final com dados pessoais a um agente ou modelo remoto, a menos que aceite o tratamento de dados pelo provedor correspondente.
4. Mantenha o diretório de saída fora de pastas indexadas, sincronizadas ou compartilhadas sem necessidade.

A disponibilidade e a semântica dessas restrições variam entre OpenCode, Claude Code, Codex, Cursor e demais agentes. Não presuma que uma regra de prompt equivale a uma restrição técnica.

## Entrada oculta do setup

Em terminal interativo, telefone e e-mail são lidos sem eco dos caracteres. Em ambiente sem TTY, a coleta é ignorada; não existe fallback para entrada visível. A proteção do terminal não evita captura por keyloggers, software de monitoramento, histórico de terminal externo ou comprometimento do sistema.

Os arquivos de contato são gravados com modo restrito em sistemas POSIX quando suportado. No Windows, as permissões efetivas dependem das ACLs herdadas do diretório e da conta do usuário.

## Rede e escrita local

- O acesso à rede é opt-in com `--allow-network`; as fontes devem usar URLs `https:` públicas, sem credenciais nem hosts `localhost`, `*.localhost`, `*.local` ou `*.internal`. A consulta DNS precisa retornar somente endereços públicos.
- As verificações de SSRF rejeitam faixas IPv4 privadas e IPv6 `::/96` (incluindo `::`, `::1` e endereços IPv4-compatible), NAT64 `64:ff9b::/96` e `64:ff9b:1::/48`, `fc00::/7`, `fe80::/10` e `ff00::/8`; IPv4-mapeado `::ffff:a.b.c.d` só é aceito quando o IPv4 embutido é público.
- Requisições remotas usam `credentials: 'omit'`, redirects manuais (no máximo 3, cada um revalidado), timeout de 10 s, teto de 2 MiB por resposta mesmo sem `Content-Length`, allowlist de `Content-Type`, uma requisição em andamento por host com intervalo mínimo de 500 ms e nenhum retry automático em 429/503.
- XML rejeita `DOCTYPE`/`ENTITY` e `CDATA` ou comentário não fechado. Saída inválida do `posting-guard` ou erro de guard/fonte envia a vaga para `blocked` sem expor o texto bruto (falha fechada; nada é promovido a `approved`).
- O gate de privacidade bloqueia CPF, CNPJ, e-mail e telefone brasileiro em parâmetros e URLs com `exit 2`, sem ecoar os valores. As entradas recusam `contato.local.json`, `config.local.json`, `secrets.json`, `.env` e caminhos em `career-data/`.
- O `--out` recusa arquivos rastreados, `contato.local.json`/`config.local.json`, arquivos protegidos, diretórios, `.git/`, `career-data/`, `third_party/`, caminhos não ignorados, symlinks de arquivo e symlinks de diretório pai que resolvam para destino não permitido; fora do repositório, só diretórios temporários são permitidos. O histórico local recusa caminhos rastreados, arquivos privados/protegidos (`contato.local.json`, `config.local.json`, `secrets.json`, `.env`, `*.local.json`), caminhos não ignorados, diretórios, symlinks (inclusive no caminho pai) e locais fora do repositório que não estejam em diretório temporário; dentro do repositório, `career-data/` é permitido. O histórico guarda apenas metadados (sem descrição, currículo ou PII), com escrita atômica e `0o600` em POSIX; `inscrita` nunca expira, rebaixar exige `--force-status` e `--record-seen` preserva status ativo e `updatedAt` sem renovar o TTL.
- O renderizador grava em arquivo por padrão e injeta o contato apenas na etapa final; `--stdout` é explícito e avisado.

## Scanner anti-vazamento

Execute:

```sh
node career-tools/leak-scan.mjs
node career-tools/leak-scan.mjs --strict
node career-tools/leak-scan.mjs --history
```

O scanner emite apenas caminho relativo, linha, regra e categoria; não deve imprimir o valor capturado. Ele verifica arquivos textuais compartilháveis, detecta arquivos privados presentes no índice do Git (rastreados ou recém-adicionados ao stage) e analisa o conteúdo staged para evitar que uma cópia de trabalho já sanitizada esconda um blob ainda preparado.

`--strict` transforma avisos em falhas. Avisos podem ser falsos positivos e precisam de revisão; não devem ser silenciados com exceções amplas. A allowlist deve ser restrita a arquivo, regra e hash do trecho, com justificativa.

`--history` examina os caminhos alterados nos commits disponíveis localmente. O scanner usa padrões e validações heurísticas; ele não garante detecção de todo segredo, não consulta histórico remoto que não esteja disponível no clone e não substitui ferramentas especializadas. Arquivos binários como PDFs, imagens, arquivos compactados e executáveis não têm seu conteúdo inspecionado. `--history` é opcional e pode sinalizar credenciais antigas que já não estão presentes na versão atual.

Se uma credencial real aparecer no repositório ou no histórico, considere-a comprometida: revogue-a/rotacione-a no provedor antes de avaliar a remoção do histórico. Remover o valor do commit atual não invalida a credencial nem apaga clones, caches ou forks.

## Modelo de ameaças e limitações

- Um agente com acesso amplo ao sistema de arquivos pode ler arquivos locais, independentemente do conteúdo de `.gitignore` ou `AGENTS.md`.
- Um modelo remoto pode receber qualquer conteúdo incluído no prompt ou em arquivos anexados à sessão, conforme o produto e as configurações do provedor.
- O renderizador pode criar um arquivo contendo dados pessoais; proteger esse arquivo e controlar quem o lê é responsabilidade da configuração local.
- O scanner não realiza OCR de imagens/PDFs e não interpreta todos os formatos binários ou codificações.
- A validação sintática de CPF/CNPJ não prova titularidade nem determina se um identificador pertence a uma pessoa real.
- Nenhuma ferramenta heurística elimina a necessidade de revisão humana antes de publicar alterações.

## Antes de publicar

1. Revise `git status --short`.
2. Execute a suíte de testes.
3. Execute `node career-tools/leak-scan.mjs --strict` e revise todos os avisos.
4. Confira `git diff --cached` antes de fazer commit.
5. Faça stage explícito por caminho; evite `git add .` e `git add -A`.
6. Nunca publique credenciais ou arquivos locais.
