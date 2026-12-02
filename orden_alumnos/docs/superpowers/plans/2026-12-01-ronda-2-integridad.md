# Ronda 2 (integridad, seguridad y resiliencia) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar los hallazgos confirmados de `docs/auditoria-2026-12-01/AUDITORIA_Y_PLAN.md` que se aprobaron (H01-H04, H09, foco, aviso de conexión, consumo, CI) sin agregar dependencias ni cambiar el stack.

**Architecture:** Cada escritura en Redis pasa a ser **un solo `EVAL`** de un script Lua (reservar, liberar, crear, borrar), así nada queda a medias. El almacén en memoria replica exactamente la misma semántica y el Redis emulado de las pruebas interpreta cada script con JavaScript equivalente; el Lua real se verifica contra Upstash solo con `REDIS_PRUEBAS=1`. Liberar recibe el grupo que el docente vio y no borra si el bloque ya es de otro. En el cliente, la lista solo se redibuja si cambió, el panel muestra cuándo se actualizó y el sondeo del alumno se espacia cuando la agenda está cerrada.

**Tech Stack:** Node >= 20, ES modules, `node --test`, Vercel Functions, Upstash Redis REST (`EVAL`), HTML/CSS/JS sin dependencias.

## Global Constraints

- Cero dependencias npm (ni de ejecución ni de desarrollo). No agregar `package-lock.json`.
- Identificadores, mensajes y comentarios en castellano, como el resto del código.
- Textos visibles sin guiones largos (`—`, `–`); rangos de hora con `rango(inicio, fin)` de `js/dom.js` ("10:00 a 10:15").
- Todas las claves Redis empiezan con `agenda:` y **ninguna escritura fija vencimiento** (sin EXPIRE/SETEX/EX/PX).
- El `GET` público de una agenda nunca expone `integrantes` ni la `clave` interna del grupo.
- DOM solo con `el()`/`textContent`; `innerHTML` únicamente para el SVG del QR.
- Pruebas: TDD (prueba que falla, implementación, prueba que pasa). `npm test` debe terminar con 0 fallos.
- Las pruebas contra Redis real **nunca** corren sin `REDIS_PRUEBAS=1` explícito.
- Cada commit termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Git root es la carpeta padre (`UTILIDADES DOCENTE`); rama `main` o la que indique el controlador. `git add` con rutas explícitas; nunca `.superpowers/` ni `.claude/`.

## Archivos

| Archivo | Responsabilidad | Tarea |
|---|---|---|
| `api/_lib/scripts-redis.js` (nuevo) | Textos de los scripts Lua, uno por escritura | 1, 2 |
| `api/_lib/store-redis.js` | Cada escritura = un `EVAL` | 1, 2 |
| `api/_lib/store-memoria.js` | Misma semántica, en memoria | 1, 2 |
| `test/redis-falso.js` | Emula `EVAL` de los scripts conocidos con JS equivalente | 1, 2 |
| `test/contrato-store.js` | Contrato común + regresiones H01-H04 | 1, 2 |
| `test/store-redis.test.js` | Un solo comando por escritura, sin vencimiento, opt-in Redis real | 1, 2, 3 |
| `api/_lib/rutas.js` | Mapeo de motivos, liberar con grupo, H09 | 1, 2, 3 |
| `api/_lib/cuerpo.js` (nuevo) | Leer cuerpo JSON con tope (413), compartido por Vercel y dev | 3 |
| `api/index.js`, `dev.js` | Usan `cuerpo.js`; dev aplica cabeceras de `vercel.json` y escucha en loopback | 3 |
| `vercel.json` | Cabeceras de seguridad | 3 |
| `js/api.js` | Tiempo máximo por petición; intervalo de sondeo variable | 4 |
| `js/alumno.js`, `a.html` | Redibujar solo si cambió; nombres accesibles; sondeo adaptable | 4 |
| `js/docente.js`, `docente.html`, `css/estilos.css` | Liberar con grupo (2); redibujar solo si cambió y estado de actualización (4) | 2, 4 |
| `.github/workflows/orden-alumnos.yml` (nuevo, en la raíz del repo) | CI con `npm test` | 5 |
| Docs | Spec, README, `camino.js`, estado de la auditoría, README de la colección | 6 |

---

### Task 1: Reservar, crear y borrar como un solo EVAL

**Files:**
- Create: `api/_lib/scripts-redis.js`
- Modify: `api/_lib/store-redis.js`, `api/_lib/store-memoria.js`, `api/_lib/rutas.js` (función `reservar`), `test/redis-falso.js`, `test/contrato-store.js`, `test/store-redis.test.js`

**Interfaces:**
- Produces: `SCRIPTS` (objeto con `reservar`, `crear`, `borrar`; la Tarea 2 agrega `liberar`).
- Produces: `store.reservar(id, bloque, datos)` → `{ ok: true }` | `{ ok: false, motivo: 'tomado' | 'cerrada' | 'no-existe' }` | `{ ok: false, motivo: 'repetido', bloque: 'HH:MM' }`. `datos = { grupo, integrantes, creada, clave? }`; sin `clave` no se controla el nombre.
- `store.crearAgenda(meta)` → `boolean` y `store.borrarAgenda(id)` → `undefined` conservan su firma.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `test/contrato-store.js`, dentro de `probarContrato`, después de la prueba `liberar un bloque libera también el nombre del grupo`, agregar:

```js
  test(`${nombre}: H03 no se reserva en una agenda cerrada`, opciones, async () => {
    const store = await crear();
    await conLimpieza(store, async (nueva) => {
      const meta = nueva();
      await store.crearAgenda(meta);
      await store.cambiarEstado(meta.id, 'archivada');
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
```

En `test/store-redis.test.js`, reemplazar la prueba `'las claves llevan el prefijo agenda: y nada vence'` completa por:

