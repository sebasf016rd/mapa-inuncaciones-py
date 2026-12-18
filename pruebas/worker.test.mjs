import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.mjs';
import { sitio, supabaseURL } from '../demo/comunidad/config.js';

const env = { TURNSTILE_SECRET: 'prueba', REPORTES_CLAVE: 'prueba-interna' };
const demo = { ...env, CANAL: 'demo' };
const produccion = { ...env, CANAL: 'produccion', REPORTES_CLAVE: 'prueba-produccion' };
const principal = 'https://mapainundacionespy.org';
const github = 'https://sebasf016rd.github.io';
const dato = {
  id: 'd5784bb7-7999-41c5-9895-da7da7a5c409', fila: -21864, columna: -41873,
  incidente: 'camino', via: 'parcial', origen: 'manual', descripcion: null
};
const cuerpo = { ...dato, respuesta: 'desafio' };
const exito = { success: true, hostname: new URL(sitio).hostname, action: 'reportar', cdata: dato.id };
const contacto = { id: dato.id, correo: 'ana+mapa@example.org', motivo: 'consulta', mensaje: 'Texto privado' };
const envio = { ...contacto, respuesta: 'desafio-contacto' };
const verificado = { ...exito, action: 'contacto' };
function pedir(datos = cuerpo, origen = sitio, metodo = 'POST', claves = env, cabeceras = {}, ruta = '/api/reportes') {
  const body = metodo === 'POST' ? JSON.stringify(datos) : undefined;
  const destino = claves.CANAL === 'produccion' ? principal : sitio;
  return worker.fetch(new Request(destino + ruta, {
    method: metodo, body, headers: { Origin: origen, Authorization: 'Bearer sesion',
      'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body || '')), ...cabeceras }
  }), claves);
}

function contactar(datos = envio, origen = sitio, metodo = 'POST', claves = env, cabeceras = {}) {
  return pedir(datos, origen, metodo, claves, cabeceras, '/api/contacto');
}

test('cada despliegue rechaza los otros orígenes y los canales desconocidos antes de verificar', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => assert.fail('llamada de red'));
  for (const metodo of ['OPTIONS', 'POST']) {
    for (const [claves, origen] of [
      [env, principal], [demo, principal], [produccion, sitio], [produccion, github],
      [produccion, 'https://www.mapainundacionespy.org']
    ]) {
      const r = await pedir(cuerpo, origen, metodo, claves);
      assert.equal(r.status, 403);
      assert.equal(r.headers.has('Access-Control-Allow-Origin'), false);
    }
    for (const CANAL of ['', 'otro', null]) {
      assert.equal((await pedir(cuerpo, sitio, metodo, {...env, CANAL})).status, 503);
    }
  }
  assert.equal(red.mock.callCount(), 0);
});

