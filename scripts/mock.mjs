// Essayer GameFinder sans clé : un faux RAWG et un faux CheapShark, et l'application qui s'y branche.
//   npm run mock   puis   http://127.0.0.1:3200
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startMock } from './mock-rawg.mjs';

const root = path.resolve(import.meta.dirname, '..');
// Dans un conteneur : MOCK_HOST=0.0.0.0, un MOCK_PORT publié, et MOCK_PUBLIC_URL, l'adresse où le navigateur trouve les images.
const mock = await startMock(Number(process.env.MOCK_PORT) || 0, process.env.MOCK_HOST || '127.0.0.1');
if (process.env.MOCK_PUBLIC_URL) mock.env.RAWG_IMAGE_BASE = `${process.env.MOCK_PUBLIC_URL.replace(/\/+$/, '')}/media`;
console.log(`Faux RAWG et CheapShark sur ${mock.base}`);

const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATA_DIR: process.env.DATA_DIR || path.join(root, 'data-mock'), ...mock.env, ALLOW_PRIVATE_URLS: 'true', TELEMETRY_URL: '' },
});
const stop = () => {
  app.kill();
  mock.close();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
app.on('exit', () => process.exit(0));
