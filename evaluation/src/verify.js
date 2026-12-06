import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checksums, sha256 } from './files.js';

const dirs = process.argv.slice(2);
if (!dirs.length) throw new Error('Usage: node evaluation/src/verify.js RUN [SECOND_RUN]');
const validated = dirs.map((dir) => {
  const actual = checksums(dir);
  const stored = readFileSync(join(dir, 'checksums.sha256'), 'utf8');
  if (actual !== stored) throw new Error(`Checksum mismatch in ${dir}`);
  return actual;
});
if (validated.some((value) => value !== validated[0])) throw new Error('The verified runs have different deterministic outputs');
console.log(`${validated.length} validated run(s), ${validated[0].trimEnd().split('\n').length} identical deterministic files; checksum index SHA-256 ${sha256(validated[0])}`);