```js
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
  await store.cambiarEstado(meta.id, 'archivada');
  await store.listarAgendas();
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
    ['borrar', () => store.borrarAgenda(meta.id)],
  ];
  for (const [nombre, paso] of pasos) {
    const antes = falso.comandos.length;
    await paso();
    const enviados = falso.comandos.slice(antes);
    assert.equal(enviados.length, 1, `${nombre} envió ${enviados.length} comandos`);
    assert.equal(enviados[0][0], 'EVAL', nombre);
  }
});

test('H01: si Redis no responde al reservar, no queda el nombre tomado', async () => {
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
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail)"`
Expected: fallan `H03 no se reserva en una agenda cerrada` (memoria y redis emulado), `H03 ... borrada`, y `H01/H04: cada escritura es un solo EVAL`.

- [ ] **Step 3: Crear los scripts**

`api/_lib/scripts-redis.js`:

```js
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
  if suyo then return {'repetido', suyo} end
end
if redis.call('HSETNX', KEYS[2], ARGV[1], ARGV[2]) == 0 then return {'tomado'} end
if ARGV[3] ~= '' then redis.call('HSET', KEYS[3], ARGV[3], ARGV[1]) end
return {'ok'}
`,

  // KEYS: meta, índice · ARGV: meta JSON, id
  crear: `
if not redis.call('SET', KEYS[1], ARGV[1], 'NX') then return 0 end
redis.call('SADD', KEYS[2], ARGV[2])
return 1
`,

  // KEYS: meta, reservas, grupos, índice · ARGV: id
  borrar: `
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
redis.call('SREM', KEYS[4], ARGV[1])
return 1
`,
};
```

- [ ] **Step 4: Usar los scripts en `store-redis.js`**

Agregar el import junto a los demás (arriba de `const NOMBRES_URL`):

```js
import { SCRIPTS } from './scripts-redis.js';
```

En el comentario de cabecera, reemplazar el párrafo que empieza con `La carrera de inscripción la resuelve HSETNX` (hasta `ya estaba tomado, se suelta el nombre.`) por:

```js
 * Cada escritura es un solo EVAL de los scripts de scripts-redis.js: Redis los
 * ejecuta enteros, así que no hay estados a medias ni lecturas que queden viejas
 * entre comprobar y escribir. De N reservas simultáneas al mismo bloque gana una.
```

Reemplazar `crearAgenda`, `reservar` y `borrarAgenda` por:

```js
    async crearAgenda(meta) {
      const r = await comando('EVAL', SCRIPTS.crear, 2, K.meta(meta.id), K.indice, JSON.stringify(meta), meta.id);
      return Number(r) === 1;
    },
```

```js
    async reservar(id, bloque, datos) {
      const [motivo, suyo] = await comando(
        'EVAL', SCRIPTS.reservar, 3, K.meta(id), K.reservas(id), K.grupos(id),
        bloque, JSON.stringify(datos), datos.clave ?? '',
      );
      if (motivo === 'ok') return { ok: true };
      if (motivo === 'repetido') return { ok: false, motivo, bloque: suyo };
      return { ok: false, motivo };
    },
```

```js
    async borrarAgenda(id) {
      await comando('EVAL', SCRIPTS.borrar, 4, K.meta(id), K.reservas(id), K.grupos(id), K.indice, id);
    },
```

(`liberar` queda como está; lo cambia la Tarea 2.)

- [ ] **Step 5: Misma semántica en `store-memoria.js`**

Reemplazar `reservar` por:

```js
    async reservar(id, bloque, datos) {
      const meta = metas.get(id);
      if (!meta) return { ok: false, motivo: 'no-existe' };
      if (meta.estado !== 'activa') return { ok: false, motivo: 'cerrada' };
      const r = deAgenda(id);
      const g = gruposDe(id);
      if (datos.clave && g.has(datos.clave)) return { ok: false, motivo: 'repetido', bloque: g.get(datos.clave) };
      if (r.has(bloque)) return { ok: false, motivo: 'tomado' };
      r.set(bloque, copia(datos));
      if (datos.clave) g.set(datos.clave, bloque);
      return { ok: true };
    },
```

- [ ] **Step 6: Emular los scripts en `test/redis-falso.js`**

Agregar arriba del archivo, después del comentario inicial:

```js
import { SCRIPTS } from '../api/_lib/scripts-redis.js';
```

Dentro de `crearRedisFalso`, después de `const comandos = [];`, agregar:

```js
  // Cada script se emula con los mismos pasos que su Lua (ver scripts-redis.js).
  // Corre sin interrupciones porque es síncrono, igual que un script en Redis.
  const llamar = (...partes) => ejecutar(partes.map(String));
  const EMULADOS = new Map([
    [SCRIPTS.reservar, ([meta, reservas, grupos], [bloque, datos, clave]) => {
      const m = llamar('GET', meta);
      if (m == null) return ['no-existe'];
      if (!m.includes('"estado":"activa"')) return ['cerrada'];
      if (clave !== '') {
        const suyo = llamar('HGET', grupos, clave);
        if (suyo != null) return ['repetido', suyo];
      }
      if (llamar('HSETNX', reservas, bloque, datos) === 0) return ['tomado'];
      if (clave !== '') llamar('HSET', grupos, clave, bloque);
      return ['ok'];
    }],
    [SCRIPTS.crear, ([meta, indice], [json, id]) => {
      if (llamar('SET', meta, json, 'NX') == null) return 0;
      llamar('SADD', indice, id);
      return 1;
    }],
    [SCRIPTS.borrar, ([meta, reservas, grupos, indice], [id]) => {
      llamar('DEL', meta, reservas, grupos);
      llamar('SREM', indice, id);
      return 1;
    }],
  ]);
```

En el `switch` de `ejecutar`, antes de `default:`, agregar:

```js
      case 'HSET': {
        const [clave, campo, valor] = a;
        const h = datos.get(clave) ?? new Map();
        datos.set(clave, h);
        const nuevo = h.has(campo) ? 0 : 1;
        h.set(campo, valor);
        return nuevo;
      }
      case 'EVAL': {
        const [script, cuantas, ...resto] = a;
        const emulado = EMULADOS.get(script);
        if (!emulado) throw new Error('Script no emulado');
        const n = Number(cuantas);
        return emulado(resto.slice(0, n), resto.slice(n));
      }
