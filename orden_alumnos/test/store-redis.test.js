import test from 'node:test';
import assert from 'node:assert/strict';
import { crearStoreRedis, leerCredenciales } from '../api/_lib/store-redis.js';
import { probarContrato, metaDePrueba } from './contrato-store.js';
import { crearRedisFalso } from './redis-falso.js';

const CRED = { url: 'https://ejemplo.upstash.io', token: 't' };

test('acepta los nombres de Upstash y los KV_ de la integración de Vercel', () => {
  assert.equal(
    leerCredenciales({ UPSTASH_REDIS_REST_URL: 'u1', UPSTASH_REDIS_REST_TOKEN: 't1' }).url, 'u1');
  assert.equal(
    leerCredenciales({ KV_REST_API_URL: 'u2', KV_REST_API_TOKEN: 't2' }).token, 't2');
});

test('sin credenciales explica qué buscó', () => {
  assert.throws(() => crearStoreRedis({ entorno: {} }), /^Error: Falta la conexión a Redis/);
});

probarContrato('redis emulado', () => {
  const falso = crearRedisFalso();
  return crearStoreRedis({ entorno: {}, ...CRED, fetch: falso.fetch });
});

// Revisa cada comando enviado: prefijo agenda: y ningún vencimiento, también dentro de los scripts.
function revisarComandos(comandos) {
  for (const [cmd, ...resto] of comandos) {
    const partes = resto.map(String);
    assert.ok(!['EXPIRE', 'PEXPIRE', 'EXPIREAT', 'SETEX'].includes(cmd), `${cmd} fija vencimiento`);
    if (cmd === 'EVAL') {
      const [script, cuantas, ...args] = partes;
      assert.doesNotMatch(script, /EXPIRE|SETEX|'EX'|'PX'/i, 'un script fija vencimiento');
      for (const clave of args.slice(0, Number(cuantas))) assert.match(clave, /^agenda:/);
    } else {
      assert.ok(!partes.some((p) => /^(EX|PX|EXAT|PXAT)$/i.test(p)), `${cmd} con vencimiento`);
      if (cmd !== 'MGET') assert.match(partes[0], /^agenda:/);
    }
  }
}

test('las claves llevan el prefijo agenda: y nada vence', async () => {
  const falso = crearRedisFalso();
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch: falso.fetch });
  const meta = metaDePrueba();
  await store.crearAgenda(meta);
  await store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' });
  await store.actualizarAgenda(meta.id, { estado: 'archivada' });
  await store.listarAgendas();
  await store.liberar(meta.id, '10:00', 'g');
  await store.borrarAgenda(meta.id);
  revisarComandos(falso.comandos);
});

test('H01/H04: cada escritura es un solo EVAL, así no puede quedar a medias', async () => {
  const falso = crearRedisFalso();
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch: falso.fetch });
  const meta = metaDePrueba();
  const pasos = [
    ['crear', () => store.crearAgenda(meta)],
    ['reservar', () => store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' })],
    ['liberar', () => store.liberar(meta.id, '10:00', 'g')],
    ['editar', () => store.actualizarAgenda(meta.id, { titulo: 'Otro' })],
    ['borrar', () => store.borrarAgenda(meta.id)],
  ];
  for (const [nombre, paso] of pasos) {
    const antes = falso.comandos.length;
    await paso();
    const enviados = falso.comandos.slice(antes);
    // editar lee primero y escribe con un EVAL que solo escribe si nadie cambió la agenda entremedio
    const escrituras = enviados.filter(([cmd]) => cmd !== 'GET');
    assert.equal(escrituras.length, 1, `${nombre} envió ${escrituras.length} escrituras`);
    assert.equal(escrituras[0][0], 'EVAL', nombre);
  }
});

test('si Redis no responde al reservar, se puede reintentar sin quedar bloqueado', async () => {
  const falso = crearRedisFalso();
  let cortar = false;
  const fetch = async (url, opciones) => {
    if (cortar) throw new Error('red caída');
    return falso.fetch(url, opciones);
  };
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch });
  const meta = metaDePrueba();
  await store.crearAgenda(meta);
  cortar = true;
  await assert.rejects(store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' }));
  cortar = false;
  assert.deepEqual(
    await store.reservar(meta.id, '10:17', { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' }),
    { ok: true },
  );
});

// Contra Upstash real solo si se pide con REDIS_PRUEBAS=1 y hay credenciales.
// Nunca con la base de producción sin acordarlo: las pruebas crean y borran agendas.
const hayRedis = process.env.REDIS_PRUEBAS === '1' && (() => {
  try { leerCredenciales(process.env); return true; } catch { return false; }
})();
probarContrato('redis real', () => crearStoreRedis(), {
  skip: hayRedis ? false : 'Redis real desactivado: define REDIS_PRUEBAS=1 y credenciales de una base de pruebas',
});

test('un nombre de grupo huérfano (sin reserva en su bloque) se ignora y se sobrescribe', async () => {
  const falso = crearRedisFalso();
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch: falso.fetch });
  const meta = metaDePrueba();
  await store.crearAgenda(meta);
  await falso.fetch('x', { body: JSON.stringify(['HSET', `agenda:${meta.id}:grupos`, 'g', '10:00']) });
  const datos = { grupo: 'G', integrantes: 'x', creada: 'ahora', clave: 'g' };
  assert.deepEqual(await store.reservar(meta.id, '10:17', datos), { ok: true });
  assert.deepEqual(await store.reservar(meta.id, '10:00', datos), { ok: false, motivo: 'repetido', bloque: '10:17' });
});

test('editar no pisa un cierre que ocurre entre la lectura y la escritura', async () => {
  const falso = crearRedisFalso();
  let colarse = null;
  const fetch = async (url, opciones) => {
    const respuesta = await falso.fetch(url, opciones);
    const [cmd] = JSON.parse(opciones.body);
    if (cmd === 'GET' && colarse) {
      const paso = colarse;
      colarse = null;
      await paso();
    }
    return respuesta;
  };
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch });
  const meta = metaDePrueba();
  await store.crearAgenda(meta);
  colarse = () => store.actualizarAgenda(meta.id, { estado: 'archivada' });
  const editada = await store.actualizarAgenda(meta.id, { titulo: 'Taller III' });
  assert.equal(editada.estado, 'archivada');
  const leida = await store.leerAgenda(meta.id);
  assert.equal(leida.titulo, 'Taller III');
  assert.equal(leida.estado, 'archivada');
});
