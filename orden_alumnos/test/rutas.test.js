import test from 'node:test';
import assert from 'node:assert/strict';
import { manejar } from '../api/_lib/rutas.js';
import { crearStoreMemoria } from '../api/_lib/store-memoria.js';

const CLAVE = 'secreta';
const NUEVA = { titulo: 'Taller II', fecha: '2026-12-03', inicio: '10:00', fin: '12:00', cambio: 2 };

function montar(opciones = {}) {
  // Un default en el parámetro convertiría `clave: undefined` en CLAVE; se
  // distingue la clave ausente de la clave explícitamente vacía.
  const clave = 'clave' in opciones ? opciones.clave : CLAVE;
  const store = crearStoreMemoria();
  const pedir = (metodo, ruta, { cuerpo = null, con } = {}) =>
    manejar(
      { metodo, segmentos: ruta.split('/').filter(Boolean), cuerpo, autorizacion: con ? `Bearer ${con}` : undefined },
      { store, clave },
    );
  return { store, pedir };
}

async function crearAgenda(pedir, datos = NUEVA) {
  const r = await pedir('POST', 'agendas', { cuerpo: datos, con: CLAVE });
  assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
  return r.cuerpo.id;
}

const reservar = (pedir, id, bloque, grupo = 'Los Lentes') =>
  pedir('POST', `agendas/${id}/reservas`, { cuerpo: { bloque, grupo, integrantes: 'Ana, Beto' } });

test('crear y listar exigen la clave de docente', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('GET', 'agendas')).estado, 401);
  assert.equal((await pedir('GET', 'agendas', { con: 'otra' })).estado, 401);
  assert.equal((await pedir('POST', 'agendas', { cuerpo: NUEVA })).estado, 401);
});

test('sin DOCENTE_CLAVE configurada el panel responde 500 con explicación', async () => {
  const { pedir } = montar({ clave: undefined });
  const r = await pedir('GET', 'agendas', { con: 'x' });
  assert.equal(r.estado, 500);
  assert.match(r.cuerpo.error, /DOCENTE_CLAVE/);
});

test('crear agenda devuelve su resumen y aparece en la lista', async () => {
  const { pedir } = montar();
  const r = await pedir('POST', 'agendas', { cuerpo: NUEVA, con: CLAVE });
  assert.equal(r.estado, 201);
  assert.equal(r.cuerpo.total, 7);
  assert.equal(r.cuerpo.tomados, 0);
  assert.equal(r.cuerpo.estado, 'activa');
  const lista = await pedir('GET', 'agendas', { con: CLAVE });
  assert.deepEqual(lista.cuerpo.agendas.map((a) => a.id), [r.cuerpo.id]);
});

test('crear agenda inválida da 400', async () => {
  const { pedir } = montar();
  const r = await pedir('POST', 'agendas', { cuerpo: { ...NUEVA, fin: '09:00' }, con: CLAVE });
  assert.equal(r.estado, 400);
});

test('la lista va ordenada por fecha y hora y cuenta los tomados', async () => {
  const { pedir } = montar();
  const tarde = await crearAgenda(pedir, { ...NUEVA, titulo: 'Tarde', inicio: '15:00', fin: '16:00' });
  const manana = await crearAgenda(pedir, { ...NUEVA, titulo: 'Mañana' });
  await reservar(pedir, tarde, '15:00');
  const { cuerpo } = await pedir('GET', 'agendas', { con: CLAVE });
  assert.deepEqual(cuerpo.agendas.map((a) => a.titulo), ['Mañana', 'Tarde']);
  assert.equal(cuerpo.agendas[1].tomados, 1);
  assert.ok(manana);
});

test('el GET público muestra grupos pero no integrantes', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:17');
  const publico = await pedir('GET', `agendas/${id}`);
  assert.equal(publico.estado, 200);
  const b = publico.cuerpo.bloques.find((x) => x.inicio === '10:17');
  assert.deepEqual(b, { inicio: '10:17', fin: '10:32', grupo: 'Los Lentes' });
  assert.ok(!JSON.stringify(publico.cuerpo).includes('Ana'));

  const docente = await pedir('GET', `agendas/${id}`, { con: CLAVE });
  const d = docente.cuerpo.bloques.find((x) => x.inicio === '10:17');
  assert.equal(d.integrantes, 'Ana, Beto');
  assert.ok(d.reservada);
});

