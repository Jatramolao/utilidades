/**
 * Validación de lo que llega del cliente. El servidor no confía en el
 * navegador: todo largo, formato y rango se vuelve a revisar aquí.
 */

import { cortarBloques, aMinutos, CAMBIO_DEFECTO } from '../../js/bloques.js';

export const MAX_TITULO = 80;
export const MAX_GRUPO = 60;
export const MAX_INTEGRANTES = 200;

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

function texto(valor, max, nombre) {
  if (typeof valor !== 'string') return { error: `Falta ${nombre}` };
  const limpio = valor.trim().replace(/\s+/g, ' ');
  if (!limpio) return { error: `Falta ${nombre}` };
  if (limpio.length > max) return { error: `${nombre} admite hasta ${max} caracteres` };
  return { valor: limpio };
}

function fechaValida(valor) {
  if (typeof valor !== 'string') return false;
  const m = FECHA.exec(valor);
  if (!m) return false;
  const [anio, mes, dia] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function validarNuevaAgenda(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object') return { error: 'Faltan los datos de la agenda' };

  const titulo = texto(cuerpo.titulo, MAX_TITULO, 'el título');
  if (titulo.error) return titulo;
  if (!fechaValida(cuerpo.fecha)) return { error: 'Fecha inválida' };

  const cambio = cuerpo.cambio === undefined || cuerpo.cambio === '' ? CAMBIO_DEFECTO : Number(cuerpo.cambio);
  if (typeof cuerpo.inicio !== 'string' || typeof cuerpo.fin !== 'string') return { error: 'Horario inválido' };
  const corte = cortarBloques(cuerpo.inicio, cuerpo.fin, cambio);
  if (corte.error) return corte;

  return {
    agenda: {
      titulo: titulo.valor,
      fecha: cuerpo.fecha,
      inicio: cuerpo.inicio,
      fin: cuerpo.fin,
      cambio,
      bloques: corte.bloques,
    },
  };
}

const EDITABLES = ['titulo', 'fecha', 'estado'];
const ESTADOS = ['activa', 'archivada'];

/** Lo que el docente puede cambiar de una agenda ya creada. El horario no: movería los lugares reservados. */
export function validarCambios(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { error: 'Faltan los cambios' };
  const campos = Object.keys(cuerpo);
  if (campos.length === 0) return { error: 'Faltan los cambios' };
  if (campos.some((c) => !EDITABLES.includes(c))) {
    return { error: 'Solo se pueden cambiar el título, la fecha o el estado' };
  }
  const cambios = {};
  if ('titulo' in cuerpo) {
    const titulo = texto(cuerpo.titulo, MAX_TITULO, 'el título');
    if (titulo.error) return titulo;
    cambios.titulo = titulo.valor;
  }
  if ('fecha' in cuerpo) {
    if (!fechaValida(cuerpo.fecha)) return { error: 'Fecha inválida' };
    cambios.fecha = cuerpo.fecha;
  }
  if ('estado' in cuerpo) {
    if (!ESTADOS.includes(cuerpo.estado)) return { error: 'Estado inválido' };
    cambios.estado = cuerpo.estado;
  }
  return { cambios };
}

export function validarReserva(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object') return { error: 'Faltan los datos de la reserva' };
  if (typeof cuerpo.bloque !== 'string' || aMinutos(cuerpo.bloque) === null) return { error: 'Bloque inválido' };

  const grupo = texto(cuerpo.grupo, MAX_GRUPO, 'el nombre del grupo');
  if (grupo.error) return grupo;
  const integrantes = texto(cuerpo.integrantes, MAX_INTEGRANTES, 'los integrantes');
  if (integrantes.error) return integrantes;

  return { reserva: { bloque: cuerpo.bloque, grupo: grupo.valor, integrantes: integrantes.valor } };
}

/**
 * Clave con la que se compara el nombre de un grupo dentro de una agenda:
 * "Los Pumás", "los  pumas" y "LOS-PUMAS" son el mismo grupo.
 */
export function claveGrupo(nombre) {
  const base = String(nombre).trim().toLowerCase();
  const clave = base.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
  return clave || base;
}
