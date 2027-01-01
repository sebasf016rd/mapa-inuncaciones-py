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
function pedir(datos = cuerpo, origen = sitio, metodo = 'POST', claves = env, cabeceras = {}, ruta = '/api/reportes', ctx) {
  const body = metodo === 'POST' ? JSON.stringify(datos) : undefined;
  const destino = claves.CANAL === 'produccion' ? principal : sitio;
  return worker.fetch(new Request(destino + ruta, {
    method: metodo, body, headers: { Origin: origen, Authorization: 'Bearer sesion',
      'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body || '')), ...cabeceras }
  }), claves, ctx);
}

function contactar(datos = envio, origen = sitio, metodo = 'POST', claves = env, cabeceras = {}, ctx) {
  return pedir(datos, origen, metodo, claves, cabeceras, '/api/contacto', ctx);
}

function avisos(t, enviar = async () => {}) {
  const send = t.mock.fn(enviar);
  const tareas = [];
  const ctx = { waitUntil(tarea) { tareas.push(tarea); } };
  const claves = { ...produccion, EMAIL: {send}, CONTACTO_DESTINOS: 'equipo@example.org' };
  return {claves, ctx, tareas, send};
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
    const guardado = JSON.parse(alta.body);
    assert.deepEqual(guardado, {...contacto, id: guardado.id});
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

test('el ID de un contacto guardado sale también de lo que dice: con otro texto es otro mensaje', async t => {
  const guardados = [], red = t.mock.method(globalThis, 'fetch', (url, o) => {
    if (!url.startsWith(supabaseURL)) return Response.json({...verificado, cdata: esperado, hostname: host});
    guardados.push(JSON.parse(o.body).id);
    return new Response(null, {status: 201});
  });
  let esperado = envio.id, host = verificado.hostname;
  const mandar = async (cambio = {}, ...resto) => { assert.equal((await contactar({...envio, ...cambio}, ...resto)).status, 201); return guardados.at(-1); };
  const uno = await mandar();
  // Un UUID válido, que no es el del formulario. La verificación se sigue comparando con el del formulario.
  assert.match(uno, /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(await mandar({mensaje: `  ${envio.mensaje}\n`}), uno, 'los espacios de las puntas no se guardan');
  const otros = [await mandar({mensaje: 'Otro texto'}), await mandar({correo: 'otra@example.org'}), await mandar({motivo: 'publicidad'})];
  esperado = 'b5784bb7-7999-41c5-9895-da7da7a5c409';
  otros.push(await mandar({id: esperado}));
  esperado = envio.id;
  host = new URL(principal).hostname;
  otros.push(await mandar({}, principal, 'POST', produccion));
  assert.equal(new Set([uno, ...otros]).size, 6);
  // En un reporte se guarda el ID que llega.
  red.mock.mockImplementation((url, o) => url.startsWith(supabaseURL) ? (guardados.push(JSON.parse(o.body).id), new Response(null, {status: 201})) : Response.json(exito));
  assert.equal((await pedir()).status, 201);
  assert.equal(guardados.at(-1), dato.id);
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

const verificadoEnProduccion = {...verificado, hostname: new URL(principal).hostname};

test('ninguna demo envía avisos aunque se configuren las credenciales de correo', async t => {
  const {claves, ctx, tareas, send} = avisos(t);
  let host;
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json({...verificado, hostname: host}));
  for (const origen of [sitio, github]) {
    host = new URL(origen).hostname;
    const r = await contactar({...envio, canal: 'produccion'}, origen, 'POST', {...claves, CANAL: 'demo'}, {}, ctx);
    assert.equal(r.status, 201);
  }
  assert.equal(tareas.length, 0);
  assert.equal(send.mock.callCount(), 0);
});

test('contacto rechaza direcciones múltiples e inyecciones de cabeceras antes de verificar o avisar', async t => {
  const {claves, ctx, tareas, send} = avisos(t);
  const red = t.mock.method(globalThis, 'fetch', () => assert.fail('llamada de red'));
  for (const correo of ['ana@example.org,otra@example.org', 'ana@example.org\r\nBcc: otra@example.org']) {
    const r = await contactar({...envio, correo}, principal, 'POST', claves, {}, ctx);
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), {message: 'contacto_invalido'});
  }
  assert.equal(red.mock.callCount(), 0);
  assert.equal(tareas.length, 0);
  assert.equal(send.mock.callCount(), 0);
});

for (const [motivo, etiqueta] of [
  ['consulta', 'Consulta general'], ['correccion', 'Corrección de datos'], ['publicidad', 'Publicidad']
]) {
  test(`${etiqueta} en producción envía avisos individuales con respuesta al visitante`, async t => {
    const {claves, ctx, tareas, send} = avisos(t);
    claves.CONTACTO_DESTINOS = ' equipo@example.org , , inválido, EQUIPO@example.org, otro+mapa@example.org, a@b';
    t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
      ? new Response(null, {status: 201})
      : Response.json(verificadoEnProduccion));
    const ajeno = 'ajeno@example.org';
    const datos = {...envio, motivo, origen: 'falso', CONTACTO_DESTINOS: contacto.correo,
      to: ajeno, from: ajeno, cc: ajeno, bcc: ajeno, replyTo: ajeno, subject: 'Falso', headers: {'Reply-To': ajeno}};
    const r = await contactar(datos, principal, 'POST', claves, {}, ctx);
    assert.equal(r.status, 201);
    assert.equal(await r.text(), '');
    assert.equal(tareas.length, 1);
    await Promise.all(tareas);
    const enlace = 'https://supabase.com/dashboard/project/ednqlbtpltyflissutgn/editor/17706';
    const subject = 'Nuevo mensaje de contacto · Sitio principal';
    const correos = send.mock.calls.map(c => c.arguments[0]);
    assert.deepEqual(correos, ['equipo@example.org', 'otro+mapa@example.org'].map(to => ({
      from: {email: 'contacto@avisos.mapainundacionespy.org', name: 'Mapa de inundaciones'},
      to, replyTo: contacto.correo, subject,
      text: `${subject}\n\nCorreo: ${contacto.correo}\nMotivo: ${etiqueta}\n\n` +
        `Mensaje:\n${contacto.mensaje}\n\nAbrir la bandeja en Supabase: ${enlace}`,
      html: `<p>${subject}</p><p><strong>Correo:</strong> ${contacto.correo}<br>` +
        `<strong>Motivo:</strong> ${etiqueta}</p><p><strong>Mensaje:</strong><br>${contacto.mensaje}</p>` +
        `<p><a href="${enlace}">Abrir la bandeja en Supabase</a></p>`
    })));
  });
}

test('el aviso conserva todo el texto guardado y escapa el correo y el mensaje en HTML', async t => {
  const {claves, ctx, tareas, send} = avisos(t);
  const red = t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(verificadoEnProduccion));
  const correo = "Ana&O'Neil+mapa@example.org";
  const inicio = `<img src=x onerror="alert(1)">\r\n\r\n'Río' & lluvia\nÚltima línea\r`;
  const final = '🌧'.repeat(1200 - [...inicio].length);
  const mensaje = inicio + final;
  const datos = {...envio, correo, mensaje: `  ${mensaje}\n`};
  const r = await contactar(datos, principal, 'POST', claves, {}, ctx);
  assert.equal(r.status, 201);
  await Promise.all(tareas);
  const guardado = JSON.parse(red.mock.calls[1].arguments[1].body);
  assert.deepEqual(guardado, {...contacto, id: guardado.id, correo, mensaje});
  const aviso = send.mock.calls[0].arguments[0];
  assert.equal(aviso.replyTo, correo);
  assert.ok(aviso.text.includes(`Correo: ${correo}\n`));
  assert.ok(aviso.text.includes(`Mensaje:\n${mensaje}\n\nAbrir la bandeja`));
  assert.ok(aviso.html.includes('Ana&amp;O&#39;Neil+mapa@example.org'));
  assert.ok(aviso.html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;<br><br>' +
    `&#39;Río&#39; &amp; lluvia<br>Última línea<br>${final}</p>`));
  assert.doesNotMatch(aviso.html, /<img|mailto:/i);
});

