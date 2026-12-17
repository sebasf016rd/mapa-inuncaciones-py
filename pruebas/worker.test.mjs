import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.mjs';
import { sitio, supabaseURL } from '../demo/comunidad/config.js';

const env = { TURNSTILE_SECRET: 'prueba', REPORTES_CLAVE: 'prueba-interna' };
const dato = {
  id: 'd5784bb7-7999-41c5-9895-da7da7a5c409', fila: -21864, columna: -41873,
  incidente: 'camino', via: 'parcial', origen: 'manual', descripcion: null
};
const cuerpo = { ...dato, respuesta: 'desafio' };
const exito = { success: true, hostname: new URL(sitio).hostname, action: 'reportar', cdata: dato.id };
function pedir(datos = cuerpo, origen = sitio, metodo = 'POST', claves = env) {
  const body = metodo === 'POST' ? JSON.stringify(datos) : undefined;
  return worker.fetch(new Request(sitio + '/api/reportes', {
    method: metodo, body, headers: { Origin: origen, Authorization: 'Bearer sesion',
      'Content-Type': 'application/json', 'Content-Length': String(body?.length || 0) }
  }), claves);
}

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

test('conserva autor y límites, envía sólo los campos públicos y el detalle privado', async t => {
  const origen = 'https://sebasf016rd.github.io';
  const opciones = await pedir(null, origen, 'OPTIONS');
  assert.equal(opciones.headers.get('Access-Control-Allow-Origin'), origen);
  assert.equal(opciones.status, 204);
  let respuesta = new Response(null, {status: 201});
  const red = t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? respuesta : Response.json({...exito, hostname: new URL(origen).hostname}));
  const r = await pedir({...cuerpo, revision: 'aprobado', autor: 'otro', lat: 1}, origen);
  assert.equal(r.status, 201);
  assert.equal(red.mock.callCount(), 2);
  const [validacion, alta] = red.mock.calls.map(c => c.arguments[1]);
  assert.deepEqual(Object.fromEntries(validacion.body), {secret: env.TURNSTILE_SECRET, response: 'desafio'});
  assert.deepEqual(JSON.parse(alta.body), dato);
  assert.equal(alta.headers.Authorization, 'Bearer sesion');
  assert.equal(alta.headers['X-Verificacion-Mapa'], env.REPORTES_CLAVE);
  for (const message of ['zona_repetida', 'limite_horario']) {
    respuesta = Response.json({ message }, {status: 400});
    const limitado = await pedir(cuerpo, origen);
    assert.equal(limitado.status, 429);
    assert.equal((await limitado.json()).message, message);
  }
});
