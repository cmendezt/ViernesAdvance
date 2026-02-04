import type { Command } from "commander";
import { loadConfig, resolveGatewayPort, type GatewayBindMode } from "../config/config.js";
import { isLoopbackHost, resolveGatewayBindHost } from "../gateway/net.js";
import { inspectPortUsage, formatPortDiagnostics } from "../infra/ports.js";
import { formatDocsLink } from "../terminal/links.js";
import { isRich, theme } from "../terminal/theme.js";
import { formatCliCommand } from "./command-format.js";

type NetworkDoctorOptions = {
  json?: boolean;
};

export function registerNetworkCli(program: Command) {
  const network = program
    .command("network")
    .description("Network helpers (exposure checks)")
    .addHelpText(
      "after",
      () =>
        `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/network", "docs.openclaw.ai/cli/network")}\n`,
    );

  network
    .command("doctor")
    .description("Report what OpenClaw is configured to listen on (and what is currently bound)")
    .option("--json", "Output JSON", false)
    .action(async (opts: NetworkDoctorOptions) => {
      const cfg = loadConfig();
      const bindMode = (cfg.gateway?.bind ?? "loopback") as GatewayBindMode;
      const customBindHost = cfg.gateway?.customBindHost?.trim();
      const tailscaleMode = cfg.gateway?.tailscale?.mode ?? "off";
      const mdnsMode = cfg.discovery?.mdns?.mode ?? "off";
      const controlUiEnabled = cfg.gateway?.controlUi?.enabled ?? true;
      const controlUiBasePath = cfg.gateway?.controlUi?.basePath ?? "/";
      const gatewayPort = resolveGatewayPort(cfg, process.env);
      const canvasHostEnabled =
        process.env.OPENCLAW_SKIP_CANVAS_HOST !== "1" && cfg.canvasHost?.enabled !== false;
      const canvasPort = cfg.canvasHost?.port ?? 18793;

      let bindHost: string | null = null;
      let bindHostError: string | null = null;
      try {
        bindHost = await resolveGatewayBindHost(bindMode, customBindHost);
      } catch (err) {
        bindHostError = String(err);
      }

      const gatewayPortUsage = await inspectPortUsage(gatewayPort).catch((err) => ({
        port: gatewayPort,
        status: "unknown" as const,
        listeners: [],
        hints: [String(err)],
      }));
      const canvasPortUsage =
        canvasHostEnabled && canvasPort !== gatewayPort
          ? await inspectPortUsage(canvasPort).catch((err) => ({
              port: canvasPort,
              status: "unknown" as const,
              listeners: [],
              hints: [String(err)],
            }))
          : null;

      const warnings: string[] = [];
      if (bindHostError) {
        warnings.push(`Unable to resolve gateway.bind (${bindMode}): ${bindHostError}`);
      } else if (bindHost && !isLoopbackHost(bindHost)) {
        warnings.push(
          `Gateway bindHost is non-loopback (${bindHost}). This is blocked by default without --confirm-nonloopback-bind.`,
        );
      }
      if (tailscaleMode === "funnel") {
        warnings.push(
          'Tailscale funnel is public exposure and is blocked by default (requires "--allow-public-funnel").',
        );
      }
      if (mdnsMode !== "off") {
        warnings.push(`mDNS discovery is enabled (${mdnsMode}). Consider disabling it.`);
      }

      const report = {
        ts: Date.now(),
        gateway: {
          bindMode,
          customBindHost: customBindHost || null,
          bindHost,
          bindHostError,
          port: gatewayPort,
          tailscaleMode,
          mdnsMode,
          controlUi: {
            enabled: controlUiEnabled,
            basePath: controlUiBasePath,
          },
        },
        canvasHost: {
          enabled: canvasHostEnabled,
          port: canvasPort,
        },
        portUsage: {
          gateway: gatewayPortUsage,
          canvasHost: canvasPortUsage,
        },
        warnings,
      };

      if (opts.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
        return;
      }

      const rich = isRich();
      const heading = (text: string) => (rich ? theme.heading(text) : text);
      const muted = (text: string) => (rich ? theme.muted(text) : text);
      const warn = (text: string) => (rich ? theme.warn(text) : text);

      const lines: string[] = [];
      lines.push(heading("OpenClaw network doctor"));
      lines.push("");
      lines.push(heading("Gateway"));
      lines.push(
        `${muted("bind:")} ${bindMode}${customBindHost ? ` (custom=${customBindHost})` : ""}`,
      );
      if (bindHost) {
        lines.push(`${muted("host:")} ${bindHost}${isLoopbackHost(bindHost) ? " (loopback)" : ""}`);
      } else {
        lines.push(`${muted("host:")} unresolved`);
      }
      if (bindHostError) {
        lines.push(warn(`  resolve error: ${bindHostError}`));
      }
      lines.push(`${muted("port:")} ${gatewayPort}`);
      lines.push(`${muted("tailscale:")} ${tailscaleMode}`);
      lines.push(`${muted("mdns:")} ${mdnsMode}`);
      lines.push(
        `${muted("control-ui:")} ${controlUiEnabled ? "enabled" : "disabled"} (${controlUiBasePath})`,
      );

      lines.push("");
      lines.push(heading("Port usage"));
      lines.push(muted(`Gateway port ${gatewayPort}: ${gatewayPortUsage.status}`));
      if (gatewayPortUsage.listeners.length > 0) {
        lines.push(...formatPortDiagnostics(gatewayPortUsage).map((l) => muted(l)));
      }
      if (canvasPortUsage) {
        lines.push("");
        lines.push(muted(`Canvas host port ${canvasPort}: ${canvasPortUsage.status}`));
        if (canvasPortUsage.listeners.length > 0) {
          lines.push(...formatPortDiagnostics(canvasPortUsage).map((l) => muted(l)));
        }
      }

      if (warnings.length > 0) {
        lines.push("");
        lines.push(heading("Warnings"));
        for (const warning of warnings) {
          lines.push(warn(`- ${warning}`));
        }
        lines.push("");
        lines.push(
          muted(`Fix bind: ${formatCliCommand("openclaw config set gateway.bind loopback")}`),
        );
        lines.push(
          muted(`Disable mdns: ${formatCliCommand("openclaw config set discovery.mdns.mode off")}`),
        );
      } else {
        lines.push("");
        lines.push(muted("No obvious network exposure issues detected in config."));
      }

      process.stdout.write(`${lines.join("\n")}\n`);
    });
}
