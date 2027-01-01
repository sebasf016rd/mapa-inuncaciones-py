import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agrupar, desplazar } from '../demo/agrupar.js';

const proyectar = (p, nivel) => ({ x: p.x * 2 ** nivel, y: 0 });
const puntos = [{ x: 0 }, { x: 10 }, { x: 100 }];

test('junta de lejos y separa al acercar, sin perder puntos', () => {
  assert.deepEqual([0, 1, 3].map(z => agrupar(puntos, z, proyectar).map(g => g.length)), [[2, 1], [2, 1], [1, 1, 1]]);
});
test('desde el zoom de detalle no agrupa ni puntos encimados', () => {
  assert.equal(agrupar([{ x: 0 }, { x: 0 }], 16, proyectar).length, 2);
});
test('la grilla espacial coincide exactamente con el agrupamiento cuadrático', () => {
  const muchos = Array.from({ length: 400 }, (_, i) => ({
    id: i, x: ((i * 73) % 500) - 250, y: ((i * 137) % 500) - 250
  }));
  const proy2D = p => ({ x: p.x, y: p.y });
  const esperado = [];
  for (const p of muchos) {
    let cerca, minimo = 60;
    for (const g of esperado) {
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d < minimo) { minimo = d; cerca = g; }
    }
    if (cerca) cerca.puntos.push(p); else esperado.push({ x: p.x, y: p.y, puntos: [p] });
  }
  assert.deepEqual(
    agrupar(muchos, 10, proy2D).map(g => g.map(p => p.id)),
    esperado.map(g => g.puntos.map(p => p.id))
  );
});

test('los avisos y reportes vecinales comparten total, cada clase de ayuda tiene el suyo', () => {
  const tipos = ['vigente', 'refugio', 'previo', 'donacion', 'refugio', 'vecinal', 'donacion'];
  const datos = tipos.map(tipo => ({tipo, x: 0, cantidad: tipo === 'vecinal' ? 3 : 1}));
  for (const nivel of [4, 6, 12, 15]) {
    const grupos = agrupar(datos, nivel, proyectar);
    assert.deepEqual(grupos.map(g => g.map(p => p.tipo)), [
      ['vigente', 'previo', 'vecinal'], ['refugio', 'refugio'], ['donacion', 'donacion']
    ]);
    assert.deepEqual(grupos.map(g => g.reduce((n, p) => n + p.cantidad, 0)), [5, 2, 2]);
  }
  assert.equal(agrupar(datos, 16, proyectar).length, datos.length);
});

test('una capa de ayuda no cambia qué avisos se juntan ni el zoom al que se separan', () => {
  const avisos = [{tipo: 'vigente', x: 0}, {tipo: 'previo', x: 3}];
  const ayuda = [{tipo: 'refugio', x: 1}, {tipo: 'donacion', x: 2}];
  for (const nivel of [4, 5, 12, 16]) {
    const todos = agrupar([...ayuda, ...avisos], nivel, proyectar);
    assert.deepEqual(todos.filter(g => avisos.includes(g[0])), agrupar(avisos, nivel, proyectar));
    assert.deepEqual(todos.filter(g => ayuda.includes(g[0])), ayuda.map(p => [p]));
  }
});

test('el aviso, la casa y el corazón tienen espacio propio aunque coincidan en el mapa', () => {
  const punto = {x: 180, y: 300}, tam = {x: 360, y: 640};
  const ocupados = [punto];
  for (const tipo of ['refugio', 'donacion']) {
    const [dx, dy] = desplazar(punto, ocupados, [], tam, {ancho: 46, alto: 44});
    const x = punto.x + dx, y = punto.y + dy;
    for (const otro of ocupados) {
      assert.ok(Math.abs(x - otro.x) >= 46 || Math.abs(y - otro.y) >= 45, tipo);
    }
    ocupados.push({x, y, ancho: 46, alto: 44});
  }
  assert.deepEqual(punto, {x: 180, y: 300});
});

test('en la vista general la casa y el corazón quedan a lados opuestos del círculo', () => {
  const tam = {x: 390, y: 700}, reporte = {x: 195, y: 320}, ocupados = [reporte];
  for (const lado of [-1, 1]) {
    const origen = {x: 195 - lado * 8, y: 328};
    const [dx, dy] = desplazar(origen, ocupados, [], tam, {ancho: 88, alto: 56, lado});
    const x = origen.x + dx, y = origen.y + dy;
    assert.ok((x - reporte.x) * lado >= 84, 'deja espacio para el nombre y el número');
    assert.equal(y, reporte.y);
    ocupados.push({x, y, ancho: 88, alto: 56});
  }
});

test('junto al borde y entre controles busca más allá de 80 px antes de apilar la ayuda', () => {
  const tam = {x: 320, y: 431}, punto = {x: 25, y: 245};
  const cajas = [{left: 0, top: 0, right: 320, bottom: 215},
    {left: 0, top: 280, right: 320, bottom: 431}];
  const ocupados = [punto];
  for (const lado of [-1, 1]) {
    const [dx, dy] = desplazar(punto, ocupados, cajas, tam, {ancho: 88, alto: 56, lado});
    const x = punto.x + dx, y = punto.y + dy;
    assert.ok(x >= 44 && x <= 276 && y >= 243 && y <= 252);
    for (const otro of ocupados) assert.ok(Math.abs(x - otro.x) >= 44 + (otro.ancho || 46) / 2);
    ocupados.push({x, y, ancho: 88, alto: 56});
  }
});

test('un grupo parcialmente visible junto al borde tampoco tapa el de otra categoría', () => {
  const tam = {x: 390, y: 700}, anterior = {x: 362, y: 412, ancho: 46, alto: 44};
  const p = {x: 402, y: 408};
  const [dx, dy] = desplazar(p, [anterior], [], tam, {ancho: 46, alto: 44, nivel: 5});
  assert.ok(p.x + dx <= tam.x - 23);
  assert.ok(Math.abs(p.x + dx - anterior.x) >= 46 || Math.abs(p.y + dy - anterior.y) >= 44);
  assert.deepEqual(desplazar({x: 440, y: 410}, [anterior], [], tam), [0, 0]);
});

test('a escala de barrio el icono conserva la cercanía con el lugar', () => {
  const tam = {x: 390, y: 700}, p = {x: 170, y: 400};
  const cajas = [{left: 20, right: 320, top: 300, bottom: 500}];
  const d = desplazar(p, [p], cajas, tam, {ancho: 32, alto: 32, nivel: 14});
  assert.ok(Math.hypot(...d) <= 80 && Math.hypot(...d) >= 39);
});
