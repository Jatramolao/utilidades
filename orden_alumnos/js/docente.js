import { pedir, sondear, leerClave, guardarClave, borrarClave } from './api.js';
import { el, vaciar, formatearFecha, rango, lugar, celdaLugar, lineaHorario, pintarFilas, olvidarFilas, destacar } from './dom.js';
import { cortarBloques, finDeBloque, CAMBIO_DEFECTO } from './bloques.js';
import { comoSvg } from './qr.js';

const $ = (selector) => document.querySelector(selector);
const linkAlumno = (id) => `${location.origin}/a/${id}`;

let clave = leerClave();
let agenda = null;
let detener = null;
let firmaLista = '';
let firmaDetalle = '';
const HORA = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** Muestra si lo que se ve está al día: hora de la última actualización o el motivo del fallo. */
function marcarEstado(r) {
  const salida = $('#estado-panel');
  if (r?.estado === 401) return; // api() ya volvió al login
  salida.hidden = false;
  if (!r) escribir(salida, 'Sin conexión. Reintentando…', true);
  else if ((r.estado >= 200 && r.estado < 300) || r.estado === 404) escribir(salida, `Actualizado a las ${HORA.format(new Date())}`);
  else escribir(salida, `No se pudo actualizar: ${r.datos?.error ?? `error ${r.estado}`}. Reintentando…`, true);
}

function mostrar(vista) {
  for (const nombre of ['login', 'lista', 'detalle']) $(`#vista-${nombre}`).hidden = nombre !== vista;
  $('#estado-panel').hidden = true;
}

const ID_VALIDO = /^[a-hjkmnp-z2-9]{6}$/; // mismo alfabeto que api/_lib/ids.js
const SIN_CONEXION = 'Sin conexión. Intenta de nuevo.';

function escribir(salida, texto, esError = false) {
  salida.textContent = texto;
  salida.classList.toggle('error', esError);
}

/** Como escribir(), pero el aviso aparece con un movimiento breve: es la respuesta a algo que hizo la docente. */
function avisar(salida, texto, esError = false) {
  escribir(salida, texto, esError);
  if (texto) destacar(salida);
}

/**
 * Ejecuta una acción del usuario. Devuelve la respuesta si salió bien; si falla
 * (sin red o estado no OK) avisa en `salida` y devuelve null. Un 401 ya lo maneja api().
 */
async function accion(fn, salida) {
  avisar(salida, '');
  let r;
  try {
    r = await fn();
  } catch {
    avisar(salida, SIN_CONEXION, true);
    return null;
  }
  if (r.estado >= 200 && r.estado < 300) return r;
  if (r.estado !== 401) avisar(salida, r.datos?.error ?? 'No se pudo completar la acción', true);
  return null;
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
  let r;
  try {
    r = await pedir('GET', 'agendas', { clave: intento });
  } catch {
    $('#error-login').textContent = SIN_CONEXION;
    return;
  }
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
    el('span', {}, `${formatearFecha(a.fecha)}, de ${rango(a.inicio, a.fin)}`),
    el('span', {}, `${a.tomados} de ${a.total} lugares tomados`),
  );
}

function pintarAgendas(contenedor, agendas, textoVacio) {
  if (agendas.length === 0) {
    pintarFilas(contenedor, [{ nodo: el('p', { class: 'nota' }, textoVacio), clave: '', estado: '' }]);
    return;
  }
  pintarFilas(contenedor, agendas.map((a) => ({
    nodo: tarjetaAgenda(a), clave: a.id, estado: `${a.tomados}/${a.total}`,
  })));
}

async function cargarLista() {
  let r;
  try {
    r = await api('GET', 'agendas');
  } catch {
    if (location.hash.slice(1)) return; // ya no estamos en la lista
    marcarEstado(null);
    return;
  }
  if (location.hash.slice(1)) return; // respuesta tardía: ya se navegó a un detalle
  marcarEstado(r);
  if (r.estado !== 200) return;
  const firma = JSON.stringify(r.datos.agendas);
  if (firma === firmaLista) return;
  firmaLista = firma;
  const activas = r.datos.agendas.filter((a) => a.estado === 'activa');
  const archivadas = r.datos.agendas.filter((a) => a.estado === 'archivada');
  pintarAgendas($('#agendas-activas'), activas, 'Aún no tienes agendas activas. Crea la primera arriba.');
  pintarAgendas($('#agendas-archivadas'), archivadas, 'Ninguna archivada.');
  $('#conteo-archivadas').textContent = archivadas.length;
  // La primera vez, sin agendas, el formulario aparece abierto: es lo único que hay que hacer.
  if (r.datos.agendas.length === 0 && !formularioAbiertoSolo) {
    formularioAbiertoSolo = true;
    mostrarFormulario(true);
  }
}

