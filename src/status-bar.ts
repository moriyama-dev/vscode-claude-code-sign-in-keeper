import * as vscode from 'vscode';
import { activeExpiry, daysLeft, type ServerSnapshot } from './core/snapshot';
import { timeZone, untilText } from './format';
import type { Keeper } from './keeper';

export const SHOW_VIEW_COMMAND = 'workbench.view.extension.claudeCodeSignInKeeper';

function enabled(): boolean {
  return vscode.workspace.getConfiguration('claudeCodeSignInKeeper').get<boolean>('statusBar.enabled', true);
}

function text(snapshot: ServerSnapshot, now: number): string {
  const expiresAt = activeExpiry(snapshot);
  switch (snapshot.active) {
    case 'longLived':
      if (expiresAt === undefined) {
        return vscode.l10n.t('$(key) Claude 1y');
      }
      return expiresAt <= now
        ? vscode.l10n.t('$(key) Claude 1y · expired')
        : vscode.l10n.t('$(key) Claude 1y · {0}d', daysLeft(expiresAt, now, timeZone()));
    case 'login':
      if (expiresAt === undefined) {
        return vscode.l10n.t('$(key) Claude');
      }
      return expiresAt <= now
        ? vscode.l10n.t('$(key) Claude · expired')
        : vscode.l10n.t('$(key) Claude · {0}d', daysLeft(expiresAt, now, timeZone()));
    case 'override':
      return vscode.l10n.t('$(key) Claude · API key');
    default:
      return vscode.l10n.t('$(key) Claude · not signed in');
  }
}

function tooltip(snapshot: ServerSnapshot, now: number): vscode.MarkdownString {
  const lines = [`**${vscode.l10n.t('Claude Code sign-in on {0}', snapshot.label)}**`, ''];
  if (snapshot.longLived) {
    const state = snapshot.active === 'longLived' ? vscode.l10n.t('in use') : vscode.l10n.t('not in use');
    const until =
      snapshot.longLived.expiresAt !== undefined
        ? untilText(snapshot.longLived.expiresAt, now)
        : vscode.l10n.t('expiry unknown');
    lines.push(`- ${vscode.l10n.t('1-year token ({0}): {1}', state, until)}`);
  }
  if (snapshot.login) {
    const state = snapshot.active === 'login' ? vscode.l10n.t('in use') : vscode.l10n.t('backup');
    const until =
      snapshot.login.expiresAt !== undefined
        ? untilText(snapshot.login.expiresAt, now)
        : vscode.l10n.t('expiry not recorded');
    lines.push(`- ${vscode.l10n.t('Normal sign-in ({0}): {1}', state, until)}`);
  }
  if (snapshot.longLived && snapshot.login && snapshot.active === 'longLived') {
    lines.push('', vscode.l10n.t('The 1-year token takes precedence over the normal sign-in.'));
  }
  if (snapshot.active === 'override') {
    lines.push('', vscode.l10n.t('API settings take precedence: {0}', snapshot.overrides.join(', ')));
  }
  if (snapshot.revocations.length > 0) {
    lines.push('', vscode.l10n.t('An old 1-year token still needs to be logged out on claude.ai.'));
  }
  lines.push('', vscode.l10n.t('Click to open Sign-in Keeper.'));
  const markdown = new vscode.MarkdownString(lines.join('\n'));
  markdown.supportThemeIcons = false;
  return markdown;
}

export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    'claudeCodeSignInKeeper.status',
    vscode.StatusBarAlignment.Right,
    99,
  );
  private readonly subscriptions: vscode.Disposable[] = [];

  constructor(private readonly keeper: Keeper) {
    this.item.name = vscode.l10n.t('Claude Code Sign-in');
    this.item.command = SHOW_VIEW_COMMAND;
    this.subscriptions.push(
      keeper.onDidChange(() => this.update()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('claudeCodeSignInKeeper')) {
          this.update();
        }
      }),
    );
    this.update();
  }

  update(): void {
    const snapshot = this.keeper.snapshot;
    // A machine without Claude Code has nothing to show.
    if (!enabled() || !snapshot || (snapshot.active === 'none' && snapshot.claudeInstalled === false)) {
      this.item.hide();
      return;
    }
    const now = Date.now();
    this.item.text = text(snapshot, now);
    this.item.tooltip = tooltip(snapshot, now);
    const level = this.keeper.level(now);
    this.item.backgroundColor =
      level === 'critical' || level === 'expired' || snapshot.active === 'none'
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : level === 'warning'
          ? new vscode.ThemeColor('statusBarItem.warningBackground')
          : undefined;
    this.item.show();
  }

  /** What the item shows, for the tests. */
  get visibleText(): string | undefined {
    const snapshot = this.keeper.snapshot;
    if (!enabled() || !snapshot || (snapshot.active === 'none' && snapshot.claudeInstalled === false)) {
      return undefined;
    }
    return this.item.text;
  }

  dispose(): void {
    this.item.dispose();
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
  }
}
