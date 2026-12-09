import * as path from 'node:path';
import { overridesInEnvironment, readSettingsAuth, TOKEN_VARIABLE } from '../core/settings-env';
import { decideActive, type LongLivedState, type ServerSnapshot } from '../core/snapshot';
import {
  findRecord,
  fingerprint,
  parseStore,
  pendingRevocations,
  serializeStore,
  type TokenStore,
} from '../core/token-store';
import { readTextIfExists, writeTextAtomic } from './files';
import { readLogin } from './login-reader';
import { keeperDataDir, settingsFile, type Environment } from './paths';

/** Who and where: everything about the machine that does not come from its files. */
export interface MachineContext {
  key: string;
  label: string;
  remoteName?: string;
  platform: string;
  env: Environment;
  home: string;
  username: string;
}

export interface MachineState {
  snapshot: ServerSnapshot;
  /** The token currently in Claude Code's settings. Kept in memory, never stored or shown. */
  settingsToken?: string;
}

function storeFile(context: MachineContext): string {
  return path.join(keeperDataDir(context.platform, context.env, context.home), 'tokens.json');
}

export async function loadStore(context: MachineContext): Promise<TokenStore> {
  try {
    return parseStore(await readTextIfExists(storeFile(context)));
  } catch {
    return parseStore(undefined);
  }
}

export async function saveStore(context: MachineContext, store: TokenStore): Promise<void> {
  await writeTextAtomic(storeFile(context), serializeStore(store));
}

export function settingsPath(context: MachineContext): string {
  return settingsFile(context.env, context.home);
}

/** Reads this machine's credentials and settings into a snapshot. */
export async function readMachineState(context: MachineContext, now: number): Promise<MachineState> {
  const problems: string[] = [];

  let settingsToken: string | undefined;
  let overrides = overridesInEnvironment(context.env);
  try {
    const auth = readSettingsAuth(await readTextIfExists(settingsPath(context)));
    settingsToken = auth.token;
    overrides = [...new Set([...auth.overrides, ...overrides])];
  } catch {
    problems.push('settingsUnreadable');
  }

  const store = await loadStore(context);
  let longLived: LongLivedState | undefined;
  const environmentToken = context.env[TOKEN_VARIABLE];
  const token = settingsToken ?? (environmentToken ? environmentToken : undefined);
  if (token !== undefined) {
    const record = findRecord(store, fingerprint(token));
    longLived = {
      source: settingsToken !== undefined ? 'settings' : 'environment',
      issuedAt: record?.issuedAt,
      expiresAt: record?.expiresAt,
    };
  }

  const login = await readLogin(context);
  if (login.problem) {
    problems.push(login.problem);
  }

  const snapshot: ServerSnapshot = {
    key: context.key,
    label: context.label,
    remoteName: context.remoteName,
    platform: context.platform,
    checkedAt: now,
    active: decideActive(overrides, longLived !== undefined, login.record !== undefined),
    overrides,
    longLived,
    login: login.record ? { expiresAt: login.record.expiresAt } : undefined,
    revocations: pendingRevocations(store, now).map((record) => ({
      fingerprint: record.fingerprint,
      issuedAt: record.issuedAt,
      removedAt: record.removedAt,
    })),
    problem: problems.length > 0 ? problems.join(',') : undefined,
  };
  return { snapshot, settingsToken };
}
