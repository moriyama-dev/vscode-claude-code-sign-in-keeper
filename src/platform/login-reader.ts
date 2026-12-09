import { parseLoginRecord, type LoginRecord } from '../core/credentials';
import { readTextIfExists } from './files';
import { credentialsFile, keychainAccount, keychainService, type Environment } from './paths';
import { run } from './run';

/** `security` exits with 44 when the keychain has no such item. */
const KEYCHAIN_ITEM_NOT_FOUND = 44;

export interface LoginReadResult {
  record?: LoginRecord;
  /** A short, non-secret reason, when the sign-in could not be read. */
  problem?: string;
}

export interface LoginReadOptions {
  platform: string;
  env: Environment;
  home: string;
  username: string;
}

async function readKeychain(options: LoginReadOptions): Promise<LoginReadResult | undefined> {
  const result = await run(
    '/usr/bin/security',
    [
      'find-generic-password',
      '-a',
      keychainAccount(options.env, options.username),
      '-w',
      '-s',
      keychainService(options.env, options.home),
    ],
    { timeoutMs: 10_000 },
  );
  if (result.code === 0) {
    const record = parseLoginRecord(result.stdout.trim());
    return record ? { record } : undefined;
  }
  if (result.code === KEYCHAIN_ITEM_NOT_FOUND) {
    return undefined;
  }
  return { problem: result.timedOut ? 'keychainTimedOut' : 'keychainUnreadable' };
}

/**
 * Reads when the claude.ai sign-in ends. On macOS Claude Code keeps it in the
 * keychain and falls back to the file, so both are read; elsewhere it is the
 * file. Only the dates are kept from what is read.
 */
export async function readLogin(options: LoginReadOptions): Promise<LoginReadResult> {
  let keychainProblem: string | undefined;
  if (options.platform === 'darwin') {
    const fromKeychain = await readKeychain(options);
    if (fromKeychain?.record) {
      return fromKeychain;
    }
    keychainProblem = fromKeychain?.problem;
  }
  try {
    const text = await readTextIfExists(credentialsFile(options.env, options.home));
    const record = text === undefined ? undefined : parseLoginRecord(text);
    if (record) {
      return { record };
    }
  } catch {
    return { problem: 'credentialsUnreadable' };
  }
  return keychainProblem ? { problem: keychainProblem } : {};
}
