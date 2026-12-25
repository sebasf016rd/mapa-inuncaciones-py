// La misma tesela sintética pasa por la capa de Leaflet y por la consulta de un punto.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {cualquiera} from './dom-falso.mjs';

const visor = readFileSync(new URL('../demo/crecidas/crecidas.js', import.meta.url), 'utf8');

test('el deslizador avanza en cada cuadro y la tabla solo cambia junto con el escenario', () => {
  const L = cualquiera(), mapa = cualquiera(), documento = cualquiera();
  let cambios = 0, cierres = 0, etiqueta;
  const control = {setAttribute(_, valor) { etiqueta = valor; }};
  const tabla = {set innerHTML(_) { cambios++; }};
  L.map = () => mapa;
  L.GridLayer.extend = () => class { on() {} };
  mapa.closePopup = () => cierres++;
  const pagina = vm.createContext({L, document: documento, ResizeObserver: class {observe() {}},
    fetch: () => new Promise(() => {}), setTimeout, clearTimeout});
  vm.runInContext(visor, pagina);
  documento.getElementById = id => id === 'tiempo' ? control : id === 'tablaReglas' ? tabla : {};
  vm.runInContext(`NIV = {reglas: [], escenarios: [{etiqueta: 'A'}, {etiqueta: 'B'}]};
    for (pos of [0, 0.25, 0.55, 0.75]) mostrar();`, pagina);
  assert.equal(cambios, 2);
  assert.equal(cierres, 3);
  assert.equal(control.value, .75);
  assert.equal(etiqueta, 'B');
});

async function simular(cm, pixel) {
  const L = cualquiera(), mapa = cualquiera(), documento = cualquiera();
  let texto, pintado;
  L.map = () => mapa;
  mapa.project = () => ({x: 0, y: 0});
  L.GridLayer.extend = metodos => class { on() {} createTile = metodos.createTile; };
  L.popup = () => ({setLatLng() { return this; }, setContent(t) { texto = t; return this; }, openOn() {}});
  const tesela = new Uint8ClampedArray(256 * 256 * 4);
  tesela.set(pixel);
  const ctx = {drawImage() {}, getImageData: () => ({data: tesela}),
    createImageData: () => ({data: new Uint8ClampedArray(tesela.length)}), putImageData(im) { pintado = im.data[3]; }};
  documento.createElement = () => ({getContext: () => ctx});
  class Imagen {
    set src(_) { this.onload?.(); }
    async decode() {}
  }
  const pagina = vm.createContext({L, document: documento, Image: Imagen, ResizeObserver: class {observe() {}},
    fetch: () => new Promise(() => {}), setTimeout, clearTimeout, cm});
  vm.runInContext(visor, pagina);
  await vm.runInContext(`
    IDX = {teselas: {12: {0: [0]}}, f0: 30, fpaso: .04};
    NIV = {validos: [[0, 0]], escenarios: [{tipo: 'serie', etiqueta: 'Prueba', wse: [cm]}]};
    decodificarNiveles(NIV);
    capa.createTile({x: 0, y: 0, z: 12}, () => {});
    consultar([0, 0]);
  `, pagina);
  return {texto, pintado: pintado > 0};
}

test('la ficha y el mapa comparan el nivel y el umbral de 40,04 m en centímetros', async () => {
  for (const cm of [4003, 4004, 4005]) {
    const {pintado, texto} = await simular(cm, [0, 0, 251, 255]);
    assert.equal(pintado, cm > 4004);
    assert.match(texto, pintado ? /Profundidad estimada/ : /Seco en este escenario/);
    assert.doesNotMatch(texto, /(?:estimada: |suba )0[,.]0 m/);
  }
});

test('un índice sin nivel no se clasifica como seco, y el cauce permanente conserva su color', async () => {
  const sinNivel = await simular(4004, [0, 16, 1, 255]);
  assert.equal(sinNivel.pintado, false);
  assert.doesNotMatch(sinNivel.texto, /Seco|Infinity|∞|NaN/);
  assert.match(sinNivel.texto, /Sin datos|Fuera del área/);
  const cauce = await simular(4004, [0, 0, 0, 255]);
  assert.equal(cauce.pintado, true);
  assert.match(cauce.texto, /Cauce permanente/);
  const fuera = await simular(4004, [0, 0, 0, 0]);
  assert.equal(fuera.pintado, false);
  assert.match(fuera.texto, /Fuera del área/);
});
