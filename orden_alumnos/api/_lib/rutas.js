/**
 * Lógica de la API. Agnóstica del transporte (Vercel o servidor local) y del
 * almacén (Redis o memoria), para probarla entera sin red.
 *
 *   GET    /agendas                      docente  lista con tomados/total
 *   POST   /agendas                      docente  crea
 *   GET    /agendas/<id>                 público  bloques con grupo (docente: + integrantes)
 *   PATCH  /agendas/<id>                 docente  {estado: activa|archivada}
 *   DELETE /agendas/<id>                 docente  borra agenda y reservas
 *   POST   /agendas/<id>/reservas        público  {bloque, grupo, integrantes}; un bloque por grupo
 *   DELETE /agendas/<id>/reservas/<HHMM> docente  {grupo}: libera si el bloque sigue siendo de ese grupo
 */

import { validarNuevaAgenda, validarReserva, claveGrupo } from './validar.js';
import { generarId, esIdValido } from './ids.js';
import { esDocente } from './auth.js';
import { finDeBloque } from '../../js/bloques.js';

const ESTADOS = ['activa', 'archivada'];

const ok = (estado, cuerpo) => ({ estado, cuerpo });
const fallo = (estado, error, codigo) => ({ estado, cuerpo: codigo ? { error, codigo } : { error } });
const noExiste = () => fallo(404, 'Esta agenda no existe', 'no-existe');
const noPermitido = () => fallo(405, 'Método no permitido');

function datosBase(meta) {
  const { id, titulo, fecha, inicio, fin, cambio, estado, creada } = meta;
  return { id, titulo, fecha, inicio, fin, cambio, estado, creada };
}

function resumen(meta, reservas) {
  return {
    ...datosBase(meta),
    total: meta.bloques.length,
    tomados: meta.bloques.filter((b) => reservas[b]).length,
  };
}

function vista(meta, reservas, completa) {
  return {
    ...datosBase(meta),
    bloques: meta.bloques.map((inicio) => {
      const r = reservas[inicio];
      const bloque = { inicio, fin: finDeBloque(inicio), grupo: r?.grupo ?? null };
      if (completa) {
        bloque.integrantes = r?.integrantes ?? null;
        bloque.reservada = r?.creada ?? null;
      }
      return bloque;
    }),
  };
}

// --- Acciones -------------------------------------------------------------

async function listar(store) {
  const metas = await store.listarAgendas();
  const agendas = [];
  for (const meta of metas) agendas.push(resumen(meta, await store.leerReservas(meta.id)));
  agendas.sort((a, b) => `${a.fecha} ${a.inicio}`.localeCompare(`${b.fecha} ${b.inicio}`));
  return ok(200, { agendas });
}

async function crear(store, cuerpo) {
  const { agenda, error } = validarNuevaAgenda(cuerpo);
  if (error) return fallo(400, error);
  for (let intento = 0; intento < 10; intento++) {
    const meta = { id: generarId(), ...agenda, estado: 'activa', creada: new Date().toISOString() };
    if (await store.crearAgenda(meta)) return ok(201, resumen(meta, {}));
  }
  return fallo(503, 'No se pudo generar un id libre. Intenta de nuevo');
}

async function leer(store, id, completa) {
  const meta = await store.leerAgenda(id);
  if (!meta) return noExiste();
  return ok(200, vista(meta, await store.leerReservas(id), completa));
}

async function cambiarEstado(store, id, cuerpo) {
  if (!ESTADOS.includes(cuerpo?.estado)) return fallo(400, 'Estado inválido');
  const meta = await store.cambiarEstado(id, cuerpo.estado);
  if (!meta) return noExiste();
  return ok(200, resumen(meta, await store.leerReservas(id)));
}

async function borrar(store, id) {
  if (!(await store.leerAgenda(id))) return noExiste();
  await store.borrarAgenda(id);
  return ok(200, { borrada: id });
}

