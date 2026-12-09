/** The variable Claude Code reads a long-lived token from. */
export const TOKEN_VARIABLE = 'CLAUDE_CODE_OAUTH_TOKEN';

/**
 * Settings that Claude Code uses before `CLAUDE_CODE_OAUTH_TOKEN`, in its
 * documented order. When one of them is set, neither the long-lived token
 * nor the claude.ai sign-in is used.
 */
export const OVERRIDING_VARIABLES = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
] as const;

export class SettingsFormatError extends Error {
  constructor() {
    super('The Claude Code settings file is not a JSON object.');
    this.name = 'SettingsFormatError';
  }
}

export interface SettingsAuth {
  /** The long-lived token in `env`, when there is one. Kept in memory only. */
  token?: string;
  /** Names of the settings that take precedence over any claude.ai credential. */
  overrides: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObject(text: string | undefined): Record<string, unknown> {
  if (text === undefined || text.trim() === '') {
    return {};
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SettingsFormatError();
  }
  if (!isRecord(data)) {
    throw new SettingsFormatError();
  }
  return data;
}

function isSet(value: unknown): boolean {
  return typeof value === 'string' ? value.length > 0 : value !== undefined && value !== null && value !== false;
}

/** Reads the parts of `settings.json` that decide how Claude Code signs in. Throws `SettingsFormatError`. */
export function readSettingsAuth(text: string | undefined): SettingsAuth {
  const data = parseObject(text);
  const env = isRecord(data.env) ? data.env : {};
  const overrides: string[] = OVERRIDING_VARIABLES.filter((name) => isSet(env[name]));
  if (isSet(data.apiKeyHelper)) {
    overrides.push('apiKeyHelper');
  }
  const token = env[TOKEN_VARIABLE];
  return {
    token: typeof token === 'string' && token.length > 0 ? token : undefined,
    overrides,
  };
}

/** Names of the overriding variables set in an environment (the extension host's own, for example). */
export function overridesInEnvironment(env: Record<string, string | undefined>): string[] {
  return OVERRIDING_VARIABLES.filter((name) => isSet(env[name]));
}

/**
 * Returns the settings text with `env.CLAUDE_CODE_OAUTH_TOKEN` set to
 * `token`, or removed when `token` is `undefined`. Every other key keeps its
 * value and its place. Throws `SettingsFormatError`.
 */
export function withToken(text: string | undefined, token: string | undefined): string {
  const data = parseObject(text);
  const env = isRecord(data.env) ? { ...data.env } : {};
  if (token === undefined) {
    delete env[TOKEN_VARIABLE];
  } else {
    env[TOKEN_VARIABLE] = token;
  }
  if (Object.keys(env).length > 0) {
    data.env = env;
  } else {
    delete data.env;
  }
  return `${JSON.stringify(data, null, 2)}\n`;
}
