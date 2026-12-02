import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearFecha, rango, pintarFilas, olvidarFilas, lugar } from '../js/dom.js';

test('la fecha se muestra en castellano con día de la semana', () => {
  assert.match(formatearFecha('2026-12-03'), /^jueves,? 3 de diciembre$/);
});

test('un rango de horas se escribe con "a", sin guiones largos', () => {
  assert.equal(rango('10:00', '10:15'), '10:00 a 10:15');
});

// Lista y filas mínimas: solo lo que usa pintarFilas (clases e hijos).
function falsoNodo() {
  const clases = new Set();
  return {
    hijos: [],
    classList: {
      add: (c) => clases.add(c),
      toggle: (c, si) => (si ? clases.add(c) : clases.delete(c)),
      contains: (c) => clases.has(c),
    },
    replaceChildren(...n) { this.hijos = n; },
  };
}
const fila = (clave, estado) => ({ nodo: falsoNodo(), clave, estado });

test('la primera pintada entra en cascada y ninguna fila destella', () => {
  const lista = falsoNodo();
  const filas = [fila('10:00', ''), fila('10:17', 'A')];
  pintarFilas(lista, filas);
  assert.equal(lista.classList.contains('cascada'), true);
  assert.deepEqual(lista.hijos, filas.map((f) => f.nodo));
  assert.equal(filas.some((f) => f.nodo.classList.contains('cambio')), false);
});

test('después solo destella la fila cuyo estado cambió, sin repetir la cascada', () => {
  const lista = falsoNodo();
  pintarFilas(lista, [fila('10:00', ''), fila('10:17', 'A')]);
  const nuevas = [fila('10:00', 'B'), fila('10:17', 'A')];
  pintarFilas(lista, nuevas);
  assert.equal(lista.classList.contains('cascada'), false);
  assert.equal(nuevas[0].nodo.classList.contains('cambio'), true);
  assert.equal(nuevas[1].nodo.classList.contains('cambio'), false);
});

test('al olvidar la lista (otra agenda) vuelve a entrar en cascada', () => {
  const lista = falsoNodo();
  pintarFilas(lista, [fila('10:00', '')]);
  olvidarFilas(lista);
  const otra = [fila('10:00', 'A')];
  pintarFilas(lista, otra);
  assert.equal(lista.classList.contains('cascada'), true);
  assert.equal(otra[0].nodo.classList.contains('cambio'), false);
});

test('el lugar se nombra por su número y el horario va como dato', () => {
  assert.equal(lugar(2, '10:17', '10:32'), 'lugar 2, de 10:17 a 10:32');
});
