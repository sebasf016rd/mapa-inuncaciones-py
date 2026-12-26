import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {filtrar, preparar} from '../demo/externos/datos.js';

// Probar el bloque de entrada de la página real, con y sin el parámetro de la primera versión.
const pagina = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');
const inicio = pagina.indexOf('/* solo-demo */', pagina.indexOf('let conLuz ='));
const entrada = pagina.slice(inicio, pagina.indexOf('/* /solo-demo */', inicio));
const demo = 'https://demo.mapainundacionespy.org/demo/';
function abrir(url) {
  const location = new URL(url), VISTAS = {}, enlaces = {}, cargas = [];
  const $ = id => enlaces[id] ??= {hidden: true};
  const history = {replaceState(_estado, _titulo, hash) { location.hash = hash; }};
  const document = {createElement: () => ({}), head: {append: n => cargas.push(n.href)}};
  vm.runInNewContext(entrada, {location, history, document, URLSearchParams, $, VISTAS, conCamino: true, conLuz: true});
  return {vista: VISTAS.fuentes, mapa: !$('accesoFuentes').hidden, avisos: !$('irFuentes').hidden,
    hash: location.hash, cargas};
}

test('la demo habitual permite entrar desde Mapa y Avisos sin activar las descargas de revisión', () => {
  for (const sufijo of ['', '#avisos', '#fuentes', '?fuentes=revision#fuentes']) {
    const estado = abrir(demo + sufijo);
    assert.equal(estado.avisos, true, 'Falta la entrada en Avisos de ' + demo + sufijo);
    assert.equal(estado.mapa, true, 'Falta la entrada en Mapa de ' + demo + sufijo);
    assert.equal(estado.vista, 'externos');
    assert.deepEqual(estado.cargas, []);
  }
  for (const id of ['accesoFuentes', 'irFuentes']) assert.match(pagina, new RegExp('<a id="' + id + '"[^>]*href="#fuentes"'));
  assert.equal(abrir(demo + 'revisar-fuentes').hash, '#fuentes');
  assert.equal(abrir(demo + 'revisar-fuentes#avisos').hash, '#avisos');
});

test('la revisión sigue separada de las simulaciones, de producción y de la copia local', () => {
  for (const url of [demo + '?ejemplo', demo + '?floodhub=ejemplo', demo + '?fuentes=local',
    'https://mapainundacionespy.org/', 'http://127.0.0.1:8794/demo/']) {
    const estado = abrir(url);
    assert.equal(estado.vista, undefined);
    assert.ok(!estado.mapa && !estado.avisos);
  }
  assert.equal(abrir('http://127.0.0.1:8794/demo/?fuentes=local').vista, 'externos');
});

const intento = '2026-12-26T01:00:00Z', ahora = Date.parse(intento), hora = 3600000;
const item = {id: 'APY-1', titulo: 'Puente en Concepción', fecha: '2026-12-24', lugar: 'Concepción',
  tipo: 'Puente', detalle: 'Ubicación aproximada', enlaces: ['https://example.org/nota'], citada: [], lectura: '1'.repeat(24)};
const grupo = (...items) => ({consulta: intento, items});
function datos() {
  return {version: 1, intento, fuentes: {
    alerta: grupo(item, {...item, id: 'APY-2', fecha: null, mes: '2026-12'}),
    mopc: grupo({...item, id: '123', fecha: '2026-12-25', titulo: 'Reabren el paso', tipo: 'Tránsito', lugar: '',
      rutas: ['PY05'], lectura: '2'.repeat(24)}),
    asuncion: grupo(), encarnacion: grupo({...item, fecha: '2026-12-12', zona: [-27.33, -55.87]}),
    glofas: {...grupo({ciudad: 'Asunción', rio: 'Paraguay', celda: [-25.275, -57.675],
      valores: [0, 7, null, 5.1, 6, 2.3, 3]}),
      fechas: ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']}
  }};
}

test('separar caudal, noticias con fecha en Paraguay y casos sin día exacto', () => {
  const {fichas, caudal, estados} = preparar(datos(), ahora);
  assert.deepEqual(fichas.map(x => x.fecha), ['2026-12-25', '2026-12-24', '2026-12-12', null]);
  assert.deepEqual(caudal.items[0].valores.slice(0, 3), [0, 7, null]);
  assert.ok(Object.values(estados).every(x => !x));
  assert.equal(filtrar(fichas, '', 'dia', '').length, 3);
  assert.equal(filtrar(fichas, 'alerta', 'duda', '')[0].mes, '2026-12');
  assert.equal(filtrar(fichas, '', 'todas', '  concepcion PUENTE ').length, 3);
  assert.equal(filtrar(fichas, 'mopc', 'dia', 'transito py05')[0].id, '123');
  assert.equal(filtrar(fichas, '', 'todas', 'PY-05')[0].id, '123');
  assert.equal(filtrar(fichas, '', 'todas', 'py 5')[0].id, '123');
  assert.equal(preparar(datos(), ahora + 3 * hora).fichas.length, 3);
});

test('al corregir una referencia se vuelve a mostrar aunque la anterior se haya leído', () => {
  const d = datos();
  const vistas = new Set([preparar(d, ahora).fichas[0].lectura]);
  const pendientes = () => filtrar(preparar(d, ahora).fichas, 'mopc', 'dia', '', vistas);
  assert.equal(pendientes().length, 0);
  d.fuentes.mopc.items[0].titulo = 'Corrección';
  d.fuentes.mopc.items[0].lectura = '3'.repeat(24);
  assert.equal(pendientes().length, 1);
});

test('distinguir fuente vacía, caída, parcial, copia anterior y vencida sin perder las demás', () => {
  const d = datos();
  const g = d.fuentes;
  g.alerta.parcial = true;
  g.mopc.fallo = true;
  g.encarnacion.consulta = null;
  const v = preparar(d, ahora);
  assert.deepEqual(v.estados, {alerta: 'Lectura parcial', mopc: 'Copia anterior', asuncion: '',
    encarnacion: 'Sin datos', glofas: ''});
  assert.equal(v.fichas.length, 3);
  const vencida = preparar(d, ahora + 24 * hora);
  assert.equal(vencida.fichas.length, 0);
  assert.equal(vencida.estados.mopc, 'Copia vencida');
  assert.equal(vencida.caudal, null);
});

test('rechazar vínculos activos y zonas indebidas sin mezclar fuentes', () => {
  for (const cambio of [{enlaces: ['javascript:alert(1)']}, {enlaces: ['https://foo:bar@example.org/']},
    {zona: [-25, -57]}, {fecha: '2026-02-29'}, {fecha: '2026-12-26'}, {fecha: null, mes: '2027-01'}]) {
    const d = datos();
    d.fuentes.alerta.items = [{...item, ...cambio}];
    const v = preparar(d, ahora);
    assert.equal(v.estados.alerta, 'Datos inválidos');
    assert.equal(v.fichas.length, 2);
    assert.ok(v.caudal);
  }
});

test('los caudales inválidos no cambian las noticias y no se aceptan copias futuras', () => {
  for (const cambio of [{valores: [0]}, {valores: [1, 0, 0, NaN, 0, 1, 1]},
    {valores: Array(7).fill(null)}, {celda: [-48, -73]}]) {
    const d = datos();
    Object.assign(d.fuentes.glofas.items[0], cambio);
    const v = preparar(d, ahora);
    assert.equal(v.caudal, null);
    assert.equal(v.fichas.length, 4);
  }
  assert.throws(() => preparar(datos(), ahora - hora));
  assert.throws(() => preparar({}, ahora));
});
