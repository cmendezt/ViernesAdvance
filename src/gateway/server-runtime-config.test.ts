import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../config/types.js";
import { resolveGatewayRuntimeConfig } from "./server-runtime-config.js";

describe("resolveGatewayRuntimeConfig guardrails", () => {
  it("refuses non-loopback binds without explicit confirmation", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "lan",
        auth: { mode: "token", token: "test-token" },
      },
    };

    await expect(resolveGatewayRuntimeConfig({ cfg: cfg as never, port: 18789 })).rejects.toThrow(
      /confirm-nonloopback-bind|OPENCLAW_CONFIRM_NONLOOPBACK_BIND/i,
    );
  });

  it("allows non-loopback binds when confirmed", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "lan",
        auth: { mode: "token", token: "test-token" },
      },
    };

    const result = await resolveGatewayRuntimeConfig({
      cfg: cfg as never,
      port: 18789,
      confirmNonLoopbackBind: true,
    });

    expect(result.bindHost).toBe("0.0.0.0");
  });

  it("blocks tailscale funnel unless explicitly allowed", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "loopback",
        auth: { mode: "password", password: "test-password" },
        tailscale: { mode: "funnel" },
      },
    };

    await expect(
      resolveGatewayRuntimeConfig({ cfg: cfg as never, port: 18789, host: "127.0.0.1" }),
    ).rejects.toThrow(/allow-public-funnel|OPENCLAW_ALLOW_PUBLIC_FUNNEL/i);
  });

  it("allows tailscale funnel when explicitly allowed and password auth is set", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "loopback",
        auth: { mode: "password", password: "test-password" },
        tailscale: { mode: "funnel" },
      },
    };

    const result = await resolveGatewayRuntimeConfig({
      cfg: cfg as never,
      port: 18789,
      host: "127.0.0.1",
      allowPublicFunnel: true,
    });

    expect(result.tailscaleMode).toBe("funnel");
  });

  it("refuses tailscale funnel when auth mode is not password", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "loopback",
        auth: { mode: "token", token: "test-token" },
        tailscale: { mode: "funnel" },
      },
    };

    await expect(
      resolveGatewayRuntimeConfig({
        cfg: cfg as never,
        port: 18789,
        host: "127.0.0.1",
        allowPublicFunnel: true,
      }),
    ).rejects.toThrow(/requires gateway auth mode=password/i);
  });

  it("refuses tailscale serve when bindHost is not loopback", async () => {
    const cfg: OpenClawConfig = {
      gateway: {
        bind: "lan",
        auth: { mode: "token", token: "test-token" },
        tailscale: { mode: "serve" },
      },
    };

    await expect(
      resolveGatewayRuntimeConfig({
        cfg: cfg as never,
        port: 18789,
        confirmNonLoopbackBind: true,
      }),
    ).rejects.toThrow(/requires gateway bind=loopback/i);
  });
});
