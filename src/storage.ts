import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
export const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
  return value as Record<string, unknown>;
};
export const required = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing ' + name);
  return value;
};
export function entries(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected array for ' + name);
  return value;
}
export function atomic(path: string, value: unknown) {
  const temporary = path + '.' + randomUUID();
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + '\n');
    fsyncSync(fd);
  } finally { closeSync(fd); }
  renameSync(temporary, path);
  const directory = openSync(join(path, '..'), 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}
export function tree(root: string, candidate = false): Record<string, string> {
  const files: Record<string, string> = Object.create(null);
  let size = 0;
  function visit(directory: string) {
    for (const name of readdirSync(directory).sort()) {
      if (candidate && name === '.git') continue;
      const path = join(directory, name);
      const info = lstatSync(path);
      const key = relative(root, path);
      if (info.isDirectory()) visit(path);
      else if (info.isFile()) {
        size += info.size;
        if (size > 128 * 1024 * 1024) throw new Error('Snapshot exceeds 128 MiB');
        const bytes = readFileSync(path);
        files[key] = digest(JSON.stringify([info.mode & 0o777, digest(bytes)]));
      } else throw new Error('Unsupported file in snapshot: ' + key);
    }
  }
  visit(root);
  return files;
}
export function privateDir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
}
