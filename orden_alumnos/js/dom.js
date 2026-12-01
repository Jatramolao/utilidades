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
