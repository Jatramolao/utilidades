/**
 * Ids de agenda: van en el link del alumno, así que son cortos y sin
 * caracteres que se confundan al dictarlos o leerlos de la pizarra
 * (sin 0/o, 1/l/i). 31^6 ≈ 900 millones: chocar es improbable, y igual se
 * reintenta al crear.
 */

import { randomBytes } from 'node:crypto';

export const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
export const LARGO_ID = 6;
const PATRON = new RegExp(`^[${ALFABETO}]{${LARGO_ID}}$`);

export function generarId() {
  let id = '';
  for (const byte of randomBytes(LARGO_ID)) id += ALFABETO[byte % ALFABETO.length];
  return id;
}

export function esIdValido(id) {
  return typeof id === 'string' && PATRON.test(id);
}