```

- [ ] **Step 7: Mapear los motivos nuevos en `rutas.js`**

En la función `reservar`, reemplazar la línea `if (!r.ok) return fallo(409, 'Otro grupo tomó ese bloque recién, elige otro', 'tomado');` por:

```js
  if (r.motivo === 'cerrada') return fallo(409, 'Las inscripciones están cerradas', 'cerrada');
  if (r.motivo === 'no-existe') return noExiste();
  if (!r.ok) return fallo(409, 'Otro grupo tomó ese bloque recién, elige otro', 'tomado');
```

(La comprobación previa de `meta.estado` en `reservar` se mantiene: da la respuesta rápida en el caso común; la decisión final la toma el script.)

- [ ] **Step 8: Correr las pruebas**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail|skipped)"`
Expected: `fail 0`. Además: `node docs/auditoria-2026-12-01/reproducir.mjs` ahora **lanza** en H01/H03/H04 (esperado: ese script documenta el comportamiento anterior; no es parte de `npm test`).

- [ ] **Step 9: Commit**

```bash
git add api/_lib/scripts-redis.js api/_lib/store-redis.js api/_lib/store-memoria.js api/_lib/rutas.js test/redis-falso.js test/contrato-store.js test/store-redis.test.js
git commit -m "Reservar, crear y borrar como un solo EVAL: nada queda a medias (H01, H03, H04)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Liberar exactamente el grupo que el docente vio

**Files:**
- Modify: `api/_lib/scripts-redis.js`, `api/_lib/store-redis.js`, `api/_lib/store-memoria.js`, `api/_lib/rutas.js` (función `liberar` y su llamada en `manejar`), `test/redis-falso.js`, `test/contrato-store.js`, `test/store-redis.test.js`, `test/rutas.test.js`, `js/docente.js` (`filaBloque`, `liberar`)

**Interfaces:**
- Consumes: `SCRIPTS`, `claveGrupo(nombre)` de `api/_lib/validar.js`.
- Produces: `store.liberar(id, bloque, clave)` → `'liberado' | 'libre' | 'distinto'`. Una reserva antigua sin `clave` guardada se libera igual (compatibilidad).
- Produces API: `DELETE /api/agendas/<id>/reservas/<HHMM>` con cuerpo `{ grupo }` → `200 { liberado: true | false }`, `400` sin grupo, `409 { codigo: 'cambio' }` si el bloque es de otro grupo.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `test/contrato-store.js`:

1. En la prueba `libera, cambia estado y borra`, reemplazar las dos líneas
   `assert.equal(await store.liberar(meta.id, '10:17'), true);` y `assert.equal(await store.liberar(meta.id, '10:17'), false);` por:

```js
    assert.equal(await store.liberar(meta.id, '10:17', ''), 'liberado', 'reserva antigua sin clave');
    assert.equal(await store.liberar(meta.id, '10:17', ''), 'libre');
```

2. En la prueba `liberar un bloque libera también el nombre del grupo`, reemplazar
   `assert.equal(await store.liberar(meta.id, '10:00'), true);` por
   `assert.equal(await store.liberar(meta.id, '10:00', 'g'), 'liberado');`

3. Agregar al final de `probarContrato`:

```js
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
```

En `test/store-redis.test.js`, en la prueba `H01/H04: cada escritura es un solo EVAL...`, agregar este paso al arreglo `pasos`, entre `reservar` y `borrar`:

```js
    ['liberar', () => store.liberar(meta.id, '10:00', 'g')],
```

y en la prueba `las claves llevan el prefijo agenda: y nada vence`, antes de `await store.borrarAgenda(meta.id);`, agregar `await store.liberar(meta.id, '10:00', 'g');`.

En `test/rutas.test.js`:

1. En `solo el docente libera, y el bloque queda libre`, cambiar las dos llamadas `DELETE` para que envíen el grupo:

```js
  assert.equal((await pedir('DELETE', `agendas/${id}/reservas/1017`, { cuerpo: { grupo: 'Los Lentes' } })).estado, 401);
  const r = await pedir('DELETE', `agendas/${id}/reservas/1017`, { cuerpo: { grupo: 'Los Lentes' }, con: CLAVE });
