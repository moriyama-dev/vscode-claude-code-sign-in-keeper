import { createHash } from 'node:crypto';
import * as path from 'node:path';

export type Environment = Record<string, string | undefined>;

/** Claude Code's config folder: `$CLAUDE_CONFIG_DIR`, or `~/.claude`. */
export function claudeConfigDir(env: Environment, home: string): string {
  const configured = env.CLAUDE_CONFIG_DIR;
  if (configured !== undefined && configured !== '') {
    return path.resolve(home, configured).normalize('NFC');
  }
  return path.join(home, '.claude').normalize('NFC');
}

export function credentialsFile(env: Environment, home: string): string {
  const secureDir = env.CLAUDE_SECURESTORAGE_CONFIG_DIR;
  if (secureDir !== undefined) {
    return path.join(secureDir === '' ? path.join(home, '.claude') : secureDir, '.credentials.json');
  }
  return path.join(claudeConfigDir(env, home), '.credentials.json');
}

export function settingsFile(env: Environment, home: string): string {
  return path.join(claudeConfigDir(env, home), 'settings.json');
}

/**
 * The macOS keychain item Claude Code keeps its sign-in in. A custom config
 * folder gets its own item, named with a short hash of the folder, the same
 * way the CLI names it.
 */
export function keychainService(env: Environment, home: string): string {
  const secureDir = env.CLAUDE_SECURESTORAGE_CONFIG_DIR;
  const plain = secureDir !== undefined ? secureDir === '' : !env.CLAUDE_CONFIG_DIR;
  if (plain) {
    return 'Claude Code-credentials';
  }
  const folder = secureDir !== undefined ? secureDir.normalize('NFC') : claudeConfigDir(env, home);
  const hash = createHash('sha256').update(folder).digest('hex').slice(0, 8);
  return `Claude Code-credentials-${hash}`;
}

export function keychainAccount(env: Environment, username: string): string {
  const name = env.USER || username;
  return /^[a-zA-Z0-9._-]+$/.test(name) ? name : 'claude-code-user';
}

/** Where this extension keeps its own record of issued tokens, shared by every editor that connects. */
export function keeperDataDir(platform: string, env: Environment, home: string): string {
  const name = 'claude-code-sign-in-keeper';
  if (platform === 'win32') {
    return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), name);
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', name);
  }
  const config =
    env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(config, name);
}
