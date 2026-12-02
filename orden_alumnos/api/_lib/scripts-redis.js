/**
 * Escrituras de la agenda como scripts Lua: Redis ejecuta cada uno entero, sin
 * que otra petición se cuele al medio. Así una reserva no puede quedar a medias
 * (nombre tomado sin bloque), ni escribirse después de cerrar o borrar la agenda.
 *
 * El estado se revisa buscando el texto exacto que escribe JSON.stringify: las
 * comillas dentro de un título salen escapadas (\"), así que `"estado":"activa"`
 * solo puede aparecer como el campo real. No se usa cjson para no depender de él.
 *
 * test/redis-falso.js emula estos mismos textos con JavaScript equivalente; si se
 * cambia un script, hay que cambiar su emulación.
 */

export const SCRIPTS = {
  // KEYS: meta, reservas, grupos · ARGV: bloque, datos JSON, clave del grupo ('' = sin control)
  reservar: `
local meta = redis.call('GET', KEYS[1])
if not meta then return {'no-existe'} end
if not string.find(meta, '"estado":"activa"', 1, true) then return {'cerrada'} end
if ARGV[3] ~= '' then
  local suyo = redis.call('HGET', KEYS[3], ARGV[3])
  -- un nombre que apunta a un bloque sin reserva (datos de antes de la ronda 2) no cuenta: el HSET de abajo lo pisa
  if suyo and redis.call('HEXISTS', KEYS[2], suyo) == 1 then return {'repetido', suyo} end
end
if redis.call('HSETNX', KEYS[2], ARGV[1], ARGV[2]) == 0 then return {'tomado'} end
if ARGV[3] ~= '' then redis.call('HSET', KEYS[3], ARGV[3], ARGV[1]) end
return {'ok'}
`,

  // KEYS: reservas, grupos · ARGV: bloque, clave del grupo que el docente vio
  // Devuelve 'libre' (no había reserva), 'liberado' o 'distinto' (el bloque es de otro grupo).
  // Una reserva antigua, guardada antes de existir la clave, se libera igual.
  liberar: `
local actual = redis.call('HGET', KEYS[1], ARGV[1])
if not actual then return 'libre' end
if ARGV[2] ~= '' and redis.call('HGET', KEYS[2], ARGV[2]) == ARGV[1] then
  redis.call('HDEL', KEYS[1], ARGV[1])
  redis.call('HDEL', KEYS[2], ARGV[2])
  return 'liberado'
end
if not string.find(actual, '"clave":', 1, true) then
  redis.call('HDEL', KEYS[1], ARGV[1])
  return 'liberado'
end
return 'distinto'
`,

  // KEYS: meta, índice · ARGV: meta JSON, id
  crear: `
if not redis.call('SET', KEYS[1], ARGV[1], 'NX') then return 0 end
redis.call('SADD', KEYS[2], ARGV[2])
return 1
`,

  // KEYS: meta · ARGV: meta JSON leída, meta JSON nueva
  // Escribe solo si nadie tocó la agenda desde que se leyó; si cambió, el store vuelve a leer.
  actualizar: `
local actual = redis.call('GET', KEYS[1])
if not actual then return 'no-existe' end
if actual ~= ARGV[1] then return 'cambio' end
redis.call('SET', KEYS[1], ARGV[2])
return 'ok'
`,

  // KEYS: meta, reservas, grupos, índice · ARGV: id
  borrar: `
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
redis.call('SREM', KEYS[4], ARGV[1])
return 1
`,
};
