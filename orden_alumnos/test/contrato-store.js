/**
 * Contrato que cumplen todos los almacenes. Se corre contra memoria, contra
 * un Redis emulado y, si hay credenciales en el entorno, contra Upstash real.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Ids aleatorios: el contrato también corre contra el Redis real, que puede
// ser el de producción, y no debe chocar con agendas reales ni con restos de
// una corrida anterior que falló a medias.
export function metaDePrueba(extra = {}) {
  return {
    id: `t${Math.random().toString(36).slice(2, 7).padEnd(5, 'x')}`,
    titulo: 'Taller II',
    fecha: '2026-12-03',
    inicio: '10:00',
    fin: '10:32',
    cambio: 2,
    bloques: ['10:00', '10:17'],
    estado: 'activa',
    creada: '2026-11-29T12:00:00.000Z',
    ...extra,
  };
}

// Corre el cuerpo de la prueba y borra siempre las agendas que creó, aunque
// falle una aserción: así no quedan restos en un Redis real.
async function conLimpieza(store, cuerpo) {
  const creadas = [];
  const nueva = (extra) => {
    const meta = metaDePrueba(extra);
    creadas.push(meta.id);
    return meta;
  };
  try {
    await cuerpo(nueva);
  } finally {
    for (const id of creadas) {
      try { await store.borrarAgenda(id); } catch { /* limpieza best-effort */ }
    }
  }
}

