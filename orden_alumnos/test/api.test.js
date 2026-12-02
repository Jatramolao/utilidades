import test from 'node:test';
import assert from 'node:assert/strict';
import { pedir, resolverIntervalo, senalConLimite, TIEMPO_MAX_MS } from '../js/api.js';

test('cada petición lleva un tiempo máximo de espera', async (t) => {
  let opciones;
  t.mock.method(globalThis, 'fetch', async (_url, op) => {
    opciones = op;
    return { status: 200, json: async () => ({ ok: true }) };
  });
  const r = await pedir('GET', 'agendas/abc234');
  assert.equal(r.estado, 200);
  assert.ok(opciones.signal instanceof AbortSignal);
  assert.equal(TIEMPO_MAX_MS, 8000);
});

test('el intervalo de sondeo puede ser fijo o calcularse en cada vuelta', () => {
  assert.equal(resolverIntervalo(3000), 3000);
  let cerrada = false;
  const segunEstado = () => (cerrada ? 20000 : 4000);
  assert.equal(resolverIntervalo(segunEstado), 4000);
  cerrada = true;
  assert.equal(resolverIntervalo(segunEstado), 20000);
});

test('senalConLimite usa la función nativa cuando existe', () => {
  assert.ok(senalConLimite(1000) instanceof AbortSignal);
});

test('senalConLimite aborta por su cuenta si AbortSignal.timeout no existe (teléfonos antiguos)', async () => {
  const original = AbortSignal.timeout;
  try {
    AbortSignal.timeout = undefined;
    const senal = senalConLimite(10);
    assert.ok(senal instanceof AbortSignal);
    assert.equal(senal.aborted, false);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(senal.aborted, true);
  } finally {
    AbortSignal.timeout = original;
  }
});
