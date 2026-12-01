/**
 * Un Redis de juguete detrás de un `fetch` falso, con solo los comandos que
 * usa store-redis.js. Registra cada comando para poder revisar su forma
 * (por ejemplo, que ninguno fije vencimiento).
 */

export function crearRedisFalso() {
  const datos = new Map();
  const comandos = [];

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
