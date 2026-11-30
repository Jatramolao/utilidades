/**
 * Entrada de la API en Vercel: una sola función para todas las rutas. Solo
 * traduce HTTP ↔ `_lib/rutas.js`. Se llama `index.js` y no `[...ruta].js`
 * porque el catch-all por nombre de archivo de Vercel no resuelve más de un
 * segmento; `vercel.json` reescribe y el camino llega en `ruta`.
 */

import { manejar } from './_lib/rutas.js';
import { crearStoreRedis } from './_lib/store-redis.js';
import { resolverPeticion } from './_lib/camino.js';

let store = null;
const obtenerStore = () => (store ??= crearStoreRedis());

async function leerCuerpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  const trozos = [];
  for await (const trozo of req) trozos.push(trozo);
  if (trozos.length === 0) return null;
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return null; }
}

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host ?? 'localhost'}`);
  const { segmentos } = resolverPeticion(url);
  let resultado;
  try {
    const cuerpo = req.method === 'GET' ? null : await leerCuerpo(req);
    resultado = await manejar(
      { metodo: req.method, segmentos, cuerpo, autorizacion: req.headers.authorization },
      { store: obtenerStore(), clave: process.env.DOCENTE_CLAVE },
    );
  } catch (falla) {
    console.error('[orden-alumnos]', falla);
    const faltaBase = falla.message?.startsWith('Falta la conexión a Redis');
    resultado = {
      estado: faltaBase ? 500 : 503,
      cuerpo: {
        error: faltaBase
          ? 'Falta configurar Redis. Conecta Upstash en Storage y vuelve a desplegar.'
          : 'El servicio no está disponible. Reintentando…',
      },
    };
  }

  res.statusCode = resultado.estado;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(resultado.cuerpo));
}
