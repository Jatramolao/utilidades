/**
 * Entrada de la API en Vercel: una sola función para todas las rutas. Solo
 * traduce HTTP ↔ `_lib/rutas.js`. Se llama `index.js` y no `[...ruta].js`
 * porque el catch-all por nombre de archivo de Vercel no resuelve más de un
 * segmento; `vercel.json` reescribe y el camino llega en `ruta`.
 */

import { manejar } from './_lib/rutas.js';
import { crearStoreRedis } from './_lib/store-redis.js';
import { resolverPeticion } from './_lib/camino.js';
import { leerCuerpo, CuerpoGrande } from './_lib/cuerpo.js';

let store = null;
const obtenerStore = () => (store ??= crearStoreRedis());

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
    if (falla instanceof CuerpoGrande) {
      resultado = { estado: 413, cuerpo: { error: falla.message } };
    } else {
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
  }

  res.statusCode = resultado.estado;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(resultado.cuerpo));
}
