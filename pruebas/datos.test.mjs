// La lectura de reportes vecinales, con respuestas inventadas: no usa la red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cualquiera, Elemento } from './dom-falso.mjs';

globalThis.location = {search: ''};
const lecturas = [];
let envio;
globalThis.fetch = async (url, opciones = {}) => {
  if (url.includes('/auth/')) return Response.json({access_token: 't', refresh_token: 'r', expires_in: 3600});
  if (url.includes('/api/reportes')) return envio();
  assert.equal(opciones.method ?? 'GET', 'GET');
  return new Promise(ok => lecturas.push(reportes => ok(Response.json(reportes))));
};
const { guardar, leerZonas, precargar } = await import('../demo/comunidad/datos.js');
const REPORTE = {fila: 1, columna: 1, via: 'cortada', creado: '2026-12-22T00:00:00Z'};
const enviar = () => guardar({...REPORTE, descripcion: ''}, null, {id: 'x', respuesta: 'y'});
const turno = () => new Promise(ok => setTimeout(ok));

test('después de enviar un reporte se lee de nuevo, aunque haya una lectura en curso', async () => {
  for (const [nombre, respuesta] of [['guardado', () => new Response('', {status: 201})], ['sin confirmar', () => { throw new TypeError('sin red'); }]]) {
    lecturas.length = 0;
    envio = respuesta;
    const vieja = leerZonas();
    assert.equal(leerZonas(), vieja, 'mientras tanto es la misma');
    await enviar().catch(() => {});
    const nueva = leerZonas();
    await turno();
    assert.equal(lecturas.length, 2, nombre);
    // La vieja termina primero y no se lleva a la que está en curso.
    lecturas[0]([]);
    assert.equal((await vieja).length, 0);
    assert.equal(leerZonas(), nueva);
    lecturas[1]([REPORTE]);
    assert.equal((await nueva)[0].reportes[0].via, 'cortada');
  }
});

test('la lectura que se adelantó al abrir la página tampoco vale después de enviar', async () => {
  lecturas.length = 0;
  envio = () => new Response('', {status: 201});
  precargar();
  await enviar();
  const nueva = leerZonas();
  await turno();
  assert.equal(lecturas.length, 2);
  lecturas[0]([]);
  lecturas[1]([REPORTE]);
  assert.equal((await nueva).length, 1);
});

const fecha = i => new Date(Date.parse(REPORTE.creado) - i * 1000).toISOString().replace('Z', '+00:00');
const filas = n => Array.from({length: n}, (_, i) => ({...REPORTE, via: 'sin_corte', creado: fecha(i)}));
function simular(t, lista, despues = () => {}) {
  const pedidos = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const q = new URL(url).searchParams;
    pedidos.push(q);
    const filtro = q.get('creado');
    const pagina = lista.filter(r => !filtro || (filtro.startsWith('lte.')
      ? r.creado <= filtro.slice(4) : r.creado < filtro.slice(3)));
    const desde = Number(q.get('offset'));
    const respuesta = Response.json(pagina.slice(desde, desde + Number(q.get('limit'))),
      {headers: {Date: 'Tue, 22 Dec 2026 00:00:00 GMT'}});
    despues(pedidos.length);
    return respuesta;
  });
  return pedidos;
}

test('un corte sigue en la segunda página aunque desaparezca o se agregue una fila de la primera', async t => {
  for (const quitar of [true, false]) {
    const lista = filas(500);
    lista.push({...REPORTE, fila: 2, creado: fecha(500)});
    const pedidos = simular(t, lista, numero => {
      if (numero === 1) quitar ? lista.shift() : lista.unshift({...REPORTE, creado: fecha(-1)});
    });
    const zonas = await leerZonas();
    assert.equal(zonas.completo, true);
    assert.equal(zonas.find(z => z.fila === 2)?.reportes[0].via, 'cortada');
    assert.equal(zonas[0].reportes.length, 500);
    assert.equal(pedidos.length, 2);
    assert.ok(pedidos.every(q => !q.has('offset') && !q.get('select').split(',').includes('id')));
    t.mock.restoreAll();
  }
});

test('el grupo que comparte fecha entre páginas se lee entero sin perder reportes idénticos', async t => {
  const lista = filas(499);
  const corte = {...REPORTE, creado: fecha(499)};
  lista.push(corte, {...corte}, {...corte, fila: 2}, {...corte, creado: fecha(500)});
  simular(t, lista);
  const zonas = await leerZonas();
  assert.equal(zonas.completo, true);
  assert.deepEqual(zonas.map(z => z.reportes.length), [502, 1]);
  assert.equal(zonas[0].reportes.filter(r => r.creado === corte.creado).length, 2);
});

test('una página entera con la misma fecha no bloquea la lectura ni promete cobertura completa', async t => {
  const lista = [...Array(501).fill(REPORTE), {...REPORTE, creado: fecha(1), fila: 2}];
  const pedidos = simular(t, lista);
  const zonas = await leerZonas();
  assert.equal(zonas.completo, false);
  assert.equal(zonas[1].fila, 2);
  assert.equal(pedidos.length, 2);
});

