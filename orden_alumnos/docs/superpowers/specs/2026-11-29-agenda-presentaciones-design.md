# Agenda de presentaciones — diseño

Fecha: 2026-11-29 · Estado: aprobado en conversación, pendiente de revisión escrita

## Propósito

Que los grupos de un curso reserven, desde el teléfono, un bloque de 15 minutos
para su presentación, dentro de un horario que define el docente. El objetivo es
uno solo: **ordenar los horarios de presentación sin que dos grupos queden en el
mismo bloque**, aunque se inscriban al mismo tiempo.

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Quién reserva | **Un grupo por bloque.** Un integrante reserva a nombre del grupo. |
| Cambios | **Solo el docente libera** un bloque. Los alumnos no editan ni borran. |
| Creación | El docente crea cada agenda y comparte su link/QR. |
| Persistencia | Las agendas **no expiran**. Viven hasta que el docente las borra. |
| Varias agendas | El docente mantiene **varias agendas a la vez**, cada una con su link independiente. |
| Cuentas | Ninguna para alumnos. El docente entra con **una contraseña** (variable de entorno). |
| Cambio entre grupos | **2 minutos por defecto** entre un bloque y el siguiente, ajustable de 0 a 10 al crear la agenda. |
| Un bloque por grupo | El servidor rechaza un nombre de grupo que ya tiene bloque en la agenda (sin distinguir mayúsculas, tildes, espacios ni signos), y el celular que ya reservó no ofrece más bloques. Se puede esquivar cambiando el nombre desde otro celular: el docente lo ve y libera. (Ajuste 2026-12-01) |

## Fuera de alcance (YAGNI)

- Varias jornadas dentro de una misma agenda: se crea una agenda por jornada.
- Duración de bloque distinta de 15 minutos. Pausas largas (recreo) a mitad de
  jornada: se crean dos agendas.
- Impedir de forma absoluta que un grupo tome dos bloques (con otro nombre y otro celular): requeriría cuentas o códigos por grupo.
- Que el alumno cambie o cancele su propia reserva.
- Notificaciones, correos, exportar a planilla (sí hay "copiar lista" como texto).
- Tiempo real por WebSocket: se usa sondeo.

## Enfoque

Mismo stack y criterio que `nube-palabras/`: HTML + JS sin dependencias,
funciones de Vercel, Redis de Upstash hablado por HTTP con `fetch`. Se reutilizan
las lecciones ya documentadas allí:

- **Una sola función de API** (`api/index.js`) con reescritura en `vercel.json`
  que pasa el camino en el parámetro `ruta`. El catch-all por nombre de archivo
  de Vercel falla con más de un segmento.
- **Store intercambiable**: `store-memoria.js` para pruebas y servidor local,
  `store-redis.js` en producción, misma interfaz.
- Aceptar tanto `UPSTASH_REDIS_REST_*` como las variables `KV_REST_API_*` que
  crea la integración de Vercel.
- `Cache-Control: no-store` en `/api/*`.

Es un **proyecto de Vercel propio** (Root Directory `orden_alumnos`), con su
propia base Redis o compartiendo la de `nube-palabras` con prefijo de claves
`agenda:` para no chocar.

## Pantallas

### 1. Panel docente — `/docente`

- Pide la contraseña una vez. Se guarda en `localStorage` y se envía en el
  encabezado `Authorization: Bearer <clave>` en cada llamada de docente.
- Lista las agendas **activas** (y, plegadas, las archivadas), ordenadas por
  fecha: título, fecha, horario, `tomados / total`, link del alumno.