```

2. En `si el docente libera el bloque, el grupo puede reservar otro`, cambiar la llamada a
   `await pedir('DELETE', \`agendas/${id}/reservas/1000\`, { cuerpo: { grupo: 'Los Pumas' }, con: CLAVE });`

3. Agregar al final:

```js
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
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail)"`
Expected: fallan las pruebas nuevas y las modificadas de liberar (memoria y redis emulado), y `H01/H04` porque `liberar` todavía envía más de un comando.

- [ ] **Step 3: Script de liberar**

En `api/_lib/scripts-redis.js`, agregar dentro de `SCRIPTS`, después de `reservar`:

```js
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
```

- [ ] **Step 4: Usarlo en los dos almacenes**

`store-redis.js`, reemplazar `liberar` completo por:

```js
    async liberar(id, bloque, clave) {
      return comando('EVAL', SCRIPTS.liberar, 2, K.reservas(id), K.grupos(id), bloque, clave ?? '');
    },
```

`store-memoria.js`, reemplazar `liberar` completo por:

```js
    async liberar(id, bloque, clave) {
      const r = reservas.get(id);
      const actual = r?.get(bloque);
      if (!actual) return 'libre';
      const g = grupos.get(id);
      if (clave && g?.get(clave) === bloque) {
        r.delete(bloque);
        g.delete(clave);
        return 'liberado';
      }
      if (!actual.clave) {
        r.delete(bloque);
        return 'liberado';
      }
      return 'distinto';
    },
```

`test/redis-falso.js`, agregar al `Map` de `EMULADOS`:

```js
    [SCRIPTS.liberar, ([reservas, grupos], [bloque, clave]) => {
      const actual = llamar('HGET', reservas, bloque);
      if (actual == null) return 'libre';
      if (clave !== '' && llamar('HGET', grupos, clave) === bloque) {
        llamar('HDEL', reservas, bloque);
        llamar('HDEL', grupos, clave);
        return 'liberado';
      }
      if (!actual.includes('"clave":')) {
        llamar('HDEL', reservas, bloque);
        return 'liberado';
      }
      return 'distinto';
    }],
```

- [ ] **Step 5: Ruta de liberar**

En `api/_lib/rutas.js`, reemplazar la función `liberar` completa por:

```js
async function liberar(store, id, bloqueUrl, cuerpo) {
  if (!/^\d{4}$/.test(bloqueUrl)) return fallo(400, 'Bloque inválido');
  const grupo = typeof cuerpo?.grupo === 'string' ? cuerpo.grupo.trim() : '';
  if (!grupo) return fallo(400, 'Falta el nombre del grupo a liberar');
  if (!(await store.leerAgenda(id))) return noExiste();
  const bloque = `${bloqueUrl.slice(0, 2)}:${bloqueUrl.slice(2)}`;
  const resultado = await store.liberar(id, bloque, claveGrupo(grupo));
  if (resultado === 'distinto') {
    return fallo(409, 'Ese bloque cambió de grupo. Revisa la lista actualizada.', 'cambio');
  }
  return ok(200, { liberado: resultado === 'liberado' });
}
```

y en `manejar`, cambiar la última línea `return liberar(store, id, bloqueUrl);` por `return liberar(store, id, bloqueUrl, cuerpo);`. En el comentario de cabecera, cambiar la línea de `DELETE /agendas/<id>/reservas/<HHMM>` por:

```js
 *   DELETE /agendas/<id>/reservas/<HHMM> docente  {grupo}: libera si el bloque sigue siendo de ese grupo
```

- [ ] **Step 6: El panel envía el grupo y bloquea el botón mientras libera**

En `js/docente.js`, en `filaBloque`, reemplazar la línea del botón `Liberar` por:

```js
    el('button', {
      class: 'secundario chico',
      type: 'button',
      'aria-label': `Liberar a ${b.grupo}, bloque de ${rango(b.inicio, b.fin)}`,
      onclick: (evento) => liberar(b, evento.currentTarget),
    }, 'Liberar'),
```

y reemplazar la función `liberar` completa por:

```js
async function liberar(b, boton) {
  if (!confirm(`¿Liberar el bloque de ${rango(b.inicio, b.fin)} de "${b.grupo}"?`)) return;
  const id = agenda.id;
  boton.disabled = true;
  try {
    const r = await accion(
      () => api('DELETE', `agendas/${id}/reservas/${b.inicio.replace(':', '')}`, { grupo: b.grupo }),
      $('#aviso-detalle'),
    );
    if (r?.datos?.liberado === false) avisar($('#aviso-detalle'), 'Ese bloque ya estaba libre.');
  } finally {
    boton.disabled = false;
    if (location.hash.slice(1) === id) await cargarDetalle(id);
  }
}
```

(Con `409 cambio`, `accion()` ya muestra el mensaje del servidor; el `finally` refresca la lista.)

- [ ] **Step 7: Correr las pruebas**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail|skipped)"`
Expected: `fail 0`.

- [ ] **Step 8: Verificación en navegador (controlador)**

`npm run dev`, docente con clave `docente`: reservar un bloque desde `/a/<id>`, liberarlo desde el panel (desaparece y el alumno recupera los botones). Luego simular un panel desactualizado: con el panel abierto, liberar por `curl` y volver a reservar con otro nombre; al tocar "Liberar" en el panel viejo debe aparecer "Ese bloque cambió de grupo..." y la lista se refresca con el grupo nuevo, que sigue reservado.

- [ ] **Step 9: Commit**

```bash
git add api/_lib/scripts-redis.js api/_lib/store-redis.js api/_lib/store-memoria.js api/_lib/rutas.js test/redis-falso.js test/contrato-store.js test/store-redis.test.js test/rutas.test.js js/docente.js
git commit -m "Liberar solo si el bloque sigue siendo del grupo que el docente vio (H02)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 10: Verificar el Lua real (controlador, solo con OK explícito de Juan)**

Las emulaciones no prueban el Lua. Con autorización de Juan, correr el contrato contra Upstash usando credenciales en un archivo temporal fuera del repo, y borrarlo al terminar:

```bash
REDIS_PRUEBAS=1 node --env-file=<archivo-temporal> --test test/store-redis.test.js
```

(`REDIS_PRUEBAS` lo agrega la Tarea 3; si se corre antes, basta con tener las credenciales.) Expected: las pruebas `redis real: …` pasan, incluidas H02/H03. Si Juan no autoriza, anotar en el ledger que el Lua no se verificó contra Redis real y avisarlo al cierre.

---

### Task 3: Endurecer el servidor (H09, 413, cabeceras, loopback, pruebas opt-in)

**Files:**
- Create: `api/_lib/cuerpo.js`, `test/cuerpo.test.js`, `test/vercel.test.js`
- Modify: `api/_lib/rutas.js` (`manejar`), `api/index.js`, `dev.js`, `vercel.json`, `test/rutas.test.js`, `test/store-redis.test.js`

**Interfaces:**
- Produces: `leerCuerpo(req, max = MAX_CUERPO)` → objeto JSON | `null`; lanza `CuerpoGrande` si declara o envía más de `MAX_CUERPO` (16384 bytes). Exporta `MAX_CUERPO`, `CuerpoGrande`.

- [ ] **Step 1: Escribir las pruebas que fallan**

`test/cuerpo.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { leerCuerpo, CuerpoGrande, MAX_CUERPO } from '../api/_lib/cuerpo.js';

const peticion = (trozos, headers = {}) =>
  Object.assign(Readable.from(trozos.map((t) => Buffer.from(t))), { headers });

test('lee JSON que llega en trozos', async () => {
  assert.deepEqual(await leerCuerpo(peticion(['{"a":', '1}'])), { a: 1 });
});

test('cuerpo vacío o que no es JSON da null', async () => {
  assert.equal(await leerCuerpo(peticion([])), null);
  assert.equal(await leerCuerpo(peticion(['no es json'])), null);
});

test('acepta el cuerpo que Vercel ya interpretó', async () => {
  assert.deepEqual(await leerCuerpo({ headers: {}, body: { a: 1 } }), { a: 1 });
  assert.deepEqual(await leerCuerpo({ headers: {}, body: '{"a":2}' }), { a: 2 });
});

