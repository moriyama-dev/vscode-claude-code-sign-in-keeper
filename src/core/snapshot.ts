/** Which credential Claude Code uses on a machine. */
export type Method = 'longLived' | 'login' | 'override' | 'none';

/** How urgent a credential's expiry is. */
export type Level = 'ok' | 'warning' | 'critical' | 'expired' | 'unknown';

export interface LongLivedState {
  issuedAt?: number;
  expiresAt?: number;
  /** `settings`: in Claude Code's settings.json. `environment`: an environment variable set elsewhere. */
  source: 'settings' | 'environment';
}

export interface LoginState {
  expiresAt?: number;
}

export interface Revocation {
  fingerprint: string;
  issuedAt?: number;
  removedAt?: number;
}

/**
 * Everything shown about one machine. It is also stored in the editor's
 * global state so that machines connected to earlier stay in the list:
 * dates and state names only, nothing secret.
 */
export interface ServerSnapshot {
  /** `user@host` on the machine itself, so two SSH aliases of one machine are one entry. */
  key: string;
  /** The name the user connects with (an SSH alias) or the host name. */
  label: string;
  remoteName?: string;
  platform: string;
  checkedAt: number;
  active: Method;
  /** Settings that take precedence over the claude.ai credentials, by name. */
  overrides: string[];
  longLived?: LongLivedState;
  login?: LoginState;
  revocations: Revocation[];
  /** A short, non-secret description of what could not be read. */
  problem?: string;
  /** False when no Claude Code CLI was found on the machine. */
  claudeInstalled?: boolean;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Claude Code's documented order: API settings, then the long-lived token, then the claude.ai sign-in. */
export function decideActive(overrides: string[], longLived: boolean, login: boolean): Method {
  if (overrides.length > 0) {
    return 'override';
  }
  if (longLived) {
    return 'longLived';
  }
  return login ? 'login' : 'none';
}

/** The calendar date of `ms` in `timeZone` (the local zone if undefined), counted in days since 1970-01-01. */
function dayNumber(ms: number, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

/**
 * Calendar days from today to the expiry date, so a token issued today for a
 * year shows 365: 0 on the last day, negative once that day has passed.
 */
export function daysLeft(expiresAt: number, now: number, timeZone?: string): number {
  return dayNumber(expiresAt, timeZone) - dayNumber(now, timeZone);
}

export function levelOf(expiresAt: number | undefined, now: number, warningDays: number, timeZone?: string): Level {
  if (expiresAt === undefined) {
    return 'unknown';
  }
  if (expiresAt <= now) {
    return 'expired';
  }
  const days = daysLeft(expiresAt, now, timeZone);
  if (days < 3) {
    return 'critical';
  }
  return days < warningDays ? 'warning' : 'ok';
}

/** The expiry of the credential Claude Code actually uses. */
export function activeExpiry(snapshot: ServerSnapshot): number | undefined {
  switch (snapshot.active) {
    case 'longLived':
      return snapshot.longLived?.expiresAt;
    case 'login':
      return snapshot.login?.expiresAt;
    default:
      return undefined;
  }
}

/** The current machine first, then the most recently checked. */
export function orderServers(servers: ServerSnapshot[], currentKey: string | undefined): ServerSnapshot[] {
  return [...servers].sort((a, b) => {
    if (a.key === currentKey) {
      return -1;
    }
    if (b.key === currentKey) {
      return 1;
    }
    return b.checkedAt - a.checkedAt;
  });
}

/** Turns stored data back into a snapshot, or `undefined` when it is not one. */
export function parseSnapshot(value: unknown): ServerSnapshot | undefined {
  const item = value as Partial<ServerSnapshot> | null | undefined;
  if (
    typeof item?.key !== 'string' ||
    typeof item.label !== 'string' ||
    typeof item.checkedAt !== 'number' ||
    typeof item.platform !== 'string'
  ) {
    return undefined;
  }
  const methods: Method[] = ['longLived', 'login', 'override', 'none'];
  if (!methods.includes(item.active as Method)) {
    return undefined;
  }
  return {
    key: item.key,
    label: item.label,
    remoteName: typeof item.remoteName === 'string' ? item.remoteName : undefined,
    platform: item.platform,
    checkedAt: item.checkedAt,
    active: item.active as Method,
    overrides: Array.isArray(item.overrides) ? item.overrides.filter((name) => typeof name === 'string') : [],
    longLived: item.longLived,
    login: item.login,
    revocations: Array.isArray(item.revocations) ? item.revocations : [],
    problem: typeof item.problem === 'string' ? item.problem : undefined,
    claudeInstalled: typeof item.claudeInstalled === 'boolean' ? item.claudeInstalled : undefined,
  };
}
