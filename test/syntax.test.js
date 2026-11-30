/**
 * Every .js file under server/ and public/js parses (fixes-2026-11-30-syntax.md item 4): `node --check` on each one,
 * so a stray apostrophe in a single-quoted string or a name declared twice can never ship again. One test per file,
 * so a failure names the file and shows Node's own message.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['server', path.join('public', 'js')];

/** Every .js file under a folder, at any depth, in a stable order. */
function jsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...jsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out.sort();
}

const files = DIRS.flatMap(d => jsFiles(path.join(ROOT, d)));

test('there are files to check in server/ and public/js', () => {
  assert.ok(files.some(f => f.includes(`${path.sep}server${path.sep}`)));
  assert.ok(files.some(f => f.includes(`${path.sep}public${path.sep}js${path.sep}`)));
});

for (const file of files) {
  test(`node --check ${path.relative(ROOT, file)}`, () => {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 20000 });
    } catch (err) {
      const message = String(err.stderr ?? err.message ?? err);
      assert.fail(`${path.relative(ROOT, file)} does not parse:\n${message}`);
    }
  });
}
