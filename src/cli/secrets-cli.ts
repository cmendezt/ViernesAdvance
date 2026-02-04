import type { Command } from "commander";
import fs from "node:fs";
import path from "node:path";
import lockfile from "proper-lockfile";
import type { AuthProfileCredential, AuthProfileStore } from "../agents/auth-profiles/types.js";
import { AUTH_STORE_LOCK_OPTIONS, AUTH_STORE_VERSION } from "../agents/auth-profiles/constants.js";
import {
  ensureAuthStoreFile,
  resolveAuthStorePathForDisplay,
} from "../agents/auth-profiles/paths.js";
import { saveJsonFile } from "../infra/json-file.js";
import { defaultRuntime } from "../runtime.js";
import { formatDocsLink } from "../terminal/links.js";
import { theme } from "../terminal/theme.js";
import { resolveConfigDir, resolveUserPath, shortenHomePath } from "../utils.js";
import { formatCliCommand } from "./command-format.js";

type SecretsDoctorOptions = {
  agentDir?: unknown;
  envPath?: unknown;
  fix?: boolean;
  json?: boolean;
};

type SecretsMigrateAuthProfilesOptions = {
  agentDir?: unknown;
  envPath?: unknown;
  apply?: boolean;
  overwriteEnv?: boolean;
  json?: boolean;
};

function resolveEnvPath(raw?: unknown): string {
  const opt = typeof raw === "string" ? raw.trim() : "";
  if (opt) {
    return resolveUserPath(opt);
  }
  return path.join(resolveConfigDir(process.env), ".env");
}

function resolveAgentDir(raw?: unknown): string | undefined {
  const opt = typeof raw === "string" ? raw.trim() : "";
  if (!opt) {
    return undefined;
  }
  return resolveUserPath(opt);
}

function parseEnvFile(raw: string): { keys: Set<string>; lines: string[] } {
  const lines = raw.split(/\r?\n/);
  const keys = new Set<string>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const idx = trimmed.indexOf("=");
    if (idx <= 0) {
      continue;
    }
    const key = trimmed.slice(0, idx).trim();
    if (/^[A-Z0-9_]+$/.test(key)) {
      keys.add(key);
    }
  }
  return { keys, lines };
}

function serializeEnvValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return JSON.stringify("");
  }
  if (/^[A-Za-z0-9_./:@+=-]+$/.test(trimmed)) {
    return trimmed;
  }
  return JSON.stringify(trimmed);
}

