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
