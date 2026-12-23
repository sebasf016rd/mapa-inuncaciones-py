import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CAMBIOS, TRAMOS } from './tramos-fijos.js';
import * as publicados from '../demo/tramos.js';
import { resumirZona } from '../demo/comunidad/zonas.js';

// Los tramos publicados cambian con los avisos: estas pruebas usan siempre los mismos.
registerHooks({resolve: (nombre, contexto, seguir) => seguir(nombre === './tramos.js' ? new URL('tramos-fijos.js', import.meta.url).href : nombre, contexto)});
const { decodificar, medir, revisar, elegir, alertas, loDice, problemas, numeros, utiles, paraRodear, separaciones, duracion, comparar, armarOpcion, revisarOpcion,
  metrosFuera, puntosDePaso, paradasGoogle, direccionGoogle, enlaceGoogle: enlaceComprobado, sobreTramo, tramoDe, sinUbicar, ubicacion, abrirBuscador } = await import('../demo/llegar.js');
// El enlace sin comprobar por dónde iría Google.
const enlaceGoogle = (o, ...resto) => { const paso = paradasGoogle(o, ...resto); return paso && direccionGoogle(o, paso); };

// Un grado de latitud, de sur a norte: unos 111 km.
const camino = [[-26, -57], [-25.5, -57], [-25, -57]];
const aviso = (id, lat, lon, extra = {}) => ({id, lat, lon, tipo: 'puente', aprox: false, estado: 'vigente', ...extra});
const AHORA = Date.parse('2026-12-22T12:00:00Z'), HORA = 3600000;
const reporte = (via, horas = 1, revision = 'pendiente') => ({via, incidente: 'puente', revision, creado: new Date(AHORA - horas * HORA).toISOString()});
const zona = (id, lat, lng, ...reportes) => ({id, posicion: {lat, lng}, reportes});
const mirar = (avisos, vecinales = [], extremos) => revisar(camino, avisos, vecinales, extremos);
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
  const r = resumirZona([reporte('sin_corte', 1), reporte('cortada', 5, 'aprobado')]);
  assert.equal(r.peor, 'cortada');
  assert.equal(r.contradictorio, true);
  assert.equal(r.reportes.length, 2);
  assert.equal(resumirZona([reporte('cortada'), reporte('parcial')]).contradictorio, false);
});

test('el reloj del teléfono no borra un corte que la base todavía entrega, y uno sin estado conocido no es paso libre', () => {
  // La base solo entrega los de las últimas 48 h. Con el reloj adelantado, uno de 47 h parecía vencido.
  assert.equal(resumirZona([reporte('cortada', 49)]).peor, 'cortada');
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('cortada', 24 * 365))]).nivel, 3);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('nuevo_estado'))]).nivel, 2);
});

test('revisa el tramo entre la calle más cercana y el destino pedido', () => {
  const destino = [-24.9965, -57];  // 389 m después del final del camino.
  assert.equal(mirar([], [zona('v', ...destino, reporte('cortada'))]).nivel, 1);
  assert.equal(mirar([], [zona('v', ...destino, reporte('cortada'))], [camino[0], destino]).nivel, 3);
  assert.deepEqual(ids(mirar([aviso('al-lado', -24.998, -57.002)], [], [camino[0], destino]).cerca), ['al-lado']);
});

test('sin fuentes completas y al día no se puede decir que no hay alertas', () => {
  // Lo que dice `avisosDuda` se prueba en avisos.test.mjs.
  const bien = {avisos: [], avisosEdad: 60000, avisosFecha: AHORA - HORA, avisosFallo: false, avisosDuda: '',
    vecinales: [], vecinalesLeidos: AHORA - 60000, vecinalesEdad: 60000, vecinalesFallo: false, vecinalesCompletos: true};
  assert.deepEqual(problemas(bien), []);
  for (const falla of [{avisos: null}, {avisosFallo: true}, {avisosEdad: HORA}, {avisosEdad: Infinity}, {avisosDuda: 'no sabemos de cuándo es la lista'}, {vecinalesCompletos: undefined}, {vecinales: [{titulo: 'de otra versión'}]},
    {vecinalesLeidos: 0}, {vecinalesFallo: true}, {vecinalesEdad: HORA}, {vecinalesEdad: Infinity}])
    assert.equal(problemas({...bien, ...falla}).length, 1, JSON.stringify(falla));
  assert.deepEqual(problemas({...bien, avisosDuda: 'la lista no se actualiza desde hace más de 48 h'}),
    ['Avisos de medios: la lista no se actualiza desde hace más de 48 h. Puede faltar alguno.']);
});

test('mide lo que falta entre el camino y los puntos pedidos, y arma la duración', () => {
  assert.deepEqual(separaciones(camino, [camino[0], [-24.995, -57]]).map(Math.round), [0, 556]);
  assert.deepEqual([10, 3600, 20719].map(duracion), ['1 min', '1 h', '5 h 45 min']);
});

test('con GPS también cuenta lo que hay alrededor de la salida real', () => {
  // El puente cerrado de la PY08 sobre el Pirapó: a 89 m de la persona y a 139 m del punto redondeado.
  const salida = [-26.5125, -56.328], sur = [[-26.5125, -56.328], [-26.56, -56.328]];
  const puente = [aviso('pirapo', -26.51165, -56.32898, {corte: 'total'})];
  assert.ok(medir(sur, puente[0].lat, puente[0].lon).distancia > 100);
  assert.equal(revisar(sur, puente, [], [salida, sur[1]]).nivel, 1);
  assert.equal(revisar(sur, puente, [], [salida, sur[1]], 200).nivel, 3);
  assert.equal(revisar(sur, [aviso('lejos', -26.5080, -56.328, {corte: 'total'})], [], [salida, sur[1]], 200).nivel, 1);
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
  const r = resumirZona([reporte('sin_corte', .1, 'aprobado'), reporte('cortada', 40)]);
  assert.deepEqual([r.peor, r.contradictorio, r.mejoro, r.verificado], ['cortada', true, true, false]);
  assert.deepEqual(r.reportes.map(x => x.via), ['sin_corte', 'cortada']);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('sin_corte', .1, 'aprobado'), reporte('cortada', 40))]).nivel, 2);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('sin_corte', 1, 'aprobado'), reporte('cortada', 40, 'aprobado'))]).nivel, 3);
  // También una reapertura parcial, y aunque haya muchos cortes viejos queda entre los que se ven.
  const viejos = [30, 31, 32, 33, 34].map(h => reporte('cortada', h));
  const p = resumirZona([...viejos, reporte('parcial', 1, 'aprobado')]);
  assert.equal(p.contradictorio, true);
  assert.ok(p.reportes.slice(0, 2).some(x => x.via === 'parcial') && p.reportes.slice(0, 2).some(x => x.via === 'cortada'));
  // Un corte nuevo, aunque nadie lo haya revisado, vuelve a contar entero.
  const n = resumirZona([reporte('cortada', 1), reporte('sin_corte', 5, 'aprobado')]);
  assert.deepEqual([n.mejoro, n.reportes[0].via], [false, 'cortada']);
  assert.equal(mirar([], [zona('v', -25.5, -57, reporte('cortada', 1), reporte('sin_corte', 5, 'aprobado'))]).nivel, 3);
});

test('a igualdad de alertas gana el camino con menos cosas sin revisar', () => {
  const o = (faltas = {}) => ({revision: {...mirar([]), faltas}});
  assert.equal(elegir([o({vados: 1}), o()]), 1);
  assert.equal(elegir([o({puntas: 1, vados: 1}), o({puntas: 1})]), 1, 'el vado se nota aunque a los dos les falte otra cosa');
  assert.equal(elegir([o({vados: 3}), o({vados: 1})]), 0, 'cada cosa cuenta una vez');
  assert.equal(elegir([{revision: mirar([aviso('x', -25.5, -57)])}, o({vados: 1})]), 1);
  const r = mirar([], [], [camino[0], [-24.995, -57]]);
  assert.deepEqual([r.incompleto, r.faltas], [true, {puntas: 1, dudas: 0}]);
});

test('avisa qué parte del camino queda fuera de Paraguay', () => {
  const posadas = [-27.367, -55.896], encarnacion = [-27.33, -55.866];
  assert.equal(metrosFuera([encarnacion, [-27.2, -55.8]]), 0);
  assert.ok(metrosFuera([posadas, [-27.38, -55.90]]) > 1000);
  assert.ok(metrosFuera([[-27.45, -55.9], encarnacion, [-27.2, -55.8]]) > 5000);
  // Clorinda, a unos 365 m del límite: con 500 m de tolerancia pasaba por revisado.
  assert.ok(metrosFuera([[-25.269, -57.726], [-25.272, -57.724]]) > 250);
  // Un tramo largo que termina afuera se mide igual que partido en pedazos.
  const [p, q] = [[-25.2601, -57.725], [-25.269, -57.726]], partido = Array.from({length: 61}, (_, k) => p.map((v, i) => v + (q[i] - v) * k / 60));
  assert.ok(metrosFuera([p, q]) > 350 && Math.abs(metrosFuera([p, q]) - metrosFuera(partido)) < 60);
  // Pegados al límite pero adentro: Falcón, Alberdi, la cabecera del puente de Ciudad del Este y la avenida de Pedro Juan.
  for (const p of [[-25.261, -57.719], [-26.187, -58.142], [-25.5095, -54.6035], [-22.5478, -55.7265], [-27.335, -55.872], [-25.28, -57.63], [-22.547, -55.733], [-25.51, -54.611], [-20.23, -58.17]])
    assert.equal(metrosFuera([p, [p[0] + .001, p[1]]]), 0, String(p));
});

