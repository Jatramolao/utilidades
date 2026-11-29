# Agenda de presentaciones — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App web donde el docente crea agendas persistentes (varias a la vez) cortadas en bloques de 15 min con minutos de cambio, y los grupos reservan un bloque desde el teléfono sin que dos queden en el mismo.

**Architecture:** HTML + JS de módulos ES sin dependencias ni compilación. Una sola función de Vercel (`api/index.js`) traduce HTTP a `api/_lib/rutas.js`, que es agnóstica de transporte y de almacén. El almacén tiene dos implementaciones con la misma interfaz de dominio: memoria (pruebas y local) y Upstash Redis por `fetch`. La carrera se resuelve con `HSETNX`. El cliente sondea cada 3 s.

**Tech Stack:** Node ≥ 20 (`node --test`), Vercel Functions, Upstash Redis REST, HTML/CSS/JS sin librerías.

**Spec:** `docs/superpowers/specs/2026-11-29-agenda-presentaciones-design.md`

## Global Constraints

- Cero dependencias de npm. `package.json` sin `dependencies` ni `devDependencies`.
- Todo el código, los identificadores, los mensajes y los commits en castellano (como `nube-palabras/`).
- Bloques de **15 minutos** exactos; cambio entre grupos **0–10 min, por defecto 2**; **máximo 40 bloques** por agenda.
- Largos máximos: título 80, grupo 60, integrantes 200 caracteres.
- Claves Redis con prefijo `agenda:` y **sin TTL nunca** (ni `EXPIRE` ni `EX`).
- Fechas `AAAA-MM-DD` y horas `HH:MM` como texto local, sin zonas horarias.
- Rutas de docente exigen `Authorization: Bearer <DOCENTE_CLAVE>`; el `GET` público de una agenda **nunca** incluye `integrantes`.
- Se acepta `UPSTASH_REDIS_REST_URL/TOKEN` o `KV_REST_API_URL/TOKEN`.
- `Cache-Control: no-store` en `/api/*`.
- Todas las rutas son relativas a `orden_alumnos/`. Los comandos se corren desde esa carpeta.
- Cada commit termina con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `package.json` | scripts `test` y `dev` |
| `js/bloques.js` | puro: cortar un rango en bloques (servidor y vista previa del cliente) |
| `api/_lib/validar.js` | puro: validar el cuerpo de "nueva agenda" y "reserva" |
| `api/_lib/ids.js` | generar y reconocer ids de agenda |
| `api/_lib/auth.js` | comparar la clave de docente en tiempo constante |
| `api/_lib/store-memoria.js` | almacén en memoria |
| `api/_lib/store-redis.js` | almacén Upstash por `fetch` |
| `api/_lib/camino.js` | resolver el camino reescrito por Vercel (copiado de `nube-palabras`) |
| `api/_lib/rutas.js` | toda la lógica HTTP: `manejar(peticion, {store, clave})` |
| `api/index.js` | entrada Vercel |
| `dev.js` | servidor local sin dependencias |
| `vercel.json` | reescrituras y encabezados |
| `js/api.js` | cliente: `pedir`, `sondear`, clave en `localStorage` |
| `js/dom.js` | cliente: `el`, `vaciar`, `formatearFecha` |
| `js/qr.js` | QR en SVG (copiado de `nube-palabras`) |
| `css/estilos.css` | estilos compartidos, claro/oscuro |
| `index.html` | portada mínima |
| `docente.html`, `js/docente.js` | panel docente |
| `a.html`, `js/alumno.js` | reserva del alumno |
| `test/*.test.js` | pruebas; `test/contrato-store.js` y `test/redis-falso.js` son ayudantes |
| `README.md` | qué es, cómo correrlo, cómo desplegarlo |

Desviación menor respecto de la spec: `bloques.js` vive en `js/` y no en `api/_lib/`, porque el navegador también lo importa para la vista previa y Vercel no sirve `api/` como estático. El servidor lo importa con `../../js/bloques.js`, igual que `nube-palabras` hace con `js/normalizar.js`.

---

### Task 1: Proyecto y corte de bloques

**Files:**
- Create: `package.json`
- Create: `js/bloques.js`
- Test: `test/bloques.test.js`

**Interfaces:**
- Produces:
  - `DURACION = 15`, `MAX_BLOQUES = 40`, `CAMBIO_MIN = 0`, `CAMBIO_MAX = 10`, `CAMBIO_DEFECTO = 2`
  - `aMinutos(hhmm: string) → number | null`
  - `aHora(minutos: number) → string` (`"HH:MM"`)
  - `finDeBloque(inicio: string) → string`
  - `cortarBloques(inicio: string, fin: string, cambio: number) → {bloques: string[], terminaUltimo: string, sobra: number} | {error: string}`

- [ ] **Step 1: Crear `package.json`**

```json
{
  "name": "orden-alumnos",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Agenda de presentaciones por bloques de 15 minutos. Sin cuentas, sin dependencias.",
  "engines": { "node": ">=20" },
  "scripts": {
    "test": "node --test test/*.test.js",
    "dev": "node dev.js"
  }
}
```

- [ ] **Step 2: Escribir la prueba que falla** — `test/bloques.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cortarBloques, aMinutos, aHora, finDeBloque, MAX_BLOQUES,
} from '../js/bloques.js';

test('convierte horas y minutos en ambos sentidos', () => {
  assert.equal(aMinutos('10:17'), 617);
  assert.equal(aMinutos('9:00'), null);
  assert.equal(aMinutos('24:00'), null);
  assert.equal(aHora(617), '10:17');
  assert.equal(aHora(5), '00:05');
  assert.equal(finDeBloque('10:17'), '10:32');
});

test('sin cambio, dos horas dan 8 bloques', () => {
  const r = cortarBloques('10:00', '12:00', 0);
  assert.equal(r.bloques.length, 8);
  assert.equal(r.bloques[1], '10:15');
  assert.equal(r.terminaUltimo, '12:00');
  assert.equal(r.sobra, 0);
});

test('con 2 minutos de cambio, dos horas dan 7 bloques', () => {
  const r = cortarBloques('10:00', '12:00', 2);
  assert.deepEqual(r.bloques, ['10:00', '10:17', '10:34', '10:51', '11:08', '11:25', '11:42']);
  assert.equal(r.terminaUltimo, '11:57');
  assert.equal(r.sobra, 3);
});

test('no se agrega cambio después del último bloque', () => {
  const r = cortarBloques('10:00', '10:32', 2);
  assert.deepEqual(r.bloques, ['10:00', '10:17']);
  assert.equal(r.sobra, 0);
});

test('rechaza rangos imposibles', () => {
  assert.ok(cortarBloques('12:00', '10:00', 2).error);
  assert.ok(cortarBloques('10:00', '10:00', 2).error);
  assert.ok(cortarBloques('10:00', '10:14', 0).error);
  assert.ok(cortarBloques('10:00', 'mediodía', 0).error);
});

test('rechaza un cambio fuera de 0 a 10 o no entero', () => {
  assert.ok(cortarBloques('10:00', '12:00', -1).error);
  assert.ok(cortarBloques('10:00', '12:00', 11).error);
  assert.ok(cortarBloques('10:00', '12:00', 1.5).error);
});

test(`admite hasta ${MAX_BLOQUES} bloques`, () => {
  assert.equal(cortarBloques('08:00', '18:00', 0).bloques.length, 40);
  assert.ok(cortarBloques('08:00', '18:15', 0).error);
});
```

- [ ] **Step 3: Correr y ver que falla**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../js/bloques.js'`

- [ ] **Step 4: Implementar** — `js/bloques.js`

```js
/**
 * Corte de un rango horario en bloques de presentación.
 *
 * Es puro y vive en js/ porque lo usan los dos lados: el servidor para crear
 * la agenda, y el panel docente para la vista previa antes de crearla. Así la
 * vista previa nunca promete bloques distintos de los que se guardan.
 *
 * Cada bloque dura DURACION minutos y el siguiente empieza `cambio` minutos
 * después de que termina el anterior. Después del último no hay cambio.
 */

export const DURACION = 15;
export const MAX_BLOQUES = 40;
export const CAMBIO_MIN = 0;
export const CAMBIO_MAX = 10;
export const CAMBIO_DEFECTO = 2;

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function aMinutos(hhmm) {
  const m = HORA.exec(String(hhmm));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function aHora(minutos) {
  const h = String(Math.floor(minutos / 60)).padStart(2, '0');
  const m = String(minutos % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function finDeBloque(inicio) {
  return aHora(aMinutos(inicio) + DURACION);
}

export function cortarBloques(inicio, fin, cambio = CAMBIO_DEFECTO) {
  const desde = aMinutos(inicio);
  const hasta = aMinutos(fin);
  if (desde === null || hasta === null) return { error: 'Hora inválida: usa el formato HH:MM' };
  if (!Number.isInteger(cambio) || cambio < CAMBIO_MIN || cambio > CAMBIO_MAX) {
    return { error: `El cambio entre grupos debe ser de ${CAMBIO_MIN} a ${CAMBIO_MAX} minutos` };
  }
  if (hasta <= desde) return { error: 'La hora de fin debe ser posterior a la de inicio' };

  const bloques = [];
  for (let t = desde; t + DURACION <= hasta; t += DURACION + cambio) bloques.push(aHora(t));

  if (bloques.length === 0) return { error: `No cabe ningún bloque de ${DURACION} minutos` };
  if (bloques.length > MAX_BLOQUES) return { error: `Máximo ${MAX_BLOQUES} bloques por agenda` };

  const terminaUltimo = finDeBloque(bloques.at(-1));
  return { bloques, terminaUltimo, sobra: hasta - aMinutos(terminaUltimo) };
}
```

