# Auditoría y plan de mejoras de orden-alumnos

Fecha: 1 de diciembre de 2026. Revisión del código local correspondiente al commit `531eeeb`, con pruebas adicionales sobre esa versión. Este documento propone acciones; no se modificó el código de la aplicación.

## Recomendación principal

La aplicación cumple su recorrido básico y su arquitectura es adecuada para una herramienta pequeña de aula. La mejora de mayor valor es reforzar la integridad de las reservas: hoy un fallo de red o ciertas operaciones simultáneas pueden dejar grupos bloqueados o eliminar una reserva recién creada.

Recomiendo empezar por las acciones 1–3, continuar con acceso, recuperación de errores y teclado, y después abordar operación y crecimiento. Conservaría HTML, JavaScript y Redis: los problemas encontrados se pueden resolver en el diseño actual.

Los esfuerzos son estimaciones orientativas de implementación y verificación por una persona familiarizada con el proyecto. No son compromisos de calendario y pueden aumentar al comprobar la integración real de Upstash/Vercel.

## Plan de acciones priorizadas

| Orden | Acción | Resultado para ti | Prioridad | Esfuerzo orientativo |
|---|---|---|---|---|
| 1 | Guardar cada reserva y comprobar el estado en una operación atómica | Evitar grupos bloqueados sin reserva y escrituras posteriores al cierre o borrado | Alta | 1–2 días |
| 2 | Hacer segura la liberación concurrente de un bloque | Evitar borrar una reserva nueva por una acción atrasada | Alta | 0,5–1 día |
| 3 | Crear agendas e incorporarlas al índice de forma indivisible | Evitar agendas que existen pero desaparecen del panel | Media | 0,5 día |
| 4 | Reforzar el acceso docente | Reducir intentos de adivinar la clave y exposición en equipos compartidos | Media | 1–2 días |
| 5 | Mostrar conexión, antigüedad de datos y recuperación de fallos | Saber si el listado que estás usando está actualizado | Media | 0,5–1 día |
| 6 | Conservar el foco y mejorar nombres de controles | Permitir usar la aplicación con teclado y tecnologías de asistencia | Media | 0,5–1 día |
| 7 | Decidir cómo limitar reservas falsas | Evitar que una persona llene la agenda con nombres inventados | Según uso | 0,5 día para límites; 1–3 días con códigos |
| 8 | Preparar recuperación, limpieza y conservación de datos | Recuperar listas y no conservar información indefinidamente por descuido | Media | 0,5–1,5 días |
| 9 | Automatizar comprobaciones antes de publicar | Detectar regresiones de los flujos reales | Media | 1–2 días |
| 10 | Ajustar consumo y concretar requisitos futuros | Mantener costes y complejidad acordes al tamaño del curso | Después | 0,5–1 día para medir y decidir |

### 1. Guardar la reserva completa de forma atómica

**Qué cambiar.** Mover a una operación ejecutada dentro de Redis la comprobación de que la agenda existe y está abierta, la validez del bloque, la comprobación del grupo y la escritura de grupo + reserva. Un script Lua es una opción compatible con este enfoque, a verificar con la base concreta. Mantener el mismo contrato de resultados en el almacén de memoria.

**Por qué.** Actualmente se toma primero el nombre del grupo y después el bloque. Si falla la segunda escritura, el nombre queda ocupado para siempre aunque el listado no tenga ninguna reserva. La acción normal «Liberar» no lo repara porque parte de una reserva inexistente. Además, la comprobación de agenda abierta ocurre antes de esas escrituras y puede quedar desactualizada.

**Dar por terminado cuando:** veinte grupos simultáneos sobre un bloque producen un éxito; un mismo grupo no ocupa dos bloques; los fallos no dejan nombres huérfanos; y ninguna reserva escribe datos después de que un cierre o borrado haya finalizado. Una operación que se confirma antes del cierre puede considerarse válida: hay que definir ese orden explícitamente.

**Evidencia:** `api/_lib/store-redis.js:92`, `api/_lib/rutas.js:93`. Reproducciones H01 y H03 en [reproducir.mjs](reproducir.mjs).

