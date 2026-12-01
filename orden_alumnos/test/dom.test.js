import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearFecha, rango } from '../js/dom.js';

test('la fecha se muestra en castellano con día de la semana', () => {
  assert.match(formatearFecha('2026-12-03'), /^jueves,? 3 de diciembre$/);
});

test('un rango de horas se escribe con "a", sin guiones largos', () => {
  assert.equal(rango('10:00', '10:15'), '10:00 a 10:15');
});