test('rechaza un cuerpo que declara más del máximo', async () => {
  await assert.rejects(leerCuerpo(peticion([], { 'content-length': String(MAX_CUERPO + 1) })), CuerpoGrande);
});

test('rechaza un cuerpo que supera el máximo aunque no lo declare', async () => {
  await assert.rejects(leerCuerpo(peticion(['x'.repeat(MAX_CUERPO + 1)])), CuerpoGrande);
});
```

`test/vercel.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('todas las respuestas llevan cabeceras de seguridad', () => {
  const todas = config.headers.find((h) => h.source === '/(.*)');
  assert.ok(todas, 'falta la regla /(.*)');
  const valor = (clave) => todas.headers.find((h) => h.key === clave)?.value;
  assert.equal(valor('X-Content-Type-Options'), 'nosniff');
  assert.equal(valor('X-Frame-Options'), 'DENY');
  assert.equal(valor('Referrer-Policy'), 'strict-origin-when-cross-origin');
  const csp = valor('Content-Security-Policy');
  for (const directiva of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "object-src 'none'"]) {
    assert.ok(csp.includes(directiva), `CSP sin ${directiva}`);
  }
});
```

Al final de `test/rutas.test.js`:

```js
test('H09: una clave de docente equivocada al ver el detalle da 401, no la vista pública', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  assert.equal((await pedir('GET', `agendas/${id}`, { con: 'clave-vieja' })).estado, 401);
  const publica = await pedir('GET', `agendas/${id}`);
  assert.equal(publica.estado, 200);
  assert.ok(!('integrantes' in publica.cuerpo.bloques[0]));
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail)"`
Expected: falla la carga de `cuerpo.test.js` (módulo inexistente), `vercel.test.js` y la prueba H09.

- [ ] **Step 3: `api/_lib/cuerpo.js`**

```js
/**
 * Lee el cuerpo JSON de una petición con un tope de tamaño, para Vercel y para
 * el servidor local. Vercel a veces entrega `req.body` ya interpretado; si no,
 * se lee el stream. Un cuerpo más grande que el tope corta la lectura con
 * CuerpoGrande (la API responde 413) en vez de juntarlo entero en memoria.
 */

export const MAX_CUERPO = 16 * 1024;

export class CuerpoGrande extends Error {
  constructor() {
    super('La petición es demasiado grande');
  }
}

export async function leerCuerpo(req, max = MAX_CUERPO) {
  const declarado = Number(req.headers?.['content-length'] ?? 0);
  if (declarado > max) throw new CuerpoGrande();
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > max) throw new CuerpoGrande();
    try { return JSON.parse(req.body); } catch { return null; }
  }
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > max) throw new CuerpoGrande();
    trozos.push(trozo);
  }
  if (trozos.length === 0) return null;
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return null; }
}
```

- [ ] **Step 4: Usarlo en `api/index.js`**

Borrar la función local `leerCuerpo` y agregar el import:

```js
import { leerCuerpo, CuerpoGrande } from './_lib/cuerpo.js';
```

En el `catch (falla)` del handler, reemplazar el bloque completo por:

```js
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
```

- [ ] **Step 5: `dev.js`: mismo lector, cabeceras de `vercel.json` y solo loopback**

1. Borrar la función local `leerCuerpo` y agregar a los imports:

```js
import { leerCuerpo, CuerpoGrande } from './api/_lib/cuerpo.js';
```

2. Debajo de `const CLAVE = ...`, agregar:

```js
// Solo este equipo, salvo que se pida otra cosa: la clave local por defecto es conocida.
const HOST = process.env.HOST ?? '127.0.0.1';

// Las mismas cabeceras de seguridad que publica Vercel, leídas de vercel.json.
const VERCEL = JSON.parse(await readFile(join(RAIZ, 'vercel.json'), 'utf8'));
const CABECERAS = VERCEL.headers.find((h) => h.source === '/(.*)')?.headers ?? [];
```

3. Al comienzo del callback de `createServer(async (req, res) => {`, antes de `const url = ...`, agregar:

```js
  for (const { key, value } of CABECERAS) res.setHeader(key, value);
```

4. Reemplazar el bloque de `/api` (desde `const cuerpo = req.method === 'GET' ...` hasta el cierre del `catch`) por:

```js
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
```

5. Cambiar `}).listen(PUERTO, () => {` por `}).listen(PUERTO, HOST, () => {` y la primera línea del log por:

```js
  console.log(`orden-alumnos en http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PUERTO}`);
```

- [ ] **Step 6: Cabeceras en `vercel.json`**

Reemplazar el arreglo `"headers"` completo por:

```json
  "headers": [
    { "source": "/api/(.*)", "headers": [{ "key": "Cache-Control", "value": "no-store" }] },
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        {
          "key": "Content-Security-Policy",
          "value": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
        }
      ]
    }
  ]
```

- [ ] **Step 7: H09 en `rutas.js`**

En `manejar`, reemplazar `if (metodo === 'GET') return leer(store, id, esDelDocente);` por:

```js
    if (metodo === 'GET') {
      // Quien manda una clave es el panel: si es incorrecta (por ejemplo, la cambiaron),
      // 401 lo devuelve al login en vez de mostrarle en silencio la vista pública.
      if (autorizacion) {
        const negado = exigirDocente();
        if (negado) return negado;
      }
      return leer(store, id, esDelDocente);
    }
```

- [ ] **Step 8: Pruebas contra Redis real solo si se piden**

En `test/store-redis.test.js`, reemplazar el bloque final (desde `// Contra Upstash real` hasta el final) por:

```js
// Contra Upstash real solo si se pide con REDIS_PRUEBAS=1 y hay credenciales.
// Nunca con la base de producción sin acordarlo: las pruebas crean y borran agendas.
const hayRedis = process.env.REDIS_PRUEBAS === '1' && (() => {
  try { leerCredenciales(process.env); return true; } catch { return false; }
})();
probarContrato('redis real', () => crearStoreRedis(), {
  skip: hayRedis ? false : 'Redis real desactivado: define REDIS_PRUEBAS=1 y credenciales de una base de pruebas',
});
```

