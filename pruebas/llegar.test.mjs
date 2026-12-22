import test from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, medir, revisar, elegir, leerRespuesta, duracion } from '../demo/llegar.js';

// Un grado de latitud, de sur a norte: unos 111 km.
const camino = [[-26, -57], [-25.5, -57], [-25, -57]];
const aviso = (id, lat, lon, extra = {}) => ({id, lat, lon, tipo: 'puente', aprox: false, estado: 'vigente', ...extra});
const ids = lista => lista.map(({x}) => x.id);

test('decodifica la polilínea de ejemplo del formato', () => {
  assert.deepEqual(decodificar('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  assert.throws(() => decodificar('_p~iF~'));
});

test('mide la distancia al tramo, no solo a sus puntas', () => {
  const m = medir(camino, -25.75, -56.99);
  assert.ok(Math.abs(m.distancia - 1001) < 5, String(m.distancia));
  assert.ok(Math.abs(m.avance - 27799) < 30, String(m.avance));
  assert.ok(medir(camino, -24.9, -57).distancia > 11000);
});

test('separa lo que está en el camino, lo cercano y lo previo, en orden de recorrido', () => {
  const r = revisar(camino, [
    aviso('lejos', -25.5, -57.01),
    aviso('segundo', -25.2, -57),
    aviso('primero', -25.8, -57.0005),
    aviso('aprox', -25.6, -57.02, {aprox: true}),
    aviso('barrio', -25.4, -57.005, {tipo: 'barrio'}),
    aviso('barrio-lejos', -25.4, -57.02, {tipo: 'barrio', aprox: true}),
    aviso('previo', -25.3, -57, {estado: 'previo'})
  ], [{id: 'v', posicion: {lat: -25.5, lng: -57.0015}}, {id: 'v-lejos', posicion: {lat: -25.5, lng: -57.004}}]);
  assert.deepEqual(ids(r.enCamino), ['primero', 'segundo']);
  assert.deepEqual(ids(r.cerca), ['aprox', 'barrio']);
  assert.deepEqual(ids(r.previos), ['previo']);
  assert.deepEqual(ids(r.vecinos), ['v']);
});

test('elige el camino con menos avisos y respeta el orden en un empate', () => {
  const con = (enCamino, cerca = 0) => ({revision: {enCamino: Array(enCamino), cerca: Array(cerca), vecinos: []}});
  assert.equal(elegir([con(2), con(1), con(1)]), 1);
  assert.equal(elegir([con(1), con(0, 9)]), 1);
  assert.equal(elegir([con(0), con(0)]), 0);
});

test('rechaza una respuesta sin rutas y arma la duración', () => {
  assert.throws(() => leerRespuesta({code: 'NoRoute'}));
  assert.throws(() => leerRespuesta({code: 'Ok', routes: []}));
  const datos = leerRespuesta({code: 'Ok', waypoints: [{distance: 3}, {distance: 900}],
    routes: [{geometry: '_p~iF~ps|U_ulLnnqC', distance: 10, duration: 20}]});
  assert.equal(datos.caminos[0].puntos.length, 2);
  assert.deepEqual(datos.desvios, [3, 900]);
  assert.deepEqual([10, 3600, 20719].map(duracion), ['1 min', '1 h', '5 h 45 min']);
});
