import * as vscode from 'vscode';
import { activeExpiry, type ServerSnapshot } from './core/snapshot';
import { openIssue, openRepository } from './feedback';
import { untilText } from './format';
import { Keeper } from './keeper';
import { issueLongLived, markRevoked, openRevokePage, removeLongLived, renewLogin } from './renew';
import { StatusBar } from './status-bar';
import { RevocationNode, ServerNode, ServersView } from './view';

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const FOCUS_REFRESH_MIN_MS = 60 * 1000;

/** What the integration tests read. Not a public API. */
export interface SignInKeeperApi {
  refresh(): Promise<void>;
  snapshot(): ServerSnapshot | undefined;
  servers(): ServerSnapshot[];
  statusText(): string | undefined;
}

async function pickRenewal(keeper: Keeper, log: vscode.LogOutputChannel): Promise<void> {
  type Choice = vscode.QuickPickItem & { run: () => Promise<void> };
  const snapshot = keeper.snapshot;
  const items: Choice[] = [
    {
      label: `$(calendar) ${vscode.l10n.t('Issue a 1-year token')}`,
      description: snapshot?.longLived ? vscode.l10n.t('replaces the current one') : undefined,
      detail: vscode.l10n.t(
        'Lasts a year. Chat and coding only: Remote Control, Claude in Chrome and claude.ai connectors need the normal sign-in.',
      ),
      run: () => issueLongLived(keeper, log),
    },
    {
      label: `$(account) ${vscode.l10n.t('Sign in again normally')}`,
      description: vscode.l10n.t('about a month'),
      detail: snapshot?.longLived
        ? vscode.l10n.t('Runs “claude auth login”. The 1-year token is taken out of use.')
        : vscode.l10n.t('Runs “claude auth login”.'),
      run: () => renewLogin(keeper, log),
    },
  ];
  if (snapshot?.longLived?.source === 'settings') {
    items.push({
      label: `$(trash) ${vscode.l10n.t('Stop using the 1-year token')}`,
      detail: vscode.l10n.t('Goes back to the normal sign-in. Log the token out on claude.ai afterwards.'),
      run: () => removeLongLived(keeper, log),
    });
  }
  const choice = await vscode.window.showQuickPick(items, {
    title: vscode.l10n.t('Renew Claude Code’s sign-in on {0}', keeper.machine.label),
    placeHolder: vscode.l10n.t('Choose how Claude Code signs in on this machine'),
  });
  await choice?.run();
}

async function remindIfNeeded(keeper: Keeper, log: vscode.LogOutputChannel): Promise<void> {
  const level = keeper.level();
  const snapshot = keeper.snapshot;
  if (
    !snapshot ||
    snapshot.claudeInstalled === false ||
    (level !== 'warning' && level !== 'critical' && level !== 'expired')
  ) {
    return;
  }
  if (!(await keeper.shouldRemindToday())) {
    return;
  }
  const expiresAt = activeExpiry(snapshot);
  const what = snapshot.active === 'longLived' ? vscode.l10n.t('1-year token') : vscode.l10n.t('normal sign-in');
  const message =
    level === 'expired' || expiresAt === undefined
      ? vscode.l10n.t('Claude Code’s {0} on {1} has expired.', what, snapshot.label)
      : vscode.l10n.t(
          'Claude Code’s {0} on {1} ends soon ({2}).',
          what,
          snapshot.label,
          untilText(expiresAt, Date.now()),
        );
  const renew = vscode.l10n.t('Renew');
  const choice = await vscode.window.showWarningMessage(message, renew);
  if (choice === renew) {
    await pickRenewal(keeper, log);
  }
}

function stateName(keeper: Keeper): string {
  const snapshot = keeper.snapshot;
  if (!snapshot) {
    return 'not checked';
  }
  const parts = [
    `in use: ${snapshot.active}`,
    `level: ${keeper.level()}`,
    `1-year token: ${snapshot.longLived ? (snapshot.longLived.expiresAt !== undefined ? 'known' : 'unknown expiry') : 'none'}`,
    `sign-in: ${snapshot.login ? (snapshot.login.expiresAt !== undefined ? 'known' : 'no expiry recorded') : 'none'}`,
  ];
  if (snapshot.overrides.length > 0) {
    parts.push(`overrides: ${snapshot.overrides.join('+')}`);
  }
  if (snapshot.problem) {
    parts.push(`problem: ${snapshot.problem}`);
  }
  return parts.join(', ');
}

export function activate(context: vscode.ExtensionContext): SignInKeeperApi {
  const log = vscode.window.createOutputChannel('Sign-in Keeper for Claude Code', { log: true });
  const keeper = new Keeper(context, log);
  const view = new ServersView(keeper);
  const statusBar = new StatusBar(keeper);
  const version = (context.extension.packageJSON as { version?: string }).version ?? 'unknown';

  const tree = vscode.window.createTreeView('claudeCodeSignInKeeper.servers', {
    treeDataProvider: view,
    showCollapseAll: true,
  });

  let lastRefresh = 0;
  const refresh = async () => {
    lastRefresh = Date.now();
    await keeper.refresh();
    await remindIfNeeded(keeper, log);
  };

  const timer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);

  context.subscriptions.push(
    log,
    keeper,
    view,
    statusBar,
    tree,
    { dispose: () => clearInterval(timer) },
    tree.onDidChangeVisibility((event) => {
      if (event.visible) {
        void keeper.refresh();
      }
    }),
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused && Date.now() - lastRefresh > FOCUS_REFRESH_MIN_MS) {
        void refresh();
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('claudeCodeSignInKeeper')) {
        void keeper.refresh();
      }
    }),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.refresh', () => keeper.refresh()),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.renew', () => pickRenewal(keeper, log)),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.issueLongLived', () => issueLongLived(keeper, log)),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.renewLogin', () => renewLogin(keeper, log)),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.removeLongLived', () => removeLongLived(keeper, log)),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.openRevokePage', (node?: unknown) =>
      openRevokePage(keeper, node instanceof RevocationNode ? { ...node.revocation, here: node.here } : undefined),
    ),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.markRevoked', async (node?: unknown) => {
      if (node instanceof RevocationNode && node.here) {
        await markRevoked(keeper, node.revocation.fingerprint);
      }
    }),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.forgetServer', async (node?: unknown) => {
      if (node instanceof ServerNode && !node.current) {
        await keeper.forget(node.server.key);
      }
    }),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.showLog', () => log.show()),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.reportIssue', () =>
      openIssue('issue', version, stateName(keeper)),
    ),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.requestFeature', () =>
      openIssue('feature', version, stateName(keeper)),
    ),
    vscode.commands.registerCommand('claudeCodeSignInKeeper.openRepository', () => openRepository()),
  );

  void refresh();

  return {
    refresh: () => keeper.refresh(),
    snapshot: () => keeper.snapshot,
    servers: () => keeper.servers(),
    statusText: () => statusBar.visibleText,
  };
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}
