import * as vscode from 'vscode';
import { CLAUDE_CODE_EXTENSION_ID } from './claude-extension';
import { readSettingsAuth, SettingsFormatError, withToken } from './core/settings-env';
import {
  expiryFor,
  extractIssuedToken,
  looksLikeToken,
  tokenOutputComplete,
  tokenWasCreated,
} from './core/token-output';
import { fingerprint, withIssued, withRemoved, withRevoked } from './core/token-store';
import { formatDate, formatDateTime } from './format';
import type { Keeper } from './keeper';
import { authMethod, verifyToken } from './platform/claude-cli';
import { readTextIfExists, writeTextAtomic } from './platform/files';
import { readLogin } from './platform/login-reader';
import { loadStore, saveStore, settingsPath } from './platform/machine';
import { canRecord, openKeptTerminal, runInTerminal } from './terminal-run';

/** claude.ai's account settings, where Claude Code sign-ins are listed and can be logged out. */
export const REVOKE_URL = 'https://claude.ai/new#settings/account';

interface ObtainedToken {
  token?: string;
  validDays?: number;
  /** The CLI said it created a token: if it could not be read, the user should sign it out. */
  created: boolean;
}

/** One renewal at a time: two at once would race on the same settings file. */
let busy = false;

async function exclusive(task: () => Promise<void>): Promise<void> {
  if (busy) {
    void vscode.window.showInformationMessage(vscode.l10n.t('A renewal is already in progress.'));
    return;
  }
  busy = true;
  try {
    await task();
  } finally {
    busy = false;
  }
}

async function requireClaude(keeper: Keeper): Promise<string | undefined> {
  const claude = await keeper.claudePath();
  if (claude) {
    return claude;
  }
  const install = vscode.l10n.t('Install Claude Code');
  const choice = await vscode.window.showErrorMessage(
    vscode.l10n.t(
      'Claude Code is not installed on {0}. Install the Claude Code extension or its command-line tool first.',
      keeper.machine.label,
    ),
    install,
  );
  if (choice === install) {
    await vscode.commands.executeCommand('workbench.extensions.search', CLAUDE_CODE_EXTENSION_ID);
  }
  return undefined;
}

/** The sentence that tells the user which claude.ai sign-in to log out. */
export function revocationHint(issuedAt: number | undefined, removedAt: number | undefined): string {
  if (issuedAt !== undefined) {
    return vscode.l10n.t(
      'On claude.ai, open Settings → Account → the list of places you are logged in. Find the Claude Code token signed in at about {0} (claude.ai may show a minute later), possibly on a later page (the plain “Claude Code” entries are normal sign-ins), and choose “…” → Log out.',
      formatDateTime(issuedAt),
    );
  }
  return vscode.l10n.t(
    'On claude.ai, open Settings → Account → the list of places you are logged in, and look for the Claude Code token entries (the plain “Claude Code” entries are normal sign-ins). This token was not issued by this extension, so its sign-in time is not known; it was taken out of use on {0}.',
    removedAt !== undefined ? formatDateTime(removedAt) : '—',
  );
}

async function offerRevocation(keeper: Keeper, message: string, print: string, issuedAt?: number, removedAt?: number) {
  const open = vscode.l10n.t('Open claude.ai');
  const choice = await vscode.window.showInformationMessage(message, open);
  if (choice === open) {
    await openRevokePage(keeper, { fingerprint: print, issuedAt, removedAt, here: true });
  }
}

async function obtainToken(claude: string): Promise<ObtainedToken> {
  const name = vscode.l10n.t('Claude Code: 1-year token');
  if (await canRecord()) {
    const result = await runInTerminal({
      name,
      claude,
      args: ['setup-token'],
      record: true,
      isFinished: tokenOutputComplete,
    });
    const output = result.output ?? '';
    const found = extractIssuedToken(output);
    return { token: found?.token, validDays: found?.validDays, created: tokenWasCreated(output) };
  }

  // Windows: the terminal cannot be recorded, so the user copies the token from it.
  const terminal = openKeptTerminal(name, claude, ['setup-token']);
  try {
    const paste = vscode.l10n.t('Paste the token');
    const choice = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        'Approve in the browser. When the terminal shows the new token, copy it and choose “Paste the token”.',
      ),
      paste,
    );
    if (choice !== paste) {
      return { created: false };
    }
    const value = await vscode.window.showInputBox({
      title: name,
      prompt: vscode.l10n.t('Paste the token that the terminal shows (it starts with sk-ant-).'),
      password: true,
      ignoreFocusOut: true,
      validateInput: (text) =>
        looksLikeToken(text.trim())
          ? undefined
          : vscode.l10n.t('This does not look like a token from claude setup-token.'),
    });
    return value ? { token: value.trim(), created: true } : { created: true };
  } finally {
    terminal.dispose();
  }
}

