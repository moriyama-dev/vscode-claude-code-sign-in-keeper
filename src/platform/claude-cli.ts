import { promises as fs, constants as fsConstants } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { OVERRIDING_VARIABLES, TOKEN_VARIABLE } from '../core/settings-env';
import { maskTokens } from '../core/token-output';
import { run } from './run';

/**
 * Places the Claude Code CLI is installed to, best first: the copy inside the
 * Claude Code extension (`bundled`), then the native installer's locations,
 * then package managers.
 */
export function candidatePaths(platform: string, home: string, bundled: string | undefined): string[] {
  const exe = platform === 'win32' ? 'claude.exe' : 'claude';
  const list = bundled ? [bundled] : [];
  list.push(path.join(home, '.local', 'bin', exe), path.join(home, '.claude', 'local', exe));
  if (platform === 'darwin') {
    list.push('/opt/homebrew/bin/claude', '/usr/local/bin/claude');
  } else if (platform !== 'win32') {
    list.push('/usr/local/bin/claude', '/usr/bin/claude');
  }
  // On Windows only the native `claude.exe`: an npm `claude.cmd` cannot be started without a shell.
  return list;
}

async function isExecutable(file: string, platform: string): Promise<boolean> {
  try {
    await fs.access(file, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

/** The first installed CLI, also searching `PATH`. */
export async function findClaude(
  platform: string,
  home: string,
  bundled: string | undefined,
  pathVariable: string | undefined,
): Promise<string | undefined> {
  for (const file of candidatePaths(platform, home, bundled)) {
    if (await isExecutable(file, platform)) {
      return file;
    }
  }
  const name = platform === 'win32' ? 'claude.exe' : 'claude';
  for (const dir of (pathVariable ?? '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, name);
    if (await isExecutable(file, platform)) {
      return file;
    }
  }
  return undefined;
}

/** An environment without anything that would make the CLI sign in some other way. */
function cleanEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const name of [...OVERRIDING_VARIABLES, TOKEN_VARIABLE, 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) {
    delete env[name];
  }
  return env;
}

/**
 * Asks the CLI which credential it would use (`claude auth status`). The
 * answer also contains the account's e-mail address and organisation, which
 * are dropped here: only the method name is returned.
 */
export async function authMethod(claude: string): Promise<string | undefined> {
  const result = await run(claude, ['auth', 'status', '--json'], {
    env: cleanEnvironment(process.env),
    cwd: os.homedir(),
    timeoutMs: 30_000,
  });
  try {
    const data = JSON.parse(result.stdout) as { authMethod?: unknown };
    return typeof data.authMethod === 'string' ? data.authMethod : undefined;
  } catch {
    return undefined;
  }
}

export interface VerifyResult {
  ok: boolean;
  /** The last line the CLI printed on failure, with any token hidden. */
  detail?: string;
}

/**
 * Checks that a new token really works before it replaces anything: the CLI
 * answers one short question with only that token, in an empty config
 * folder so that no setting or stored sign-in can stand in for it.
 */
export async function verifyToken(claude: string, token: string): Promise<VerifyResult> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'sik-verify-'));
  try {
    const env = cleanEnvironment(process.env);
    env.CLAUDE_CONFIG_DIR = folder;
    env[TOKEN_VARIABLE] = token;
    const result = await run(claude, ['-p', 'Reply with the single word OK.', '--model', 'haiku'], {
      env,
      cwd: folder,
      timeoutMs: 120_000,
    });
    if (result.code === 0 && result.stdout.trim().length > 0) {
      return { ok: true };
    }
    const lines = maskTokens(`${result.stderr}\n${result.stdout}`)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return { ok: false, detail: result.timedOut ? 'timed out' : lines.at(-1) };
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}
