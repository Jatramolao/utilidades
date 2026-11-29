/**
 * Almacén sobre Upstash Redis vía su API REST, sin dependencias.
 *
 *   agenda:indice          SET    ids de todas las agendas
 *   agenda:<id>:meta       STRING JSON de la agenda
 *   agenda:<id>:reservas   HASH   bloque "HH:MM" → JSON {grupo, integrantes, creada}
 *
 * Nada vence: las agendas viven hasta que el docente las borra.
 *
 * La carrera de inscripción la resuelve HSETNX: de N intentos simultáneos
 * sobre el mismo bloque, Redis deja escribir a uno solo. No hay lectura
 * previa que pueda quedar vieja.
 *
 * Credenciales: UPSTASH_REDIS_REST_URL/TOKEN (Upstash directo) o
 * KV_REST_API_URL/TOKEN (la integración del Marketplace de Vercel, que es lo
 * normal al conectar desde Storage). KV_REST_API_READ_ONLY_TOKEN no sirve:
 * la app escribe.
 */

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
      const r = await comando('SET', K.meta(meta.id), JSON.stringify(meta), 'NX');
      if (r !== 'OK') return false;
      await comando('SADD', K.indice, meta.id);
      return true;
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
      return Number(await comando('HSETNX', K.reservas(id), bloque, JSON.stringify(datos))) === 1;
    },

    async liberar(id, bloque) {
      return Number(await comando('HDEL', K.reservas(id), bloque)) === 1;
    },

    async cambiarEstado(id, estado) {
      const meta = await leerAgenda(id);
      if (!meta) return null;
      meta.estado = estado;
      await comando('SET', K.meta(id), JSON.stringify(meta), 'XX');
      return meta;
    },

    async borrarAgenda(id) {
      await comando('DEL', K.meta(id), K.reservas(id));
      await comando('SREM', K.indice, id);
    },
  };
}