test('una lectura de 20 páginas es parcial y la siguiente lectura vacía sí es completa', async t => {
  const lista = filas(10001);
  const pedidos = simular(t, lista);
  assert.equal((await leerZonas()).completo, false);
  assert.equal(pedidos.length, 20);
  lista.length = 0;
  const vacia = await leerZonas();
  assert.equal(vacia.length, 0);
  assert.equal(vacia.completo, true);
});

// Misma interfaz que el mapa, con un reloj controlado y sin cargar Leaflet.
async function abrirMapa(t) {
  const {iniciar} = await import('../demo/comunidad/mapa.js');
  const leyenda = new Elemento(), ficha = new Elemento(), avisos = [];
  globalThis.document = Object.assign(new Elemento(), {createElement: tag => new Elemento(tag), querySelector: () => leyenda});
  globalThis.window = new Elemento();
  globalThis.L = cualquiera();
  const grupos = {poner(_, puntos) { this.puntos = puntos; }};
  const control = iniciar(cualquiera(), cualquiera(), {}, grupos, zonas => avisos.push(zonas));
  await control.actualizar();
  control.contar(2 / 800, 1 / 750, ficha);
  return {control, grupos, ficha, leyenda, avisos};
}

test('la ficha no asegura cero con una lectura parcial o fallida y distingue una lectura completa', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(REPORTE.creado)});
  const lista = Array(500).fill(REPORTE);
  simular(t, lista);
  const {control, ficha, leyenda, grupos} = await abrirMapa(t);
  assert.match(leyenda.textContent, /parcial|incompleta/i);
  assert.match(grupos.puntos[0].vigencia.textContent, /parcial|incompleta/i);
  assert.doesNotMatch(ficha.textContent, /0 reportes/);
  assert.match(ficha.textContent, /parcial|incompleta/i);
  lista.length = 0;
  await control.actualizar();
  assert.match(ficha.textContent, /0 reportes/);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  await control.actualizar();
  assert.doesNotMatch(ficha.textContent, /0 reportes/);
});

// Los temporizadores de Node avanzan Date pero no performance.now().
function avanzarAmbosRelojes(t) {
  const inicio = Date.now();
  t.mock.method(performance, 'now', () => Date.now() - inicio);
}

test('al vencer un reporte se actualizan la marca, la ficha y los caminos incluso sin red y con el teléfono adelantado', async t => {
  const servidor = Date.parse(REPORTE.creado);
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: servidor + 2 * 3600000});
  avanzarAmbosRelojes(t);
  const corte = {...REPORTE, fila: 2, creado: fecha(48 * 3600 - 30)};
  simular(t, [corte]);
  const {control, grupos, ficha, avisos} = await abrirMapa(t);
  assert.equal(grupos.puntos.length, 1);
  assert.equal(avisos.at(-1)[0].reportes.length, 1);
  assert.match(ficha.textContent, /1 reporte/);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  await control.actualizar();
  t.mock.timers.tick(29000);
  assert.equal(grupos.puntos.length, 1);
  t.mock.timers.tick(2000);
  assert.equal(grupos.puntos.length, 0);
  assert.equal(avisos.at(-1).length, 0);
  assert.doesNotMatch(ficha.textContent, /[01] reporte/);
  assert.match(ficha.textContent, /sin actualizar|no disponibles|incompleta/i);
});

test('la precarga no alarga la vida de un corte si el mapa tarda en abrir', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(REPORTE.creado)});
  avanzarAmbosRelojes(t);
  simular(t, [{...REPORTE, creado: fecha(48 * 3600 - 30)}]);
  precargar();
  await new Promise(setImmediate);
  t.mock.timers.tick(31000);
  const {grupos, avisos} = await abrirMapa(t);
  assert.equal(grupos.puntos.length, 0);
  assert.equal(avisos.at(-1).length, 0);
});

test('al volver sin red solo se descartan las filas vencidas de la misma zona', async t => {
  const ahora = Date.parse(REPORTE.creado);
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: ahora});
  avanzarAmbosRelojes(t);
  const corte = {...REPORTE, fila: 2, creado: fecha(48 * 3600 - 30)};
  simular(t, [{...REPORTE, fila: 2, via: 'parcial'}, corte]);
  const {grupos, avisos, ficha} = await abrirMapa(t);
  assert.equal(grupos.puntos[0].cantidad, 2);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  t.mock.timers.setTime(ahora + 60000);
  document.avisar('visibilitychange');
  await new Promise(setImmediate);
  assert.equal(grupos.puntos[0].cantidad, 1);
  assert.deepEqual(avisos.at(-1)[0].reportes.map(r => r.via), ['parcial']);
  assert.match(ficha.textContent, /1 reporte vecinal.*Sin actualizar/);
});

