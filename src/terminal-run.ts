import { promises as fs, constants as fsConstants } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

/** How long to wait for the user to finish in the browser before giving up. */
const TIMEOUT_MS = 15 * 60 * 1000;
const POLL_MS = 400;

export interface TerminalResult {
  /** What the program wrote, when it was recorded. Contains the token: keep it in memory only. */
  output?: string;
  exitCode?: number;
  timedOut: boolean;
}

/**
 * `script` gives a program a terminal and records what it writes. Linux uses
 * the util-linux (or BusyBox) one, which runs a command line through `$SHELL`;
 * macOS uses the BSD one, which takes the program and its arguments directly.
 */
async function findScript(): Promise<string | undefined> {
  if (process.platform !== 'linux' && process.platform !== 'darwin') {
    return undefined;
  }
  for (const file of ['/usr/bin/script', '/bin/script']) {
    try {
      await fs.access(file, fsConstants.X_OK);
      return file;
    } catch {
      // Try the next one.
    }
  }
  return undefined;
}

export async function canRecord(): Promise<boolean> {
  return (await findScript()) !== undefined;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function waitForClose(terminal: vscode.Terminal, token: { done: boolean }): Promise<number | undefined> {
  return new Promise((resolve) => {
    const listener = vscode.window.onDidCloseTerminal((closed) => {
      if (closed === terminal) {
        listener.dispose();
        token.done = true;
        resolve(closed.exitStatus?.code);
      }
    });
  });
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs the CLI in a VS Code terminal, so that it can open the user's browser
 * the way VS Code provides (in a remote window, on the user's own computer)
 * and receive the browser's answer through VS Code's port forwarding.
 *
 * With `record`, everything the program writes is also saved to a file in a
 * private temporary folder; `isFinished` is asked about it as it grows, and
 * once it says yes the terminal is closed at once, so a token shown there
 * does not stay on screen. The folder is deleted before this returns.
 */
export async function runInTerminal(options: {
  name: string;
  claude: string;
  args: string[];
  record: boolean;
  isFinished?: (output: string) => boolean;
}): Promise<TerminalResult> {
  const script = options.record ? await findScript() : undefined;
  if (options.record && !script) {
    throw new Error('Recording a terminal needs the `script` program.');
  }

  let folder: string | undefined;
  let log: string | undefined;
  let terminalOptions: vscode.TerminalOptions;
  if (script) {
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'sik-'));
    await fs.chmod(folder, 0o700);
    log = path.join(folder, 'terminal.log');
    // The BSD `script` on macOS writes its file only every 30 seconds unless told
    // to flush each write (-F); the token has to be read as soon as it appears.
    const shellArgs =
      process.platform === 'darwin'
        ? ['-q', '-F', log, options.claude, ...options.args]
        : ['-q', '-f', '-c', [options.claude, ...options.args].map(shellQuote).join(' '), log];
    // `script` on Linux runs the command line through $SHELL: make that a POSIX shell, whatever the login shell is.
    terminalOptions = { name: options.name, shellPath: script, shellArgs, env: { SHELL: '/bin/sh' } };
  } else {
    terminalOptions = { name: options.name, shellPath: options.claude, shellArgs: options.args };
  }

  const state = { done: false };
  const terminal = vscode.window.createTerminal(terminalOptions);
  const closed = waitForClose(terminal, state);
  terminal.show(false);

  const readLog = async () => (log ? await fs.readFile(log, 'utf8').catch(() => '') : '');
  try {
    const started = Date.now();
    let timedOut = false;
    let exitCode: number | undefined;
    if (log && options.isFinished) {
      while (!state.done) {
        if (Date.now() - started > TIMEOUT_MS) {
          timedOut = true;
          break;
        }
        if (options.isFinished(await readLog())) {
          // Let the CLI finish writing, then close the terminal ourselves.
          await delay(300);
          break;
        }
        await Promise.race([delay(POLL_MS), closed]);
      }
      const output = await readLog();
      if (!state.done) {
        terminal.dispose();
      } else {
        exitCode = await closed;
      }
      return { output, exitCode, timedOut };
    }
    const result = await Promise.race([closed, delay(TIMEOUT_MS).then(() => 'timeout' as const)]);
    if (result === 'timeout') {
      terminal.dispose();
      return { output: await readLog(), timedOut: true };
    }
    return { output: await readLog(), exitCode: result, timedOut: false };
  } finally {
    if (folder) {
      await fs.rm(folder, { recursive: true, force: true });
    }
  }
}

/**
 * Where the terminal cannot be recorded (Windows): run the CLI in a shell
 * that stays open, so the user can copy the token it prints and paste it in.
 */
export function openKeptTerminal(name: string, claude: string, args: string[]): vscode.Terminal {
  const command = `& '${claude.replace(/'/g, "''")}' ${args.join(' ')}`;
  const terminal = vscode.window.createTerminal({
    name,
    shellPath: 'powershell.exe',
    shellArgs: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', command],
  });
  terminal.show(false);
  return terminal;
}
