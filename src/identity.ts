import * as os from 'node:os';
import * as vscode from 'vscode';
import type { MachineContext } from './platform/machine';

function username(): string {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER ?? process.env.USERNAME ?? 'user';
  }
}

/**
 * The SSH host name the window was opened with (`ssh-remote+my-server`).
 * Remote-SSH sometimes encodes it as hex JSON, which is decoded here.
 */
function sshAlias(): string | undefined {
  const uri = vscode.workspace.workspaceFile ?? vscode.workspace.workspaceFolders?.[0]?.uri;
  const authority = uri?.scheme === 'vscode-remote' ? uri.authority : undefined;
  const plus = authority?.indexOf('+') ?? -1;
  if (authority === undefined || plus < 0) {
    return undefined;
  }
  const name = authority.slice(plus + 1);
  if (/^(?:[0-9a-f]{2})+$/i.test(name)) {
    try {
      const decoded = JSON.parse(Buffer.from(name, 'hex').toString('utf8')) as { hostName?: unknown };
      if (typeof decoded.hostName === 'string') {
        return decoded.hostName;
      }
    } catch {
      // Not hex JSON after all: a plain name made of hex digits.
    }
  }
  return name;
}

/** This machine as the extension (running on it) sees it. */
export function currentMachine(): MachineContext {
  const user = username();
  const host = os.hostname().toLowerCase();
  return {
    key: `${user}@${host}`,
    label: sshAlias() ?? host,
    remoteName: vscode.env.remoteName,
    platform: process.platform,
    env: process.env,
    home: os.homedir(),
    username: user,
  };
}
