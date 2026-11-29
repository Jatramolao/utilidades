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

test('las claves llevan el prefijo agenda: y nada vence', async () => {
  const falso = crearRedisFalso();
  const store = crearStoreRedis({ entorno: {}, ...CRED, fetch: falso.fetch });
  const meta = metaDePrueba();
  await store.crearAgenda(meta);
  await store.reservar(meta.id, '10:00', { grupo: 'G', integrantes: 'x', creada: 'ahora' });
  await store.cambiarEstado(meta.id, 'archivada');
  await store.listarAgendas();

  for (const [cmd, clave, ...resto] of falso.comandos) {
    assert.ok(!['EXPIRE', 'PEXPIRE', 'EXPIREAT', 'SETEX'].includes(cmd), `${cmd} fija vencimiento`);
    assert.ok(!resto.map(String).some((p) => /^(EX|PX|EXAT|PXAT)$/i.test(p)), `${cmd} con vencimiento`);
    if (cmd !== 'MGET') assert.match(clave, /^agenda:/);
  }
});

// Contra Upstash real, solo si hay credenciales en el entorno.
const hayRedis = (() => {
  try { leerCredenciales(process.env); return true; } catch { return false; }
})();
probarContrato('redis real', () => crearStoreRedis(), {
  skip: hayRedis ? false : 'sin credenciales de Redis en el entorno',
});
