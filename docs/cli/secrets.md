---
summary: "Secrets tooling (`openclaw secrets`) — audit and migrate auth profiles safely"
read_when:
  - Reducing secret sprawl in local state files
  - Migrating auth-profiles.json away from stored API keys
  - Checking env var setup and file permissions
title: "secrets"
---

# Secrets CLI

`openclaw secrets …` provides small utilities to reduce common secret foot-guns.

Design goals:

- Prefer env vars (`keyEnv`) over storing raw API keys in `auth-profiles.json`.
- Never print secret values to stdout.
- Keep `~/.openclaw/.env` private (permissions `600`) when it exists.

## `secrets doctor`

Scan for common issues:

- `api_key` auth profiles that still store raw keys (`key`)
- `api_key` profiles that reference env vars (`keyEnv`) but those env vars are missing
- `~/.openclaw/.env` file permissions

Examples:

```bash
openclaw secrets doctor
openclaw secrets doctor --fix
openclaw secrets doctor --json
```

## `secrets migrate-auth-profiles`

Migrate stored `api_key` profiles from:

- `key: "…"` (stored) → `keyEnv: "ENV_VAR_NAME"` (env reference)

By default this is a **dry run**. Use `--apply` to write:

- `~/.openclaw/.env` (or `--env-path <path>`)
- `auth-profiles.json` (in your agent dir)

Examples:

```bash
openclaw secrets migrate-auth-profiles
openclaw secrets migrate-auth-profiles --apply
openclaw secrets migrate-auth-profiles --apply --overwrite-env
```

Notes:

- This command does not print secret values, but it will write them into the chosen env file.
- If you use `keyEnv` profiles, ensure the env vars are set for the Gateway service (launchd/systemd/Docker), not only your interactive shell.