test('contacto devuelve 201 sin esperar el correo y aísla los fallos sin exponer datos ni reintentar', async t => {
  const pendiente = Promise.withResolvers();
  const {claves, ctx, tareas, send} = avisos(t, ({to}) => {
    if (to === 'uno@example.org') return pendiente.promise;
    if (to === 'dos@example.org') throw new Error(to);
    return Promise.resolve();
  });
  claves.CONTACTO_DESTINOS = 'uno@example.org,dos@example.org,tres@example.org';
  const registro = t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(verificadoEnProduccion));
  const r = await contactar(envio, principal, 'POST', claves, {}, ctx);
  assert.equal(r.status, 201);
  assert.equal(tareas.length, 1);
  assert.equal(send.mock.callCount(), 3);
  pendiente.reject(new Error(contacto.correo));
  await Promise.all(tareas);
  assert.deepEqual(send.mock.calls.map(c => c.arguments[0].to), claves.CONTACTO_DESTINOS.split(','));
  assert.deepEqual(registro.mock.calls.map(c => c.arguments), [
    [{evento: 'fallo_aviso_contacto'}], [{evento: 'fallo_aviso_contacto'}]
  ]);
});

test('un fallo al programar el aviso conserva el 201 y sólo registra el evento', async t => {
  const {claves} = avisos(t);
  const ctx = { waitUntil() { throw new Error(contacto.mensaje); } };
  const registro = t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(verificadoEnProduccion));
  const r = await contactar(envio, principal, 'POST', claves, {}, ctx);
  assert.equal(r.status, 201);
  assert.deepEqual(registro.mock.calls.map(c => c.arguments), [[{evento: 'fallo_aviso_contacto'}]]);
});