### 2. Liberar exactamente la reserva que el docente confirmó

**Qué cambiar.** Liberar reserva y nombre de grupo en una sola operación atómica. Añadir un identificador de reserva o versión y enviarlo desde el panel; si el bloque ya contiene otra reserva, responder con conflicto y refrescar la pantalla. Desactivar temporalmente el botón mientras se procesa la acción.

**Por qué.** Dos liberaciones pueden leer el grupo A; una termina, entra el grupo B y la liberación atrasada borra a B. Además, aunque se haga atómico el borrado, un panel desactualizado necesita identificar qué reserva pretendía eliminar el docente.

**Dar por terminado cuando:** doble clic, dos pestañas docentes y una reserva nueva intercalada no eliminan un grupo diferente del confirmado. Las claves de grupo y reserva quedan coherentes.

**Evidencia:** `api/_lib/store-redis.js:102`, `js/docente.js:219`. Reproducción H02.

### 3. Evitar agendas invisibles y reparar inconsistencias existentes

**Qué cambiar.** Agrupar la creación de metadatos y el alta en el índice en una operación atómica. Revisar también el borrado del índice. Preparar una herramienta administrativa de diagnóstico que compare índice, metadatos, reservas y nombres; que primero informe y permita revisar las reparaciones.

**Por qué.** Si `SET` termina pero `SADD` falla, la agenda existe y no aparece en «Tus agendas». Corregir el código evita casos nuevos, pero no encuentra automáticamente datos que hayan quedado huérfanos antes.

**Dar por terminado cuando:** una interrupción deja una agenda completa y listable o no deja ninguna; el diagnóstico identifica agendas sin índice y nombres sin reserva usando datos de prueba.

**Evidencia:** `api/_lib/store-redis.js:69`, `api/_lib/store-redis.js:121`. Reproducción H04. No se inspeccionó la base de producción para buscar inconsistencias reales.

### 4. Reforzar el acceso docente

**Qué cambiar primero.** Añadir un límite de intentos fallidos con ventana temporal y respuesta `429`. Aplicarlo con cuidado para no bloquear a todo un establecimiento que comparte IP. Verificar por separado qué límites existen en la plataforma.

**Siguiente mejora.** Cambiar la contraseña persistida en `localStorage` por una sesión del servidor con expiración y cookie `HttpOnly`, `Secure` y `SameSite`, incorporando protección CSRF acorde con ese cambio. Rotar o revocar sesiones sin cambiar continuamente la clave compartida. Si se mantiene el diseño actual, usar una clave larga y aleatoria y ofrecer «recordar acceso» como decisión explícita.

**Por qué.** La clave actual queda guardada sin caducidad y cualquier JavaScript ejecutado en el mismo origen puede leerla. Esto amplifica una eventual inyección; no demuestra que exista una inyección explotable en el código actual. También aumenta el riesgo de dejar el panel abierto en un equipo compartido.

**Ajuste adicional.** Un `GET` de detalle con una clave incorrecta devuelve `200` con vista pública. El panel espera un `401` para volver al login, por lo que una clave rotada puede hacer que desaparezcan los integrantes sin explicar el motivo. Distinguir una petición pública de una petición con credencial inválida, o validar la sesión mediante un endpoint específico.

**Dar por terminado cuando:** los intentos excesivos se limitan; el acceso expira o se revoca; la contraseña no queda en almacenamiento web persistente; y una credencial revocada lleva claramente al login. Incorporar CSP, protección contra enmarcado y `nosniff`, comprobando compatibilidad con los módulos y SVG actuales.

**Evidencia:** `js/api.js:3`, `js/docente.js:44`, `api/_lib/auth.js:12`, `api/_lib/rutas.js:148`, `vercel.json:11`. H05 y H09. En el servidor local faltan CSP, X-Frame-Options y X-Content-Type-Options; no se verificaron cabeceras ni WAF de producción.

### 5. Mostrar cuándo los datos no están actualizados

**Qué cambiar.** Añadir al panel «Actualizado hace…», aviso de desconexión, botón de reintento y recuperación visible tras un fallo. Establecer tiempos máximos de espera en las llamadas del navegador y Redis, con cancelación de peticiones obsoletas. Aplicar espera progresiva tras fallos repetidos. No reintentar escrituras ciegamente: usar una clave de idempotencia para resolver respuestas perdidas.

