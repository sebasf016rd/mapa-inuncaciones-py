// herramientas/tramos.mjs en una copia aparte, con servicios inventados: no usa la red ni toca demo/tramos.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodificar, medir, paraRodear, revisar, sobreTramo } from '../demo/llegar.js';
import { armarRed, crearBuscador } from '../demo/ruteo.js';
import { CAMBIOS, TRAMOS } from '../demo/tramos.js';

const RAIZ = fileURLToPath(new URL('../', import.meta.url));
const SERVICIOS = `
const codificar = puntos => { let t = '', a = 0, b = 0; const n = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { t += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } t += String.fromCharCode(v + 63); };
  for (const [x, y] of puntos) { const f = Math.round(x * 1e5), c = Math.round(y * 1e5); n(f - a); n(c - b); a = f; b = c; } return t; };
const esperar = setTimeout;
globalThis.setTimeout = f => esperar(f, 0);
AbortSignal.timeout = () => undefined;
function geometria(id, i) {
  if (id === 23146738) return [{lat: -25.2767017, lon: -57.6401661}, {lat: -25.2767475, lon: -57.6400746}];
  if (id === 817924082 && !process.env.SIN_CRUCE) return [{lat: -25.2767475, lon: -57.6400746},
    {lat: -25.2768654, lon: -57.6399303}, {lat: -25.279418, lon: -57.6368055}];
  if (process.env.VUELVEN) return [{lat: -25, lon: -57}, {lat: -25.01, lon: -57 - i / 5000}];
  return [i, i + 1].map(k => ({lat: +(-25 - k / 100).toFixed(2), lon: -57}));
}
globalThis.fetch = async (url, o) => {
  if (o?.body) return {ok: true, json: async () => ({elements: String(o.body.get('data')).match(/id:([\\d,]+)/)[1].split(',').map((id, i) => ({id: +id, geometry: geometria(+id, i)}))})};
  const puntos = url.split('/driving/')[1].split('?')[0].split(';').map(p => p.split(',').map(Number).reverse());
  return {ok: true, json: async () => ({code: 'Ok', waypoints: puntos.map(() => ({distance: +process.env.LEJOS || 1})),
    routes: [{geometry: codificar(puntos), legs: [{steps: [{distance: 1000, ref: process.env.RUTA ?? 'PY22', name: process.env.NOMBRE || ''}]}]}]})};
};`;

// Partir de los avisos que se leyeron al dibujar. Una actualización de noticias
// puede quitar un aviso o pasarlo a «previo» y dejar sin probar la revisión de cortes vigentes.
function avisosDePrueba() {
  const porId = new Map();
  for (const {avisos, titulo, lineas} of Object.values(TRAMOS)) {
    const [lat, lon] = decodificar(lineas[0])[0];
    for (const [id, lugar] of Object.entries(avisos)) porId.set(id, {titulo, lugar, detalle: '', lat, lon});
  }
  for (const {avisos, lineas} of Object.values(CAMBIOS)) {
    const [lat, lon] = decodificar(lineas[0])[0];
    for (const [id, leido] of Object.entries(avisos)) porId.set(id, {lat, lon, ...porId.get(id), ...leido});
  }
  return [...porId].map(([id, datos]) => ({id, estado: 'vigente', tipo: 'ruta', corte: 'total', ...datos}));
}

