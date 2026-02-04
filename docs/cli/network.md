---
summary: "Network exposure checks and troubleshooting"
title: "openclaw network"
---

# `openclaw network`

Network helpers for checking what OpenClaw is configured to bind/listen on, and what is currently using the relevant ports.

## `openclaw network doctor`

Reports:

- Gateway bind mode + resolved host
- Gateway port + current port listeners (best-effort via `lsof`/`netstat`)
- Canvas host port listeners (if enabled)
- Basic exposure warnings (non-loopback binds, mDNS, Tailscale funnel)

Examples:

```bash
openclaw network doctor
openclaw network doctor --json
```

