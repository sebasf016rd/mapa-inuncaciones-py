// Qué versión de un aviso repetido vale. La función está en demo/index.html: se prueba esa misma, sin abrir la página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pagina = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const [codigo] = pagina.match(/^function unaPorAviso\([\s\S]*?\n}\n/m);
const unaPorAviso = new Function('zonaAvisos', codigo + 'return unaPorAviso;')({contains: ([lat, lon]) => lat < -19 && lat > -28 && lon < -54 && lon > -63});

const aviso = extra => ({id: 'a', titulo: 'Aviso', lugar: 'Lugar', detalle: 'Detalle.', ubicacion: 'Exacta.', fecha: '2026-12-22', tipo: 'ruta', aprox: false, fuentes: ['ABC'],
  lat: -25, lon: -57, estado: 'vigente', corte: 'total', ...extra});
const COPIAS = {
  total: aviso(), otroLugar: aviso({lon: -56}), parcial: aviso({corte: 'parcial'}), previo: aviso({estado: 'previo'}),
  rota: aviso({lat: null}), previaRota: aviso({lat: null, estado: 'previo'}), malEscrita: aviso({estado: 'vijente'}), datoMal: aviso({lon: -56, detalle: 5})
};
const recordar = x => x ? new Map([['a', {...x, firma: JSON.stringify(x), clave: 'aviso a', marca: 'la del mapa'}]]) : new Map();
const ver = (nombres, antes) => unaPorAviso(nombres.map(n => COPIAS[n]), recordar(antes && COPIAS[antes]));
const ordenes = l => l.length < 2 ? [l] : l.flatMap((x, i) => ordenes([...l.slice(0, i), ...l.slice(i + 1)]).map(r => [x, ...r]));

test('con copias distintas, el orden no cambia el resultado', () => {
  const nombres = Object.keys(COPIAS).filter(n => n !== 'otroLugar');  // Otro lugar, igual de grave: ahí vale la última.
  for (const antes of [undefined, 'total', 'parcial', 'previo']) for (const a of nombres) for (const b of nombres) for (const c of nombres) {
    const vistos = new Set(ordenes([a, b, c]).map(o => { const [x] = ver(o, antes).lista; return x && [x.estado === 'vigente', x.corte].join(); }));
    assert.equal(vistos.size, 1, `antes ${antes}: ${a}, ${b}, ${c} da ${[...vistos].join(' o ')}`);
    // Un corte total bien cargado nunca se pierde.
    if ([a, b, c].includes('total')) assert.deepEqual([...vistos], ['true,total'], [antes, a, b, c].join());
  }
});

test('lo que se sabía antes solo le gana a una copia que lo da por previo', () => {
  const uno = (nombres, antes) => { const {lista: [x]} = ver(nombres, antes); return x && [x.estado, x.corte, x.lon].join(); };
  assert.equal(uno(['rota', 'total', 'parcial'], 'total'), 'vigente,total,-57');
  assert.equal(uno(['rota', 'previo'], 'total'), 'vigente,total,-57', 'no se sabe qué decía la rota');
  assert.equal(uno(['previaRota', 'previo'], 'total'), 'previo,total,-57');
  assert.equal(uno(['rota', 'total'], 'otroLugar'), 'vigente,total,-57', 'el lugar corregido');
  assert.equal(uno(['parcial'], 'total'), 'vigente,parcial,-57', 'una baja de verdad');
  assert.equal(uno(['total'], 'previo'), 'vigente,total,-57', 'una reapertura del aviso');
  assert.equal(uno(['rota']), undefined);
  assert.equal(uno(['total', 'otroLugar']), 'vigente,total,-56', 'igual de graves: la última');
});

