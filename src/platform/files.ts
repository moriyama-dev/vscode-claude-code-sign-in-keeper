import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

export async function readTextIfExists(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/** The file a link points to, so writing replaces the file and keeps the link. */
async function realTarget(file: string): Promise<string> {
  try {
    return await fs.realpath(file);
  } catch {
    return file;
  }
}

/**
 * Replaces a file in one step: the new text goes to a temporary file next to
 * it, which is then renamed over the old one, so a crash never leaves half a
 * file. An existing file keeps its permissions; a new one gets `newFileMode`.
 */
export async function writeTextAtomic(file: string, text: string, newFileMode = 0o600): Promise<void> {
  const target = await realTarget(file);
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  let mode = newFileMode;
  try {
    mode = (await fs.stat(target)).mode & 0o777;
  } catch {
    // A new file.
  }
  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await fs.writeFile(temporary, text, { encoding: 'utf8', mode, flag: 'wx' });
    await fs.rename(temporary, target);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}