const recto = Array.from({length: 101}, (_, i) => [-26 + i / 100, -57]);
const opcion = (puntos, avisos = [], extra = {}) => ({puntos, extremos: [puntos[0], puntos.at(-1)], margen: 0, peligros: [],
  revision: revisar(puntos, avisos, []), ...extra});
// Lo que da el buscador por un camino.
const hallado = (puntos, extra) => ({puntos, metros: 1, segundos: 1, tierra: 0, balsa: false, vados: [], cuatro: 0, privado: false, peligros: [], rutas: [],
  cruces: [], saltos: [0, 0], sueltas: [0, 0], ...extra});
const paradas = enlace => (new URL(enlace).searchParams.get('waypoints') || '').split('|').filter(Boolean).map(p => p.split(',').map(Number));

test('el enlace de Google Maps sigue el camino elegido y no manda la ubicación propia', () => {
  const desvio = recto.map(([lat], i) => [lat, -57 + (i > 60 && i < 80 ? .1 : 0)]);
  const paso = puntosDePaso(desvio, [{puntos: recto}]);
  assert.equal(paso.length, 3);
  assert.ok(paso.some(p => p[1] === -56.9), 'pasa por donde se separa del otro');
  assert.deepEqual([...paso].sort((a, b) => a[0] - b[0]), paso, 'en orden de recorrido');
  assert.deepEqual(puntosDePaso([[-25.3, -57.6], [-25.301, -57.6], [-25.302, -57.6]], []), []);
  const o = opcion(desvio), enlace = enlaceGoogle(o, [opcion(recto)]), u = new URL(enlace);
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(u.searchParams.get('api'), '1');
  assert.equal(u.searchParams.get('origin'), '-26.00000,-57.00000');
  assert.equal(u.searchParams.get('destination'), '-25.00000,-57.00000');
  assert.equal(paradas(enlace).length, 3);
  assert.ok(u.href.length < 2048);
  assert.equal(new URL(enlaceGoogle({...o, margen: 120}, [])).searchParams.has('origin'), false);
});

test('no se abre en Google un camino que puede estar cortado, ni se marca una parada al lado de una alerta', () => {
  const cerrado = aviso('pirapo', -25.5, -57, {corte: 'total'}), limitado = {...cerrado, corte: 'parcial'};
  assert.equal(enlaceGoogle(opcion(recto, [cerrado]), []), null);
  const p = paradas(enlaceGoogle(opcion(recto, [limitado]), [], [limitado]));
  assert.ok(p.length > 0 && p.every(([lat, lng]) => medir([[lat, lng], [lat, lng]], -25.5, -57).distancia > 500), JSON.stringify(p));
});