- [ ] **Step 9: Correr las pruebas**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail|skipped)"`
Expected: `fail 0`.

- [ ] **Step 10: Verificación en navegador (controlador)**

Reiniciar el servidor local. Recorrer `/`, `/docente` (login, lista, crear, detalle con QR, QR grande) y `/a/<id>` (reservar). En la consola del navegador no debe haber ningún error de `Content-Security-Policy`. `curl -s -o /dev/null -w "%{http_code}" -X POST localhost:3000/api/agendas/abcdef/reservas -H 'content-type: application/json' --data-binary @<archivo de 20 KB>` debe dar `413`.

- [ ] **Step 11: Commit**

```bash
git add api/_lib/cuerpo.js api/_lib/rutas.js api/index.js dev.js vercel.json test/cuerpo.test.js test/vercel.test.js test/rutas.test.js test/store-redis.test.js
git commit -m "Servidor: 401 con clave vieja (H09), tope de cuerpo 413, cabeceras de seguridad, dev en loopback y Redis real solo con REDIS_PRUEBAS=1

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Cliente estable: sin redibujar de más, estado de conexión y sondeo adaptable

**Files:**
- Create: `test/api.test.js`
- Modify: `js/api.js`, `js/alumno.js`, `a.html`, `js/docente.js`, `docente.html`, `css/estilos.css`

**Interfaces:**
- Produces: `TIEMPO_MAX_MS = 8000` y `resolverIntervalo(cadaMs)` en `js/api.js`; `sondear(tarea, cadaMs)` acepta un número o una función que devuelve milisegundos.

- [ ] **Step 1: Escribir las pruebas que fallan**

`test/api.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { pedir, resolverIntervalo, TIEMPO_MAX_MS } from '../js/api.js';

test('cada petición lleva un tiempo máximo de espera', async (t) => {
  let opciones;
  t.mock.method(globalThis, 'fetch', async (_url, op) => {
    opciones = op;
    return { status: 200, json: async () => ({ ok: true }) };
  });
  const r = await pedir('GET', 'agendas/abc234');
  assert.equal(r.estado, 200);
  assert.ok(opciones.signal instanceof AbortSignal);
  assert.equal(TIEMPO_MAX_MS, 8000);
});

test('el intervalo de sondeo puede ser fijo o calcularse en cada vuelta', () => {
  assert.equal(resolverIntervalo(3000), 3000);
  let cerrada = false;
  const segunEstado = () => (cerrada ? 20000 : 4000);
  assert.equal(resolverIntervalo(segunEstado), 4000);
  cerrada = true;
  assert.equal(resolverIntervalo(segunEstado), 20000);
});
```

- [ ] **Step 2: Correr y ver que falla**

Run: `node --test test/api.test.js`
Expected: FAIL, `does not provide an export named 'resolverIntervalo'`.

- [ ] **Step 3: `js/api.js`**

Debajo de `const CLAVE_DOCENTE = 'agenda:clave';`, agregar:

```js
/** Una petición que no responde en este tiempo cuenta como sin conexión. */
export const TIEMPO_MAX_MS = 8000;

