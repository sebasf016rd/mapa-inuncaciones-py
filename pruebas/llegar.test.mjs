import test from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, medir, revisar, elegir, alertas, problemas, leerRespuesta, separaciones, duracion } from '../demo/llegar.js';
import { resumirZona } from '../demo/comunidad/zonas.js';

// Un grado de latitud, de sur a norte: unos 111 km.
const camino = [[-26, -57], [-25.5, -57], [-25, -57]];
const aviso = (id, lat, lon, extra = {}) => ({id, lat, lon, tipo: 'puente', aprox: false, estado: 'vigente', ...extra});
const AHORA = Date.parse('2026-12-22T12:00:00Z'), HORA = 3600000;
const reporte = (via, horas = 1, revision = 'pendiente') => ({via, incidente: 'puente', revision, creado: new Date(AHORA - horas * HORA).toISOString()});
const zona = (id, lat, lng, ...reportes) => ({id, posicion: {lat, lng}, reportes});
const mirar = (avisos, vecinales = [], extremos) => revisar(camino, avisos, vecinales, extremos, AHORA);
const ids = lista => lista.map(({x}) => x.id);

test('decodifica la polilínea de ejemplo del formato', () => {
  assert.deepEqual(decodificar('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  assert.throws(() => decodificar('_p~iF~'));
});

test('mide la distancia al tramo, no solo a sus puntas', () => {
  const m = medir(camino, -25.75, -56.99);
  assert.ok(Math.abs(m.distancia - 1001) < 5, String(m.distancia));
  assert.ok(Math.abs(m.avance - 27799) < 30, String(m.avance));
  assert.ok(medir(camino, -24.9, -57).distancia > 11000);
});

test('separa lo que está en el camino, lo cercano y lo previo, en orden de recorrido', () => {
  const r = mirar([
    aviso('lejos', -25.5, -57.01),
    aviso('segundo', -25.2, -57),
    aviso('primero', -25.8, -57.0005),
    aviso('aprox', -25.6, -57.02, {aprox: true}),
    aviso('barrio', -25.4, -57.005, {tipo: 'barrio'}),
    aviso('barrio-lejos', -25.4, -57.02, {tipo: 'barrio', aprox: true}),
    aviso('previo', -25.3, -57, {estado: 'previo'})
  ], [zona('v', -25.5, -57.0015, reporte('parcial')), zona('v-lejos', -25.5, -57.004, reporte('cortada'))]);
  assert.deepEqual(ids(r.enCamino), ['primero', 'segundo']);
  assert.deepEqual(ids(r.cerca), ['aprox', 'barrio']);
  assert.deepEqual(ids(r.previos), ['previo']);
  assert.deepEqual(ids(r.vecinos), ['v']);
});

test('un corte vecinal pesa más que cualquier cantidad de reportes de paso libre', () => {
  const cortado = {revision: mirar([], [zona('a', -25.5, -57, reporte('cortada', 1, 'aprobado'))])};
  const libre = {revision: mirar([], [zona('b', -25.4, -57, reporte('sin_corte')), zona('c', -25.6, -57, reporte('sin_corte'))])};
  assert.equal(elegir([cortado, libre]), 1);
  assert.deepEqual([cortado, libre].map(o => alertas(o.revision)), [1, 0]);
});

test('un corte de ubicación aproximada es tan grave como uno exacto; los barrios y los previos, menos', () => {
  const nivel = (...a) => mirar(a).nivel;
  assert.equal(nivel(aviso('x', -25.5, -57)), 3);
  assert.equal(nivel(aviso('x', -25.5, -57, {aprox: true})), 3);
  assert.equal(nivel(aviso('x', -25.5, -57, {tipo: 'barrio'})), 2);
  assert.equal(nivel(aviso('x', -25.5, -57, {estado: 'previo'})), 2);
  assert.equal(nivel(), 1);
  assert.equal(alertas(mirar([aviso('x', -25.5, -57, {estado: 'previo'})])), 1);
});

test('un puente cerrado pierde contra uno abierto a autos, y lo que comparten no esconde la diferencia', () => {
  const o = (...a) => ({revision: mirar(a)}), total = {corte: 'total'}, aprox = {aprox: true};
  const cerrado = aviso('pirapo', -25.5, -57, total), autos = aviso('tavai', -25.5, -57, {corte: 'parcial', aprox: true});
  assert.equal(elegir([o(cerrado), o(autos)]), 1);
  assert.equal(o(autos).revision.nivel, 2);
  assert.equal(o(aviso('p', -25.5, -57, {corte: 'precaución'})).revision.nivel, 2);
  const comun = aviso('comun', -25.9, -57.01, {...total, ...aprox});
  assert.equal(elegir([o(comun, cerrado), o(comun)]), 1);
  assert.equal(elegir([o(comun, aviso('b', -25.5, -57.01, {...total, ...aprox})), o(comun)]), 1);
  assert.equal(elegir([o(cerrado), o(comun)]), 1, 'un corte aproximado cerca pesa menos que uno exacto en la ruta');
  assert.equal(elegir([o(comun), o(comun)]), 0);
  // Varias alertas leves no hacen preferir un camino con un corte, ni desempatan.
  const leves = [1, 2, 3].map(i => aviso('l' + i, -25.5, -57, {estado: 'previo'}));
  assert.equal(elegir([o(cerrado), o(...leves)]), 1);
  assert.equal(elegir([o(...leves), o(leves[0])]), 0);
});

test('un corte vecinal verificado pesa más que uno sin verificar o contradicho', () => {
  const o = (...r) => ({revision: mirar([], [zona('v', -25.5, -57, ...r)])});
  const orden = [o(reporte('cortada', 1, 'aprobado'), reporte('sin_corte')), o(reporte('cortada')), o(reporte('cortada'), reporte('sin_corte'))];
  for (let i = 1; i < orden.length; i++) assert.equal(elegir([orden[i - 1], orden[i]]), 1);
  assert.ok(orden.every(x => x.revision.nivel === 3));
});

test('un reporte nuevo sin corte no tapa un corte anterior', () => {
  const r = resumirZona([reporte('sin_corte', 1), reporte('cortada', 5, 'aprobado')], AHORA);
  assert.equal(r.peor, 'cortada');
  assert.equal(r.contradictorio, true);
  assert.equal(r.reportes.length, 2);
  assert.equal(resumirZona([reporte('cortada'), reporte('parcial')], AHORA).contradictorio, false);
});

test('un reporte vence a las 48 h y uno sin estado conocido no cuenta como paso libre', () => {
  assert.equal(resumirZona([reporte('cortada', 49)], AHORA), null);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('cortada', 49))]).vecinos.length, 0);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('nuevo_estado'))]).nivel, 2);
});

