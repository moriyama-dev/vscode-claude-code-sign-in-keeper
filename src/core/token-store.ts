import { createHash } from 'node:crypto';

/**
 * What the extension remembers about a long-lived token: a fingerprint to
 * recognise it again, and dates. Never the token itself.
 */
export interface TokenRecord {
  fingerprint: string;
  /** Milliseconds since the epoch. Missing for a token issued outside this extension. */
  issuedAt?: number;
  expiresAt?: number;
  /** When the extension took the token out of Claude Code's settings. */
  removedAt?: number;
  /** The user said they signed it out on claude.ai. */
  revoked?: boolean;
}

export interface TokenStore {
  version: 1;
  tokens: TokenRecord[];
}

/** At most this many old records are kept; the newest ones win. */
const MAX_RECORDS = 50;

export function emptyStore(): TokenStore {
  return { version: 1, tokens: [] };
}

export function fingerprint(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 16);
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function parseStore(text: string | undefined): TokenStore {
  if (text === undefined) {
    return emptyStore();
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return emptyStore();
  }
  const tokens = (data as { tokens?: unknown } | null)?.tokens;
  if (!Array.isArray(tokens)) {
    return emptyStore();
  }
  const records: TokenRecord[] = [];
  for (const entry of tokens as unknown[]) {
    const item = entry as Record<string, unknown> | null;
    if (typeof item?.fingerprint !== 'string' || !/^[0-9a-f]{16}$/.test(item.fingerprint)) {
      continue;
    }
    const record: TokenRecord = { fingerprint: item.fingerprint };
    const issuedAt = optionalNumber(item.issuedAt);
    const expiresAt = optionalNumber(item.expiresAt);
    const removedAt = optionalNumber(item.removedAt);
    if (issuedAt !== undefined) {
      record.issuedAt = issuedAt;
    }
    if (expiresAt !== undefined) {
      record.expiresAt = expiresAt;
    }
    if (removedAt !== undefined) {
      record.removedAt = removedAt;
    }
    if (item.revoked === true) {
      record.revoked = true;
    }
    records.push(record);
  }
  return { version: 1, tokens: records };
}

export function serializeStore(store: TokenStore): string {
  return `${JSON.stringify(store, null, 2)}\n`;
}

export function findRecord(store: TokenStore, print: string): TokenRecord | undefined {
  return store.tokens.find((record) => record.fingerprint === print);
}

function trimmed(tokens: TokenRecord[]): TokenRecord[] {
  return tokens.length > MAX_RECORDS ? tokens.slice(tokens.length - MAX_RECORDS) : tokens;
}

/** Remembers a token the extension has just put into use. */
export function withIssued(store: TokenStore, record: TokenRecord): TokenStore {
  const others = store.tokens.filter((existing) => existing.fingerprint !== record.fingerprint);
  return { version: 1, tokens: trimmed([...others, record]) };
}

/** Notes that a token was taken out of use, so the user is reminded to sign it out on claude.ai. */
export function withRemoved(store: TokenStore, print: string, at: number): TokenStore {
  const existing = findRecord(store, print);
  if (existing) {
    return {
      version: 1,
      tokens: store.tokens.map((record) => (record.fingerprint === print ? { ...record, removedAt: at } : record)),
    };
  }
  return { version: 1, tokens: trimmed([...store.tokens, { fingerprint: print, removedAt: at }]) };
}

export function withRevoked(store: TokenStore, print: string): TokenStore {
  return {
    version: 1,
    tokens: store.tokens.map((record) => (record.fingerprint === print ? { ...record, revoked: true } : record)),
  };
}

/** Tokens taken out of use that may still work, until the user signs them out on claude.ai or they expire. */
export function pendingRevocations(store: TokenStore, now: number): TokenRecord[] {
  return store.tokens.filter(
    (record) =>
      record.removedAt !== undefined &&
      record.revoked !== true &&
      (record.expiresAt === undefined || record.expiresAt > now),
  );
}