test('sin correo o destinos válidos se guarda el contacto sin programar avisos', async t => {
  const {claves, ctx, tareas, send} = avisos(t);
  t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(verificadoEnProduccion));
  for (const cambio of [{EMAIL: undefined}, {CONTACTO_DESTINOS: undefined}, {CONTACTO_DESTINOS: ''},
    {CONTACTO_DESTINOS: ' , no-es-correo, ana@example.org\r\nBcc: otro@example.org'}]) {
    assert.equal((await contactar(envio, principal, 'POST', {...claves, ...cambio}, {}, ctx)).status, 201);
  }
  assert.equal(tareas.length, 0);
  assert.equal(send.mock.callCount(), 0);
});

test('los reportes y los contactos sin verificar o sin guardar no programan avisos', async t => {
  const {claves, ctx, tareas, send} = avisos(t);
  let prueba = {...exito, hostname: new URL(principal).hostname};
  t.mock.method(globalThis, 'fetch', url => {
    if (!url.startsWith(supabaseURL)) return Response.json(prueba);
    if (url.endsWith('/reportes_vecinales')) return new Response(null, {status: 201});
    return Response.json({message: 'limite_horario'}, {status: 400});
  });
  assert.equal((await pedir({...cuerpo, motivo: 'consulta'}, principal, 'POST', claves, {}, '/api/reportes', ctx)).status, 201);
  assert.equal((await contactar(envio, principal, 'POST', claves, {}, ctx)).status, 403);
  prueba = verificadoEnProduccion;
  assert.equal((await contactar(envio, principal, 'POST', claves, {}, ctx)).status, 429);
  assert.equal(tareas.length, 0);
  assert.equal(send.mock.callCount(), 0);
});

