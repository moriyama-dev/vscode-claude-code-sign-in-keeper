import * as vscode from 'vscode';
import { bundledClaude } from './claude-extension';
import { activeExpiry, levelOf, orderServers, parseSnapshot, type Level, type ServerSnapshot } from './core/snapshot';
import { timeZone } from './format';
import { currentMachine } from './identity';
import { findClaude } from './platform/claude-cli';
import { readMachineState, type MachineContext } from './platform/machine';

const SERVER_KEY_PREFIX = 'server:';
const REMINDED_KEY_PREFIX = 'reminded:';

export function warningDays(): number {
  const days = vscode.workspace.getConfiguration('claudeCodeSignInKeeper').get<number>('warningDays', 7);
  return Number.isFinite(days) && days >= 1 ? days : 7;
}

/**
 * Keeps the state of the machine this window runs on, and the list of
 * machines seen before. The list lives in the editor's global state, which
 * is stored on the user's computer and shared by its windows; each window
 * writes only its own machine's entry.
 */
export class Keeper implements vscode.Disposable {
  readonly machine: MachineContext = currentMachine();
  private snapshotValue: ServerSnapshot | undefined;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  /** Checks run one after another, and each call gets a check that starts after it. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  get snapshot(): ServerSnapshot | undefined {
    return this.snapshotValue;
  }

  servers(): ServerSnapshot[] {
    const list: ServerSnapshot[] = [];
    for (const key of this.context.globalState.keys()) {
      if (!key.startsWith(SERVER_KEY_PREFIX)) {
        continue;
      }
      const snapshot = parseSnapshot(this.context.globalState.get(key));
      if (snapshot && snapshot.key !== this.machine.key) {
        list.push(snapshot);
      }
    }
    if (this.snapshotValue) {
      list.push(this.snapshotValue);
    }
    return orderServers(list, this.machine.key);
  }

  async forget(key: string): Promise<void> {
    await this.context.globalState.update(SERVER_KEY_PREFIX + key, undefined);
    this.changed.fire();
  }

  /** The level of the credential Claude Code uses here. */
  level(now = Date.now()): Level {
    const snapshot = this.snapshotValue;
    if (!snapshot) {
      return 'unknown';
    }
    return levelOf(activeExpiry(snapshot), now, warningDays(), timeZone());
  }

  async claudePath(): Promise<string | undefined> {
    return findClaude(this.machine.platform, this.machine.home, bundledClaude(), process.env.PATH);
  }

  refresh(): Promise<void> {
    this.queue = this.queue.then(() => this.doRefresh());
    return this.queue;
  }

  /**
   * A window with no folder open cannot see the SSH host name it was opened
   * with, only the machine's own host name. Keep the name from an earlier
   * window in that case, so the list does not switch between the two.
   */
  private keepKnownLabel(): void {
    const host = this.machine.key.slice(this.machine.key.indexOf('@') + 1);
    if (this.machine.label !== host) {
      return;
    }
    const previous = parseSnapshot(this.context.globalState.get(SERVER_KEY_PREFIX + this.machine.key));
    if (previous && previous.label !== host) {
      this.machine.label = previous.label;
    }
  }

  private async doRefresh(): Promise<void> {
    try {
      this.keepKnownLabel();
      const { snapshot } = await readMachineState(this.machine, Date.now());
      snapshot.claudeInstalled = (await this.claudePath()) !== undefined;
      this.snapshotValue = snapshot;
      await this.context.globalState.update(SERVER_KEY_PREFIX + snapshot.key, snapshot);
      this.log.info(
        `Checked ${snapshot.label}: in use ${snapshot.active}` +
          `, 1-year token ${snapshot.longLived ? `until ${String(snapshot.longLived.expiresAt ?? 'unknown')}` : 'none'}` +
          `, sign-in ${snapshot.login ? `until ${String(snapshot.login.expiresAt ?? 'unknown')}` : 'none'}` +
          (snapshot.problem ? `, problem ${snapshot.problem}` : ''),
      );
    } catch (error) {
      this.log.error(`Could not check this machine: ${String(error)}`);
    }
    this.changed.fire();
  }

  /** True once a day per machine, for the expiry reminder. */
  async shouldRemindToday(now = new Date()): Promise<boolean> {
    const key = REMINDED_KEY_PREFIX + this.machine.key;
    const today = now.toISOString().slice(0, 10);
    if (this.context.globalState.get<string>(key) === today) {
      return false;
    }
    await this.context.globalState.update(key, today);
    return true;
  }

  dispose(): void {
    this.changed.dispose();
  }
}
