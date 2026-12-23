import test from 'node:test';
import assert from 'node:assert/strict';
import { HORA, color, escalas, mismaRejilla, muestra, validar, validarHora, ventana } from '../demo/campo.js';
import { cualquiera } from './dom-falso.mjs';

const h = {
  t: [200, 220, 240, 260], mm: [0, 0, 10, 30],
  sol: [0, 200, 400, 600], u: [10, 10, -10, -10], v: [20, 20, 20, 20]
};
const g = {norte:-26, oeste:-56, nx:2, ny:2, paso:.25, ciclo:0, horas:Array(41).fill(h)};

test('grilla de norte a sur, valores en los bordes y fuera de cobertura', () => {
  assert.equal(muestra(g,h,-26,-56).t,20);
  assert.equal(muestra(g,h,-26.25,-55.75).mm,3);
  assert.equal(muestra(g,h,-26.25,-56).sol,400);
  assert.equal(muestra(g,h,-26.26,-56),null);
  assert.equal(muestra(g,h,-26,-56.01),null);
});

test('interpola vectores antes de calcular la rapidez en km/h', () => {
  const centro = muestra(g,h,-26.125,-55.875);
  assert.equal(centro.u,0);
  assert.ok(Math.abs(centro.viento - 7.2) < 1e-6);
  assert.equal(centro.viento,centro.v);
  assert.equal(centro.mm,1);
  assert.equal(centro.sol,300);
  assert.equal(centro.t,23);
  assert.equal(muestra(g,{...h, v:[0,0,0,0]},-26.125,-55.875).viento,0);
});

test('la ventana comienza en la hora en curso y exige 24 horas completas', () => {
  const grilla = validar({...g,horas:g.horas.map((datos,i) => ({...datos,indice:i}))});
  const {inicio, horas} = ventana(grilla,6.75*HORA);
  assert.equal(inicio,6*HORA);
  assert.equal(horas[0].indice,5);
  assert.equal(horas[23].indice,28);
  assert.equal(ventana(grilla,18*HORA).horas.at(-1).indice,40);
  assert.equal(ventana(grilla,19*HORA),null);
  assert.equal(ventana(grilla,0),null);
});

test('datos ausentes o incompletos no se convierten en tiempo seco', () => {
  for (const mm of [[0,0,0,null],[0],[0,0,0,NaN],undefined]) {
    assert.throws(() => validar({...g, horas:[{...h,mm},...g.horas.slice(1)]}));
  }
});

test('un archivo por hora trae su rejilla y corresponde a la hora pedida', () => {
  const {horas, ...rejilla} = g;
  const hora = {...rejilla, ...h, ciclo:7200, hora:3};
  assert.equal(validarHora(hora, 3), hora);
  assert.ok(mismaRejilla(hora, g));
  assert.ok(!mismaRejilla(hora, {...g, nx:3}));
  assert.equal(muestra(hora, hora, -26.125, -55.875).t, 23);
  // Otra hora, una anterior al ciclo, sin rejilla o con un dato ausente.
  assert.throws(() => validarHora(hora, 4));
  assert.throws(() => validarHora({...hora, hora:2}, 2));
  assert.throws(() => validarHora({...hora, nx:undefined}, 3));
  assert.throws(() => validarHora({...hora, ciclo:7201}, 3));
  for (const mm of [[0,0,0,null],[0],undefined]) assert.throws(() => validarHora({...hora, mm}, 3));
});

test('el color de cada marca coincide con la leyenda, incluso en escalas no lineales', () => {
  for (const escala of Object.values(escalas)) {
    assert.equal(color(escala,-5),0);
    assert.equal(color(escala,1200),255);
    escala.valores.forEach((n,i) => assert.equal(color(escala,n),Math.round(255*i/(escala.colores.length-1))));
  }
});

test('el resumen de la ficha dice desde qué hora vale y no se queda con las 24 horas anteriores', async t => {
  Object.assign(globalThis, {document: cualquiera(), matchMedia: cualquiera(), window: {}, location: {hostname: 'mapainundacionespy.org', href: 'https://mapainundacionespy.org/'}});
  const {resumen} = await import('../demo/pronostico.js');
  const primera = 100, seca = {...h, mm: [0, 0, 0, 0]}, lluvia = {...h, mm: [180, 180, 180, 180]};
  let ahora = (primera + 1) * HORA - 45000, alPedir = () => {};
  t.mock.method(Date, 'now', () => ahora);
  t.mock.method(globalThis, 'fetch', async url => {
    const hora = Number(url.match(/gfs\/(\d+)\.json$/)?.[1]);
    alPedir();
    // Llueve en una sola hora: la que sigue a las primeras 24.
    const r = hora ? Response.json({...g, horas: undefined, hora, ...(hora === primera + 24 ? lluvia : seca)}) : new Response('', {status: 404});
    return Object.defineProperty(r, 'url', {value: url});
  });
  const ver = async () => { const r = await resumen(-26.1, -55.9); return r && [r.inicio / HORA, Math.round(r.mm)]; };
  assert.deepEqual(await ver(), [primera, 0]);
  ahora += 90000;
  assert.deepEqual(await ver(), [primera + 1, 18]);
  // Cambia la hora mientras se descarga: se piden también las 24 h nuevas.
  ahora += HORA;
  alPedir = () => { ahora = Math.max(ahora, (primera + 3) * HORA); };
  assert.deepEqual(await ver(), [primera + 3, 18]);
});