- [ ] **Step 5: Correr y ver que pasa**

Run: `npm test`
Expected: PASS, 7 pruebas.

- [ ] **Step 6: Commit**

```bash
git add package.json js/bloques.js test/bloques.test.js
git commit -m "Corte de la jornada en bloques de 15 minutos con cambio entre grupos"
```

---

### Task 2: Validación, ids y clave de docente

**Files:**
- Create: `api/_lib/validar.js`, `api/_lib/ids.js`, `api/_lib/auth.js`
- Test: `test/validar.test.js`, `test/ids.test.js`, `test/auth.test.js`

**Interfaces:**
- Consumes: `cortarBloques`, `CAMBIO_DEFECTO`, `aMinutos` de `js/bloques.js`
- Produces:
  - `MAX_TITULO = 80`, `MAX_GRUPO = 60`, `MAX_INTEGRANTES = 200`
  - `validarNuevaAgenda(cuerpo) → {agenda: {titulo, fecha, inicio, fin, cambio, bloques: string[]}} | {error: string}`
  - `validarReserva(cuerpo) → {reserva: {bloque, grupo, integrantes}} | {error: string}`
  - `ALFABETO`, `LARGO_ID = 6`, `generarId() → string`, `esIdValido(id) → boolean`
  - `esDocente(encabezadoAutorizacion: string | undefined, clave: string | undefined) → boolean`

- [ ] **Step 1: Pruebas que fallan**

`test/validar.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { validarNuevaAgenda, validarReserva } from '../api/_lib/validar.js';

const BUENA = { titulo: '  Taller   II ', fecha: '2026-12-03', inicio: '10:00', fin: '12:00', cambio: 2 };

test('una agenda válida sale limpia y con sus bloques', () => {
  const { agenda, error } = validarNuevaAgenda(BUENA);
  assert.equal(error, undefined);
  assert.equal(agenda.titulo, 'Taller II');
  assert.equal(agenda.cambio, 2);
  assert.equal(agenda.bloques.length, 7);
});

test('el cambio por defecto es 2 y acepta texto numérico', () => {
  const { cambio, ...sinCambio } = BUENA;
  assert.equal(validarNuevaAgenda(sinCambio).agenda.cambio, 2);
  assert.equal(validarNuevaAgenda({ ...BUENA, cambio: '0' }).agenda.cambio, 0);
});

test('rechaza agendas incompletas o inválidas', () => {
  assert.ok(validarNuevaAgenda(null).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, titulo: '   ' }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, titulo: 'x'.repeat(81) }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, fecha: '2026-02-30' }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, fecha: '3/12/2026' }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, fin: '09:00' }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, cambio: 11 }).error);
});

test('una reserva válida se recorta', () => {
  const { reserva } = validarReserva({ bloque: '10:17', grupo: ' Los Lentes ', integrantes: 'Ana,  Beto ' });
  assert.deepEqual(reserva, { bloque: '10:17', grupo: 'Los Lentes', integrantes: 'Ana, Beto' });
});

test('rechaza reservas incompletas o largas', () => {
  assert.ok(validarReserva(null).error);
  assert.ok(validarReserva({ bloque: '10:17', grupo: '', integrantes: 'Ana' }).error);
  assert.ok(validarReserva({ bloque: '10:17', grupo: 'G', integrantes: '' }).error);
  assert.ok(validarReserva({ bloque: '1017', grupo: 'G', integrantes: 'Ana' }).error);
  assert.ok(validarReserva({ bloque: '10:17', grupo: 'x'.repeat(61), integrantes: 'Ana' }).error);
  assert.ok(validarReserva({ bloque: '10:17', grupo: 'G', integrantes: 'x'.repeat(201) }).error);
});
```

`test/ids.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { generarId, esIdValido, LARGO_ID } from '../api/_lib/ids.js';

test('genera ids de 6 caracteres sin letras ambiguas', () => {
  for (let i = 0; i < 200; i++) {
    const id = generarId();
    assert.equal(id.length, LARGO_ID);
    assert.ok(esIdValido(id), id);
    assert.doesNotMatch(id, /[01oli]/);
  }
});

test('reconoce ids inválidos', () => {
  assert.equal(esIdValido('abc'), false);
  assert.equal(esIdValido('ABCDEF'), false);
  assert.equal(esIdValido('abc0ef'), false);
  assert.equal(esIdValido(undefined), false);
});
```

`test/auth.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { esDocente } from '../api/_lib/auth.js';

test('acepta solo el encabezado Bearer con la clave exacta', () => {
  assert.equal(esDocente('Bearer secreta', 'secreta'), true);
  assert.equal(esDocente('Bearer secret', 'secreta'), false);
  assert.equal(esDocente('secreta', 'secreta'), false);
  assert.equal(esDocente(undefined, 'secreta'), false);
});

test('sin clave configurada nadie es docente', () => {
  assert.equal(esDocente('Bearer ', ''), false);
  assert.equal(esDocente('Bearer x', undefined), false);
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm test`
Expected: FAIL — no se encuentran `validar.js`, `ids.js`, `auth.js`.

- [ ] **Step 3: Implementar**

`api/_lib/validar.js`:

```js
/**
 * Validación de lo que llega del cliente. El servidor no confía en el
 * navegador: todo largo, formato y rango se vuelve a revisar aquí.
 */

import { cortarBloques, aMinutos, CAMBIO_DEFECTO } from '../../js/bloques.js';

export const MAX_TITULO = 80;
export const MAX_GRUPO = 60;
export const MAX_INTEGRANTES = 200;

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

function texto(valor, max, nombre) {
  if (typeof valor !== 'string') return { error: `Falta ${nombre}` };
  const limpio = valor.trim().replace(/\s+/g, ' ');
  if (!limpio) return { error: `Falta ${nombre}` };
  if (limpio.length > max) return { error: `${nombre} admite hasta ${max} caracteres` };
  return { valor: limpio };
}

function fechaValida(valor) {
  const m = FECHA.exec(String(valor));
  if (!m) return false;
  const [anio, mes, dia] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function validarNuevaAgenda(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object') return { error: 'Faltan los datos de la agenda' };

  const titulo = texto(cuerpo.titulo, MAX_TITULO, 'el título');
  if (titulo.error) return titulo;
  if (!fechaValida(cuerpo.fecha)) return { error: 'Fecha inválida' };

  const cambio = cuerpo.cambio === undefined || cuerpo.cambio === '' ? CAMBIO_DEFECTO : Number(cuerpo.cambio);
  const corte = cortarBloques(cuerpo.inicio, cuerpo.fin, cambio);
  if (corte.error) return corte;

  return {
    agenda: {
      titulo: titulo.valor,
      fecha: cuerpo.fecha,
      inicio: cuerpo.inicio,
      fin: cuerpo.fin,
      cambio,
      bloques: corte.bloques,
    },
  };
}

export function validarReserva(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object') return { error: 'Faltan los datos de la reserva' };
  if (aMinutos(cuerpo.bloque) === null) return { error: 'Bloque inválido' };

  const grupo = texto(cuerpo.grupo, MAX_GRUPO, 'el nombre del grupo');
  if (grupo.error) return grupo;
  const integrantes = texto(cuerpo.integrantes, MAX_INTEGRANTES, 'los integrantes');
  if (integrantes.error) return integrantes;

  return { reserva: { bloque: cuerpo.bloque, grupo: grupo.valor, integrantes: integrantes.valor } };
}
```

`api/_lib/ids.js`:

```js
/**
 * Ids de agenda: van en el link del alumno, así que son cortos y sin
 * caracteres que se confundan al dictarlos o leerlos de la pizarra
 * (sin 0/o, 1/l/i). 31^6 ≈ 900 millones: chocar es improbable, y igual se
 * reintenta al crear.
 */

import { randomBytes } from 'node:crypto';

export const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';
export const LARGO_ID = 6;
const PATRON = new RegExp(`^[${ALFABETO}]{${LARGO_ID}}$`);

export function generarId() {
  let id = '';
  for (const byte of randomBytes(LARGO_ID)) id += ALFABETO[byte % ALFABETO.length];
  return id;
}

export function esIdValido(id) {
  return typeof id === 'string' && PATRON.test(id);
}
```

`api/_lib/auth.js`:

```js
/**
 * La única puerta del panel docente: una clave compartida en DOCENTE_CLAVE.
 * Se comparan los hash para que la comparación dure lo mismo sin importar
 * cuántos caracteres acierte quien prueba.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

const PREFIJO = 'Bearer ';
const hash = (texto) => createHash('sha256').update(texto).digest();

export function esDocente(encabezado, clave) {
  if (!clave) return false;
  if (typeof encabezado !== 'string' || !encabezado.startsWith(PREFIJO)) return false;
  return timingSafeEqual(hash(encabezado.slice(PREFIJO.length)), hash(clave));
}
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `npm test`
Expected: PASS, todas.

- [ ] **Step 5: Commit**

```bash
git add api/_lib/validar.js api/_lib/ids.js api/_lib/auth.js test/validar.test.js test/ids.test.js test/auth.test.js
git commit -m "Validación de agendas y reservas, ids cortos y clave de docente"
```

---

### Task 3: Almacenes (memoria y Redis) con un contrato común

**Files:**
- Create: `api/_lib/store-memoria.js`, `api/_lib/store-redis.js`
- Create: `test/contrato-store.js` (ayudante, no se corre solo), `test/redis-falso.js` (ayudante)
- Test: `test/store-memoria.test.js`, `test/store-redis.test.js`

**Interfaces:**
- Produces — ambos almacenes devuelven un objeto con estos métodos, todos `async`:
  - `crearAgenda(meta) → boolean` (false si el id ya existe)
  - `listarAgendas() → meta[]`
  - `leerAgenda(id) → meta | null`
  - `leerReservas(id) → {[bloque: string]: {grupo, integrantes, creada}}`
  - `reservar(id, bloque, datos) → boolean` (true solo para quien gana)
  - `liberar(id, bloque) → boolean`
  - `cambiarEstado(id, estado) → meta | null`
  - `borrarAgenda(id) → void`
  - `meta` = `{id, titulo, fecha, inicio, fin, cambio, bloques, estado: 'activa'|'archivada', creada}`
- `crearStoreMemoria()`; `crearStoreRedis({entorno = process.env, url?, token?, fetch?})`; `leerCredenciales(entorno, explicitas)`.
- `crearStoreRedis` lanza un `Error` cuyo mensaje empieza con `'Falta la conexión a Redis'` si no hay credenciales.

- [ ] **Step 1: Escribir el contrato** — `test/contrato-store.js`

```js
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

