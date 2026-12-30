import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('un fichier de secret vide empêche le démarrage', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-secret-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.secret');
  fs.writeFileSync(file, '\n');

  const url = new URL('../src/config.js', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)});`], {
    env: { ...process.env, APP_SECRET: '', SECRET_FILE: file, DATA_DIR: dir },
    encoding: 'utf8',
  });

  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /est vide/);
});