async function reservar(store, id, cuerpo) {
  const meta = await store.leerAgenda(id);
  if (!meta) return noExiste();
  if (meta.estado !== 'activa') return fallo(409, 'Las inscripciones están cerradas', 'cerrada');

  const { reserva, error } = validarReserva(cuerpo);
  if (error) return fallo(400, error);
  if (!meta.bloques.includes(reserva.bloque)) return fallo(400, 'Ese lugar no existe en esta agenda');

  const { bloque, grupo, integrantes } = reserva;
  const datos = { grupo, integrantes, creada: new Date().toISOString(), clave: claveGrupo(grupo) };
  const r = await store.reservar(id, bloque, datos);
  if (r.motivo === 'repetido') {
    return fallo(
      409,
      `Ya hay un lugar reservado a nombre de “${grupo}” ` +
        `(lugar ${meta.bloques.indexOf(r.bloque) + 1}, de ${r.bloque} a ${finDeBloque(r.bloque)}). ` +
        'Si necesitan cambiarlo, hablen con su docente.',
      'repetido',
    );
  }
  if (r.motivo === 'cerrada') return fallo(409, 'Las inscripciones están cerradas', 'cerrada');
  if (r.motivo === 'no-existe') return noExiste();
  if (!r.ok) return fallo(409, 'Otro grupo tomó ese lugar recién, elige otro', 'tomado');
  return ok(201, { bloque, fin: finDeBloque(bloque), grupo });
}

async function liberar(store, id, bloqueUrl, cuerpo) {
  if (!/^\d{4}$/.test(bloqueUrl)) return fallo(400, 'Bloque inválido');
  const grupo = typeof cuerpo?.grupo === 'string' ? cuerpo.grupo.trim() : '';
  if (!grupo) return fallo(400, 'Falta el nombre del grupo a liberar');
  if (!(await store.leerAgenda(id))) return noExiste();
  const bloque = `${bloqueUrl.slice(0, 2)}:${bloqueUrl.slice(2)}`;
  const resultado = await store.liberar(id, bloque, claveGrupo(grupo));
  if (resultado === 'distinto') {
    return fallo(409, 'Ese lugar cambió de grupo. Revisa la lista actualizada.', 'cambio');
  }
  return ok(200, { liberado: resultado === 'liberado' });
}

// --- Enrutado -------------------------------------------------------------

export async function manejar({ metodo, segmentos, cuerpo, autorizacion }, { store, clave }) {
  const [recurso, id, sub, bloqueUrl, ...sobra] = segmentos;
  if (recurso !== 'agendas' || sobra.length > 0) return fallo(404, 'Ruta no encontrada');

  const esDelDocente = Boolean(clave) && esDocente(autorizacion, clave);
  const exigirDocente = () => {
    if (!clave) return fallo(500, 'Falta configurar DOCENTE_CLAVE en el servidor');
    if (!esDelDocente) return fallo(401, 'Contraseña de docente incorrecta');
    return null;
  };

  if (id === undefined) {
    const negado = exigirDocente();
    if (negado) return negado;
    if (metodo === 'GET') return listar(store);
    if (metodo === 'POST') return crear(store, cuerpo);
    return noPermitido();
  }

  if (!esIdValido(id)) return noExiste();

  if (sub === undefined) {
    if (metodo === 'GET') {
      // Quien manda una clave es el panel: si es incorrecta (por ejemplo, la cambiaron),
      // 401 lo devuelve al login en vez de mostrarle en silencio la vista pública.
      if (autorizacion) {
        const negado = exigirDocente();
        if (negado) return negado;
      }
      return leer(store, id, esDelDocente);
    }
    const negado = exigirDocente();
    if (negado) return negado;
    if (metodo === 'PATCH') return cambiarEstado(store, id, cuerpo);
    if (metodo === 'DELETE') return borrar(store, id);
    return noPermitido();
  }

  if (sub !== 'reservas') return fallo(404, 'Ruta no encontrada');

  if (bloqueUrl === undefined) {
    if (metodo !== 'POST') return noPermitido();
    return reservar(store, id, cuerpo);
  }

  if (metodo !== 'DELETE') return noPermitido();
  const negado = exigirDocente();
  if (negado) return negado;
  return liberar(store, id, bloqueUrl, cuerpo);
}