test('reenvía CF-Connecting-IP a Siteverify, respeta LIMITE_IP y exige cuerpo válido sin NUL', async t => {
  const red = t.mock.method(globalThis, 'fetch', url => url.startsWith(supabaseURL)
    ? new Response(null, {status: 201}) : Response.json(exito));
  const opts = await pedir(null, sitio, 'OPTIONS', env);
  assert.equal(opts.headers.get('Access-Control-Max-Age'), '600');
  assert.equal(opts.headers.get('X-Content-Type-Options'), 'nosniff');

  // Descripción con NUL y Content-Length inválido se rechazan antes de la red.
  assert.equal((await pedir({ ...cuerpo, descripcion: 'agua\0' })).status, 400);
  assert.equal((await pedir(cuerpo, sitio, 'POST', env, { 'Content-Length': 'abc' })).status, 413);
  const grande = new Request(sitio + '/api/reportes', {
    method: 'POST',
    body: JSON.stringify({ ...cuerpo, descripcion: 'x'.repeat(9000) }),
    headers: { Origin: sitio, Authorization: 'Bearer sesion', 'Content-Type': 'Application/JSON; charset=utf-8' }
  });
  assert.equal((await worker.fetch(grande, env)).status, 413);
  assert.equal(red.mock.callCount(), 0);

  // Cuerpo válido sin Content-Length, Content-Type en mayúsculas, 400 emojis y CF-Connecting-IP.
  const valido = new Request(sitio + '/api/reportes', {
    method: 'POST',
    body: JSON.stringify({ ...cuerpo, descripcion: '🌧'.repeat(400) }),
    headers: {
      Origin: sitio, Authorization: 'Bearer sesion',
      'Content-Type': 'Application/JSON; charset=utf-8', 'CF-Connecting-IP': '198.51.100.7'
    }
  });
  const ok = await worker.fetch(valido, env);
  assert.equal(ok.status, 201);
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(Object.fromEntries(red.mock.calls[0].arguments[1].body), {
    secret: env.TURNSTILE_SECRET, response: 'desafio', remoteip: '198.51.100.7'
  });

  // El límite por IP bloquea con 429 antes de llamar a Turnstile o Supabase.
  const llamadasPrevias = red.mock.callCount();
  const bloqueado = await pedir(cuerpo, sitio, 'POST',
    { ...env, LIMITE_IP: { limit: async () => ({ success: false }) } },
    { 'CF-Connecting-IP': '198.51.100.7' });
  assert.equal(bloqueado.status, 429);
  assert.deepEqual(await bloqueado.json(), { message: 'limite_horario' });
  assert.equal(red.mock.callCount(), llamadasPrevias);
});

// La base rechaza un ID repetido con este error: el mensaje anterior se había guardado.
const repetido = () => Response.json({code: '23505', details: null, hint: null, message: 'duplicate key value violates unique constraint "mensajes_contacto_pkey"'}, {status: 409});

// Una caché como la de un centro de datos, con las marcas de los avisos que salieron.
function conCache(t) {
  const marcas = new Map();
  t.after(() => { delete globalThis.caches; });
  globalThis.caches = {default: {match: async clave => marcas.get(clave), put: async (clave, r) => { marcas.set(clave, r); }}};
  return marcas;
}
// Una base que no guarda dos veces el mismo ID. Devuelve lo guardado.
function conBase(t) {
  const filas = new Map();
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (String(url).includes('siteverify')) return Response.json(verificadoEnProduccion);
    const fila = JSON.parse(o.body);
    if (filas.has(fila.id)) return repetido();
    filas.set(fila.id, fila);
    return new Response(null, {status: 201});
  });
  return filas;
}