function toEnvVarSuffix(profileId: string): string {
  const parts = profileId.split(":");
  const suffix = parts.length > 1 ? parts.slice(1).join("_") : profileId;
  return suffix
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

function suggestApiKeyEnvVar(provider: string, profileId: string): string {
  const normalized = provider
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const defaults: Record<string, string> = {
    OPENAI: "OPENAI_API_KEY",
    ANTHROPIC: "ANTHROPIC_API_KEY",
    GOOGLE: "GEMINI_API_KEY",
    GROQ: "GROQ_API_KEY",
    DEEPGRAM: "DEEPGRAM_API_KEY",
    CEREBRAS: "CEREBRAS_API_KEY",
    XAI: "XAI_API_KEY",
    OPENROUTER: "OPENROUTER_API_KEY",
    VERCEL_AI_GATEWAY: "AI_GATEWAY_API_KEY",
    MOONSHOT: "MOONSHOT_API_KEY",
    MINIMAX: "MINIMAX_API_KEY",
    XIAOMI: "XIAOMI_API_KEY",
    SYNTHETIC: "SYNTHETIC_API_KEY",
    VENICE: "VENICE_API_KEY",
    MISTRAL: "MISTRAL_API_KEY",
    ZAI: "ZAI_API_KEY",
    Z_AI: "ZAI_API_KEY",
    OPENCODE: "OPENCODE_API_KEY",
    QWEN_PORTAL: "QWEN_PORTAL_API_KEY",
    KIMI_CODING: "KIMI_API_KEY",
  };

  const base = defaults[normalized] ?? `${normalized}_API_KEY`;
  if (profileId.endsWith(":default")) {
    return base;
  }
  const suffix = toEnvVarSuffix(profileId);
  if (!suffix || suffix === "DEFAULT") {
    return base;
  }
  return `${base}_${suffix}`;
}

function loadAuthStore(pathname: string): AuthProfileStore {
  try {
    const raw = fs.readFileSync(pathname, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const profiles = record.profiles;
      if (profiles && typeof profiles === "object") {
        return parsed as AuthProfileStore;
      }
    }
  } catch {
    // ignore
  }
  return { version: AUTH_STORE_VERSION, profiles: {} };
}

function listApiKeyCredentials(store: AuthProfileStore): Array<{
  profileId: string;
  cred: Extract<AuthProfileCredential, { type: "api_key" }>;
}> {
  const out: Array<{
    profileId: string;
    cred: Extract<AuthProfileCredential, { type: "api_key" }>;
  }> = [];
  for (const [profileId, cred] of Object.entries(store.profiles ?? {})) {
    if (cred && typeof cred === "object" && (cred as AuthProfileCredential).type === "api_key") {
      out.push({
        profileId,
        cred: cred as Extract<AuthProfileCredential, { type: "api_key" }>,
      });
    }
  }
  return out;
}

function describeEnvPerms(pathname: string): { modeOctal: string; ok: boolean } | null {
  try {
    const st = fs.statSync(pathname);
    // eslint-disable-next-line no-bitwise
    const mode = st.mode & 0o777;
    const modeOctal = mode.toString(8).padStart(3, "0");
    // eslint-disable-next-line no-bitwise
    const ok = (mode & 0o077) === 0;
    return { modeOctal, ok };
  } catch {
    return null;
  }
}

async function withLock<T>(pathname: string, fn: () => Promise<T>): Promise<T> {
  ensureAuthStoreFile(pathname);
  const release = await lockfile.lock(pathname, AUTH_STORE_LOCK_OPTIONS);
  try {
    return await fn();
  } finally {
    await release().catch(() => {});
  }
}

export function registerSecretsCli(program: Command) {
  const secrets = program
    .command("secrets")
    .description("Secrets tools (doctor, auth profile migration)")
    .addHelpText(
      "after",
      () =>
        `\n${theme.muted("Docs:")} ${formatDocsLink(
          "/gateway/security",
          "docs.openclaw.ai/gateway/security",
        )}\n`,
    )
    .action(() => {
      secrets.help({ error: true });
    });

  secrets
    .command("doctor")
    .description("Scan for common secret foot-guns (auth-profiles + .env perms)")
    .option(
      "--agent-dir <path>",
      "Agent dir containing auth-profiles.json (defaults to OPENCLAW_AGENT_DIR)",
    )
    .option("--env-path <path>", "Env file path (defaults to ~/.openclaw/.env)")
    .option("--fix", "Fix safe issues (chmod 600 on .env when possible)", false)
    .option("--json", "Output JSON", false)
    .action(async (opts: SecretsDoctorOptions) => {
      try {
        const agentDir = resolveAgentDir(opts.agentDir);
        const authPath = resolveAuthStorePathForDisplay(agentDir);
        const envPath = resolveEnvPath(opts.envPath);

        ensureAuthStoreFile(authPath);
        const store = loadAuthStore(authPath);
        const apiKeys = listApiKeyCredentials(store);
        const plainKeys = apiKeys.filter((entry) => Boolean(entry.cred.key?.trim()));
        const envRefs = apiKeys.filter((entry) => Boolean(entry.cred.keyEnv?.trim()));
        const envMissing = envRefs.filter((entry) => {
          const keyEnv = entry.cred.keyEnv?.trim();
          return keyEnv ? !process.env[keyEnv]?.trim() : false;
        });

        const envExists = fs.existsSync(envPath);
        const envPerms = envExists ? describeEnvPerms(envPath) : null;
        const didFix: string[] = [];
        const fixErrors: string[] = [];

        if (opts.fix && envExists && envPerms && !envPerms.ok) {
          try {
            fs.chmodSync(envPath, 0o600);
            didFix.push(`chmod 600 ${shortenHomePath(envPath)}`);
          } catch (err) {
            fixErrors.push(`chmod 600 ${shortenHomePath(envPath)} failed: ${String(err)}`);
          }
        }

        const report = {
          authStore: { path: authPath, apiKeyProfiles: apiKeys.length },
          apiKeys: {
            plainKeys: plainKeys.map((e) => e.profileId),
            envRefs: envRefs.map((e) => ({ profileId: e.profileId, keyEnv: e.cred.keyEnv })),
            envMissing: envMissing.map((e) => ({ profileId: e.profileId, keyEnv: e.cred.keyEnv })),
          },
          envFile: {
            path: envPath,
            exists: envExists,
            perms: envPerms,
          },
          fix: opts.fix ? { changes: didFix, errors: fixErrors } : undefined,
        };

        if (opts.json) {
          defaultRuntime.log(JSON.stringify(report, null, 2));
          return;
        }

        const lines: string[] = [];
        lines.push(theme.heading("Secrets doctor"));
        lines.push(`${theme.muted("Auth store:")} ${shortenHomePath(authPath)}`);
        lines.push(
          `${theme.muted("API-key profiles:")} ${apiKeys.length} (${plainKeys.length} stored keys, ${envRefs.length} env refs)`,
        );
        if (plainKeys.length > 0) {
          lines.push("");
          lines.push(theme.warn("Stored API keys detected in auth-profiles.json (prefer env)."));
          lines.push(
            theme.muted(
              `Migrate: ${formatCliCommand("openclaw secrets migrate-auth-profiles --apply")}`,
            ),
          );
          for (const entry of plainKeys.slice(0, 20)) {
            lines.push(theme.muted(`  - ${entry.profileId}`));
          }
          if (plainKeys.length > 20) {
            lines.push(theme.muted(`  …and ${plainKeys.length - 20} more`));
          }
        }
        if (envMissing.length > 0) {
          lines.push("");
          lines.push(theme.warn("Env-based API key profiles with missing env vars:"));
          for (const entry of envMissing.slice(0, 20)) {
            lines.push(theme.muted(`  - ${entry.profileId} (env:${entry.cred.keyEnv})`));
          }
          if (envMissing.length > 20) {
            lines.push(theme.muted(`  …and ${envMissing.length - 20} more`));
          }
        }
        lines.push("");
        lines.push(
          `${theme.muted("Env file:")} ${shortenHomePath(envPath)} (${envExists ? "exists" : "missing"})`,
        );
        if (envPerms) {
          lines.push(
            `${theme.muted("Env perms:")} ${envPerms.modeOctal}${envPerms.ok ? "" : " (too open)"}`,
          );
        }
        if (opts.fix) {
          if (didFix.length > 0) {
            lines.push("");
            lines.push(theme.heading("Fixes"));
            for (const change of didFix) {
              lines.push(theme.muted(`  ${change}`));
            }
          }
          if (fixErrors.length > 0) {
            lines.push("");
            lines.push(theme.warn("Fix errors"));
            for (const err of fixErrors) {
              lines.push(theme.muted(`  ${err}`));
            }
          }
        }
        defaultRuntime.log(lines.join("\n"));
      } catch (err) {
        defaultRuntime.error(String(err));
        defaultRuntime.exit(1);
      }
    });

  secrets
    .command("migrate-auth-profiles")
    .description(
      "Migrate api_key profiles from stored keys -> env var references + ~/.openclaw/.env",
    )
    .option(
      "--agent-dir <path>",
      "Agent dir containing auth-profiles.json (defaults to OPENCLAW_AGENT_DIR)",
    )
    .option("--env-path <path>", "Env file path (defaults to ~/.openclaw/.env)")
    .option("--apply", "Apply changes (writes auth-profiles.json and .env)", false)
    .option("--overwrite-env", "Overwrite existing env entries in the env file", false)
    .option("--json", "Output JSON", false)
    .action(async (opts: SecretsMigrateAuthProfilesOptions) => {
      try {
        const agentDir = resolveAgentDir(opts.agentDir);
        const authPath = resolveAuthStorePathForDisplay(agentDir);
        const envPath = resolveEnvPath(opts.envPath);
        const apply = Boolean(opts.apply);
        const overwriteEnv = Boolean(opts.overwriteEnv);

        type PlannedMigration = { profileId: string; provider: string; envVar: string };
        type SecretsMigrateAuthProfilesResult =
          | {
              ok: true;
              applied: false;
              authPath: string;
              envPath: string;
              planned: PlannedMigration[];
              envWouldWrite: string[];
            }
          | {
              ok: true;
              applied: true;
              authPath: string;
              envPath: string;
              migratedProfiles: PlannedMigration[];
              wroteEnvKeys: string[];
            };

        const result = await withLock(
          authPath,
          async (): Promise<SecretsMigrateAuthProfilesResult> => {
            const store = loadAuthStore(authPath);
            const apiKeys = listApiKeyCredentials(store);

            const planned: PlannedMigration[] = [];
            const envAssignments: Array<{ key: string; value: string }> = [];

            for (const entry of apiKeys) {
              const key = entry.cred.key?.trim();
              if (!key) {
                continue;
              }
              const provider = entry.cred.provider ?? entry.profileId.split(":")[0] ?? "";
              const envVar = suggestApiKeyEnvVar(provider, entry.profileId);
              planned.push({ profileId: entry.profileId, provider, envVar });

              const alreadySet = Boolean(process.env[envVar]?.trim());
              if (!alreadySet) {
                envAssignments.push({ key: envVar, value: key });
              }
            }

            if (!apply) {
              return {
                ok: true,
                applied: false,
                authPath,
                envPath,
                planned,
                envWouldWrite: envAssignments.map((e) => e.key),
              };
            }

            // Update env file first (best-effort); do not log values.
            const envDir = path.dirname(envPath);
            if (!fs.existsSync(envDir)) {
              fs.mkdirSync(envDir, { recursive: true, mode: 0o700 });
            }
            const existingRaw = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
            const parsed = parseEnvFile(existingRaw);
            const existingKeys = parsed.keys;
            const nextLines = [...parsed.lines];

            const writeMap = new Map<string, string>();
            for (const entry of envAssignments) {
              if (existingKeys.has(entry.key) && !overwriteEnv) {
                continue;
              }
              writeMap.set(entry.key, entry.value);
            }

            if (writeMap.size > 0) {
              const replaced = new Set<string>();
              if (overwriteEnv) {
                for (let i = 0; i < nextLines.length; i++) {
                  const line = nextLines[i] ?? "";
                  const idx = line.indexOf("=");
                  if (idx <= 0) {
                    continue;
                  }
                  const key = line.slice(0, idx).trim();
                  const replacement = writeMap.get(key);
                  if (!replacement) {
                    continue;
                  }
                  nextLines[i] = `${key}=${serializeEnvValue(replacement)}`;
                  replaced.add(key);
                }
              }
              const toAppend = Array.from(writeMap.entries()).filter(([k]) => !replaced.has(k));
              if (toAppend.length > 0) {
                if (nextLines.length > 0 && nextLines.at(-1)?.trim()) {
                  nextLines.push("");
                }
                nextLines.push("# Added by openclaw secrets migrate-auth-profiles");
                for (const [k, v] of toAppend) {
                  nextLines.push(`${k}=${serializeEnvValue(v)}`);
                }
              }
              fs.writeFileSync(envPath, `${nextLines.join("\n")}\n`, "utf8");
              fs.chmodSync(envPath, 0o600);
            }

            // Migrate auth-profiles: key -> keyEnv (only when env var is now set)
            for (const entry of planned) {
              const profile = store.profiles[entry.profileId];
              if (!profile || profile.type !== "api_key") {
                continue;
              }
              (profile as Extract<AuthProfileCredential, { type: "api_key" }>).keyEnv =
                entry.envVar;
              delete (profile as Extract<AuthProfileCredential, { type: "api_key" }>).key;
            }

            saveJsonFile(authPath, store);

            return {
              ok: true,
              applied: true,
              authPath,
              envPath,
              migratedProfiles: planned.map((p) => ({
                profileId: p.profileId,
                envVar: p.envVar,
                provider: p.provider,
              })),
              wroteEnvKeys: Array.from(writeMap.keys()),
            };
          },
        );

        if (opts.json) {
          defaultRuntime.log(JSON.stringify(result, null, 2));
          return;
        }

        if (!result.applied) {
          const lines: string[] = [];
          lines.push(theme.heading("Auth profile migration (dry run)"));
          lines.push(`${theme.muted("Auth store:")} ${shortenHomePath(result.authPath)}`);
          lines.push(`${theme.muted("Env file:")} ${shortenHomePath(result.envPath)}`);
          if (result.planned.length === 0) {
            lines.push(theme.muted("No stored api_key entries found to migrate."));
            defaultRuntime.log(lines.join("\n"));
            return;
          }
          lines.push("");
          lines.push(theme.muted("Planned migrations:"));
          for (const entry of result.planned.slice(0, 50)) {
            lines.push(theme.muted(`  - ${entry.profileId} -> env:${entry.envVar}`));
          }
          if (result.planned.length > 50) {
            lines.push(theme.muted(`  …and ${result.planned.length - 50} more`));
          }
          lines.push("");
          lines.push(
            theme.muted(
              `Apply: ${formatCliCommand("openclaw secrets migrate-auth-profiles --apply")}`,
            ),
          );
          defaultRuntime.log(lines.join("\n"));
          return;
        }

        const lines: string[] = [];
        lines.push(theme.heading("Auth profile migration"));
        lines.push(`${theme.muted("Auth store:")} ${shortenHomePath(result.authPath)}`);
        lines.push(`${theme.muted("Env file:")} ${shortenHomePath(result.envPath)}`);
        lines.push(`${theme.muted("Migrated profiles:")} ${result.migratedProfiles.length}`);
        for (const entry of result.migratedProfiles.slice(0, 50)) {
          lines.push(theme.muted(`  - ${entry.profileId} -> env:${entry.envVar}`));
        }
        if (result.migratedProfiles.length > 50) {
          lines.push(theme.muted(`  …and ${result.migratedProfiles.length - 50} more`));
        }
        defaultRuntime.log(lines.join("\n"));
      } catch (err) {
        defaultRuntime.error(String(err));
        defaultRuntime.exit(1);
      }
    });
}
