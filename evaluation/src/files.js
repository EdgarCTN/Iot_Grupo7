import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { join, relative } from 'node:path';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function filesBelow(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(path) : entry.isFile() ? [path] : [];
  }).sort();
}

const canonicalPath = (root, path) => relative(root, path).replaceAll('\\', '/');
export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

export function canonicalManifest(manifest) {
  const { run_directory, started_at_utc, elapsed_ms, ...stable } = manifest;
  return json(stable);
}

export function checksums(dir) {
  const entries = filesBelow(dir).map((path) => [canonicalPath(dir, path), path])
    .filter(([name]) => name !== 'checksums.sha256').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return entries.map(([name, path]) => {
    const bytes = readFileSync(path);
    const stable = name === 'manifest.json' ? canonicalManifest(JSON.parse(bytes)) : bytes;
    return `${sha256(stable)}  ${name}\n`;
  }).join('');
}

const cell = (value) => {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function openCsv(path, columns) {
  const fd = openSync(path, 'wx');
  let pending = `${columns.join(',')}\n`;
  function flush() {
    const bytes = Buffer.from(pending);
    let offset = 0;
    while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
    pending = '';
  }
  return {
    write(row) {
      pending += `${columns.map((key) => cell(row[key])).join(',')}\n`;
      if (pending.length >= 128 * 1024) flush();
    },
    close() {
      try { flush(); } finally { closeSync(fd); }
    },
  };
}

export function csv(path, rows, columns = Object.keys(rows[0] ?? {})) {
  const writer = openCsv(path, columns);
  try { for (const row of rows) writer.write(row); } finally { writer.close(); }
}

export function writeText(path, text) {
  writeFileSync(path, text, { flag: 'wx', encoding: 'utf8' });
}

export function createOutput(directory) {
  mkdirSync(directory);
  mkdirSync(join(directory, 'tables'));
  mkdirSync(join(directory, 'figures'));
}