const formNueva = $('#form-nueva');
let formularioAbiertoSolo = false;

function mostrarFormulario(abierto) {
  formNueva.hidden = !abierto;
  $('#abrir-nueva').hidden = abierto;
  if (!abierto) {
    formNueva.reset();
    formNueva.cambio.value = CAMBIO_DEFECTO;
    vistaPrevia();
  }
}

$('#abrir-nueva').addEventListener('click', () => {
  mostrarFormulario(true);
  formNueva.titulo.focus();
});
$('#cancelar-nueva').addEventListener('click', () => mostrarFormulario(false));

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
    `${corte.bloques.length} lugares. El último termina a las ${corte.terminaUltimo}` +
    (corte.sobra ? ` (sobran ${corte.sobra} min antes de las ${datos.fin}).` : '.');
  lista.append(...corte.bloques.map((h) => el('li', {}, rango(h, finDeBloque(h)))));
}

formNueva.addEventListener('input', vistaPrevia);

formNueva.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const datos = Object.fromEntries(new FormData(formNueva));
  const boton = formNueva.querySelector('[type=submit]');
  boton.disabled = true;
  try {
    const r = await accion(() => api('POST', 'agendas', { ...datos, cambio: Number(datos.cambio) }), $('#vista-previa'));
    if (r) {
      mostrarFormulario(false);
      location.hash = r.datos.id;
    }
  } finally {
    boton.disabled = false;
  }
});

// --- Detalle --------------------------------------------------------------

// Mismo orden que ve el alumno: lugar primero, horario como dato bajo el grupo.
function filaBloque(b, numero) {
  if (!b.grupo) {
    return el('li', { class: 'bloque libre' },
      celdaLugar(numero),
      el('span', { class: 'grupo' }, el('span', { class: 'nota' }, 'Libre'), lineaHorario(b)),
    );
  }
  return el('li', { class: 'bloque tomado' },
    celdaLugar(numero),
    el('span', { class: 'grupo' }, el('strong', {}, b.grupo), el('small', {}, b.integrantes ?? ''), lineaHorario(b)),
    el('button', {
      class: 'secundario chico',
      type: 'button',
      'aria-label': `Liberar a ${b.grupo}, ${lugar(numero, b.inicio, b.fin)}`,
      onclick: (evento) => liberar(b, numero, evento.currentTarget),
    }, 'Liberar'),
  );
}

function pintarDetalle() {
  const firma = JSON.stringify(agenda);
  if (firma === firmaDetalle) return;
  firmaDetalle = firma;
  const a = agenda;
  document.title = `${a.titulo} | Panel docente`;
  $('#detalle-titulo').textContent = a.titulo;
  $('#detalle-sub').textContent =
    `${formatearFecha(a.fecha)}, de ${rango(a.inicio, a.fin)}. ${a.cambio} min de cambio entre grupos.`;
  $('#detalle-cerrada').hidden = a.estado === 'activa';
  $('#archivar').textContent = a.estado === 'activa' ? 'Cerrar inscripciones' : 'Reabrir inscripciones';
  pintarFilas($('#detalle-bloques'), a.bloques.map((b, i) => ({
    nodo: filaBloque(b, i + 1), clave: b.inicio, estado: b.grupo ?? '',
  })));
}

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
  if (r.estado === 404) {
    agenda = null;
    firmaDetalle = '';
    mostrarEdicion(false);
    $('#detalle-titulo').textContent = 'Esta agenda no existe';
    $('#detalle-sub').textContent = '';
    vaciar($('#detalle-bloques'));
    olvidarFilas($('#detalle-bloques'));
    return;
  }
  if (r.estado !== 200) return;
  agenda = r.datos;
  pintarDetalle();
}

async function liberar(b, numero, boton) {
  if (!confirm(`¿Liberar el ${lugar(numero, b.inicio, b.fin)}, de "${b.grupo}"?`)) return;
  const id = agenda.id;
  boton.disabled = true;
  try {
    const r = await accion(
      () => api('DELETE', `agendas/${id}/reservas/${b.inicio.replace(':', '')}`, { grupo: b.grupo }),
      $('#aviso-detalle'),
    );
    if (r?.datos?.liberado === false) avisar($('#aviso-detalle'), 'Ese lugar ya estaba libre.');
  } finally {
    boton.disabled = false;
    if (location.hash.slice(1) === id) await cargarDetalle(id);
  }
}

