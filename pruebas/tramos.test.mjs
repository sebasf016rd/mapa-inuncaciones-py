// herramientas/tramos.mjs en una copia aparte, con servicios inventados: no usa la red ni toca demo/tramos.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodificar } from '../demo/llegar.js';
import { TRAMOS } from '../demo/tramos.js';

const RAIZ = fileURLToPath(new URL('../', import.meta.url));
const SERVICIOS = `
const codificar = puntos => { let t = '', a = 0, b = 0; const n = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { t += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } t += String.fromCharCode(v + 63); };
  for (const [x, y] of puntos) { const f = Math.round(x * 1e5), c = Math.round(y * 1e5); n(f - a); n(c - b); a = f; b = c; } return t; };
const esperar = setTimeout;
globalThis.setTimeout = f => esperar(f, 0);
AbortSignal.timeout = () => undefined;
globalThis.fetch = async (url, o) => {
  if (o?.body) return {ok: true, json: async () => ({elements: String(o.body.get('data')).match(/id:([\\d,]+)/)[1].split(',').map((id, i) => ({id: +id, geometry: [{lat: -25 - i / 100, lon: -57}, {lat: -25.01 - i / 100, lon: -57}]}))})};
  const puntos = url.split('/driving/')[1].split('?')[0].split(';').map(p => p.split(',').map(Number).reverse());
  return {ok: true, json: async () => ({code: 'Ok', waypoints: puntos.map(() => ({distance: +process.env.LEJOS || 1})),
    routes: [{geometry: codificar(puntos), legs: [{steps: [{distance: 1000, ref: process.env.RUTA ?? 'PY22', name: process.env.NOMBRE || ''}]}]}]})};
};`;

// Corre la herramienta con los avisos cambiados y devuelve lo que escribió, o el error.
async function correr(cambiar, entorno = {}, ...pedidos) {
  const lugar = mkdtempSync(join(tmpdir(), 'tramos-'));
  try {
    for (const f of ['herramientas/tramos.mjs', 'demo/llegar.js', 'demo/limite.js', 'demo/tramos.js', 'demo/comunidad/zonas.js']) cpSync(join(RAIZ, f), join(lugar, f), {recursive: true});
    const datos = JSON.parse(readFileSync(join(RAIZ, 'reportes.json'), 'utf8'));
    cambiar(datos.reportes);
    writeFileSync(join(lugar, 'reportes.json'), JSON.stringify(datos));
    writeFileSync(join(lugar, 'servicios.mjs'), SERVICIOS);
    const antes = readFileSync(join(lugar, 'demo/tramos.js'), 'utf8');
    const node = (...args) => new Promise(ok => execFile(process.execPath, args, {cwd: lugar, env: {...process.env, NODE_OPTIONS: '', ...entorno}}, (error, salida, fallas) => ok({error, salida, fallas})));
    const {error, fallas, salida} = await node('--import', pathToFileURL(join(lugar, 'servicios.mjs')).href, 'herramientas/tramos.mjs', ...pedidos);
    const texto = readFileSync(join(lugar, 'demo/tramos.js'), 'utf8');
    return {error: error && fallas, salida, igual: texto === antes, sobran: readdirSync(join(lugar, 'demo')).filter(f => f.endsWith('.nuevo')),
      tramos: JSON.parse(texto.slice(texto.indexOf('= {') + 2, texto.lastIndexOf(';'))), revisar: (await node('herramientas/tramos.mjs', '--revisar')).salida};
  } finally {
    rmSync(lugar, {recursive: true, force: true});
  }
}
const nuevo = (tramo, extra) => r => { r.push({id: 'nuevo', estado: 'vigente', tipo: 'ruta', corte: 'total', titulo: 'Nuevo', lugar: 'Ruta PY22 en Tal', lat: -25, lon: -56, aprox: true, tramo, ...extra}); };
const PUNTOS = [[-25, -56], [-25.1, -56.1]];

test('un "tramo" de reportes.json se dibuja, y reemplaza al que ya tenía el aviso', {concurrency: true}, async t => {
  await Promise.all([
    t.test('aviso nuevo', async () => {
      const r = await correr(nuevo(PUNTOS));
      assert.equal(r.error, null);
      assert.deepEqual(r.tramos.nuevo.lineas.map(decodificar), [PUNTOS]);
      assert.doesNotMatch(r.revisar, /nuevo/);
    }),
    t.test('la ruta puede venir solo en el nombre', async () => {
      assert.equal((await correr(nuevo(PUNTOS, {lugar: 'Ruta PY09 en Tal'}), {RUTA: '', NOMBRE: 'Ruta Nacional 9'})).error, null);
    }),
    t.test('aviso con un tramo ya dibujado', async () => {
      const r = await correr(l => { l.find(x => x.id === 'sp-py22-rosario-volendam').tramo = PUNTOS; });
      assert.equal(r.error, null);
      assert.equal(r.tramos['py22-rosario-volendam'], undefined);
      assert.deepEqual(r.tramos['sp-py22-rosario-volendam'].lineas.map(decodificar), [PUNTOS]);
    }),
    t.test('tramo compartido: los otros avisos conservan el suyo', async () => {
      const r = await correr(l => { l.find(x => x.id === 'ph-ninfa-py12').tramo = PUNTOS; }, {RUTA: 'PY12'});
      assert.deepEqual(Object.keys(r.tramos['py12-bruguez'].avisos), ['ph-gralbruguez']);
      assert.equal(r.tramos['ph-ninfa-py12'].grupo, 'py12');
      assert.deepEqual(r.tramos['ph-ninfa-py12'].lineas.map(decodificar), [PUNTOS]);
    })
  ]);
});

