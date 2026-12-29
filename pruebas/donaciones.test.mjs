import test from 'node:test';
import assert from 'node:assert/strict';
import {vigentes} from '../demo/donaciones/capa.js';
import {PUNTOS} from '../demo/donaciones/puntos.js';

test('un punto vence al terminar su último día en Paraguay y se apaga a los 7 días sin confirmar', () => {
  const p = [{visto: '2026-12-24', hasta: '2026-12-31'}];
  assert.equal(vigentes(p, Date.parse('2026-12-31T23:59:00-03:00'))[0].confirmado, true);
  assert.equal(vigentes(p, Date.parse('2027-01-01T00:01:00-03:00')).length, 0);
  assert.equal(vigentes([{visto: '2026-12-23'}], Date.parse('2026-12-31T12:00:00-03:00'))[0].confirmado, false);
});

test('los puntos están en Paraguay, tienen fechas válidas y no publican teléfonos ni cuentas', () => {
  assert.equal(new Set(PUNTOS.map(p => p.id)).size, PUNTOS.length);
  for (const p of PUNTOS) {
    assert.ok(p.nombre && p.lugar && p.lat > -27.7 && p.lat < -19.2 && p.lon > -62.7 && p.lon < -54.2, p.id);
    for (const f of [p.visto, p.hasta]) if (f) assert.equal(new Date(f).toISOString().slice(0, 10), f, p.id);
    if (p.fuente) assert.match(p.fuente[1], /^https:\/\//);
    assert.doesNotMatch([p.nombre, p.lugar, p.nota, p.recibe].join(' '), /@|\d{6}|\b0?9\d\d[ )-]?\d{3}/, p.id);
  }
});
