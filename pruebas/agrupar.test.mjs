import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agrupar } from '../demo/agrupar.js';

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