async function readSettingsText(keeper: Keeper): Promise<string | undefined> {
  return readTextIfExists(settingsPath(keeper.machine));
}

function settingsError(error: unknown): string {
  return error instanceof SettingsFormatError
    ? vscode.l10n.t(
        'Claude Code’s settings file is not valid JSON, so it was left unchanged. Fix the file and try again.',
      )
    : vscode.l10n.t('Claude Code’s settings file could not be written: {0}', String(error));
}

export function issueLongLived(keeper: Keeper, log: vscode.LogOutputChannel): Promise<void> {
  return exclusive(async () => {
    const claude = await requireClaude(keeper);
    if (!claude) {
      return;
    }
    const issue = vscode.l10n.t('Issue the token');
    const confirmed = await vscode.window.showWarningMessage(
      vscode.l10n.t('Issue a 1-year token for Claude Code on {0}?', keeper.machine.label),
      {
        modal: true,
        detail: vscode.l10n.t(
          'A terminal opens and your browser asks you to approve. Claude Code on this machine then uses the new token for a year. The token works for chat and coding only: Remote Control, Claude in Chrome and claude.ai connectors need the normal sign-in. The normal sign-in stays on the machine as it is.',
        ),
      },
      issue,
    );
    if (confirmed !== issue) {
      return;
    }

    const issuedAt = Date.now();
    log.info(`Issuing a 1-year token on ${keeper.machine.label}`);
    let obtained: ObtainedToken;
    try {
      obtained = await obtainToken(claude);
    } catch (error) {
      log.error(`Could not run claude setup-token: ${String(error)}`);
      void vscode.window.showErrorMessage(vscode.l10n.t('Could not run claude setup-token: {0}', String(error)));
      return;
    }
    if (!obtained.token) {
      if (obtained.created) {
        log.warn('The CLI created a token, but it could not be read.');
        void vscode.window.showWarningMessage(
          vscode.l10n.t('A token was created but could not be read, so nothing was changed.') +
            ' ' +
            revocationHint(issuedAt, undefined),
        );
      } else {
        log.info('No token was issued.');
      }
      return;
    }
    const token = obtained.token;
    const print = fingerprint(token);

    const check = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Checking the new token…') },
      () => verifyToken(claude, token),
    );
    if (!check.ok) {
      log.warn(`The new token did not answer: ${check.detail ?? 'no detail'}`);
      const keep = vscode.l10n.t('Use it anyway');
      const choice = await vscode.window.showWarningMessage(
        vscode.l10n.t('The new token did not work in a test ({0}). Use it anyway?', check.detail ?? '—'),
        { modal: true, detail: revocationHint(issuedAt, undefined) },
        keep,
      );
      if (choice !== keep) {
        return;
      }
    }

    let previous: string | undefined;
    try {
      const text = await readSettingsText(keeper);
      previous = readSettingsAuth(text).token;
      await writeTextAtomic(settingsPath(keeper.machine), withToken(text, token));
    } catch (error) {
      log.error(`Could not save the token: ${String(error)}`);
      void vscode.window.showErrorMessage(settingsError(error) + ' ' + revocationHint(issuedAt, undefined));
      return;
    }

    const now = Date.now();
    let store = withIssued(await loadStore(keeper.machine), {
      fingerprint: print,
      issuedAt,
      expiresAt: expiryFor(issuedAt, obtained.validDays),
    });
    const previousPrint = previous !== undefined ? fingerprint(previous) : undefined;
    if (previousPrint !== undefined && previousPrint !== print) {
      store = withRemoved(store, previousPrint, now);
    }
    await saveStore(keeper.machine, store);
    log.info(`Saved a 1-year token issued at ${new Date(issuedAt).toISOString()} (fingerprint ${print})`);
    await keeper.refresh();

    const method = await authMethod(claude);
    if (method !== undefined && method !== 'oauth_token') {
      log.warn(`Claude Code reports sign-in method ${method} after the change.`);
      void vscode.window.showWarningMessage(
        vscode.l10n.t(
          'The token was saved, but Claude Code still uses another sign-in method ({0}). Check the API key settings shown in Sign-in Keeper.',
          method,
        ),
      );
    }

    const expiresAt = expiryFor(issuedAt, obtained.validDays);
    const done = vscode.l10n.t(
      'Claude Code on {0} now uses a 1-year token, valid until {1}. New Claude Code sessions use it; restart sessions that are already open.',
      keeper.machine.label,
      formatDate(expiresAt),
    );
    if (previousPrint !== undefined && previousPrint !== print) {
      const old = store.tokens.find((record) => record.fingerprint === previousPrint);
      await offerRevocation(
        keeper,
        done + ' ' + vscode.l10n.t('The old 1-year token still works until you log it out on claude.ai.'),
        previousPrint,
        old?.issuedAt,
        now,
      );
    } else {
      void vscode.window.showInformationMessage(done);
    }
  });
}

