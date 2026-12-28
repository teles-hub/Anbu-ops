# OpenCode permissions (optional) / Permissões no OpenCode (opcional)

EN: Optional per-machine policy (V2 schema: `permissions` is an array of `{action, resource, effect}`; the last matching rule wins). Keep it in your global OpenCode config, outside the repository; the project `opencode.json` only declares `"skills": [".opencode/skills"]`.

PT-BR: Política opcional por máquina (schema V2: a última regra que casa vence). Guarde no config global do OpenCode, fora do repositório; o `opencode.json` do projeto só declara as skills.

```jsonc
"permissions": [
  { "action": "read", "resource": "*.local.json", "effect": "deny" },
  { "action": "read", "resource": "AGENTS.md", "effect": "allow" },
  { "action": "read", "resource": "skills/**", "effect": "allow" },
  { "action": "read", "resource": "examples/**", "effect": "allow" },
  { "action": "read", "resource": "*.env", "effect": "deny" },
  { "action": "read", "resource": "*.env.*", "effect": "deny" },
  { "action": "read", "resource": "*.env.example", "effect": "allow" },
  { "action": "shell", "resource": "node career-tools/posting-guard.mjs*", "effect": "allow" },
  { "action": "shell", "resource": "node career-tools/check-facts-ptbr.mjs*", "effect": "allow" },
  { "action": "shell", "resource": "node career-tools/render-cv-local.mjs*", "effect": "allow" },
  { "action": "shell", "resource": "node career-tools/sync-agents.mjs*", "effect": "allow" },
  { "action": "shell", "resource": "node career-tools/leak-scan.mjs*", "effect": "allow" },
  { "action": "shell", "resource": "git push*", "effect": "deny" },
  { "action": "shell", "resource": "rm *", "effect": "deny" },
  { "action": "shell", "resource": "Remove-Item *", "effect": "deny" },
  { "action": "shell", "resource": "del *", "effect": "deny" },
  { "action": "shell", "resource": "rmdir *", "effect": "deny" },
  { "action": "shell", "resource": "rd *", "effect": "deny" }
]
```
