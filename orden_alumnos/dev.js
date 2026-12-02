/**
 * Servidor local: estáticos + /api, sin dependencias.
 * Usa Redis si hay credenciales en el entorno y memoria si no.
 * La clave de docente local es "docente" salvo que DOCENTE_CLAVE diga otra.
 *
 *   node dev.js [puerto]
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { manejar } from './api/_lib/rutas.js';
import { crearStoreMemoria } from './api/_lib/store-memoria.js';
import { crearStoreRedis } from './api/_lib/store-redis.js';
import { leerCuerpo, CuerpoGrande } from './api/_lib/cuerpo.js';

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const PUERTO = Number(process.argv[2] ?? process.env.PORT ?? 3000);
const CLAVE = process.env.DOCENTE_CLAVE ?? 'docente';

// Solo este equipo, salvo que se pida otra cosa: la clave local por defecto es conocida.
const HOST = process.env.HOST ?? '127.0.0.1';

// Las mismas cabeceras de seguridad que publica Vercel, leídas de vercel.json.
const VERCEL = JSON.parse(await readFile(join(RAIZ, 'vercel.json'), 'utf8'));
const CABECERAS = VERCEL.headers.find((h) => h.source === '/(.*)')?.headers ?? [];

const { store, almacen } = (() => {
  try {
    return { store: crearStoreRedis(), almacen: 'Upstash Redis' };
  } catch {
    return { store: crearStoreMemoria(), almacen: 'memoria (se pierde al cerrar)' };
  }
})();

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const PAGINAS = /^(index|docente|a)\.html$/;
const PUBLICO = /^(js|css|fonts)\/[\w\-./]+\.(js|css|svg|woff2)$/;

function rutaEstatica(pathname) {
  if (pathname === '/') return '/index.html';
  if (pathname === '/docente') return '/docente.html';
  if (/^\/a\/[^/]+$/.test(pathname)) return '/a.html';
  return pathname;
}

createServer(async (req, res) => {
  for (const { key, value } of CABECERAS) res.setHeader(key, value);
  const url = new URL(req.url, `http://localhost:${PUERTO}`);
  const partes = url.pathname.split('/').filter(Boolean);

  if (partes[0] === 'api') {
    let resultado;
    try {
      const cuerpo = req.method === 'GET' ? null : await leerCuerpo(req);
      resultado = await manejar(
        { metodo: req.method, segmentos: partes.slice(1), cuerpo, autorizacion: req.headers.authorization },
        { store, clave: CLAVE },
      );
    } catch (falla) {
      if (falla instanceof CuerpoGrande) {
        resultado = { estado: 413, cuerpo: { error: falla.message } };
      } else {
        console.error(falla);
        resultado = { estado: 503, cuerpo: { error: 'El servicio no está disponible' } };
      }
    }
    res.statusCode = resultado.estado;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(resultado.cuerpo));
    return;
  }

  // Lista blanca, no negra: en macOS el sistema de archivos no distingue
  // mayúsculas, así que una negra dejaba pasar /API/_lib/rutas.js (código del servidor).
  const relativa = normalize(rutaEstatica(url.pathname)).replace(/^[/\\]+/, '');
  const destino = join(RAIZ, relativa);
  if (!(PAGINAS.test(relativa) || PUBLICO.test(relativa)) || !destino.startsWith(RAIZ)) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('No encontrado');
    return;
  }
  try {
    const contenido = await readFile(destino);
    res.setHeader('Content-Type', TIPOS[extname(destino)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(contenido);
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('No encontrado');
  }
}).listen(PUERTO, HOST, () => {
  console.log(`orden-alumnos en http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PUERTO}`);
  console.log(`almacén: ${almacen}`);
  console.log(`clave de docente: ${process.env.DOCENTE_CLAVE ? '(de DOCENTE_CLAVE)' : 'docente'}`);
});
