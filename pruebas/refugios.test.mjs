import test from 'node:test';
import assert from 'node:assert/strict';
import {leerLista, combinar} from '../demo/refugios/lista.js';
import {atenderRefugios} from '../cloudflare/api-refugios.mjs';
import {reunir} from '../demo/refugios/capa.js';
import {MUNICIPALES, FECHA} from '../demo/refugios/municipales.js';
import {PUNTOS, CON_AGUA} from '../demo/refugios/puntos.js';

const AHORA = Date.parse('2026-12-29T14:00:00-03:00');
const planilla = `,,MATRIZ\r\nID,N,Nombre del refugio,Propietario,Cantidad de Familias,26/12,28/12,CONTACTO MUN ASU,Observaciones,"KITS,\nENTREGADOS"\r
REF-1,1,"Club ""Uno"", cancha",Privado,90,80,75,Ana 0981 000000,ALBERGUE LLENO,\r
,2,Plaza Dos,Ocupación,10,12,,,,\r
REF-3,3,Capilla,"Inundado, se trasladaron",5,6,,,,\r\n`;

test('toma el último recuento, el estado y el año de la planilla', () => {
  const {fecha, lista} = leerLista(planilla, AHORA);
  assert.equal(fecha, '2026-12-28');
  assert.equal(leerLista(planilla, Date.parse('2027-01-02T12:00:00-03:00')).fecha, '2026-12-28');
  assert.deepEqual(lista.get(1), {nombre: 'Club "Uno", cancha', familias: 75, lleno: true, ocupacion: false, cerrado: false});
  assert.equal(lista.get(2).familias, 12);
  assert.ok(!JSON.stringify([...lista]).includes('0981'));
  assert.throws(() => leerLista('<html></html>', AHORA));
});

test('actualiza por número y nombre, y saca los cerrados', () => {
  const {lista} = leerLista(planilla, AHORA);
  const base = [[1, 'Club "Uno", cancha', 90, -25.3, -57.6, 'v'], [2, 'Plaza  dos', 10, -25.3, -57.6, ''], [3, 'Capilla', 5, -25.3, -57.6, 'v']];
  assert.deepEqual(combinar(base, lista).map(r => [r[0], r[2], r[5]]), [[1, 75, 'vl'], [2, 12, 'o']]);
  assert.throws(() => combinar([[1, 'Otro', 1, 0, 0, ''], [2, 'Otro más', 1, 0, 0, '']], lista));
});

test('la demo entrega la lista sin contactos y no inventa datos si el portal falla', async t => {
  const pedido = new Request('https://demo.example/api/refugios'), ctx = {waitUntil() {}};
  t.mock.method(globalThis, 'fetch', async () => new Response(planilla));
  const r = await atenderRefugios(pedido, ctx, undefined, AHORA), texto = await r.text();
  assert.equal(r.status, 200);
  assert.equal(new Map(JSON.parse(texto).lista).get(1).familias, 75);
  assert.doesNotMatch(texto, /Ana|0981/);
  globalThis.fetch.mock.mockImplementation(async () => new Response('caído', {status: 500}));
  assert.equal((await atenderRefugios(pedido, ctx, undefined, AHORA)).status, 502);
  assert.equal((await atenderRefugios(new Request(pedido, {method: 'POST'}), ctx)).status, 405);
});

test('cada refugio tiene lugar, fecha y fuente, sin teléfonos', () => {
  const todos = reunir(MUNICIPALES, FECHA, AHORA);
  assert.equal(new Set(todos.map(p => p.id)).size, todos.length);
  for (const p of todos) {
    assert.ok(p.nombre && p.lugar && p.lat > -27.7 && p.lat < -19.2 && p.lon > -62.7 && p.lon < -54.2, p.id);
    assert.equal(new Date(p.visto).toISOString().slice(0, 10), p.visto, p.id);
    assert.match(p.fuente[1], /^https:\/\//);
    assert.doesNotMatch([p.nombre, p.lugar, p.nota].join(' '), /@|\d{6}|\b0?9\d\d[ )-]?\d{3}/, p.id);
  }
  for (const n of Object.keys(CON_AGUA)) assert.ok(MUNICIPALES.some(m => m[0] === Number(n)), n);
  assert.equal(todos.find(p => p.id === 'co-abasto').confirmado, true);
  assert.equal(todos.find(p => p.id === 'ne-cerrito').confirmado, false);
  assert.ok(PUNTOS.length);
});
