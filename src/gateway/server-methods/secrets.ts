import fs from "node:fs/promises";
import path from "node:path";
import type { AuthProfileCredential } from "../../agents/auth-profiles/types.js";
import type { GatewayRequestHandlers } from "./types.js";
import { ensureAuthProfileStore } from "../../agents/auth-profiles.js";
import { resolveAuthStorePath } from "../../agents/auth-profiles/paths.js";
import { resolveConfigDir, resolveUserPath } from "../../utils.js";

type EnvFileStatus = {
  path: string;
  exists: boolean;
  modeOctal?: string;
  ok?: boolean;
};

function describeEnvPerms(mode: number): { modeOctal: string; ok: boolean } {
  // eslint-disable-next-line no-bitwise
  const masked = mode & 0o777;
  const modeOctal = masked.toString(8).padStart(3, "0");
  // eslint-disable-next-line no-bitwise
  const ok = (masked & 0o077) === 0;
  return { modeOctal, ok };
}

async function readEnvFileStatus(envPath: string): Promise<EnvFileStatus> {
  try {
    const st = await fs.stat(envPath);
    const perms = describeEnvPerms(st.mode);
    return {
      path: envPath,
      exists: true,
      modeOctal: perms.modeOctal,
      ok: perms.ok,
    };
  } catch {
    return { path: envPath, exists: false };
  }
}

function summarizeCredential(cred: AuthProfileCredential): {
  type: AuthProfileCredential["type"];
  provider: string;
  status: "configured" | "missing" | "expired";
  source?: "env" | "stored";
  envVar?: string;
} {
  if (cred.type === "api_key") {
    const envVar = cred.keyEnv?.trim();
    if (envVar) {
      const configured = Boolean(process.env[envVar]?.trim());
      return {
        type: "api_key",
        provider: cred.provider,
        status: configured ? "configured" : "missing",
        source: "env",
        envVar,
      };
    }
    const configured = Boolean(cred.key?.trim());
    return {
      type: "api_key",
      provider: cred.provider,
      status: configured ? "configured" : "missing",
      source: "stored",
    };
  }
  if (cred.type === "token") {
    const token = cred.token?.trim();
    if (!token) {
      return { type: "token", provider: cred.provider, status: "missing" };
    }
    if (
      typeof cred.expires === "number" &&
      Number.isFinite(cred.expires) &&
      cred.expires > 0 &&
      Date.now() >= cred.expires
    ) {
      return { type: "token", provider: cred.provider, status: "expired" };
    }
    return { type: "token", provider: cred.provider, status: "configured" };
  }
  // oauth
  if (Date.now() >= cred.expires) {
    return { type: "oauth", provider: cred.provider, status: "expired" };
  }
  return { type: "oauth", provider: cred.provider, status: "configured" };
}

export const secretsHandlers: GatewayRequestHandlers = {
  "secrets.status": async ({ respond, params }) => {
    const agentDirRaw = typeof params.agentDir === "string" ? params.agentDir.trim() : "";
    const agentDir = agentDirRaw ? resolveUserPath(agentDirRaw) : undefined;
    const store = ensureAuthProfileStore(agentDir, { allowKeychainPrompt: false });
    const authStorePath = resolveAuthStorePath(agentDir);
    const envPath = path.join(resolveConfigDir(process.env), ".env");
    const envFile = await readEnvFileStatus(envPath);

    const profiles = Object.entries(store.profiles ?? {})
      .map(([profileId, cred]) => {
        if (!cred) {
          return null;
        }
        const summary = summarizeCredential(cred);
        return {
          profileId,
          ...summary,
        };
      })
      .filter(Boolean);

    const storedApiKeys = profiles.filter(
      (p) => p?.type === "api_key" && p.source === "stored" && p.status === "configured",
    );

    respond(true, {
      authStore: {
        path: authStorePath,
        version: store.version,
        profileCount: Object.keys(store.profiles ?? {}).length,
      },
      envFile,
      summary: {
        storedApiKeys: storedApiKeys.length,
      },
      profiles,
    });
  },
};
