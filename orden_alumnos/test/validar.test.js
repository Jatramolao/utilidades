import test from 'node:test';
import assert from 'node:assert/strict';
import { validarNuevaAgenda, validarCambios, validarReserva, claveGrupo } from '../api/_lib/validar.js';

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

test('rechaza valores que no son texto (arreglos de un elemento)', () => {
  assert.ok(validarNuevaAgenda({ ...BUENA, fecha: ['2026-12-03'] }).error);
  assert.ok(validarNuevaAgenda({ ...BUENA, inicio: ['10:00'] }).error);
  assert.ok(validarReserva({ bloque: ['10:17'], grupo: 'G', integrantes: 'Ana' }).error);
});

test('el nombre del grupo se compara sin mayúsculas, tildes, espacios ni signos', () => {
  for (const nombre of ['Los Pumas', '  los   pumás ', 'LOS-PUMAS', 'Los Pumas!']) {
    assert.equal(claveGrupo(nombre), 'lospumas', nombre);
  }
  assert.notEqual(claveGrupo('Grupo 1'), claveGrupo('Grupo 2'));
  assert.equal(claveGrupo('¡¡!!'), '¡¡!!', 'si no hay letras ni números, se usa el texto tal cual');
});

test('los cambios aceptan título, fecha y estado, limpios', () => {
  assert.deepEqual(validarCambios({ titulo: '  Taller   III ', fecha: '2026-12-10' }).cambios,
    { titulo: 'Taller III', fecha: '2026-12-10' });
  assert.deepEqual(validarCambios({ estado: 'archivada' }).cambios, { estado: 'archivada' });
});

test('los cambios rechazan el horario, campos vacíos o inválidos', () => {
  assert.match(validarCambios({ inicio: '11:00' }).error, /título, la fecha o el estado/);
  assert.ok(validarCambios({ titulo: 'Nuevo', bloques: [] }).error);
  assert.ok(validarCambios({}).error);
  assert.ok(validarCambios(null).error);
  assert.ok(validarCambios({ titulo: '   ' }).error);
  assert.ok(validarCambios({ titulo: 'x'.repeat(81) }).error);
  assert.ok(validarCambios({ fecha: '2026-02-30' }).error);
  assert.ok(validarCambios({ estado: 'x' }).error);
});
