/**
 * La única puerta del panel docente: una clave compartida en DOCENTE_CLAVE.
 * Se comparan los hash para que la comparación dure lo mismo sin importar
 * cuántos caracteres acierte quien prueba.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

const PREFIJO = 'Bearer ';
const hash = (texto) => createHash('sha256').update(texto).digest();

export function esDocente(encabezado, clave) {
  if (!clave) return false;
  if (typeof encabezado !== 'string' || !encabezado.startsWith(PREFIJO)) return false;
  return timingSafeEqual(hash(encabezado.slice(PREFIJO.length)), hash(clave));
}