test('20 grupos al mismo bloque: un 201 y diecinueve 409 tomado', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  const r = await Promise.all(Array.from({ length: 20 }, (_, i) => reservar(pedir, id, '10:00', `G${i}`)));
  assert.equal(r.filter((x) => x.estado === 201).length, 1);
  const perdedores = r.filter((x) => x.estado === 409);
  assert.equal(perdedores.length, 19);
  assert.ok(perdedores.every((x) => x.cuerpo.codigo === 'tomado'));
});

test('reservar responde la hora del bloque', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  const r = await reservar(pedir, id, '10:17');
  assert.equal(r.estado, 201);
  assert.deepEqual(r.cuerpo, { bloque: '10:17', fin: '10:32', grupo: 'Los Lentes' });
});

test('reservar un bloque que no existe en la agenda da 400', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await reservar(pedir, id, '10:15')).estado, 400);
});

test('una agenda archivada no acepta reservas', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  const p = await pedir('PATCH', `agendas/${id}`, { cuerpo: { estado: 'archivada' }, con: CLAVE });
  assert.equal(p.estado, 200);
  assert.equal(p.cuerpo.estado, 'archivada');
  const r = await reservar(pedir, id, '10:00');
  assert.equal(r.estado, 409);
  assert.equal(r.cuerpo.codigo, 'cerrada');
  await pedir('PATCH', `agendas/${id}`, { cuerpo: { estado: 'activa' }, con: CLAVE });
  assert.equal((await reservar(pedir, id, '10:00')).estado, 201);
});

test('PATCH con un estado desconocido da 400', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await pedir('PATCH', `agendas/${id}`, { cuerpo: { estado: 'x' }, con: CLAVE })).estado, 400);
});

test('el docente edita título y fecha; las reservas y el horario no cambian', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:17');
  const r = await pedir('PATCH', `agendas/${id}`, { cuerpo: { titulo: 'Taller III', fecha: '2026-12-10' }, con: CLAVE });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo.titulo, 'Taller III');
  assert.equal(r.cuerpo.tomados, 1);
  const vista = (await pedir('GET', `agendas/${id}`)).cuerpo;
  assert.equal(vista.titulo, 'Taller III');
  assert.equal(vista.fecha, '2026-12-10');
  assert.equal(vista.inicio, '10:00');
  assert.equal(vista.estado, 'activa');
  assert.equal(vista.bloques[1].grupo, 'Los Lentes');
});

test('editar el horario, un título vacío o sin clave no cambia nada', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  const editar = (cuerpo, con = CLAVE) => pedir('PATCH', `agendas/${id}`, { cuerpo, con });
  assert.equal((await editar({ inicio: '11:00' })).estado, 400);
  assert.equal((await editar({ titulo: '' })).estado, 400);
  assert.equal((await editar({ titulo: 'Otro' }, null)).estado, 401);
  assert.equal((await pedir('PATCH', 'agendas/nohayy', { cuerpo: { titulo: 'Otro' }, con: CLAVE })).estado, 404);
  const vista = (await pedir('GET', `agendas/${id}`)).cuerpo;
  assert.equal(vista.titulo, NUEVA.titulo);
  assert.equal(vista.inicio, '10:00');
});

test('solo el docente libera, y el bloque queda libre', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:17');
  assert.equal((await pedir('DELETE', `agendas/${id}/reservas/1017`, { cuerpo: { grupo: 'Los Lentes' } })).estado, 401);
  const r = await pedir('DELETE', `agendas/${id}/reservas/1017`, { cuerpo: { grupo: 'Los Lentes' }, con: CLAVE });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo.liberado, true);
  assert.equal((await reservar(pedir, id, '10:17', 'Otro')).estado, 201);
});

