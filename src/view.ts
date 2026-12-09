import * as vscode from 'vscode';
import { levelOf, type Level, type Revocation, type ServerSnapshot } from './core/snapshot';
import { formatDateTime, timeZone, untilText } from './format';
import { warningDays, type Keeper } from './keeper';

export class ServerNode extends vscode.TreeItem {
  constructor(
    readonly server: ServerSnapshot,
    readonly current: boolean,
  ) {
    super(server.label, current ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
    this.id = `server:${server.key}`;
    this.contextValue = current ? 'currentServer' : 'otherServer';
    this.iconPath = new vscode.ThemeIcon(server.remoteName ? 'remote' : 'device-desktop');
    this.description = current
      ? vscode.l10n.t('this window · {0}', methodName(server))
      : vscode.l10n.t('checked {0}', formatDateTime(server.checkedAt));
    this.tooltip = `${server.key}${server.remoteName ? ` (${server.remoteName})` : ''}`;
  }
}

export class RevocationNode extends vscode.TreeItem {
  constructor(
    readonly server: ServerSnapshot,
    readonly revocation: Revocation,
    readonly here: boolean,
  ) {
    super(vscode.l10n.t('Log out on claude.ai'), vscode.TreeItemCollapsibleState.None);
    this.id = `revocation:${server.key}:${revocation.fingerprint}`;
    this.contextValue = here ? 'revocationHere' : 'revocationElsewhere';
    this.iconPath = new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground'));
    this.description =
      revocation.issuedAt !== undefined
        ? vscode.l10n.t('old 1-year token, signed in at {0}', formatDateTime(revocation.issuedAt))
        : vscode.l10n.t('old 1-year token, issued outside this extension');
    this.tooltip = vscode.l10n.t(
      'This token is no longer used here but still works until you log it out on claude.ai (Settings → Account → the list of places you are logged in, its Claude Code token entry).',
    );
  }
}

class DetailNode extends vscode.TreeItem {
  constructor(label: string, description: string | undefined, icon: vscode.ThemeIcon, tooltip?: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.iconPath = icon;
    this.tooltip = tooltip;
  }
}

type Node = ServerNode | RevocationNode | DetailNode;

export function methodName(server: ServerSnapshot): string {
  switch (server.active) {
    case 'longLived':
      return vscode.l10n.t('1-year token in use');
    case 'login':
      return vscode.l10n.t('normal sign-in in use');
    case 'override':
      return vscode.l10n.t('API settings in use');
    default:
      return vscode.l10n.t('not signed in');
  }
}

export function levelIcon(level: Level): vscode.ThemeIcon {
  switch (level) {
    case 'ok':
      return new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed'));
    case 'warning':
      return new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground'));
    case 'critical':
    case 'expired':
      return new vscode.ThemeIcon('error', new vscode.ThemeColor('list.errorForeground'));
    default:
      return new vscode.ThemeIcon('question');
  }
}

/** The lines under a machine: both credentials with their expiry, which one is used, and what to do next. */
export function detailNodes(server: ServerSnapshot, here: boolean, now: number): Node[] {
  const nodes: Node[] = [];
  const days = warningDays();
  const both = server.longLived !== undefined && server.login !== undefined;

  if (server.longLived) {
    const inUse = server.active === 'longLived';
    const label = inUse ? vscode.l10n.t('1-year token (in use)') : vscode.l10n.t('1-year token');
    const expiresAt = server.longLived.expiresAt;
    const description =
      expiresAt !== undefined
        ? untilText(expiresAt, now)
        : vscode.l10n.t('expiry unknown: issued outside this extension');
    const tooltip = [
      server.longLived.issuedAt !== undefined
        ? vscode.l10n.t('Issued {0}.', formatDateTime(server.longLived.issuedAt))
        : undefined,
      server.longLived.source === 'environment'
        ? vscode.l10n.t('Set in the environment variable CLAUDE_CODE_OAUTH_TOKEN, outside Claude Code’s settings.')
        : vscode.l10n.t('Stored in Claude Code’s settings.json (env.CLAUDE_CODE_OAUTH_TOKEN).'),
      vscode.l10n.t(
        'Works for chat and coding. Remote Control, Claude in Chrome and claude.ai connectors need the normal sign-in.',
      ),
    ]
      .filter(Boolean)
      .join('\n');
    nodes.push(new DetailNode(label, description, levelIcon(levelOf(expiresAt, now, days, timeZone())), tooltip));
  }

  if (server.login) {
    const inUse = server.active === 'login';
    const label = inUse
      ? vscode.l10n.t('Normal sign-in (in use)')
      : both
        ? vscode.l10n.t('Normal sign-in (backup)')
        : vscode.l10n.t('Normal sign-in');
    const expiresAt = server.login.expiresAt;
    const description =
      expiresAt !== undefined ? untilText(expiresAt, now) : vscode.l10n.t('expiry not recorded by this Claude Code');
    nodes.push(
      new DetailNode(
        label,
        description,
        inUse || !both ? levelIcon(levelOf(expiresAt, now, days, timeZone())) : new vscode.ThemeIcon('circle-outline'),
        vscode.l10n.t(
          'The sign-in from “claude auth login” or /login. It lasts about a month and is not extended by using Claude Code.',
        ),
      ),
    );
  } else if (server.active !== 'override') {
    nodes.push(
      new DetailNode(vscode.l10n.t('Normal sign-in'), vscode.l10n.t('none'), new vscode.ThemeIcon('circle-slash')),
    );
  }

  if (both && server.active === 'longLived') {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('The 1-year token takes precedence over the normal sign-in.'),
        undefined,
        new vscode.ThemeIcon('info'),
        vscode.l10n.t(
          'Claude Code uses CLAUDE_CODE_OAUTH_TOKEN before the stored sign-in. The normal sign-in is kept as it is.',
        ),
      ),
    );
  }
  if (server.active === 'override') {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('API settings take precedence: {0}', server.overrides.join(', ')),
        undefined,
        new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground')),
        vscode.l10n.t(
          'Claude Code uses these settings before any claude.ai sign-in, so neither the 1-year token nor the normal sign-in is used.',
        ),
      ),
    );
  }
  if (server.active === 'none' && server.claudeInstalled === false) {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('Claude Code is not installed here.'),
        undefined,
        new vscode.ThemeIcon('info'),
        vscode.l10n.t('Install the Claude Code extension or its command-line tool on this machine to use it here.'),
      ),
    );
  } else if (server.active === 'none') {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('Claude Code is not signed in here.'),
        vscode.l10n.t('use Renew'),
        new vscode.ThemeIcon('error', new vscode.ThemeColor('list.errorForeground')),
      ),
    );
  }
  for (const revocation of server.revocations) {
    nodes.push(new RevocationNode(server, revocation, here));
  }
  if (server.problem) {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('Some information could not be read'),
        server.problem,
        new vscode.ThemeIcon('warning', new vscode.ThemeColor('list.warningForeground')),
        vscode.l10n.t('See “Show Log” for details.'),
      ),
    );
  }
  if (!here) {
    nodes.push(
      new DetailNode(
        vscode.l10n.t('As of {0}', formatDateTime(server.checkedAt)),
        vscode.l10n.t('connect to this machine to update'),
        new vscode.ThemeIcon('history'),
      ),
    );
  }
  return nodes;
}

export class ServersView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly subscription: vscode.Disposable;

  constructor(private readonly keeper: Keeper) {
    this.subscription = keeper.onDidChange(() => this.changed.fire(undefined));
  }

  getTreeItem(element: Node): vscode.TreeItem {
    return element;
  }

  getChildren(element?: Node): Node[] {
    if (!element) {
      return this.keeper.servers().map((server) => new ServerNode(server, server.key === this.keeper.machine.key));
    }
    if (element instanceof ServerNode) {
      return detailNodes(element.server, element.current, Date.now());
    }
    return [];
  }

  dispose(): void {
    this.subscription.dispose();
    this.changed.dispose();
  }
}