test('las paradas se alejan también de los avisos que no están en el camino, y sin ubicar un corte no se ofrece', () => {
  // A 112 m: no se lista, porque el puente cerrado está en otra calle.
  const lado = aviso('otra-calle', -25.5, -57.00111, {corte: 'total'}), o = opcion(recto, [lado]);
  assert.equal(o.revision.nivel, 1);
  const lejos = p => p.length > 0 && p.every(([lat, lng]) => medir([[lat, lng], [lat, lng]], -25.5, -57.00111).distancia > 500);
  assert.equal(lejos(paradas(enlaceGoogle(o, []))), false, 'sin la lista, una parada caía al lado');
  assert.ok(lejos(paradas(enlaceGoogle(o, [], [lado]))));
  assert.ok(lejos(paradas(enlaceGoogle(o, [], [], [zona('v', -25.5, -57.00111, reporte('cortada'))]))));
  const perdido = opcion(recto, [aviso('nuevo', -25.5, -57.2, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY99, tramo Uno – Dos'})]);
  assert.deepEqual([perdido.revision.nivel, enlaceGoogle(perdido, [])], [1, null]);
});

test('si Google puede confundirlo con un camino peor, pasa por donde se separan o no se ofrece', () => {
  // Un desvío corto de 150 m para no usar el puente cerrado: tiene que quedar marcado.
  const fino = Array.from({length: 1001}, (_, i) => [-26 + i / 1000, -57]), puente = aviso('mboi', -25.5, -57, {corte: 'total'});
  const lado = fino.map(([lat], i) => [lat, -57 + (i > 494 && i < 506 ? .0015 : 0)]);
  const bueno = opcion(lado, [puente]), malo = opcion(fino, [puente]);
  assert.deepEqual([bueno, malo].map(o => o.revision.nivel), [1, 3]);
  assert.ok(paradas(enlaceGoogle(bueno, [malo])).some(p => p[1] === -56.9985));
  // La misma calle, a 30 m: no hay por dónde distinguirlos.
  const pegado = opcion(fino.map(([lat]) => [lat, -57.0003]));
  assert.equal(enlaceGoogle(pegado, [malo]), null);
  assert.ok(enlaceGoogle(pegado, [opcion(fino)]), 'si el otro no es peor, da lo mismo');
});

test('antes de dar el enlace comprueba por dónde iría Google con esas paradas', async () => {
  // El camino elegido rodea un corte en -25,3. Otra calle, que el buscador no propuso, tiene uno en -25,7.
  const lado = (desde, hasta, lng) => recto.map(([lat], i) => [lat, -57 + (i > desde && i < hasta ? lng : 0)]);
  const cortes = [aviso('a', -25.3, -57, {corte: 'total'}), aviso('b', -25.7, -57.05, {corte: 'total'})], bueno = lado(60, 80, .1), otro = bueno.map((p, i) => i > 25 && i < 35 ? [p[0], -57.05] : p);
  const o = {...opcion(bueno, cortes), ...hallado(bueno)}, malo = opcion(recto, cortes);
  assert.deepEqual([o, malo].map(p => p.revision.nivel), [1, 3]);
  const con = async (respuestas, elegido = o) => {
    const pedidos = [], enlace = await enlaceComprobado(elegido, [malo], cortes, [], async p => { pedidos.push(p); return respuestas[Math.min(pedidos.length, respuestas.length) - 1]; });
    return {enlace, pedidos};
  };
  // Va por el mismo camino.
  let r = await con([hallado(bueno)]);
  assert.deepEqual([r.enlace, r.pedidos.length], [enlaceGoogle(o, [malo], cortes), 1]);
  assert.deepEqual([r.pedidos[0][0], r.pedidos[0].at(-1), r.pedidos[0].length], [bueno[0], bueno.at(-1), 5]);
  // Iría por la otra calle: se agrega una parada donde se separan.
  r = await con([hallado(otro), hallado(bueno)]);
  assert.equal(r.pedidos.length, 2);
  assert.ok(paradas(r.enlace).some(([lat]) => lat > -25.75 && lat < -25.65), r.enlace);
  // También si lo que tiene de malo es un vado. Si el elegido ya cruza uno, da lo mismo.
  assert.equal((await con([hallado(bueno, {vados: [500]}), hallado(bueno)])).enlace, null, 'por el mismo lugar no hay cómo separarlos');
  const falta = (faltas, peligros = []) => ({...o, peligros, revision: {...o.revision, faltas: {...o.revision.faltas, ...faltas}}});
  assert.ok((await con([hallado(bueno, {vados: [900]})], falta({vados: 1}))).enlace);
  // Tiene que ser el mismo: por otro vado, o por otra parte para 4x4 o privada, no. Si a Google le queda una menos, da lo mismo.
  const por = async (suyos, nuestros) => !!(await con([hallado(bueno, {vados: [900], peligros: suyos})], falta({vados: 1}, nuestros))).enlace;
  assert.deepEqual([await por(['a'], ['a']), await por(['b'], ['a']), await por(['a', 'b'], ['a']), await por(['a'], ['b', 'a']), await por([], ['a'])], [true, false, false, true, true]);
  // Un vado se nota aunque al elegido le falte revisar otra cosa, y cruzar dos no es lo mismo que cruzar uno. Lo privado, igual.
  for (const [extra, faltas] of [[{vados: [500]}, {puntas: 1}], [{vados: [500, 900]}, {vados: 1}], [{cuatro: 300}, {vados: 1}], [{balsa: true}, {puntas: 1}], [{privado: true, peligros: ['a']}, {}]])
    assert.equal((await con([hallado(bueno, extra)], falta(faltas))).enlace, null, JSON.stringify(extra));
  // Rozar el límite no es lo mismo que ir 150 km por afuera. Si el elegido ya va lejos por ahí, unos kilómetros más dan lo mismo.
  const afuera = async m => !!(await con([hallado([bueno[0], [-26, -58.6], ...bueno])], {...falta({fuera: +(m > 0)}), fuera: m})).enlace;
  assert.deepEqual([await afuera(0), await afuera(500), await afuera(80000)], [false, false, true]);
  // Si el elegido no pudo usar la calle más cercana a una punta, Google podría mandar por ahí: ni se pregunta.
  assert.deepEqual(await con([hallado(bueno)], falta({cortadas: 1})), {enlace: null, pedidos: []});
  // Siempre termina en un corte, o no se puede saber.
  r = await con([hallado(recto)]);
  assert.equal(r.enlace, null);
  assert.ok(r.pedidos.length <= 4);
  assert.equal((await con([null])).enlace, null);
  assert.deepEqual(await con([hallado(bueno)], opcion(recto, cortes)), {enlace: null, pedidos: []});
  // Con salida por GPS se comprueba desde la zona aproximada, que no va en el enlace.
  r = await con([hallado(bueno)], {...o, margen: 120});
  assert.deepEqual([r.pedidos[0][0], new URL(r.enlace).searchParams.has('origin')], [bueno[0], false]);
});

test('solo dice que un camino evita el corte si se sabe dónde está, y compara los minutos que se leen', () => {
  const exacto = aviso('x', -25.5, -57, {tipo: 'ruta', corte: 'total', lugar: 'Ruta PY99, arroyo Tal'}), o = (segundos, avisos = [], vecinales = []) => ({segundos, revision: mirar(avisos, vecinales)});
  const evita = 'El camino habitual tiene un posible corte. Este lo evita y tarda ', duda = /^El camino habitual puede estar cortado\. Este va por otro lado y tarda 36 min más, pero no sabemos si evita el corte\.$/;
  assert.equal(comparar(o(2504), o(344, [exacto])), evita + '36 min más.');
  assert.equal(comparar(o(345), o(344, [exacto])), evita + 'casi lo mismo.');
  assert.equal(comparar(o(200), o(344, [exacto])), evita + '3 min menos.');
  // Lo que contaron vecinos y nadie verificó no se da por cierto.
  const v = (id, lat, revision) => zona(id, lat, -57, reporte('cortada', 1, revision));
  assert.equal(comparar(o(9000), o(344, [], [v(1, -25.5, 'aprobado')])), evita + '2 h 24 min más.');
  assert.equal(comparar(o(9000), o(344, [], [v(1, -25.5)])), 'En el camino habitual hay un corte informado por vecinos, sin verificar. Este no pasa por ahí y tarda 2 h 24 min más.');
  assert.equal(comparar(o(344), o(344, [], [v(1, -25.5), v(2, -25.4)])), 'En el camino habitual hay cortes informados por vecinos, sin verificar. Este no pasa por ahí y tarda casi lo mismo.');
  assert.equal(comparar(o(2504), o(344, [], [v(1, -25.5), v(2, -25.4, 'aprobado')])), evita + '36 min más.', 'uno está verificado');
  assert.equal(comparar(o(2504), o(344, [exacto], [v(1, -25.4)])), evita + '36 min más.', 'y hay un aviso');
  // Los barrios y los pasos limitados no son el corte.
  assert.equal(comparar(o(2504), o(344, [exacto, aviso('b', -25.4, -57, {tipo: 'barrio', aprox: true})])), evita + '36 min más.');
  // Un lugar aproximado, una parte de la ruta que no se conoce, u otro corte sin ubicar que puede tocar a los dos.
  assert.match(comparar(o(2504), o(344, [{...exacto, aprox: true, lugar: 'Puente Tal'}])), duda);
  assert.match(comparar(o(2504), o(344, [{...exacto, lugar: 'Ruta PY99, km 10 al 35'}])), duda);
  assert.match(comparar(o(2504, [{...exacto, id: 'y', aprox: true, lon: -57.2, lugar: 'Ruta PY88, tramo Uno – Dos'}]), o(344, [exacto])), duda);
  // El punto es aproximado, pero el tramo cerrado está dibujado.
  const linea = decodificar(tramoDe(DIAZ).lineas[0]), habitual = {segundos: 344, revision: revisar(linea, conTodos(DIAZ), [])};
  assert.deepEqual([DIAZ.aprox, habitual.revision.nivel], [true, 3]);
  assert.equal(comparar(o(2504), habitual), evita + '36 min más.');
});

test('con un vado, una parte solo para 4x4 o una balsa, la revisión queda incompleta', () => {
  const con = extra => { const c = armarOpcion(hallado(camino, {rutas: [{ref: 'PY01', puntos: camino}, {ref: 'Camino viejo', puntos: camino}], ...extra}), [camino[0], camino[2]], 0); return {c, r: revisarOpcion(c, null, [{id: 1, posicion: {lat: -25.5, lng: -57}}])}; };
  const {c, r} = con({});
  assert.deepEqual([c.desvios, c.fuera, c.rutas.map(x => x.numeros), r.nivel, r.incompleto], [[0, 0], 0, [['PY1']], 1, false]);
  for (const extra of [{vados: [100]}, {cuatro: 50}, {balsa: true}, {saltos: [0, 30]}]) assert.equal(con(extra).r.incompleto, true, JSON.stringify(extra));
  const {puntas, dudas, ...propias} = con({vados: [100, 900], cuatro: 50, balsa: true, saltos: [30, 30]}).r.faltas;
  assert.deepEqual([puntas, dudas, propias], [0, 0, {cortadas: 2, fuera: 0, balsa: 1, vados: 2, cuatro: 1}]);
});

test('si no se puede salir o llegar por la calle más cercana, lo dice y no manda a Google Maps', () => {
  const con = (saltos, extremos = [camino[0], camino[2]], sueltas = [0, 0]) => armarOpcion(hallado(camino, {saltos, sueltas}), extremos, 0);
  assert.deepEqual([[0, 0], [10, 0], [11, 0], [0, 30]].map(s => con(s).cortadas), [[false, false], [false, false], [true, false], [false, true]]);
  // Si la más cercana no se une con ninguna otra, alcanzan unos metros: es el pedazo de calle que queda del otro lado de un portón.
  assert.deepEqual([[1, 0], [2, 0], [0, 8]].map(s => con([0, 0], undefined, s).cortadas), [[false, false], [true, false], [false, true]]);
  // Lejos de todas las calles, unos metros más no quieren decir nada: la salida está a 2 km.
  const lejos = [[-26, -57.02], camino[2]];
  assert.deepEqual([150, 250].map(m => con([m, 0], lejos).cortadas[0]), [false, true]);
  assert.deepEqual([150, 250].map(m => con([0, 0], lejos, [m, 0]).cortadas[0]), [false, true]);
  const o = con([30, 0]), r = o.revision = revisarOpcion(o, [], []);
  assert.deepEqual([r.nivel, r.incompleto, r.faltas.cortadas, enlaceGoogle(o, [])], [1, true, 1, null]);
});

test('la búsqueda corre en otro hilo y, si ese falla, lo que esperaba sigue en la página', async t => {
  const hilos = [];
  t.after(() => { delete globalThis.Worker; });
  globalThis.Worker = class { constructor() { this.mensajes = []; hilos.push(this); } postMessage(m) { this.mensajes.push(m); } terminate() { this.cerrado = true; } };
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  const b = abrirBuscador(), [hilo] = hilos, uno = b.buscar({extremos: 1}), dos = b.guiar([1, 2]), tres = b.preparar();
  assert.deepEqual(hilo.mensajes.map(({accion, dato}) => [accion, dato]), [['buscar', {extremos: 1}], ['guiar', [1, 2]], ['preparar', undefined]]);
  const [{id}] = hilo.mensajes;
  hilo.onmessage({data: {id, error: 'red'}});
  await assert.rejects(uno, {codigo: 'red'});
  // Sin calles bajadas no hay por dónde ir, y bajarlas falla.
  hilo.onerror({preventDefault() {}});
  assert.equal(hilo.cerrado, true);
  assert.equal(await dos, null);
  await assert.rejects(tres, {codigo: 'red'});
  await assert.rejects(b.buscar({extremos: [[-25, -57], [-25, -56]]}), {codigo: 'red'});
  assert.equal(hilo.mensajes.length, 3);
});

test('un camino que vuelve a pasar por la salida no la marca como parada', () => {
  const [a, c, b] = [[-25.5, -57], [-25.4, -57], [-25.5, -56.9]], ida = (p, q) => Array.from({length: 40}, (_, i) => [p[0] + (q[0] - p[0]) * i / 40, p[1] + (q[1] - p[1]) * i / 40]);
  const vuelta = [...ida(a, c), ...ida(c, a), ...ida(a, c), ...ida(c, b), b];
  const p = paradas(enlaceGoogle({...opcion(vuelta), margen: 200}, []));
  assert.ok(p.length > 0);
  for (const [lat, lng] of p) assert.ok(medir([a, a], lat, lng).distancia > 700, 'lejos de la salida real');
  for (let i = 1; i < p.length; i++) assert.ok(medir([p[i], p[i]], ...p[i - 1]).distancia > 300, 'sin repetir');
});

test('un tramo cerrado cuenta entero, no solo cerca del punto del aviso', () => {
  const id = 'sp-py22-rosario-volendam', linea = decodificar(TRAMOS['py22-rosario-volendam'].lineas[0]);
  const x = aviso(id, -24.35651, -57.10664, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY22, tramo Villa del Rosario – Colonia Volendam (San Pedro)'});
  // Las dos partes que quedaban sin alerta, a más de 3 km del punto.
  const lejos = linea.filter(p => medir([p, p], x.lat, x.lon).distancia > 3300), sur = lejos.filter(p => p[0] < x.lat), norte = lejos.filter(p => p[0] > x.lat);
  for (const parte of [sur, norte]) {
    assert.ok(medir(parte, x.lat, x.lon).distancia > 3000);
    const r = revisar(parte, [x], []);
    assert.equal(r.nivel, 3);
    assert.deepEqual(ids(r.enCamino), [id]);
    assert.ok(r.enCamino[0].usa > 1000);
  }
  // Cruzarlo no es usarlo: queda como alerta cercana. Lejos, no aparece.
  const [lat, lng] = sur[Math.floor(sur.length / 2)];
  assert.equal(revisar([[lat, lng - .05], [lat, lng + .05]], [x], []).nivel, 2);
  assert.equal(revisar([[lat, lng - .5], [lat, lng - .4]], [x], []).nivel, 1);
  assert.equal(revisar(sur, [{...x, estado: 'previo'}], []).nivel, 2);
  // Con GPS, la salida puede estar sobre el tramo aunque el punto redondeado no lo esté.
  const salida = [lat, lng - .0015];
  assert.equal(revisar([salida, [lat, lng - .1]], [x], [], undefined, 200).nivel, 3);
});

test('los tramos publicados se leen bien', () => {
  const largo = l => medir(l, ...l.at(-1)).avance;
  for (const [clave, t] of [...Object.entries(publicados.TRAMOS), ...Object.entries(publicados.CAMBIOS)]) {
    const lineas = t.lineas.map(decodificar);
    assert.ok(lineas.every(l => l.length > 1 && l.every(([lat, lng]) => lat > -28 && lat < -19 && lng > -63 && lng < -54)), clave);
    for (const l of lineas) assert.equal(metrosFuera(l), 0, clave);
    // Ir por el dibujo es usarlo. Las calles de CAMBIOS son cortas, y si es por un solo sentido, volver no lo es.
    const cambio = clave in publicados.CAMBIOS, usa = (l, minimo) => sobreTramo(l, t, minimo).metros > .8 * largo(l);
    if (cambio) assert.ok(lineas.every(l => usa(l, 5) && usa([...l].reverse(), 5) === !t.sentido), clave);
    else assert.ok(usa(lineas.reduce((a, b) => largo(b) > largo(a) ? b : a)), clave);
    if (cambio) assert.ok(t.titulo && t.lugar && Object.keys(t.avisos).length && Object.values(t.avisos).every(Boolean), clave);
  }
  // La salida de Asunción por el puente Héroes del Chaco y la PY09 sigue habilitada.
  assert.equal(sobreTramo([[-25.2538, -57.6421], [-25.2311, -57.6927], [-25.2514, -57.714]], TRAMOS['py12-bruguez']).metros, 0);
});

// Avisos como estaban el 21/12/2026.
const DIAZ = aviso('ph-generaldiaz-py05', -23.57366, -60.57548, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY05 en General Díaz (Presidente Hayes)'});
const SANTOS = aviso('as-costanera-gralsantos', -25.27081, -57.61342, {tipo: 'ruta', corte: 'total', lugar: 'Av. General Santos entre Artigas y Costanera Norte, Asunción'});
const PY22 = aviso('sp-py22-rosario-volendam', -24.35651, -57.10664, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY22, tramo Villa del Rosario – Colonia Volendam (San Pedro)'});
const MARTINEZ = aviso('ph-esteban-martinez-py12', -24.06702, -59.80365, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY12 a la altura de Fortín Tte. Esteban Martínez (Presidente Hayes)'});
const NEGRA = aviso('ap-bahianegra-py14', -20.23839, -58.17217, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY14 en Bahía Negra (Alto Paraguay)'});
// Todos los tramos con su aviso, para que ninguno figure como perdido.
const conTodos = (...a) => [...a, ...Object.values(TRAMOS).filter(t => !a.some(x => tramoDe(x) === t))
  .map(t => aviso(Object.keys(t.avisos)[0], -20.5, -61, {tipo: 'ruta', lugar: Object.values(t.avisos)[0], estado: 'previo'}))];

test('cada tramo llega hasta el punto de sus avisos, y ahí también es un posible corte', () => {
  // Los puntos del 21/12/2026. Los publicados los compara «tramos.mjs --revisar».
  const puntos = {'sp-py22-rosario-volendam': [-24.35651, -57.10664], 'ph-gralbruguez': [-24.74837, -58.83319], 'ph-ninfa-py12': [-24.75729, -58.42105], 'ph-esteban-martinez-py12': [-24.06702, -59.80365],
    'ph-generaldiaz-py05': [-23.57366, -60.57548], 'ap-toropampa-d095': [-21.02318, -58.48267], 'ap-bahianegra-py14': [-20.23839, -58.17217], 'as-costanera-gralsantos': [-25.27081, -57.61342],
    'as-stellamaris': [-25.27655, -57.6429], 'as-costanera-montevideo': [-25.27707, -57.63863]};
  for (const [clave, t] of Object.entries(TRAMOS)) for (const id of Object.keys(t.avisos)) {
    const lejos = Math.min(...t.lineas.map(l => medir(decodificar(l), ...puntos[id]).distancia));
    assert.ok(lejos < 100, `${clave}: ${id} queda a ${Math.round(lejos)} m`);
  }
  // El acceso a Bahía Negra por la PY14, 775 m, con el camino que dio el servicio.
  const viaje = decodificar('ziozBnbbbJlLcc@RyBBKZcB');
  for (const p of [viaje, [...viaje].reverse()]) {
    const r = revisar(p, conTodos(NEGRA), []);
    assert.deepEqual([r.nivel, ids(r.enCamino)], [3, ['ap-bahianegra-py14']]);
  }
});

test('un dibujo que no es el del aviso de ahora, o que no llega a su punto, no le quita gravedad', () => {
  // El aviso cambió de lugar y de punto: al lado del punto nuevo hay un posible corte, no una alerta menor.
  const viaje = [[-24.3001, -57.3], [-24.31, -57.3]], movido = {lat: -24.3, lon: -57.3};
  const r = revisar(viaje, conTodos({...PY22, ...movido, lugar: PY22.lugar + ' y Puerto Rosario'}), []);
  assert.deepEqual([r.nivel, r.sinTramo.length], [3, 1]);
  assert.equal(revisar(viaje, conTodos({...PY22, ...movido}), []).nivel, 3, 'mismo lugar, otro punto');
  // El dibujo anterior sigue valiendo.
  assert.equal(revisar([[-24.383, -57.10444], [-24.373, -57.10438]], conTodos({...PY22, ...movido}), []).nivel, 3);
});

test('ir pegado a un tramo cerrado, o avanzar poco sobre él, no se da por revisado', () => {
  const t = TRAMOS['py22-rosario-volendam'], lng = lat => -57.1045 + (lat + 24.39295) * (.00021 / .03365), m = 1 / (111195 * Math.cos(24.38 * Math.PI / 180));
  const alLado = (metros, numeros) => {
    const en = (lat, metros) => [lat, lng(lat) + metros * m], p = [en(-24.383, 900), en(-24.383, metros), en(-24.373, metros), en(-24.373, 900)];
    const r = revisar(p, conTodos(PY22), [], undefined, 0, numeros ? [{numeros, puntos: p.slice(1, 3)}] : []);
    const google = enlaceGoogle({puntos: p, extremos: [p[0], p[3]], margen: 0, revision: r}, []);
    return [r.dudosos.length, r.incompleto, !!google];
  };
  assert.deepEqual(alLado(18), [1, true, false]);
  assert.deepEqual(alLado(32, ['PY22']), [1, true, false], 'la misma ruta, con el dibujo corrido');
  assert.deepEqual(alLado(32, ['PY03']), [0, false, true], 'otra ruta al lado');
  assert.deepEqual(alLado(32), [0, false, true]);
  assert.deepEqual(alLado(60, ['PY22']), [0, false, true]);
  // Entra, avanza unos 60 m por la ruta cerrada y sale. Cruzarla dos veces no es lo mismo.
  const [a, b] = [-24.38, -24.38 + 60 / 111195], corto = [[a, lng(a) - .01], [a, lng(a)], [b, lng(b)], [b, lng(b) + .01]];
  assert.equal(sobreTramo(corto, t).metros, 0);
  assert.equal(revisar(corto, conTodos(PY22), []).dudosos.length, 1);
  assert.equal(revisar(corto, conTodos({...PY22, estado: 'previo'}), []).dudosos.length, 0);
  assert.equal(revisar([[-24.383, -57.12], [-24.383, -57.09], [-24.373, -57.09], [-24.373, -57.12]], conTodos(PY22), []).dudosos.length, 0);
});

test('dos viajes reales por rutas cerradas, con el camino que dio un servicio de rutas y no con el dibujo guardado', () => {
  // PY05 al este de General Díaz, 5 km, a 86 km del punto del aviso. Av. General Santos, 550 m, termina a 150 m del punto.
  for (const [x, camino] of [[DIAZ, 'bpfnCzarkJhByO@{AYsBu@gCcn@{~As@kDm@gC_@}Dg@kFyHgeAmIofA'], [SANTOS, 'psgyC~{r~I]@uELY@U@YDOFEBC@A@cGdEQJSJkAv@k@^UTgAnA']]) {
    const puntos = decodificar(camino), r = revisar(puntos, conTodos(x), []);
    assert.equal(r.nivel, 3, x.id);
    assert.deepEqual(ids(r.enCamino), [x.id]);
    assert.ok(r.enCamino[0].usa > .9 * medir(puntos, ...puntos.at(-1)).avance, String(r.enCamino[0].usa));
    assert.equal(enlaceGoogle({puntos, extremos: [puntos[0], puntos.at(-1)], margen: 0, revision: r}, []), null);
  }
});

test('llegar por un tramo cerrado es tan grave como salir por él', () => {
  const ida = [[-24.40263, -57.10110], [-24.40263, -57.10410], [-24.40348, -57.10410]], vuelta = [...ida].reverse();
  assert.deepEqual([ida, vuelta].map(c => revisar(c, conTodos(PY22), []).nivel), [3, 3]);
  // También si el destino está sobre la ruta y el camino recién la toca en la punta.
  const toca = [[-24.38, -57.12], [-24.38, -57.10437]];
  assert.deepEqual([toca, [...toca].reverse()].map(c => revisar(c, conTodos(PY22), []).nivel), [3, 3]);
});

test('cruzar un tramo dos veces o ir por una calle paralela no es usarlo', () => {
  const t = TRAMOS['py22-rosario-volendam'], lng = lat => -57.1045 + (lat + 24.39295) * (.00021 / .03365);
  const cruces = [[-24.383, -57.12], [-24.383, -57.09], [-24.373, -57.09], [-24.373, -57.12]];
  assert.equal(sobreTramo(cruces, t).metros, 0);
  assert.equal(revisar(cruces, conTodos(PY22), []).nivel, 2);
  const paralela = [-24.383, -24.373].map(lat => [lat, lng(lat) + .0004]);
  assert.equal(sobreTramo(paralela, t).metros, 0);
  assert.ok(Math.abs(sobreTramo([-24.383, -24.373].map(lat => [lat, lng(lat)]), t).metros - 1112) < 15);
});

test('si cambian el id o el lugar de un aviso, el tramo no se pierde', () => {
  const viaje = [[-24.55366, -58.81311], [-24.54262, -58.82037]], ver = x => revisar(viaje, conTodos(x), []);
  assert.equal(ver(MARTINEZ).nivel, 3);
  assert.equal(ver({...MARTINEZ, id: 'ph-martinez-2'}).nivel, 3, 'otro id, mismo lugar');
  // Otro lugar: se usa el dibujo, y un viaje cercano dice que falta saber hasta dónde llega.
  const otro = {...MARTINEZ, lugar: 'Ruta PY12, tramo Bruguez – Esteban Martínez'};
  assert.equal(ver(otro).nivel, 3);
  assert.equal(sinUbicar(otro), true);
  assert.equal(revisar([[-24.2, -59.6], [-24.25, -59.5]], conTodos(otro), []).sinTramo.length, 1);
  // Ni el id ni el lugar: el tramo queda sin aviso y no se puede decir que está todo bien.
  const lista = conTodos(MARTINEZ).filter(x => x !== MARTINEZ), r = revisar(viaje, [...lista, {...otro, id: 'nuevo'}], []);
  assert.deepEqual([r.nivel, r.incompleto, r.sinAviso.length], [1, true, 1]);
  assert.equal(enlaceGoogle({puntos: viaje, extremos: viaje, margen: 0, revision: r}, []), null);
});

test('sin la lista de avisos, un tramo que figuraba cerrado sigue contando', () => {
  const viaje = decodificar('ziozBnbbbJlLcc@RyBBKZcB'), google = r => enlaceGoogle({puntos: viaje, extremos: [viaje[0], viaje.at(-1)], margen: 0, revision: r}, []);
  const r = revisar(viaje, [], []);
  assert.deepEqual([r.nivel, r.incompleto, r.sinAviso.length, google(r)], [1, true, 1, null]);
  // Pegado al tramo, tampoco.
  assert.equal(revisar(viaje.map(([lat, lng]) => [lat + .00016, lng]), [], []).sinAviso.length, 1);
  assert.equal(revisar(camino, [], []).sinAviso.length, 0);
});

test('ir y volver por el mismo camino da la misma revisión', () => {
  // A unos 32 m de la PY22, con el número recién a los 100 m de empezar a ir al lado.
  const p = [[-24.38938, -57.09659], [-24.38935, -57.10417], [-24.38845, -57.10417], [-24.38036, -57.10414], [-24.38038, -57.09655]];
  const ver = (p, numerada) => { const r = revisar(p, conTodos(PY22), [], undefined, 0, [{numeros: ['PY22'], puntos: numerada}]); return [r.nivel, r.dudosos.length, r.incompleto]; };
  assert.deepEqual(ver(p, [p[2], p[3]]), [2, 1, true]);
  assert.deepEqual(ver([...p].reverse(), [p[3], p[2]]), [2, 1, true]);
  // Todos los tramos, corridos y cortados en varios lugares.
  for (const [clave, t] of Object.entries(TRAMOS)) for (const linea of t.lineas.map(decodificar)) for (const corrido of [0, .00012, .0002, .0003]) {
    const parte = linea.slice(0, 60).map(([lat, lng]) => [lat + corrido, lng + corrido]), rutas = [{numeros: ['PY5', 'PY12', 'PY14', 'PY22', 'D95'], puntos: parte.slice(5)}];
    const [ida, vuelta] = [parte, [...parte].reverse()].map(c => { const r = revisar(c, conTodos(), [], undefined, 0, rutas); return [r.nivel, r.sinAviso.length, r.dudosos.length]; });
    assert.deepEqual(ida, vuelta, `${clave} ${corrido}`);
  }
});

test('avanzar poco al lado de un tramo, por la misma ruta, no se da por revisado', () => {
  const lng = lat => -57.1045 + (lat + 24.39295) * (.00021 / .03365), m = 1 / (111195 * Math.cos(24.38 * Math.PI / 180));
  const dudosos = (metros, lado, numero) => {
    const [a, b] = [-24.383, -24.383 + metros / 111195], p = [[a, lng(a) + .01], [a, lng(a) + lado * m], [b, lng(b) + lado * m], [b, lng(b) + .01]];
    return revisar(p, conTodos(PY22), [], undefined, 0, [{numeros: [numero], puntos: p.slice(1, 3)}]).dudosos.length;
  };
  assert.deepEqual([dudosos(72, 16, 'PY22'), dudosos(60, 24, 'PY22'), dudosos(72, 16, 'PY3'), dudosos(25, 20, 'PY22')], [1, 1, 0, 0]);
});

test('lo que ya se midió de un camino sirve para la lista nueva', () => {
  const viaje = decodificar('ziozBnbbbJlLcc@RyBBKZcB'), medidas = new Map();
  const listas = [[], conTodos(NEGRA), conTodos({...NEGRA, estado: 'previo'}), conTodos({...NEGRA, lat: -20.3, lon: -58.3}), conTodos({...NEGRA, lugar: 'Ruta PY14, otro lugar'}), conTodos(NEGRA)];
  for (const lista of listas) assert.deepEqual(revisar(viaje, lista, [], undefined, 0, [], medidas), revisar(viaje, lista, []));
  const antes = medidas.size;
  revisar(viaje, conTodos(NEGRA), [], undefined, 0, [], medidas);
  assert.equal(medidas.size, antes);
});

test('un corte que nombra la ruta y no el lugar vale lejos del punto si el camino va por esa ruta', () => {
  const x = aviso('nuevo', -25.5, -58.2, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY09 (Transchaco) en Tal Lugar'});
  const rutas = texto => [{numeros: numeros(texto), puntos: decodificar('~o}|C~hbyI_ibE?')}].filter(r => r.numeros.length);
  const faltan = ref => revisar(camino, conTodos(x), [], undefined, 0, rutas(ref)).sinTramo.length;
  assert.ok(medir(camino, x.lat, x.lon).distancia > 100000);
  assert.deepEqual([faltan('PY09'), faltan('PY 9;PY05'), faltan('PY19'), faltan(undefined)], [1, 1, 0, 0]);
  assert.deepEqual([faltan('PY-09'), faltan('PY.9'), faltan('D009')], [1, 1, 0]);
  // Sin referencia, el número puede estar en el nombre.
  const porNombre = name => revisar(camino, conTodos(x), [], undefined, 0, rutas(name)).sinTramo.length;
  assert.deepEqual(['Ruta PY09', 'Ruta Nacional 9', 'Ruta 9 Transchaco', 'Ruta Nacional Número 9', 'Ruta Departamental 9', 'Avenida 9 de Julio'].map(porNombre), [1, 1, 1, 1, 0, 0]);
});

test('una parte de la ruta entre dos kilómetros no es un punto', () => {
  const x = aviso('nuevo', -25.5, -57.05, {tipo: 'ruta', aprox: true, corte: 'total'}), sin = lugar => sinUbicar({...x, lugar});
  for (const lugar of ['Ruta PY22, tramo entre km 10 y km 35', 'Ruta PY22 del km 10 al 35', 'Ruta PY22 km 10-35', 'Ruta PY22, desde el km 10,5 hasta el km 35', 'Ruta PY22, kilómetros 10 a 35'])
    assert.equal(sin(lugar), true, lugar);
  for (const lugar of ['Ruta PY05 km 52, tramo Pedro Juan Caballero – Yby Yaú', 'Ruta PY22 km 10, San Pablo', 'Ruta PY22, kilómetro 10', 'Ruta PY22 km 10 - 21/12/26', 'Ruta PY22 km 10 – 15:00',
    'Ruta PY22 km 10 - 2° puente', 'Ruta PY22 km 10 - acceso 2']) assert.equal(sin(lugar), false, lugar);
  // Con palabras en el medio, o con un solo kilómetro y otra punta.
  for (const lugar of ['Ruta PY02 desde el km 10 hasta el puente del km 35', 'Ruta PY02 desde km 10 hasta San Lorenzo', 'Ruta PY02 desde San Lorenzo hasta el km 10']) assert.equal(sin(lugar), true, lugar);
  // Lo dice el título y no el lugar.
  assert.deepEqual(['PY22 cerrada entre el km 10 y el km 35', 'PY22 cerrada entre Uno y Dos', 'PY22 cortada en el km 10'].map(titulo => sinUbicar({...x, titulo, lugar: 'Ruta PY22 km 10'})), [true, true, false]);
  const r = mirar([{...x, lugar: 'Ruta PY22, tramo entre km 10 y km 35'}]);
  assert.deepEqual([r.nivel, r.incompleto], [1, true]);
});

test('una calle que nombra sus dos puntas y no tiene tramo deja incompletos solo los viajes de la zona', () => {
  const x = aviso('nueva', -25.5, -57.01, {tipo: 'ruta', corte: 'total', lugar: 'Av. Tal entre Una y Otra, Asunción'});
  assert.equal(mirar(conTodos(x)).sinTramo.length, 1);
  assert.equal(mirar(conTodos({...x, lon: -57.05})).sinTramo.length, 0);
  assert.equal(sinUbicar({...x, tipo: 'puente'}), false);
  assert.equal(sinUbicar({...x, lugar: 'Calle Montevideo y Costanera'}), false);
  // A 1 km del punto era solo una alerta y se ofrecía Google Maps.
  const r = mirar(conTodos({...x, aprox: true}));
  assert.deepEqual([r.nivel, r.incompleto], [2, true]);
  assert.equal(enlaceGoogle({puntos: camino, extremos: [camino[0], camino.at(-1)], margen: 0, revision: r}, []), null);
});

test('varios avisos del mismo tramo pesan como un solo corte', () => {
  const linea = decodificar(TRAMOS['py12-bruguez'].lineas[0]).slice(40, 80);
  const dos = ['ph-gralbruguez', 'ph-ninfa-py12'].map(id => aviso(id, -24.7, -58.8, {tipo: 'ruta', aprox: true, corte: 'total', lugar: TRAMOS['py12-bruguez'].avisos[id]}));
  const r = revisar(linea, conTodos(MARTINEZ, ...dos), []);
  assert.equal(r.enCamino.length, 3, 'se muestran los tres');
  assert.deepEqual(r.pesos, [5]);
});

test('un corte de ruta sin tramo ni kilómetro deja la revisión incompleta en la zona', () => {
  const x = aviso('nuevo', -25.5, -57.2, {tipo: 'ruta', aprox: true, corte: 'total', lugar: 'Ruta PY99, tramo Uno – Dos'});
  const faltan = (...a) => mirar(a).sinTramo.length;
  assert.equal(faltan(x), 1);
  assert.equal(mirar([x]).incompleto, true);
  assert.equal(mirar([x]).nivel, 1);
  assert.equal(faltan({...x, lon: -58}), 0, 'a más de 50 km');
  assert.equal(faltan({...x, lugar: 'Ruta PY05 km 52, tramo Uno – Dos'}), 0, 'el kilómetro ya lo ubica');
  assert.equal(faltan({...x, lugar: 'Itá Corá (Ñeembucú) – Puerto Itatí'}), 0, 'un paso fronterizo no es un tramo');
  assert.equal(faltan({...x, aprox: false, lugar: 'Ruta PY99 en Uno'}, {...x, id: 'b', estado: 'previo'}, {...x, id: 'c', corte: 'parcial'}), 0);
  assert.equal(faltan({...x, aprox: false}), 1, 'un punto exacto no alcanza si nombra un tramo');
  // Con una ruta con número y ubicación aproximada no hace falta que diga «tramo». Un punto exacto tiene que decirlo.
  const sin = (lugar, aprox) => sinUbicar({...x, lugar, aprox});
  assert.deepEqual(['PY02 de Caacupé a Coronel Oviedo', 'PY02 en Caacupé', 'Acceso a Tal, ruta PY12', 'Ruta PY06 desde Tal hasta Cual'].map(l => sin(l, true)), [true, true, true, true]);
  assert.deepEqual(['PY02 de Caacupé a Coronel Oviedo', 'Ruta PY06 desde Tal hasta Cual'].map(l => sin(l, false)), [true, true]);
  assert.deepEqual(['Ruta PY06, arroyo Porã, Cambyretá / Encarnación', 'Acceso a Juan de Mena desde la PY03 (Cordillera)', 'Camino de acceso a General Bruguez, ruta PY12'].map(l => sin(l, false)), [false, false, false]);
  // Al lado del punto tampoco se sabe hasta dónde llega: es un posible corte y la revisión queda incompleta.
  const r = mirar([{...x, lon: -57.01}]);
  assert.deepEqual([r.nivel, r.sinTramo.length, r.incompleto], [3, 1, true]);
});

test('el último corte sin verificar no queda afuera del resumen', () => {
  const r = resumirZona([reporte('cortada', 1), reporte('sin_corte', 2, 'aprobado'), reporte('cortada', 8, 'aprobado')]);
  assert.deepEqual(r.destacados.map(x => x.via + ' ' + x.revision), ['cortada pendiente', 'sin_corte aprobado', 'cortada aprobado']);
  assert.deepEqual([r.contradictorio, r.verificado], [true, false]);
  // De acuerdo entre sí: se ve el más nuevo y el verificado, y la marca es la del verificado.
  const s = resumirZona([reporte('cortada', 1), reporte('cortada', 8, 'aprobado'), reporte('cortada', 9)]);
  assert.deepEqual([s.destacados.length, s.contradictorio, s.verificado], [2, false, true]);
  assert.equal(resumirZona([reporte('cortada', 1)]).verificado, false);
  // Lo que contradice es el paso libre, no una reapertura parcial más vieja: tiene que verse, y la marca no es de verificado.
  const c = h => reporte('cortada', h, 'aprobado');
  const t = resumirZona([c(1), c(2), c(3), reporte('sin_corte', 4), reporte('parcial', 5, 'aprobado')]);
  assert.deepEqual([t.contradictorio, t.verificado], [true, false]);
  assert.deepEqual(t.destacados.map(x => x.via), ['cortada', 'sin_corte']);
  // Con una reapertura parcial verificada, el paso libre también se ve, aunque haya que mostrar uno más.
  const v = resumirZona([reporte('parcial', 1), reporte('parcial', 2, 'aprobado'), reporte('parcial', 3), reporte('sin_corte', 4), reporte('cortada', 5), reporte('cortada', 6, 'aprobado')]);
  assert.deepEqual(v.reportes.slice(0, v.visibles).map(x => x.via), ['parcial', 'parcial', 'sin_corte', 'cortada', 'cortada']);
  assert.equal(resumirZona([reporte('cortada', 1)]).visibles, 4);
});

test('la distancia al costado del camino no se lee como distancia a la salida', () => {
  assert.equal(ubicacion(0, 940), 'A unos 940 m del camino, cerca de la salida');
  assert.equal(ubicacion(12400, 940), 'A unos 940 m del camino, a la altura del km 12,4');
  assert.equal(ubicacion(12400, 20), 'A 12,4 km de la salida');
  assert.equal(ubicacion(90), 'Cerca de la salida');
});

test('al buscador se le pasan los mismos cortes que la revisión cuenta como graves', () => {
  const cerrado = {corte: 'total', tipo: 'ruta', lugar: 'Ruta PY99'}, sinTramos = conTodos();
  const de = (avisos, vecinales = []) => {
    const {firmes: {lineas, puntos}, quizas} = paraRodear([...sinTramos.map(x => ({...x, estado: 'previo'})), ...avisos], vecinales);
    return [lineas.length, puntos.map(p => p[2]), quizas.map(p => p[2])];
  };
  assert.deepEqual(de([]), [0, [], []]);
  assert.deepEqual(de([aviso('exacto', -25, -57, cerrado)]), [0, [100], []]);
  assert.deepEqual(de([aviso('aprox', -25, -57, {...cerrado, aprox: true})]), [0, [], [3000]]);
  assert.deepEqual(de([aviso('calle', -25, -57, {...cerrado, aprox: true, lugar: 'Calle Palma'})]), [0, [], [500]]);
  // Un barrio, un paso limitado o un aviso previo no obligan a rodear nada.
  for (const extra of [{tipo: 'barrio'}, {corte: 'parcial'}, {corte: 'precaución'}, {estado: 'previo'}]) assert.deepEqual(de([aviso('leve', -25, -57, {...cerrado, ...extra})]), [0, [], []]);
  // De los vecinos, solo el corte total: verificado, como uno exacto; sin verificar, como uno aproximado.
  assert.deepEqual(de([], [zona(1, -25, -57, reporte('cortada', 1, 'aprobado')), zona(2, -25, -57.1, reporte('cortada')), zona(3, -25, -57.2, reporte('parcial')), {id: 4, posicion: {lat: -25, lng: -57.3}}]), [0, [200], [200]]);
  // El tramo cerrado va dibujado, y su punto aproximado ya no hace falta. Sin su aviso, también: era lo último que se sabía.
  assert.deepEqual(de([DIAZ].map(x => ({...x}))).slice(0, 1), [tramoDe(DIAZ).lineas.length]);
  const {lineas, manos} = paraRodear([], []).firmes, cuantas = (l, si) => l.filter(si).flatMap(t => t.lineas).length, cambios = Object.values(CAMBIOS);
  assert.deepEqual([lineas.length, manos.length], [cuantas([...Object.values(TRAMOS), ...cambios], t => !t.sentido), cuantas(cambios, t => t.sentido)]);
});

// De la Costanera a la Catedral por la calle Río Ypané y por Av. Colón, y de vuelta por Río Ypané, con las calles del 21/12/2026. Y
// de Montevideo y Palma a la Catedral: usa los últimos 20 m de Río Ypané para el lado cerrado.
const ENTRA = decodificar('jxgyCzow~ICDe@`A_AlB\\\\n@Zt@b@xBrAt@b@`EdCpBnA|DwEJMxBeCf@aAhA_CbCvAJF');
const COLON = decodificar('jxgyCzow~ICDe@`A_AlBgAjCUlAIhBHfA~BvLRp@jAhCHT@^Dz@T\\lDvBxClB~BvAbAwBrAqC_CuAwCgBoC_BdB{BpBkCgBeAtCkD|DwEJMxBeCf@aAhA_CbCvAJF');
const SALE = decodificar('nzhyCntw~IbBbAs@xAUd@qBkAaCwAg@`AyBdCKL}DvEqBoAaEeCu@c@yBsAu@c@OQCOBu@fA{Bt@}Aa@Uo@vA');
const PALMA = decodificar('jghyCfbx~I\\T|DwEJMxBeCf@aAhA_CRa@');
// En qué punto empieza cada cuadra.
const hasta = n => Array.from({length: n}, (_, i) => i + 1), CRUCES = new Map([[ENTRA, hasta(16)], [COLON, [1, 2, 3, 9, 12, ...hasta(32).slice(13)]],
  [SALE, [...hasta(14), 17, 18, 19, 20]], [PALMA, hasta(6)]]);
const alReves = camino => { const c = [...camino].reverse(); CRUCES.set(c, CRUCES.get(camino).map(i => camino.length - 1 - i).reverse()); return c; };
const revisarCuadras = (camino, avisos) => revisar(camino, avisos, [], undefined, 0, [], new Map(), CRUCES.get(camino));
const textos = CAMBIOS['costanera-rio-ypane'].avisos, DICE = textos[SANTOS.id].detalle;
const SANTOS_DICE = {...SANTOS, ...textos[SANTOS.id]};
const MONTEVIDEO = aviso('as-costanera-montevideo', -25.27707, -57.63863, {tipo: 'ruta', corte: 'total', ...textos['as-costanera-montevideo']});

test('una calle que quedó de una sola mano es un corte solo para quien va en el otro sentido', () => {
  const con = (gral, monte) => conTodos({...SANTOS_DICE, estado: gral}, {...MONTEVIDEO, estado: monte}), hoy = con('vigente', 'vigente');
  const ver = (camino, avisos = hoy) => { const r = revisarCuadras(camino, avisos); return [r.nivel === 3, r.enCamino.filter(a => a.cambio).map(a => a.x.titulo), r.sinAviso.map(c => c.titulo)]; };
  const {titulo, lugar} = CAMBIOS['costanera-rio-ypane'];
  assert.deepEqual([ENTRA, COLON, SALE].map(c => ver(c)), [[true, [titulo], []], [false, [], []], [false, [], []]]);
  // Se muestra con su nombre, y es un corte aunque el aviso que lo cuenta sea de otra calle.
  const {enCamino: [a], pesos} = revisarCuadras(ENTRA, hoy);
  assert.deepEqual([a.x.lugar, a.x.id, a.x.corte, a.cambio.sentido, pesos[0]], [lugar, SANTOS.id, '', true, 5]);
  assert.ok(a.usa > 250 && a.usa < 450, String(a.usa));
  // Alcanza con los últimos metros, si va para el lado cerrado. Cruzarla o ir para el otro no es usarla.
  const {enCamino: [corto]} = revisarCuadras(PALMA, hoy);
  assert.ok(corto.cambio && corto.usa > 15 && corto.usa < 25 && corto.avance < 5, JSON.stringify([corto.usa, corto.avance]));
  assert.deepEqual(ver(alReves(PALMA)), [false, [], []]);
  // En diagonal se va unos metros al lado de ella, pero no toda una cuadra.
  const [[a1, b1], [a2, b2]] = decodificar(CAMBIOS['costanera-rio-ypane'].lineas[0]), k = Math.cos(a1 * Math.PI / 180), [y, x] = [a2 - a1, (b2 - b1) * k];
  const diagonal = [-1, 0, 1].map(s => [(a1 + a2) / 2 + s * (y - x) / 3, (b1 + b2) / 2 + s * (x + y) / 3 / k]);
  CRUCES.set(diagonal, [1]);
  assert.ok(sobreTramo(diagonal, CAMBIOS['costanera-rio-ypane'], 1).metros > 20);
  assert.deepEqual(ver(diagonal), [false, [], []]);
  // Vale mientras quede vigente alguno de los avisos que lo cuentan. Si no está ninguno, no se sabe.
  assert.deepEqual([ver(ENTRA, con('previo', 'vigente')), ver(ENTRA, con('previo', 'previo'))], [[true, [titulo], []], [false, [], []]]);
  const sin = revisarCuadras(ENTRA, hoy.filter(x => ![SANTOS.id, MONTEVIDEO.id].includes(x.id)));
  assert.deepEqual([sin.sinAviso.map(c => c.titulo).includes(titulo), sin.sinSaber], [true, true]);
  // Al buscador se le pasa como un corte de un solo sentido, y no se manda a nadie por ahí con Google Maps.
  const {lineas, manos} = paraRodear(hoy, []).firmes, dibujos = c => CAMBIOS[c].lineas.map(decodificar);
  assert.deepEqual([manos, dibujos('costanera-chacarita').every(l => lineas.some(m => String(m) === String(l)))], [dibujos('costanera-rio-ypane'), true]);
  assert.deepEqual(paraRodear(con('previo', 'previo'), []).firmes, {lineas: [], manos: [], puntos: []});
  assert.equal(enlaceGoogle(opcion(ENTRA, hoy, {revision: revisarCuadras(ENTRA, hoy)}), []), null);
  const minutos = (camino, segundos) => ({segundos, revision: revisarCuadras(camino, hoy)});
  assert.equal(comparar(minutos(COLON, 321), minutos(ENTRA, 131)), 'El camino habitual tiene un posible corte. Este lo evita y tarda 3 min más.');
});

test('un cambio de mano vale mientras el aviso diga lo mismo que cuando se leyó', () => {
  const c = CAMBIOS['costanera-rio-ypane'], {id} = SANTOS, dice = detalle => loDice(c, {...SANTOS_DICE, detalle}), otra = '23/12: la calle Río Ypané vuelve a tener doble mano.', cerrado = ': el acceso sigue cerrado.';
  for (const campo of ['titulo', 'lugar', 'ubicacion']) {
    assert.equal(loDice(c, {...SANTOS_DICE, [campo]: 'Río Ypané ahora es solo de entrada.'}), false, campo);
  }
  for (const fecha of ['00/99 ABC', '31/04 ABC', '30/2 ABC', '23/12', '23/12 ABC (25:60)'])
    assert.equal(dice(DICE + ' ' + fecha + cerrado), false, fecha);
  // Después solo puede decir que sigue cerrado, como se viene escribiendo: la fecha, una fuente conocida y eso.
  const fuentes = ['29/02 ABC', '23/12 ABC', '23/12 ABC Color (8:40)', '23/12 ÚH y ABC', '23/12 Última Hora', '23/12 MOPC (informe de las 13:00)', '23/12 La Nación (Migraciones)', '23/12 ÚH (intendente)', '23/12 Municipalidad (Radiocomunicaciones, 10:00)'];
  for (const mas of ['', ...fuentes.map(f => ' ' + f + cerrado), ' 23/12 ABC: el acceso sigue inhabilitado por inundación. 24/12 MOPC: sigue totalmente cerrado por la crecida del río Paraguay.',
    ' 23/12 ÚH: sigue entre los tramos cerrados; el río llegó a 8,82 m en Asunción (07:00).', ' 24/12 ABC: el acceso sigue cerrado; el río llegó a 9 m en Asunción.']) assert.equal(dice(DICE + mas), true, mas);
  // Cualquier otra cosa puede ser la noticia de que cambió, también si está entre la fecha y los dos puntos.
  for (const mas of [otra, 'Desde el 23/12, solo de entrada.', `23/12 ABC${cerrado} ${otra}`, '23/12 ABC: el acceso sigue cerrado, pero por Río Ypané ya se entra.', `23/12 ABC (Río Ypané vuelve a tener doble mano)${cerrado}`,
    `23/12 Río Ypané ya abierta${cerrado}`, `23/12 ABC (reabre 13:00)${cerrado}`, `23/12 ABC y Ypané abre${cerrado}`,
    '23/12 ÚH: sigue entre los tramos cerrados; la calle Río Ypané también.', '23/12 ÚH: sigue entre los tramos cerrados; el río llegó a la calle Colón.', '23/12 ÚH: sigue entre los tramos cerrados de noche.',
    '23/12 ÚH: el río llegó a 8,82 m en Asunción (07:00).', '23/12 ÚH: sigue entre los tramos cerrados; el río llegó a 8,82 m en Asunción (07:00) y cortó Colón.']) assert.equal(dice(DICE + ' ' + mas), false, mas);
  // Y si alguien corrige lo que ya decía, antes o después de la frase que cuenta el cambio.
  for (const texto of [`${otra} ${DICE}`, DICE.replace('acceso cerrado', 'acceso abierto'), DICE.replace('solo de salida', 'solo de entrada'), otra, '', undefined, DICE.slice(0, -1)]) assert.equal(dice(texto), false, texto);
  assert.equal(loDice(c, {id: 'otro', detalle: DICE}), false);
  // Lo que se le agregó y alguien ya leyó no cambia nada. Lo que venga después, sí.
  const leido = {avisos: {[id]: {...textos[id], detalle: DICE + ' 23/12 ABC: el río bajó 5 cm.'}}};
  assert.deepEqual(['', ' 24/12 ABC: el acceso sigue cerrado.', ' 24/12 ABC: el río subió 5 cm.'].map(mas => loDice(leido, {...SANTOS_DICE, detalle: leido.avisos[id].detalle + mas})), [true, true, false]);
});

test('salir o llegar por la mitad de una cuadra cerrada también es usarla', () => {
  // Las bajadas a la Chacarita se tocan entre ellas: cerca de esas esquinas, la línea más cercana cambia de un punto al otro.
  const {titulo, lineas} = CAMBIOS['costanera-chacarita'], hoy = conTodos(SANTOS_DICE, MONTEVIDEO), largo = l => separaciones(l, [l.at(-1), l.at(-1)])[0];
  const hasta = ([a, b], parte) => [a, [a[0] + (b[0] - a[0]) * parte, a[1] + (b[1] - a[1]) * parte]];
  for (const l of lineas.map(decodificar).flatMap(l => [l, [...l].reverse()])) for (const metros of [6, 10, 15, 23.4, 40, largo(l) / 2, largo(l) * .9, largo(l)]) if (metros <= largo(l)) {
    const sale = hasta(l, metros / largo(l)), llega = [...hasta([...l].reverse(), metros / largo(l))].reverse();
    for (const camino of [sale, llega]) {
      const {nivel, enCamino} = revisar(camino, hoy, []), {usa} = enCamino.find(a => a.x.titulo === titulo) || {};
      assert.ok(nivel === 3 && usa > .8 * metros && usa < metros + 1, `${metros.toFixed(1)} m de ${largo(l).toFixed(1)}: nivel ${nivel}, usa ${usa}`);
    }
  }
  // Cruzar la esquina, o doblar en ella, no lo es.
  const [a] = decodificar(lineas[0]), cruza = [[a[0] + .0004, a[1] + .0004], a, [a[0] + .0008, a[1]]];
  assert.deepEqual(revisar(cruza, hoy, [], undefined, 0, [], new Map(), [1]).enCamino.filter(x => x.cambio), []);
});

test('si un aviso no dice que su ubicación es exacta, vale como aproximada', () => {
  // A unos 440 m del camino. Con la ubicación exacta no toca al viaje; sin el dato, el corte puede estar en él.
  const x = aprox => aviso('sin-dato', -25.5, -57.0044, {corte: 'total', aprox}), {aprox: _, ...falta} = x();
  for (const a of [falta, ...[undefined, null, 0, '', 'false', true].map(x)]) {
    const r = mirar([a]), {firmes, quizas} = paraRodear([...conTodos().map(t => ({...t, estado: 'previo'})), a], []);
    assert.deepEqual([r.nivel, ids(r.cerca), firmes.puntos, quizas], [3, ['sin-dato'], [], [[-25.5, -57.0044, 3000]]], String(a.aprox));
  }
  assert.deepEqual([mirar([x(false)]).nivel, mirar([x(false)]).cerca], [1, []]);
  // Tampoco se dice que otro camino evita el corte, ni se da por ubicada una ruta de la que solo se sabe el número.
  const o = avisos => ({segundos: 600, revision: mirar(avisos)});
  assert.match(comparar(o([]), o([{...falta, lugar: 'Puente Tal'}])), /no sabemos si evita el corte\.$/);
  assert.deepEqual([undefined, false].map(aprox => sinUbicar({...x(aprox), tipo: 'ruta', lugar: 'Ruta PY99 en Tal'})), [true, false]);
});

test('si a un aviso le agregaron otra cosa, no se sabe para qué lado está cerrada la calle', () => {
  const con = detalle => conTodos({...SANTOS_DICE, detalle: SANTOS_DICE.detalle + detalle}, MONTEVIDEO), duda = con(' 23/12: Río Ypané ahora es solo de entrada.'), {titulo} = CAMBIOS['costanera-rio-ypane'];
  const ver = (camino, avisos) => { const r = revisarCuadras(camino, avisos); return [r.nivel, r.cambiados.filter(a => a.c.titulo === titulo).map(a => a.x.id), r.sinSaber, r.faltas.dudas > 0]; };
  // Para los dos lados queda sin saber, y no se manda a nadie por ahí con Google Maps. Quien va por otro lado no tiene nada que mirar.
  assert.deepEqual([ENTRA, SALE, PALMA, alReves(PALMA), COLON].map(c => ver(c, duda)), [[3, [SANTOS.id], true, true], [1, [SANTOS.id], true, true], [3, [SANTOS.id], true, true], [1, [SANTOS.id], true, true], [2, [], false, false]]);
  assert.deepEqual([ENTRA, SALE].map(c => ver(c, con(' 23/12 ABC: el acceso sigue cerrado.'))), [[3, [], false, false], [1, [], false, false]]);
  for (const c of [ENTRA, SALE]) assert.equal(enlaceGoogle(opcion(c, duda, {revision: revisarCuadras(c, duda)}), []), null);
  // El corte puede no estar más: pesa menos que uno seguro, y no se dice que el otro camino lo evita.
  const [a] = revisarCuadras(ENTRA, duda).enCamino, minutos = (camino, segundos) => ({segundos, revision: revisarCuadras(camino, duda)});
  assert.deepEqual([a.peso, a.duda], [4, true]);
  assert.match(comparar(minutos(COLON, 321), minutos(ENTRA, 131)), /no sabemos si evita el corte\.$/);
});

test('un corte puede llegar a menos de 100 m de su punto, si ahí al lado hay otra calle abierta', () => {
  // La Costanera, por donde se llega a Av. Colón, pasa a 97 m de la entrada cerrada de la calle Montevideo.
  const {distancia} = medir(COLON, MONTEVIDEO.lat, MONTEVIDEO.lon), ver = (camino, x = MONTEVIDEO) => { const r = revisar(camino, conTodos(x), []); return [ids(r.enCamino), ids(r.cerca)]; };
  assert.ok(distancia > 60 && distancia < 100, String(distancia));
  assert.deepEqual(ver(COLON), [[], [MONTEVIDEO.id]]);
  assert.deepEqual(ver(COLON, {...MONTEVIDEO, id: 'otro', lugar: 'Otra calle'}), [['otro'], []], 'los demás siguen en 100 m');
  assert.deepEqual(ver(decodificar(TRAMOS.montevideo.lineas[0])), [[MONTEVIDEO.id], []]);
  assert.deepEqual(paraRodear(conTodos(MONTEVIDEO), []).firmes.puntos, [[MONTEVIDEO.lat, MONTEVIDEO.lon, 60]]);
});

test('un desvío mucho más largo que igual tiene posibles cortes no se ofrece', () => {
  const op = (segundos, nivel) => ({segundos, revision: {nivel}}), rapido = op(3600, 3);
  const ver = (...otros) => utiles([rapido, ...otros]).length;
  assert.deepEqual([ver(), ver(op(36000, 2)), ver(op(6000, 3)), ver(op(36000, 3))], [1, 2, 2, 1]);
});
