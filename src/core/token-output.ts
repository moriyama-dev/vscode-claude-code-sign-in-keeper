/* eslint-disable no-control-regex -- these patterns match terminal escape sequences on purpose. */

export interface IssuedToken {
  token: string;
  /** How long the CLI said the token lasts, when it said so in a form we know. */
  validDays?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_VALID_DAYS = 365;

/** A long-lived token as `claude setup-token` prints it. */
const TOKEN_SHAPE = /^sk-ant-[A-Za-z0-9]+-[A-Za-z0-9_-]{40,}$/;

export function looksLikeToken(value: string): boolean {
  return TOKEN_SHAPE.test(value);
}

/** Hides every token in text that may end up in a log or on screen. */
export function maskTokens(text: string): string {
  return text.replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-…');
}

/**
 * Turns what a terminal program wrote into plain text. The CLI draws its
 * screen with cursor movements, so a cursor-forward becomes spaces and a
 * cursor-down becomes a line break; colours and other controls are dropped.
 */
export function toPlainText(raw: string): string {
  return raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[([0-9;?<>=]*)[ -/]*([@-~])/g, (_match, params: string, final: string) => {
      const count = Number.parseInt(params, 10);
      if (final === 'C') {
        return ' '.repeat(Number.isFinite(count) && count > 0 ? Math.min(count, 500) : 1);
      }
      if (final === 'B' || final === 'E' || final === 'H' || final === 'f') {
        return '\n';
      }
      return '';
    })
    .replace(/\x1b[()][0-9A-Za-z]/g, '')
    .replace(/\x1b[=>78DEMc]/g, '')
    .replace(/\r\n?/g, '\n');
}

function parseValidity(text: string): number | undefined {
  const match = /^(\d+)?(year|years|day|days)$/.exec(text.replace(/^an?(?=year|day)/, '1'));
  if (!match) {
    return undefined;
  }
  const count = match[1] === undefined ? 1 : Number(match[1]);
  return match[2].startsWith('year') ? count * 365 : count;
}

/**
 * Finds the token in the output of `claude setup-token`. The token comes
 * right after "Your OAuth token (valid for 1 year):". A narrow terminal can
 * break it over lines, so the search runs on the text with all white space
 * removed and stops at the sentence the CLI prints next.
 */
export function extractIssuedToken(raw: string): IssuedToken | undefined {
  const plain = toPlainText(raw);
  const compact = plain.replace(/\s+/g, '');
  const pattern =
    /YourOAuthtoken\(validfor([^)]*)\):(sk-ant-[A-Za-z0-9_-]+?)(?=Storethistoken|Youwon|Usethistoken|[^A-Za-z0-9_-]|$)/g;
  let found: IssuedToken | undefined;
  for (const match of compact.matchAll(pattern)) {
    if (looksLikeToken(match[2])) {
      found = { token: match[2], validDays: parseValidity(match[1]) };
    }
  }
  if (found) {
    return found;
  }
  // The wording may change in a later CLI: fall back to a token on a line of its own.
  const loose = [...plain.matchAll(/sk-ant-[A-Za-z0-9]+-[A-Za-z0-9_-]{40,}/g)].map((m) => m[0]);
  const last = loose.at(-1);
  return last !== undefined && looksLikeToken(last) ? { token: last } : undefined;
}

function compactText(raw: string): string {
  return toPlainText(raw).replace(/\s+/g, '');
}

/** True once the token has been printed in full: the CLI's next sentence has started. */
export function tokenOutputComplete(raw: string): boolean {
  return /YourOAuthtoken\(validfor[^)]*\):sk-ant-[A-Za-z0-9_-]+(?:Storethistoken|Youwon|Usethistoken)/.test(
    compactText(raw),
  );
}

/** True when the CLI reported that it created a token, whether or not it could be read. */
export function tokenWasCreated(raw: string): boolean {
  return compactText(raw).includes('tokencreatedsuccessfully');
}

export function expiryFor(issuedAt: number, validDays: number | undefined): number {
  return issuedAt + (validDays ?? DEFAULT_VALID_DAYS) * DAY_MS;
}
