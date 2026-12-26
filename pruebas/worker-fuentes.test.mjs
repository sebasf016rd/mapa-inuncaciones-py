import assert from 'node:assert/strict';
import test from 'node:test';
import {consultar, nombres, referencias} from '../cloudflare/fuentes.mjs';
import {atenderFuente} from '../cloudflare/api-fuentes.mjs';
import worker from '../cloudflare/worker.mjs';
import {leerDemo, preparar} from '../demo/externos/datos.js';

const ahora = Date.parse('2026-12-26T01:00:00Z'), minuto = 60000;
const alerta = {codigo: 'APY-00012', categoria: 'Ruta o camino cortado', fecha: '2026-12-22',
  titulo: 'Desborde en PY05', departamento: 'Concepción', estado_operativo: 'activo',
  fuentes: 'https://mopc.gov.py/paso | javascript:alert(2)', latitud: -23, longitud: -57};
const nota = {id: 14, date_gmt: '2026-12-25T01:00:35', title: {rendered: 'Vuelve el paso'},
  content: {rendered: '<p>Se restableció el <b>paso</b> sobre la ruta PY-5, PY05 y D 032. No: PY0512.</p>'},
  link: 'https://mopc.gov.py/paso/'};
const enc = {id: 31, category: {slug: 'inundaciones'}, activity: 'active', status: 'pending',
  geography_status: 'inside', verification: 'citizen', reported_at: '2026-12-24T07:20:00-03:00',
  latitude: -27.31678, longitude: -55.90123, neighborhood: {name: 'SAN PEDRO'},
  photos: [{url: 'privada'}], title: 'texto privado'};
const lista = {reportes: [{fuentes: [{url: nota.link}], descripcion: 'contenido privado'}]};
const citas = referencias(lista, lista);

function glofas() {
  const puntos = [[-25.275, -57.675], [-23.425, -57.525], [-26.875, -58.375], [-27.375, -55.925], [-25.525, -54.625]];
  return puntos.map(([latitude, longitude], i) => ({latitude, longitude, utc_offset_seconds: 0,
    daily_units: {river_discharge: 'm³/s'}, ...(i ? {location_id: i} : {}),
    daily: {time: Array.from({length: 7}, (_, d) => new Date(ahora + d * 86400000).toISOString().slice(0, 10)),
      river_discharge: [0, 12, 8, 16, 10.2, 2, 4]}}));
}

const wp = (datos, paginas = 1) => ({datos, cabeceras: new Headers({'X-WP-TotalPages': String(paginas)})});
const municipal = (data, pagina = 1, next = null) => ({datos: {data, meta: {current_page: pagina}, links: {next}}});
function pedir(url) {
  const u = new URL(url);
  if (url === 'https://alertaspy.org/api/public/datos/alerta-py.json') return {datos: {acontecimientos: [alerta]}};
  if (url.startsWith('https://flood-api.open-meteo.com/v1/flood?')) return {datos: glofas()};
  if (url.startsWith('https://encarnacionnosune.com/api/emergencias/reportes?activity=active&layer=general&'))
    return municipal([enc]);
  if (['mopc.gov.py', 'www.asuncion.gov.py'].includes(u.hostname) && u.pathname === '/wp-json/wp/v2/posts')
    return wp([{...nota, link: u.origin + '/paso/'}]);
  throw new Error('Destino inesperado');
}
const leer = (nombre, obtener = pedir, anterior = null, t = ahora) => consultar(nombre, t, citas, anterior, obtener);
const alertas = filas => leer('alerta', () => ({datos: {acontecimientos: filas}}));
const falla = () => { throw new Error('Sin conexión'); };