export const resolverIntervalo = (cadaMs) => (typeof cadaMs === 'function' ? cadaMs() : cadaMs);
```

En `pedir`, agregar la señal al `fetch`:

```js
  const respuesta = await fetch(`/api/${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(TIEMPO_MAX_MS),
  });
```

En `sondear`, actualizar el comentario (agregar la línea ` * \`cadaMs\` puede ser un número o una función que lo calcula en cada vuelta.`) y cambiar `if (activo) temporizador = setTimeout(vuelta, cadaMs);` por:

```js
    if (activo) temporizador = setTimeout(vuelta, resolverIntervalo(cadaMs));
```

- [ ] **Step 4: Alumno: redibujar solo si cambió, nombres accesibles y sondeo adaptable**

En `js/alumno.js`:

1. Debajo de `let elegido = null;`, agregar `let firmaPintada = '';`.
2. En `filaBloque`, el botón `Reservar` pasa a:

```js
      : el('span', { class: 'grupo' }, el('button', {
        class: 'chico',
        type: 'button',
        'aria-label': `Reservar el bloque de ${rango(b.inicio, b.fin)}`,
        onclick: () => abrir(b),
      }, 'Reservar')),
```

3. Al comienzo de `pintar()`, antes de `document.title = ...`, agregar:

```js
  // Redibujar la lista cada 3 s aunque nada cambie borra el botón enfocado y
  // con él el foco del teclado (y puede perder un toque). Solo se pinta si cambió.
  const firma = JSON.stringify([agenda, leerLocal(CLAVE_MIA), $('#confirmacion').hidden]);
  if (firma === firmaPintada) return;
  firmaPintada = firma;
```

4. En `noExiste()`, agregar como primera línea `firmaPintada = '';`.
5. Reemplazar la última línea `if (ID_VALIDO) sondear(cargar, 3000);` por:

```js
// Abierta: cada 4 s. Cerrada: ya nadie puede reservar, basta cada 20 s (menos comandos Redis).
if (ID_VALIDO) sondear(cargar, () => (agenda && agenda.estado !== 'activa' ? 20000 : 4000));
```

En `a.html`, cambiar `<dialog id="dialogo">` por `<dialog id="dialogo" aria-labelledby="dialogo-titulo">` y `<h2>Reservar de <span id="dialogo-hora"></span></h2>` por `<h2 id="dialogo-titulo">Reservar de <span id="dialogo-hora"></span></h2>`.

- [ ] **Step 5: Panel: redibujar solo si cambió y mostrar cuándo se actualizó**

En `docente.html`, justo después de `<main class="contenedor">`, agregar:

```html
    <p id="estado-panel" class="nota estado-panel" role="status" hidden></p>
```

En `css/estilos.css`, después de la regla `.ayuda { ... }`, agregar:

```css
.estado-panel { font-size: .85rem; margin: 0 0 12px; }
```

En `js/docente.js`:

1. Debajo de `let detener = null;`, agregar:

```js
let firmaLista = '';
let firmaDetalle = '';
const HORA = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Muestra si lo que se ve está al día: hora de la última actualización o el motivo del fallo. */
function marcarEstado(r) {
  const salida = $('#estado-panel');
  if (r?.estado === 401) return; // api() ya volvió al login
  salida.hidden = false;
  if (!r) avisar(salida, 'Sin conexión. Reintentando…', true);
  else if ((r.estado >= 200 && r.estado < 300) || r.estado === 404) avisar(salida, `Actualizado a las ${HORA.format(new Date())}`);
  else avisar(salida, `No se pudo actualizar: ${r.datos?.error ?? `error ${r.estado}`}. Reintentando…`, true);
}
```

2. En `mostrar(vista)`, agregar como última línea: `$('#estado-panel').hidden = true;`
3. Reemplazar el comienzo de `cargarLista` (las dos primeras líneas del cuerpo) por:

```js
async function cargarLista() {
  let r;
  try {
    r = await api('GET', 'agendas');
  } catch {
    marcarEstado(null);
    return;
  }
  marcarEstado(r);
  if (r.estado !== 200) return;
  const firma = JSON.stringify(r.datos.agendas);
  if (firma === firmaLista) return;
  firmaLista = firma;
```

(el resto de la función sigue igual).
4. Reemplazar el comienzo de `cargarDetalle` (las dos primeras líneas del cuerpo) por:

```js
async function cargarDetalle(id) {
  let r;
  try {
    r = await api('GET', `agendas/${id}`);
  } catch {
    if (location.hash.slice(1) === id) marcarEstado(null);
    return;
  }
  if (location.hash.slice(1) !== id) return; // respuesta vieja: ya se navegó a otra vista
  marcarEstado(r);
```

5. En `pintarDetalle()`, agregar al comienzo:

```js
  const firma = JSON.stringify(agenda);
  if (firma === firmaDetalle) return;
  firmaDetalle = firma;
```

6. En `enrutar()`, después de `detener = null;`, agregar `firmaLista = ''; firmaDetalle = '';` (en dos líneas).

- [ ] **Step 6: Correr las pruebas**

Run: `npm test 2>&1 | grep -E "^✖|^ℹ (pass|fail|skipped)"`
Expected: `fail 0`.

- [ ] **Step 7: Verificación en navegador (controlador)**

Con el servidor local:
1. En `/a/<id>`, enfocar con Tab un botón "Reservar", esperar 10 s: `document.activeElement` sigue siendo ese botón. Abrir el formulario con Enter, reservar solo con teclado.
2. El lector de accesibilidad (`read_page`) muestra "Reservar el bloque de 10:00 a 10:15" y el diálogo con nombre "Reservar de …".
3. En el panel aparece "Actualizado a las HH:MM:SS" y avanza. Detener el servidor: en menos de 10 s aparece "Sin conexión. Reintentando…" en rojo; al volver a levantarlo, vuelve "Actualizado…".
4. Cerrar inscripciones: en el teléfono del alumno el sondeo pasa a 20 s (pestaña de red).
5. Repetir 1 y 3 en vista móvil (375 px).

- [ ] **Step 8: Commit**

```bash
git add js/api.js js/alumno.js a.html js/docente.js docente.html css/estilos.css test/api.test.js
git commit -m "Cliente estable: solo redibuja si cambió (foco), nombres accesibles, panel con hora de actualización y aviso sin conexión, tiempo máximo por petición y sondeo de 20 s con la agenda cerrada

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Pruebas automáticas en GitHub

**Files:**
- Create: `../.github/workflows/orden-alumnos.yml` (en la raíz del repositorio `UTILIDADES DOCENTE`, no dentro de `orden_alumnos`)

- [ ] **Step 1: Crear el flujo**

```yaml
name: orden-alumnos

on:
  push:
    paths: ['orden_alumnos/**', '.github/workflows/orden-alumnos.yml']
  pull_request:
    paths: ['orden_alumnos/**', '.github/workflows/orden-alumnos.yml']

jobs:
  pruebas:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [20, 22]
    defaults:
      run:
        working-directory: orden_alumnos
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node }}
      - run: npm test
```

(Sin secretos: las pruebas de Redis real quedan omitidas porque no hay `REDIS_PRUEBAS`.)

- [ ] **Step 2: Comprobar el YAML localmente**

Run: `node -e "const t=require('fs').readFileSync('../.github/workflows/orden-alumnos.yml','utf8'); if(!/working-directory: orden_alumnos/.test(t)||!/npm test/.test(t)) process.exit(1); console.log('ok')"`
Expected: `ok`.

- [ ] **Step 3: Commit**

```bash
git add ../.github/workflows/orden-alumnos.yml
git commit -m "CI: npm test de orden_alumnos en Node 20 y 22 en cada push

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(El resultado real se ve recién al hacer push; eso lo decide Juan al final.)

---

### Task 6: Documentación al día

**Files:**
- Create: `docs/auditoria-2026-12-01/ESTADO.md`
- Modify: `docs/superpowers/specs/2026-11-29-agenda-presentaciones-design.md`, `README.md`, `api/_lib/camino.js` (comentario de cabecera), `../README.md` (fila de `orden_alumnos`)
- Add al repo: la carpeta `docs/auditoria-2026-12-01/` completa

- [ ] **Step 1: Spec**

En la sección "Datos (Redis)", reemplazar el párrafo que empieza con `- **Atomicidad**: reservar es` y la línea `- Liberar es \`HDEL\`. Borrar agenda es \`DEL\` de sus dos claves + \`SREM\` del índice.` por:

```markdown
- **Atomicidad**: cada escritura es un solo `EVAL` de un script Lua
  (`api/_lib/scripts-redis.js`) que Redis ejecuta entero. Reservar comprueba en
  el mismo paso que la agenda exista y esté abierta, que el nombre del grupo no
  tenga bloque y que el bloque esté libre, y recién entonces escribe reserva y
  nombre. De N intentos simultáneos sobre el mismo bloque gana uno, y nada queda
  a medias si se corta la red. (Ronda 2, 2026-12-01)
- Liberar recibe el grupo que el docente vio y borra reserva y nombre solo si el
  bloque sigue siendo de ese grupo; si no, responde `409 cambio`. Crear agenda
  (`SET NX` + índice) y borrarla (sus tres claves + índice) también son un solo script.
```

