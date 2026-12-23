// El formulario de contacto que se publica, con Turnstile, Supabase y el Worker inventados: no envía nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ponerDocumento, unMomento } from './dom-falso.mjs';

globalThis.location = {search: ''};
let desafios, envios, respuestas, veces = 0;
globalThis.window = {turnstile: {remove() {}, render(caja, {cData, callback}) {
  desafios.push(cData);
  setTimeout(callback, 0, 'desafío ' + desafios.length);
  return desafios.length;
}}};
globalThis.fetch = async (url, {body} = {}) => {
  if (url.includes('/auth/')) return Response.json({access_token: 't', refresh_token: 'r', expires_in: 3600});
  assert.ok(url.endsWith('/api/contacto'), url);
  envios.push(JSON.parse(body));
  const r = respuestas.shift();
  if (r === 'sin red') throw new TypeError(r);
  return r ? Response.json({message: r[1]}, {status: r[0]}) : new Response(null, {status: 201});
};
const {crearIds} = await import('../demo/comunidad/verificacion.js');

async function abrir(...lasRespuestas) {
  [desafios, envios, respuestas] = [[], [], lasRespuestas];
  const $ = ponerDocumento('contacto/index.html');
  $('motivo').value = 'consulta';
  await import('../demo/contacto/contacto.js?' + ++veces);
  const listo = async () => { await unMomento(); await unMomento(); };
  await listo();
  return {$,
    async escribir(id, texto) { $(id).value = texto; $(id).oninput?.(); $('contacto').avisar('input'); await listo(); },
    async enviar() { assert.equal($('enviar').disabled, false, 'Falta la verificación'); await $('contacto').onsubmit({preventDefault() {}}); await listo(); }};
}

test('reintentar el mismo mensaje conserva su ID y renueva la verificación', async () => {
  const {$, escribir, enviar} = await abrir([503, 'envio_fallido'], 'sin red', [403, 'verificacion_invalida']);
  await escribir('correo', 'ana@example.org');
  await escribir('mensaje', 'Hola');
  for (let i = 0; i < 4; i++) await enviar();
  assert.equal($('resultado').hidden, false);
  assert.equal(new Set(envios.map(e => e.id)).size, 1);
  assert.equal(new Set(envios.map(e => e.respuesta)).size, 4);
  // Escribir el mensaje no pide otra verificación: solo la primera y una después de cada falla.
  assert.equal(desafios.length, 4);
});

test('un mensaje corregido es otro mensaje, y si se vuelve al anterior lleva el de antes', async () => {
  const {escribir, enviar} = await abrir([503, 'envio_fallido'], [503, 'envio_fallido']);
  await escribir('correo', 'ana@example.org');
  await escribir('mensaje', 'Hola');
  await enviar();
  await escribir('mensaje', 'Hola,');
  await escribir('mensaje', 'Hola, corregido');
  await enviar();
  assert.equal(desafios.length, 4, 'una por cada falla y una sola al empezar a corregir');
  await escribir('mensaje', ' Hola ');
  await enviar();
  const [primero, corregido, otraVez] = envios;
  assert.notEqual(primero.id, corregido.id);
  assert.deepEqual([otraVez.id, otraVez.mensaje], [primero.id, 'Hola']);
  // El desafío es siempre del ID que se envía.
  for (const e of envios) assert.equal(e.id, desafios[e.respuesta.split(' ')[1] - 1]);
});

test('al llegar al límite se avisa si el mensaje pudo haber llegado', async () => {
  for (const [antes, texto] of [['sin red', /ya nos haya llegado/], [[503, 'envio_fallido'], /ya nos haya llegado/], [[503, 'verificacion_no_disponible'], /Probá más tarde/]]) {
    const {$, escribir, enviar} = await abrir(antes, [429, 'limite_horario'], [429, 'limite_horario']);
    await escribir('correo', 'ana@example.org');
    await escribir('mensaje', 'Hola');
    await enviar();
    await enviar();
    assert.match($('error').textContent, texto);
    // Un mensaje distinto no se intentó antes.
    await escribir('mensaje', 'Otro');
    await enviar();
    assert.match($('error').textContent, /Probá más tarde/);
  }
});

test('cada mensaje que se intenta enviar se queda con un ID', () => {
  let n = 0;
  const ids = crearIds(() => 'id ' + ++n);
  assert.deepEqual([ids.de('a'), ids.de('b')], ['id 1', 'id 1'], 'sin enviar nada, el ID está libre');
  ids.enviar('a');
  ids.enviar('a');
  assert.deepEqual([ids.de('a'), ids.de('b')], ['id 1', 'id 2']);
  ids.enviar('b');
  assert.deepEqual([ids.de('a'), ids.de('b'), ids.de('c')], ['id 1', 'id 2', 'id 3']);
});
