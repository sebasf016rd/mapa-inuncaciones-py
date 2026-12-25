import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limites, diaInicial, colorBarrio, barriosConDatos, barriosSinDatos,
  hace, antiguedad, proporcion, vistaLuz, vigenteLuz } from '../demo/comunidad/luz.js';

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

test('el histórico sin participantes no muestra porcentajes y un 100% real sí se conserva', () => {
  const ver = (n, con) => vistaLuz({}, null, {n, con, barrios: {}}).totales;
  assert.equal(ver(0, 0), null);
  assert.equal(ver(0, 100), null);
  assert.deepEqual(ver(3, 0), {sin: 100, con: 0});
  assert.deepEqual(ver(3, 100), {sin: 0, con: 100});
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

const barrio = {anillos: [[[0, 0], [1, 0], [0, 1], [0, 0]]]};
const zona = {fila: -5061, columna: -11521, sin_luz: 2, con_luz: 1,
  ultimo: '2026-12-20T09:50:00Z', vence: '2026-12-20T11:50:00Z'};
const resumen = {n: 3, sin: 67, ultimo: zona.ultimo};
const datos = {zonas: [zona], sueltas: [], barrios: {b: resumen}, recientes: {sin_luz: 2, con_luz: 1}};

test('una zona vencida al recibir la respuesta conserva las demás sin sostener totales ni barrios dudosos', () => {
  const ahora = Date.parse(zona.vence);
  const otra = {...zona, fila: zona.fila + 1, vence: new Date(ahora + H).toISOString()};
  const original = {...datos, valido_hasta: new Date(ahora + 900000).toISOString(), zonas: [zona, otra]};
  assert.equal(vigenteLuz(original, ahora - 1).proxima, ahora);
  const parcial = vigenteLuz(original, ahora);
  assert.equal(parcial.parcial, true);
  assert.equal(parcial.proxima, ahora + 900000);
  const vista = vistaLuz({b: barrio}, parcial);
  assert.deepEqual(vista.barrios, []);
  assert.equal(vista.totales, null);
  assert.deepEqual(vista.zonas.map(z => z.fila), [otra.fila]);
  assert.equal(original.zonas.length, 2);
  assert.equal(vigenteLuz(original, ahora + 900000), null);
});

test('el total reciente puede vencer antes que el barrio y la zona', () => {
  const ahora = Date.parse(zona.vence) - 5000;
  const original = {...datos, valido_hasta: new Date(ahora + 900000).toISOString(),
    recientes_hasta: new Date(ahora).toISOString(), barrios_hasta: zona.vence};
  assert.equal(vigenteLuz(original, ahora - 1).proxima, ahora);
  const actual = vigenteLuz(original, ahora);
  assert.equal(actual.proxima, ahora + 5000);
  assert.equal(actual.recientes, null);
  assert.equal(actual.parcial, false);
  assert.equal(vistaLuz({b: barrio}, actual).barrios.length, 1);
  const sinBarrio = vigenteLuz(original, ahora + 5000);
  assert.equal(sinBarrio.sinBarrios, true);
  assert.equal(sinBarrio.zonas.length, 0);
});

test('una marca suelta vencida no borra los barrios ni los totales con plazos independientes', () => {
  const ahora = Date.parse(zona.vence);
  const despues = new Date(ahora + 60000).toISOString();
  const suelta = {...zona, fila: zona.fila + 1};
  const original = {...datos, valido_hasta: despues, recientes_hasta: despues, barrios_hasta: despues,
    zonas: [{...zona, vence: despues}, suelta], sueltas: [suelta]};
  const vista = vistaLuz({b: barrio}, vigenteLuz(original, ahora));
  assert.equal(vista.barrios.length, 1);
  assert.deepEqual(vista.zonas, []);
  assert.deepEqual(vista.totales, {sin: 2, con: 1});
});

test('al vencer el barrio se recupera la parte suelta de una celda mixta sin duplicar las demás', () => {
  const ahora = Date.parse(zona.vence), despues = new Date(ahora + 60000).toISOString();
  const suelta = {...zona, sin_luz: 0, con_luz: 1, vence: despues};
  const otra = {...zona, columna: zona.columna + 1, vence: despues};
  const original = {...datos, valido_hasta: despues, recientes_hasta: despues, barrios_hasta: zona.vence,
    zonas: [zona, otra], sueltas: [suelta, {...suelta, columna: otra.columna}]};
  const ver = ms => vistaLuz({b: barrio}, vigenteLuz(original, ms));
  assert.equal(ver(ahora - 1).barrios.length, 1);
  assert.equal(ver(ahora - 1).zonas.length, 2);
  const vista = ver(ahora);
  assert.equal(vista.barrios.length, 0);
  assert.deepEqual(vista.zonas.map(z => [z.columna, z.sin, z.con]).sort(),
    [[zona.columna, 0, 1], [otra.columna, 2, 1]].sort());
  assert.deepEqual(vista.totales, {sin: 2, con: 1});
  assert.equal(ver(ahora + 60000).zonas.length, 0);
});

test('las marcas conservan la cuadrícula aproximada y los dos estados de una celda', () => {
  const vista = vistaLuz(null, datos);
  assert.equal(vista.zonas.length, 1);
  const [z] = vista.zonas;
  assert.equal(z.sin, 2);
  assert.equal(z.con, 1);
  assert.deepEqual(limites(z), [[-25.305, -57.605], [-25.3, -57.6]]);
  assert.deepEqual(z.posicion, [-25.3025, -57.6025]);
});

test('sin el polígono correcto los reportes siguen como marcas, y con el polígono no se duplican', () => {
  for (const geo of [null, {}, {a: barrio}, {b: {anillos: []}}]) {
    const vista = vistaLuz(geo, datos);
    assert.equal(vista.barrios.length, 0);
    assert.equal(vista.sinPlano, 3);
    assert.equal(vista.zonas.length, 1);
    assert.deepEqual(vista.totales, {sin: 2, con: 1});
  }
  const bien = vistaLuz({b: barrio}, datos);
  assert.deepEqual(bien.barrios, [['b', resumen]]);
  assert.equal(bien.sinPlano, 0);
  assert.deepEqual(bien.zonas, []);
});

test('la cobertura parcial conserva los barrios conocidos, cuenta los faltantes y separa los totales recientes', () => {
  const suelta = {...zona, fila: zona.fila + 1, sin_luz: 1, con_luz: 0};
  const otra = {...zona, columna: zona.columna + 1};
  const vista = vistaLuz({a: barrio}, {...datos, zonas: [zona, otra, suelta], sueltas: [suelta],
    barrios: {a: resumen, b: resumen}, recientes: {sin_luz: 1, con_luz: 0}});
  assert.deepEqual(vista.barrios, [['a', resumen]]);
  assert.equal(vista.sinPlano, 3);
  assert.deepEqual(vista.zonas.map(z => z.fila), [suelta.fila]);
  assert.deepEqual(vista.totales, {sin: 1, con: 0});
  const historico = vistaLuz({a: barrio}, null, {n: 3, con: 33, barrios: datos.barrios});
  assert.equal(historico.sinPlano, 3);
  assert.equal(historico.zonas.length, 0);
});

test('la falta de conexión no presenta ceros como si hubiera mediciones', () => {
  assert.equal(vistaLuz({}, null).totales, null);
  assert.equal(vistaLuz({}, undefined).totales, null);
  assert.deepEqual(vistaLuz({}, {...datos, recientes: {sin_luz: 0, con_luz: 0}}).totales, {sin: 0, con: 0});
});
