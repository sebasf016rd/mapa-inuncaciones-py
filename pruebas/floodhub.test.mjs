import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crearBuscador} from '../demo/ruteo.js';
import {cruces, simular, validar, vigentes} from '../demo/floodhub/datos.js';

const hora = 3600000;
const ahora = Date.parse('2026-12-23T01:00:00Z');
const fecha = n => new Date(ahora + n * hora).toISOString().replace('.000', '');
const cuadrado = (a, b) => [[a, a], [a, b], [b, b], [b, a], [a, a]];
const zona = {desde: fecha(2), hasta: fecha(8), minimo: true,
  zonas: [[cuadrado(0, 10), cuadrado(2, 6)], [cuadrado(12, 13)]]};
const regla = {punto: [3, 3], nivel: 'SEVERE', desde: fecha(-1), hasta: fecha(4), emitido: fecha(-1)};
const archivo = {version: 1, ejemplo: true, consulta: fecha(0), estaciones: 2, alertas: [regla], eventos: [zona]};

test('la plantilla pública empieza al abrir el enlace, sin rejuvenecer datos reales', () => {
  const plantilla = JSON.parse(readFileSync(new URL('../demo/floodhub/ejemplo.json', import.meta.url)));
  const datos = validar(simular(plantilla, ahora + 123), true, ahora);
  assert.equal(datos.consulta, fecha(0));
  assert.equal(datos.eventos[0].desde, fecha(2));
  assert.equal(datos.eventos[0].hasta, fecha(26));
  assert.equal(datos.alertas[0].emitido, fecha(-1));
  assert.equal(vigentes(datos, ahora).length, 3);
  assert.equal(vigentes(datos, ahora + 13 * hora).length, 0);
  assert.equal(vigentes(plantilla, ahora).length, 0);
  assert.throws(() => simular({...plantilla, ejemplo: false}, ahora));
});

test('separa la muestra local de las respuestas reales', () => {
  assert.equal(validar(archivo, true, ahora), archivo);
  assert.throws(() => validar(archivo, false, ahora));
  assert.throws(() => validar({...archivo, ejemplo: false}, true, ahora));
  assert.throws(() => validar({...archivo, consulta: fecha(1)}, true, ahora));
  assert.throws(() => validar({...archivo, consulta: '2026-02-30T01:00:00Z'}, true, ahora));
  assert.throws(() => validar({...archivo, estaciones: 0}, true, ahora));
  assert.throws(() => validar({...archivo, alertas: [{...regla, punto: [null, 4]}]}, true, ahora));
  assert.throws(() => validar({...archivo, alertas: [{...regla, nivel: 'UNKNOWN'}]}, true, ahora));
  assert.throws(() => validar({...archivo, eventos: [{...zona, zonas: [[cuadrado(1, 3).slice(0, -1)]]}]}, true, ahora));
  assert.throws(() => validar({...archivo, eventos: [{...zona, hasta: zona.desde}]}, true, ahora));
});

test('muestra pronósticos futuros con plazo y retira los vencidos sin esperar otra descarga', () => {
  assert.deepEqual(vigentes(archivo, ahora), [zona, regla]);
  assert.deepEqual(vigentes(archivo, ahora + 4 * hora), [zona]);
  assert.deepEqual(vigentes(archivo, ahora + 8 * hora), []);
  assert.deepEqual(vigentes({...archivo, consulta: fecha(-13)}, ahora), []);
  assert.deepEqual(vigentes({...archivo, alertas: [{...regla, emitido: fecha(-25)}]}, ahora), [zona]);
  assert.deepEqual(vigentes(null, ahora), []);
});

test('una estación, incluso sobre la calle, no define una zona', () => {
  assert.deepEqual(cruces([regla], [[3, 3], [3, 4]]), []);
  assert.throws(() => validar({...archivo, alertas: [{...regla, zonas: zona.zonas}]}, true, ahora));
});

test('revisa el segmento completo, los bordes y cada parte de una zona', () => {
  for (const puntos of [
    [[1, -1], [1, 11]], [[11, 11], [10, 10]], [[-1, 0], [12, 0]],
    [[1, 1]], [[10, 5]], [[12.5, 12.5]], [[3, 3], [3, 7]], [[1, 2], [1, 3]]
  ]) assert.deepEqual(cruces([regla, zona], puntos), [zona], JSON.stringify(puntos));
  for (const puntos of [
    [], [[3, 3]], [[3, 3], [4, 4]], [[-1, 5], [-1, 23]], [[3, -2], [7, -2]], [[11, 11]]
  ]) assert.deepEqual(cruces([regla, zona], puntos), [], JSON.stringify(puntos));
});

test('una diagonal que solo toca la caja de la zona no genera avisos', () => {
  const triangulo = {zonas: [[[[0, 0], [0, 6], [6, 0], [0, 0]]]]};
  assert.deepEqual(cruces([triangulo], [[4, 5], [5, 4]]), []);
  assert.deepEqual(cruces([triangulo], [[1, 2]]), [triangulo]);
  assert.deepEqual(cruces([triangulo], [[6, 6], [0, 0]]), [triangulo]);
});

test('un extremo dentro de la zona cuenta aunque la calle termine fuera', async () => {
  const {eventos} = JSON.parse(readFileSync(new URL('../demo/floodhub/ejemplo.json', import.meta.url)));
  const buscador = crearBuscador(async nombre =>
    JSON.parse(readFileSync(new URL('../demo/calles/' + nombre + '.json', import.meta.url))));
  const extremos = [[-27.31469, -55.89815], [-27.31646, -55.8921]];
  const {caminos: [{puntos}]} = await buscador.buscar({extremos});
  assert.deepEqual(cruces(eventos, puntos), [], 'la calle queda fuera de la zona');
  assert.deepEqual(cruces(eventos, puntos, extremos), eventos, 'destino');
  assert.deepEqual(cruces(eventos, [...puntos].reverse(), [...extremos].reverse()), eventos, 'salida');
  assert.deepEqual(cruces(eventos, puntos, [extremos[0], puntos.at(-1)]), []);
});
