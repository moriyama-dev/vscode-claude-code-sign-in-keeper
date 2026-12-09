import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLoginRecord } from '../../src/core/credentials';
import { buildIssueBody, buildIssueUrl, torontoTimestamp } from '../../src/core/feedback';
import {
  activeExpiry,
  daysLeft,
  decideActive,
  DAY_MS,
  levelOf,
  orderServers,
  parseSnapshot,
  type ServerSnapshot,
} from '../../src/core/snapshot';
import {
  emptyStore,
  fingerprint,
  parseStore,
  pendingRevocations,
  serializeStore,
  withIssued,
  withRemoved,
  withRevoked,
} from '../../src/core/token-store';
import { claudeConfigDir, keeperDataDir, keychainAccount, keychainService } from '../../src/platform/paths';

describe('parseLoginRecord', () => {
  it('keeps only the dates of a claude.ai sign-in', () => {
    const text = JSON.stringify({
      claudeAiOauth: {
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: 1,
        refreshTokenExpiresAt: 1_800_000_000_000,
        subscriptionType: 'max',
      },
      mcpOAuth: {},
    });
    assert.deepEqual(parseLoginRecord(text), { expiresAt: 1_800_000_000_000, subscriptionType: 'max' });
  });

  it('accepts a sign-in from a CLI that did not store the date', () => {
    assert.deepEqual(parseLoginRecord('{"claudeAiOauth":{"refreshToken":"r"}}'), {});
  });

  it('finds no sign-in without a refresh token or in broken text', () => {
    assert.equal(parseLoginRecord('{"mcpOAuth":{}}'), undefined);
    assert.equal(parseLoginRecord('{"claudeAiOauth":{"refreshToken":""}}'), undefined);
    assert.equal(parseLoginRecord('not json'), undefined);
  });
});

describe('snapshot helpers', () => {
  const now = Date.UTC(2026, 11, 9, 12);

  it('follows Claude Code’s order of precedence', () => {
    assert.equal(decideActive(['ANTHROPIC_API_KEY'], true, true), 'override');
    assert.equal(decideActive([], true, true), 'longLived');
    assert.equal(decideActive([], false, true), 'login');
    assert.equal(decideActive([], false, false), 'none');
  });

  it('counts calendar days', () => {
    const issued = Date.UTC(2026, 11, 9, 17, 18, 57);
    assert.equal(daysLeft(issued + 365 * DAY_MS, issued, 'America/Toronto'), 365);
    assert.equal(daysLeft(issued + 28 * DAY_MS + 1000, issued, 'UTC'), 28);
    assert.equal(daysLeft(issued + 1000, issued, 'UTC'), 0);
    assert.equal(daysLeft(issued - DAY_MS, issued, 'UTC'), -1);
    // 23:00 today to 00:30 tomorrow is one calendar day.
    const late = Date.UTC(2026, 11, 9, 23, 0);
    assert.equal(daysLeft(late + 90 * 60 * 1000, late, 'UTC'), 1);
  });

  it('grades the expiry', () => {
    assert.equal(levelOf(undefined, now, 7), 'unknown');
    assert.equal(levelOf(now - 1, now, 7), 'expired');
    assert.equal(levelOf(now + 2 * DAY_MS, now, 7), 'critical');
    assert.equal(levelOf(now + 5 * DAY_MS, now, 7), 'warning');
    assert.equal(levelOf(now + 30 * DAY_MS, now, 7), 'ok');
  });

  const base: ServerSnapshot = {
    key: 'a@one',
    label: 'one',
    platform: 'linux',
    checkedAt: 10,
    active: 'longLived',
    overrides: [],
    longLived: { source: 'settings', expiresAt: 500 },
    login: { expiresAt: 100 },
    revocations: [],
  };

  it('picks the expiry of the credential in use', () => {
    assert.equal(activeExpiry(base), 500);
    assert.equal(activeExpiry({ ...base, active: 'login' }), 100);
    assert.equal(activeExpiry({ ...base, active: 'override' }), undefined);
  });

  it('puts the current machine first, then the newest', () => {
    const servers = [
      { ...base, key: 'old', checkedAt: 1 },
      { ...base, key: 'new', checkedAt: 3 },
      { ...base, key: 'here', checkedAt: 2 },
    ];
    assert.deepEqual(
      orderServers(servers, 'here').map((server) => server.key),
      ['here', 'new', 'old'],
    );
  });

  it('reads back a stored snapshot and rejects anything else', () => {
    assert.deepEqual(parseSnapshot(JSON.parse(JSON.stringify(base))), {
      ...base,
      remoteName: undefined,
      problem: undefined,
      claudeInstalled: undefined,
    });
    assert.equal(parseSnapshot({ ...base, active: 'something' }), undefined);
    assert.equal(parseSnapshot(null), undefined);
  });
});

