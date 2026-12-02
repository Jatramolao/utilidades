import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { leerCuerpo, CuerpoGrande, MAX_CUERPO } from '../api/_lib/cuerpo.js';

const peticion = (trozos, headers = {}) =>
  Object.assign(Readable.from(trozos.map((t) => Buffer.from(t))), { headers });

test('lee JSON que llega en trozos', async () => {
  assert.deepEqual(await leerCuerpo(peticion(['{"a":', '1}'])), { a: 1 });
});

test('cuerpo vacío o que no es JSON da null', async () => {
  assert.equal(await leerCuerpo(peticion([])), null);
  assert.equal(await leerCuerpo(peticion(['no es json'])), null);
});

test('acepta el cuerpo que Vercel ya interpretó', async () => {
  assert.deepEqual(await leerCuerpo({ headers: {}, body: { a: 1 } }), { a: 1 });
  assert.deepEqual(await leerCuerpo({ headers: {}, body: '{"a":2}' }), { a: 2 });
});

test('rechaza un cuerpo que declara más del máximo', async () => {
  await assert.rejects(leerCuerpo(peticion([], { 'content-length': String(MAX_CUERPO + 1) })), CuerpoGrande);
});

test('rechaza un cuerpo que supera el máximo aunque no lo declare', async () => {
  await assert.rejects(leerCuerpo(peticion(['x'.repeat(MAX_CUERPO + 1)])), CuerpoGrande);
});

test('un req.body que lanza al leerse (JSON inválido en Vercel) da null', async () => {
  const req = { headers: {}, get body() { throw new SyntaxError('bad'); } };
  assert.equal(await leerCuerpo(req), null);
});
