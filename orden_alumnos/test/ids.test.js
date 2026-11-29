import test from 'node:test';
import assert from 'node:assert/strict';
import { generarId, esIdValido, LARGO_ID } from '../api/_lib/ids.js';

test('genera ids de 6 caracteres sin letras ambiguas', () => {
  for (let i = 0; i < 200; i++) {
    const id = generarId();
    assert.equal(id.length, LARGO_ID);
    assert.ok(esIdValido(id), id);
    assert.doesNotMatch(id, /[01oli]/);
  }
});

test('reconoce ids inválidos', () => {
  assert.equal(esIdValido('abc'), false);
  assert.equal(esIdValido('ABCDEF'), false);
  assert.equal(esIdValido('abc0ef'), false);
  assert.equal(esIdValido(undefined), false);
});