test('revisa el tramo entre la calle más cercana y el destino pedido', () => {
  const destino = [-24.9965, -57];  // 389 m después del final del camino.
  assert.equal(mirar([], [zona('v', ...destino, reporte('cortada'))]).nivel, 1);
  assert.equal(mirar([], [zona('v', ...destino, reporte('cortada'))], [camino[0], destino]).nivel, 3);
  assert.deepEqual(ids(mirar([aviso('al-lado', -24.998, -57.002)], [], [camino[0], destino]).cerca), ['al-lado']);
});

test('sin fuentes completas y al día no se puede decir que no hay alertas', () => {
  const bien = {avisos: [], avisosFecha: AHORA - HORA, avisosFallo: false, vecinalesLeidos: AHORA - 60000, vecinalesFallo: false};
  assert.deepEqual(problemas(bien, AHORA), []);
  for (const falla of [{avisos: null}, {avisosFallo: true}, {avisosFecha: 0}, {avisosFecha: AHORA - 49 * HORA}, {avisosFecha: AHORA + 24 * HORA}, {vecinales: [{titulo: 'de otra versión'}]},
    {vecinalesLeidos: 0}, {vecinalesFallo: true}, {vecinalesLeidos: AHORA - HORA}])
    assert.equal(problemas({...bien, ...falla}, AHORA).length, 1, JSON.stringify(falla));
});

test('rechaza una respuesta sin rutas y arma la duración', () => {
  assert.throws(() => leerRespuesta({code: 'NoRoute'}));
  assert.throws(() => leerRespuesta({code: 'Ok', routes: []}));
  const datos = leerRespuesta({code: 'Ok',
    routes: [{geometry: '_p~iF~ps|U_ulLnnqC', distance: 10, duration: 20}]});
  assert.equal(datos[0].puntos.length, 2);
  // Lo que falta entre el camino y los puntos pedidos se mide, sin depender de lo que diga el servicio.
  assert.deepEqual(separaciones(camino, [camino[0], [-24.995, -57]]).map(Math.round), [0, 556]);
  assert.deepEqual([10, 3600, 20719].map(duracion), ['1 min', '1 h', '5 h 45 min']);
});