**Por qué.** La lista y el detalle docente ignoran respuestas distintas de `200`; los fallos de red del sondeo solo llegan a consola. El profesor puede interpretar como actual una lista que dejó de actualizarse. Tampoco hay un tiempo máximo explícito de aplicación: el sondeo espera a que termine la petición, incluso si queda pendiente mucho tiempo.

**Dar por terminado cuando:** al cortar la conexión o simular Redis lento aparece un aviso; el usuario conserva lo escrito; la aplicación se recupera al volver la red; y una respuesta perdida de reserva no invita a crear una reserva duplicada o con otro nombre.

**Evidencia por lectura de código:** `js/docente.js:101`, `js/docente.js:204`, `js/api.js:20`, `js/api.js:39`, `api/_lib/store-redis.js:51`. No se ejecutó una prueba automatizada de pérdida de conexión durante la escritura.

### 6. Hacer estable la navegación por teclado

**Qué cambiar.** Actualizar solamente las filas que cambiaron y conservar los botones existentes. Evitar vaciar y reconstruir toda la lista cada tres segundos. Dar al diálogo de reserva un nombre con `aria-labelledby`; distinguir controles repetidos con nombres como «Reservar 10:17 a 10:32» y «Liberar grupo A, 10:00». Gestionar el foco al cambiar entre lista, detalle y login. Tratar la ampliación del QR como un diálogo o una vista que no deje el foco detrás de la superposición.

**Por qué.** Se comprobó que, tras enfocar un botón de reserva, el siguiente sondeo elimina ese nodo y el foco vuelve a `BODY`. La persona tiene que empezar de nuevo. Los botones del listado también se anuncian todos como «Reservar», sin el horario en su nombre accesible. El diálogo no tiene `aria-label` ni `aria-labelledby`.

**Dar por terminado cuando:** el foco sigue en el mismo control después de varios refrescos sin cambios; es posible completar una reserva solo con teclado; el diálogo anuncia su título; y ampliar/cerrar el QR conserva un recorrido de foco lógico. Verificar además con VoiceOver o lector equivalente.

**Evidencia:** `js/alumno.js:49`, `js/docente.js:199`, `a.html:24`, `js/alumno.js:30`, `js/docente.js:187`, `js/docente.js:268`. Pérdida de foco observada en navegador; los demás puntos combinan DOM y lectura de código. No es una certificación WCAG.

### 7. Elegir el nivel de protección contra reservas falsas

**Decisión recomendada.** Para un curso conocido y supervisado, empezar con límites por agenda y por origen de petición, una ventana de inscripción controlada y una indicación clara de que el nombre del grupo será público. Si ya hay abuso, usar un código de un solo uso por grupo, conservando la opción de no crear cuentas de alumno.

**Por qué.** Cualquier persona con el enlace puede reservar todos los bloques cambiando el nombre del grupo. La normalización del nombre y la marca del navegador mejoran el uso normal, pero no identifican a una persona o grupo real. La especificación reconoce expresamente esta limitación: es un riesgo aceptado del producto, no un requisito incumplido.

**Dar por terminado cuando:** existe una decisión documentada sobre quién puede reservar, los límites permiten la entrada simultánea del curso y las reservas falsas se pueden gestionar. Si se eligen códigos, cada código solo puede confirmar una reserva aunque se use desde dos teléfonos.

**Evidencia:** `api/_lib/rutas.js:158`, `api/_lib/validar.js:71`, `js/alumno.js:116`, sección «Fuera de alcance» de la especificación. H07 reproduce que una persona ocupa dos bloques con nombres diferentes.

### 8. Preparar recuperación y conservación de datos

**Qué cambiar.** Documentar y ensayar una copia de seguridad y su restauración. Establecer cuándo revisar o borrar agendas antiguas; se puede conservar el borrado manual actual, acompañado de recordatorios visibles. Informar antes de reservar qué datos se solicitan, quién ve los integrantes y qué nombres de grupo son públicos. Definir un procedimiento para corregir nombres: hoy exige liberar y volver a reservar, con riesgo de perder el horario.