for (const horas of [-2, 2]) test(`ajustar el reloj ${horas} h sin red no cambia el vencimiento de un corte verificado`, async t => {
  const servidor = Date.parse(REPORTE.creado);
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: servidor - horas * 3600000});
  let contador = 0;
  t.mock.method(performance, 'now', () => contador);
  simular(t, [{...REPORTE, fila: 2, creado: fecha(47 * 3600), revision: 'aprobado'}]);
  const {grupos, avisos, ficha} = await abrirMapa(t);
  document.avisar('visibilitychange');
  assert.equal(avisos.length, 1, 'no se reconstruye la lista al volver enseguida');
  const pedir = t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  t.mock.timers.setTime(servidor);
  document.avisar('visibilitychange');
  await new Promise(setImmediate);
  assert.equal(pedir.mock.callCount(), 1);
  assert.equal(grupos.puntos.length, 1);
  assert.equal(avisos.at(-1)[0].reportes[0].revision, 'aprobado');
  assert.match(ficha.textContent, /1 reporte vecinal.*Hora sin confirmar/);
  contador = 3600000;
  document.avisar('visibilitychange');
  assert.equal(grupos.puntos.length, 0);
  assert.deepEqual(avisos.at(-1), []);
});

for (const conHora of [true, false]) test(`un 200 sin Date no descarta el corte por el reloj del teléfono (hora previa: ${conHora})`, async t => {
  const ahora = Date.parse(REPORTE.creado);
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: ahora});
  let contador = 0, confirmado = conHora;
  t.mock.method(performance, 'now', () => contador);
  const corte = {...REPORTE, fila: 2, creado: fecha(47 * 3600), revision: 'aprobado'};
  t.mock.method(globalThis, 'fetch', async () => Response.json([corte],
    {headers: confirmado ? {Date: new Date(ahora + contador).toUTCString()} : {}}));
  const {control, grupos, ficha} = await abrirMapa(t);
  confirmado = false;
  t.mock.timers.setTime(ahora + 2 * 3600000);
  await control.actualizar();
  assert.equal(grupos.puntos.length, 1);
  assert.match(ficha.textContent, /1 reporte vecinal.*Hora sin confirmar/);
  if (!conHora) {
    confirmado = true;
    await control.actualizar();
    assert.doesNotMatch(ficha.textContent, /Hora sin confirmar/);
  }
  contador = 3600000;
  document.avisar('visibilitychange');
  assert.equal(grupos.puntos.length, 0);
  await new Promise(setImmediate);
  assert.equal(grupos.puntos.length, 0);
});

test('al despertar con el contador detenido se confirma el vencimiento con la hora del servidor', async t => {
  const ahora = Date.parse(REPORTE.creado);
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: ahora});
  const filas = [{...REPORTE, fila: 2, creado: fecha(47 * 3600)}];
  simular(t, filas);
  const {grupos, avisos} = await abrirMapa(t);
  t.mock.timers.setTime(ahora + 2 * 3600000);
  t.mock.method(globalThis, 'fetch', async () => Response.json(filas, {headers: {Date: new Date().toUTCString()}}));
  document.avisar('visibilitychange');
  assert.equal(grupos.puntos.length, 1);
  await new Promise(setImmediate);
  assert.equal(grupos.puntos.length, 0);
  assert.deepEqual(avisos.at(-1), []);
});

test('una fila sin fecha no se presenta como una lectura completa sin reportes', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(REPORTE.creado)});
  simular(t, [{...REPORTE, fila: 2, creado: null}]);
  const {ficha} = await abrirMapa(t);
  assert.match(ficha.textContent, /parcial|no disponibles/i);
  assert.doesNotMatch(ficha.textContent, /0 reportes/);
});

test('los aportes de ayuda leen solo columnas públicas y se envían por separado', async t => {
  const {leerAyuda, enviarAyuda} = await import('../demo/comunidad/datos.js');
  const punto = {tipo:'donacion', nombre:'Club de prueba', lat:-25, lon:-55, lugar:'Ciudad', detalle:'Agua'};
  const desafio = {id:'abc', respuesta:'test'};
  const llamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opciones) => {
    if (url.includes('/auth/')) return Response.json({access_token:'t', expires_in:3600});
    llamadas.push(url);
    if (url.endsWith('/api/ayuda')) {
      assert.deepEqual(JSON.parse(opciones.body), {...punto,...desafio});
      return new Response(null,{status:201});
    }
    assert.equal(new URL(url).searchParams.get('select'), 'tipo,nombre,lugar,detalle,lat,lon,visto,hasta');
    const fila = {...punto, visto:'2027-01-01'};
    return Response.json([fila, {...fila,tipo:'camino'}, {...fila,lat:0}, null]);
  });
  await enviarAyuda(punto,desafio);
  const filas = await leerAyuda();
  assert.equal(filas.length,1);
  assert.equal(filas[0].comunitario,true);
  assert.equal(filas[0].nota,'Agua');
  assert.equal(new URL(llamadas[1]).pathname, '/rest/v1/puntos_ayuda');
  assert.equal(new URL(llamadas[1]).searchParams.get('canal'), 'eq.demo');
});
