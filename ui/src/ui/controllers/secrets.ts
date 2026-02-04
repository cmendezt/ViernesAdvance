import type { GatewayBrowserClient } from "../gateway";
import type { SecretsStatusSnapshot } from "../types";

export type SecretsState = {
  client: GatewayBrowserClient | null;
  connected: boolean;
  secretsLoading: boolean;
  secretsStatus: SecretsStatusSnapshot | null;
  secretsError: string | null;
};

function getErrorMessage(err: unknown) {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

export async function loadSecretsStatus(state: SecretsState) {
  if (!state.client || !state.connected) {
    return;
  }
  if (state.secretsLoading) {
    return;
  }
  state.secretsLoading = true;
  state.secretsError = null;
  try {
    const res = await state.client.request("secrets.status", {});
    if (res) {
      state.secretsStatus = res as SecretsStatusSnapshot;
    }
  } catch (err) {
    state.secretsError = getErrorMessage(err);
  } finally {
    state.secretsLoading = false;
  }
}

