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
