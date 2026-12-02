/** Cliente de la API, sondeo y lo poco que se guarda en el navegador. */

const CLAVE_DOCENTE = 'agenda:clave';

/** Una petición que no responde en este tiempo cuenta como sin conexión. */
export const TIEMPO_MAX_MS = 8000;

export const resolverIntervalo = (cadaMs) => (typeof cadaMs === 'function' ? cadaMs() : cadaMs);

export function leerLocal(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
}
export function guardarLocal(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento: no pasa nada */ }
}
export const leerClave = () => leerLocal(CLAVE_DOCENTE);
export const guardarClave = (clave) => guardarLocal(CLAVE_DOCENTE, clave);
export function borrarLocal(clave) {
  try { localStorage.removeItem(clave); } catch { /* idem */ }
}
export function borrarClave() {
  try { localStorage.removeItem(CLAVE_DOCENTE); } catch { /* idem */ }
}

export function senalConLimite(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controlador = new AbortController();
  setTimeout(() => controlador.abort(), ms);
  return controlador.signal;
}

export async function pedir(metodo, ruta, { cuerpo, clave } = {}) {
  const headers = {};
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (clave) headers.Authorization = `Bearer ${clave}`;
  const respuesta = await fetch(`/api/${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: senalConLimite(TIEMPO_MAX_MS),
  });
  let datos = null;
  try { datos = await respuesta.json(); } catch { /* cuerpo vacío */ }
  return { estado: respuesta.status, datos };
}

/**
 * Corre `tarea` ahora y luego cada `cadaMs`, solo con la pestaña visible:
 * un teléfono bloqueado no gasta peticiones. Al volver a la pestaña refresca
 * de inmediato. Nunca hay dos vueltas en curso a la vez.
 * `cadaMs` puede ser un número o una función que lo calcula en cada vuelta.
 */
export function sondear(tarea, cadaMs = 3000) {
  let temporizador = null;
  let enCurso = false;
  let activo = true;

  async function vuelta() {
    clearTimeout(temporizador);
    if (!activo || enCurso) return;
    if (document.visibilityState === 'visible') {
      enCurso = true;
      try { await tarea(); } catch (falla) { console.warn(falla); } finally { enCurso = false; }
    }
    if (activo) temporizador = setTimeout(vuelta, resolverIntervalo(cadaMs));
  }

  const alVolver = () => { if (document.visibilityState === 'visible') vuelta(); };
  document.addEventListener('visibilitychange', alVolver);
  vuelta();

  return () => {
    activo = false;
    clearTimeout(temporizador);
    document.removeEventListener('visibilitychange', alVolver);
  };
}
