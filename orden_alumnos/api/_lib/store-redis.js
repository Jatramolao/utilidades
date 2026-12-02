/**
 * Almacén sobre Upstash Redis vía su API REST, sin dependencias.
 *
 *   agenda:indice          SET    ids de todas las agendas
 *   agenda:<id>:meta       STRING JSON de la agenda
 *   agenda:<id>:reservas   HASH   bloque "HH:MM" → JSON {grupo, integrantes, creada, clave}
 *   agenda:<id>:grupos     HASH   clave del grupo → bloque "HH:MM"
 *
 * Nada vence: las agendas viven hasta que el docente las borra.
 *
 * Cada escritura es un solo EVAL de los scripts de scripts-redis.js: Redis los
 * ejecuta enteros, así que no hay estados a medias ni lecturas que queden viejas
 * entre comprobar y escribir. De N reservas simultáneas al mismo bloque gana una.
 *
 * Credenciales: UPSTASH_REDIS_REST_URL/TOKEN (Upstash directo) o
 * KV_REST_API_URL/TOKEN (la integración del Marketplace de Vercel, que es lo
 * normal al conectar desde Storage). KV_REST_API_READ_ONLY_TOKEN no sirve:
 * la app escribe.
 */

import { SCRIPTS } from './scripts-redis.js';

const NOMBRES_URL = ['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL'];
const NOMBRES_TOKEN = ['UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN'];

const primero = (entorno, nombres) => nombres.map((n) => entorno[n]).find(Boolean);

export function leerCredenciales(entorno = process.env, explicitas = {}) {
  const url = explicitas.url ?? primero(entorno, NOMBRES_URL);
  const token = explicitas.token ?? primero(entorno, NOMBRES_TOKEN);
  if (!url || !token) {
    throw new Error(
      'Falta la conexión a Redis. Se buscó ' +
        `${NOMBRES_URL.join(' o ')} para la URL y ${NOMBRES_TOKEN.join(' o ')} para el token.`,
    );
  }
  return { url, token };
}

const K = {
  indice: 'agenda:indice',
  meta: (id) => `agenda:${id}:meta`,
  reservas: (id) => `agenda:${id}:reservas`,
  grupos: (id) => `agenda:${id}:grupos`,
};

export function crearStoreRedis({ entorno = process.env, fetch: pedir = globalThis.fetch, ...explicitas } = {}) {
  const { url, token } = leerCredenciales(entorno, explicitas);
  const base = url.replace(/\/+$/, '');

  async function comando(...partes) {
    const respuesta = await pedir(base, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(partes.map(String)),
    });
    if (!respuesta.ok) throw new Error(`Redis respondió ${respuesta.status}`);
    const { result, error } = await respuesta.json();
    if (error) throw new Error(`Redis: ${error}`);
    return result;
  }

  async function leerAgenda(id) {
    const crudo = await comando('GET', K.meta(id));
    return crudo ? JSON.parse(crudo) : null;
  }

  return {
    async crearAgenda(meta) {
      const r = await comando('EVAL', SCRIPTS.crear, 2, K.meta(meta.id), K.indice, JSON.stringify(meta), meta.id);
      return Number(r) === 1;
    },

    async listarAgendas() {
      const ids = await comando('SMEMBERS', K.indice);
      if (!ids?.length) return [];
      const crudos = await comando('MGET', ...ids.map(K.meta));
      return crudos.filter(Boolean).map((c) => JSON.parse(c));
    },

    leerAgenda,

    async leerReservas(id) {
      const plano = (await comando('HGETALL', K.reservas(id))) ?? [];
      const salida = {};
      for (let i = 0; i < plano.length; i += 2) salida[plano[i]] = JSON.parse(plano[i + 1]);
      return salida;
    },

    async reservar(id, bloque, datos) {
      const [motivo, suyo] = await comando(
        'EVAL', SCRIPTS.reservar, 3, K.meta(id), K.reservas(id), K.grupos(id),
        bloque, JSON.stringify(datos), datos.clave ?? '',
      );
      if (motivo === 'ok') return { ok: true };
      if (motivo === 'repetido') return { ok: false, motivo, bloque: suyo };
      return { ok: false, motivo };
    },

    async liberar(id, bloque, clave) {
      return comando('EVAL', SCRIPTS.liberar, 2, K.reservas(id), K.grupos(id), bloque, clave ?? '');
    },

    // cambios: algunos de {titulo, fecha, estado}. Devuelve la agenda nueva o null si no existe.
    async actualizarAgenda(id, cambios) {
      for (let intento = 0; intento < 5; intento++) {
        const leida = await comando('GET', K.meta(id));
        if (!leida) return null;
        const meta = { ...JSON.parse(leida), ...cambios };
        const r = await comando('EVAL', SCRIPTS.actualizar, 1, K.meta(id), leida, JSON.stringify(meta));
        if (r === 'ok') return meta;
        if (r === 'no-existe') return null;
      }
      throw new Error('La agenda cambió varias veces seguidas; intenta de nuevo');
    },

    async borrarAgenda(id) {
      await comando('EVAL', SCRIPTS.borrar, 4, K.meta(id), K.reservas(id), K.grupos(id), K.indice, id);
    },
  };
}
