import { describe, expect, it } from "vitest";
import {
  REDACTED_CONFIG_VALUE,
  redactConfigSecrets,
  restoreRedactedConfigSecrets,
} from "./redact.js";

describe("config redact", () => {
  it("redacts sensitive-looking keys", () => {
    const input = {
      gateway: {
        auth: {
          token: "openclaw-token",
          password: "pw",
          allowTailscale: true,
        },
      },
      env: {
        vars: {
          OPENAI_API_KEY: "sk-123",
          SAFE_VALUE: "ok",
        },
      },
    };
    expect(redactConfigSecrets(input)).toEqual({
      gateway: {
        auth: {
          token: REDACTED_CONFIG_VALUE,
          password: REDACTED_CONFIG_VALUE,
          allowTailscale: true,
        },
      },
      env: {
        vars: {
          OPENAI_API_KEY: REDACTED_CONFIG_VALUE,
          SAFE_VALUE: "ok",
        },
      },
    });
  });

  it("restores redacted values from a base config", () => {
    const base = {
      gateway: {
        auth: {
          token: "${OPENCLAW_GATEWAY_TOKEN}",
        },
      },
    };
    const next = {
      gateway: {
        auth: {
          token: REDACTED_CONFIG_VALUE,
          allowTailscale: true,
        },
      },
    };
    expect(restoreRedactedConfigSecrets(next, base)).toEqual({
      gateway: {
        auth: {
          token: "${OPENCLAW_GATEWAY_TOKEN}",
          allowTailscale: true,
        },
      },
    });
  });

  it("drops redacted keys that are missing from the base", () => {
    const base = { gateway: { auth: {} } };
    const next = { gateway: { auth: { token: REDACTED_CONFIG_VALUE } } };
    expect(restoreRedactedConfigSecrets(next, base)).toEqual({ gateway: { auth: {} } });
  });

  it("does not treat the redacted marker as special for non-sensitive keys", () => {
    const base = { foo: "bar" };
    const next = { foo: REDACTED_CONFIG_VALUE };
    expect(restoreRedactedConfigSecrets(next, base)).toEqual({ foo: REDACTED_CONFIG_VALUE });
  });
});
