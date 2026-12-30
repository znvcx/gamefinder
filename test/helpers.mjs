// Démarre l'application dans un dossier temporaire, branchée sur le faux RAWG, et fournit des clients avec cookie.
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMock } from '../scripts/mock-rawg.mjs';

const root = path.resolve(import.meta.dirname, '..');
const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

export async function startApp(env = {}) {
  const mock = await startMock();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-test-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    cwd: root,
    env: { ...process.env, ...mock.env, DATA_DIR: dir, PORT: String(port), HOST: '127.0.0.1', ALLOW_REGISTRATION: 'true', ALLOW_PRIVATE_URLS: 'true', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (d) => (errors += d));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`démarrage trop long\n${errors}`)), 15_000);
    child.stdout.on('data', (d) => String(d).includes('tourne sur') && (clearTimeout(timer), resolve()));
    child.on('exit', (c) => reject(new Error(`arrêt ${c}\n${errors}`)));
  });
  const base = `http://127.0.0.1:${port}`;

  function client() {
    let cookie = '';
    const call = async (method, p, body) => {
      const res = await fetch(`${base}/api${p}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-gamefinder': '1', cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: res.status, json, text, events: () => text.trim().split('\n').map((l) => JSON.parse(l)) };
    };
    const search = async (body) => {
      const events = (await call('POST', '/search', body)).events();
      const done = events.find((e) => e.type === 'done');
      if (!done) throw new Error(`recherche sans résultat : ${JSON.stringify(events.at(-1))}`);
      return done.search;
    };
    const register = (name) => call('POST', '/auth/register', { email: `${name.toLowerCase()}@test.fr`, name, password: 'trois mots sans lien 42' });
    return { call, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b ?? {}), patch: (p, b) => call('PATCH', p, b ?? {}), del: (p) => call('DELETE', p), search, register };
  }

  return {
    base,
    mock,
    client,
    errors: () => errors,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) {
        const gone = new Promise((r) => child.once('exit', r));
        child.kill();
        await gone;
      } else if (errors) {
        console.error(`[test] arrêt anticipé de l'application (code ${child.exitCode}, signal ${child.signalCode})\n${errors}`);
      }
      mock.close();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
