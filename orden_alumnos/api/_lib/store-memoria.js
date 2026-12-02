/**
 * Almacén en memoria con la misma interfaz que el de Redis. Sirve para las
 * pruebas y para `npm run dev` sin credenciales. Se copia todo lo que entra y
 * sale para que nadie modifique el estado por referencia, como pasa en Redis.
 */

export function crearStoreMemoria() {
  const metas = new Map();
  const reservas = new Map();
  const grupos = new Map(); // id → (clave del grupo → bloque)
  const copia = (x) => structuredClone(x);
  const deAgenda = (id) => {
    if (!reservas.has(id)) reservas.set(id, new Map());
    return reservas.get(id);
  };
  const gruposDe = (id) => {
    if (!grupos.has(id)) grupos.set(id, new Map());
    return grupos.get(id);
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
      const meta = metas.get(id);
      if (!meta) return { ok: false, motivo: 'no-existe' };
      if (meta.estado !== 'activa') return { ok: false, motivo: 'cerrada' };
      const r = deAgenda(id);
      const g = gruposDe(id);
      if (datos.clave && g.has(datos.clave) && r.has(g.get(datos.clave))) return { ok: false, motivo: 'repetido', bloque: g.get(datos.clave) };
      if (r.has(bloque)) return { ok: false, motivo: 'tomado' };
      r.set(bloque, copia(datos));
      if (datos.clave) g.set(datos.clave, bloque);
      return { ok: true };
    },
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
    async actualizarAgenda(id, cambios) {
      const meta = metas.get(id);
      if (!meta) return null;
      Object.assign(meta, copia(cambios));
      return copia(meta);
    },
    async borrarAgenda(id) {
      metas.delete(id);
      reservas.delete(id);
      grupos.delete(id);
    },
  };
}
