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