test('los cinco contratos comparten fechas, referencias y marcas de lectura con el visor', async () => {
  const fuentes = Object.fromEntries(await Promise.all(nombres.map(async n => [n, await leer(n)])));
  const vista = preparar({version: 1, intento: new Date(ahora).toISOString(), fuentes}, ahora);
  assert.equal(vista.fichas.length, 4);
  assert.equal(vista.caudal.items.length, 5);
  assert.ok(Object.values(vista.estados).every(e => !e));
  assert.equal(fuentes.mopc.items[0].fecha, '2026-12-24');
  assert.deepEqual(fuentes.mopc.items[0].rutas, ['D032', 'PY05']);
  assert.deepEqual(fuentes.alerta.items[0].citada, ['avisos', 'pendientes']);
  assert.deepEqual(fuentes.asuncion.items[0].citada, []);
  assert.doesNotMatch(JSON.stringify({citas, fuentes}), /privad|corte"|latitude|latitud/);
  assert.equal((await leer('alerta')).items[0].lectura, fuentes.alerta.items[0].lectura);
  assert.notEqual((await alertas([{...alerta, titulo: 'Corrección'}])).items[0].lectura, fuentes.alerta.items[0].lectura);
});

test('Alerta PY reduce la precisión geográfica y conserva solo referencias con grado conocido en el mapa', async () => {
  const f = {...alerta, latitud: -23.41783, longitud: -57.44821, departamento: 'Concepción', distrito: 'Belén',
    precision_ubicacion: 'Solo se conoce el departamento (ubicación aproximada)'};
  const zona = async cambios => (await alertas([{...f, ...cambios}])).items[0].area;
  assert.deepEqual(await zona({}), {nivel: 'departamento', centro: [-23.4, -57.4], nombre: 'Concepción'});
  assert.deepEqual(await zona({precision_ubicacion: 'Distrito identificado (ubicación aproximada)'}),
    {nivel: 'distrito', nombre: 'Belén, Concepción', centro: [-23.42, -57.44]});
  assert.deepEqual((await zona({precision_ubicacion: 'Localidad identificada (ubicación aproximada)'})).centro,
    [-23.42, -57.45]);
  assert.deepEqual((await zona({precision_ubicacion: 'Ubicación indicada por quien reportó, aún sin verificar'})).centro,
    [-23.42, -57.45]);
  for (const cambio of [{precision_ubicacion: 'nueva'}, {fecha: null}, {fecha: '2026-12'}, {latitud: null},
    {longitud: -80}, {latitud: 30}, {departamento: ''}]) assert.equal(await zona(cambio), undefined);
});

test('Alerta PY separa fechas inciertas y no copia centroides ni repite registros', async () => {
  const g = await alertas([alerta, alerta, {...alerta, codigo: 'APY-6', fecha: '2026-12'},
    {...alerta, codigo: 'APY-7', fecha: null}, {...alerta, codigo: 'APY-8', fecha: '2026-11'},
    {...alerta, codigo: 'APY-9', fecha: '2026-12-11'}, {...alerta, codigo: 'APY-10', estado_operativo: 'resuelto'},
    {...alerta, codigo: 'APY-11', categoria: 'Refugio o albergue'}]);
  assert.equal(g.parcial, false);
  assert.deepEqual(g.items.map(x => [x.fecha, x.mes]), [['2026-12-22', null], [null, '2026-12'], [null, null]]);
  assert.deepEqual(g.items[0].enlaces, ['https://mopc.gov.py/paso']);
  assert.doesNotMatch(JSON.stringify(g), /zona|latitud|longitud/);
});

test('una respuesta inválida no cuenta como cero registros', async () => {
  assert.equal((await alertas([])).parcial, false);
  for (const malas of [null, {}, ['error'], [{cambio: 1}], [{...alerta, fecha: '2026-02-30'}]])
    assert.equal((await alertas(malas)).fallo, true);
  const g = await alertas([alerta, null, {...alerta, fecha: '2026-12-26'}]);
  assert.equal(g.parcial, true);
  assert.equal(g.omitidos, 2);
  assert.equal(g.items.length, 1);
});

test('Encarnación solo devuelve una zona aproximada y metadatos de las categorías activas', async () => {
  const g = await leer('encarnacion', () => municipal([enc, {...enc, id: 32, status: 'resolved'},
    {...enc, id: 33, activity: 'expired'}, {...enc, id: 34, geography_status: 'outside'},
    {...enc, id: 35, category: {slug: 'asistencia-discapacidad'}}]));
  assert.equal(g.items.length, 1);
  assert.deepEqual(g.items[0].zona, [-27.315, -55.9]);
  assert.match(g.items[0].detalle, /sin verificar/);
  assert.doesNotMatch(JSON.stringify(g), /privad|photos|latitude|-55\.90123/);
  assert.equal((await leer('encarnacion', () => municipal([{...enc, latitude: -25}]))).fallo, true);
});

test('los comunicados omiten HTML, contenido original y enlaces de otros sitios', async () => {
  const notas = (titulo, cuerpo = '') => leer('mopc', () => wp([{...nota,
    title: {rendered: titulo}, content: {rendered: cuerpo}}]));
  assert.equal((await notas('Cajas habilitadas', 'Dirección de tránsito cerrada al público. Calle Corta.')).items.length, 0);
  const {items} = await notas('<b>Artigas &amp; Col&#243;n</b>', 'Desvío en la avenida Artigas');
  assert.equal(items[0].titulo, 'Artigas & Colón');
  assert.ok(!('content' in items[0]));
  assert.equal((await notas('Se habilita el paso sobre la PY02')).items[0].tipo, 'Tránsito');
  assert.equal((await notas('Crecida del río')).items[0].tipo, 'Crecidas e inundaciones');
  for (const link of ['http://mopc.gov.py/test', 'https://mopc.gov.py.ejemplo.org/', 'javascript:alert(0)',
    'https://mopc.gov.py@otro.test/', 'https://mopc.gov.py\\@otro.test/'])
    assert.equal((await leer('mopc', () => wp([{...nota, link}]))).fallo, true);
});

test('la paginación tiene tope y no sigue URLs de la respuesta', async () => {
  const urls = [];
  const g = await leer('encarnacion', url => {
    urls.push(new URL(url).hostname);
    const id = Number(new URL(url).searchParams.get('page'));
    return municipal([{...enc, id}], id, 'https://no-usar.invalid/');
  });
  assert.equal(g.parcial, true);
  assert.equal(g.items.length, 5);
  assert.deepEqual([...new Set(urls)], ['encarnacionnosune.com']);
  assert.equal((await leer('encarnacion', () => municipal([], 2))).fallo, true);
  assert.equal((await leer('mopc', () => ({datos: [], cabeceras: new Headers()}))).fallo, true);
  const m = await leer('mopc', url => wp([{...nota, id: Number(new URL(url).searchParams.get('page'))}], 2));
  assert.equal(m.items.length, 2);
  assert.equal(m.parcial, false);
});

test('GloFAS comprueba celdas, fechas, unidades, datos ausentes y ceros', async () => {
  const cambiar = fn => leer('glofas', () => {
    const datos = glofas();
    fn(datos[0]);
    return {datos};
  });
  const g = await cambiar(p => { p.daily.river_discharge[1] = null; });
  assert.deepEqual(g.items[0].valores.slice(0, 2), [0, null]);
  assert.equal(g.parcial, true);
  for (const fn of [p => p.location_id = 1, p => p.latitude = -24, p => p.utc_offset_seconds = -10800,
    p => p.daily_units.river_discharge = 'm', p => p.daily.time.reverse(), p => p.daily.river_discharge.fill(null),
    p => p.daily.river_discharge.fill(NaN)])
    assert.equal((await cambiar(fn)).fallo, true);
});

test('un fallo no renueva la copia y después de 24 horas se retira', async () => {
  let grupo = await leer('alerta');
  for (const h of [1, 12, 24]) {
    grupo = await leer('alerta', falla, grupo, ahora + h * 60 * minuto);
    assert.equal(grupo.fallo, true);
    assert.equal(grupo.consulta, h < 24 ? new Date(ahora).toISOString() : null);
    assert.equal(grupo.items.length, Number(h < 24));
  }
});

const origen = 'https://demo.mapainundacionespy.org';
const req = (s, opciones) => new Request(origen + '/api/fuentes/' + s, opciones);
test('la ruta de consulta solo admite las fuentes fijas y no existe en producción', async () => {
  assert.equal((await worker.fetch(req('alerta'), {CANAL: 'produccion'}, {})).status, 404);
  for (const nombre of ['desconocida', 'constructor', 'alerta?url=abc', 'mopc/otra'])
    assert.equal((await atenderFuente(req(nombre))).status, 404);
  assert.equal((await atenderFuente(req('mopc', {method: 'POST'}))).status, 405);
  assert.equal((await atenderFuente(req('mopc', {headers: {Origin: 'https://otro.test'}}))).status, 403);
});

test('el Worker reutiliza las lecturas vigentes y guarda solo datos reducidos y fallos breves', async t => {
  let copia, cantidad = 0;
  t.mock.method(globalThis, 'fetch', async (url, opciones) => {
    assert.equal(opciones.redirect, 'manual');
    cantidad++;
    if (cantidad > 1) return new Response('error', {status: 502});
    return Response.json(pedir(url).datos);
  });
  const respaldo = {fuentes: {alerta: await leer('alerta')}, citas};
  const cache = {async match() { return copia?.clone(); }, async put(k, r) { copia = r; }};
  const api = async minutos => {
    const tareas = [];
    const res = await atenderFuente(req('alerta'), {waitUntil: p => tareas.push(p)}, respaldo, cache, ahora + minutos * minuto);
    await Promise.all(tareas);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    return (await res.json()).grupo;
  };
  assert.equal((await api(14)).items.length, 1);
  assert.equal(cantidad, 0);
  const bien = await api(15);
  assert.equal(cantidad, 1);
  assert.equal((await api(29)).consulta, bien.consulta);
  assert.doesNotMatch(await copia.clone().text(), /latitud|longitud|pendientes\.json|privad/);
  assert.equal((await api(30)).fallo, true);
  assert.equal((await api(30.5)).consulta, bien.consulta);
  assert.equal(cantidad, 2);
  assert.equal((await api(24 * 60 + 15)).consulta, null);
});

test('el teléfono recibe las cinco fuentes por separado y conserva solo las copias vigentes', async t => {
  t.mock.timers.enable({apis: ['Date'], now: ahora});
  const respaldo = {fuentes: {}, citas};
  for (const nombre of nombres) respaldo.fuentes[nombre] = await leer(nombre);
  const demo = async path => atenderFuente(new Request(origen + path), null, respaldo, null, ahora);
  const completa = await leerDemo(null, demo);
  assert.equal(preparar(completa, ahora).fichas.length, 4);
  const rota = path => path.includes('mopc') ? falla() : demo(path);
  assert.equal(preparar(await leerDemo(null, rota), ahora).estados.mopc, 'Sin datos');
  const parcial = await leerDemo(completa, rota);
  assert.equal(preparar(parcial, ahora).estados.mopc, 'Copia anterior');
  assert.equal(preparar(parcial, ahora + 86400000).fichas.length, 0);
  await assert.rejects(() => leerDemo(null, falla));
});
