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
Redis. El servidor local escucha solo en este equipo (`HOST=0.0.0.0` para abrirlo
a la red, con cuidado: la clave local por defecto es conocida).

`npm test` nunca toca Redis real. Para correr el contrato contra Upstash hay que
pedirlo con `REDIS_PRUEBAS=1` y credenciales de una base de pruebas: crea y borra
agendas en esa base.

## Despliegue (Vercel)

1. Nuevo proyecto desde este repositorio, rama `main`, **Root Directory: `orden_alumnos`**.
2. Storage → conectar una base Upstash Redis (puede ser la misma de
   `nube-palabras`: aquí todas las claves empiezan con `agenda:`).
3. Variables de entorno → `DOCENTE_CLAVE` con una contraseña larga y aleatoria
   (por ejemplo, cuatro palabras al azar): el panel no limita intentos.
4. Volver a desplegar (Deployments → Redeploy) después de conectar Storage y fijar
   `DOCENTE_CLAVE`: el primer despliegue ocurre antes de que existan y responde
   "Falta configurar…". Luego abrir `/docente`.

## Consumo

Cada teléfono con la agenda abierta consulta cada 4 s (cada 20 s si las
inscripciones están cerradas), y cada consulta son 2 comandos Redis. 40 alumnos
durante una hora con la agenda abierta son unos 72 mil comandos; el plan gratuito
de Upstash da 500 mil al mes (compartidos con otros proyectos de la misma base).
Upstash cobra cada script como 1 comando más 1 por cada operación interna, así que
reservar cuesta unos 5. Revisar el uso real en la consola de Upstash después de
una sesión.

## Diseño

Spec: `docs/superpowers/specs/2026-11-29-agenda-presentaciones-design.md`.