test('un aviso que falló no se da por enviado: al reintentar se manda solo a quien le falta', async t => {
  const marcas = conCache(t), filas = conBase(t), registro = t.mock.method(console, 'error', () => {});
  let fallan = ['equipo@example.org', 'otra@example.org'];
  const {claves, ctx, tareas, send} = avisos(t, async ({to}) => { if (fallan.includes(to)) throw new Error('correo'); });
  claves.CONTACTO_DESTINOS = 'equipo@example.org,otra@example.org';
  const mandar = async () => {
    const antes = send.mock.callCount(), {status} = await contactar(envio, principal, 'POST', claves, {}, ctx);
    await Promise.all(tareas);
    return [status, send.mock.calls.slice(antes).map(c => c.arguments[0].to), marcas.size];
  };
  assert.deepEqual(await mandar(), [201, ['equipo@example.org', 'otra@example.org'], 0]);
  fallan = ['otra@example.org'];
  assert.deepEqual(await mandar(), [201, ['equipo@example.org', 'otra@example.org'], 1]);
  fallan = [];
  assert.deepEqual(await mandar(), [201, ['otra@example.org'], 2]);
  assert.deepEqual(await mandar(), [201, [], 2]);
  assert.deepEqual([filas.size, registro.mock.callCount()], [1, 3]);
  // Las marcas no dejan ver a quién se le avisó, y vencen.
  for (const [clave, r] of marcas) {
    assert.match(clave, /^https:\/\/mapainundacionespy\.org\/api\/contacto\/[a-f0-9-]{36}$/);
    assert.equal(r.headers.get('Cache-Control'), 'max-age=86400');
  }
});

test('la marca de un aviso se pone recién cuando el correo salió', async t => {
  const marcas = conCache(t), pendiente = Promise.withResolvers();
  conBase(t);
  const {claves, ctx, tareas, send} = avisos(t, () => pendiente.promise);
  const mandar = async () => (await contactar(envio, principal, 'POST', claves, {}, ctx)).status;
  assert.equal(await mandar(), 201);
  assert.deepEqual([send.mock.callCount(), marcas.size], [1, 0]);
  // Si el reintento llega mientras se manda el primero no se sabe si va a salir: se avisa otra vez.
  assert.equal(await mandar(), 201);
  while (send.mock.callCount() < 2) await new Promise(setImmediate);
  assert.equal(marcas.size, 0);
  pendiente.resolve();
  await Promise.all(tareas);
  assert.equal(marcas.size, 1);
});

test('el mismo ID con otro texto se guarda y se avisa aparte: nunca se confirma algo que no quedó', async t => {
  const filas = conBase(t), {claves, ctx, tareas, send} = avisos(t);
  // En el mismo centro de datos, y después en otro que no tiene las marcas.
  for (const otro of [false, true]) {
    if (!otro) conCache(t); else globalThis.caches.default = {match: async () => undefined, put: async () => {}};
    for (const mensaje of ['Primer texto', 'Segundo texto']) {
      assert.equal((await contactar({...envio, mensaje}, principal, 'POST', claves, {}, ctx)).status, 201);
      await Promise.all(tareas);
      assert.ok([...filas.values()].some(f => f.mensaje === mensaje), mensaje);
      assert.ok(send.mock.calls.at(-1).arguments[0].text.includes(`Mensaje:\n${mensaje}\n`));
    }
  }
  assert.deepEqual([[...filas.values()].map(f => f.mensaje), send.mock.callCount()], [['Primer texto', 'Segundo texto'], 4]);
});

test('reintentar un contacto que se había guardado lo da por recibido y avisa una sola vez', async t => {
  const guardados = conCache(t);
  let base;
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('siteverify') ? Response.json(verificadoEnProduccion) : base());
  const {claves, ctx, tareas, send} = avisos(t);
  const mandar = async () => { const {status} = await contactar(envio, principal, 'POST', claves, {}, ctx); await Promise.all(tareas); return [status, send.mock.callCount()]; };
  // Se guardó, pero la respuesta de la base no llegó al Worker: todavía no se avisó a nadie.
  base = () => { throw new Error('se cortó'); };
  assert.deepEqual(await mandar(), [503, 0]);
  base = repetido;
  assert.deepEqual(await mandar(), [201, 1]);
  assert.deepEqual(await mandar(), [201, 1]);
  // Se guardó y se avisó, y lo que se perdió fue la respuesta al navegador.
  guardados.clear();
  base = () => new Response(null, {status: 201});
  assert.deepEqual(await mandar(), [201, 2]);
  base = repetido;
  assert.deepEqual(await mandar(), [201, 2]);
  // Sin la caché, o si falla, es mejor avisar dos veces que ninguna.
  globalThis.caches.default = {match: async () => { throw new Error('caché'); }, put: async () => { throw new Error('caché'); }};
  assert.deepEqual(await mandar(), [201, 3]);
  delete globalThis.caches;
  assert.deepEqual(await mandar(), [201, 4]);
});