export function probarContrato(nombre, crear, opciones = {}) {
  test(`${nombre}: crea, lee y lista agendas`, opciones, async () => {
    const store = await crear();
    const meta = metaDePrueba();
    assert.equal(await store.crearAgenda(meta), true);
    assert.equal(await store.crearAgenda(meta), false, 'no pisa un id existente');
    assert.deepEqual(await store.leerAgenda(meta.id), meta);
    const ids = (await store.listarAgendas()).map((a) => a.id);
    assert.ok(ids.includes(meta.id));
    assert.equal(await store.leerAgenda('nohayy'), null);
    await store.borrarAgenda(meta.id);
  });

  test(`${nombre}: 20 reservas simultáneas al mismo bloque, gana una`, opciones, async () => {
    const store = await crear();
    const meta = metaDePrueba();
    await store.crearAgenda(meta);
    const intentos = Array.from({ length: 20 }, (_, i) =>
      store.reservar(meta.id, '10:00', { grupo: `G${i}`, integrantes: 'x', creada: 'ahora' }),
    );
    const resultados = await Promise.all(intentos);
    assert.equal(resultados.filter(Boolean).length, 1);
    assert.equal(Object.keys(await store.leerReservas(meta.id)).length, 1);
    await store.borrarAgenda(meta.id);
  });

  test(`${nombre}: las agendas no se mezclan`, opciones, async () => {
    const store = await crear();
    const a = metaDePrueba();
    const b = metaDePrueba();
    await store.crearAgenda(a);
    await store.crearAgenda(b);
    await store.reservar(a.id, '10:00', { grupo: 'A', integrantes: 'x', creada: 'ahora' });
    assert.deepEqual(await store.leerReservas(b.id), {});
    assert.equal(await store.reservar(b.id, '10:00', { grupo: 'B', integrantes: 'y', creada: 'ahora' }), true);
    await store.borrarAgenda(a.id);
    await store.borrarAgenda(b.id);
  });

  test(`${nombre}: libera, cambia estado y borra`, opciones, async () => {
    const store = await crear();
    const meta = metaDePrueba();
    await store.crearAgenda(meta);
    await store.reservar(meta.id, '10:17', { grupo: 'G', integrantes: 'x', creada: 'ahora' });
    assert.deepEqual(await store.leerReservas(meta.id), {
      '10:17': { grupo: 'G', integrantes: 'x', creada: 'ahora' },
    });
    assert.equal(await store.liberar(meta.id, '10:17'), true);
    assert.equal(await store.liberar(meta.id, '10:17'), false);

    const archivada = await store.cambiarEstado(meta.id, 'archivada');
    assert.equal(archivada.estado, 'archivada');
    assert.equal((await store.leerAgenda(meta.id)).estado, 'archivada');
    assert.equal(await store.cambiarEstado('nohayy', 'activa'), null);

    await store.borrarAgenda(meta.id);
    assert.equal(await store.leerAgenda(meta.id), null);
    assert.deepEqual(await store.leerReservas(meta.id), {});
    assert.ok(!(await store.listarAgendas()).some((x) => x.id === meta.id));
  });
}
```

- [ ] **Step 2: Escribir el Redis emulado** — `test/redis-falso.js`

```js
/**
 * Un Redis de juguete detrás de un `fetch` falso, con solo los comandos que
 * usa store-redis.js. Registra cada comando para poder revisar su forma
 * (por ejemplo, que ninguno fije vencimiento).
 */

export function crearRedisFalso() {
  const datos = new Map();
  const comandos = [];

  function ejecutar([cmd, ...a]) {
    switch (cmd) {
      case 'SET': {
        const [clave, valor, ...op] = a;
        const existe = datos.has(clave);
        if (op.includes('NX') && existe) return null;
        if (op.includes('XX') && !existe) return null;
        datos.set(clave, valor);
        return 'OK';
      }
      case 'GET': return datos.get(a[0]) ?? null;
      case 'MGET': return a.map((clave) => datos.get(clave) ?? null);
      case 'SADD': {
        const s = datos.get(a[0]) ?? new Set();
        datos.set(a[0], s);
        let n = 0;
        for (const m of a.slice(1)) if (!s.has(m)) { s.add(m); n++; }
        return n;
      }
      case 'SMEMBERS': return [...(datos.get(a[0]) ?? [])];
      case 'SREM': {
        const s = datos.get(a[0]);
        let n = 0;
        if (s) for (const m of a.slice(1)) if (s.delete(m)) n++;
        return n;
      }
      case 'DEL': {
        let n = 0;
        for (const clave of a) if (datos.delete(clave)) n++;
        return n;
      }
      case 'HSETNX': {
        const [clave, campo, valor] = a;
        const h = datos.get(clave) ?? new Map();
        datos.set(clave, h);
        if (h.has(campo)) return 0;
        h.set(campo, valor);
        return 1;
      }
      case 'HGETALL': {
        const h = datos.get(a[0]);
        return h ? [...h].flat() : [];
      }
      case 'HDEL': {
        const h = datos.get(a[0]);
        let n = 0;
        if (h) for (const campo of a.slice(1)) if (h.delete(campo)) n++;
        return n;
      }
      default:
        throw new Error(`Comando no emulado: ${cmd}`);
    }
  }

  async function fetchFalso(_url, opciones) {
    const partes = JSON.parse(opciones.body);
    comandos.push(partes);
    let cuerpo;
    try {
      cuerpo = { result: ejecutar(partes) };
    } catch (fallo) {
      cuerpo = { error: fallo.message };
    }
    return { ok: true, status: 200, json: async () => cuerpo };
  }

  return { fetch: fetchFalso, comandos };
}
```

- [ ] **Step 3: Pruebas que fallan**

`test/store-memoria.test.js`:

```js
import { crearStoreMemoria } from '../api/_lib/store-memoria.js';
import { probarContrato } from './contrato-store.js';

probarContrato('memoria', () => crearStoreMemoria());
```

`test/store-redis.test.js`:

```js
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
```

Run: `npm test`
Expected: FAIL — no se encuentran `store-memoria.js` ni `store-redis.js`.

- [ ] **Step 4: Implementar** — `api/_lib/store-memoria.js`

```js
/**
 * Almacén en memoria con la misma interfaz que el de Redis. Sirve para las
 * pruebas y para `npm run dev` sin credenciales. Se copia todo lo que entra y
 * sale para que nadie modifique el estado por referencia, como pasa en Redis.
 */

export function crearStoreMemoria() {
  const metas = new Map();
  const reservas = new Map();
  const copia = (x) => structuredClone(x);
  const deAgenda = (id) => {
    if (!reservas.has(id)) reservas.set(id, new Map());
    return reservas.get(id);
  };

  return {
    async crearAgenda(meta) {
      if (metas.has(meta.id)) return false;
      metas.set(meta.id, copia(meta));
      return true;
    },
    async listarAgendas() {
      return [...metas.values()].map(copia);
    },
    async leerAgenda(id) {
      return metas.has(id) ? copia(metas.get(id)) : null;
    },
    async leerReservas(id) {
      return Object.fromEntries([...(reservas.get(id) ?? [])].map(([b, d]) => [b, copia(d)]));
    },
    async reservar(id, bloque, datos) {
      const r = deAgenda(id);
      if (r.has(bloque)) return false;
      r.set(bloque, copia(datos));
      return true;
    },
    async liberar(id, bloque) {
      return reservas.get(id)?.delete(bloque) ?? false;
    },
    async cambiarEstado(id, estado) {
      const meta = metas.get(id);
      if (!meta) return null;
      meta.estado = estado;
      return copia(meta);
    },
    async borrarAgenda(id) {
      metas.delete(id);
      reservas.delete(id);
    },
  };
}
```

- [ ] **Step 5: Implementar** — `api/_lib/store-redis.js`

```js
/**
 * Almacén sobre Upstash Redis vía su API REST, sin dependencias.
 *
 *   agenda:indice          SET    ids de todas las agendas
 *   agenda:<id>:meta       STRING JSON de la agenda
 *   agenda:<id>:reservas   HASH   bloque "HH:MM" → JSON {grupo, integrantes, creada}
 *
 * Nada vence: las agendas viven hasta que el docente las borra.
 *
 * La carrera de inscripción la resuelve HSETNX: de N intentos simultáneos
 * sobre el mismo bloque, Redis deja escribir a uno solo. No hay lectura
 * previa que pueda quedar vieja.
 *
 * Credenciales: UPSTASH_REDIS_REST_URL/TOKEN (Upstash directo) o
 * KV_REST_API_URL/TOKEN (la integración del Marketplace de Vercel, que es lo
 * normal al conectar desde Storage). KV_REST_API_READ_ONLY_TOKEN no sirve:
 * la app escribe.
 */

const NOMBRES_URL = ['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL'];
const NOMBRES_TOKEN = ['UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN'];

