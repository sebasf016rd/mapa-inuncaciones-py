// Electricidad, sin llamadas a servicios externos.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.mjs';
import { sitio } from '../demo/comunidad/config.js';

const MINUTO = 60000, HORA = 60 * MINUTO;
const AHORA = Date.UTC(2026, 11, 20, 2);
const API = 'https://whllvpsufbhwyethggkf.supabase.co/rest/v1/';
const CONFIG = 'window.CONFIG={SUPABASE_URL:"https://whllvpsufbhwyethggkf.supabase.co",SUPABASE_ANON_KEY:"clave-publica"};';
const BARRIOS = 'window.BARRIOS={"features":[{"properties":{"nombre":"Barrio","id":"0000001","ciudad":"Ciudad"},' +
  '"geometry":{"type":"Polygon","coordinates":[[[-57.5,-25.4],[-57.6,-25.4],[-57.5,-25.2],[-57.5,-25.4]]]}}]};';
const hace = ms => new Date(AHORA - ms).toISOString().replace('Z', '+00:00');
// La vista pública entrega primero los reportes más nuevos.
const filas = lista => lista.map((r, i) => ({id: 9000 - i, lat: -25.311, lng: -57.601, luz: false, ...r}));

// Reloj fijo, caché vacía y red simulada. `red` atiende todo menos la configuración pública.
function preparar(t, red) {
  t.mock.timers.enable({apis: ['Date'], now: AHORA});
  const guardado = new Map(), tareas = [];
  globalThis.caches = {default: {
    match: async llave => guardado.get(llave)?.clone(),
    put: async (llave, respuesta) => { guardado.set(llave, respuesta); }
  }};
  t.after(() => { delete globalThis.caches; });
  const pedidos = t.mock.method(globalThis, 'fetch', async (url, opciones) => {
    assert.equal(opciones.redirect, 'manual');
    return url === 'https://mapaemergencia.org/config.js' ? new Response(CONFIG) : red(new URL(url), opciones);
  });
  const pedir = async (ruta, opciones, env = {}, base = sitio) => {
    const r = await worker.fetch(new Request(base + ruta, opciones), env, {waitUntil: tarea => tareas.push(tarea)});
    await Promise.all(tareas.splice(0));
    return r;
  };
  return {pedir, pedidos, guardado, leer: async ruta => (await pedir('/api/luz/' + ruta)).json()};
}

