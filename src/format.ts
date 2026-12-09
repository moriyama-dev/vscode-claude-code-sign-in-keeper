import * as vscode from 'vscode';
import { daysLeft } from './core/snapshot';

/**
 * The extension runs on the server, whose time zone is often UTC rather than
 * the user's. The `timeZone` setting lets dates match the user's clock (and
 * the sign-in times claude.ai shows).
 */
export function timeZone(): string | undefined {
  const configured = vscode.workspace.getConfiguration('claudeCodeSignInKeeper').get<string>('timeZone', '').trim();
  if (configured === '') {
    return undefined;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: configured });
    return configured;
  } catch {
    return undefined;
  }
}

function zoneLabel(): string {
  return timeZone() ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatDate(ms: number): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timeZone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms);
}

/** Date and time with the time zone's name, for matching against claude.ai's list. */
export function formatDateTime(ms: number): string {
  const text = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timeZone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms);
  return `${text} (${zoneLabel()})`;
}

export function remainingText(expiresAt: number, now: number): string {
  if (expiresAt <= now) {
    return vscode.l10n.t('expired');
  }
  const days = daysLeft(expiresAt, now, timeZone());
  if (days === 0) {
    return vscode.l10n.t('expires today');
  }
  return days === 1 ? vscode.l10n.t('1 day left') : vscode.l10n.t('{0} days left', days);
}

/** "until 2027-01-06 · 28 days left" */
export function untilText(expiresAt: number, now: number): string {
  return vscode.l10n.t('until {0} · {1}', formatDate(expiresAt), remainingText(expiresAt, now));
}