const primero = (entorno, nombres) => nombres.map((n) => entorno[n]).find(Boolean);

export function leerCredenciales(entorno = process.env, explicitas = {}) {
  const url = explicitas.url ?? primero(entorno, NOMBRES_URL);
  const token = explicitas.token ?? primero(entorno, NOMBRES_TOKEN);
  if (!url || !token) {
    throw new Error(
      'Falta la conexión a Redis. Se buscó ' +
        `${NOMBRES_URL.join(' o ')} para la URL y ${NOMBRES_TOKEN.join(' o ')} para el token.`,
    );
  }
  return { url, token };
}

const K = {
  indice: 'agenda:indice',
  meta: (id) => `agenda:${id}:meta`,
  reservas: (id) => `agenda:${id}:reservas`,
};

export function crearStoreRedis({ entorno = process.env, fetch: pedir = globalThis.fetch, ...explicitas } = {}) {
  const { url, token } = leerCredenciales(entorno, explicitas);
  const base = url.replace(/\/+$/, '');

  async function comando(...partes) {
    const respuesta = await pedir(base, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(partes.map(String)),
    });
    if (!respuesta.ok) throw new Error(`Redis respondió ${respuesta.status}`);
    const { result, error } = await respuesta.json();
    if (error) throw new Error(`Redis: ${error}`);
    return result;
  }

  async function leerAgenda(id) {
    const crudo = await comando('GET', K.meta(id));
    return crudo ? JSON.parse(crudo) : null;
  }

  return {
    async crearAgenda(meta) {
      const r = await comando('SET', K.meta(meta.id), JSON.stringify(meta), 'NX');
      if (r !== 'OK') return false;
      await comando('SADD', K.indice, meta.id);
      return true;
    },

    async listarAgendas() {
      const ids = await comando('SMEMBERS', K.indice);
      if (!ids?.length) return [];
      const crudos = await comando('MGET', ...ids.map(K.meta));
      return crudos.filter(Boolean).map((c) => JSON.parse(c));
    },

    leerAgenda,

    async leerReservas(id) {
      const plano = (await comando('HGETALL', K.reservas(id))) ?? [];
      const salida = {};
      for (let i = 0; i < plano.length; i += 2) salida[plano[i]] = JSON.parse(plano[i + 1]);
      return salida;
    },

    async reservar(id, bloque, datos) {
      return Number(await comando('HSETNX', K.reservas(id), bloque, JSON.stringify(datos))) === 1;
    },

    async liberar(id, bloque) {
      return Number(await comando('HDEL', K.reservas(id), bloque)) === 1;
    },

    async cambiarEstado(id, estado) {
      const meta = await leerAgenda(id);
      if (!meta) return null;
      meta.estado = estado;
      await comando('SET', K.meta(id), JSON.stringify(meta), 'XX');
      return meta;
    },

    async borrarAgenda(id) {
      await comando('DEL', K.meta(id), K.reservas(id));
      await comando('SREM', K.indice, id);
    },
  };
}
```

- [ ] **Step 6: Correr y ver que pasa**

Run: `npm test`
Expected: PASS. Las 4 pruebas de "redis real" aparecen como `# SKIP sin credenciales de Redis en el entorno`.

- [ ] **Step 7: Commit**

```bash
git add api/_lib/store-memoria.js api/_lib/store-redis.js test/contrato-store.js test/redis-falso.js test/store-memoria.test.js test/store-redis.test.js
git commit -m "Almacenes en memoria y Redis: reserva atómica con HSETNX y sin vencimiento"
```

---

### Task 4: Lógica de la API

**Files:**
- Create: `api/_lib/rutas.js`
- Test: `test/rutas.test.js`

**Interfaces:**
- Consumes: Task 1 (`finDeBloque`), Task 2 (`validarNuevaAgenda`, `validarReserva`, `generarId`, `esIdValido`, `esDocente`), Task 3 (interfaz del almacén, `crearStoreMemoria` en pruebas).
- Produces:
  - `manejar({metodo, segmentos: string[], cuerpo, autorizacion}, {store, clave}) → Promise<{estado: number, cuerpo: object}>`
  - Errores: `{error: string, codigo?: 'tomado' | 'cerrada' | 'no-existe'}`
  - Resumen de agenda (listar, crear, PATCH): `{id, titulo, fecha, inicio, fin, cambio, estado, creada, total, tomados}`
  - Vista de agenda (GET uno): `{id, titulo, fecha, inicio, fin, cambio, estado, creada, bloques: [{inicio, fin, grupo|null}]}`; con clave de docente cada bloque suma `integrantes` y `reservada`.
  - Reserva creada (201): `{bloque, fin, grupo}`
  - En la URL de liberar, el bloque va sin dos puntos: `DELETE agendas/<id>/reservas/1017`.

- [ ] **Step 1: Pruebas que fallan** — `test/rutas.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { manejar } from '../api/_lib/rutas.js';
import { crearStoreMemoria } from '../api/_lib/store-memoria.js';

const CLAVE = 'secreta';
const NUEVA = { titulo: 'Taller II', fecha: '2026-12-03', inicio: '10:00', fin: '12:00', cambio: 2 };

function montar({ clave = CLAVE } = {}) {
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

test('solo el docente libera, y el bloque queda libre', async () => {
  const { pedir } = montar();
  const id = await crearAgenda(pedir);
  await reservar(pedir, id, '10:17');
  assert.equal((await pedir('DELETE', `agendas/${id}/reservas/1017`)).estado, 401);
  const r = await pedir('DELETE', `agendas/${id}/reservas/1017`, { con: CLAVE });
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
```

- [ ] **Step 2: Correr y ver que falla**

Run: `npm test`
Expected: FAIL — no se encuentra `api/_lib/rutas.js`.

- [ ] **Step 3: Implementar** — `api/_lib/rutas.js`

```js
/**
 * Lógica de la API. Agnóstica del transporte (Vercel o servidor local) y del
 * almacén (Redis o memoria), para probarla entera sin red.
 *
 *   GET    /agendas                      docente  lista con tomados/total
 *   POST   /agendas                      docente  crea
 *   GET    /agendas/<id>                 público  bloques con grupo (docente: + integrantes)
 *   PATCH  /agendas/<id>                 docente  {estado: activa|archivada}
 *   DELETE /agendas/<id>                 docente  borra agenda y reservas
 *   POST   /agendas/<id>/reservas        público  {bloque, grupo, integrantes}
 *   DELETE /agendas/<id>/reservas/<HHMM> docente  libera un bloque
 */

import { validarNuevaAgenda, validarReserva } from './validar.js';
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
  if (!meta.bloques.includes(reserva.bloque)) return fallo(400, 'Ese bloque no existe en esta agenda');

  const { bloque, grupo, integrantes } = reserva;
  const gano = await store.reservar(id, bloque, { grupo, integrantes, creada: new Date().toISOString() });
  if (!gano) return fallo(409, 'Otro grupo tomó ese bloque recién, elige otro', 'tomado');
  return ok(201, { bloque, fin: finDeBloque(bloque), grupo });
}

async function liberar(store, id, bloqueUrl) {
  if (!/^\d{4}$/.test(bloqueUrl)) return fallo(400, 'Bloque inválido');
  if (!(await store.leerAgenda(id))) return noExiste();
  const bloque = `${bloqueUrl.slice(0, 2)}:${bloqueUrl.slice(2)}`;
  return ok(200, { liberado: await store.liberar(id, bloque) });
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
    if (metodo === 'GET') return leer(store, id, esDelDocente);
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
  return liberar(store, id, bloqueUrl);
}
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `npm test`
Expected: PASS, todas.

- [ ] **Step 5: Commit**

```bash
git add api/_lib/rutas.js test/rutas.test.js
git commit -m "API de agendas: crear, listar, reservar sin choques, liberar, archivar y borrar"
```

---

### Task 5: Transporte — Vercel, servidor local y enrutado

**Files:**
- Create: `api/_lib/camino.js` (copia de `../nube-palabras/api/_lib/camino.js`)
- Create: `test/camino.test.js` (copia de `../nube-palabras/test/camino.test.js`)
- Create: `api/index.js`, `dev.js`, `vercel.json`

**Interfaces:**
- Consumes: `manejar` (Task 4), `crearStoreRedis`, `crearStoreMemoria` (Task 3), `resolverPeticion(url) → {segmentos, consulta}`.
- Produces: `npm run dev` sirve `/`, `/docente`, `/a/<id>` y `/api/*` en `http://localhost:3000`. En local `DOCENTE_CLAVE` vale `docente` si no está en el entorno.

- [ ] **Step 1: Copiar el enrutado probado en producción**

```bash
mkdir -p api/_lib test
cp ../nube-palabras/api/_lib/camino.js api/_lib/camino.js
cp ../nube-palabras/test/camino.test.js test/camino.test.js
```

Run: `npm test`
Expected: PASS, incluidas las pruebas de `camino.test.js` (usan rutas de ejemplo `sala/...`, que son genéricas para `resolverPeticion`).

- [ ] **Step 2: Entrada de Vercel** — `api/index.js`

```js
/**
 * Entrada de la API en Vercel: una sola función para todas las rutas. Solo
 * traduce HTTP ↔ `_lib/rutas.js`. Se llama `index.js` y no `[...ruta].js`
 * porque el catch-all por nombre de archivo de Vercel no resuelve más de un
 * segmento; `vercel.json` reescribe y el camino llega en `ruta`.
 */

import { manejar } from './_lib/rutas.js';
import { crearStoreRedis } from './_lib/store-redis.js';
import { resolverPeticion } from './_lib/camino.js';

let store = null;
const obtenerStore = () => (store ??= crearStoreRedis());

