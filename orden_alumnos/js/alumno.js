import { pedir, sondear, leerLocal, guardarLocal, borrarLocal } from './api.js';
import { el, vaciar, formatearFecha, rango, lugar, celdaLugar, lineaHorario, pintarFilas, olvidarFilas, destacar } from './dom.js';

const $ = (selector) => document.querySelector(selector);
const id = (location.pathname.split('/').filter(Boolean)[1] ?? '').toLowerCase();
const ID_VALIDO = /^[a-hjkmnp-z2-9]{6}$/.test(id);
const CLAVE_MIA = `agenda:reserva:${id}`;

let agenda = null;
let elegido = null;
let firmaPintada = '';

function esMia(b) {
  const mia = leerLocal(CLAVE_MIA);
  return Boolean(mia && b.grupo && mia.bloque === b.inicio && mia.grupo === b.grupo);
}

// Lo primero que se lee es el lugar (1, 2, 3…); el horario va debajo del grupo como dato.
function filaBloque(b, numero, sinReservar) {
  if (b.grupo) {
    const mia = esMia(b);
    return el('li', { class: mia ? 'bloque tomado mio' : 'bloque tomado' },
      celdaLugar(numero),
      el('span', { class: 'grupo' }, b.grupo, lineaHorario(b),
        mia ? el('small', { class: 'etiqueta-mia' }, 'Tu grupo') : null),
    );
  }
  return el('li', { class: 'bloque libre' },
    celdaLugar(numero),
    el('span', { class: 'grupo' }, el('span', { class: 'nota' }, 'Libre'), lineaHorario(b)),
    sinReservar ? null : el('button', {
      class: 'chico',
      type: 'button',
      'aria-label': `Reservar el ${lugar(numero, b.inicio, b.fin)}`,
      onclick: () => abrir(b, numero),
    }, 'Reservar'),
  );
}

const numeroDe = (inicio) => agenda.bloques.findIndex((b) => b.inicio === inicio) + 1;

function pintar() {
  // Redibujar la lista cada 3 s aunque nada cambie borra el botón enfocado y
  // con él el foco del teclado (y puede perder un toque). Solo se pinta si cambió.
  const firma = JSON.stringify([agenda, leerLocal(CLAVE_MIA), $('#confirmacion').hidden]);
  if (firma === firmaPintada) return;
  firmaPintada = firma;
  document.title = `${agenda.titulo} | Agenda`;
  $('#titulo').textContent = agenda.titulo;
  $('#subtitulo').textContent = `${formatearFecha(agenda.fecha)}. Cada grupo tiene 15 minutos.`;
  const cerrada = agenda.estado !== 'activa';
  $('#aviso-cerrada').hidden = !cerrada;
  // Un bloque por grupo: este celular ya reservó, así que no ofrece más bloques.
  const mia = leerLocal(CLAVE_MIA);
  const bloqueMio = mia && agenda.bloques.find((b) => b.inicio === mia.bloque);
  $('#aviso-ya').hidden = !bloqueMio || !$('#confirmacion').hidden;
  if (bloqueMio) {
    $('#aviso-ya').textContent =
      `Tu grupo, “${mia.grupo}”, ya tiene el ${lugar(numeroDe(bloqueMio.inicio), bloqueMio.inicio, bloqueMio.fin)}. ` +
      'Si necesitan cambiarlo, hablen con su docente.';
  }
  // El estado de cada fila es quién la tiene: así destella el bloque que otro grupo acaba de tomar.
  pintarFilas($('#bloques'), agenda.bloques.map((b, i) => ({
    nodo: filaBloque(b, i + 1, cerrada || Boolean(bloqueMio)),
    clave: b.inicio,
    estado: `${b.grupo ?? ''}${esMia(b) ? '|mio' : ''}`,
  })));
}

let ultimaPeticion = 0;

function noExiste() {
  firmaPintada = '';
  $('#titulo').textContent = 'Esta agenda no existe';
  $('#subtitulo').textContent = 'Revisa el link que te compartió tu docente.';
  vaciar($('#bloques'));
  olvidarFilas($('#bloques'));
}

async function cargar() {
  const numero = ++ultimaPeticion;
  let r;
  try {
    r = await pedir('GET', `agendas/${id}`);
  } catch {
    if (numero === ultimaPeticion) $('#aviso-red').hidden = false;
    return;
  }
  if (numero !== ultimaPeticion) return;
  $('#aviso-red').hidden = r.estado < 500;
  if (r.estado === 404) {
    noExiste();
    return;
  }
  if (r.estado !== 200) return;
  agenda = r.datos;
  // Si liberaron mi bloque, o lo tomó otro grupo, la marca recordada ya no vale.
  const mia = leerLocal(CLAVE_MIA);
  if (mia) {
    const bloque = agenda.bloques.find((b) => b.inicio === mia.bloque);
    if (!bloque || !bloque.grupo || bloque.grupo !== mia.grupo) {
      borrarLocal(CLAVE_MIA);
      $('#confirmacion').hidden = true;
    }
  }
  pintar();
}

// --- Reserva --------------------------------------------------------------

const dialogo = $('#dialogo');
const form = $('#form-reserva');

function abrir(b, numero) {
  elegido = b;
  $('#dialogo-lugar').textContent = numero;
  $('#dialogo-hora').textContent = `De ${rango(b.inicio, b.fin)}`;
  $('#error-reserva').textContent = '';
  $('#aviso-tomado').hidden = true;
  $('#confirmacion').hidden = true;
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
      ultimaPeticion++; // una carga en vuelo anterior a la reserva ya es vieja
      form.reset();
      dialogo.close();
      $('#confirmacion').textContent = `Listo: “${r.datos.grupo}” quedó en el ${lugar(numeroDe(r.datos.bloque), r.datos.bloque, r.datos.fin)}.`;
      $('#confirmacion').hidden = false;
      destacar($('#confirmacion'));
    } else if (['tomado', 'cerrada', 'repetido'].includes(r.datos?.codigo)) {
      // El formulario no se borra: lo escrito sirve para el próximo bloque.
      dialogo.close();
      $('#aviso-tomado').textContent = r.datos.error;
      $('#aviso-tomado').hidden = false;
      destacar($('#aviso-tomado'));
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

// Abierta: cada 4 s. Cerrada: ya nadie puede reservar, basta cada 20 s (menos comandos Redis).
if (ID_VALIDO) sondear(cargar, () => (agenda && agenda.estado !== 'activa' ? 20000 : 4000));
else noExiste();
