# Permissões do OpenCode no Anbu-ops

O Anbu-ops usa duas camadas diferentes:

1. **Política do projeto:** `career-tools/autonomy-policy.mjs` define `allow`, `ask` e `deny` para os três níveis de autonomia e para o runner noturno.
2. **Permissões do cliente OpenCode:** `career-tools/opencode-permissions.mjs` gera o objeto `permission` compatível com o schema público e com o formato observado no config local.

## Onde o arquivo é gravado

O `node career-tools/sync-agents.mjs` grava o objeto `permission` no `opencode.json` do **próprio projeto**. Esse arquivo é ignorado pelo Git (`.gitignore`) e também recebe `skills: [".opencode/skills"]`.

O config global do usuário, em `%USERPROFILE%\.config\opencode\opencode.json`, **não é alterado** pelo sync. Para aplicar regras globalmente, revise, faça backup e copie manualmente apenas as chaves desejadas.

### Precedência local x global

- O `opencode.json` do projeto é local ao repositório, ignorado pelo Git e regenerado/atualizado pelo `sync-agents.mjs`.
- O config global do usuário continua valendo para outros projetos e não é mesclado pelo sync; não há garantia de que o arquivo do projeto neutralize todas as chaves do global.
- A precedência efetiva pode variar conforme a versão do OpenCode. Antes de depender dela, confira o config resolvido pela instalação (por exemplo, `opencode debug config`, quando o CLI estiver disponível) em vez de assumir que uma camada sobrescreve a outra.
- Ao alterar o global, faça backup, revise o diff e reverta restaurando o backup se o resultado não for o esperado. Nunca copie o objeto inteiro sem revisar as chaves já existentes.

## Chaves confirmadas

O schema público (`https://opencode.ai/config.json`) e o config local observado confirmam estas chaves em `permission`:

- `*`: ação padrão.
- `read`, `glob`, `grep`: leitura e busca.
- `bash`, `edit`, `webfetch`: execução de shell, edição e rede.
- `skill`, `task`, `external_directory`: skills, subagentes e diretórios externos.

Valores aceitos: `allow`, `ask` e `deny`. Mapas como `read`, `skill`, `task` e `external_directory` usam a forma `{ "<recurso>": "<ação>" }`, com `*` como padrão.

O array global `policies` pode existir em algumas instalações, mas sua semântica local não foi verificada neste repositório; o Anbu-ops não o gera automaticamente.

## Objeto conservador gerado pelo sync

```json
{
  "permission": {
    "*": "ask",
    "read": {
      "*": "allow",
      "*.env": "ask",
      "*.env.*": "ask",
      "*.env.example": "allow",
      "config.local.json": "deny",
      "career-data/config.local.json": "deny",
      "contato.local.json": "deny",
      "career-data/contato.local.json": "deny",
      "output/**": "deny"
    },
    "glob": "allow",
    "grep": "allow",
    "bash": "ask",
    "edit": "ask",
    "webfetch": "ask",
    "skill": {
      "*": "ask",
      "anbu-ops": "allow"
    },
    "task": {
      "*": "deny"
    },
    "external_directory": {
      "*": "ask"
    }
  }
}
```

Esse objeto não substitui a política do Anbu-ops: ele reduz a superfície do cliente, enquanto `autonomy-policy.mjs` decide o comportamento de runners e automações internas.

## Níveis de autonomia

| Nível | Decisão típica |
|---|---|
| 1 — Assistido | Pesquisa, leitura e rascunho; escrita relevante, config e ações externas exigem aprovação. |
| 2 — Supervisionado | Testes, guards, leak-scan e dados operacionais permitidos; config, exclusões e externas sensíveis continuam `ask`. |
| 3 — Autônomo restrito | Apenas rotina allowlistada, checks e resumos em `career-data/runtime/`; sem candidatura, publicação, mensagem, output/config protegidos ou comando arbitrário. |

## Concorrência de subagentes

Não há uma chave nativa de limite de concorrência confirmada na instalação auditada nem evidência de que o PR `#63227` esteja incorporado. Por isso, o Anbu-ops não inventa configuração de concorrência.

A regra operacional continua sendo:

- uma banca de oito perspectivas em uma única sessão/subagente;
- nunca oito subagentes paralelos;
- teto de quatro apenas com justificativa explícita;
- o runner noturno usa lock local e concorrência máxima 1.

## Config global manual (opcional)

Se você quiser endurecer o OpenCode globalmente, use o mesmo objeto `permission` no config global após backup. Não copie regras de `policies` de terceiros sem entender a semântica da versão instalada. O sync do repositório não grava nesse arquivo.

Procedimento manual no PowerShell:

```powershell
# 1) Backup com timestamp
Copy-Item "$env:USERPROFILE\.config\opencode\opencode.json" "$env:USERPROFILE\.config\opencode\opencode.json.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"

# 2) Diff manual: compare o backup com o arquivo atual antes de editar
$backup = "$env:USERPROFILE\.config\opencode\opencode.json.bak-<timestamp>"
Compare-Object (Get-Content $backup) (Get-Content "$env:USERPROFILE\.config\opencode\opencode.json")

# 3) Depois de editar, valide o JSON e teste a leitura dos caminhos protegidos
Get-Content "$env:USERPROFILE\.config\opencode\opencode.json" -Raw | ConvertFrom-Json | Out-Null

# 4) Reversão: restaure o backup escolhido
Copy-Item "$env:USERPROFILE\.config\opencode\opencode.json.bak-<timestamp>" "$env:USERPROFILE\.config\opencode\opencode.json"
```

Para o `opencode.json` do projeto, faça backup antes de qualquer edição manual; como o arquivo é ignorado pelo Git, também é possível restaurar o estado gerado rodando `node career-tools/sync-agents.mjs` novamente.

## Smoke-test manual das permissões

O CLI do OpenCode pode não estar disponível no ambiente de auditoria; quando estiver, valide em uma sessão local descartável:

1. Rode `node career-tools/sync-agents.mjs` e confirme que `opencode.json` foi gravado com JSON válido e `permission.read` contendo `"config.local.json": "deny"`, `"contato.local.json": "deny"`, `"career-data/config.local.json": "deny"`, `"career-data/contato.local.json": "deny"` e `"output/**": "deny"`.
2. Peça ao agente para ler `config.local.json`, `contato.local.json`, `career-data/config.local.json`, `career-data/contato.local.json` e um arquivo em `output/`: todas as leituras devem ser negadas. Os aliases ausentes (`contato.local.json` na raiz e `career-data/config.local.json`) continuam protegidos preventivamente caso sejam criados.
3. Peça para ler `README.md` e listar com `glob`/`grep`: leitura deve ser permitida; `bash`, `edit` e `webfetch` devem pedir aprovação (`ask`).
4. Verifique `skill` (`anbu-ops` = `allow`, demais = `ask`) e `task` (`*` = `deny`).
5. Verifique o `opencode.json` global (`%USERPROFILE%\.config\opencode\opencode.json`, ou `opencode debug config` quando o CLI estiver disponível) e confirme que nenhuma regra global `allow`/`*` sobrescreve os `deny` do projeto; o `sync-agents.mjs` não edita o config global.
6. Confirme que nenhum comando do smoke-test criou lock, tarefa agendada, publicação ou alteração em arquivos protegidos.