test('entre dos copias igual de graves vale la que tiene todos sus datos y bien escritos', () => {
  for (const orden of [['total', 'datoMal'], ['datoMal', 'total'], ['datoMal', 'total', 'datoMal']]) {
    const {lista: [x], malos} = ver(orden);
    assert.deepEqual([x.lon, malos > 0], [-57, true], orden.join());
  }
  // También si el dato falta o no es texto, venga cuando venga. `corte` falta en muchos: no hace peor a la copia.
  const buena = COPIAS.total, vale = copias => unaPorAviso(copias, new Map()).lista[0].lon;
  for (const mal of [{aprox: 'false'}, {aprox: null}, {aprox: undefined}, {lugar: null}, {detalle: null}, {ubicacion: undefined}, {fecha: 5}, {tipo: null}, {fuentes: 'ABC'}, {fuentes: {}}, {fuentes: undefined}])
    for (const orden of [[buena, aviso({lon: -56, ...mal})], [aviso({lon: -56, ...mal}), buena]]) assert.equal(vale(orden), -57, JSON.stringify(orden));
  assert.equal(vale([aviso({corte: undefined}), aviso({lon: -56, corte: undefined})]), -56);
  // Una más grave gana igual, aunque le falte un dato, y también una sola.
  for (const orden of [['parcial', 'datoMal'], ['datoMal', 'parcial'], ['datoMal', 'previo'], ['datoMal']]) assert.deepEqual(ver(orden).lista.map(x => [x.corte, x.lon]), [['total', -56]], orden.join());
});

test('lo que tiene que ser texto y no lo es queda vacío, y el aviso se cuenta como mal cargado', () => {
  // Con `aprox` mal escrito no se sabe si el lugar es exacto: se toma como aproximado. Que falte un dato no es un error.
  const solo = extra => { const {lista: [x], malos} = unaPorAviso([aviso(extra)], new Map()); return [x.aprox, x.fuentes, malos]; };
  assert.deepEqual([solo({}), solo({aprox: 'false'}), solo({fuentes: 'ABC'}), solo({aprox: undefined, fuentes: undefined, lugar: null})],
    [[false, ['ABC'], 0], [true, ['ABC'], 1], [false, [], 1], [undefined, undefined, 0]]);
  const roto = {...COPIAS.total, lugar: ['Lugar'], detalle: 3, fecha: {}, corte: ['total'], tipo: null}, {lista: [x], malos} = unaPorAviso([roto], new Map());
  assert.deepEqual([x.lugar, x.detalle, x.fecha, x.corte, x.tipo, x.titulo, x.estado, malos], ['', '', '', '', null, 'Aviso', 'vigente', 1]);
  // Otra vez igual: sigue siendo el mismo aviso, y sigue mal cargado.
  const otra = unaPorAviso([roto], new Map([['a', x]]));
  assert.deepEqual([otra.lista[0] === x, otra.malos], [true, 1]);
  assert.deepEqual(unaPorAviso([null, 5, 'a', roto], new Map()).lista.length, 1);
});

test('un aviso igual conserva su marca, y solo las copias distintas se cuentan como mal cargadas', () => {
  assert.equal(ver(['total'], 'total').lista[0].marca, 'la del mapa');
  assert.deepEqual([ver(['total'], 'total').malos, ver(['total', 'total']).malos, ver(['total', 'parcial']).malos, ver(['rota', 'total'], 'total').malos], [0, 0, 1, 1]);
});

test('se dice por qué puede faltar un aviso, y nada si la lista está completa y al día', () => {
  const [codigo] = pagina.match(/^function dudaAvisos\([\s\S]*?\n}\n/m), dudaAvisos = new Function(codigo + 'return dudaAvisos;')();
  const ahora = Date.parse('2026-12-23T12:00:00Z'), hora = 3600000, ver = (horas, malos = 0) => dudaAvisos(horas === null ? 0 : ahora - horas * hora, malos, ahora);
  for (const horas of [0, 24, 48, -.08]) assert.equal(ver(horas), '', String(horas));
  assert.equal(ver(48.01), 'La lista no se actualiza desde hace más de 48 h: puede faltar alguno.');
  assert.equal(ver(-.1), 'La fecha de la lista no es válida: puede faltar alguno.');
  assert.equal(ver(null), 'No sabemos de cuándo es la lista: puede faltar alguno.');
  assert.equal(ver(1, 2), 'Algunos avisos no se pudieron leer: puede faltar alguno.');
  assert.equal(ver(72, 1), 'Algunos avisos no se pudieron leer y la lista no se actualiza desde hace más de 48 h: puede faltar alguno.');
});