**Por qué.** La ausencia de caducidad cumple el requisito actual, pero archivar no elimina datos. «Copiar lista» ayuda a usar la información y no equivale a una copia restaurable del sistema. No se encontró un procedimiento de recuperación en el repositorio.

**Dar por terminado cuando:** una copia restaura una agenda de prueba con horarios, estados y reservas; hay una política operativa sencilla de conservación; y el docente sabe cómo corregir un dato sin comprometer el turno. Cualquier edición futura de reservas debe usar las mismas garantías de versión y atomicidad que las acciones 1–2.

**Evidencia:** `api/_lib/store-redis.js:9`, `js/docente.js:226`, `a.html:25`, README. La configuración de copias del proveedor no se inspeccionó. Esta revisión no emite una conclusión de cumplimiento legal.

### 9. Convertir las comprobaciones en una barrera antes de publicar

**Qué cambiar.** Añadir CI con la suite actual y pruebas de las carreras identificadas. Incorporar pruebas de navegador para crear → reservar → liberar → cerrar → reabrir → copiar → borrar. Usar una base de integración separada y exigir activación explícita para ejecutar pruebas contra Redis real. Probar al menos Safari/iOS y Chrome/Android.

**Por qué.** Las pruebas actuales cubren bien funciones puras y el recorrido normal. No cubren las interrupciones entre comandos ni la pérdida de foco. Los tests de Redis real se activan automáticamente al encontrar credenciales en el entorno, lo que puede escribir datos de prueba en una base equivocada. El README advierte de ello, pero el código no obliga al aislamiento.

**Dar por terminado cuando:** los defectos actuales fallan como regresiones antes de corregirlos y pasan después; publicar exige pasar las comprobaciones; y ninguna variable de producción activa accidentalmente pruebas que escriben en esa base.

**Evidencia:** `test/contrato-store.js`, `test/store-redis.test.js:41`, `package.json:9`. En este proyecto no se encontró un flujo CI propio. No se auditó la configuración externa de CI del repositorio o de Vercel.

### 10. Medir consumo y cerrar decisiones de requisitos

**Qué cambiar.** Medir primero peticiones, latencia y comandos Redis con el tamaño de curso esperado. Separar el conteo de ocupación de la descarga completa de reservas; agrupar lecturas y limitar o paginar las agendas antiguas cuando el volumen lo justifique. Añadir un límite de tamaño del cuerpo HTTP y respuestas `413`, además de validar tipo de contenido. Restringir el servidor de desarrollo a loopback por defecto.

**Por qué.** Cada alumno visible consulta cada tres segundos y cada lectura normal hace dos comandos Redis. Con cuarenta alumnos, la estimación es unas ochocientas peticiones API y mil seiscientos comandos Redis por minuto, sin contar docente, reservas ni latencias. Es una estimación del código, no una medición ni una predicción de costes. El listado docente hace `N + 2` comandos Redis y lee reservas de cada agenda secuencialmente.

Los cuerpos se acumulan antes de validar su contenido; la infraestructura publicada puede imponer límites adicionales, que no se comprobaron. `dev.js` escucha sin especificar host y usa la clave conocida «docente» si no se configura otra: conviene evitar exponer ese servidor a la red local por accidente.

**Dar por terminado cuando:** una simulación del curso real mantiene la latencia acordada, los cuerpos excesivos se rechazan temprano y el servidor de desarrollo queda accesible solo desde el equipo salvo elección explícita.

**Decisiones pendientes de producto:** si las agendas pasadas deben seguir abiertas; si habrá más de un docente con datos separados; cómo corregir integrantes sin perder turno; y si se necesita exportación CSV, reordenamiento manual o sorteo. Las tres últimas funciones no pertenecen al alcance actual. Para esta aplicación priorizaría fiabilidad y corrección de reservas antes de ampliar funciones.

**Evidencia:** `js/alumno.js:138`, `api/_lib/rutas.js:56`, `api/_lib/store-redis.js:76`, `api/index.js:15`, `dev.js:97`.

