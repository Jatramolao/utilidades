/** Utilidades mínimas de DOM. Se construye con nodos y textContent: nada de innerHTML con datos de alumnos. */

export function el(tag, atributos = {}, ...hijos) {
  const nodo = document.createElement(tag);
  for (const [nombre, valor] of Object.entries(atributos)) {
    if (valor == null || valor === false) continue;
    if (nombre.startsWith('on')) nodo.addEventListener(nombre.slice(2), valor);
    else nodo.setAttribute(nombre, valor === true ? '' : String(valor));
  }
  for (const hijo of hijos.flat()) if (hijo != null && hijo !== false) nodo.append(hijo);
  return nodo;
}

export const vaciar = (nodo) => nodo.replaceChildren();

const FORMATO = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });

/** "2026-12-03" → "jueves, 3 de diciembre". Mediodía para que ninguna zona horaria cambie el día. */
export function formatearFecha(iso) {
  return FORMATO.format(new Date(`${iso}T12:00:00`));
}

/** "10:00", "10:15" → "10:00 a 10:15". */
export const rango = (inicio, fin) => `${inicio} a ${fin}`;

/** El orden de presentación manda; el horario es el dato que lo acompaña. → "lugar 2, de 10:17 a 10:32". */
export const lugar = (numero, inicio, fin) => `lugar ${numero}, de ${rango(inicio, fin)}`;

/** Número de lugar grande a la izquierda de cada fila. "Lugar" queda solo para lectores de pantalla. */
export const celdaLugar = (numero) =>
  el('span', { class: 'lugar' }, el('span', { class: 'oculto' }, 'Lugar '), String(numero));

/** Horario como línea secundaria bajo el nombre del grupo. */
export const lineaHorario = (b) => el('small', { class: 'horario' }, rango(b.inicio, b.fin));

/*
 * Animación de listas que se redibujan al sondear.
 * La primera vez las filas entran en cascada (clase "cascada" en la lista).
 * Después, solo la fila cuyo estado cambió lleva "cambio", para que se note qué se movió
 * sin que toda la lista parpadee cada pocos segundos.
 */
const estadosPrevios = new WeakMap();

/** filas: [{ nodo, clave, estado }]. Reemplaza el contenido de la lista. */
export function pintarFilas(lista, filas) {
  const antes = estadosPrevios.get(lista);
  lista.classList.toggle('cascada', !antes);
  if (antes) {
    for (const f of filas) {
      if (antes.has(f.clave) && antes.get(f.clave) !== f.estado) f.nodo.classList.add('cambio');
    }
  }
  estadosPrevios.set(lista, new Map(filas.map((f) => [f.clave, f.estado])));
  lista.replaceChildren(...filas.map((f) => f.nodo));
}

/** La próxima pintada de esta lista vuelve a ser "primera" (se cambió de agenda o de vista). */
export const olvidarFilas = (lista) => estadosPrevios.delete(lista);

/** Vuelve a disparar la animación de un aviso cuyo texto cambió, aunque ya estuviera visible. */
export function destacar(nodo) {
  nodo.classList.remove('avisado');
  void nodo.offsetWidth; // fuerza el reinicio de la animación
  nodo.classList.add('avisado');
}
