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

## Scanner anti-vazamento

Execute:

```sh
node career-tools/leak-scan.mjs
node career-tools/leak-scan.mjs --strict
node career-tools/leak-scan.mjs --history
```

O scanner emite apenas caminho relativo, linha, regra e categoria; não deve imprimir o valor capturado. Ele verifica arquivos textuais compartilháveis, detecta arquivos privados presentes no índice do Git (rastreados ou recém-adicionados ao stage) e analisa o conteúdo staged para evitar que uma cópia de trabalho já sanitizada esconda um blob ainda preparado.

`--strict` transforma avisos em falhas. Avisos podem ser falsos positivos e precisam de revisão; não devem ser silenciados com exceções amplas. A allowlist deve ser restrita a arquivo, regra e hash do trecho, com justificativa.

`--history` examina os caminhos alterados nos commits disponíveis localmente. O scanner usa padrões e validações heurísticas; ele não garante detecção de todo segredo, não consulta histórico remoto que não esteja disponível no clone e não substitui ferramentas especializadas. Arquivos binários como PDFs, imagens, arquivos compactados e executáveis não têm seu conteúdo inspecionado.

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