for (const [claves, origen, canal] of [
  [env, sitio, 'demo'], [demo, github, 'demo'], [produccion, principal, 'produccion']
]) {
  test(`${origen} usa el canal y la clave del despliegue aunque el cliente envíe otros`, async t => {
    const opciones = await pedir(null, origen, 'OPTIONS', claves);
    assert.equal(opciones.status, 204);
    assert.equal(opciones.headers.get('Access-Control-Allow-Origin'), origen);
    const red = t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
      ? new Response(null, {status: 201}) : Response.json({...exito, hostname: new URL(origen).hostname}));
    const falso = canal === 'demo' ? 'produccion' : 'demo';
    const r = await pedir({...cuerpo, canal: falso, revision: 'aprobado', autor: 'otro', lat: 1}, origen, 'POST', claves,
      {'X-Canal-Mapa': falso, 'X-Verificacion-Mapa': 'clave-del-cliente'});
    assert.equal(r.status, 201);
    assert.equal(red.mock.callCount(), 2);
    const validacion = red.mock.calls[0].arguments[1];
    assert.deepEqual(Object.fromEntries(validacion.body), {secret: claves.TURNSTILE_SECRET, response: 'desafio'});
    const [url, alta] = red.mock.calls[1].arguments;
    assert.equal(url, supabaseURL + '/rest/v1/reportes_vecinales');
    assert.equal(alta.headers['X-Canal-Mapa'], canal);
    assert.equal(alta.headers['X-Verificacion-Mapa'], claves.REPORTES_CLAVE);
    assert.equal(alta.headers.Authorization, 'Bearer sesion');
    assert.deepEqual(JSON.parse(alta.body), dato);
  });

  test(`contacto desde ${origen} sólo envía los campos permitidos por el canal`, async t => {
    const opciones = await contactar(null, origen, 'OPTIONS', claves);
    assert.equal(opciones.status, 204);
    assert.equal(opciones.headers.get('Access-Control-Allow-Origin'), origen);
    const red = t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
      ? Response.json(contacto, {status: 201})
      : Response.json({...verificado, hostname: new URL(origen).hostname}));
    const r = await contactar({...envio, mensaje: '  Texto privado\n', autor: 'otro', creado: 'ayer',
      canal: 'otro', fila: 1, tabla: 'reportes_vecinales'}, origen, 'POST', claves,
      {'X-Canal-Mapa': 'otro', 'X-Verificacion-Mapa': 'otra'});
    assert.equal(r.status, 201);
    assert.equal(await r.text(), '');
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(red.mock.callCount(), 2);
    const [verificar, prueba] = red.mock.calls[0].arguments;
    assert.equal(verificar, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.deepEqual(Object.fromEntries(prueba.body), {secret: claves.TURNSTILE_SECRET, response: envio.respuesta});
    const [url, alta] = red.mock.calls[1].arguments;
    assert.equal(url, supabaseURL + '/rest/v1/mensajes_contacto');
    assert.equal(alta.method, 'POST');
    assert.equal(alta.headers.Prefer, 'return=minimal');
    assert.equal(alta.headers.Authorization, 'Bearer sesion');
    assert.equal(alta.headers['X-Canal-Mapa'], canal);
    assert.equal(alta.headers['X-Verificacion-Mapa'], claves.REPORTES_CLAVE);
    assert.deepEqual(JSON.parse(alta.body), contacto);
  });
}

test('producción no acepta un desafío de la demo aunque el origen diga producción', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => Response.json(exito));
  assert.equal((await pedir(cuerpo, principal, 'POST', produccion)).status, 403);
  assert.equal(red.mock.callCount(), 1);
});

test('rechaza envíos inválidos antes de pedir la verificación', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => assert.fail('llamada de red'));
  assert.equal((await pedir(cuerpo, 'https://otro.example')).status, 403);
  assert.equal((await pedir(cuerpo, sitio, 'GET')).status, 405);
  assert.equal((await pedir(cuerpo, sitio, 'POST', {})).status, 503);
  assert.equal((await pedir([cuerpo, cuerpo])).status, 400);
  assert.equal((await pedir({ ...cuerpo, via: null })).status, 400);
  assert.equal((await pedir({ ...cuerpo, fila: 0 })).status, 400);
  assert.equal((await pedir(dato)).status, 403);
  assert.equal((await pedir({ ...dato, respuesta: 'x'.repeat(2049) })).status, 403);
  assert.equal(red.mock.callCount(), 0);
});

test('un desafío fallido, vencido o de otro envío, dominio o acción no llega a Supabase', async t => {
  let resultado;
  t.mock.method(globalThis, 'fetch', url => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json(resultado);
  });
  for (const cambio of [{success: false}, {hostname: 'otro.example'}, {cdata: 'otro'}, {action: 'otra'}]) {
    resultado = {...exito, ...cambio};
    assert.equal((await pedir()).status, 403);
  }
});

test('la caída de Siteverify bloquea el envío', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => { throw new Error('sin conexión'); });
  assert.equal((await pedir()).status, 503);
  assert.equal(red.mock.callCount(), 1);
});

test('conserva los límites y rechazos de Supabase sin revelar errores internos', async t => {
  let respuesta;
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL) ? respuesta : Response.json(exito));
  for (const message of ['zona_repetida', 'limite_horario']) {
    respuesta = Response.json({ message }, {status: 400});
    const limitado = await pedir();
    assert.equal(limitado.status, 429);
    assert.equal((await limitado.json()).message, message);
  }
  for (const [status, esperado] of [[401, 401], [403, 502]]) {
    respuesta = Response.json({message: 'verificacion_requerida'}, {status});
    const rechazo = await pedir();
    assert.equal(rechazo.status, esperado);
    assert.equal((await rechazo.json()).message, 'envio_fallido');
  }
});