// Corre la herramienta con los avisos cambiados y devuelve lo que escribió, o el error.
async function correr(cambiar, entorno = {}, ...pedidos) {
  const lugar = mkdtempSync(join(tmpdir(), 'tramos-'));
  try {
    for (const f of ['herramientas/tramos.mjs', 'demo/llegar.js', 'demo/limite.js', 'demo/tramos.js', 'demo/comunidad/zonas.js']) cpSync(join(RAIZ, f), join(lugar, f), {recursive: true});
    const datos = {reportes: avisosDePrueba()};
    cambiar(datos.reportes);
    writeFileSync(join(lugar, 'reportes.json'), JSON.stringify(datos));
    writeFileSync(join(lugar, 'servicios.mjs'), SERVICIOS);
    const antes = readFileSync(join(lugar, 'demo/tramos.js'), 'utf8');
    const node = (...args) => new Promise(ok => execFile(process.execPath, args, {cwd: lugar, env: {...process.env, NODE_OPTIONS: '', ...entorno}}, (error, salida, fallas) => ok({error, salida, fallas})));
    const {error, fallas, salida} = await node('--import', pathToFileURL(join(lugar, 'servicios.mjs')).href, 'herramientas/tramos.mjs', ...pedidos);
    const texto = readFileSync(join(lugar, 'demo/tramos.js'), 'utf8'), [tramos, cambios] = [...texto.matchAll(/^export const \w+ = (.*?);$/gms)].map(([, json]) => JSON.parse(json));
    return {error: error && fallas, salida, igual: texto === antes, sobran: readdirSync(join(lugar, 'demo')).filter(f => f.endsWith('.nuevo')),
      tramos, cambios, revisar: (await node('herramientas/tramos.mjs', '--revisar')).salida};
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
  assert.deepEqual([otros, r.cambios], [TRAMOS, CAMBIOS]);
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

test('dos calzadas que se tocan en una punta quedan como dos líneas', async () => {
  const cuantas = r => r.tramos['general-santos'].lineas.map(l => decodificar(l).length);
  const [siguen, vuelven] = await Promise.all([correr(() => {}, {}, 'general-santos'), correr(() => {}, {VUELVEN: '1'}, 'general-santos')]);
  assert.deepEqual([siguen.error, vuelven.error, cuantas(siguen), cuantas(vuelven)], [null, null, [2], [2, 2, 2, 2, 2]]);
});

// Cuando la calle vuelva a la normalidad y se saque de CAMBIOS, estas ya no tienen con qué probar.
const YPANE = CAMBIOS['costanera-rio-ypane'], sinYpane = {skip: !YPANE}, SUYOS = Object.keys(YPANE?.avisos || {});
// Los avisos de esa calle como cuando se leyeron, con lo que se les agregue después o con otro texto.
const suyos = (cambio = '') => l => {
  for (const x of l) if (SUYOS.includes(x.id)) {
    const leido = YPANE.avisos[x.id];
    Object.assign(x, leido, {estado: 'vigente'}, typeof cambio === 'string' ? {detalle: (leido.detalle + ' ' + cambio).trim()}
      : typeof cambio === 'function' ? {detalle: cambio(leido.detalle)} : cambio);
  }
};
test('lo que un aviso cuenta además de su corte se dibuja por su nombre, desde la punta por donde no se entra', sinYpane, async () => {
  const r = await correr(suyos(), {}, 'costanera-rio-ypane'), {lineas, ...datos} = r.cambios['costanera-rio-ypane'], {lineas: antes, ...iguales} = CAMBIOS['costanera-rio-ypane'];
  assert.equal(r.error, null);
  // Las vías inventadas van de norte a sur, y la punta de la Costanera les queda más cerca del sur.
  assert.deepEqual([lineas.map(decodificar), datos], [[[[-25.04, -57], [-25, -57]]], iguales]);
  assert.deepEqual([r.tramos, r.cambios['costanera-chacarita']], [TRAMOS, CAMBIOS['costanera-chacarita']]);
  assert.equal(CAMBIOS['costanera-chacarita'].sentido, undefined, 'cerrada para los dos lados');
});

test('--revisar dice cuándo hay que mirar otra vez lo que cuentan los avisos', {...sinYpane, concurrency: true}, async t => {
  await Promise.all([
    ['todo igual', suyos(), null],
    ['corrección en el título', suyos({titulo: 'Ahora solo se entra'}), /as-costanera-montevideo cambió titulo/],
    ['corrección en la ubicación', suyos({ubicacion: 'Solo salida'}), /as-costanera-montevideo cambió ubicacion/],
    ['ya son previos', suyos({estado: 'previo'}), /costanera-rio-ypane: sus avisos ya son previos/],
    ['ya no lo dicen', suyos({detalle: 'Hoy: sigue cerrada.'}), /costanera-rio-ypane: as-costanera-montevideo ya no dice «La calle Río Ypané queda en sentido único/],
    // A los avisos se les agrega al final. Que sigue cerrado no cambia nada; otra cosa, puede ser.
    ['se agrega que sigue cerrado', suyos('23/12 ABC: el acceso sigue cerrado.'), null],
    ['se agrega otra cosa', suyos('23/12: la calle Río Ypané ahora es solo de entrada.'), /costanera-rio-ypane: as-costanera-canadon ahora agrega «23\/12: la calle Río Ypané ahora es solo de entrada\.»\. Leelo/],
    ['se corrige lo de antes', suyos(t => '23/12: volvió la doble mano. ' + t.replace('por la crecida', 'por el agua')), /costanera-rio-ypane: as-costanera-gralsantos cambió lo que decía: antes «21\/12: .* por la crecida», ahora «23\/12: volvió la doble mano\. 21\/12: .* por el agua»\. Leelo/],
    ['se corrige una palabra', suyos(t => t.replace('acceso cerrado', 'acceso cortado')), /as-costanera-gralsantos cambió lo que decía: antes «cerrado,», ahora «cortado,»\. Leelo/],
    ['cambió el id', l => { suyos()(l); l.find(x => x.id === SUYOS[0]).id = 'otro'; }, /costanera-rio-ypane: ya no existe el aviso as-costanera-montevideo/],
    ['otro aviso cuenta un cambio de mano', l => { suyos()(l); nuevo(undefined, {lugar: 'Calle Tal', detalle: 'La calle Tal queda con mano única hacia el sur.'})(l); }, /nuevo: cuenta un cambio de mano que no está en CAMBIOS/]
  ].map(([nombre, cambiar, espera]) => t.test(nombre, async () => {
    const {revisar} = await correr(cambiar, {}, 'py22-rosario-volendam');
    if (espera) assert.match(revisar, espera);
    else assert.doesNotMatch(revisar, /costanera-(rio|cha)|cambio de mano/);
  })));
});

test('lo que se le agrega a un aviso que cuenta un cambio de mano queda pendiente hasta que alguien lo confirma', {...sinYpane, concurrency: true}, async t => {
  const clave = 'costanera-rio-ypane', otra = '23/12 ABC: el río bajó 5 cm.', pide = /costanera-rio-ypane: as-costanera-montevideo ahora agrega «23\/12 ABC: el río bajó 5 cm\.»/, guarda = r => r.cambios[clave].avisos;
  await Promise.all([
    t.test('dibujarlo de nuevo no alcanza', async () => {
      const r = await correr(suyos(otra), {}, clave);
      assert.match(r.salida, /^REVISAR costanera-rio-ypane: as-costanera-montevideo ahora agrega/m);
      assert.deepEqual([r.error, guarda(r)], [null, YPANE.avisos]);
      assert.match(r.revisar, pide);
    }),
    t.test('confirmado queda al día, también si es uno solo', async () => {
      const uno = l => { suyos()(l); l.find(x => x.id === SUYOS[0]).detalle += ' ' + otra; }, r = await correr(uno, {}, clave, '--confirmar');
      assert.deepEqual([r.error, guarda(r)], [null, {...YPANE.avisos, [SUYOS[0]]: {...YPANE.avisos[SUYOS[0]], detalle: `${YPANE.avisos[SUYOS[0]].detalle} ${otra}`}}]);
      assert.doesNotMatch(r.revisar, /costanera-rio-ypane/);
      assert.match(r.revisar, /costanera-chacarita: as-costanera-montevideo ahora agrega/, 'cada dibujo se confirma aparte');
    }),
    t.test('que sigue cerrado se guarda sin preguntar', async () => {
      const r = await correr(suyos('23/12 ABC: el acceso sigue cerrado.'), {}, clave);
      assert.doesNotMatch(r.salida, /REVISAR/);
      assert.match(guarda(r)[SUYOS[0]].detalle, /sigue cerrado\.$/);
    }),
    t.test('si ya no lo dice no se puede confirmar', async () => {
      const r = await correr(suyos({detalle: 'Hoy: volvió a la doble mano.'}), {}, clave, '--confirmar');
      assert.match(r.salida, /REVISAR costanera-rio-ypane: as-costanera-montevideo ya no dice/);
      assert.deepEqual(guarda(r), YPANE.avisos);
      assert.match(r.revisar, /as-costanera-montevideo ya no dice/);
    })
  ]);
});

test('cada dibujo de CAMBIOS va por cuadras de calles que existen, y se nota salir o llegar por la mitad de una', () => {
  // «¿Puedo llegar?» mira cuadra por cuadra si se va por ahí: si el dibujo y las calles no coinciden, no lo nota.
  const leer = n => JSON.parse(readFileSync(join(RAIZ, 'demo/calles', n + '.json'), 'utf8')), {cuadro, archivos} = leer('indice'), metros = l => l.slice(1).reduce((s, [a, b], i) => s + Math.hypot(a - l[i][0], (b - l[i][1]) * Math.cos(a * Math.PI / 180)) * 111195, 0);
  // Los primeros `cuanto` metros de una cuadra.
  const primeros = (cuadra, cuanto) => {
    const salida = [cuadra[0]];
    for (let i = 1; i < cuadra.length && cuanto > 0; i++) {
      const [a, b] = [cuadra[i - 1], cuadra[i]], largo = medir([a, b], ...b).avance, t = Math.min(1, cuanto / largo);
      salida.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      cuanto -= largo;
    }
    return salida;
  };
  for (const [clave, c] of Object.entries(CAMBIOS)) {
    const avisos = Object.entries(c.avisos).map(([id, texto]) => ({id, ...texto, estado: 'vigente', tipo: 'ruta', corte: 'total', aprox: false, lat: 0, lon: 0}));
    let parciales = 0;
    const lineas = c.lineas.map(decodificar), nombres = new Set(lineas.flat().map(([lat, lng]) => [lng, lat].map(v => Math.floor(v * 1e5 / cuadro)).join('_')));
    const red = armarRed(['principal', ...[...nombres].filter(n => archivos[n])].map(n => ({datos: leer(n), huellas: true}))), dibujo = lineas.reduce((s, l) => s + metros(l), 0);
    let cubierto = 0;
    for (let e = 0; e < red.m; e++) {
      const cuadra = [];
      for (let i = red.inicio[e]; i < red.inicio[e + 1]; i++) cuadra.push([red.PY[i] / 1e5, red.PX[i] / 1e5]);
      if (Math.hypot(cuadra[0][0] - lineas[0][0][0], cuadra[0][1] - lineas[0][0][1]) > .05) continue;
      cubierto += sobreTramo(cuadra, {...c, sentido: false}, .8 * red.largo[e]).metros;
      // Para cada lado por donde se puede ir y que esté cerrado: los primeros metros de la cuadra, y los últimos.
      [cuadra, [...cuadra].reverse()].forEach((va, i) => {
        if (red.mano[e] === 2 - i || !sobreTramo(va, c, .8 * red.largo[e]).metros) return;
        for (const cuanto of [6, 10, 15, 23, 40, red.largo[e] / 2, red.largo[e]]) if (cuanto <= red.largo[e]) for (const camino of [primeros(va, cuanto), primeros([...va].reverse(), cuanto).reverse()]) {
          const {nivel, enCamino} = revisar(camino, avisos, []);
          assert.ok(nivel === 3 && enCamino.some(a => a.cambio === c), `${clave}: ${Math.round(cuanto)} de ${Math.round(red.largo[e])} m en ${camino[0]}`);
          parciales++;
        }
      });
    }
    assert.ok(parciales >= 14, clave);
    assert.ok(cubierto > .9 * dibujo && cubierto < 1.6 * dibujo, `${clave}: ${Math.round(cubierto)} de ${Math.round(dibujo)} m`);
  }
});

test('en Colón solo se rodea la entrada a Constant, hasta la primera conexión vehicular', {skip: !CAMBIOS['costanera-constant']}, async () => {
  const clave = 'costanera-constant', c = CAMBIOS[clave];
  const r = await correr(() => {}, {}, clave);
  assert.equal(r.error, null);
  assert.deepEqual(r.cambios[clave], c);
  const [entrada, cruce] = decodificar(c.lineas[0]);
  assert.deepEqual([entrada, cruce], [[-25.2767, -57.64017], [-25.27687, -57.63993]]);
  const x = {...c.avisos['as-colon-constant'], id: 'as-colon-constant', tipo: 'ruta', estado: 'vigente',
    corte: 'parcial', aprox: false, lat: entrada[0], lon: entrada[1]};
  const {firmes} = paraRodear([x], []);
  assert.deepEqual(firmes.puntos, []);
  assert.ok(firmes.manos.some(l => l[0][0] === entrada[0] && l[0][1] === entrada[1]));
  const usa = camino => revisar(camino, [x], []).enCamino.some(a => a.cambio === c);
  assert.equal(usa([entrada, cruce]), true);
  assert.equal(usa([cruce, [-25.27762, -57.63900]]), false);
  assert.equal(usa([entrada, [-25.27757, -57.64077]]), false);
  const rota = await correr(() => {}, {SIN_CRUCE: '1'}, clave);
  assert.match(rota.error, /Verificá los extremos/);
  assert.ok(rota.igual);
});

test('entrar al centro por Av. Colón no es usar Stella Maris, que empieza ahí', {skip: !TRAMOS['stella-maris']}, async () => {
  // De la Costanera a la Catedral por Colón, con las calles del 21/12/2026.
  const camino = decodificar('jxgyCzow~ICDe@`A_AlBgAjCUlAIhBHfA~BvLRp@jAhCHT@^Dz@T\\lDvBxClB~BvAbAwBrAqC_CuAwCgBoC_BdB{BpBkCgBeAtCkD|DwEJMxBeCf@aAhA_CbCvAJF'), t = TRAMOS['stella-maris'], {metros, dudoso} = sobreTramo(camino, t);
  assert.deepEqual([metros, dudoso], [0, false]);
  // El buscador tampoco lo toma como un corte: no propone rodearlo.
  const b = crearBuscador(async n => JSON.parse(readFileSync(join(RAIZ, 'demo/calles', n + '.json'), 'utf8')));
  const {caminos} = await b.buscar({extremos: [[-25.27612, -57.63876], [-25.27834, -57.64132]], firmes: {lineas: t.lineas.map(decodificar)}});
  assert.deepEqual(caminos.map(c => [c.tipo, c.metros < 400]), [['rapido', true]]);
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
