import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@vscode/test-cli';

// VS Code puts its IPC socket in the user data folder. Unix sockets are
// limited to about 103 characters, which the default folder inside a deep
// checkout (such as the macOS runner's) exceeds, so use a short temp folder.
const userDataDir = mkdtempSync(join(tmpdir(), 'vsct-'));

// The tests write a made-up sign-in here instead of touching the real
// Claude Code config folder or this extension's own records.
const claudeConfigDir = mkdtempSync(join(tmpdir(), 'sik-claude-'));
const xdgConfigHome = mkdtempSync(join(tmpdir(), 'sik-xdg-'));

export default defineConfig({
  files: 'out/test/integration/**/*.test.js',
  version: '1.140.0',
  launchArgs: ['--disable-extensions', '--user-data-dir', userDataDir],
  env: {
    CLAUDE_CONFIG_DIR: claudeConfigDir,
    XDG_CONFIG_HOME: xdgConfigHome,
    CLAUDE_CODE_OAUTH_TOKEN: '',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_AUTH_TOKEN: '',
  },
  mocha: { ui: 'bdd', timeout: 30000 },
});