function textoLista(a) {
  const lineas = [a.titulo, formatearFecha(a.fecha), ''];
  a.bloques.forEach((b, i) => {
    const quien = b.grupo ? `${b.grupo} (${b.integrantes ?? ''})` : 'libre';
    lineas.push(`${i + 1}. ${quien}, ${rango(b.inicio, b.fin)}`);
  });
  return lineas.join('\n');
}

$('#copiar').addEventListener('click', async () => {
  if (!agenda) return;
  avisar($('#aviso-detalle'), '');
  const texto = textoLista(agenda);
  try {
    await navigator.clipboard.writeText(texto);
    avisar($('#aviso-detalle'), 'Lista copiada.');
  } catch {
    prompt('Copia la lista:', texto);
  }
});

const formEditar = $('#form-editar');

function mostrarEdicion(abierto) {
  formEditar.hidden = !abierto;
  $('#editar').hidden = abierto;
  escribir($('#error-editar'), '');
}

$('#editar').addEventListener('click', () => {
  if (!agenda) return;
  avisar($('#aviso-detalle'), '');
  formEditar.titulo.value = agenda.titulo;
  formEditar.fecha.value = agenda.fecha;
  mostrarEdicion(true);
  formEditar.titulo.focus();
});
$('#cancelar-editar').addEventListener('click', () => mostrarEdicion(false));

formEditar.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!agenda) return;
  const id = agenda.id;
  const boton = formEditar.querySelector('[type=submit]');
  boton.disabled = true;
  try {
    const cambios = { titulo: formEditar.titulo.value, fecha: formEditar.fecha.value };
    const r = await accion(() => api('PATCH', `agendas/${id}`, cambios), $('#error-editar'));
    if (r) {
      mostrarEdicion(false);
      await cargarDetalle(id);
      avisar($('#aviso-detalle'), 'Cambios guardados.');
    }
  } finally {
    boton.disabled = false;
  }
});

$('#archivar').addEventListener('click', async () => {
  if (!agenda) return;
  const id = agenda.id;
  const estado = agenda.estado === 'activa' ? 'archivada' : 'activa';
  const r = await accion(() => api('PATCH', `agendas/${id}`, { estado }), $('#aviso-detalle'));
  if (r) await cargarDetalle(id);
});

$('#borrar').addEventListener('click', async () => {
  if (!agenda) return;
  avisar($('#aviso-detalle'), '');
  const id = agenda.id;
  const escrito = prompt(`Esto borra la agenda y todas sus reservas, sin vuelta atrás.\nPara confirmar, escribe el título:\n\n${agenda.titulo}`);
  if (escrito === null) return;
  if (escrito.trim() !== agenda.titulo) {
    alert('El título no coincide. No se borró nada.');
    return;
  }
  const r = await accion(() => api('DELETE', `agendas/${id}`), $('#aviso-detalle'));
  if (r) location.hash = '';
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
  firmaLista = '';
  firmaDetalle = '';
  // Al entrar a una vista, su lista vuelve a aparecer en cascada.
  for (const lista of ['#detalle-bloques', '#agendas-activas', '#agendas-archivadas']) olvidarFilas($(lista));
  if (!clave) {
    mostrar('login');
    return;
  }
  const id = location.hash.slice(1);
  if (id) {
    mostrar('detalle');
    agenda = null;
    avisar($('#aviso-detalle'), '');
    $('#detalle-titulo').textContent = '';
    $('#detalle-sub').textContent = '';
    $('#detalle-cerrada').hidden = true;
    vaciar($('#detalle-bloques'));
    $('#qr').classList.remove('qr-grande');
    mostrarEdicion(false);
    if (!ID_VALIDO.test(id)) {
      $('#detalle-titulo').textContent = 'Esta agenda no existe';
      $('#qr').innerHTML = '';
      $('#link-alumno').removeAttribute('href');
      $('#link-alumno').textContent = '';
      return;
    }
    $('#qr').innerHTML = comoSvg(linkAlumno(id)); // SVG generado aquí, sin datos de alumnos
    $('#link-alumno').href = linkAlumno(id);
    $('#link-alumno').textContent = linkAlumno(id);
    detener = sondear(() => cargarDetalle(id), 3000);
  } else {
    mostrar('lista');
    document.title = 'Panel docente | Agenda';
    vistaPrevia();
    detener = sondear(cargarLista, 10000);
  }
}

window.addEventListener('hashchange', enrutar);
enrutar();