test('una lectura sirve a todos los períodos, se conserva ante un fallo y caduca a los 15 minutos', async t => {
  let falla = false;
  const {pedir, pedidos, leer} = preparar(t, (url, opciones) => {
    if (falla) throw new Error('sin red');
    assert.equal(url.origin + url.pathname, API + 'ultimos');
    assert.equal(opciones.headers.apikey, 'clave-publica');
    assert.equal(url.searchParams.get('select'), 'id,created_at,lat,lng,luz,barrio_id');
    assert.equal(url.searchParams.get('created_at'), 'gt.' + new Date(AHORA - 24 * HORA).toISOString());
    return Response.json(filas([{created_at: hace(2 * MINUTO)}, {created_at: hace(119 * MINUTO), luz: true}]));
  });
  const respuesta = await pedir('/api/luz/externa?horas=2');
  assert.equal(respuesta.headers.get('Cache-Control'), 'no-store');
  const datos = await respuesta.json();
  assert.equal(Date.parse(datos.ahora), AHORA);
  assert.deepEqual(datos.zonas, [{fila: -5063, columna: -11521, con_luz: 1, sin_luz: 1,
    ultimo: new Date(AHORA - 2 * MINUTO).toISOString(), vence: new Date(AHORA + MINUTO).toISOString()}]);
  assert.match(datos.fuente, /mapaemergencia\.org/);
  assert.match(datos.licencia, /creativecommons\.org\/licenses\/by\/4\.0\//);
  assert.match(datos.atribucion, /Mapa de Emergencia/);
  assert.equal(datos.valido_hasta, new Date(AHORA + 15 * MINUTO).toISOString());
  assert.equal(datos.reintento, false);
  t.mock.timers.setTime(AHORA + MINUTO);
  const siguiente = await leer('externa?horas=2');
  assert.equal(siguiente.zonas[0].con_luz, 0);
  assert.equal(Date.parse(siguiente.ahora), AHORA + MINUTO);
  assert.equal(siguiente.consulta, datos.consulta);
  assert.equal((await leer('externa')).zonas[0].con_luz, 1);
  assert.equal(pedidos.mock.callCount(), 2);
  falla = true;
  t.mock.timers.setTime(AHORA + 10 * MINUTO);
  assert.equal((await leer('externa')).reintento, true);
  assert.equal(pedidos.mock.callCount(), 4);
  // Tras un fallo se espera 2 minutos antes de volver a pedir.
  t.mock.timers.setTime(AHORA + 11 * MINUTO);
  assert.equal((await leer('externa')).zonas.length, 1);
  assert.equal(pedidos.mock.callCount(), 4);
  t.mock.timers.setTime(AHORA + 15 * MINUTO);
  const vencida = await pedir('/api/luz/externa');
  assert.equal(vencida.status, 503);
  assert.deepEqual(await vencida.json(), {error: 'fuente_no_disponible'});
  assert.equal(pedidos.mock.callCount(), 6);
});

test('cuatro períodos, totales recientes y barrio con tres reportes', async t => {
  const {pedidos, leer} = preparar(t, () => Response.json(filas([1, 2, 6, 12, 24].map(h => (
    {created_at: hace(h * HORA), luz: h !== 1, barrio_id: h < 12 ? '0000001' : null})))));
  const barrio = {'0000001': {n: 3, sin: 33, ultimo: new Date(AHORA - HORA).toISOString()}};
  // Fuera de un barrio con tres reportes, cada reporte queda como zona suelta.
  // Los totales cuentan solo las últimas 3 h: los reportes de hace 1 y 2 h, o solo el primero en 2 h.
  for (const [horas, n, sueltos] of [[2, 1, [1, 0]], [6, 2, [1, 1]], [12, 3, null], [24, 4, [0, 1]]]) {
    const datos = await leer('externa?horas=' + horas);
    assert.equal(datos.horas, horas);
    assert.equal(Date.parse(datos.recientes_hasta), AHORA + HORA);
    assert.equal(datos.barrios_hasta, n < 3 ? null : new Date(AHORA + (horas - 6) * HORA).toISOString());
    assert.deepEqual(datos.recientes, {sin_luz: 1, con_luz: +(horas > 2)});
    assert.equal(datos.zonas[0].con_luz, n - 1);
    assert.deepEqual(datos.barrios, n < 3 ? {} : barrio);
    assert.deepEqual(datos.sueltas.map(z => [z.sin_luz, z.con_luz]), sueltos ? [sueltos] : []);
    assert.equal('filas' in datos, false);
  }
  assert.equal(pedidos.mock.callCount(), 2);
});

test('al bajar del mínimo caduca el barrio y los reportes restantes se ven como zonas', async t => {
  const {leer} = preparar(t, () => Response.json(filas([1, 2, 24 * 60 - 1].map(m => ({
    created_at: hace(m * MINUTO), barrio_id: '0000001'
  })))));
  const antes = await leer('externa');
  assert.equal(Date.parse(antes.barrios_hasta), AHORA + MINUTO);
  assert.equal(Date.parse(antes.recientes_hasta), AHORA + 178 * MINUTO);
  assert.deepEqual(antes.sueltas, []);
  t.mock.timers.setTime(AHORA + MINUTO);
  const despues = await leer('externa');
  assert.equal(despues.barrios_hasta, null);
  assert.equal(despues.sueltas[0].sin_luz, 2);
  assert.deepEqual(despues.barrios, {});
});

test('pagina con cursor y descarta la lectura ante un reporte fuera de formato', async t => {
  const pagina = filas(Array.from({length: 1000}, () => ({created_at: hace(HORA)})));
  let respuestas;
  const {pedir, pedidos, guardado, leer} = preparar(t, url => {
    const cursor = url.searchParams.get('id');
    return Response.json(respuestas[cursor ?? ''] ?? assert.fail('cursor inesperado: ' + cursor));
  });
  respuestas = {'': pagina, 'lt.8001': filas([{created_at: hace(HORA)}]).map(r => ({...r, id: 8000}))};
  assert.deepEqual((await leer('externa')).recientes, {sin_luz: 1001, con_luz: 0});
  assert.equal(pedidos.mock.callCount(), 3);
  // Una fuente sin reportes no equivale a un fallo.
  guardado.clear();
  respuestas = {'': []};
  assert.deepEqual((await leer('externa')).zonas, []);
  const valido = {created_at: hace(HORA)};
  for (const malas of [
    {'': pagina, 'lt.8001': filas([valido]).map(r => ({...r, id: 8001}))},
    {'': {message: 'error'}}, {'': filas([{...valido, lat: -27.333}])}, {'': filas([{...valido, lng: '-57.601'}])},
    {'': filas([{...valido, luz: 'false'}])}, {'': filas([{created_at: '2026-12-20T01:00:00'}])},
    {'': filas([{created_at: hace(-3 * MINUTO)}])}, {'': filas([{...valido, barrio_id: '12345678901'}])},
    {'': filas([{...valido, barrio_id: 1234567}])}, {'': filas([valido]).map(r => ({...r, id: '9000'}))}
  ]) {
    guardado.clear();
    respuestas = malas;
    assert.equal((await pedir('/api/luz/externa')).status, 503, JSON.stringify(malas).slice(0, 200));
  }
});

test('la cartografía se lee como datos y se descarga una vez', async t => {
  let texto = BARRIOS;
  const {pedir, pedidos, guardado, leer} = preparar(t, url => {
    assert.equal(url.href, 'https://mapaemergencia.org/barrios.js?v=ga1');
    return new Response(texto);
  });
  const datos = await leer('barrios');
  assert.deepEqual(datos.barrios, {'0000001': {nombre: 'Barrio', ciudad: 'Ciudad',
    anillos: [[[-57.5, -25.4], [-57.6, -25.4], [-57.5, -25.2], [-57.5, -25.4]]]}});
  assert.match(datos.cartografia, /INE/);
  assert.match(datos.fuente, /mapaemergencia\.org/);
  assert.equal(datos.valido_hasta, new Date(AHORA + 7 * 24 * HORA).toISOString());
  t.mock.timers.setTime(AHORA + 23 * HORA);
  assert.deepEqual((await leer('barrios')).barrios, datos.barrios);
  assert.equal(pedidos.mock.callCount(), 1);
  for (const malo of [BARRIOS + 'alert(1);', BARRIOS.replace('[-57.5,-25.2],', ''), BARRIOS.replace('-25.2', '-27.3'),
    BARRIOS.replace('-57.6', '"-57.6"'), BARRIOS.replace('"0000001"', '"1"'), BARRIOS.replace('Polygon', 'MultiPolygon'),
    'window.BARRIOS={"features":[]};']) {
    guardado.clear();
    texto = malo;
    assert.equal((await pedir('/api/luz/barrios')).status, 503, malo.slice(-60));
  }
});

test('el histórico conserva porcentajes y solo electricidad', async t => {
  const entrada = {d: '2026-12-16', n: 1534, luz: 65, b: {'0000001': [9, 78, 22, 11]}};
  let dias = [entrada, {...entrada, d: '2026-12-11'}];
  const {pedir, guardado, leer} = preparar(t, (url, opciones) => {
    assert.equal(url.href, API + 'rpc/historico');
    assert.deepEqual([opciones.method, opciones.body, opciones.headers.apikey], ['POST', '{}', 'clave-publica']);
    return Response.json(dias);
  });
  const datos = await leer('historico');
  assert.equal(datos.dias[0].fecha, '2026-12-11');
  assert.deepEqual(datos.dias[1], {fecha: '2026-12-16', n: 1534, con: 65, barrios: {'0000001': {n: 9, sin: 78}}});
  assert.equal(datos.valido_hasta, new Date(AHORA + 2 * HORA).toISOString());
  for (const malo of [{b: {'0000001': [9, 101]}}, {b: {'0000001': [2, 50]}}, {d: '2026-02-30'}, {d: '16/12/2026'}, {luz: 101}]) {
    guardado.clear();
    dias = [{...entrada, ...malo}];
    assert.equal((await pedir('/api/luz/historico')).status, 503, JSON.stringify(malo));
  }
  guardado.clear();
  dias = [entrada, entrada];
  assert.equal((await pedir('/api/luz/historico')).status, 503);
});

test('solo lectura en los dos sitios: rechaza otros períodos, métodos y rutas', async t => {
  const {pedir, pedidos, guardado} = preparar(t, () => assert.fail('llamada de red'));
  for (const sitioPrueba of [[], [{CANAL: 'produccion'}, 'https://mapainundacionespy.org']]) {
    for (const horas of ['', '-1', '3', '2.0', '2&horas=24']) {
      assert.equal((await pedir('/api/luz/externa?horas=' + horas, undefined, ...sitioPrueba)).status, 400);
    }
    for (const ruta of ['externa', 'barrios', 'historico']) {
      assert.equal((await pedir('/api/luz/' + ruta, {method: 'POST', body: '{}'}, ...sitioPrueba)).status, 405);
    }
    for (const ruta of ['/api/luz', '/api/luz/', '/api/luz/otra', '/api/luz/cache/1/filas', '/api/luz/externa/']) {
      assert.equal((await pedir(ruta, undefined, ...sitioPrueba)).status, 404);
    }
  }
  assert.equal(pedidos.mock.callCount(), 0);
  assert.equal(guardado.size, 0);
});

test('el sitio principal responde lo mismo que la demo y guarda su propia lectura', async t => {
  const {pedir, pedidos, guardado} = preparar(t, () => new Response(BARRIOS));
  const demo = await pedir('/api/luz/barrios');
  const principal = await pedir('/api/luz/barrios', undefined, {CANAL: 'produccion'}, 'https://mapainundacionespy.org');
  assert.equal(principal.status, 200);
  assert.equal(principal.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await principal.json(), await demo.json());
  assert.deepEqual([...guardado.keys()].sort(), ['https://demo.mapainundacionespy.org/api/luz/cache/1/barrios',
    'https://mapainundacionespy.org/api/luz/cache/1/barrios']);
  assert.equal(pedidos.mock.callCount(), 2);
});