## Auditoría de requisitos y funcionalidad

La referencia es [la especificación del proyecto](../superpowers/specs/2026-11-29-agenda-presentaciones-design.md), contrastada con README y código. «Listas y órdenes de grupos» se implementa actualmente como reservas de horarios fijos de quince minutos; no hay un gestor general de alumnos, sorteo o reordenamiento.

| Requisito | Evaluación | Base de la conclusión |
|---|---|---|
| Crear varias agendas y separarlas | Cumple en recorrido normal | Tests y navegador |
| Bloques de 15 min, cambio 0–10 y máximo 40 | Cumple | Tests de bloques y validación |
| No asignar el mismo bloque a dos grupos | Cumple para reservas simultáneas normales | Suite y 20 peticiones HTTP simultáneas |
| Un bloque por nombre normalizado | Cumple sin fallos; necesita consistencia ante interrupciones | Suite y H01/H02 |
| Cerrar inscripciones | Cumple secuencialmente; carrera pendiente | Navegador y H03 |
| Solo el docente libera o borra | Cumple control de autorización examinado | Suite y HTTP |
| Borrar agenda y reservas | Cumple secuencialmente; escritura concurrente puede dejar datos huérfanos | HTTP y H03 |
| Ocultar integrantes al público | Cumple en respuestas comprobadas | Suite, HTTP y navegador |
| Recordar reserva y poder reservar tras liberación | Cumple en navegador con almacenamiento disponible | Navegador |
| Link y QR para compartir | Generación y presentación comprobadas | Suite y captura; falta escaneo físico independiente |
| Copiar lista | Cumple en navegador probado | Contenido del portapapeles verificado |
| Avisar de falta de conexión | Alumno contemplado; panel docente insuficiente | Lectura de código |
| Mantener datos sin vencimiento | Implementado por diseño | Tests de comandos y código; persistencia real no validada |
| Acceso móvil y teclado | Móvil básico correcto; foco de teclado defectuoso | Vista de 390 × 844 y prueba de foco |

## Auditoría de código y seguridad: fortalezas y límites

La separación entre HTTP, lógica de rutas y almacenes facilita corregir y probar. Compartir el cálculo de bloques entre cliente y servidor reduce discrepancias. El proyecto no declara dependencias npm de ejecución. No se necesita introducir un framework para resolver los hallazgos.

Hay validación de tipos, fechas, horarios y longitudes en servidor; comparación de contraseña con `timingSafeEqual`; autorización en acciones docentes; respuestas API `no-store`; y construcción del contenido de alumnos con nodos de texto. El uso de `innerHTML` localizado recibe el SVG generado internamente, sin nombres de alumnos. No se encontró una ruta directa de XSS con datos de reserva en el código inspeccionado, ni una consulta Redis construida mediante concatenación de comandos.

El enlace de seis caracteres sirve para compartir una agenda; no debe tratarse como autenticación ni como garantía de confidencialidad. No se demostró un ataque de enumeración a producción. La falta de límites de aplicación y la persistencia de la clave son riesgos confirmados del diseño, pero la exposición efectiva también depende de la configuración de despliegue.

La documentación contiene restos que conviene actualizar después de los cambios: referencias a rutas de otro proyecto en `camino.js`, la firma antigua de `reservar` y la explicación de borrado de «dos claves» en la especificación, cuando ahora existen tres claves por agenda. El plan histórico no es una fuente fiable para describir por sí solo el comportamiento actual.

## Comprobaciones ejecutadas

### Pruebas automáticas existentes

Se ejecutó `npm test` excluyendo explícitamente las cuatro variables de conexión Redis. Resultado final: **92 pruebas, 84 correctas, 0 fallidas y 8 omitidas**, todas estas últimas de Redis real. Se comprobó sintaxis de los 27 archivos JavaScript de aplicación, servidor y pruebas. No hay un paso de compilación definido en este proyecto.

Salida: [pruebas.txt](evidencias/pruebas.txt).

### Reproducciones de fallos y riesgos

Se añadieron siete escenarios de evidencia, sin red, con el almacén Redis de la aplicación y su emulador de pruebas. Se controló el orden de comandos y se inyectaron fallos para evitar depender del azar. Las aserciones confirman el comportamiento defectuoso observado: **que el script termine correctamente no significa que la aplicación esté corregida**.

