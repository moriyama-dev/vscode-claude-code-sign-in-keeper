import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { overridesInEnvironment, readSettingsAuth, SettingsFormatError, withToken } from '../../src/core/settings-env';

describe('readSettingsAuth', () => {
  it('reads the token and the settings that override it', () => {
    const text = JSON.stringify({
      env: { CLAUDE_CODE_OAUTH_TOKEN: 'tok', ANTHROPIC_API_KEY: 'key', OTHER: '1' },
      apiKeyHelper: '/bin/helper',
    });
    assert.deepEqual(readSettingsAuth(text), { token: 'tok', overrides: ['ANTHROPIC_API_KEY', 'apiKeyHelper'] });
  });

  it('treats a missing or empty file as empty settings', () => {
    assert.deepEqual(readSettingsAuth(undefined), { token: undefined, overrides: [] });
    assert.deepEqual(readSettingsAuth('  \n'), { token: undefined, overrides: [] });
  });

  it('ignores empty values', () => {
    assert.deepEqual(readSettingsAuth('{"env":{"CLAUDE_CODE_OAUTH_TOKEN":"","ANTHROPIC_API_KEY":""}}'), {
      token: undefined,
      overrides: [],
    });
  });

  it('refuses text that is not a JSON object', () => {
    assert.throws(() => readSettingsAuth('{ broken'), SettingsFormatError);
    assert.throws(() => readSettingsAuth('[]'), SettingsFormatError);
  });
});

describe('withToken', () => {
  it('adds the token and keeps every other key in place', () => {
    const before = '{\n  "model": "opus",\n  "env": {\n    "A": "1"\n  },\n  "theme": "dark"\n}\n';
    const after = JSON.parse(withToken(before, 'tok')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(after), ['model', 'env', 'theme']);
    assert.deepEqual(after.env, { A: '1', CLAUDE_CODE_OAUTH_TOKEN: 'tok' });
  });

  it('creates settings when there are none', () => {
    assert.equal(withToken(undefined, 'tok'), '{\n  "env": {\n    "CLAUDE_CODE_OAUTH_TOKEN": "tok"\n  }\n}\n');
  });

  it('removes the token, and an env block left empty', () => {
    assert.equal(
      withToken('{"env":{"CLAUDE_CODE_OAUTH_TOKEN":"tok"},"model":"opus"}', undefined),
      '{\n  "model": "opus"\n}\n',
    );
    assert.deepEqual(JSON.parse(withToken('{"env":{"CLAUDE_CODE_OAUTH_TOKEN":"tok","A":"1"}}', undefined)), {
      env: { A: '1' },
    });
  });

  it('refuses to rewrite a broken file', () => {
    assert.throws(() => withToken('{ broken', 'tok'), SettingsFormatError);
  });
});

describe('overridesInEnvironment', () => {
  it('lists the overriding variables that are set', () => {
    assert.deepEqual(
      overridesInEnvironment({ ANTHROPIC_AUTH_TOKEN: 'x', CLAUDE_CODE_USE_BEDROCK: '1', PATH: '/bin' }),
      ['CLAUDE_CODE_USE_BEDROCK', 'ANTHROPIC_AUTH_TOKEN'],
    );
  });
});