export function probarContrato(nombre, crear, opciones = {}) {
  test(`${nombre}: crea, lee y lista agendas`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      assert.equal(await store.crearAgenda(meta), true);
      assert.equal(await store.crearAgenda(meta), false, 'no pisa un id existente');
      assert.deepEqual(await store.leerAgenda(meta.id), meta);
      const ids = (await store.listarAgendas()).map((a) => a.id);
      assert.ok(ids.includes(meta.id));
      assert.equal(await store.leerAgenda('nohayy'), null);
      await store.borrarAgenda(meta.id);
    });
  });

  test(`${nombre}: 20 reservas simultáneas al mismo bloque, gana una`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      const intentos = Array.from({ length: 20 }, (_, i) =>
        store.reservar(meta.id, '10:00', { grupo: `G${i}`, integrantes: 'x', creada: 'ahora' }),
      );
      const resultados = await Promise.all(intentos);
      assert.equal(resultados.filter((r) => r.ok).length, 1);
      assert.ok(resultados.filter((r) => !r.ok).every((r) => r.motivo === 'tomado'));
      assert.equal(Object.keys(await store.leerReservas(meta.id)).length, 1);
      await store.borrarAgenda(meta.id);
    });
  });

  test(`${nombre}: las agendas no se mezclan`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const a = nueva();
      const b = nueva();
      await store.crearAgenda(a);
      await store.crearAgenda(b);
      await store.reservar(a.id, '10:00', { grupo: 'A', integrantes: 'x', creada: 'ahora' });
      assert.deepEqual(await store.leerReservas(b.id), {});
      assert.equal((await store.reservar(b.id, '10:00', { grupo: 'B', integrantes: 'y', creada: 'ahora' })).ok, true);
      await store.borrarAgenda(a.id);
      await store.borrarAgenda(b.id);
    });
  });

  test(`${nombre}: libera, cambia estado y borra`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      await store.reservar(meta.id, '10:17', { grupo: 'G', integrantes: 'x', creada: 'ahora' });
      assert.deepEqual(await store.leerReservas(meta.id), {
        '10:17': { grupo: 'G', integrantes: 'x', creada: 'ahora' },
    });
    assert.equal(await store.liberar(meta.id, '10:17', ''), 'liberado', 'reserva antigua sin clave');
    assert.equal(await store.liberar(meta.id, '10:17', ''), 'libre');

    const archivada = await store.actualizarAgenda(meta.id, { estado: 'archivada' });
    assert.equal(archivada.estado, 'archivada');
    assert.equal((await store.leerAgenda(meta.id)).estado, 'archivada');
    assert.equal(await store.actualizarAgenda('nohayy', { estado: 'activa' }), null);

    const editada = await store.actualizarAgenda(meta.id, { titulo: 'Nuevo título', fecha: '2027-01-05' });
    assert.equal(editada.titulo, 'Nuevo título');
    const leida = await store.leerAgenda(meta.id);
    assert.deepEqual([leida.titulo, leida.fecha, leida.estado, leida.bloques],
      ['Nuevo título', '2027-01-05', 'archivada', meta.bloques]);

    await store.borrarAgenda(meta.id);
    assert.equal(await store.leerAgenda(meta.id), null);
    assert.deepEqual(await store.leerReservas(meta.id), {});
    assert.ok(!(await store.listarAgendas()).some((x) => x.id === meta.id));
    });
  });

  test(`${nombre}: un mismo grupo no toma dos bloques`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      const datos = { grupo: 'Los Pumas', integrantes: 'x', creada: 'ahora', clave: 'lospumas' };
      assert.deepEqual(await store.reservar(meta.id, '10:00', datos), { ok: true });
      assert.deepEqual(
        await store.reservar(meta.id, '10:17', { ...datos, grupo: 'LOS PUMAS' }),
        { ok: false, motivo: 'repetido', bloque: '10:00' },
      );
      assert.deepEqual(Object.keys(await store.leerReservas(meta.id)), ['10:00']);
    });
  });

  test(`${nombre}: el mismo grupo en dos bloques a la vez, gana uno`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      const datos = { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' };
      const r = await Promise.all([store.reservar(meta.id, '10:00', datos), store.reservar(meta.id, '10:17', datos)]);
      assert.equal(r.filter((x) => x.ok).length, 1);
      assert.equal(Object.keys(await store.leerReservas(meta.id)).length, 1);
    });
  });

  test(`${nombre}: si el bloque estaba tomado, el nombre no queda gastado`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      await store.reservar(meta.id, '10:00', { grupo: 'A', integrantes: 'x', creada: 'ahora', clave: 'a' });
      const b = { grupo: 'B', integrantes: 'y', creada: 'ahora', clave: 'b' };
      assert.deepEqual(await store.reservar(meta.id, '10:00', b), { ok: false, motivo: 'tomado' });
      assert.deepEqual(await store.reservar(meta.id, '10:17', b), { ok: true });
    });
  });

  test(`${nombre}: liberar un bloque libera también el nombre del grupo`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      const datos = { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' };
      await store.reservar(meta.id, '10:00', datos);
      assert.equal(await store.liberar(meta.id, '10:00', 'g'), 'liberado');
      assert.deepEqual(await store.reservar(meta.id, '10:17', datos), { ok: true });
    });
  });

  test(`${nombre}: H03 no se reserva en una agenda cerrada`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      await store.actualizarAgenda(meta.id, { estado: 'archivada' });
      const r = await store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' });
      assert.deepEqual(r, { ok: false, motivo: 'cerrada' });
      assert.deepEqual(await store.leerReservas(meta.id), {});
    });
  });

  test(`${nombre}: H03 no se reserva en una agenda borrada ni quedan datos sueltos`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      await store.borrarAgenda(meta.id);
      const r = await store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' });
      assert.deepEqual(r, { ok: false, motivo: 'no-existe' });
      assert.deepEqual(await store.leerReservas(meta.id), {});
    });
  });

  test(`${nombre}: H02 una liberación atrasada no borra al grupo que entró después`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      const a = { grupo: 'A', integrantes: 'x', creada: 'ahora', clave: 'a' };
      const b = { grupo: 'B', integrantes: 'y', creada: 'ahora', clave: 'b' };
      await store.reservar(meta.id, '10:00', a);
      assert.equal(await store.liberar(meta.id, '10:00', 'a'), 'liberado');
      assert.deepEqual(await store.reservar(meta.id, '10:00', b), { ok: true });
      assert.equal(await store.liberar(meta.id, '10:00', 'a'), 'distinto');
      assert.equal((await store.leerReservas(meta.id))['10:00'].grupo, 'B');
      assert.equal((await store.reservar(meta.id, '10:17', b)).motivo, 'repetido', 'B sigue con su bloque');
    });
  });
}