Ejecutar desde la raíz del proyecto:

```sh
node docs/auditoria-2026-12-01/reproducir.mjs
```

Resultados: [reproducciones.json](evidencias/reproducciones.json). Estas pruebas demuestran fallos de la secuencia de comandos; no miden su frecuencia en Redis real.

### Pruebas HTTP locales

Con un servidor aislado en memoria se comprobaron creación, veinte reservas simultáneas, ocultación de integrantes, caché, cinco cuerpos inválidos, permisos, cierre, borrado y cinco rutas internas bloqueadas. Se verificó que borrar sin clave responde `401`, reservar con agenda cerrada `409` y leer una agenda borrada `404`.

Resultados: [http.json](evidencias/http.json).

### Recorrido en navegador y accesibilidad

| Paso | Acción | Estado observado |
|---|---|---|
| 1 | Entrar como docente | Correcto |
| 2 | Crear agenda y comprobar vista previa | Correcto: tres bloques y once minutos sobrantes |
| 3 | Abrir enlace del alumno y formulario | Correcto; falta nombre accesible del diálogo |
| 4 | Reservar y recibir confirmación | Correcto; se marca «Tu grupo» |
| 5 | Ver integrantes en el panel | Correcto |
| 6 | Cerrar y reabrir inscripciones | Correcto secuencialmente |
| 7 | Liberar y recuperar la posibilidad de reservar | Correcto secuencialmente |
| 8 | Copiar listado | Correcto, texto del portapapeles verificado |
| 9 | Revisar pantalla de 390 × 844 | Sin desbordamiento horizontal en el caso probado |
| 10 | Enfocar botón y dejar pasar un refresco | Defecto: el foco vuelve a `BODY` |

Se inspeccionaron capturas de la ejecución actual, con datos ficticios. El aspecto básico ofrece jerarquía clara, etiquetas visibles, modos claro/oscuro, indicador de foco y respeto de movimiento reducido en CSS. La revisión visual no sustituye pruebas completas con lectores de pantalla, zoom elevado o dispositivos físicos.

![Panel docente con agenda ficticia](evidencias/01-docente.jpg)

![Formulario de reserva](evidencias/02-reserva.jpg)

![Confirmación de reserva](evidencias/03-confirmacion.jpg)

![Inscripciones cerradas](evidencias/04-cerrada.jpg)

![Vista móvil](evidencias/05-movil.jpg)

Observaciones estructuradas: [navegador.json](evidencias/navegador.json). El borrado se verificó mediante HTTP; no se completó su confirmación escrita en navegador.

### Lo que falta validar en un entorno de pruebas publicado

No se contactó Redis real ni una aplicación publicada. Quedan pendientes las reescrituras reales de Vercel, permisos y copias de Upstash, límites de plataforma/WAF, HTTPS y cabeceras efectivas, rendimiento bajo carga y recuperación con fallos reales. La ejecución local usó Node 26.13.0; no prueba por sí sola todas las versiones admitidas por `node >=20`.

El QR tiene pruebas matemáticas y estructurales, pero no se completó su decodificación mediante una herramienta independiente: la instalación de esa herramienta temporal falló. No se modificaron dependencias del proyecto por ese intento. Se recomienda comprobar el QR publicado con teléfonos reales, incluyendo el dominio definitivo. El límite del generador es 106 bytes y una URL que lo supere lanza una excepción antes de cargar el detalle; conviene aislar ese error para que no bloquee el resto del panel.

## Referencias utilizadas para las recomendaciones

- Para operaciones indivisibles, Redis documenta la ejecución atómica de scripts y las actualizaciones condicionales sobre varias claves: [Scripting with Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/).
- Para límites de acceso y gestión de autenticación: [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- Para el riesgo de credenciales persistidas y accesibles a JavaScript: [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).
- Para contraste de interacción, formularios y accesibilidad: [Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md) y las guías `forms` y `accessibility` de Modern Web Guidance. Se usaron para evaluar; no se aplicaron cambios de interfaz.
