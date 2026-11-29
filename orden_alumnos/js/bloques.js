/**
 * Corte de un rango horario en bloques de presentación.
 *
 * Es puro y vive en js/ porque lo usan los dos lados: el servidor para crear
 * la agenda, y el panel docente para la vista previa antes de crearla. Así la
 * vista previa nunca promete bloques distintos de los que se guardan.
 *
 * Cada bloque dura DURACION minutos y el siguiente empieza `cambio` minutos
 * después de que termina el anterior. Después del último no hay cambio.
 */

export const DURACION = 15;
export const MAX_BLOQUES = 40;
export const CAMBIO_MIN = 0;
export const CAMBIO_MAX = 10;
export const CAMBIO_DEFECTO = 2;

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function aMinutos(hhmm) {
  const m = HORA.exec(String(hhmm));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function aHora(minutos) {
  const h = String(Math.floor(minutos / 60)).padStart(2, '0');
  const m = String(minutos % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function finDeBloque(inicio) {
  return aHora(aMinutos(inicio) + DURACION);
}

export function cortarBloques(inicio, fin, cambio = CAMBIO_DEFECTO) {
  const desde = aMinutos(inicio);
  const hasta = aMinutos(fin);
  if (desde === null || hasta === null) return { error: 'Hora inválida: usa el formato HH:MM' };
  if (!Number.isInteger(cambio) || cambio < CAMBIO_MIN || cambio > CAMBIO_MAX) {
    return { error: `El cambio entre grupos debe ser de ${CAMBIO_MIN} a ${CAMBIO_MAX} minutos` };
  }
  if (hasta <= desde) return { error: 'La hora de fin debe ser posterior a la de inicio' };

  const bloques = [];
  for (let t = desde; t + DURACION <= hasta; t += DURACION + cambio) bloques.push(aHora(t));

  if (bloques.length === 0) return { error: `No cabe ningún bloque de ${DURACION} minutos` };
  if (bloques.length > MAX_BLOQUES) return { error: `Máximo ${MAX_BLOQUES} bloques por agenda` };

  const terminaUltimo = finDeBloque(bloques.at(-1));
  return { bloques, terminaUltimo, sobra: hasta - aMinutos(terminaUltimo) };
}
