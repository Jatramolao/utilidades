import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cortarBloques, aMinutos, aHora, finDeBloque, MAX_BLOQUES,
} from '../js/bloques.js';

test('convierte horas y minutos en ambos sentidos', () => {
  assert.equal(aMinutos('10:17'), 617);
  assert.equal(aMinutos('9:00'), null);
  assert.equal(aMinutos('24:00'), null);
  assert.equal(aHora(617), '10:17');
  assert.equal(aHora(5), '00:05');
  assert.equal(finDeBloque('10:17'), '10:32');
});

test('sin cambio, dos horas dan 8 bloques', () => {
  const r = cortarBloques('10:00', '12:00', 0);
  assert.equal(r.bloques.length, 8);
  assert.equal(r.bloques[1], '10:15');
  assert.equal(r.terminaUltimo, '12:00');
  assert.equal(r.sobra, 0);
});

test('con 2 minutos de cambio, dos horas dan 7 bloques', () => {
  const r = cortarBloques('10:00', '12:00', 2);
  assert.deepEqual(r.bloques, ['10:00', '10:17', '10:34', '10:51', '11:08', '11:25', '11:42']);
  assert.equal(r.terminaUltimo, '11:57');
  assert.equal(r.sobra, 3);
});

test('no se agrega cambio después del último bloque', () => {
  const r = cortarBloques('10:00', '10:32', 2);
  assert.deepEqual(r.bloques, ['10:00', '10:17']);
  assert.equal(r.sobra, 0);
});

test('rechaza rangos imposibles', () => {
  assert.ok(cortarBloques('12:00', '10:00', 2).error);
  assert.ok(cortarBloques('10:00', '10:00', 2).error);
  assert.ok(cortarBloques('10:00', '10:14', 0).error);
  assert.ok(cortarBloques('10:00', 'mediodía', 0).error);
});

test('rechaza un cambio fuera de 0 a 10 o no entero', () => {
  assert.ok(cortarBloques('10:00', '12:00', -1).error);
  assert.ok(cortarBloques('10:00', '12:00', 11).error);
  assert.ok(cortarBloques('10:00', '12:00', 1.5).error);
});

test(`admite hasta ${MAX_BLOQUES} bloques`, () => {
  assert.equal(cortarBloques('08:00', '18:00', 0).bloques.length, 40);
  assert.ok(cortarBloques('08:00', '18:15', 0).error);
});