- Botón **Nueva agenda**: título, fecha, hora de inicio, hora de fin y
  **minutos de cambio entre grupos** (por defecto 2, de 0 a 10).
  - Corte: cada bloque dura 15 min y el siguiente empieza `cambio` minutos
    después de que termina el anterior. Con 2 min: 10:00–10:15, 10:17–10:32,
    10:34–10:49… No hay cambio después del último bloque.
  - Se crean tantos bloques como caben completos antes de la hora de fin. Si
    sobra tiempo, se avisa en la vista previa ("10:00–12:00 con 2 min de cambio
    → 7 bloques, el último termina a las 11:57").
  - El formulario muestra esa **vista previa** de los bloques antes de crear.
  - Validación: fin > inicio, cabe al menos un bloque, máximo 40 bloques.
- Al entrar a una agenda (`/docente#<id>`):
  - Lista de bloques en vivo (sondeo cada 3 s), con grupo e integrantes.
  - **Liberar** en cada bloque tomado, con confirmación.
  - **Copiar lista**: texto plano listo para pegar (hora · grupo · integrantes).
  - **QR grande** y link del alumno, para proyectar.
  - **Archivar** (deja de aceptar reservas; se sigue viendo) / **Reactivar**.
  - **Borrar** con confirmación escrita (escribir el título). Es la única forma
    de que desaparezcan los datos.

### 2. Reserva del alumno — `/a/<id>`

- Encabezado: título y fecha de la agenda.
- Lista de bloques `10:00–10:15`, `10:17–10:32`…: libres (botón) y tomados (con el nombre del
  grupo, para que el curso vea el orden).
- Al tocar uno libre: formulario con **nombre del grupo** (obligatorio, ≤ 60
  caracteres) e **integrantes** (obligatorio, ≤ 200 caracteres, texto libre).
- Resultados posibles:
  - Éxito → "Quedaron en el bloque 10:15–10:30". El navegador recuerda la
    reserva (`localStorage`) y la marca como "tu grupo" en la lista.
  - Bloque tomado un instante antes → aviso "Otro grupo tomó ese bloque recién,
    elige otro", la lista se refresca y el formulario conserva lo escrito.
  - Agenda archivada → "Las inscripciones están cerradas", lista solo lectura.
- La lista se refresca cada 4 s con la agenda abierta (cada 20 s si está cerrada) mientras la pestaña está visible
  (`visibilitychange`), para no gastar peticiones con el teléfono bloqueado.

### 3. Inicio — `/`

Página mínima que explica qué es y enlaza a `/docente`. Los alumnos nunca pasan
por aquí: llegan por su link.

## Datos (Redis)

Prefijo `agenda:` en todas las claves. Sin TTL en ninguna.

| Clave | Tipo | Contenido |
|---|---|---|
| `agenda:indice` | SET | ids de todas las agendas |
| `agenda:<id>:meta` | STRING (JSON) | `{id, titulo, fecha, inicio, fin, cambio, bloques: ["10:00", "10:17", …], estado: "activa"\|"archivada", creada}` |
| `agenda:<id>:reservas` | HASH | campo = hora de inicio del bloque (`"10:15"`), valor = JSON `{grupo, integrantes, creada, clave}` |
| `agenda:<id>:grupos` | HASH | campo = clave normalizada del grupo, valor = bloque. Lo escribe el script `reservar` en el mismo paso que la reserva, solo si el bloque quedó tomado; lo borra el script `liberar`. Una entrada que apunta a un bloque sin reserva (datos de antes de la ronda 2) se ignora y se sobrescribe. |

- `id`: 6 caracteres aleatorios de un alfabeto sin ambiguos (sin `0 O 1 l I`).
  Se reintenta si choca.
- Fechas y horas se guardan como texto local (`"2026-12-03"`, `"10:15"`), sin
  conversión de zona horaria: es la hora de la sala de clases.
- **Atomicidad**: cada escritura es un solo `EVAL` de un script Lua
  (`api/_lib/scripts-redis.js`) que Redis ejecuta entero. Reservar comprueba en
  el mismo paso que la agenda exista y esté abierta, que el nombre del grupo no
  tenga bloque y que el bloque esté libre, y recién entonces escribe reserva y
  nombre. De N intentos simultáneos sobre el mismo bloque gana uno, y nada queda
  a medias si se corta la red. (Ronda 2, 2026-12-01)
- Liberar recibe el grupo que el docente vio y borra reserva y nombre solo si el
  bloque sigue siendo de ese grupo; si no, responde `409 cambio`. Crear agenda
  (`SET NX` + índice) y borrarla (sus tres claves + índice) también son un solo script.

## API

Todo bajo `/api`, JSON. Las rutas de docente exigen `Authorization: Bearer
<DOCENTE_CLAVE>`; comparación en tiempo constante; sin clave o clave errónea → 401.

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /api/agendas` | docente | Lista agendas con `tomados/total`. |
| `POST /api/agendas` | docente | Crea agenda `{titulo, fecha, inicio, fin, cambio}` → `{id, …}`. |
| `GET /api/agendas/<id>` | público | Meta + bloques con su reserva. **Para el público, sin `integrantes`**: solo `grupo`. Con clave de docente, completo. |
| `POST /api/agendas/<id>/reservas` | público | `{bloque, grupo, integrantes}` → 201, o 409 `tomado`, 409 `cerrada`, 404, 400. |
| `DELETE /api/agendas/<id>/reservas/<bloque>` | docente | Cuerpo `{grupo}`. Libera el bloque (`<bloque>` va como `1015`) si sigue siendo de ese grupo; si no, 409 `cambio`. |
| `PATCH /api/agendas/<id>` | docente | Algunos de `{titulo, fecha, estado: "activa"\|"archivada"}`. El horario no se edita: movería los lugares reservados; cualquier otro campo da 400. |
| `DELETE /api/agendas/<id>` | docente | Borra la agenda y sus reservas. |

Validaciones del servidor (no se confía en el cliente): el bloque existe en la
agenda, la agenda está activa, textos recortados, no vacíos y dentro del largo
máximo.

## Módulos

```
orden_alumnos/
  index.html, docente.html, a.html     páginas
  css/estilos.css
  js/docente.js, js/alumno.js, js/api.js   cliente (api.js: fetch + sondeo)
  api/index.js                         función única de Vercel
  api/_lib/camino.js                   resolución de ruta (igual que nube-palabras)
  api/_lib/rutas.js                    handlers, reciben (peticion, store)
  api/_lib/bloques.js                  puro: cortar rango en bloques de 15 min + cambio
                                       (lo usa también el cliente para la vista previa)
  api/_lib/validar.js                  puro: validación de entradas
  api/_lib/auth.js                     comparación de clave en tiempo constante
  api/_lib/store-memoria.js            store en memoria (pruebas, local)
  api/_lib/store-redis.js              store Upstash por fetch
  dev.js                               servidor local sin dependencias
  test/                                node --test
  vercel.json, package.json, README.md
```

Interfaz del store (la misma en memoria y Redis):
`crearAgenda(meta)`, `listarAgendas()`, `leerAgenda(id)`, `leerReservas(id)`,
`reservar(id, bloque, datos) → {ok: true} | {ok: false, motivo: 'tomado'|'cerrada'|'no-existe'} | {ok: false, motivo: 'repetido', bloque}`,
`liberar(id, bloque, clave) → 'liberado'|'libre'|'distinto'`,
`actualizarAgenda(id, cambios) → meta | null` (en Redis: lee y escribe con un script que solo escribe si la agenda no cambió entremedio; si cambió, vuelve a leer), `borrarAgenda(id)`.

## Errores

- Red caída en el alumno: aviso discreto "Sin conexión, reintentando" y el
  sondeo sigue; el formulario no se pierde.
- Redis sin configurar en producción: la API responde 500 con mensaje claro
  ("Falta configurar Redis") en vez de caer en el store de memoria en silencio.
- Link de agenda inexistente o borrada: "Esta agenda no existe", sin detalles.

## Pruebas (`node --test`)

1. **Carrera**: 20 `reservar` simultáneos al mismo bloque → exactamente 1 éxito
   y 19 `tomado`. Contra el store de memoria, el Redis emulado y, solo con
   `REDIS_PRUEBAS=1`, contra Redis real.
2. **Bloques**: 10:00–12:00 con cambio 0 → 8 bloques; con cambio 2 → 7
   bloques (10:00, 10:17 … 11:42, último termina 11:57); 10:00–10:32 con
   cambio 2 → 2 bloques exactos (sin cambio tras el último); fin ≤ inicio →
   error; rango menor a 15 min → error; > 40 bloques → error; cambio fuera de
   0–10 → error.
3. **Aislamiento**: reservar en la agenda A no aparece en la B.
4. **Auth**: sin clave o con clave errónea, las rutas de docente dan 401;
   el `GET` público no expone `integrantes`.
5. **Estados**: reservar en agenda archivada → 409 `cerrada`; bloque
   inexistente → 400.
6. **Persistencia**: ninguna escritura del store-redis fija TTL (se revisa la
   forma de los comandos enviados).
7. **Integridad** (auditoría 2026-12-01): cada escritura envía un solo comando;
   no se reserva en una agenda cerrada o borrada; una liberación atrasada no borra
   al grupo que entró después; si Redis no responde, no queda el nombre tomado.

Verificación manual antes de dar por terminado: crear una agenda en producción,
reservar desde dos teléfonos el mismo bloque a la vez, liberar desde el panel,
archivar.

## Despliegue

- Nuevo proyecto en Vercel desde `main`, Root Directory `orden_alumnos`.
- Variables: `DOCENTE_CLAVE`, y las de Redis (`KV_REST_API_URL` /
  `KV_REST_API_TOKEN` o `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
- Agregar la fila al README de la colección.
