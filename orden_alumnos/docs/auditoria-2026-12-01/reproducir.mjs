/**
 * Evidencia de auditoría. NO contacta Redis, Vercel ni datos reales.
 * Las aserciones confirman defectos observados; no son pruebas de corrección.
 * Ejecutar desde cualquier directorio: node <ruta>/reproducir.mjs
 */
import assert from 'node:assert/strict';
import { crearStoreRedis } from '../../api/_lib/store-redis.js';
import { manejar } from '../../api/_lib/rutas.js';
import { crearRedisFalso } from '../../test/redis-falso.js';

const meta = {
  id: 'abc234', titulo: 'Solo datos ficticios', fecha: '2026-12-03',
  inicio: '10:00', fin: '10:32', cambio: 2, bloques: ['10:00', '10:17'],
  estado: 'activa', creada: '2026-12-01T12:00:00Z',
};
const datos = (grupo) => ({ grupo, integrantes: 'Persona ficticia', clave: grupo.toLowerCase() });
const clave = 'clave-solo-pruebas';
const barrera = () => {
  let abrir;
  const promesa = new Promise((r) => { abrir = r; });
  return { promesa, abrir };
};
function montar() {
  const falso = crearRedisFalso();
  let antes = async () => {};
  let despues = async () => {};
  const store = crearStoreRedis({
    entorno: {}, url: 'https://redis-falso.invalid', token: 'falso',
    fetch: async (url, opciones) => {
      const comando = JSON.parse(opciones.body);
      await antes(comando);
      const respuesta = await falso.fetch(url, opciones);
      await despues(comando);
      return respuesta;
    },
  });
  const pedir = (metodo, ruta, cuerpo, docente = false) => manejar({
    metodo, segmentos: ruta.split('/'), cuerpo,
    autorizacion: docente ? `Bearer ${clave}` : undefined,
  }, { store, clave });
  return {
    store, pedir, falso,
    antes(fn) { antes = fn; }, despues(fn) { despues = fn; },
  };
}
const salida = [];
function registrar(caso, observado) {
  salida.push({ caso, observado });
}

// Fallo entre las dos escrituras: el nombre queda ocupado sin reserva.
{
  const t = montar();
  await t.store.crearAgenda(meta);
  let fallar = true;
  t.antes(async ([cmd, key]) => {
    if (fallar && cmd === 'HSETNX' && key.endsWith(':reservas')) {
      fallar = false;
      throw new Error('Red interrumpida antes de guardar el bloque');
    }
  });
  await assert.rejects(t.store.reservar(meta.id, '10:00', datos('A')), /Red interrumpida/);
  assert.deepEqual(await t.store.leerReservas(meta.id), {});
  assert.equal(await t.store.liberar(meta.id, '10:00'), false);
  const reintento = await t.store.reservar(meta.id, '10:17', datos('A'));
  assert.deepEqual(reintento, { ok: false, motivo: 'repetido', bloque: '10:00' });
  registrar('H01: escritura parcial', 'Grupo bloqueado como repetido sin ocupar ningún bloque; Liberar no lo repara');
}

// Dos liberaciones leen A. La segunda acaba, entra B, la primera borra B.
{
  const t = montar();
  await t.store.crearAgenda(meta);
  await t.store.reservar(meta.id, '10:00', datos('A'));
  const leida = barrera();
  const continuar = barrera();
  let primera = true;
  t.despues(async ([cmd, key]) => {
    if (primera && cmd === 'HGET' && key.endsWith(':reservas')) {
      primera = false;
      leida.abrir();
      await continuar.promesa;
    }
  });
  const lenta = t.store.liberar(meta.id, '10:00');
  await leida.promesa;
  assert.equal(await t.store.liberar(meta.id, '10:00'), true);
  assert.equal((await t.store.reservar(meta.id, '10:00', datos('B'))).ok, true);
  continuar.abrir();
  assert.equal(await lenta, true);
  assert.deepEqual(await t.store.leerReservas(meta.id), {});
  assert.equal((await t.store.reservar(meta.id, '10:17', datos('B'))).motivo, 'repetido');
  registrar('H02: liberar concurrentemente', 'La liberación atrasada elimina la reserva nueva B y deja su nombre bloqueado');
}