test('se puede dibujar uno solo: los demás quedan guardados como estaban, también si su aviso cambió', async () => {
  const r = await correr(l => { nuevo(PUNTOS)(l); l.find(x => x.id === 'sp-py22-rosario-volendam').lugar = 'Ruta PY22 en otro lado'; }, {}, 'nuevo');
  assert.equal(r.error, null);
  const {nuevo: agregado, ...otros} = r.tramos;
  assert.deepEqual(agregado.lineas.map(decodificar), [PUNTOS]);
  assert.deepEqual(otros, TRAMOS);
  assert.match(r.revisar, /sp-py22-rosario-volendam: sin tramo, o cambió/);
  const mal = await correr(() => {}, {}, 'no-existe');
  assert.match(mal.error, /No hay un tramo «no-existe»/);
  assert.equal(mal.igual, true);
});

test('volver a dibujar los mismos puntos no da por revisado un corte que cambió', {concurrency: true}, async t => {
  const PY22 = 'sp-py22-rosario-volendam', pendiente = (r, id) => r.revisar.split('\n').some(l => l.startsWith(id + ': sin tramo, o cambió'));
  const cambiar = (id, otro = {}) => l => Object.assign(l.find(x => x.id === id), {lugar: 'Ruta PY22, tramo Villa del Rosario – Puerto Rosario'}, otro);
  await Promise.all([
    t.test('pide que se confirme', async () => {
      const r = await correr(cambiar(PY22), {}, 'py22-rosario-volendam');
      assert.equal(r.error, null);
      assert.match(r.salida, /REVISAR py22-rosario-volendam: cambió el lugar/);
      assert.equal(pendiente(r, PY22), true);
      const todos = await correr(cambiar(PY22));
      assert.equal(pendiente(todos, PY22), true, 'tampoco al dibujar todos');
    }),
    t.test('confirmado queda al día', async () => {
      const r = await correr(cambiar(PY22), {}, 'py22-rosario-volendam', '--confirmar');
      assert.equal(pendiente(r, PY22), false);
      assert.match((await correr(() => {}, {}, '--confirmar')).error, /hay que decir qué tramo/);
    }),
    t.test('puntos nuevos en reportes.json ya son una revisión', async () => {
      const r = await correr(cambiar(PY22, {tramo: PUNTOS}), {}, PY22);
      assert.equal(pendiente(r, PY22), false);
      assert.equal(r.tramos['py22-rosario-volendam'], undefined);
    }),
    t.test('un pedido no toca los demás, aunque un aviso haya pasado a tener su tramo', async () => {
      const separar = l => { l.find(x => x.id === 'ph-ninfa-py12').tramo = PUNTOS; l.find(x => x.id === 'ph-gralbruguez').lugar += ' y 15 km más'; };
      const otro = await correr(separar, {}, 'py22-rosario-volendam');
      assert.deepEqual(Object.keys(otro.tramos).filter(c => JSON.stringify(otro.tramos[c]) !== JSON.stringify(TRAMOS[c])), ['py22-rosario-volendam']);
      assert.equal(pendiente(otro, 'ph-gralbruguez'), true);
      const suyo = await correr(separar, {RUTA: 'PY12'}, 'ph-ninfa-py12');
      assert.deepEqual(Object.keys(suyo.tramos['py12-bruguez'].avisos), ['ph-gralbruguez']);
      assert.deepEqual(suyo.tramos['py12-bruguez'].lineas, TRAMOS['py12-bruguez'].lineas);
      assert.deepEqual([pendiente(suyo, 'ph-gralbruguez'), pendiente(suyo, 'ph-ninfa-py12')], [true, false]);
    })
  ]);
});

test('con algo mal no se escribe nada y se dice qué es', {concurrency: true}, async t => {
  await Promise.all([
    ['al revés', nuevo(PUNTOS.map(([a, b]) => [b, a])), /al revés/],
    ['mismo punto', nuevo([PUNTOS[0], PUNTOS[0]]), /mismo lugar/],
    ['fuera del país', nuevo([PUNTOS[0], [-34.6, -58.4]]), /fuera de Paraguay/],
    ['un solo punto', nuevo([PUNTOS[0]]), /2 a 20 puntos/],
    ['texto', nuevo([['-25', '-56'], PUNTOS[1]]), /con números/],
    ['lejos de la ruta', nuevo(PUNTOS), /1200 m de la ruta/, {LEJOS: '1200'}],
    ['otra ruta', nuevo(PUNTOS), /0 % del camino va por PY22/, {RUTA: 'PY03'}],
    ['otra ruta, con el nombre largo', nuevo(PUNTOS, {lugar: 'Ruta Nacional 9 en Tal'}), /0 % del camino va por PY9/, {RUTA: 'PY03'}]
  ].map(([nombre, cambiar, espera, entorno]) => t.test(nombre, async () => {
    const r = await correr(cambiar, entorno);
    assert.match(r.error, espera);
    assert.deepEqual([r.igual, r.sobran], [true, []]);
    // Lo que se puede saber sin la red lo dice también «--revisar».
    if (!entorno) assert.match(r.revisar, espera);
    assert.match(r.revisar, /nuevo: /);
  })));
});