async function leerCuerpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  const trozos = [];
  for await (const trozo of req) trozos.push(trozo);
  if (trozos.length === 0) return null;
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return null; }
}

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host ?? 'localhost'}`);
  const { segmentos } = resolverPeticion(url);
  const cuerpo = req.method === 'GET' ? null : await leerCuerpo(req);

  let resultado;
  try {
    resultado = await manejar(
      { metodo: req.method, segmentos, cuerpo, autorizacion: req.headers.authorization },
      { store: obtenerStore(), clave: process.env.DOCENTE_CLAVE },
    );
  } catch (falla) {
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

  res.statusCode = resultado.estado;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(resultado.cuerpo));
}
```

- [ ] **Step 3: Reescrituras** — `vercel.json`

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "trailingSlash": false,
  "rewrites": [
    { "source": "/api", "destination": "/api/index" },
    { "source": "/api/:ruta*", "destination": "/api/index?ruta=:ruta*" },
    { "source": "/docente", "destination": "/docente.html" },
    { "source": "/a/:id", "destination": "/a.html" }
  ],
  "headers": [
    { "source": "/api/(.*)", "headers": [{ "key": "Cache-Control", "value": "no-store" }] }
  ]
}
```

- [ ] **Step 4: Servidor local** — `dev.js`

```js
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

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const PUERTO = Number(process.argv[2] ?? process.env.PORT ?? 3000);
const CLAVE = process.env.DOCENTE_CLAVE ?? 'docente';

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
};

async function leerCuerpo(req) {
  const trozos = [];
  for await (const trozo of req) trozos.push(trozo);
  if (trozos.length === 0) return null;
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return null; }
}

function rutaEstatica(pathname) {
  if (pathname === '/') return '/index.html';
  if (pathname === '/docente') return '/docente.html';
  if (/^\/a\/[^/]+$/.test(pathname)) return '/a.html';
  return pathname;
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PUERTO}`);
  const partes = url.pathname.split('/').filter(Boolean);

  if (partes[0] === 'api') {
    const cuerpo = req.method === 'GET' ? null : await leerCuerpo(req);
    let resultado;
    try {
      resultado = await manejar(
        { metodo: req.method, segmentos: partes.slice(1), cuerpo, autorizacion: req.headers.authorization },
        { store, clave: CLAVE },
      );
    } catch (falla) {
      console.error(falla);
      resultado = { estado: 503, cuerpo: { error: 'El servicio no está disponible' } };
    }
    res.statusCode = resultado.estado;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(resultado.cuerpo));
    return;
  }

  const destino = join(RAIZ, normalize(rutaEstatica(url.pathname)).replace(/^(\.\.[/\\])+/, ''));
  if (!destino.startsWith(RAIZ) || destino.includes(`${RAIZ}api`)) {
    res.statusCode = 404;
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
}).listen(PUERTO, () => {
  console.log(`orden-alumnos en http://localhost:${PUERTO}`);
  console.log(`almacén: ${almacen}`);
  console.log(`clave de docente: ${process.env.DOCENTE_CLAVE ? '(de DOCENTE_CLAVE)' : 'docente'}`);
});
```

- [ ] **Step 5: Probar la API de punta a punta en local**

Run (en segundo plano): `npm run dev`
Luego:

```bash
curl -s -X POST localhost:3000/api/agendas -H 'Authorization: Bearer docente' -H 'Content-Type: application/json' -d '{"titulo":"Prueba","fecha":"2026-12-03","inicio":"10:00","fin":"10:32","cambio":2}'
```

Expected: `{"id":"<6 letras>",...,"total":2,"tomados":0}`. Con ese id:

```bash
curl -s -X POST localhost:3000/api/agendas/<id>/reservas -H 'Content-Type: application/json' -d '{"bloque":"10:17","grupo":"G1","integrantes":"Ana"}'
curl -s localhost:3000/api/agendas/<id>
```

Expected: `{"bloque":"10:17","fin":"10:32","grupo":"G1"}` y luego la vista con `"grupo":"G1"` sin `integrantes`. Detener el servidor.

- [ ] **Step 6: Commit**

```bash
git add api/_lib/camino.js test/camino.test.js api/index.js dev.js vercel.json
git commit -m "Transporte: función única de Vercel, servidor local y reescrituras"
```

---

### Task 6: Base del cliente — estilos, utilidades, portada

**Files:**
- Create: `js/api.js`, `js/dom.js`, `css/estilos.css`, `index.html`
- Create: `js/qr.js` (copia de `../nube-palabras/js/qr.js`), `test/qr.test.js` (copia de `../nube-palabras/test/qr.test.js`)
- Test: `test/dom.test.js`

**Interfaces:**
- Produces:
  - `pedir(metodo, ruta, {cuerpo?, clave?}) → Promise<{estado, datos}>` — `ruta` sin `/api/` (ej. `'agendas/abc234'`); lanza si no hay red.
  - `sondear(tarea, cadaMs = 3000) → detener()` — corre `tarea` ahora y cada `cadaMs` mientras la pestaña está visible; nunca dos a la vez.
  - `leerClave()`, `guardarClave(c)`, `borrarClave()`; `leerLocal(clave)`, `guardarLocal(clave, valor)` (JSON, tolerantes a `localStorage` bloqueado).
  - `el(tag, atributos, ...hijos) → HTMLElement` (atributos `on*` son eventos; hijos `null`/`false` se saltan); `vaciar(nodo)`; `formatearFecha('2026-12-03') → 'jueves, 3 de diciembre'`.
  - `comoSvg(texto) → string` (SVG).
  - Clases CSS: `.contenedor`, `.tarjeta`, `.nota`, `.error`, `.aviso`, `.bloques`, `.bloque`, `.libre`, `.tomado`, `.mio`, `.hora`, `.grupo`, `.secundario`, `.peligro`, `.qr`, `.qr-grande`, `.fila-acciones`.

- [ ] **Step 1: Copiar el QR y su prueba**

```bash
mkdir -p js css
cp ../nube-palabras/js/qr.js js/qr.js
cp ../nube-palabras/test/qr.test.js test/qr.test.js
sed -i '' 's/Código QR para entrar a la sala/Código QR para abrir la agenda/' js/qr.js
```

Run: `npm test`
Expected: PASS, incluidas las de `qr.test.js`. Si alguna prueba de `qr.test.js` busca el texto `entrar a la sala`, actualizarla al nuevo texto.

- [ ] **Step 2: Prueba que falla** — `test/dom.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearFecha } from '../js/dom.js';

test('la fecha se muestra en castellano con día de la semana', () => {
  assert.match(formatearFecha('2026-12-03'), /^jueves,? 3 de diciembre$/);
});
```

Run: `npm test` → FAIL (no existe `js/dom.js`).

- [ ] **Step 3: Implementar** — `js/dom.js`

```js
/** Utilidades mínimas de DOM. Se construye con nodos y textContent: nada de innerHTML con datos de alumnos. */

export function el(tag, atributos = {}, ...hijos) {
  const nodo = document.createElement(tag);
  for (const [nombre, valor] of Object.entries(atributos)) {
    if (valor == null || valor === false) continue;
    if (nombre.startsWith('on')) nodo.addEventListener(nombre.slice(2), valor);
    else nodo.setAttribute(nombre, valor === true ? '' : String(valor));
  }
  for (const hijo of hijos.flat()) if (hijo != null && hijo !== false) nodo.append(hijo);
  return nodo;
}

export const vaciar = (nodo) => nodo.replaceChildren();

const FORMATO = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });

/** "2026-12-03" → "jueves, 3 de diciembre". Mediodía para que ninguna zona horaria cambie el día. */
export function formatearFecha(iso) {
  return FORMATO.format(new Date(`${iso}T12:00:00`));
}
```

Run: `npm test` → PASS.

- [ ] **Step 4: Implementar** — `js/api.js`

```js
/** Cliente de la API, sondeo y lo poco que se guarda en el navegador. */

const CLAVE_DOCENTE = 'agenda:clave';

export function leerLocal(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
}
export function guardarLocal(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento: no pasa nada */ }
}
export const leerClave = () => leerLocal(CLAVE_DOCENTE);
export const guardarClave = (clave) => guardarLocal(CLAVE_DOCENTE, clave);
export function borrarClave() {
  try { localStorage.removeItem(CLAVE_DOCENTE); } catch { /* idem */ }
}