export function renewLogin(keeper: Keeper, log: vscode.LogOutputChannel): Promise<void> {
  return exclusive(async () => {
    const claude = await requireClaude(keeper);
    if (!claude) {
      return;
    }
    let text: string | undefined;
    let longLived: string | undefined;
    try {
      text = await readSettingsText(keeper);
      longLived = readSettingsAuth(text).token;
    } catch (error) {
      void vscode.window.showErrorMessage(settingsError(error));
      return;
    }

    const signIn = vscode.l10n.t('Sign in');
    const detail = [
      vscode.l10n.t(
        'A terminal opens with “claude auth login” and your browser asks you to approve. The new sign-in lasts about a month.',
      ),
    ];
    if (longLived !== undefined) {
      detail.push(
        vscode.l10n.t(
          'The 1-year token is taken out of Claude Code’s settings first, so that the normal sign-in is used. If signing in fails, it is put back.',
        ),
      );
    }
    const confirmed = await vscode.window.showWarningMessage(
      vscode.l10n.t('Sign in to Claude Code again on {0}?', keeper.machine.label),
      { modal: true, detail: detail.join('\n\n') },
      signIn,
    );
    if (confirmed !== signIn) {
      return;
    }

    const before = (await readLogin(keeper.machine)).record?.expiresAt;
    if (longLived !== undefined) {
      try {
        await writeTextAtomic(settingsPath(keeper.machine), withToken(text, undefined));
      } catch (error) {
        void vscode.window.showErrorMessage(settingsError(error));
        return;
      }
    }

    log.info(`Signing in again on ${keeper.machine.label}`);
    let exitCode: number | undefined;
    try {
      exitCode = (
        await runInTerminal({
          name: vscode.l10n.t('Claude Code: sign in'),
          claude,
          args: ['auth', 'login'],
          record: false,
        })
      ).exitCode;
    } catch (error) {
      log.error(`Could not run claude auth login: ${String(error)}`);
    }

    const after = (await readLogin(keeper.machine)).record;
    const renewed =
      after !== undefined &&
      (after.expiresAt !== undefined ? before === undefined || after.expiresAt > before : exitCode === 0);
    if (!renewed) {
      if (longLived !== undefined) {
        try {
          await writeTextAtomic(settingsPath(keeper.machine), withToken(await readSettingsText(keeper), longLived));
        } catch (error) {
          log.error(`Could not put the 1-year token back: ${String(error)}`);
        }
      }
      log.warn('Signing in did not finish.');
      await keeper.refresh();
      void vscode.window.showWarningMessage(
        longLived !== undefined
          ? vscode.l10n.t('Signing in did not finish. The 1-year token is in use again.')
          : vscode.l10n.t('Signing in did not finish. Nothing was changed.'),
      );
      return;
    }

    const now = Date.now();
    let removed: { print: string; issuedAt?: number } | undefined;
    if (longLived !== undefined) {
      const print = fingerprint(longLived);
      const store = withRemoved(await loadStore(keeper.machine), print, now);
      await saveStore(keeper.machine, store);
      removed = { print, issuedAt: store.tokens.find((record) => record.fingerprint === print)?.issuedAt };
    }
    log.info('Signed in again.');
    await keeper.refresh();

    const done =
      after.expiresAt !== undefined
        ? vscode.l10n.t(
            'Claude Code on {0} is signed in again, until {1}.',
            keeper.machine.label,
            formatDate(after.expiresAt),
          )
        : vscode.l10n.t('Claude Code on {0} is signed in again.', keeper.machine.label);
    if (removed) {
      await offerRevocation(
        keeper,
        done +
          ' ' +
          vscode.l10n.t(
            'The 1-year token is no longer used here, but it still works until you log it out on claude.ai.',
          ),
        removed.print,
        removed.issuedAt,
        now,
      );
    } else {
      void vscode.window.showInformationMessage(done);
    }
  });
}

