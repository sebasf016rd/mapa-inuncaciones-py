import { enviarContacto, envioConfigurado } from '../comunidad/datos.js';
import { crearVerificacion } from '../comunidad/verificacion.js';

const $ = id => document.getElementById(id);
const form = $('contacto'), campos = $('campos'), enviar = $('enviar');
const correo = $('correo'), mensaje = $('mensaje');
const noDisponible = 'El envío de mensajes no está disponible en este momento. Probá de nuevo en unos minutos.';
let desafio;

const verificacion = crearVerificacion(valor => {
  desafio = valor;
  enviar.disabled = !valor;
}, 'contacto');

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

  campos.disabled = true;
  enviar.querySelector('span').textContent = 'Enviando…';
  $('error').textContent = '';
  try {
    await enviarContacto({ correo: correo.value.trim(), motivo: $('motivo').value, mensaje: texto }, desafio);
  } catch (error) {
    campos.disabled = false;
    enviar.querySelector('span').textContent = 'Enviar mensaje';
    $('error').textContent = error.estado === 429 && error.message === 'limite_horario'
      ? 'Alcanzaste el límite de tres mensajes por hora. Probá más tarde.'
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