export async function pedir(metodo, ruta, { cuerpo, clave } = {}) {
  const headers = {};
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (clave) headers.Authorization = `Bearer ${clave}`;
  const respuesta = await fetch(`/api/${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  let datos = null;
  try { datos = await respuesta.json(); } catch { /* cuerpo vacío */ }
  return { estado: respuesta.status, datos };
}

/**
 * Corre `tarea` ahora y luego cada `cadaMs`, solo con la pestaña visible:
 * un teléfono bloqueado no gasta peticiones. Al volver a la pestaña refresca
 * de inmediato. Nunca hay dos vueltas en curso a la vez.
 */
export function sondear(tarea, cadaMs = 3000) {
  let temporizador = null;
  let enCurso = false;
  let activo = true;

  async function vuelta() {
    clearTimeout(temporizador);
    if (!activo || enCurso) return;
    if (document.visibilityState === 'visible') {
      enCurso = true;
      try { await tarea(); } catch (falla) { console.warn(falla); } finally { enCurso = false; }
    }
    if (activo) temporizador = setTimeout(vuelta, cadaMs);
  }

  const alVolver = () => { if (document.visibilityState === 'visible') vuelta(); };
  document.addEventListener('visibilitychange', alVolver);
  vuelta();

  return () => {
    activo = false;
    clearTimeout(temporizador);
    document.removeEventListener('visibilitychange', alVolver);
  };
}
```

- [ ] **Step 5: Estilos** — `css/estilos.css`

```css
:root {
  --fondo: #f6f5f2;
  --superficie: #ffffff;
  --texto: #1d1d1b;
  --suave: #6b6a66;
  --borde: #dddbd5;
  --acento: #2f5d50;
  --acento-texto: #ffffff;
  --libre: #e7f1ec;
  --tomado: #efeee9;
  --mio: #fff3d6;
  --peligro: #a3362b;
  --radio: 12px;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --fondo: #161615;
    --superficie: #20201e;
    --texto: #ecebe6;
    --suave: #a3a29c;
    --borde: #363632;
    --acento: #7fb8a6;
    --acento-texto: #0f1f1a;
    --libre: #1d2d27;
    --tomado: #262624;
    --mio: #3a3020;
    --peligro: #e5786c;
    color-scheme: dark;
  }
}

* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--fondo);
  color: var(--texto);
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
.contenedor { max-width: 720px; margin: 0 auto; padding: 24px 16px 64px; }
h1 { font-size: 1.6rem; line-height: 1.2; margin: 0 0 4px; }
h2 { font-size: 1.15rem; margin: 32px 0 12px; }
.nota { color: var(--suave); margin: 4px 0; }
.error { color: var(--peligro); }
[hidden] { display: none !important; }

button, .boton {
  font: inherit;
  border: 0;
  border-radius: 999px;
  padding: 10px 18px;
  background: var(--acento);
  color: var(--acento-texto);
  cursor: pointer;
  text-decoration: none;
  display: inline-block;
}
button:disabled { opacity: .6; cursor: progress; }
button.secundario { background: transparent; color: var(--texto); border: 1px solid var(--borde); }
button.peligro { background: transparent; color: var(--peligro); border: 1px solid currentColor; }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 3px solid var(--acento); outline-offset: 2px; }

label { display: block; font-weight: 600; margin: 12px 0 4px; }
input {
  font: inherit;
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--borde);
  background: var(--superficie);
  color: var(--texto);
}
.campos { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0 12px; }

.tarjeta {
  display: block;
  background: var(--superficie);
  border: 1px solid var(--borde);
  border-radius: var(--radio);
  padding: 16px;
  margin: 0 0 12px;
  color: inherit;
  text-decoration: none;
}
a.tarjeta:hover { border-color: var(--acento); }
.tarjeta strong { display: block; font-size: 1.05rem; }
.tarjeta span { display: block; color: var(--suave); }

.aviso {
  border-radius: var(--radio);
  padding: 12px 16px;
  margin: 16px 0;
  background: var(--mio);
}

.bloques { list-style: none; padding: 0; margin: 16px 0; }
.bloque {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: var(--radio);
  margin-bottom: 8px;
  min-height: 56px;
}
.bloque.libre { background: var(--libre); }
.bloque.tomado { background: var(--tomado); }
.bloque.mio { background: var(--mio); }
.hora { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 7.5ch; }
.grupo { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.grupo small { display: block; color: var(--suave); }

.fila-acciones { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }

.qr { width: 160px; cursor: zoom-in; background: #fff; border-radius: 8px; }
.qr svg { display: block; width: 100%; height: auto; }
.qr-grande {
  position: fixed; inset: 0; width: auto; z-index: 10;
  display: grid; place-items: center; padding: 4vmin; cursor: zoom-out; border-radius: 0;
}
.qr-grande svg { width: min(90vmin, 900px); }

dialog {
  border: 1px solid var(--borde);
  border-radius: var(--radio);
  background: var(--superficie);
  color: var(--texto);
  width: min(480px, calc(100vw - 32px));
  padding: 24px;
}
dialog::backdrop { background: rgb(0 0 0 / .45); }
```

- [ ] **Step 6: Portada** — `index.html`

```html
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Agenda de presentaciones</title>
  <link rel="stylesheet" href="/css/estilos.css">
</head>
<body>
  <main class="contenedor">
    <h1>Agenda de presentaciones</h1>
    <p class="nota">Los grupos reservan un bloque de 15 minutos para presentar. Si recibiste un link de tu docente, ábrelo directamente.</p>
    <p><a class="boton" href="/docente">Entrar como docente</a></p>
  </main>
</body>
</html>
```

- [ ] **Step 7: Correr pruebas y commit**

Run: `npm test` → PASS.

```bash
git add js/api.js js/dom.js js/qr.js css/estilos.css index.html test/dom.test.js test/qr.test.js
git commit -m "Base del cliente: estilos claro y oscuro, sondeo, QR y portada"
```

---

### Task 7: Panel docente

**Files:**
- Create: `docente.html`, `js/docente.js`

**Interfaces:**
- Consumes: `pedir`, `sondear`, `leerClave`, `guardarClave`, `borrarClave` (`js/api.js`); `el`, `vaciar`, `formatearFecha` (`js/dom.js`); `cortarBloques`, `finDeBloque`, `CAMBIO_DEFECTO` (`js/bloques.js`); `comoSvg` (`js/qr.js`); API de Task 4.
- Produces: `/docente` (lista + crear) y `/docente#<id>` (detalle).

- [ ] **Step 1: Página** — `docente.html`

```html
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Panel docente · Agenda</title>
  <link rel="stylesheet" href="/css/estilos.css">
  <script type="module" src="/js/docente.js"></script>
</head>
<body>
  <main class="contenedor">

    <section id="vista-login" hidden>
      <h1>Panel docente</h1>
      <form id="form-login">
        <label for="clave">Contraseña</label>
        <input id="clave" type="password" autocomplete="current-password" required>
        <p id="error-login" class="nota error" role="alert"></p>
        <button type="submit">Entrar</button>
      </form>
    </section>

    <section id="vista-lista" hidden>
      <div class="fila-acciones" style="justify-content: space-between; align-items: baseline;">
        <h1>Tus agendas</h1>
        <button id="salir" class="secundario" type="button">Salir</button>
      </div>

      <form id="form-nueva" class="tarjeta">
        <h2 style="margin-top:0">Nueva agenda</h2>
        <label for="titulo">Título</label>
        <input id="titulo" name="titulo" maxlength="80" required placeholder="Presentaciones Taller II">
        <div class="campos">
          <div><label for="fecha">Fecha</label><input id="fecha" name="fecha" type="date" required></div>
          <div><label for="inicio">Desde</label><input id="inicio" name="inicio" type="time" step="60" required></div>
          <div><label for="fin">Hasta</label><input id="fin" name="fin" type="time" step="60" required></div>
          <div><label for="cambio">Cambio entre grupos (min)</label><input id="cambio" name="cambio" type="number" min="0" max="10" step="1" value="2" required></div>
        </div>
        <p id="vista-previa" class="nota" aria-live="polite"></p>
        <ol id="previa-bloques" class="nota"></ol>
        <button type="submit">Crear agenda</button>
      </form>

      <h2>Activas</h2>
      <div id="agendas-activas"></div>
      <details>
        <summary>Archivadas (<span id="conteo-archivadas">0</span>)</summary>
        <div id="agendas-archivadas"></div>
      </details>
    </section>

    <section id="vista-detalle" hidden>
      <p><a href="#">← Todas las agendas</a></p>
      <h1 id="detalle-titulo"></h1>
      <p id="detalle-sub" class="nota"></p>

      <div class="fila-acciones" style="align-items:center">
        <div id="qr" class="qr" role="button" tabindex="0" title="Ampliar el QR"></div>
        <div>
          <p class="nota">Link para los alumnos</p>
          <p><a id="link-alumno" target="_blank" rel="noopener"></a></p>
        </div>
      </div>

      <ol id="detalle-bloques" class="bloques"></ol>

      <div class="fila-acciones">
        <button id="copiar" type="button">Copiar lista</button>
        <button id="archivar" class="secundario" type="button"></button>
        <button id="borrar" class="peligro" type="button">Borrar agenda</button>
      </div>
      <p id="aviso-detalle" class="nota" aria-live="polite"></p>
    </section>

  </main>
</body>
</html>
```

- [ ] **Step 2: Lógica** — `js/docente.js`

```js
import { pedir, sondear, leerClave, guardarClave, borrarClave } from './api.js';
import { el, vaciar, formatearFecha } from './dom.js';
import { cortarBloques, finDeBloque, CAMBIO_DEFECTO } from './bloques.js';
import { comoSvg } from './qr.js';

const $ = (selector) => document.querySelector(selector);
const linkAlumno = (id) => `${location.origin}/a/${id}`;

let clave = leerClave();
let agenda = null;
let detener = null;

function mostrar(vista) {
  for (const nombre of ['login', 'lista', 'detalle']) $(`#vista-${nombre}`).hidden = nombre !== vista;
}

/** Toda llamada de docente pasa por aquí: un 401 devuelve al login. */
async function api(metodo, ruta, cuerpo) {
  const r = await pedir(metodo, ruta, { cuerpo, clave });
  if (r.estado === 401) {
    borrarClave();
    clave = null;
    enrutar();
  }
  return r;
}

// --- Login ----------------------------------------------------------------

$('#form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const intento = $('#clave').value;
  const r = await pedir('GET', 'agendas', { clave: intento });
  if (r.estado === 200) {
    clave = intento;
    guardarClave(clave);
    $('#clave').value = '';
    $('#error-login').textContent = '';
    enrutar();
  } else {
    $('#error-login').textContent = r.datos?.error ?? 'No se pudo entrar';
  }
});

$('#salir').addEventListener('click', () => {
  borrarClave();
  clave = null;
  enrutar();
});

// --- Lista y creación -----------------------------------------------------

