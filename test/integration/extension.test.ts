import * as assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { DAY_MS } from '../../src/core/snapshot';
import { extractIssuedToken, tokenOutputComplete } from '../../src/core/token-output';
import { fingerprint } from '../../src/core/token-store';
import type { SignInKeeperApi } from '../../src/extension';
import { keeperDataDir } from '../../src/platform/paths';
import { canRecord, runInTerminal } from '../../src/terminal-run';

const EXTENSION_ID = 'moriyama-dev.vscode-claude-code-sign-in-keeper';
// Made up, the same shape as a real one.
const FAKE_TOKEN = `sk-ant-oat01-${'Qw7_-pLm2Z'.repeat(9)}AA`;

const configDir = process.env.CLAUDE_CONFIG_DIR!;

async function api(): Promise<SignInKeeperApi> {
  const extension = vscode.extensions.getExtension<SignInKeeperApi>(EXTENSION_ID);
  assert.ok(extension, 'the extension is installed');
  return extension.activate();
}

async function writeLogin(expiresAt: number): Promise<void> {
  const data = {
    claudeAiOauth: { accessToken: 'made-up', refreshToken: 'made-up', expiresAt: 0, refreshTokenExpiresAt: expiresAt },
  };
  await fs.writeFile(path.join(configDir, '.credentials.json'), JSON.stringify(data), { mode: 0o600 });
}

describe('Sign-in Keeper for Claude Code', () => {
  before(async () => {
    assert.ok(configDir, 'the test runner sets CLAUDE_CONFIG_DIR');
    await fs.rm(path.join(configDir, 'settings.json'), { force: true });
  });

  it('registers its commands', async () => {
    await api();
    const commands = await vscode.commands.getCommands(true);
    for (const name of [
      'refresh',
      'renew',
      'issueLongLived',
      'renewLogin',
      'removeLongLived',
      'openRevokePage',
      'showLog',
      'reportIssue',
      'requestFeature',
      'openRepository',
    ]) {
      assert.ok(commands.includes(`claudeCodeSignInKeeper.${name}`), name);
    }
  });

  it('shows the normal sign-in and its days left', async () => {
    const keeper = await api();
    const expiresAt = Date.now() + 20 * DAY_MS + 60_000;
    await writeLogin(expiresAt);
    await keeper.refresh();
    const snapshot = keeper.snapshot();
    assert.equal(snapshot?.active, 'login');
    assert.equal(snapshot?.login?.expiresAt, expiresAt);
    assert.equal(snapshot?.longLived, undefined);
    assert.match(keeper.statusText() ?? '', /20/);
    assert.equal(keeper.servers()[0]?.key, snapshot?.key);
  });

  it('shows both credentials, with the 1-year token in use', async () => {
    const keeper = await api();
    const issuedAt = Date.now() - DAY_MS;
    const expiresAt = issuedAt + 365 * DAY_MS;
    await fs.writeFile(
      path.join(configDir, 'settings.json'),
      JSON.stringify({ model: 'opus', env: { CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN } }),
    );
    const store = keeperDataDir(process.platform, process.env, os.homedir());
    await fs.mkdir(store, { recursive: true });
    await fs.writeFile(
      path.join(store, 'tokens.json'),
      JSON.stringify({ version: 1, tokens: [{ fingerprint: fingerprint(FAKE_TOKEN), issuedAt, expiresAt }] }),
    );
    await keeper.refresh();
    const snapshot = keeper.snapshot();
    assert.equal(snapshot?.active, 'longLived');
    assert.equal(snapshot?.longLived?.expiresAt, expiresAt);
    assert.ok(snapshot?.login, 'the normal sign-in is still listed');
    assert.match(keeper.statusText() ?? '', /363|364/);
    // Nothing secret goes into the editor's stored state.
    assert.equal(JSON.stringify(keeper.servers()).includes(FAKE_TOKEN), false);
  });

  it('reports API settings that take precedence', async () => {
    const keeper = await api();
    await fs.writeFile(
      path.join(configDir, 'settings.json'),
      JSON.stringify({ env: { CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN }, apiKeyHelper: '/bin/false' }),
    );
    await keeper.refresh();
    assert.equal(keeper.snapshot()?.active, 'override');
    assert.deepEqual(keeper.snapshot()?.overrides, ['apiKeyHelper']);
    await fs.rm(path.join(configDir, 'settings.json'), { force: true });
  });

  it('hides the status bar item when turned off', async () => {
    const keeper = await api();
    const config = vscode.workspace.getConfiguration('claudeCodeSignInKeeper');
    await config.update('statusBar.enabled', false, vscode.ConfigurationTarget.Global);
    assert.equal(keeper.statusText(), undefined);
    await config.update('statusBar.enabled', undefined, vscode.ConfigurationTarget.Global);
    await keeper.refresh();
    assert.ok(keeper.statusText());
  });

  it('reads a token from a recorded terminal and closes it', async function () {
    if (!(await canRecord())) {
      this.skip();
    }
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'sik-fake-'));
    const fake = path.join(folder, 'claude');
    // Prints what `claude setup-token` prints, then keeps running like the real one waiting for input.
    await fs.writeFile(
      fake,
      [
        '#!/bin/sh',
        `[ "$1" = "setup-token" ] || exit 2`,
        'printf "Opening browser to sign in...\\n"',
        'sleep 1',
        'printf "Long-lived authentication token created successfully!\\n\\n Your OAuth token (valid for 1 year):\\n"',
        `printf "%s\\n" "${FAKE_TOKEN}"`,
        `printf "Store this token securely. You won't be able to see it again.\\n"`,
        'sleep 30',
      ].join('\n'),
      { mode: 0o755 },
    );
    try {
      const started = Date.now();
      const result = await runInTerminal({
        name: 'fake setup-token',
        claude: fake,
        args: ['setup-token'],
        record: true,
        isFinished: tokenOutputComplete,
      });
      assert.equal(result.timedOut, false);
      assert.deepEqual(extractIssuedToken(result.output ?? ''), { token: FAKE_TOKEN, validDays: 365 });
      assert.ok(Date.now() - started < 20_000, 'the terminal is closed as soon as the token is read');
      const left = await fs.readdir(os.tmpdir());
      assert.equal(
        left.some(
          (name) =>
            name.startsWith('sik-') &&
            !name.startsWith('sik-fake-') &&
            !name.startsWith('sik-claude-') &&
            !name.startsWith('sik-xdg-'),
        ),
        false,
        'the recording is deleted',
      );
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });
});
