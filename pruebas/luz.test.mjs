import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celda, combinar, limites, diaInicial, colorBarrio, barriosConDatos, barriosSinDatos,
  hace, antiguedad, proporcion, miReporte, totales } from '../demo/comunidad/luz.js';

const dias = cantidades => cantidades.map(n => ({barrios: Object.fromEntries(Array.from({length: n}, (_, i) => [i, 0]))}));

test('el histórico abre el día más reciente que tenga algún barrio con datos', () => {
  assert.equal(diaInicial(dias([284, 128, 85, 19])), 3);
  assert.equal(diaInicial(dias([284, 19, 0])), 1);
  assert.equal(diaInicial(dias([0, 0])), 1);
  assert.equal(diaInicial([]), -1);
});

const H = 3600000;

test('el tiempo transcurrido se lee en minutos y horas, y define tres franjas de antigüedad', () => {
  assert.equal(hace(0, 59000), 'hace instantes');
  assert.equal(hace(0, 60000), 'hace 1 min');
  assert.equal(hace(0, H - 1), 'hace 59 min');
  assert.equal(hace(0, 14.9 * H), 'hace 14 h');
  assert.deepEqual([0, 3 * H - 1, 3 * H, 12 * H - 1, 12 * H, 24 * H].map(t => antiguedad(0, t)), [0, 0, 1, 1, 2, 2]);
});

test('los totales suman solo los reportes recientes de las fuentes disponibles', () => {
  const fuente = (sin_luz, con_luz) => ({recientes: {sin_luz, con_luz}, zonas: [{sin_luz: 40, con_luz: 50}]});
  assert.deepEqual(totales([fuente(1, 0), fuente(4, 5)]), {sin: 5, con: 5});
  assert.deepEqual(totales([null, fuente(4, 5)]), {sin: 4, con: 5});
  assert.deepEqual(totales([undefined, null]), {sin: 0, con: 0});
  assert.deepEqual(totales([]), {sin: 0, con: 0});
});

test('con menos de 10 reportes se muestra la cantidad exacta y no un porcentaje', () => {
  assert.equal(proporcion({n: 3, sin: 100}), '3 de 3 sin luz');
  assert.equal(proporcion({n: 3, sin: 67}), '2 de 3 sin luz');
  assert.equal(proporcion({n: 7, sin: 14}), '1 de 7 sin luz');
  assert.equal(proporcion({n: 9, sin: 0}), '0 de 9 sin luz');
  assert.equal(proporcion({n: 10, sin: 60}), '60% sin luz');
  // El porcentaje redondeado que publica la fuente conserva la cantidad en todos los casos.
  for (let n = 3; n < 10; n++) {
    for (let sin = 0; sin <= n; sin++) {
      assert.equal(proporcion({n, sin: Math.floor((100 * sin + Math.floor(n / 2)) / n)}), sin + ' de ' + n + ' sin luz');
    }
  }
});

test('el reporte propio se recuerda 24 h y se descarta si es inválido', () => {
  const ahora = 100 * H, r = {fila: -5061, columna: -11521, luz: false, fecha: ahora - 2 * H};
  assert.deepEqual(miReporte(JSON.stringify(r), ahora), r);
  assert.equal(miReporte(JSON.stringify({...r, fecha: ahora - 24 * H}), ahora), null);
  assert.equal(miReporte(JSON.stringify({...r, fecha: ahora + 1}), ahora), null);
  assert.equal(miReporte(JSON.stringify({...r, luz: 'no'}), ahora), null);
  assert.equal(miReporte(JSON.stringify({...r, fila: 1.5}), ahora), null);
  assert.equal(miReporte('null', ahora), null);
  assert.equal(miReporte('{', ahora), null);
  assert.equal(miReporte(null, ahora), null);
});

test('la escala distingue las cuatro franjas y la falta de datos', () => {
  assert.equal(colorBarrio(null), null);
  assert.equal(colorBarrio(undefined), colorBarrio(null));
  assert.equal(colorBarrio({n: 3, sin: null}), colorBarrio(null));
  assert.equal(colorBarrio({n: 2, sin: 100}), colorBarrio(null));
  assert.notEqual(colorBarrio({n: 3, sin: 0}), colorBarrio(null));
  assert.equal(new Set([0, 25, 50, 75].map(sin => colorBarrio({n: 3, sin}))).size, 4);
  assert.equal(colorBarrio({n: 5, sin: 75}), colorBarrio({n: 4, sin: 100}));
});

test('solo se dibujan barrios con geometría y tres reportes válidos, incluido el 0% sin luz', () => {
  const zona = {anillos: [[[0, 0], [1, 0], [0, 1], [0, 0]]]};
  const geo = {a: zona, b: zona, c: zona, d: zona, e: zona, f: {anillos: []}};
  const datos = {a:{n:3, sin:0}, b:{n:2, sin:50}, c:{n:9, sin:100}, d:{n:3, sin:null},
    f:{n:5, sin:40}, sinPlano:{n:5, sin:40}};
  assert.deepEqual(barriosConDatos(geo, datos).map(([id]) => id), ['c', 'a']);
  assert.deepEqual(barriosConDatos(geo, undefined), []);
  assert.deepEqual(barriosConDatos(undefined, datos), []);
});

test('los demás barrios con geometría quedan en gris, también si falla la fuente', () => {
  const zona = {anillos: [[[0, 0], [1, 0], [0, 1], [0, 0]]]};
  const geo = {a: zona, b: zona, c: zona, f: {anillos: []}};
  const activos = barriosConDatos(geo, {a:{n:3, sin:0}, b:{n:2, sin:50}});
  assert.deepEqual(barriosSinDatos(geo, activos), ['b', 'c']);
  assert.deepEqual(barriosSinDatos(geo, barriosConDatos(geo, undefined)), ['a', 'b', 'c']);
  assert.deepEqual(barriosSinDatos(undefined, activos), []);
});

const instante = Date.parse('2026-12-20T10:00:00Z');
const zona = { fila: -5061, columna: -11521, sin_luz: 1, con_luz: 0,
  ultimo: '2026-12-20T09:50:00Z', vence: '2026-12-20T11:50:00Z' };

test('la vista previa y los reportes importados usan la misma cuadrícula de 0,005°', () => {
  const c = celda([-25.30001, -57.60001]);
  assert.deepEqual(c, {fila: zona.fila, columna: zona.columna});
  assert.deepEqual(limites(c), [[-25.305, -57.605], [-25.3, -57.6]]);
});

test('muestra estados opuestos y su procedencia en una sola zona', () => {
  const a = {zonas: [zona]}, b = {zonas: [{...zona, sin_luz: 0, con_luz: 2}]};
  const zonas = combinar([a, b], instante);
  assert.equal(zonas.length, 1);
  assert.equal(zonas[0].sin, 1);
  assert.equal(zonas[0].con, 2);
  assert.deepEqual(zonas[0].detalle.map(r => r.fuente), [0, 1]);
  assert.deepEqual(zonas[0].posicion, [-25.3025, -57.6025]);
});

test('un fallo o una lectura vencida no borra datos independientes ni indica reposición', () => {
  const d = {zonas: [zona]};
  assert.equal(combinar([null, d], instante)[0].detalle[0].fuente, 1);
  assert.equal(combinar([d, {...d, valido_hasta: '2026-12-20T09:59:00Z'}], instante)[0].sin, 1);
  assert.deepEqual(combinar([undefined, d], Date.parse(zona.vence)), []);
  assert.deepEqual(combinar([null, null], instante), []);
});