describe('token store', () => {
  it('remembers fingerprints, never tokens', () => {
    const store = withIssued(emptyStore(), { fingerprint: fingerprint('secret-token'), issuedAt: 1, expiresAt: 2 });
    const text = serializeStore(store);
    assert.equal(text.includes('secret-token'), false);
    assert.deepEqual(parseStore(text), store);
    assert.equal(fingerprint('secret-token').length, 16);
  });

  it('lists removed tokens until they are logged out or expire', () => {
    const a = fingerprint('a');
    const b = fingerprint('b');
    const c = fingerprint('c');
    let store = withIssued(emptyStore(), { fingerprint: a, issuedAt: 1, expiresAt: 1000 });
    store = withRemoved(store, a, 5);
    store = withRemoved(store, b, 6);
    store = withIssued(store, { fingerprint: c, issuedAt: 7, expiresAt: 50 });
    store = withRemoved(store, c, 8);
    assert.deepEqual(
      pendingRevocations(store, 100).map((record) => record.fingerprint),
      [a, b],
    );
    store = withRevoked(store, a);
    assert.deepEqual(
      pendingRevocations(store, 100).map((record) => record.fingerprint),
      [b],
    );
  });

  it('ignores damaged records', () => {
    assert.deepEqual(
      parseStore('{"tokens":[{"fingerprint":"nothex"},{"fingerprint":"0123456789abcdef","issuedAt":"x"}]}'),
      {
        version: 1,
        tokens: [{ fingerprint: '0123456789abcdef' }],
      },
    );
    assert.deepEqual(parseStore('garbage'), emptyStore());
  });
});

describe('paths', () => {
  it('finds the config folder', () => {
    assert.equal(claudeConfigDir({}, '/home/u'), '/home/u/.claude');
    assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: '/opt/claude' }, '/home/u'), '/opt/claude');
  });

  it('names the keychain item like the CLI does', () => {
    assert.equal(keychainService({}, '/Users/u'), 'Claude Code-credentials');
    assert.match(keychainService({ CLAUDE_CONFIG_DIR: '/tmp/c' }, '/Users/u'), /^Claude Code-credentials-[0-9a-f]{8}$/);
    assert.equal(keychainService({ CLAUDE_SECURESTORAGE_CONFIG_DIR: '' }, '/Users/u'), 'Claude Code-credentials');
    assert.equal(keychainAccount({ USER: 'yo' }, 'other'), 'yo');
    assert.equal(keychainAccount({}, 'has space'), 'claude-code-user');
  });

  it('keeps its own records in the usual place for each system', () => {
    assert.equal(keeperDataDir('linux', {}, '/home/u'), '/home/u/.config/claude-code-sign-in-keeper');
    assert.equal(keeperDataDir('linux', { XDG_CONFIG_HOME: '/x' }, '/home/u'), '/x/claude-code-sign-in-keeper');
    assert.equal(
      keeperDataDir('darwin', {}, '/Users/u'),
      '/Users/u/Library/Application Support/claude-code-sign-in-keeper',
    );
  });
});

describe('feedback', () => {
  const env = {
    extensionVersion: '0.1.0',
    editor: 'Visual Studio Code 1.140.0',
    os: 'Linux 6.8 (x64)',
    language: 'ja',
    state: 'in use: longLived',
  };

  it('writes the time in Toronto', () => {
    assert.equal(torontoTimestamp(new Date(Date.UTC(2026, 11, 9, 15, 40))), '2026-12-09 10:40 (America/Toronto)');
  });

  it('fills in the environment and nothing personal', () => {
    const body = buildIssueBody({ first: 'A', second: 'B' }, env, new Date(0));
    assert.match(body, /- State: in use: longLived/);
    assert.match(body, /- Claude Code extension: not installed/);
  });

  it('labels feature requests', () => {
    const url = buildIssueUrl('feature', { first: 'A', second: 'B' }, env, new Date(0));
    assert.match(url, /^https:\/\/github\.com\/moriyama-dev\/vscode-claude-code-sign-in-keeper\/issues\/new\?body=/);
    assert.match(url, /&labels=enhancement$/);
  });
});