test('un ID repetido solo se da por recibido en contacto', async t => {
  let base;
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('siteverify')
    ? Response.json(base.reporte ? exito : verificado) : base.respuesta());
  base = {reporte: true, respuesta: repetido};
  const r = await pedir();
  assert.deepEqual([r.status, await r.json()], [502, {message: 'envio_fallido'}]);
  // Otro conflicto, o el mismo código con otro estado, no son un mensaje guardado.
  for (const respuesta of [() => Response.json({code: '23503'}, {status: 409}), () => Response.json({code: '23505'}, {status: 400}), () => new Response('', {status: 409})]) {
    base = {respuesta};
    assert.equal((await contactar()).status, 502);
  }
});

const ayuda = {id: dato.id, tipo: 'refugio', nombre: '   Club de prueba   ', lugar: 'Ciudad',
  lat: -25.325, lon: -57.643, detalle: '  ', respuesta: 'test'};
const proponer = (p, canal = demo) => pedir(p, canal === demo ? sitio : principal, 'POST', canal, {}, '/api/ayuda');

test('los dos mapas requieren un lugar válido y un desafío de ayuda', async t => {
  const red = t.mock.method(globalThis, 'fetch', async () => Response.json(exito));
  assert.equal((await pedir(ayuda, sitio, 'POST', produccion, {}, '/api/ayuda')).status, 403);
  for (const invalido of [{tipo:'camino'}, {nombre:'  '}, {lugar:'a'}, {lat:0}, {lon:'-56'},
    {detalle:'a'.repeat(301)}, {nombre:'a'.repeat(101)}, {lugar:'A\0B'}]) {
    assert.equal((await proponer({...ayuda, ...invalido})).status, 400);
  }
  assert.equal(red.mock.callCount(), 0);
  assert.equal((await proponer(ayuda)).status, 403, 'un token de inundaciones no sirve');
  assert.equal(red.mock.callCount(), 1);
});

for (const destino of [demo, produccion]) test('la propuesta va a revisión solo en ' + destino.CANAL, async t => {
  const altas = [];
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    if (!url.startsWith(supabaseURL)) return Response.json({...exito, action:'ayuda', hostname:new URL(destino === demo ? sitio : principal).hostname});
    assert.equal(url, supabaseURL + '/rest/v1/puntos_ayuda');
    assert.equal(opts.headers['X-Canal-Mapa'], destino.CANAL);
    assert.equal(opts.headers['X-Verificacion-Mapa'], destino.REPORTES_CLAVE);
    const fila = JSON.parse(opts.body);
    const repetido = altas.some(a => a.id === fila.id);
    altas.push(fila);
    return repetido ? Response.json({code:'23505'}, {status:409}) : new Response(null, {status:201});
  });
  for (const tipo of ['refugio','refugio','donacion']) {
    const r = await proponer({...ayuda, tipo, autor:'otro', canal:destino === demo ? 'produccion' : 'demo', revision:'aprobado', visto:'2030-01-01', via:'cortada'}, destino);
    assert.equal(r.status, 201);
    const {id,...fila} = altas.at(-1);
    assert.deepEqual(fila,{tipo, nombre:'Club de prueba', lugar:'Ciudad', lat:ayuda.lat, lon:ayuda.lon, detalle:null});
    assert.notEqual(id, ayuda.id);
  }
  assert.equal(altas[0].id, altas[1].id);
  assert.notEqual(altas[1].id, altas[2].id);
});
