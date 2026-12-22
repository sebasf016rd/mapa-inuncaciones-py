// Qué versión de un aviso repetido vale. La función está en demo/index.html: se prueba esa misma, sin abrir la página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pagina = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const [codigo] = pagina.match(/^function unaPorAviso\([\s\S]*?\n}\n/m);
const unaPorAviso = new Function('zonaAvisos', codigo + 'return unaPorAviso;')({contains: ([lat, lon]) => lat < -19 && lat > -28 && lon < -54 && lon > -63});

const aviso = extra => ({id: 'a', titulo: 'Aviso', lat: -25, lon: -57, estado: 'vigente', corte: 'total', ...extra});
const COPIAS = {
  total: aviso(), otroLugar: aviso({lon: -56}), parcial: aviso({corte: 'parcial'}), previo: aviso({estado: 'previo'}),
  rota: aviso({lat: null}), previaRota: aviso({lat: null, estado: 'previo'}), malEscrita: aviso({estado: 'vijente'})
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

test('lo que tiene que ser texto y no lo es queda vacío, y el aviso se cuenta como mal cargado', () => {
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
