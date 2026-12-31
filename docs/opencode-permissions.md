# Permissões do OpenCode no Anbu-ops

O Anbu-ops usa duas camadas diferentes:

1. **Política do projeto:** `career-tools/autonomy-policy.mjs` define `allow`, `ask` e `deny` para os três níveis de autonomia e para o runner noturno.
2. **Permissões do cliente OpenCode:** `career-tools/opencode-permissions.mjs` gera o objeto `permission` compatível com o schema público e com o formato observado no config local.

## Onde o arquivo é gravado

O `node career-tools/sync-agents.mjs` grava o objeto `permission` no `opencode.json` do **próprio projeto**. Esse arquivo é ignorado pelo Git (`.gitignore`) e também recebe `skills: [".opencode/skills"]`.

O config global do usuário, em `%USERPROFILE%\.config\opencode\opencode.json`, **não é alterado** pelo sync. Para aplicar regras globalmente, revise, faça backup e copie manualmente apenas as chaves desejadas.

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
      "career-data/config.local.json": "deny",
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