// Una lectura vieja permite escribir DESPUÉS de que cerrar/borrar ya terminó.
for (const accion of ['cerrar', 'borrar']) {
  const t = montar();
  await t.store.crearAgenda(meta);
  const leida = barrera();
  const continuar = barrera();
  let primera = true;
  t.despues(async ([cmd, key]) => {
    if (primera && cmd === 'GET' && key.endsWith(':meta')) {
      primera = false;
      leida.abrir();
      await continuar.promesa;
    }
  });
  const reserva = t.pedir('POST', `agendas/${meta.id}/reservas`, {
    bloque: '10:00', grupo: 'A', integrantes: 'Persona ficticia',
  });
  await leida.promesa;
  const administracion = accion === 'cerrar'
    ? await t.pedir('PATCH', `agendas/${meta.id}`, { estado: 'archivada' }, true)
    : await t.pedir('DELETE', `agendas/${meta.id}`, undefined, true);
  assert.equal(administracion.estado, 200);
  continuar.abrir();
  assert.equal((await reserva).estado, 201);
  assert.equal((await t.store.leerReservas(meta.id))['10:00'].grupo, 'A');
  if (accion === 'cerrar') assert.equal((await t.store.leerAgenda(meta.id)).estado, 'archivada');
  else assert.equal(await t.store.leerAgenda(meta.id), null);
  registrar(`H03: reservar frente a ${accion}`, accion === 'cerrar'
    ? '201 y escritura posterior al cierre completado'
    : '201 tras borrar: los datos de integrantes reaparecen en claves huérfanas');
}

// SET exitoso seguido de SADD fallido: agenda huérfana del índice docente.
{
  const t = montar();
  t.antes(async ([cmd]) => {
    if (cmd === 'SADD') throw new Error('Falla al actualizar índice');
  });
  await assert.rejects(t.store.crearAgenda(meta), /índice/);
  assert.ok(await t.store.leerAgenda(meta.id));
  assert.deepEqual(await t.store.listarAgendas(), []);
  registrar('H04: creación parcial', 'La agenda existe pero no figura en el panel docente');
}

// Riesgos de abuso por diseño: sin identidad ni límite en la lógica de API.
{
  const t = montar();
  await t.store.crearAgenda(meta);
  for (let i = 0; i < 30; i++) {
    const r = await manejar({ metodo: 'GET', segmentos: ['agendas'], autorizacion: `Bearer intento-${i}` }, {
      store: t.store, clave,
    });
    assert.equal(r.estado, 401);
  }
  const respuestas = [];
  for (const [i, bloque] of meta.bloques.entries()) {
    respuestas.push((await t.pedir('POST', `agendas/${meta.id}/reservas`, {
      bloque, grupo: `Nombre arbitrario ${i}`, integrantes: 'La misma persona',
    })).estado);
  }
  assert.deepEqual(respuestas, [201, 201]);
  registrar('H05/H07: abuso de API', '30 claves erróneas sin 429; una persona puede ocupar todos los bloques con nombres distintos');
}

// Clave docente errónea en GET detalle: degrada a público en vez de dar 401.
{
  const t = montar();
  await t.store.crearAgenda(meta);
  await t.store.reservar(meta.id, '10:00', datos('A'));
  const r = await manejar({
    metodo: 'GET', segmentos: ['agendas', meta.id], autorizacion: 'Bearer clave-vieja',
  }, { store: t.store, clave });
  assert.equal(r.estado, 200);
  assert.ok(!('integrantes' in r.cuerpo.bloques[0]));
  registrar('H09: credencial revocada en detalle', '200 con vista pública; el cliente no ejecuta su recuperación de 401');
}

console.log(JSON.stringify({ modo: 'Emulador, datos ficticios, sin red', reproducciones: salida.length, resultados: salida }, null, 2));