En la tabla de API, reemplazar la fila de `DELETE /api/agendas/<id>/reservas/<bloque>` por:

```markdown
| `DELETE /api/agendas/<id>/reservas/<bloque>` | docente | Cuerpo `{grupo}`. Libera el bloque (`<bloque>` va como `1015`) si sigue siendo de ese grupo; si no, 409 `cambio`. |
```

En "Pruebas", cambiar `Contra el store de memoria y, si hay credenciales en el\n   entorno, contra Redis real.` por `Contra el store de memoria, el Redis emulado y, solo con\n   \`REDIS_PRUEBAS=1\`, contra Redis real.` y agregar al final de la lista:

```markdown
7. **Integridad** (auditoría 2026-12-01): cada escritura envía un solo comando;
   no se reserva en una agenda cerrada o borrada; una liberación atrasada no borra
   al grupo que entró después; si Redis no responde, no queda el nombre tomado.
```

- [ ] **Step 2: README del proyecto**

Reemplazar el párrafo que empieza con `Sin credenciales de Redis usa memoria` (hasta `de prueba en esa base.`) por:

```markdown
Sin credenciales de Redis usa memoria (se pierde al cerrar). Con
`UPSTASH_REDIS_REST_URL`/`TOKEN` o `KV_REST_API_URL`/`TOKEN` en el entorno usa
Redis. El servidor local escucha solo en este equipo (`HOST=0.0.0.0` para abrirlo
a la red, con cuidado: la clave local por defecto es conocida).

`npm test` nunca toca Redis real. Para correr el contrato contra Upstash hay que
pedirlo con `REDIS_PRUEBAS=1` y credenciales de una base de pruebas: crea y borra
agendas en esa base.
```

En "Despliegue", reemplazar el punto 3 por:

```markdown
3. Variables de entorno → `DOCENTE_CLAVE` con una contraseña larga y aleatoria
   (por ejemplo, cuatro palabras al azar): el panel no limita intentos.
```

Y agregar antes de `## Diseño`:

```markdown
## Consumo

Cada teléfono con la agenda abierta consulta cada 4 s (cada 20 s si las
inscripciones están cerradas), y cada consulta son 2 comandos Redis. 40 alumnos
durante una hora con la agenda abierta son unos 72 mil comandos; el plan gratuito
de Upstash da 500 mil al mes (compartidos con otros proyectos de la misma base).
Upstash cobra cada script como 1 comando más 1 por cada operación interna, así que
reservar cuesta unos 5. Revisar el uso real en la consola de Upstash después de
una sesión.
```

- [ ] **Step 3: Comentario de `camino.js`**

Reemplazar el comentario de cabecera completo (antes de `export const PARAM_RUTA`) por:

```js
/**
 * Resolución del camino de la petición.
 *
 * El catch-all por nombre de archivo de Vercel (`api/[...ruta].js`) resuelve un
 * segmento pero no dos (`/api/agendas` sí, `/api/agendas/abc234` no). Por eso
 * `vercel.json` reescribe `/api/(.*)` a una función única pasando el camino en el
 * parámetro `ruta`. Aquí se acepta esa forma y también el camino normal de la URL,
 * que es el que usa el servidor local: así los dos entornos comparten handler.
 */
```

- [ ] **Step 4: Estado de la auditoría**

`docs/auditoria-2026-12-01/ESTADO.md`:

```markdown
# Estado de la auditoría del 2026-12-01

La auditoría se hizo sobre `531eeeb`. `reproducir.mjs` documenta el comportamiento
de esa versión: después de la ronda 2 sus aserciones fallan a propósito. Las
regresiones equivalentes viven en `test/` (busca H01, H02, H03, H04 y H09).

| Acción | Estado |
|---|---|
| 1. Reserva atómica | Hecho: script `reservar` (H01, H03) |
| 2. Liberación exacta | Hecho: script `liberar` con grupo esperado, `409 cambio` (H02) |
| 3. Crear/borrar indivisible | Hecho: scripts `crear` y `borrar` (H04). Herramienta de diagnóstico: no, solo si aparecen inconsistencias |
| 4. Acceso docente | Parcial: 401 con clave equivocada (H09), CSP y cabeceras. Límite de intentos y sesiones con cookie: pospuestos; se usa una clave larga y aleatoria |
| 5. Datos desactualizados | Hecho: hora de actualización, aviso sin conexión, tiempo máximo de 8 s. Claves de idempotencia: descartadas (la regla de un bloque por grupo evita duplicados) |
| 6. Teclado | Hecho: la lista solo se redibuja si cambió; nombres accesibles; diálogo con título |
| 7. Reservas falsas | Riesgo aceptado (decisión de 2026-12-01): nombre único + celular |
| 8. Respaldo y conservación | Pospuesto: "Copiar lista" cubre el uso práctico |
| 9. CI | Hecho: GitHub Actions con `npm test`; Redis real solo con `REDIS_PRUEBAS=1`. Pruebas de navegador: descartadas (dependencia pesada) |
| 10. Consumo | Hecho: sondeo de 4 s abierta y 20 s cerrada, tope de cuerpo 413, servidor local en loopback. Medir en la consola de Upstash |
```

- [ ] **Step 5: README de la colección**

En `../README.md`, en la fila de `orden_alumnos/`, cambiar `🛠️ en desarrollo` por `✅ [en producción](https://utilidades-ordenalumnos.vercel.app)`.

- [ ] **Step 6: Correr las pruebas y hacer commit**

Run: `npm test 2>&1 | grep -E "^ℹ (pass|fail)"`
Expected: `fail 0`.

```bash
git add docs/auditoria-2026-12-01 docs/superpowers/specs/2026-11-29-agenda-presentaciones-design.md docs/superpowers/plans/2026-12-01-ronda-2-integridad.md README.md api/_lib/camino.js ../README.md
git commit -m "Docs de la ronda 2: spec, README, estado de la auditoría y agenda en producción

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
