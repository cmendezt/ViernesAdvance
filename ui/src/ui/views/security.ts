import { html, nothing } from "lit";
import type { SecretsStatusSnapshot } from "../types";

export type SecurityProps = {
  loading: boolean;
  status: SecretsStatusSnapshot | null;
  error: string | null;
  onRefresh: () => void;
};

function renderEnvSummary(envFile: SecretsStatusSnapshot["envFile"]) {
  const perms = envFile.exists
    ? envFile.modeOctal
      ? `${envFile.modeOctal}${envFile.ok ? "" : " (too open)"}`
      : "unknown"
    : "missing";
  return html`
    <div class="stat">
      <div class="stat-label">Env file</div>
      <div class="stat-value">${envFile.exists ? "Present" : "Missing"}</div>
      <div class="muted mono">${envFile.path}</div>
      <div class="muted">Perms: ${perms}</div>
    </div>
  `;
}

function renderProfileRow(profile: SecretsStatusSnapshot["profiles"][number]) {
  const statusClass =
    profile.status === "configured" ? "ok" : profile.status === "expired" ? "warn" : "warn";
  const source = profile.type === "api_key" ? profile.source ?? "unknown" : profile.type;
  return html`
    <div class="list-item">
      <div class="list-main">
        <div class="list-title mono">${profile.profileId}</div>
        <div class="chip-row" style="margin-top: 6px;">
          <span class="chip">${profile.provider}</span>
          <span class="chip">${profile.type}</span>
          <span class="chip">${source}</span>
          <span class="chip chip-${statusClass}">${profile.status}</span>
          ${profile.envVar ? html`<span class="chip">env:${profile.envVar}</span>` : nothing}
        </div>
      </div>
    </div>
  `;
}

export function renderSecurity(props: SecurityProps) {
  const status = props.status;
  const profiles = status?.profiles ?? [];
  const storedApiKeys = status?.summary?.storedApiKeys ?? 0;

  return html`
    <section class="card">
      <div class="row" style="justify-content: space-between;">
        <div>
          <div class="card-title">Security</div>
          <div class="card-sub">Secrets status (no values are shown).</div>
        </div>
        <button class="btn" ?disabled=${props.loading} @click=${props.onRefresh}>
          ${props.loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      ${
        props.error
          ? html`<div class="callout danger" style="margin-top: 12px;">${props.error}</div>`
          : nothing
      }

      ${
        status
          ? html`
              <div class="stat-grid" style="margin-top: 16px;">
                <div class="stat">
                  <div class="stat-label">Auth profiles</div>
                  <div class="stat-value">${status.authStore.profileCount}</div>
                  <div class="muted mono">${status.authStore.path}</div>
                </div>
                <div class="stat">
                  <div class="stat-label">Stored API keys</div>
                  <div class="stat-value ${storedApiKeys > 0 ? "warn" : "ok"}">
                    ${storedApiKeys}
                  </div>
                  <div class="muted">Prefer env vars (keyEnv).</div>
                </div>
                ${renderEnvSummary(status.envFile)}
              </div>
            `
          : html`<div class="muted" style="margin-top: 14px;">No data yet. Click Refresh.</div>`
      }

      ${
        storedApiKeys > 0
          ? html`
              <div class="callout warn" style="margin-top: 14px;">
                Stored API keys detected in auth-profiles.json. Migrate to env vars:
                <div class="mono" style="margin-top: 8px;">
                  openclaw secrets migrate-auth-profiles --apply
                </div>
              </div>
            `
          : nothing
      }

      ${
        profiles.length > 0
          ? html`<div class="list" style="margin-top: 16px;">
              ${profiles.map((profile) => renderProfileRow(profile))}
            </div>`
          : nothing
      }
    </section>
  `;
}