function tarjetaAgenda(a) {
  return el('a', { class: 'tarjeta', href: `#${a.id}` },
    el('strong', {}, a.titulo),
    el('span', {}, `${formatearFecha(a.fecha)} · ${a.inicio}–${a.fin}`),
    el('span', {}, `${a.tomados} de ${a.total} bloques tomados`),
  );
}

function pintarAgendas(contenedor, agendas, textoVacio) {
  vaciar(contenedor);
  if (agendas.length === 0) contenedor.append(el('p', { class: 'nota' }, textoVacio));
  else contenedor.append(...agendas.map(tarjetaAgenda));
}

async function cargarLista() {
  const r = await api('GET', 'agendas');
  if (r.estado !== 200) return;
  const activas = r.datos.agendas.filter((a) => a.estado === 'activa');
  const archivadas = r.datos.agendas.filter((a) => a.estado === 'archivada');
  pintarAgendas($('#agendas-activas'), activas, 'Aún no tienes agendas activas. Crea la primera arriba.');
  pintarAgendas($('#agendas-archivadas'), archivadas, 'Ninguna archivada.');
  $('#conteo-archivadas').textContent = archivadas.length;
}

const formNueva = $('#form-nueva');

function vistaPrevia() {
  const datos = Object.fromEntries(new FormData(formNueva));
  const texto = $('#vista-previa');
  const lista = $('#previa-bloques');
  vaciar(lista);
  texto.classList.remove('error');
  if (!datos.inicio || !datos.fin) {
    texto.textContent = '';
    return;
  }
  const corte = cortarBloques(datos.inicio, datos.fin, Number(datos.cambio));
  if (corte.error) {
    texto.textContent = corte.error;
    texto.classList.add('error');
    return;
  }
  texto.textContent =
    `${corte.bloques.length} bloques · el último termina a las ${corte.terminaUltimo}` +
    (corte.sobra ? ` (sobran ${corte.sobra} min antes de las ${datos.fin})` : '');
  lista.append(...corte.bloques.map((h) => el('li', {}, `${h}–${finDeBloque(h)}`)));
}

formNueva.addEventListener('input', vistaPrevia);

formNueva.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const datos = Object.fromEntries(new FormData(formNueva));
  const boton = formNueva.querySelector('[type=submit]');
  boton.disabled = true;
  try {
    const r = await api('POST', 'agendas', { ...datos, cambio: Number(datos.cambio) });
    if (r.estado === 201) {
      formNueva.reset();
      formNueva.cambio.value = CAMBIO_DEFECTO;
      vistaPrevia();
      location.hash = r.datos.id;
    } else if (r.estado !== 401) {
      $('#vista-previa').textContent = r.datos?.error ?? 'No se pudo crear la agenda';
      $('#vista-previa').classList.add('error');
    }
  } finally {
    boton.disabled = false;
  }
});

// --- Detalle --------------------------------------------------------------

function filaBloque(b) {
  if (!b.grupo) {
    return el('li', { class: 'bloque libre' },
      el('span', { class: 'hora' }, `${b.inicio}–${b.fin}`),
      el('span', { class: 'grupo nota' }, 'Libre'),
    );
  }
  return el('li', { class: 'bloque tomado' },
    el('span', { class: 'hora' }, `${b.inicio}–${b.fin}`),
    el('span', { class: 'grupo' }, el('strong', {}, b.grupo), el('small', {}, b.integrantes ?? '')),
    el('button', { class: 'secundario', type: 'button', onclick: () => liberar(b) }, 'Liberar'),
  );
}

function pintarDetalle() {
  const a = agenda;
  document.title = `${a.titulo} · Panel docente`;
  $('#detalle-titulo').textContent = a.titulo;
  $('#detalle-sub').textContent =
    `${formatearFecha(a.fecha)} · ${a.inicio}–${a.fin} · ${a.cambio} min de cambio` +
    (a.estado === 'archivada' ? ' · Archivada: inscripciones cerradas' : '');
  $('#archivar').textContent = a.estado === 'activa' ? 'Archivar (cerrar inscripciones)' : 'Reactivar inscripciones';
  const lista = $('#detalle-bloques');
  vaciar(lista);
  lista.append(...a.bloques.map(filaBloque));
}

async function cargarDetalle(id) {
  const r = await api('GET', `agendas/${id}`);
  if (r.estado === 404) {
    agenda = null;
    $('#detalle-titulo').textContent = 'Esta agenda no existe';
    $('#detalle-sub').textContent = '';
    vaciar($('#detalle-bloques'));
    return;
  }
  if (r.estado !== 200) return;
  agenda = r.datos;
  pintarDetalle();
}

async function liberar(b) {
  if (!confirm(`¿Liberar el bloque ${b.inicio}–${b.fin} de "${b.grupo}"?`)) return;
  await api('DELETE', `agendas/${agenda.id}/reservas/${b.inicio.replace(':', '')}`);
  await cargarDetalle(agenda.id);
}

function textoLista(a) {
  const lineas = [`${a.titulo} — ${formatearFecha(a.fecha)}`, ''];
  for (const b of a.bloques) {
    lineas.push(b.grupo ? `${b.inicio}–${b.fin} · ${b.grupo} · ${b.integrantes ?? ''}` : `${b.inicio}–${b.fin} · (libre)`);
  }
  return lineas.join('\n');
}

$('#copiar').addEventListener('click', async () => {
  if (!agenda) return;
  const texto = textoLista(agenda);
  try {
    await navigator.clipboard.writeText(texto);
    $('#aviso-detalle').textContent = 'Lista copiada.';
  } catch {
    prompt('Copia la lista:', texto);
  }
});

$('#archivar').addEventListener('click', async () => {
  if (!agenda) return;
  const estado = agenda.estado === 'activa' ? 'archivada' : 'activa';
  await api('PATCH', `agendas/${agenda.id}`, { estado });
  await cargarDetalle(agenda.id);
});

$('#borrar').addEventListener('click', async () => {
  if (!agenda) return;
  const escrito = prompt(`Esto borra la agenda y todas sus reservas, sin vuelta atrás.\nPara confirmar, escribe el título:\n\n${agenda.titulo}`);
  if (escrito === null) return;
  if (escrito.trim() !== agenda.titulo) {
    alert('El título no coincide. No se borró nada.');
    return;
  }
  const r = await api('DELETE', `agendas/${agenda.id}`);
  if (r.estado === 200) location.hash = '';
});

function alternarQr() {
  $('#qr').classList.toggle('qr-grande');
}
$('#qr').addEventListener('click', alternarQr);
$('#qr').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ' || (e.key === 'Escape' && $('#qr').classList.contains('qr-grande'))) {
    e.preventDefault();
    alternarQr();
  }
});

// --- Enrutado por hash ----------------------------------------------------

function enrutar() {
  detener?.();
  detener = null;
  if (!clave) {
    mostrar('login');
    return;
  }
  const id = location.hash.slice(1);
  if (id) {
    mostrar('detalle');
    agenda = null;
    $('#aviso-detalle').textContent = '';
    $('#qr').classList.remove('qr-grande');
    $('#qr').innerHTML = comoSvg(linkAlumno(id)); // SVG generado aquí, sin datos de alumnos
    $('#link-alumno').href = linkAlumno(id);
    $('#link-alumno').textContent = linkAlumno(id);
    detener = sondear(() => cargarDetalle(id), 3000);
  } else {
    mostrar('lista');
    document.title = 'Panel docente · Agenda';
    vistaPrevia();
    detener = sondear(cargarLista, 10000);
  }
}

window.addEventListener('hashchange', enrutar);
enrutar();
```

- [ ] **Step 3: Verificar en el navegador**

Run (en segundo plano): `npm run dev`. Abrir `http://localhost:3000/docente`:
1. Con clave `otra` → mensaje "Contraseña de docente incorrecta". Con `docente` → lista vacía.
2. Llenar: título, fecha, 10:00–12:00, cambio 2 → la vista previa dice "7 bloques · el último termina a las 11:57 (sobran 3 min antes de las 12:00)" y lista 10:00–10:15 … 11:42–11:57. Cambio 0 → "8 bloques". Fin 09:00 → error en rojo.
3. Crear → pasa al detalle con QR y link; tocar el QR lo amplía y vuelve.
4. Volver a la lista → la agenda aparece "0 de 7 bloques tomados". Crear una segunda agenda → ambas listadas por fecha.
5. Archivar → aparece en "Archivadas"; Reactivar la devuelve.
6. Recargar la página → sigue dentro (clave recordada). "Salir" → vuelve al login.

- [ ] **Step 4: Commit**

```bash
git add docente.html js/docente.js
git commit -m "Panel docente: varias agendas, vista previa de bloques, QR, liberar, archivar y borrar"
```

---

### Task 8: Reserva del alumno

**Files:**
- Create: `a.html`, `js/alumno.js`

**Interfaces:**
- Consumes: `pedir`, `sondear`, `leerLocal`, `guardarLocal` (`js/api.js`); `el`, `vaciar`, `formatearFecha` (`js/dom.js`); `GET agendas/<id>` y `POST agendas/<id>/reservas` (Task 4).
- Produces: `/a/<id>`. Recuerda la reserva en `localStorage` bajo `agenda:reserva:<id>` = `{bloque, grupo}`.

- [ ] **Step 1: Página** — `a.html`