test('las agendas no se mezclan', async () => {
  const { pedir } = montar();
  const a = await crearAgenda(pedir);
  const b = await crearAgenda(pedir);
  await reservar(pedir, a, '10:00');
  const vistaB = await pedir('GET', `agendas/${b}`);
  assert.ok(vistaB.cuerpo.bloques.every((x) => x.grupo === null));
});

test('borrar exige clave y deja la agenda inexistente', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await pedir('DELETE', `agendas/${id}`)).estado, 401);
  assert.equal((await pedir('DELETE', `agendas/${id}`, { con: CLAVE })).estado, 200);
  const r = await pedir('GET', `agendas/${id}`);
  assert.equal(r.estado, 404);
  assert.equal(r.cuerpo.codigo, 'no-existe');
});

test('ids mal formados y rutas desconocidas dan 404', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('GET', 'agendas/NO-VALE')).estado, 404);
  assert.equal((await pedir('GET', 'salas')).estado, 404);
  assert.equal((await pedir('GET', 'agendas/abcdef/otra')).estado, 404);
});

test('métodos no previstos dan 405', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await pedir('PUT', 'agendas', { con: CLAVE })).estado, 405);
  assert.equal((await pedir('GET', `agendas/${id}/reservas`)).estado, 405);
});

test('un grupo no puede reservar un segundo bloque, aunque escriba distinto su nombre', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await reservar(pedir, id, '10:00', 'Los Pumas')).estado, 201);
  const r = await reservar(pedir, id, '10:17', '  los PUMÁS ');
  assert.equal(r.estado, 409);
  assert.equal(r.cuerpo.codigo, 'repetido');
  assert.match(r.cuerpo.error, /lugar 1, de 10:00 a 10:15/);
  assert.equal((await reservar(pedir, id, '10:17', 'Los Leones')).estado, 201);
});

test('si el docente libera el bloque, el grupo puede reservar otro', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:00', 'Los Pumas');
  await pedir('DELETE', `agendas/${id}/reservas/1000`, { cuerpo: { grupo: 'Los Pumas' }, con: CLAVE });
  assert.equal((await reservar(pedir, id, '10:17', 'Los Pumas')).estado, 201);
});

test('la clave interna del grupo no se expone en la API', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:00', 'Los Pumas');
  const publica = await pedir('GET', `agendas/${id}`);
  const docente = await pedir('GET', `agendas/${id}`, { con: CLAVE });
  assert.ok(!JSON.stringify(publica.cuerpo).includes('lospumas'));
  assert.ok(!JSON.stringify(docente.cuerpo).includes('lospumas'));
});

test('liberar exige el nombre del grupo que se quiere liberar', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:00', 'Los Pumas');
  assert.equal((await pedir('DELETE', `agendas/${id}/reservas/1000`, { con: CLAVE })).estado, 400);
});

test('H02: si el bloque ya es de otro grupo, liberar responde 409 cambio y no borra', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:00', 'Los Leones');
  const r = await pedir('DELETE', `agendas/${id}/reservas/1000`, { cuerpo: { grupo: 'Los Pumas' }, con: CLAVE });
  assert.equal(r.estado, 409);
  assert.equal(r.cuerpo.codigo, 'cambio');
  const vista = await pedir('GET', `agendas/${id}`);
  assert.equal(vista.cuerpo.bloques[0].grupo, 'Los Leones');
});

test('liberar un bloque que ya estaba libre responde liberado: false', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  const r = await pedir('DELETE', `agendas/${id}/reservas/1000`, { cuerpo: { grupo: 'Nadie' }, con: CLAVE });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo.liberado, false);
});

test('H09: una clave de docente equivocada al ver el detalle da 401, no la vista pública', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await pedir('GET', `agendas/${id}`, { con: 'clave-vieja' })).estado, 401);
  const publica = await pedir('GET', `agendas/${id}`);
  assert.equal(publica.estado, 200);
  assert.ok(!('integrantes' in publica.cuerpo.bloques[0]));
});
