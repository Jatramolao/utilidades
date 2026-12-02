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
