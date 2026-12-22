import test from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, medir, revisar, elegir, alertas, problemas, leerRespuesta, separaciones, duracion,
  metrosFuera, puntosDePaso, enlaceGoogle } from '../demo/llegar.js';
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
  const bien = {avisos: [], avisosLeidos: AHORA - 60000, avisosFecha: AHORA - HORA, avisosFallo: false, avisosMalos: 0,
    vecinales: [], vecinalesLeidos: AHORA - 60000, vecinalesFallo: false, vecinalesCompletos: true};
  assert.deepEqual(problemas(bien, AHORA), []);
  for (const falla of [{avisos: null}, {avisosFallo: true}, {avisosFecha: 0}, {avisosFecha: AHORA - 49 * HORA}, {avisosFecha: AHORA + HORA / 2}, {avisosLeidos: AHORA - HORA}, {avisosMalos: 1}, {vecinalesCompletos: undefined}, {vecinales: [{titulo: 'de otra versión'}]},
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

test('con GPS también cuenta lo que hay alrededor de la salida real', () => {
  // El puente cerrado de la PY08 sobre el Pirapó: a 89 m de la persona y a 139 m del punto redondeado.
  const salida = [-26.5125, -56.328], sur = [[-26.5125, -56.328], [-26.56, -56.328]];
  const puente = [aviso('pirapo', -26.51165, -56.32898, {corte: 'total'})];
  assert.ok(medir(sur, puente[0].lat, puente[0].lon).distancia > 100);
  assert.equal(revisar(sur, puente, [], [salida, sur[1]], AHORA).nivel, 1);
  assert.equal(revisar(sur, puente, [], [salida, sur[1]], AHORA, 200).nivel, 3);
  assert.equal(revisar(sur, [aviso('lejos', -26.5080, -56.328, {corte: 'total'})], [], [salida, sur[1]], AHORA, 200).nivel, 1);
});

test('una calle cortada con ubicación aproximada es grave solo a pocas cuadras; una ruta, no', () => {
  const calle = (lon, extra) => aviso('c', -25.5, lon, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Calle Cañadón Chaqueño, Asunción', ...extra});
  assert.equal(mirar([calle(-57.004)]).nivel, 3);
  assert.equal(mirar([calle(-57.01)]).nivel, 2);
  assert.equal(mirar([calle(-57.01, {lugar: 'Av. Stella Maris', corte: undefined})]).nivel, 2);
  assert.equal(mirar([calle(-57.01, {lugar: 'Ruta PY22, San Pablo'})]).nivel, 3);
  assert.equal(mirar([calle(-57.0001, {aprox: false})]).nivel, 3);
  // Pasar por encima del punto es peor que pasar a 1 o 2 km, en la ciudad y en la ruta.
  const o = a => ({revision: mirar([a])});
  assert.equal(elegir([o(calle(-57)), o(calle(-57.017))]), 1);
  assert.equal(elegir([o(calle(-57, {lugar: 'Ruta PY22'})), o(calle(-57.017, {lugar: 'Ruta PY22'}))]), 1);
  assert.equal(mirar([calle(-57.01)]).cerca[0].metros > 900, true);
});

test('un paso verificado después baja un corte viejo sin esconderlo', () => {
  const r = resumirZona([reporte('sin_corte', .1, 'aprobado'), reporte('cortada', 40)], AHORA);
  assert.deepEqual([r.peor, r.contradictorio, r.mejoro, r.verificado], ['cortada', true, true, false]);
  assert.deepEqual(r.reportes.map(x => x.via), ['sin_corte', 'cortada']);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('sin_corte', .1, 'aprobado'), reporte('cortada', 40))]).nivel, 2);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('sin_corte', 1, 'aprobado'), reporte('cortada', 40, 'aprobado'))]).nivel, 3);
  // También una reapertura parcial, y aunque haya muchos cortes viejos queda entre los que se ven.
  const viejos = [30, 31, 32, 33, 34].map(h => reporte('cortada', h));
  const p = resumirZona([...viejos, reporte('parcial', 1, 'aprobado')], AHORA);
  assert.equal(p.contradictorio, true);
  assert.ok(p.reportes.slice(0, 2).some(x => x.via === 'parcial') && p.reportes.slice(0, 2).some(x => x.via === 'cortada'));
  // Un corte nuevo, aunque nadie lo haya revisado, vuelve a contar entero.
  const n = resumirZona([reporte('cortada', 1), reporte('sin_corte', 5, 'aprobado')], AHORA);
  assert.deepEqual([n.mejoro, n.reportes[0].via], [false, 'cortada']);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('cortada', 1), reporte('sin_corte', 5, 'aprobado'))]).nivel, 3);
});

test('a igualdad de alertas gana el camino que se pudo revisar entero', () => {
  const o = incompleto => ({revision: {...mirar([]), incompleto}});
  assert.equal(elegir([o(true), o(false)]), 1);
  assert.equal(elegir([{revision: mirar([aviso('x', -25.5, -57)])}, o(true)]), 1);
  assert.equal(mirar([], [], [camino[0], [-24.995, -57]]).incompleto, true);
});

test('avisa qué parte del camino queda fuera de Paraguay', () => {
  const posadas = [-27.367, -55.896], encarnacion = [-27.33, -55.866];
  assert.equal(metrosFuera([encarnacion, [-27.2, -55.8]]), 0);
  assert.ok(metrosFuera([posadas, [-27.38, -55.90]]) > 1000);
  assert.ok(metrosFuera([[-27.45, -55.9], encarnacion, [-27.2, -55.8]]) > 5000);
  for (const p of [[-25.28, -57.63], [-22.547, -55.733], [-25.51, -54.611], [-20.23, -58.17]])
    assert.equal(metrosFuera([p, [p[0] + .001, p[1]]]), 0, String(p));
});

test('el enlace de Google Maps sigue el camino elegido y no manda la ubicación propia', () => {
  const recto = Array.from({length: 101}, (_, i) => [-26 + i / 100, -57]);
  const desvio = recto.map(([lat], i) => [lat, -57 + (i > 60 && i < 80 ? .1 : 0)]);
  const paso = puntosDePaso(desvio, [recto]);
  assert.equal(paso.length, 3);
  assert.ok(paso.some(p => p[1] === -56.9), 'pasa por donde se separa del otro');
  assert.deepEqual([...paso].sort((a, b) => a[0] - b[0]), paso, 'en orden de recorrido');
  assert.deepEqual(puntosDePaso([[-25.3, -57.6], [-25.301, -57.6], [-25.302, -57.6]], []), []);
  const o = {puntos: desvio, extremos: [[-26, -57], [-25, -57]], margen: 0};
  const u = new URL(enlaceGoogle(o, [recto]));
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(u.searchParams.get('api'), '1');
  assert.equal(u.searchParams.get('origin'), '-26.00000,-57.00000');
  assert.equal(u.searchParams.get('destination'), '-25.00000,-57.00000');
  assert.equal(u.searchParams.get('waypoints').split('|').length, 3);
  assert.ok(u.href.length < 2048);
  assert.equal(new URL(enlaceGoogle({...o, margen: 120}, [])).searchParams.has('origin'), false);
});
