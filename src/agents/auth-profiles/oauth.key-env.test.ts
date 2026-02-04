import { describe, expect, it, vi, afterEach } from "vitest";
import type { AuthProfileStore } from "./types.js";
import { resolveApiKeyForProfile } from "./oauth.js";

describe("resolveApiKeyForProfile keyEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefers keyEnv when env var is set", async () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    const store: AuthProfileStore = {
      version: 1,
      profiles: {
        "openai:default": {
          type: "api_key",
          provider: "openai",
          keyEnv: "OPENAI_API_KEY",
          key: "stored-key",
        },
      },
    };

    const result = await resolveApiKeyForProfile({
      store,
      profileId: "openai:default",
    });

    expect(result).toMatchObject({ apiKey: "env-key", provider: "openai" });
  });

  it("falls back to stored key when env var is missing", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const store: AuthProfileStore = {
      version: 1,
      profiles: {
        "openai:default": {
          type: "api_key",
          provider: "openai",
          keyEnv: "OPENAI_API_KEY",
          key: "stored-key",
        },
      },
    };

    const result = await resolveApiKeyForProfile({
      store,
      profileId: "openai:default",
    });

    expect(result).toMatchObject({ apiKey: "stored-key", provider: "openai" });
  });

  it("returns null when keyEnv is missing and no stored key exists", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const store: AuthProfileStore = {
      version: 1,
      profiles: {
        "openai:default": {
          type: "api_key",
          provider: "openai",
          keyEnv: "OPENAI_API_KEY",
        },
      },
    };

    const result = await resolveApiKeyForProfile({
      store,
      profileId: "openai:default",
    });

    expect(result).toBeNull();
  });
});
