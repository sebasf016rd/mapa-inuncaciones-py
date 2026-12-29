import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { armarRed, buscadorDelSitio, camino, crearBuscador, leerNumeros, marcarCortes, pegar } from '../demo/ruteo.js';
import { decodificar, medir } from '../demo/llegar.js';
import { TRAMOS } from './tramos-fijos.js';

// Lo mismo que escribe herramientas/calles.py, para armar redes chicas.
const texto = numeros => numeros.map(n => {
  let v = n < 0 ? ~(n << 1) : n << 1, s = '';
  for (; v >= 32; v >>= 5) s += String.fromCharCode((v & 31 | 32) + 63);
  return s + String.fromCharCode(v + 63);
}).join('');
const RUTA = 4, CALLE = 11, TRACK = 14, BALSA = 15, SOLO_DESTINO = 1, PRIVADA = 2, VADO = 1, SOLO_4X4 = 2, TIERRA = 2;
// `calles`: [puntos, {clase, km, mano, piso, acceso, cuidado, ruta}]. Los puntos van de a 1000: un poco más de 1 km.
function archivo(calles, giros = [], compartidos = 0) {
  const ancho = p => p.map(v => v * 1000), de = calles.map(([puntos, o = {}]) => [puntos.map(ancho), o]);
  const cruces = [...new Set(de.flatMap(([p]) => [p[0], p.at(-1)].map(String)))].map(t => t.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cual = p => cruces.findIndex(c => String(c) === String(p)), n = [], e = [], g = [];
  cruces.forEach(([x, y], i) => n.push(x - (cruces[i - 1]?.[0] || 0), y - (cruces[i - 1]?.[1] || 0)));
  let antes = 0;
  const filas = de.map(([p, {clase = CALLE, km = 40, mano = 0, piso = clase === TRACK ? TIERRA : 1, acceso = 0, cuidado = 0, ruta = ''}]) => {
    const [a, b] = [cual(p[0]), cual(p.at(-1))];
    if (a > b) { p.reverse(); mano &&= 3 - mano; }
    e.push(Math.min(a, b) - antes, Math.abs(b - a));
    antes = Math.min(a, b);
    g.push(p.length - 2);
    p.slice(1, -1).forEach((q, i) => g.push(q[0] - p[i][0], q[1] - p[i][1]));
    return [clase, km, 100, mano, piso, acceso, cuidado, ruta];
  });
  return {n: texto(n), e: texto(e), t: texto(filas.map((_, i) => i)), g: texto(g), k: compartidos, c: filas,
    ...(giros.length && {s: texto(giros.flatMap(f => [f.length, ...f.flatMap(ancho)]))})};
}
const red = (...calles) => armarRed([{datos: archivo(calles), huellas: true}]);
const en = (x, y) => [y / 100, x / 100];
const ir = (r, a, b, opciones) => camino(r, pegar(r, en(...a)).cerca[0], pegar(r, en(...b)).cerca[0], opciones);
const paso = c => c && c.puntos.map(([lat, lng]) => [Math.round(lng * 1000) / 10, Math.round(lat * 1000) / 10].join()).join(' ');

test('lee los números del formato y rechaza un archivo cortado', () => {
  const v = [0, 1, -1, 15, 16, -16, -17, 25000, -5760000, 2 ** 30 - 1];
  assert.deepEqual([...leerNumeros(texto(v))], v);
  assert.throws(() => leerNumeros(texto(v).slice(0, -1)));
  assert.throws(() => leerNumeros('hola\n'));
  const datos = archivo([[[[0, 0], [1, 0]]]]);
  assert.throws(() => armarRed([{datos: {...datos, g: ''}}]));
  assert.throws(() => armarRed([{datos: {...datos, c: []}}]));
});

test('elige el camino más rápido, no el más corto, y mide lo que recorre', () => {
  const r = red([[[0, 0], [4, 0]], {km: 20}], [[[0, 0], [0, 1]], {km: 80}], [[[0, 1], [4, 1]], {km: 80, ruta: 'PY09'}], [[[4, 1], [4, 0]], {km: 80}]);
  const c = ir(r, [0, 0], [4, 0]);
  assert.equal(paso(c), '0,0 0,1 4,1 4,0');
  assert.ok(Math.abs(c.metros - 6 * 1112) < 10, String(c.metros));
  assert.ok(Math.abs(c.segundos - c.metros / (80 / 3.6)) < 1, String(c.segundos));  // En una esquina sin otra calle no hay demora.
  assert.deepEqual(c.rutas, [{ref: 'PY09', puntos: [en(0, 1), en(4, 1)]}]);
  assert.deepEqual(ir(r, [0, .5], [4, .5]).cruces, [1, 2], 'dónde empieza cada cuadra');
  // Entre dos puntos en el medio de la misma calle, para los dos lados.
  assert.deepEqual([paso(ir(r, [1, 0], [3, 0])), paso(ir(r, [3, 0], [1, 0]))], ['1,0 3,0', '3,0 1,0']);
  assert.deepEqual(ir(r, [1, 0], [3, 0]).cruces, []);
  // Una cuadra con curvas es una sola: la siguiente empieza en la esquina.
  assert.deepEqual(ir(red([[[0, 0], [0, 1], [1, 1], [1, 0]]], [[[1, 0], [2, 0]]]), [0, .5], [2, 0]).cruces, [3]);
});

test('respeta la mano, los giros prohibidos y no da la vuelta en U', () => {
  const cuadra = [[[[0, 0], [1, 0]], {mano: 1}], [[[1, 0], [1, 1]]], [[[1, 1], [0, 1]]], [[[0, 1], [0, 0]]]];
  assert.equal(paso(ir(red(...cuadra), [0, 0], [1, 0])), '0,0 1,0');
  assert.equal(paso(ir(red(...cuadra), [1, 0], [0, 0])), '1,0 1,1 0,1 0,0');
  assert.equal(paso(ir(red(...cuadra), [.8, 0], [.2, 0])), '0.8,0 1,0 1,1 0,1 0,0 0.2,0');
  const cruz = [[[[0, 1], [1, 1]]], [[[1, 1], [2, 1]]], [[[1, 1], [1, 2]]], [[[2, 1], [2, 2]]], [[[2, 2], [1, 2]]]];
  const con = giros => armarRed([{datos: archivo(cruz, giros)}]);
  assert.equal(paso(ir(con([]), [0, 1], [1, 2])), '0,1 1,1 1,2');
  assert.equal(paso(ir(con([[[0, 1], [1, 1], [1, 2]]]), [0, 1], [1, 2])), '0,1 1,1 2,1 2,2 1,2');
  // Una calle sin salida: del otro lado no se llega dando la vuelta en la punta.
  const solo = red([[[0, 0], [1, 0]], {mano: 1}], [[[1, 0], [2, 0]]]);
  assert.equal(ir(solo, [1.5, 0], [.5, 0]), null);
});

test('un giro prohibido de varias cuadras no tapa el camino permitido que comparte una de ellas', () => {
  // De (1,0) no se puede seguir por (2,0) y (3,0) hasta (4,0). Se llega antes a (2,0) por ahí, pero hay que ir por (1,1).
  const calles = [[[[0, 0], [1, 0]]], [[[1, 0], [2, 0]]], [[[0, 0], [1, 1]]], [[[1, 1], [2, 0]]], [[[2, 0], [3, 0]]], [[[3, 0], [4, 0]]]];
  const con = (...giros) => armarRed([{datos: archivo(calles, giros)}]), giro = [[1, 0], [2, 0], [3, 0], [4, 0]];
  assert.equal(paso(ir(con(), [0, 0], [4, 0])), '0,0 1,0 2,0 3,0 4,0');
  assert.equal(paso(ir(con(giro), [0, 0], [4, 0])), '0,0 1,1 2,0 3,0 4,0');
  assert.equal(paso(ir(con(giro), [1, 0], [4, 0])), '1,0 0,0 1,1 2,0 3,0 4,0');
  assert.equal(paso(ir(con(giro), [0, 0], [3, 0])), '0,0 1,0 2,0 3,0', 'hasta la mitad se puede');
  // Con otro que empieza igual, y uno que empieza en el medio del primero.
  assert.equal(ir(con(giro, [[1, 1], [2, 0], [3, 0], [4, 0]]), [0, 0], [4, 0]), null);
  assert.equal(paso(ir(con([[0, 0], ...giro], giro.slice(0, 3)), [0, 0], [4, 0])), '0,0 1,1 2,0 3,0 4,0');
});

test('una calle privada solo sirve para salir de ahí o para llegar, aunque haya un corte', () => {
  // Un atajo privado entre dos esquinas, con una calle común encerrada adentro.
  const r = red([[[-1, 0], [0, 0]]], [[[0, 0], [0, 2]]], [[[0, 2], [2, 2]]], [[[2, 2], [2, 0]]], [[[2, 0], [3, 0]]],
    [[[0, 0], [1, 0]], {acceso: PRIVADA}], [[[1, 0], [2, 0]], {acceso: PRIVADA}], [[[1, 0], [1, 1]]]);
  const vuelta = ir(r, [-1, 0], [3, 0]), cortes = marcarCortes(r, {puntos: [[...en(1, 2), 100]]});
  assert.deepEqual([paso(vuelta), vuelta.privado, vuelta.peligros], ['-1,0 0,0 0,2 2,2 2,0 3,0', false, []]);
  assert.equal(ir(r, [1, 1], [3, 0]).peligros.length, 1);
  assert.equal(paso(ir(r, [-1, 0], [3, 0], {cortes})), '-1,0 0,0 0,2 2,2 2,0 3,0');
  for (const adentro of [[1, 1], [1, .5]]) assert.deepEqual([paso(ir(r, adentro, [3, 0])), ir(r, adentro, [3, 0]).privado], [adentro.join() + ' 1,0 2,0 3,0', true]);
  assert.equal(paso(ir(r, [-1, 0], [.5, 0])), '-1,0 0,0 0.5,0');
  assert.equal(paso(ir(r, [.5, 0], [1.5, 0])), '0.5,0 1,0 1.5,0');
  // Desde la esquina donde empieza la privada se sale por la calle común.
  assert.equal(paso(ir(r, [0, 0], [2, 0])), '0,0 0,2 2,2 2,0');
  // Un barrio con más calles que lo de afuera no deja de ser privado para quien pasa, ni de tener salida.
  const barrio = red([[[0, 0], [1, 0]]], [[[1, 0], [2, 0]], {acceso: PRIVADA}], [[[2, 0], [3, 0]]], [[[3, 0], [4, 0]]], [[[4, 0], [5, 0]]]);
  assert.equal(paso(ir(barrio, [0, 0], [5, 0])), '0,0 1,0 2,0 3,0 4,0 5,0');
});

test('evita los vados y lo que es solo para 4x4 si no se tarda mucho más, y dice dónde están', () => {
  // Directo son 4 km y por la vuelta, 40 o 104.
  const con = (extra, lejos = 18, km = 60) => red([[[0, 0], [1, 0]]], [[[1, 0], [2, 0]], extra], [[[2, 0], [3, 0]], extra], [[[3, 0], [4, 0]]], [[[0, 0], [0, lejos], [4, lejos], [4, 0]], {km}]);
  const ver = (r, o) => { const c = ir(r, [0, 0], [4, 0], o); return [Math.round(c.metros / 1112), c.vados.map(m => Math.round(m / 1112)), Math.round(c.cuatro / 1112)]; };
  assert.deepEqual(ver(con({cuidado: VADO, piso: TIERRA})), [40, [], 0]);
  assert.deepEqual(ver(con({cuidado: SOLO_4X4, piso: TIERRA})), [40, [], 0]);
  assert.deepEqual(ver(con({cuidado: VADO, piso: TIERRA}, 50, 20)), [4, [1], 0], 'por el otro lado son horas; las dos partes son un solo vado');
  assert.deepEqual(ver(con({cuidado: VADO | SOLO_4X4, piso: 0}, 90, 20)), [4, [1], 2]);
  // Con pavimento se avisa igual, pero solo se cambia de camino si da casi lo mismo.
  assert.deepEqual([ver(con({cuidado: VADO})), ver(con({cuidado: VADO}, 4))], [[4, [1], 0], [12, [], 0]]);
  assert.deepEqual(ver(con({cuidado: VADO, piso: TIERRA}), {ciego: true}), [4, [1], 0]);
  // Uno que ya está en la salida no se puede evitar, y dos separados son dos.
  assert.deepEqual(ir(con({cuidado: VADO, piso: TIERRA}), [1.5, 0], [4, 0]).vados, [0]);
  const dos = red([[[0, 0], [1, 0]], {cuidado: VADO}], [[[1, 0], [2, 0]]], [[[2, 0], [3, 0]], {cuidado: VADO}]);
  assert.deepEqual(ver(dos, {}).slice(1, 2).concat(ir(dos, [0, 0], [3, 0]).vados.length), [[0, 2], 2]);
  // Cada uno se reconoce, se vaya para el lado que se vaya: cruzar uno no es cruzar el otro.
  const {peligros: [a, b, ...mas]} = ir(dos, [0, 0], [3, 0]), por = (...puntas) => ir(dos, ...puntas).peligros;
  assert.deepEqual([por([0, 0], [1.5, 0]), por([1.5, 0], [.5, 0]), por([3, 0], [1.5, 0]), mas, a === b], [[a], [a], [b], [], false]);
  // Tampoco si son dos calles del mismo largo que terminan en la misma esquina.
  const par = red([[[-1, 1], [0, 0]], {acceso: PRIVADA}], [[[-1, -1], [0, 0]], {acceso: PRIVADA}]);
  const [arriba, abajo] = [[-1, 1], [-1, -1]].map(fin => ir(par, [0, 0], fin).peligros);
  assert.deepEqual([arriba.length, abajo.length, arriba[0] === abajo[0], ir(par, [-1, 1], [0, 0]).peligros], [1, 1, false, arriba]);
});

test('una calle solo para quienes van ahí no se usa para pasar, y una huella solo donde se pide', () => {
  const calles = [[[[0, 0], [2, 0]], {acceso: SOLO_DESTINO}], [[[0, 0], [0, 5]]], [[[0, 5], [2, 5]]], [[[2, 5], [2, 0]]], [[[2, 0], [3, 0]]], [[[0, 0], [-1, 0]]]];
  assert.equal(paso(ir(red(...calles), [-1, 0], [3, 0])), '-1,0 0,0 0,5 2,5 2,0 3,0');
  assert.equal(paso(ir(red(...calles), [-1, 0], [1, 0])), '-1,0 0,0 1,0');
  const datos = archivo([[[[0, 0], [1, 0]]], [[[1, 0], [2, 0]], {clase: TRACK}]]);
  assert.deepEqual([true, false].map(huellas => armarRed([{datos, huellas}]).m), [2, 1]);
});

test('un tramo repetido en dos archivos cuenta una sola vez, y los archivos se unen en los cruces', () => {
  const borde = [[[1, 0], [2, 0]]], a = archivo([borde, [[[0, 0], [1, 0]]]], [], 1), b = archivo([borde, [[[2, 0], [3, 0]]]], [], 1);
  const r = armarRed([{datos: a}, {datos: b}]);
  assert.deepEqual([r.n, r.m], [4, 3]);
  assert.equal(paso(ir(r, [0, 0], [3, 0])), '0,0 1,0 2,0 3,0');
  // Aunque lo que sigue en cada archivo tenga otro dibujo.
  const c = archivo([borde, [[[0, 0], [.5, .3], [1, 0]]]], [], 1), d = archivo([borde, [[[2, 0], [2.5, .7], [3, 0]]]], [], 1);
  assert.equal(armarRed([{datos: c}, {datos: d}]).m, 3);
  // Dos calles distintas entre las mismas esquinas siguen siendo dos.
  const recta = archivo([[[[1, 0], [2, 0]]]], [], 1), curva = archivo([[[[1, 0], [1.5, 1], [2, 0]]]], [], 1);
  assert.equal(armarRed([{datos: recta}, {datos: curva}]).m, 2);
});

test('reconoce qué calles toca un corte: ir por el tramo cerrado, no cruzarlo', () => {
  const r = red([[[0, 0], [1, 0]]], [[[1, 0], [2, 0]]], [[[1, -1], [1, 0]]], [[[1, 0], [1, 1]]], [[[0, .1], [2, .1]]]);
  const cortes = marcarCortes(r, {lineas: [[en(.5, 0), en(2, 0)]], puntos: [[...en(1, 1), 150], [...en(1, .13), 100]]});
  const tocan = n => [...cortes].filter(([, c]) => c.has(n)).map(([e]) => [r.A[e], r.B[e]].map(k => r.X[k] / 1000 + ',' + r.Y[k] / 1000).join(' ')).sort();
  assert.deepEqual(tocan(0), ['0,0 1,0', '1,0 2,0']);
  assert.deepEqual(tocan(1), ['1,0 1,1']);
  assert.deepEqual(tocan(2), ['0,0.1 2,0.1', '1,0 1,1']);
  // De cada calle, solo la parte que está adentro.
  const parte = (o, c) => marcarCortes(red([[[0, 0], [10, 0]]]), o).get(0).get(c).map(m => Math.round(m / 111.2) / 10);
  assert.deepEqual(parte({puntos: [[...en(5, 0), 1112]]}, 0), [4, 6]);
  assert.deepEqual(parte({puntos: [[...en(9.5, 0), 1112]]}, 0), [8.5, 10]);
  assert.deepEqual(parte({lineas: [[en(2, 0), en(3, 0)]]}, 0), [2, 3]);
});

test('lo que está cerrado en un solo sentido no molesta para volver', () => {
  const r = red([[[0, 0], [4, 0]]], [[[0, 0], [0, 1], [4, 1], [4, 0]]], [[[-1, 0], [0, 0]]], [[[4, 0], [5, 0]]]);
  const derecho = '0,0 4,0', vuelta = '0,0 0,1 4,1 4,0', alReves = t => t.split(' ').reverse().join(' ');
  // El dibujo puede ir a favor o en contra de cómo está guardada la calle.
  for (const [mano, ida, regreso] of [[[en(0, 0), en(4, 0)], vuelta, alReves(derecho)], [[en(4, 0), en(0, 0)], derecho, alReves(vuelta)]]) {
    const cortes = marcarCortes(r, {manos: [mano]});
    assert.deepEqual([paso(ir(r, [0, 0], [4, 0], {cortes})), paso(ir(r, [4, 0], [0, 0], {cortes}))], [ida, regreso]);
  }
  // También si se sale de esa misma calle, si se llega a ella, o las dos cosas.
  const cortes = marcarCortes(r, {manos: [[en(0, 0), en(4, 0)]]}), ver = (a, b) => paso(ir(r, a, b, {cortes}));
  assert.deepEqual([ver([1, 0], [3, 0]), ver([1, 0], [5, 0]), ver([-1, 0], [3, 0])], ['1,0 0,0 0,1 4,1 4,0 3,0', '1,0 0,0 0,1 4,1 4,0 5,0', '-1,0 0,0 0,1 4,1 4,0 3,0']);
  assert.deepEqual([ver([3, 0], [1, 0]), ver([5, 0], [1, 0]), ver([3, 0], [-1, 0])], ['3,0 1,0', '5,0 4,0 1,0', '3,0 0,0 -1,0']);
  // Se numeran después de las líneas y antes de los puntos, y solo esos dicen el lado.
  const [marcas] = [...marcarCortes(r, {lineas: [[en(4, 0), en(0, 0)]], manos: [[en(4, 0), en(0, 0)]], puntos: [[...en(2, 0), 100]]}).values()];
  assert.deepEqual([...marcas].map(([n, [, , lado]]) => [n, lado]), [[0, undefined], [1, 1], [2, undefined]]);
});

// Una ruta directa, un desvío de 3 veces el largo y otro de 13.
const MAPA = {principal: archivo([[[[0, 0], [10, 0]], {clase: RUTA, km: 60}], [[[0, 0], [-1, 0]]], [[[10, 0], [11, 0]]],
  [[[0, 0], [0, 10], [10, 10], [10, 0]], {clase: RUTA, km: 60}], [[[0, 0], [0, -60], [10, -60], [10, 0]], {clase: RUTA, km: 60}]])};
const buscador = (archivos = MAPA, pedidos = []) => crearBuscador(async nombre => {
  pedidos.push(nombre);
  if (nombre === 'indice') return {formato: 1, fecha: '2026-12-21', cuadro: 25000, archivos: Object.fromEntries(Object.keys(archivos).map(n => [n, 'x']))};
  return archivos[nombre];
});
const viaje = {extremos: [en(-1, 0), en(11, 0)]}, tipos = r => r.caminos.map(c => c.tipo + ' ' + Math.round(c.metros / 1112));

test('propone rodear un corte conocido, y por uno aproximado solo si no es mucho más largo', async () => {
  const b = buscador();
  assert.deepEqual(tipos(await b.buscar(viaje)), ['rapido 12']);
  const corte = [...en(5, 0), 100], otro = [...en(5, 10), 100];
  const r = await b.buscar({...viaje, firmes: {puntos: [corte]}});
  assert.deepEqual([r.codigo, r.fecha, ...tipos(r)], ['ok', '2026-12-21', 'rapido 12', 'desvio 32']);
  assert.deepEqual(tipos(await b.buscar({...viaje, firmes: {lineas: [[en(2, 0), en(8, 0)]], puntos: [otro]}})), ['rapido 12', 'desvio 132']);
  // 32 km en vez de 12: con un corte dudoso alcanza el margen de 20 minutos. 132 km, no.
  assert.deepEqual(tipos(await b.buscar({...viaje, quizas: [corte]})), ['rapido 12', 'desvio 32']);
  assert.deepEqual(tipos(await b.buscar({...viaje, quizas: [corte, otro]})), ['rapido 12']);
  // Si todos los caminos están cortados, o el corte ya abarca la salida, queda el más rápido.
  assert.deepEqual(tipos(await b.buscar({...viaje, firmes: {puntos: [corte, otro, [...en(5, -60), 100]]}})), ['rapido 12']);
  assert.deepEqual(tipos(await b.buscar({...viaje, firmes: {puntos: [[...en(-1, 0), 500]]}})), ['rapido 12']);
});

test('un corte en el medio de una calle no tapa sus dos puntas', async () => {
  // La salida y el destino están en la misma calle, uno a cada lado del corte. La vuelta usa el resto de esa calle.
  const b = buscador({principal: archivo([[[[0, 0], [10, 0]]], [[[0, 0], [0, 2], [10, 2], [10, 0]]], [[[10, 0], [12, 0]]]])});
  const firmes = {puntos: [[...en(5, 0), 100]]};
  assert.deepEqual(tipos(await b.buscar({extremos: [en(1, 0), en(9, 0)], firmes})), ['rapido 8', 'desvio 16']);
  // Si no hace falta pasar por ahí, no es un corte en el camino.
  assert.deepEqual(tipos(await b.buscar({extremos: [en(6, 0), en(12, 0)], firmes})), ['rapido 6']);
});

test('propone rodear una calle cerrada para entrar, y no al que sale por ella', async () => {
  const b = buscador(), manos = [[en(2, 0), en(8, 0)]], [a, z] = viaje.extremos;
  assert.deepEqual(tipos(await b.buscar({extremos: [a, z], firmes: {manos}})), ['rapido 12', 'desvio 32']);
  assert.deepEqual(tipos(await b.buscar({extremos: [z, a], firmes: {manos}})), ['rapido 12']);
  // Es un corte de lugar conocido: vale la pena un desvío largo si el corto también está cortado.
  assert.deepEqual(tipos(await b.buscar({extremos: [a, z], firmes: {manos, puntos: [[...en(5, 10), 100]]}})), ['rapido 12', 'desvio 132']);
});

// Calles paralelas al lado de la salida, que está en (0,0): .02 son 22 m.
test('dice cuánto más lejos que la calle más cercana está la que usa', async () => {
  // La más cercana es de una sola mano y no tiene salida: de ahí no se puede salir, pero sí llegar.
  const calles = [[[[-1, -.01], [1, -.01]], {mano: 1}], [[[-1, -.01], [-1, -.03]]], [[[-1, -.03], [2, -.03]]]];
  const ver = async (extremos, ...mas) => { const {caminos: [c]} = await buscador({principal: archivo([...calles, ...mas])}).buscar({extremos}); return [c.saltos, c.sueltas].map(l => l.map(Math.round)); };
  const aca = en(0, 0), alla = en(2, -.03);
  assert.deepEqual([await ver([aca, alla]), await ver([alla, aca])], [[[22, 0], [0, 0]], [[0, 0], [0, 0]]]);
  // Una que no se une con ninguna otra: ni para salir ni para llegar. Eso se dice aparte.
  const suelta = [[[-1, 0], [1, 0]]];
  assert.deepEqual([await ver([aca, alla], suelta), await ver([alla, aca], suelta)], [[[33, 0], [33, 0]], [[0, 11], [0, 11]]]);
  // Si está más lejos que la que se usa, no importa.
  assert.deepEqual(await ver([aca, alla], [[[-1, .05], [1, .05]]]), [[22, 0], [0, 0]]);
});

test('encuentra el camino aunque desde varias calles cercanas no se pueda salir o llegar', async () => {
  // De las tres primeras no se sale: son de una sola mano hasta una calle que también va para ahí. La cuarta es común.
  const alLado = [0, -.02, -.04, -.06], cerradas = alLado.slice(0, 3).map(y => [[[1, y], [-1, y]], {mano: 1}]), unen = alLado.slice(1).map((y, i) => [[[1, alLado[i]], [1, y]]]);
  const calles = [...cerradas, [[[-1, -.06], [1, -.06]]], ...unen, [[[1, 0], [2, 0]]]];
  // Con tres llegadas posibles, las combinaciones que no sirven son doce: antes se probaban ocho.
  const llegadas = [.03, .05].map(y => [[[1, 0], [1, y], [2, y]]]), ida = [en(0, 0), en(1.5, 0)];
  for (const mas of [[], llegadas]) {
    const {codigo, caminos: [c]} = await buscador({principal: archivo([...calles, ...mas])}).buscar({extremos: ida});
    assert.deepEqual([codigo, Math.round(c.metros), c.saltos.map(Math.round)], ['ok', 1735, [67, 0]]);
  }
  // Una parte privada sin entrada no descarta a otra que sí tiene: a esa todavía no se había buscado cómo entrar.
  const privada = {acceso: PRIVADA}, {codigo, caminos: [c]} = await buscador({principal: archivo([[[[0, 0], [2, 0]]], [[[1, .05], [2, .05]], privada], [[[2, .05], [2, 0]], {...privada, mano: 1}],
    [[[0, .08], [1, .08]], privada], [[[0, .08], [0, 0]], privada]])}).buscar({extremos: [en(1, 0), en(1, .06)]});
  assert.deepEqual([codigo, c.puntos.at(-1), Math.round(c.saltos[1])], ['ok', en(1, .08), 11]);
});

test('si la calle de la salida queda suelta, busca más lejos la huella que la une', async () => {
  // La calle de la salida sigue por una huella que recién a 26 km llega a la ruta, en otro cuadro.
  const b = buscador({principal: archivo([26, 30, 40, 50, 60].slice(1).map((x, i, v) => [[[v[i - 1] || 26, 1], [x, 1]], {clase: RUTA, km: 60}])),
    '0_0': archivo([[[[1, 1], [2, 1]]], [[[2, 1], [24, 1]], {clase: TRACK}]]), '1_0': archivo([[[[24, 1], [26, 1]], {clase: TRACK}]])});
  const {caminos: [c]} = await b.buscar({extremos: [en(1.5, 1), en(60, 1)]});
  assert.deepEqual([c.puntos[0], Math.round(c.metros / 1112)], [en(1.5, 1), Math.round(58.5 * Math.cos(Math.PI / 180) * 1.0001)]);
});

test('si el camino encontrado es lento, busca uno mejor por calles de más lejos', async () => {
  // Por la ruta, a 5 km por hora, son 10 horas. A 50 km hay una calle chica que une dos rutas buenas.
  const lenta = km => ({principal: archivo([[[[0, 1], [50, 1]], {km}], [[[0, 1], [0, 45]], {clase: RUTA, km: 80}], [[[50, 1], [50, 45]], {clase: RUTA, km: 80}]]),
    '0_1': archivo([[[[0, 45], [25, 45]], {km: 60}]]), '1_1': archivo([[[[25, 45], [50, 45]], {km: 60}]])}), extremos = [en(.5, 1), en(49.5, 1)];
  assert.deepEqual(tipos(await buscador(lenta(5)).buscar({extremos})), ['rapido 139']);
  // Si ya es razonable, no se baja nada más.
  const pedidos = [], mapa = lenta(40), b = buscador(mapa, pedidos);
  assert.deepEqual([tipos(await b.buscar({extremos})), pedidos], [['rapido 49'], ['indice', 'principal']]);
});

test('dice por dónde iría otra aplicación con esas paradas: no conoce los cortes ni los vados', async () => {
  const b = buscador({principal: archivo([[[[-1, 0], [0, 0]]], [[[0, 0], [4, 0]], {cuidado: VADO, piso: TIERRA}], [[[4, 0], [9, 0]]], [[[9, 0], [10, 0]], {cuidado: VADO}],
    [[[10, 0], [11, 0]]], [[[0, 0], [0, 3], [10, 3], [10, 0]]]])});
  assert.equal(await b.guiar(viaje.extremos), null, 'todavía no hay calles');
  const {caminos: [dado]} = await b.buscar({...viaje, firmes: {puntos: [[...en(6, 0), 100]]}});
  assert.deepEqual([paso(dado), dado.vados], ['-1,0 0,0 0,3 10,3 10,0 11,0', []]);
  const directo = await b.guiar(viaje.extremos), dos = await b.guiar([en(-1, 0), en(5, 0), en(11, 0)]);
  assert.deepEqual([directo, dos].map(c => [[...new Set(paso(c).split(' '))].join(' '), Math.round(c.metros / 1112), c.vados.map(m => Math.round(m / 1112))]),
    [['-1,0 0,0 4,0 9,0 10,0 11,0', 12, [1, 10]], ['-1,0 0,0 4,0 5,0 9,0 10,0 11,0', 12, [1, 10]]]);
  // La parada parte una cuadra en dos, y los vados son los mismos.
  assert.deepEqual([directo.cruces, dos.cruces, dos.peligros, directo.peligros.length], [[1, 2, 3, 4], [1, 2, 4, 5, 6], directo.peligros, 2]);
  assert.match(paso(await b.guiar([en(-1, 0), en(5, 3), en(11, 0)])), /^-1,0 0,0 0,3 5,3 .*10,3 10,0 11,0$/);
  assert.deepEqual(Object.keys(directo).sort(), Object.keys({...dado, tipo: 0}).sort().filter(k => k !== 'tipo').concat('tramos', 'partes').sort());
});

test('una búsqueda cancelada que termina de bajar tarde no cambia las calles de la última', async () => {
  let soltar, ultima = 1;
  const espera = new Promise(ok => { soltar = ok; }), extremos = [en(2, 1), en(8, 1)], calles = {
    principal: archivo([[[[0, 1], [0, 20], [10, 20], [10, 1]], {clase: RUTA}]]), '0_0': archivo([[[[0, 1], [10, 1]]]]), '8_0': archivo([[[[200, 1], [210, 1]]]])};
  const b = crearBuscador(async nombre => {
    if (nombre === '8_0') await espera;
    return calles[nombre] || {formato: 1, fecha: '2026-12-21', cuadro: 25000, archivos: Object.fromEntries(Object.keys(calles).map(n => [n, n]))};
  });
  const vieja = b.buscar({extremos: [en(201, 1), en(205, 1)]}, () => ultima === 1);
  ultima = 2;
  const {caminos: [c]} = await b.buscar({extremos}, () => ultima === 2);
  soltar();
  await assert.rejects(vieja, {codigo: 'cancelada'});
  assert.deepEqual([c, await b.guiar(extremos)].map(paso), ['2,1 8,1', '2,1 8,1']);
});

test('avisa que un camino usa una balsa y cuánto es de tierra', async () => {
  const con = clase => buscador({principal: archivo([[[[0, 0], [3, 0]]], [[[3, 0], [4, 0]], {clase, km: 5}], [[[4, 0], [9, 0]]]])}).buscar({extremos: [en(0, 0), en(9, 0)]});
  const [balsa, calle] = await Promise.all([con(BALSA), con(CALLE)]);
  assert.deepEqual([balsa.caminos[0].balsa, calle.caminos[0].balsa], [true, false]);
  assert.ok(balsa.caminos[0].segundos - calle.caminos[0].segundos > 600);
  const tierra = await buscador({principal: archivo([[[[0, 0], [3, 0]]]]), '0_0': archivo([[[[3, 0], [5, 0]], {clase: TRACK, km: 10}]])}).buscar({extremos: [en(0, 0), en(5, 0)]});
  assert.equal(Math.round(tierra.caminos[0].tierra / 1112), 2);
});

test('dice si no hay calles cerca o no hay camino, y reintenta una descarga que falló', async () => {
  const islas = buscador({principal: archivo([[[[0, 0], [1, 0]]], [[[0, 5], [1, 5]]]])});
  assert.equal((await islas.buscar({extremos: [en(0, 0), en(1, 5)]})).codigo, 'sinCamino');
  assert.equal((await islas.buscar({extremos: [en(0, 0), en(100, 5)]})).codigo, 'lejos');
  let falla = true;
  const b = crearBuscador(async n => { if (n === 'principal' && falla) throw new Error('sin red'); return n === 'indice' ? {formato: 1, cuadro: 25000, archivos: {}} : MAPA[n]; });
  await assert.rejects(b.buscar(viaje), /sin red/);
  falla = false;
  assert.equal((await b.buscar(viaje)).codigo, 'ok');
  await assert.rejects(buscador().buscar(viaje, () => false), {codigo: 'cancelada'});
  await assert.rejects(crearBuscador(async () => ({formato: 2})).preparar(), {codigo: 'version'});
});

test('después de una descarga que falló, no mezcla las calles de antes con el índice nuevo', async () => {
  const otra = archivo([[[[-1, 0], [-1, -5], [11, -5], [11, 0]]]]), pedidos = [];
  let publicado = {fecha: '2026-12-21', archivos: {principal: 'a', '0_0': 'b'}}, falla = true;
  const b = crearBuscador(async (nombre, version) => {
    pedidos.push(nombre + ' ' + version);
    if (nombre === 'indice') return {formato: 1, cuadro: 25000, ...publicado};
    if (nombre === '0_0' && falla) throw new Error('sin red');
    return nombre === '0_0' ? archivo([[[[5, 8], [5, 9]]]]) : version === 'a' ? MAPA.principal : otra;
  });
  await assert.rejects(b.buscar(viaje), /sin red/);
  falla = false;
  publicado = {fecha: '2026-12-28', archivos: {principal: 'c', '0_0': 'b'}};
  const r = await b.buscar(viaje);
  assert.deepEqual([r.fecha, ...tipos(r)], ['2026-12-28', 'rapido 22']);
  // Lo que no cambió no se baja otra vez.
  await b.buscar(viaje);
  assert.deepEqual(pedidos, ['indice undefined', 'principal a', '0_0 b', 'indice undefined', 'principal c', '0_0 b']);
});

test('en la página, pide el índice primero y comprueba que cada archivo sea el que dice', async t => {
  const hash = datos => createHash('sha256').update(datos).digest('hex').slice(0, 8), json = JSON.stringify;
  const viejo = json(MAPA.principal), nuevo = json(archivo([[[[-1, 0], [-1, -5], [11, -5], [11, 0]]]]));
  let pedidos = [], servidor, copia;
  const indice = datos => json({formato: 1, fecha: '2026-12-21', cuadro: 25000, archivos: {principal: hash(datos)}});
  t.mock.method(globalThis, 'fetch', async (url, {cache}) => {
    const ruta = String(url).split('/calles/')[1];
    pedidos.push(ruta.replace(hash(viejo), 'viejo').replace(hash(nuevo), 'nuevo') + ' ' + cache);
    return new Response(ruta === 'indice.json' ? servidor.indice() : cache === 'default' && copia || servidor.principal);
  });
  const probar = async (s, guardada) => { [pedidos, servidor, copia] = [[], s, guardada]; const b = buscadorDelSitio(); await b.preparar().catch(() => {}); return b; };
  // La primera vez, sin nada bajado.
  let b = await probar({indice: () => indice(viejo), principal: viejo});
  assert.deepEqual(pedidos, ['indice.json no-cache', 'principal.json?viejo default']);
  assert.deepEqual(tipos(await b.buscar(viaje)), ['rapido 12']);
  assert.equal(pedidos.length, 2, 'ya estaba todo');
  // El navegador tenía otra cosa guardada con esa dirección.
  await probar({indice: () => indice(viejo), principal: viejo}, nuevo);
  assert.deepEqual(pedidos.slice(1), ['principal.json?viejo default', 'principal.json?viejo reload']);
  // Se publicaron otras calles entre el índice y el archivo: se empieza de nuevo.
  b = await probar({indice: () => { servidor.indice = () => indice(nuevo); return indice(viejo); }, principal: nuevo});
  assert.deepEqual([tipos(await b.buscar(viaje)), pedidos.at(-1)], [['rapido 22'], 'principal.json?nuevo default']);
  servidor.indice = () => indice(viejo);
  await assert.rejects(buscadorDelSitio().buscar(viaje), {codigo: 'red'});
});

// Los archivos publicados.
const CALLES = new URL('../demo/calles/', import.meta.url), leer = n => readFileSync(new URL(n + '.json', CALLES));
const indice = JSON.parse(leer('indice'));
const MARCAS = {privadas: f => f[5] === PRIVADA, vados: f => f[6] & VADO, solo4x4: f => +!!(f[6] & SOLO_4X4)}, cuantos = {privadas: 0, vados: 0, solo4x4: 0};

test('los archivos publicados están completos y coinciden con el índice', () => {
  assert.deepEqual(readdirSync(CALLES).sort(), ['LEEME.txt', ...['indice', ...Object.keys(indice.archivos)].map(n => n + '.json')].sort());
  assert.match(indice.fecha, /^\d{4}-\d\d-\d\d$/);
  const leeme = readFileSync(new URL('LEEME.txt', CALLES), 'utf8');
  for (const t of [indice.licencia, leeme]) assert.match(t, /https:\/\/opendatacommons\.org\/licenses\/odbl\/1-0\//);
  assert.ok(leeme.includes(indice.fecha));
  let tramos = 0;
  for (const [nombre, hash] of Object.entries(indice.archivos)) {
    const datos = leer(nombre);
    assert.equal(createHash('sha256').update(datos).digest('hex').slice(0, 8), hash, nombre);
    const r = armarRed([{datos: JSON.parse(datos), huellas: true}]);
    tramos += r.m;
    for (const i of r.fila) for (const [k, si] of Object.entries(MARCAS)) cuantos[k] += si(r.filas[i]);
  }
  assert.ok(tramos > 450000, String(tramos));
  assert.ok(cuantos.privadas > 1000 && cuantos.vados > 800 && cuantos.solo4x4 > 30, JSON.stringify(cuantos));
});

test('las calles que están en dos cuadros se cuentan una vez', () => {
  const nombres = ['principal', ...Object.keys(indice.archivos).filter(n => { const [x, y] = n.split('_').map(Number); return x >= -232 && x <= -229 && y >= -103 && y <= -100; })];
  assert.ok(nombres.length > 10);
  const r = armarRed(nombres.map(n => ({datos: JSON.parse(leer(n)), huellas: true}))), vistos = new Set();
  for (let e = 0; e < r.m; e++) vistos.add([r.A[e], r.B[e], r.PX.subarray(r.inicio[e], r.inicio[e + 1]), r.PY.subarray(r.inicio[e], r.inicio[e + 1]), r.filas[r.fila[e]]].join());
  assert.equal(vistos.size, r.m);
});

test('la salida y el destino quedan en la calle más cercana, como con todas las calles del país', async () => {
  const todas = armarRed(Object.keys(indice.archivos).map(n => ({datos: JSON.parse(leer(n)), huellas: true}))), b = crearBuscador(async n => JSON.parse(leer(n)));
  // En el Chaco y en el campo, donde una calle puede seguir por una huella de otro cuadro.
  const lugares = [[-22.51214, -58.83861], [-22.14903, -59.10825], [-21.6, -61.9], [-20.3, -59.6], [-23.9, -58.9], [-24.6, -56.9], [-26.7, -57.4], [-26.2, -55.6], [-24.9, -54.9], [-22.9, -56.2]];
  const metros = ([lat, lng], p) => medir([p, p], lat, lng).distancia;
  await Promise.all(lugares.map(async (lugar, i) => {
    const otro = lugares[(i + 1) % lugares.length], {caminos: [c]} = await b.buscar({extremos: [lugar, otro]});
    for (const [p, punta] of [[lugar, c.puntos[0]], [otro, c.puntos.at(-1)]]) {
      const mejor = pegar(todas, p).cerca[0].d;
      assert.ok(metros(p, punta) <= mejor + 300, `${p}: ${Math.round(metros(p, punta))} m en vez de ${Math.round(mejor)}`);
    }
  }));
});

test('viajes reales: se llega, y se rodea un tramo cerrado', async () => {
  const pedidos = new Set(), b = crearBuscador(async n => { pedidos.add(n); return JSON.parse(leer(n)); });
  const asuncion = [-25.282, -57.635];
  for (const [nombre, destino, km] of [['Encarnación', [-27.3306, -55.8667], 365], ['Ciudad del Este', [-25.5097, -54.6111], 325], ['Concepción', [-23.4064, -57.4344], 420], ['Filadelfia', [-22.3439, -60.0317], 460], ['Pilar', [-26.86, -58.3], 355]]) {
    const r = await b.buscar({extremos: [asuncion, destino]});
    assert.equal(r.codigo, 'ok', nombre);
    assert.ok(Math.abs(r.caminos[0].metros / 1000 / km - 1) < .4, nombre + ' ' + r.caminos[0].metros);
    for (const [lugar, punta] of [[asuncion, r.caminos[0].puntos[0]], [destino, r.caminos[0].puntos.at(-1)]]) assert.ok(medir([punta, lugar], ...lugar).avance < 200, nombre);
  }
  assert.ok(pedidos.size < Object.keys(indice.archivos).length / 3, String(pedidos.size));
  const cerrado = decodificar(TRAMOS['py22-rosario-volendam'].lineas[0]);
  const {caminos: [directo, desvio]} = await b.buscar({extremos: [[-24.443, -57.111], [-24.245, -57]], firmes: {lineas: [cerrado], puntos: []}});
  const cerca = c => c.puntos.filter(p => medir(cerrado, ...p).distancia < 15).length / c.puntos.length;
  assert.equal(desvio.tipo, 'desvio');
  assert.ok(cerca(directo) > .5 && cerca(desvio) < .05, `${cerca(directo)} ${cerca(desvio)}`);
  assert.ok(desvio.metros > directo.metros * 1.5);
});
