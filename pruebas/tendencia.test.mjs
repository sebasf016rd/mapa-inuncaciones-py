import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lecturas, cambio, tendencia, antiguedad, edad, actualizarSeries, tramos } from '../demo/crecidas/tendencia.js';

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
  assert.deepEqual(tramos(s), [[s[0]], [s[1]]]);
});

test('actualiza por regla, respeta los huecos y no altera el escenario del mapa', () => {
  const ahora = Date.parse('2026-12-23T16:00:00Z');
  const reglas = [{id: 'asuncion', serie: serie(5, 6)}, {id: 'cde', serie: serie(30, 30)}];
  const datos = {version: 1, lecturas: {
    asuncion: {'2026-12-23': 8.82, '2026-12-22': 8.68},
    cde: {'2026-12-20': 32.59, '2026-12-22': 33.09}
  }};
  const [a, b] = actualizarSeries(reglas, datos, ahora);
  assert.equal(cambio(a.serie, 1), 14);
  assert.equal(tramos(a.serie).length, 1);
  assert.equal(cambio(b.serie, 1), null);
  assert.equal(b.serie.at(-1).fecha, '2026-12-22');
  assert.equal(reglas[0].serie.at(-1).nivel, 6);
  assert.throws(() => actualizarSeries([a], {version: 1, lecturas: {asuncion: {
    '2026-12-20': 6, '2026-12-21': 7
  }}}, ahora));
});

test('rechaza archivos incompletos, fechas imposibles y valores no numéricos', () => {
  const reglas = [{id: 'pilar', serie: serie(1, 2)}];
  const leer = pilar => actualizarSeries(reglas, {version: 1, lecturas: {pilar}}, Date.parse('2026-12-23T16:00:00Z'));
  for (const otra of [{'2026-12-24': 3}, {'2026-11-31': 3}, {'2026-12-22': '3'}, {'2026-12-22': null},
    {'2026-12-22': 90}, {}]) assert.throws(() => leer({'2026-12-21': 0, ...otra}));
  assert.throws(() => leer(undefined));
  assert.equal(leer({'2026-12-21': -1, '2026-12-22': 0})[0].serie.at(-1).nivel, 0);
});

test('ni una primera lectura atrasada ni una respuesta tardía reemplazan una serie más nueva', () => {
  const ahora = Date.parse('2026-12-24T12:00:00Z');
  const reglas = [{id: 'pilar', serie: serie(1, 2, 3)}];
  const datos = dia => ({version: 1, lecturas: {pilar: {'2026-12-10': 1, ['2026-12-' + dia]: 2}}});
  assert.throws(() => actualizarSeries(reglas, datos(11), ahora), /anterior/);
  const recientes = actualizarSeries(reglas, datos(23), ahora);
  assert.throws(() => actualizarSeries(recientes, datos(20), ahora), /anterior/);
  assert.equal(recientes[0].serie.at(-1).fecha, '2026-12-23');
});

test('la revisión ordena las correcciones del mismo día, incluso a la baja y con copias antiguas', () => {
  const ahora = Date.parse('2026-12-24T12:00:00Z');
  const base = [{id: 'asuncion', serie: serie(1, 2)}];
  const leer = (reglas, revision, valor, dia = '23') => actualizarSeries(reglas, {
    version: 1, revision, lecturas: {asuncion: {'2026-12-10': 1, ['2026-12-' + dia]: valor}}
  }, ahora);
  const anterior = leer(base, undefined, 8.8);
  const corregida = leer(leer(anterior, 1, 8.81), 2, 8.82);
  for (const rev of [undefined, 0, -1, 1, 2, 2.5, '3', true, null, 2 ** 53])
    assert.throws(() => leer(corregida, rev, 8.81), String(rev));
  assert.deepEqual(leer(corregida, 2, 8.82), corregida);
  assert.equal(leer(corregida, 3, 8.79)[0].serie.at(-1).nivel, 8.79);
  assert.throws(() => leer(corregida, 4, 8.9, '22'), /anterior/);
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

test('cada regla dice de cuándo es su propia lectura', () => {
  const ahora = Date.parse('2026-12-20T15:00:00Z');
  assert.match(edad('2026-12-20', ahora).texto, /de hoy\.$/);
  assert.equal(edad('2026-12-19', ahora).vieja, false);
  assert.match(edad('2026-12-16', ahora).texto, /16\/12, de hace 4 días/);
  assert.equal(edad('2026-12-16', ahora).vieja, true);
  assert.match(edad('2026-12-25', ahora).texto, /posterior a hoy/);
  // Con la página abierta dos días más, la misma lectura deja de ser «de hoy».
  assert.match(edad('2026-12-20', ahora + 2 * 86400000).texto, /de hace 2 días/);
});