test('sólo admite las dos rutas y exige origen, sesión y verificación en contacto', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => assert.fail('llamada de red'));
  for (const ruta of ['/api/contacto/', '/api/mensajes_contacto', '/api/otra']) {
    assert.equal((await pedir(envio, sitio, 'POST', env, {}, ruta)).status, 404);
  }
  assert.equal((await contactar(envio, principal, 'OPTIONS', demo)).status, 403);
  assert.equal((await contactar(envio, github, 'POST', produccion)).status, 403);
  assert.equal((await contactar(envio, sitio, 'GET')).status, 405);
  assert.equal((await contactar(envio, sitio, 'POST', env, {Authorization: ''})).status, 401);
  assert.equal((await contactar(contacto)).status, 403);
  assert.equal((await contactar(cuerpo)).status, 400);
  assert.equal((await pedir(envio)).status, 400);
  assert.equal(red.mock.callCount(), 0);
});

test('rechaza datos de contacto inválidos antes de verificar el desafío', async t => {
  const red = t.mock.method(globalThis, 'fetch', () => assert.fail('llamada de red'));
  for (const cambio of [
    {id: 'd5784bb7-7999-11c5-9895-da7da7a5c409'}, {correo: undefined}, {correo: [contacto.correo]},
    {correo: 'ana'}, {correo: 'ana@dominio'}, {correo: 'ana@@example.org'}, {correo: 'a na@example.org'},
    {correo: 'ana@example.org\n'}, {correo: 'a'.repeat(65) + '@example.org'},
    {correo: 'a'.repeat(64) + '@' + ('b'.repeat(63) + '.').repeat(2) + 'c'.repeat(58) + '.org'},
    {motivo: 'otro'}, {motivo: ['consulta']}, {mensaje: null}, {mensaje: ' \t\n '},
    {mensaje: 'texto\0'}, {mensaje: 'a'.repeat(1201)}
  ]) {
    const r = await contactar({...envio, ...cambio});
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), {message: 'contacto_invalido'});
  }
  assert.equal(red.mock.callCount(), 0);
});

test('acepta los tres motivos, un correo de 254 caracteres y mensajes de 1 a 1200 caracteres', async t => {
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(verificado));
  const correo = 'a'.repeat(64) + '@' + ('b'.repeat(63) + '.').repeat(2) + 'c'.repeat(57) + '.org';
  for (const [motivo, mensaje] of [['consulta', 'x'], ['correccion', 'Texto'], ['publicidad', '🌧'.repeat(1200)]]) {
    assert.equal((await contactar({...envio, correo, motivo, mensaje})).status, 201);
  }
});

test('un desafío de contacto exige su propia acción, dominio e ID y no sirve para reportar', async t => {
  let resultado;
  const red = t.mock.method(globalThis, 'fetch', () => Response.json(resultado));
  for (const cambio of [{action: 'reportar'}, {hostname: 'otro.example'}, {cdata: 'otro'}, {success: false}]) {
    resultado = {...verificado, ...cambio};
    assert.equal((await contactar()).status, 403);
  }
  resultado = verificado;
  assert.equal((await pedir()).status, 403);
  assert.equal(red.mock.callCount(), 5);
});

test('contacto sólo expone el límite horario y no registra datos privados ante fallos', async t => {
  let respuesta;
  const registro = t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', url => {
    if (!url.startsWith(supabaseURL)) return Response.json(verificado);
    if (!respuesta) throw new Error(contacto.correo);
    return respuesta;
  });
  for (const [message, estado, esperado] of [
    ['limite_horario', 429, 'limite_horario'], ['zona_repetida', 502, 'envio_fallido'],
    [contacto.mensaje, 502, 'envio_fallido'], [null, 503, 'envio_fallido']
  ]) {
    respuesta = message && Response.json({message, details: contacto.correo}, {status: 400});
    const r = await contactar();
    assert.equal(r.status, estado);
    assert.deepEqual(await r.json(), {message: esperado});
  }
  assert.equal(registro.mock.callCount(), 0);
});
