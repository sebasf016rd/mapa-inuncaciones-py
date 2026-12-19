import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centro, zonaGPS } from '../comunidad/zonas.js';

test('el GPS solo produce dos índices y agrupa lecturas cercanas', () => {
  const a = zonaGPS({ latitude: -27.33001, longitude: -55.83021, accuracy: 100 });
  const b = zonaGPS({ latitude: -27.33002, longitude: -55.83022, accuracy: 5 });
  assert.deepEqual(a, b);
  assert.deepEqual(Object.keys(a), ['fila', 'columna']);
  assert.ok(Object.values(a).every(Number.isInteger));
});

test('las esquinas de la celda quedan a menos de 100 m del centro', () => {
  for (let lat = -27.99; lat <= -19; lat += 0.1) {
    const [y, x] = centro(zonaGPS({ latitude: lat, longitude: -57, accuracy: 20 }));
    const p = { latitude: y + 0.499999 / 800, longitude: x + 0.499999 / 750, accuracy: 5 };
    const [cy, cx] = centro(zonaGPS(p));
    const distancia = Math.hypot((p.latitude - cy) * 111320,
      (p.longitude - cx) * 111320 * Math.cos(cy * Math.PI / 180));
    assert.ok(distancia < 100 && distancia > 90);
  }
});

test('rechaza mala precisión y ubicaciones fuera de cobertura', () => {
  const coords = { latitude: -27.33, longitude: -55.83, accuracy: 20 };
  for (const accuracy of [-1, 101, NaN, undefined]) {
    assert.throws(() => zonaGPS({ ...coords, accuracy }));
  }
  assert.throws(() => zonaGPS({ ...coords, latitude: 25 }));
  assert.throws(() => zonaGPS({ ...coords, longitude: NaN }));
});
