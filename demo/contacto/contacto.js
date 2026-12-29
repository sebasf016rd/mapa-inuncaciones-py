import { enviarContacto, envioConfigurado } from '../comunidad/datos.js';
import { crearIds, crearVerificacion } from '../comunidad/verificacion.js';

const $ = id => document.getElementById(id);
const form = $('contacto'), campos = $('campos'), enviar = $('enviar');
const correo = $('correo'), mensaje = $('mensaje');
const noDisponible = 'El envío de mensajes no está disponible en este momento. Probá de nuevo en unos minutos.';
const ids = crearIds();
const sinConfirmar = new Set(); // Mensajes que fallaron sin que se sepa si llegaron.
let desafio, idPedido;

const contenido = () => JSON.stringify([correo.value.trim(), $('motivo').value, mensaje.value.trim()]);
const verificacion = crearVerificacion(valor => {
  desafio = valor;
  enviar.disabled = !valor;
}, 'contacto', () => idPedido = ids.de(contenido()));
// Cada verificación sirve para un solo ID. Si se cambia un mensaje que ya se intentó enviar, hace falta otra.
form.addEventListener('input', () => { if (idPedido && idPedido !== ids.de(contenido())) verificacion.iniciar(); });

correo.oninput = () => correo.setCustomValidity('');
correo.oninvalid = () => correo.setCustomValidity(
  correo.validity.valueMissing ? 'Escribí tu correo electrónico.' : 'Escribí un correo válido, como nombre@ejemplo.com.'
);
mensaje.oninput = () => {
  mensaje.setCustomValidity('');
  $('cantidad').textContent = mensaje.value.length;
};

form.onsubmit = async evento => {
  evento.preventDefault();
  if (campos.disabled || !desafio) return;
  const texto = mensaje.value.trim();
  if (!texto) {
    mensaje.setCustomValidity('Escribí un mensaje antes de enviar.');
    mensaje.reportValidity();
    return;
  }
  const este = contenido();
  if (desafio.id !== ids.de(este)) return void verificacion.iniciar();
  ids.enviar(este);

  campos.disabled = true;
  enviar.querySelector('span').textContent = 'Enviando…';
  $('error').textContent = '';
  try {
    await enviarContacto({ correo: correo.value.trim(), motivo: $('motivo').value, mensaje: texto }, desafio);
  } catch (error) {
    campos.disabled = false;
    enviar.querySelector('span').textContent = 'Enviar mensaje';
    if (!error.estado || error.message === 'envio_fallido') sinConfirmar.add(este);
    $('error').textContent = error.estado === 429 && error.message === 'limite_horario'
      ? 'Alcanzaste el límite de tres mensajes por hora. ' + (sinConfirmar.has(este)
        ? 'Puede que este ya nos haya llegado: esperá una hora antes de enviarlo otra vez.' : 'Probá más tarde.')
      : error.message === 'verificacion_invalida'
      ? 'La verificación no fue válida. Esperá a que se renueve y probá de nuevo.'
      : error.message === 'verificacion_no_disponible' || [429, 503].includes(error.estado) ? noDisponible
      : 'No pudimos confirmar el envío. Revisá tu conexión y probá de nuevo.';
    verificacion.iniciar();
    return;
  }

  verificacion.quitar();
  form.reset();
  $('cantidad').textContent = '0';
  form.hidden = true;
  $('resultado').hidden = false;
  $('resultado').focus();
};

if (envioConfigurado) verificacion.iniciar();
else $('verificacion').textContent = noDisponible;
