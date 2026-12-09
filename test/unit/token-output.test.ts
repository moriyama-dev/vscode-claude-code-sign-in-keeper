import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expiryFor,
  extractIssuedToken,
  looksLikeToken,
  maskTokens,
  toPlainText,
  tokenOutputComplete,
  tokenWasCreated,
} from '../../src/core/token-output';

// A made-up token of the same shape as the real ones.
const TOKEN = `sk-ant-oat01-${'Ab3_-xYz9Q'.repeat(9)}AA`;
const ESC = '\x1b';

/** Output drawn the way the CLI draws it: spaces as cursor moves, colours, carriage returns. */
function screen(token: string, columns?: number): string {
  const tokenLines = columns === undefined ? [token] : token.match(new RegExp(`.{1,${columns}}`, 'g'))!;
  return [
    `${ESC}[?2026h${ESC}[32m✓${ESC}[1CLong-lived${ESC}[1Cauthentication${ESC}[1Ctoken${ESC}[1Ccreated${ESC}[1Csuccessfully!${ESC}[39m`,
    '',
    ` Your OAuth token (valid for 1 year):`,
    ...tokenLines.map((line) => `${ESC}[33m${line}${ESC}[39m`),
    `Store${ESC}[1Cthis${ESC}[1Ctoken${ESC}[1Csecurely.${ESC}[1CYou${ESC}[1Cwon't${ESC}[1Cbe${ESC}[1Cable${ESC}[1Cto${ESC}[1Csee${ESC}[1Cit${ESC}[1Cagain.`,
    '',
    `Use${ESC}[1Cthis${ESC}[1Ctoken${ESC}[1Cby${ESC}[1Csetting:${ESC}[1Cexport${ESC}[1CCLAUDE_CODE_OAUTH_TOKEN=<token>`,
    `${ESC}[?2026l${ESC}(B`,
  ].join('\r\n');
}

describe('extractIssuedToken', () => {
  it('reads a token printed on one line', () => {
    assert.deepEqual(extractIssuedToken(screen(TOKEN)), { token: TOKEN, validDays: 365 });
  });

  it('joins a token that a narrow terminal broke over lines', () => {
    assert.deepEqual(extractIssuedToken(screen(TOKEN, 40)), { token: TOKEN, validDays: 365 });
  });

  it('reads a validity given in days', () => {
    const raw = screen(TOKEN).replace('valid for 1 year', 'valid for 90 days');
    assert.equal(extractIssuedToken(raw)?.validDays, 90);
  });

  it('falls back to a token on its own line when the wording changes', () => {
    const raw = `Here is your new token:\r\n${TOKEN}\r\nKeep it safe.`;
    assert.deepEqual(extractIssuedToken(raw), { token: TOKEN });
  });

  it('finds nothing when the user cancelled', () => {
    assert.equal(extractIssuedToken('Opening browser to sign in…\r\nPaste code here if prompted > '), undefined);
  });
});

describe('tokenOutputComplete and tokenWasCreated', () => {
  it('waits for the sentence after the token', () => {
    const full = screen(TOKEN);
    const partial = full.slice(0, full.indexOf('Store'));
    assert.equal(tokenOutputComplete(partial), false);
    assert.equal(tokenOutputComplete(full), true);
    assert.equal(tokenWasCreated(partial), true);
    assert.equal(tokenWasCreated('Opening browser to sign in…'), false);
  });
});

describe('helpers', () => {
  it('recognises the token shape', () => {
    assert.equal(looksLikeToken(TOKEN), true);
    assert.equal(looksLikeToken('sk-ant-oat01-short'), false);
    assert.equal(looksLikeToken(`${TOKEN} `), false);
  });

  it('hides tokens', () => {
    assert.equal(maskTokens(`token=${TOKEN} end`), 'token=sk-ant-… end');
  });

  it('turns cursor moves into spaces and line breaks', () => {
    assert.equal(toPlainText(`a${ESC}[3Cb${ESC}[1Bc\r\nd`), 'a   b\nc\nd');
  });

  it('adds the validity to the issue date', () => {
    assert.equal(expiryFor(0, 2), 2 * 24 * 60 * 60 * 1000);
    assert.equal(expiryFor(0, undefined), 365 * 24 * 60 * 60 * 1000);
  });
});
