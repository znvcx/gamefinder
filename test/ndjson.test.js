import assert from 'node:assert/strict';
import test from 'node:test';
import { api, ApiError } from '../public/js/api.js';

test('annule et libère le flux NDJSON si le traitement d’un événement échoue', async (t) => {
  const failure = new ApiError(500, "L'import s'est arrêté en cours de route.");
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"type":"error"}\n'));
    },
    cancel() {
      cancelled = true;
      throw new Error('Échec de l’annulation');
    },
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(body));

  await assert.rejects(api.stream('/me/import', {}, (event) => {
    assert.equal(event.type, 'error');
    throw failure;
  }), (error) => error === failure);
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});
