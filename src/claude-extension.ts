import * as path from 'node:path';
import * as vscode from 'vscode';

export const CLAUDE_CODE_EXTENSION_ID = 'anthropic.claude-code';

/** The CLI inside the Claude Code extension: the same program the extension runs for its sessions. */
export function bundledClaude(): string | undefined {
  const extension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
  if (!extension) {
    return undefined;
  }
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  return path.join(extension.extensionPath, 'resources', 'native-binary', name);
}

export function claudeCodeVersion(): string | undefined {
  const extension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
  const version = (extension?.packageJSON as { version?: unknown } | undefined)?.version;
  return typeof version === 'string' ? version : undefined;
}
