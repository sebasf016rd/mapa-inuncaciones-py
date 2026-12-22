import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lecturas, cambio, tendencia, antiguedad } from '../demo/crecidas/tendencia.js';

const serie = (...niveles) => niveles.map((nivel, i) => ({fecha: '2026-12-' + String(10 + i), nivel}));

test('clasifica el último día y no confunde un dato repetido con un río estable', () => {
  assert.equal(tendencia(serie(5, 5.03)), 'sube');
  assert.equal(tendencia(serie(5, 4.9)), 'baja');
  assert.equal(tendencia(serie(5, 5.1, 5.12)), 'estable');
  assert.equal(tendencia(serie(5, 5.1, 5.1)), 'estable');
  assert.equal(tendencia(serie(5, 5, 5)), 'repetida');
  assert.equal(tendencia(serie(5)), null);
});

test('un día sin lectura no se compara con otro', () => {
  const s = [{fecha: '2026-12-10', nivel: 5}, {fecha: '2026-12-12', nivel: 6}];
  assert.equal(cambio(s, 1), null);
  assert.equal(cambio(s, 2), 100);
});

test('la antigüedad usa el día de Paraguay', () => {
  assert.equal(antiguedad('2026-12-19', Date.parse('2026-12-22T01:00:00Z')), 2);
  assert.equal(antiguedad('2026-12-19', Date.parse('2026-12-22T12:00:00Z')), 3);
});

test('los datos publicados dan una tendencia para cada regla, sin los escenarios hipotéticos', () => {
  const niveles = JSON.parse(readFileSync(new URL('../demo/crecidas/niveles.json', import.meta.url)));
  const dias = niveles.escenarios.filter(e => e.tipo === 'serie').length;
  for (const r of niveles.reglas) {
    const s = lecturas(niveles, r.id);
    assert.ok(s.length > 1 && s.length <= dias, r.id);
    assert.ok(tendencia(s), r.id);
  }
});
