/**
 * Lee el cuerpo JSON de una petición con un tope de tamaño, para Vercel y para
 * el servidor local. Vercel a veces entrega `req.body` ya interpretado; si no,
 * se lee el stream. Un cuerpo más grande que el tope corta la lectura con
 * CuerpoGrande (la API responde 413) en vez de juntarlo entero en memoria.
 */

export const MAX_CUERPO = 16 * 1024;

export class CuerpoGrande extends Error {
  constructor() {
    super('La petición es demasiado grande');
  }
}

export async function leerCuerpo(req, max = MAX_CUERPO) {
  const declarado = Number(req.headers?.['content-length'] ?? 0);
  if (declarado > max) throw new CuerpoGrande();
  let body;
  try { body = req.body; } catch { return null; }
  if (body && typeof body === 'object') return body;
  if (typeof body === 'string') {
    if (Buffer.byteLength(body) > max) throw new CuerpoGrande();
    try { return JSON.parse(body); } catch { return null; }
  }
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > max) throw new CuerpoGrande();
    trozos.push(trozo);
  }
  if (trozos.length === 0) return null;
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return null; }
}
