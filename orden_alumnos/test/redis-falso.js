/**
 * Un Redis de juguete detrás de un `fetch` falso, con solo los comandos que
 * usa store-redis.js. Registra cada comando para poder revisar su forma
 * (por ejemplo, que ninguno fije vencimiento).
 */

import { SCRIPTS } from '../api/_lib/scripts-redis.js';

export function crearRedisFalso() {
  const datos = new Map();
  const comandos = [];

  // Cada script se emula con los mismos pasos que su Lua (ver scripts-redis.js).
  // Corre sin interrupciones porque es síncrono, igual que un script en Redis.
  const llamar = (...partes) => ejecutar(partes.map(String));
  const EMULADOS = new Map([
    [SCRIPTS.reservar, ([meta, reservas, grupos], [bloque, datos, clave]) => {
      const m = llamar('GET', meta);
      if (m == null) return ['no-existe'];
      if (!m.includes('"estado":"activa"')) return ['cerrada'];
      if (clave !== '') {
        const suyo = llamar('HGET', grupos, clave);
        if (suyo != null && llamar('HEXISTS', reservas, suyo) === 1) return ['repetido', suyo];
      }
      if (llamar('HSETNX', reservas, bloque, datos) === 0) return ['tomado'];
      if (clave !== '') llamar('HSET', grupos, clave, bloque);
      return ['ok'];
    }],
    [SCRIPTS.liberar, ([reservas, grupos], [bloque, clave]) => {
      const actual = llamar('HGET', reservas, bloque);
      if (actual == null) return 'libre';
      if (clave !== '' && llamar('HGET', grupos, clave) === bloque) {
        llamar('HDEL', reservas, bloque);
        llamar('HDEL', grupos, clave);
        return 'liberado';
      }
      if (!actual.includes('"clave":')) {
        llamar('HDEL', reservas, bloque);
        return 'liberado';
      }
      return 'distinto';
    }],
    [SCRIPTS.crear, ([meta, indice], [json, id]) => {
      if (llamar('SET', meta, json, 'NX') == null) return 0;
      llamar('SADD', indice, id);
      return 1;
    }],
    [SCRIPTS.actualizar, ([meta], [leida, nueva]) => {
      const actual = llamar('GET', meta);
      if (actual == null) return 'no-existe';
      if (actual !== leida) return 'cambio';
      llamar('SET', meta, nueva);
      return 'ok';
    }],
    [SCRIPTS.borrar, ([meta, reservas, grupos, indice], [id]) => {
      llamar('DEL', meta, reservas, grupos);
      llamar('SREM', indice, id);
      return 1;
    }],
  ]);

  function ejecutar([cmd, ...a]) {
    switch (cmd) {
      case 'SET': {
        const [clave, valor, ...op] = a;
        const existe = datos.has(clave);
        if (op.includes('NX') && existe) return null;
        if (op.includes('XX') && !existe) return null;
        datos.set(clave, valor);
        return 'OK';
      }
      case 'GET': return datos.get(a[0]) ?? null;
      case 'MGET': return a.map((clave) => datos.get(clave) ?? null);
      case 'SADD': {
        const s = datos.get(a[0]) ?? new Set();
        datos.set(a[0], s);
        let n = 0;
        for (const m of a.slice(1)) if (!s.has(m)) { s.add(m); n++; }
        return n;
      }
      case 'SMEMBERS': return [...(datos.get(a[0]) ?? [])];
      case 'SREM': {
        const s = datos.get(a[0]);
        let n = 0;
        if (s) for (const m of a.slice(1)) if (s.delete(m)) n++;
        return n;
      }
      case 'DEL': {
        let n = 0;
        for (const clave of a) if (datos.delete(clave)) n++;
        return n;
      }
      case 'HSETNX': {
        const [clave, campo, valor] = a;
        const h = datos.get(clave) ?? new Map();
        datos.set(clave, h);
        if (h.has(campo)) return 0;
        h.set(campo, valor);
        return 1;
      }
      case 'HGET': return datos.get(a[0])?.get(a[1]) ?? null;
      case 'HEXISTS': return datos.get(a[0])?.has(a[1]) ? 1 : 0;
      case 'HGETALL': {
        const h = datos.get(a[0]);
        return h ? [...h].flat() : [];
      }
      case 'HDEL': {
        const h = datos.get(a[0]);
        let n = 0;
        if (h) for (const campo of a.slice(1)) if (h.delete(campo)) n++;
        return n;
      }
      case 'HSET': {
        const [clave, campo, valor] = a;
        const h = datos.get(clave) ?? new Map();
        datos.set(clave, h);
        const nuevo = h.has(campo) ? 0 : 1;
        h.set(campo, valor);
        return nuevo;
      }
      case 'EVAL': {
        const [script, cuantas, ...resto] = a;
        const emulado = EMULADOS.get(script);
        if (!emulado) throw new Error('Script no emulado');
        const n = Number(cuantas);
        return emulado(resto.slice(0, n), resto.slice(n));
      }
      default:
        throw new Error(`Comando no emulado: ${cmd}`);
    }
  }

  async function fetchFalso(_url, opciones) {
    const partes = JSON.parse(opciones.body);
    comandos.push(partes);
    let cuerpo;
    try {
      cuerpo = { result: ejecutar(partes) };
    } catch (fallo) {
      cuerpo = { error: fallo.message };
    }
    return { ok: true, status: 200, json: async () => cuerpo };
  }

  return { fetch: fetchFalso, comandos };
}