export function removeLongLived(keeper: Keeper, log: vscode.LogOutputChannel): Promise<void> {
  return exclusive(async () => {
    let text: string | undefined;
    let token: string | undefined;
    try {
      text = await readSettingsText(keeper);
      token = readSettingsAuth(text).token;
    } catch (error) {
      void vscode.window.showErrorMessage(settingsError(error));
      return;
    }
    if (token === undefined) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t('Claude Code’s settings on {0} have no 1-year token.', keeper.machine.label),
      );
      return;
    }
    const login = (await readLogin(keeper.machine)).record;
    const loginValid = login !== undefined && (login.expiresAt === undefined || login.expiresAt > Date.now());
    const remove = vscode.l10n.t('Stop using it');
    const confirmed = await vscode.window.showWarningMessage(
      vscode.l10n.t('Stop using the 1-year token on {0}?', keeper.machine.label),
      {
        modal: true,
        detail: loginValid
          ? vscode.l10n.t(
              'Claude Code goes back to the normal sign-in. The token itself keeps working until you log it out on claude.ai.',
            )
          : vscode.l10n.t(
              'There is no valid normal sign-in on this machine, so Claude Code will ask you to sign in. The token itself keeps working until you log it out on claude.ai.',
            ),
      },
      remove,
    );
    if (confirmed !== remove) {
      return;
    }
    try {
      await writeTextAtomic(settingsPath(keeper.machine), withToken(text, undefined));
    } catch (error) {
      void vscode.window.showErrorMessage(settingsError(error));
      return;
    }
    const now = Date.now();
    const print = fingerprint(token);
    const store = withRemoved(await loadStore(keeper.machine), print, now);
    await saveStore(keeper.machine, store);
    log.info(`Took the 1-year token (fingerprint ${print}) out of Claude Code's settings.`);
    await keeper.refresh();
    await offerRevocation(
      keeper,
      vscode.l10n.t('Claude Code on {0} no longer uses the 1-year token.', keeper.machine.label),
      print,
      store.tokens.find((record) => record.fingerprint === print)?.issuedAt,
      now,
    );
  });
}

export interface RevocationTarget {
  fingerprint: string;
  issuedAt?: number;
  removedAt?: number;
  /** The record belongs to the machine this window runs on, so it can be marked as done. */
  here: boolean;
}

export async function openRevokePage(keeper: Keeper, target?: RevocationTarget): Promise<void> {
  const pending = keeper.snapshot?.revocations ?? [];
  const chosen: RevocationTarget | undefined =
    target ?? (pending.length > 0 ? { ...pending[pending.length - 1], here: true } : undefined);
  await vscode.env.openExternal(vscode.Uri.parse(REVOKE_URL));
  if (!chosen) {
    void vscode.window.showInformationMessage(
      vscode.l10n.t(
        'On claude.ai, open Settings → Account → the list of places you are logged in. A 1-year token shows up as a Claude Code token, possibly on a later page (the plain “Claude Code” entries are normal sign-ins). Choose “…” → Log out on it.',
      ),
    );
    return;
  }
  const doneLabel = vscode.l10n.t('I logged it out');
  const choice = await vscode.window.showInformationMessage(
    revocationHint(chosen.issuedAt, chosen.removedAt),
    ...(chosen.here ? [doneLabel] : []),
  );
  if (choice === doneLabel) {
    await markRevoked(keeper, chosen.fingerprint);
  }
}

export async function markRevoked(keeper: Keeper, print: string): Promise<void> {
  await saveStore(keeper.machine, withRevoked(await loadStore(keeper.machine), print));
  await keeper.refresh();
}
