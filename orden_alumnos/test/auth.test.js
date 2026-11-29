import test from 'node:test';
import assert from 'node:assert/strict';
import { esDocente } from '../api/_lib/auth.js';

test('acepta solo el encabezado Bearer con la clave exacta', () => {
  assert.equal(esDocente('Bearer secreta', 'secreta'), true);
  assert.equal(esDocente('Bearer secret', 'secreta'), false);
  assert.equal(esDocente('secreta', 'secreta'), false);
  assert.equal(esDocente(undefined, 'secreta'), false);
});

test('sin clave configurada nadie es docente', () => {
  assert.equal(esDocente('Bearer ', ''), false);
  assert.equal(esDocente('Bearer x', undefined), false);
});
