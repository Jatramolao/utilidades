import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearFecha } from '../js/dom.js';

test('la fecha se muestra en castellano con día de la semana', () => {
  assert.match(formatearFecha('2026-12-03'), /^jueves,? 3 de diciembre$/);
});
