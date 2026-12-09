/**
 * What this extension needs from Claude Code's stored sign-in: whether there
 * is one, and when it stops working. The tokens themselves are never kept.
 */
export interface LoginRecord {
  /** Milliseconds since the epoch. Missing when an older Claude Code did not store it. */
  expiresAt?: number;
  subscriptionType?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the JSON that Claude Code keeps in `.credentials.json` (Linux and
 * Windows) or in the macOS keychain. Returns `undefined` when there is no
 * claude.ai sign-in in it.
 *
 * The date that ends the sign-in is `refreshTokenExpiresAt`: the access
 * token itself only lasts hours and is renewed silently until then.
 */
export function parseLoginRecord(text: string): LoginRecord | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(data)) {
    return undefined;
  }
  const oauth = data.claudeAiOauth;
  if (!isRecord(oauth)) {
    return undefined;
  }
  const refreshToken = oauth.refreshToken;
  if (typeof refreshToken !== 'string' || refreshToken.length === 0) {
    return undefined;
  }
  const record: LoginRecord = {};
  const expiresAt = oauth.refreshTokenExpiresAt;
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > 0) {
    record.expiresAt = expiresAt;
  }
  if (typeof oauth.subscriptionType === 'string') {
    record.subscriptionType = oauth.subscriptionType;
  }
  return record;
}