```html
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Agenda de presentaciones</title>
  <link rel="stylesheet" href="/css/estilos.css">
  <script type="module" src="/js/alumno.js"></script>
</head>
<body>
  <main class="contenedor">
    <h1 id="titulo">Cargando…</h1>
    <p id="subtitulo" class="nota"></p>

    <p id="aviso-red" class="aviso" role="status" hidden>Sin conexión, reintentando…</p>
    <p id="aviso-cerrada" class="aviso" hidden>Las inscripciones están cerradas.</p>
    <p id="aviso-tomado" class="aviso" role="alert" hidden></p>
    <p id="confirmacion" class="aviso" role="status" hidden></p>

    <ol id="bloques" class="bloques"></ol>
  </main>

  <dialog id="dialogo">
    <form id="form-reserva">
      <h2 style="margin-top:0">Reservar <span id="dialogo-hora"></span></h2>
      <label for="grupo">Nombre del grupo</label>
      <input id="grupo" name="grupo" maxlength="60" required autocomplete="off">
      <label for="integrantes">Integrantes</label>
      <input id="integrantes" name="integrantes" maxlength="200" required autocomplete="off" placeholder="Ana Pérez, Beto Soto…">
      <p id="error-reserva" class="nota error" role="alert"></p>
      <div class="fila-acciones">
        <button type="submit">Reservar</button>
        <button id="cancelar" class="secundario" type="button">Cancelar</button>
      </div>
    </form>
  </dialog>
</body>
</html>
```

- [ ] **Step 2: Lógica** — `js/alumno.js`

```js
import { pedir, sondear, leerLocal, guardarLocal } from './api.js';
import { el, vaciar, formatearFecha } from './dom.js';

const $ = (selector) => document.querySelector(selector);
const id = location.pathname.split('/').filter(Boolean)[1] ?? '';
const CLAVE_MIA = `agenda:reserva:${id}`;

let agenda = null;
let elegido = null;

function esMia(b) {
  const mia = leerLocal(CLAVE_MIA);
  return Boolean(mia && b.grupo && mia.bloque === b.inicio && mia.grupo === b.grupo);
}

function filaBloque(b, cerrada) {
  const hora = el('span', { class: 'hora' }, `${b.inicio}–${b.fin}`);
  if (b.grupo) {
    const mia = esMia(b);
    return el('li', { class: mia ? 'bloque tomado mio' : 'bloque tomado' },
      hora,
      el('span', { class: 'grupo' }, b.grupo, mia ? el('small', {}, 'Tu grupo') : null),
    );
  }
  return el('li', { class: 'bloque libre' },
    hora,
    cerrada
      ? el('span', { class: 'grupo nota' }, 'Libre')
      : el('span', { class: 'grupo' }, el('button', { type: 'button', onclick: () => abrir(b) }, 'Reservar')),
  );
}

function pintar() {
  document.title = `${agenda.titulo} · Agenda`;
  $('#titulo').textContent = agenda.titulo;
  $('#subtitulo').textContent = `${formatearFecha(agenda.fecha)} · bloques de 15 minutos`;
  const cerrada = agenda.estado !== 'activa';
  $('#aviso-cerrada').hidden = !cerrada;
  const lista = $('#bloques');
  vaciar(lista);
  lista.append(...agenda.bloques.map((b) => filaBloque(b, cerrada)));
}

async function cargar() {
  let r;
  try {
    r = await pedir('GET', `agendas/${id}`);
  } catch {
    $('#aviso-red').hidden = false;
    return;
  }
  $('#aviso-red').hidden = r.estado < 500;
  if (r.estado === 404) {
    $('#titulo').textContent = 'Esta agenda no existe';
    $('#subtitulo').textContent = 'Revisa el link que te compartió tu docente.';
    vaciar($('#bloques'));
    return;
  }
  if (r.estado !== 200) return;
  agenda = r.datos;
  pintar();
}

// --- Reserva --------------------------------------------------------------

const dialogo = $('#dialogo');
const form = $('#form-reserva');

function abrir(b) {
  elegido = b;
  $('#dialogo-hora').textContent = `${b.inicio}–${b.fin}`;
  $('#error-reserva').textContent = '';
  $('#aviso-tomado').hidden = true;
  dialogo.showModal();
  form.grupo.focus();
}

$('#cancelar').addEventListener('click', () => dialogo.close());

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const boton = form.querySelector('[type=submit]');
  boton.disabled = true;
  try {
    const datos = Object.fromEntries(new FormData(form));
    const r = await pedir('POST', `agendas/${id}/reservas`, { cuerpo: { bloque: elegido.inicio, ...datos } });
    if (r.estado === 201) {
      guardarLocal(CLAVE_MIA, { bloque: r.datos.bloque, grupo: r.datos.grupo });
      form.reset();
      dialogo.close();
      $('#confirmacion').textContent = `Listo: "${r.datos.grupo}" quedó en el bloque ${r.datos.bloque}–${r.datos.fin}.`;
      $('#confirmacion').hidden = false;
    } else if (r.datos?.codigo === 'tomado' || r.datos?.codigo === 'cerrada') {
      // El formulario no se borra: lo escrito sirve para el próximo bloque.
      dialogo.close();
      $('#aviso-tomado').textContent = r.datos.error;
      $('#aviso-tomado').hidden = false;
    } else {
      $('#error-reserva').textContent = r.datos?.error ?? 'No se pudo reservar';
    }
  } catch {
    $('#error-reserva').textContent = 'Sin conexión. Intenta de nuevo.';
  } finally {
    boton.disabled = false;
    await cargar();
  }
});

sondear(cargar, 3000);
```

- [ ] **Step 3: Verificar en el navegador**

Con `npm run dev` corriendo y una agenda creada en el panel (Task 7):
1. Abrir el link del alumno en una ventana normal y otra privada → ambas muestran los bloques libres.
2. En la ventana A abrir el bloque 10:17 y escribir los datos, sin enviar. En la B reservar 10:17 → B ve "Listo…" y el bloque como "Tu grupo".
3. Enviar en A → aviso "Otro grupo tomó ese bloque recién, elige otro", el bloque aparece tomado y al abrir otro bloque el formulario conserva lo escrito.
4. En A, sin recargar, a los ≤ 3 s se ve todo lo que B reserva.
5. En el panel, la agenda muestra integrantes; el link público no (revisar con `curl localhost:3000/api/agendas/<id>`).
6. Liberar 10:17 en el panel → en A aparece libre en ≤ 3 s.
7. Archivar en el panel → en A aparece "Las inscripciones están cerradas" y desaparecen los botones.
8. Link con id inexistente (`/a/zzzzzz`) → "Esta agenda no existe".
9. Vista móvil (375 px) sin desplazamiento horizontal, en modo claro y oscuro.

- [ ] **Step 4: Commit**

```bash
git add a.html js/alumno.js
git commit -m "Reserva del alumno: lista en vivo, aviso de bloque tomado y reserva recordada"
```

---

### Task 9: Documentación y despliegue

**Files:**
- Create: `README.md`
- Modify: `../README.md` (tabla de proyectos de la colección)

- [ ] **Step 1: README del proyecto** — `README.md`

````markdown
# orden-alumnos — agenda de presentaciones

Los grupos de un curso reservan, desde el teléfono, un bloque de 15 minutos para
presentar dentro del horario que define el docente. Dos grupos nunca quedan en
el mismo bloque, aunque se inscriban a la vez. Sin cuentas para los alumnos.

- **Docente** (`/docente`, con contraseña): crea varias agendas (fecha, horario,
  minutos de cambio entre grupos), comparte el link o QR de cada una, ve las
  reservas en vivo, libera bloques, copia la lista final, archiva y borra.
- **Alumnos** (`/a/<id>`): ven los bloques libres y tomados, y reservan con el
  nombre del grupo y sus integrantes.

Las agendas no vencen: viven en Redis hasta que el docente las borra.

## Desarrollo

```bash
npm test        # pruebas, sin red
npm run dev     # http://localhost:3000 — clave de docente: "docente"
```

Sin credenciales de Redis usa memoria (se pierde al cerrar). Con
`UPSTASH_REDIS_REST_URL`/`TOKEN` o `KV_REST_API_URL`/`TOKEN` en el entorno usa
Redis, y `npm test` corre además el contrato del almacén contra Redis real.

## Despliegue (Vercel)

1. Nuevo proyecto desde este repositorio, rama `main`, **Root Directory: `orden_alumnos`**.
2. Storage → conectar una base Upstash Redis (puede ser la misma de
   `nube-palabras`: aquí todas las claves empiezan con `agenda:`).
3. Variables de entorno → `DOCENTE_CLAVE` con una contraseña larga.
4. Desplegar y abrir `/docente`.

## Diseño

Spec: `docs/superpowers/specs/2026-11-29-agenda-presentaciones-design.md`.
````

- [ ] **Step 2: Fila en el README de la colección** — `../README.md`

Agregar debajo de la fila de `nube-palabras/`:

```markdown
| [`orden_alumnos/`](orden_alumnos/) | Agenda de presentaciones: los grupos reservan un bloque de 15 minutos (con minutos de cambio) desde el teléfono, sin choques. Varias agendas persistentes, panel docente con contraseña. | 🛠️ en desarrollo |
```

- [ ] **Step 3: Pruebas completas**

Run: `npm test`
Expected: PASS en todo; solo aparecen como SKIP las de "redis real".

- [ ] **Step 4: Commit**

```bash
git add README.md ../README.md
git commit -m "README de la agenda y fila en la colección"
```

- [ ] **Step 5: Despliegue (lo hace Juan; el agente prepara y verifica)**

Juan crea el proyecto en Vercel, conecta Upstash y pone `DOCENTE_CLAVE` según el README (pasos 1–3). Con la URL publicada, verificación manual:
1. `/docente` → entrar, crear una agenda real.
2. Desde **dos teléfonos**, reservar el mismo bloque a la vez → uno queda, el otro ve el aviso.
3. Liberar desde el panel → se ve libre en los teléfonos.
4. Archivar → los teléfonos muestran "inscripciones cerradas".
5. Volver al día siguiente → la agenda y sus reservas siguen ahí.

Al pasar todo, cambiar el estado en `../README.md` a `✅ [en producción](<url>)` y hacer commit.
