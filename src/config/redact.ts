const SENSITIVE_KEY_RE = /(token|password|secret|api.?key)/i;

export const REDACTED_CONFIG_VALUE = "__OPENCLAW_REDACTED__";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_RE.test(key);
}

export function redactConfigSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => redactConfigSecrets(entry));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveKey(key) && typeof child === "string" && child.trim()) {
      out[key] = REDACTED_CONFIG_VALUE;
      continue;
    }
    out[key] = redactConfigSecrets(child);
  }
  return out;
}

export function restoreRedactedConfigSecrets(value: unknown, base: unknown): unknown {
  if (Array.isArray(value)) {
    const baseArr = Array.isArray(base) ? base : [];
    return value.map((entry, idx) => restoreRedactedConfigSecrets(entry, baseArr[idx]));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const baseObj = isPlainObject(base) ? base : {};
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const baseChild = baseObj[key];
    if (isSensitiveKey(key) && child === REDACTED_CONFIG_VALUE) {
      if (baseChild !== undefined) {
        out[key] = baseChild;
      }
      continue;
    }
    const restored = restoreRedactedConfigSecrets(child, baseChild);
    if (restored === undefined) {
      continue;
    }
    out[key] = restored;
  }
  return out;
}
