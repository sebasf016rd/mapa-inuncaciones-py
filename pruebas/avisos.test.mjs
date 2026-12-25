// Qué versión de un aviso repetido vale. La función está en demo/index.html: se prueba esa misma, sin abrir la página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relojLectura } from '../demo/comunidad/zonas.js';

const pagina = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const [codigo] = pagina.match(/^function unaPorAviso\([\s\S]*?\n}\n/m);
const unaPorAviso = new Function('zonaAvisos', codigo + 'return unaPorAviso;')({contains: ([lat, lon]) => lat < -19 && lat > -28 && lon < -54 && lon > -63});

const aviso = extra => ({id: 'a', titulo: 'Aviso', lugar: 'Lugar', detalle: 'Detalle.', ubicacion: 'Exacta.', fecha: '2026-12-22', tipo: 'ruta', aprox: false, fuentes: ['ABC'],
  lat: -25, lon: -57, estado: 'vigente', corte: 'total', ...extra});
const COPIAS = {
  total: aviso(), otroLugar: aviso({lon: -56}), parcial: aviso({corte: 'parcial'}), previo: aviso({estado: 'previo'}),
  rota: aviso({lat: null}), previaRota: aviso({lat: null, estado: 'previo'}), malEscrita: aviso({estado: 'vijente'}), datoMal: aviso({lon: -56, detalle: 5})
};
const recordar = x => x ? new Map([['a', {...x, firma: JSON.stringify(x), clave: 'aviso a', marca: 'la del mapa'}]]) : new Map();
const ver = (nombres, antes) => unaPorAviso(nombres.map(n => COPIAS[n]), recordar(antes && COPIAS[antes]));
const ordenes = l => l.length < 2 ? [l] : l.flatMap((x, i) => ordenes([...l.slice(0, i), ...l.slice(i + 1)]).map(r => [x, ...r]));

test('con copias distintas, el orden no cambia el resultado', () => {
  const nombres = Object.keys(COPIAS).filter(n => n !== 'otroLugar');  // Otro lugar, igual de grave: ahí vale la última.
  for (const antes of [undefined, 'total', 'parcial', 'previo']) for (const a of nombres) for (const b of nombres) for (const c of nombres) {
    const vistos = new Set(ordenes([a, b, c]).map(o => { const [x] = ver(o, antes).lista; return x && [x.estado === 'vigente', x.corte].join(); }));
    assert.equal(vistos.size, 1, `antes ${antes}: ${a}, ${b}, ${c} da ${[...vistos].join(' o ')}`);
    // Un corte total bien cargado nunca se pierde.
    if ([a, b, c].includes('total')) assert.deepEqual([...vistos], ['true,total'], [antes, a, b, c].join());
  }
});

test('lo que se sabía antes solo le gana a una copia que lo da por previo', () => {
  const uno = (nombres, antes) => { const {lista: [x]} = ver(nombres, antes); return x && [x.estado, x.corte, x.lon].join(); };
  assert.equal(uno(['rota', 'total', 'parcial'], 'total'), 'vigente,total,-57');
  assert.equal(uno(['rota', 'previo'], 'total'), 'vigente,total,-57', 'no se sabe qué decía la rota');
  assert.equal(uno(['previaRota', 'previo'], 'total'), 'previo,total,-57');
  assert.equal(uno(['rota', 'total'], 'otroLugar'), 'vigente,total,-57', 'el lugar corregido');
  assert.equal(uno(['parcial'], 'total'), 'vigente,parcial,-57', 'una baja de verdad');
  assert.equal(uno(['total'], 'previo'), 'vigente,total,-57', 'una reapertura del aviso');
  assert.equal(uno(['rota']), undefined);
  assert.equal(uno(['total', 'otroLugar']), 'vigente,total,-56', 'igual de graves: la última');
});

test('entre dos copias igual de graves vale la que tiene todos sus datos y bien escritos', () => {
  for (const orden of [['total', 'datoMal'], ['datoMal', 'total'], ['datoMal', 'total', 'datoMal']]) {
    const {lista: [x], malos} = ver(orden);
    assert.deepEqual([x.lon, malos > 0], [-57, true], orden.join());
  }
  // También si el dato falta o no es texto, venga cuando venga. `corte` falta en muchos: no hace peor a la copia.
  const buena = COPIAS.total, vale = copias => unaPorAviso(copias, new Map()).lista[0].lon;
  for (const mal of [{aprox: 'false'}, {aprox: null}, {aprox: undefined}, {lugar: null}, {detalle: null}, {ubicacion: undefined}, {fecha: 5}, {tipo: null}, {fuentes: 'ABC'}, {fuentes: {}}, {fuentes: undefined}])
    for (const orden of [[buena, aviso({lon: -56, ...mal})], [aviso({lon: -56, ...mal}), buena]]) assert.equal(vale(orden), -57, JSON.stringify(orden));
  assert.equal(vale([aviso({corte: undefined}), aviso({lon: -56, corte: undefined})]), -56);
  // Una más grave gana igual, aunque le falte un dato, y también una sola.
  for (const orden of [['parcial', 'datoMal'], ['datoMal', 'parcial'], ['datoMal', 'previo'], ['datoMal']]) assert.deepEqual(ver(orden).lista.map(x => [x.corte, x.lon]), [['total', -56]], orden.join());
});

test('lo que tiene que ser texto y no lo es queda vacío, y el aviso se cuenta como mal cargado', () => {
  // Si `aprox` falta o está mal escrito no se sabe si el lugar es exacto: se toma como aproximado. Que falte otro dato no es un error.
  const solo = extra => { const {lista: [x], malos} = unaPorAviso([aviso(extra)], new Map()); return [x.aprox, x.fuentes, malos]; };
  assert.deepEqual([solo({}), solo({aprox: 'false'}), solo({aprox: null}), solo({aprox: undefined}), solo({fuentes: 'ABC'}), solo({fuentes: undefined, lugar: null})],
    [[false, ['ABC'], 0], [true, ['ABC'], 1], [true, ['ABC'], 1], [true, ['ABC'], 1], [false, [], 1], [false, undefined, 0]]);
  const roto = {...COPIAS.total, lugar: ['Lugar'], detalle: 3, fecha: {}, corte: ['total'], tipo: null}, {lista: [x], malos} = unaPorAviso([roto], new Map());
  assert.deepEqual([x.lugar, x.detalle, x.fecha, x.corte, x.tipo, x.titulo, x.estado, malos], ['', '', '', '', null, 'Aviso', 'vigente', 1]);
  // Otra vez igual: sigue siendo el mismo aviso, y sigue mal cargado.
  const otra = unaPorAviso([roto], new Map([['a', x]]));
  assert.deepEqual([otra.lista[0] === x, otra.malos], [true, 1]);
  assert.deepEqual(unaPorAviso([null, 5, 'a', roto], new Map()).lista.length, 1);
});

test('un aviso igual conserva su marca, y solo las copias distintas se cuentan como mal cargadas', () => {
  assert.equal(ver(['total'], 'total').lista[0].marca, 'la del mapa');
  assert.deepEqual([ver(['total'], 'total').malos, ver(['total', 'total']).malos, ver(['total', 'parcial']).malos, ver(['rota', 'total'], 'total').malos], [0, 0, 1, 1]);
});

const funcion = nombre => pagina.match(new RegExp(`^function ${nombre}\\([\\s\\S]*?\\n}\\n`, 'm'))[0];
const AHORA = Date.parse('2026-12-23T12:00:00Z'), MINUTO = 60000, HORA = 60 * MINUTO;

test('Compartir conserva el píxel de riesgo y los cinco decimales a ambos lados de los bordes', () => {
  const {pixelRiesgo, coordenadasEnlace, puntoCompartido} = new Function('zonasCiudad',
    ['pixelRiesgo', 'fueraDelModelo', 'coordenadasEnlace', 'puntoCompartido'].map(funcion).join('') +
    'return {pixelRiesgo, coordenadasEnlace, puntoCompartido};')([]);
  const enviar = (lat, lng) => {
    const par = coordenadasEnlace(lat, lng, 13);
    assert.match(par, /^-\d+\.\d{5},-\d+\.\d{5}$/);
    const destino = puntoCompartido('#punto=' + par);
    assert.deepEqual(pixelRiesgo(...destino, 13), pixelRiesgo(lat, lng, 13));
    assert.equal(coordenadasEnlace(...destino, 13), par);
    return par;
  };
  assert.equal(enviar(-27.317713238657355, -55.88590621948243), '-27.31771,-55.88590');
  assert.equal(enviar(-27.318, -55.885), '-27.31800,-55.88500');
  const ancho = 256 * 2 ** 13;
  for (const [x, y] of [[723017, 1214109], [723200, 1214208], [713728, 1200640]]) {
    const norte = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / ancho))) * 180 / Math.PI;
    const oeste = x * 360 / ancho - 180;
    for (const dy of [-1e-7, 0, 1e-7]) for (const dx of [-1e-7, 0, 1e-7]) enviar(norte + dy, oeste + dx);
  }
});

test('la edad de la lectura para el camino no salta al corregir el reloj en ninguna dirección', t => {
  const hace = new Function(funcion('hace') + 'return hace;')();
  t.mock.method(performance, 'now', () => 8500);
  for (const ajuste of [-2, 2]) {
    const lectura = relojLectura(AHORA, {reloj: Date.now() + ajuste * HORA, contador: 500});
    assert.equal(hace(lectura), 8000);
    assert.equal(lectura.incierto, true);
  }
  assert.equal(hace({edad: 0}), 0);
  assert.equal(hace(null), Infinity);
});

test('se dice por qué puede faltar un aviso, y nada si la lista está completa y al día', () => {
  const dudaAvisos = new Function(funcion('dudaAvisos') + 'return dudaAvisos;')();
  const ver = (horas, malos = 0, sinLeer) => dudaAvisos(horas === null ? 0 : AHORA - horas * HORA, malos, AHORA, sinLeer);
  for (const horas of [0, 24, 48, -.08]) assert.equal(ver(horas), '', String(horas));
  assert.equal(ver(48.01), 'la lista no se actualiza desde hace más de 48 h');
  assert.equal(ver(-.1), 'la fecha de la lista no es válida');
  assert.equal(ver(null), 'no sabemos de cuándo es la lista');
  assert.equal(ver(1, 2), 'algunos avisos no se pudieron leer');
  assert.equal(ver(1, 0, true), 'no pudimos volver a leer la lista');
  assert.equal(ver(72, 1), 'algunos avisos no se pudieron leer y la lista no se actualiza desde hace más de 48 h');
  assert.equal(ver(72, 1, true), 'algunos avisos no se pudieron leer, no pudimos volver a leer la lista y la lista no se actualiza desde hace más de 48 h');
});

test('con el reloj del teléfono atrasado vale la hora del servidor', () => {
  let reloj = AHORA - 2 * HORA;
  const {leerAvisos, horaServidor} = new Function('Date', 'performance', 'let inicioServidor = -Infinity;' + funcion('leerAvisos') +
    pagina.match(/^const horaServidor = .*\n/m)[0] + 'return {leerAvisos, horaServidor};')(class extends Date { static now() { return reloj; } }, {now: () => 5000});
  const leer = cabeceras => leerAvisos({ok: true, headers: new Headers(cabeceras), json() {}});
  assert.equal(horaServidor(), reloj);
  leer({expires: new Date(AHORA).toUTCString(), 'cache-control': 'max-age=300'});
  assert.equal(horaServidor(), AHORA - 5 * MINUTO);
  leer({date: new Date(AHORA).toUTCString()});
  assert.equal(horaServidor(), AHORA);
  leer({date: new Date(AHORA - HORA).toUTCString()});
  assert.equal(horaServidor(), AHORA, 'una copia guardada no lo atrasa');
  reloj = AHORA + MINUTO;
  assert.equal(horaServidor(), reloj);
});

// Se prueba hasta la preparación de las marcas, sin Leaflet. Tanto la descarga inicial como las relecturas
// pasan por recibirAvisos y por la misma selección de copias que usa el mapa.
function lecturas() {
  const elegir = funcion('aplicarAvisos').split('  const igual =')[0];
  return new Function('horaServidor', 'unaPorAviso', `
    let avisosLeidos, avisosFecha = 0, turnoAceptado = 0, avisosMalos = 0, reportes = [], porConfirmar = new Set();
    ${funcion('fechaAvisos')}
    ${funcion('recibirAvisos')}
    ${elegir}
      reportes = lista; avisosFecha = fecha; avisosLeidos = true;
      avisosMalos = malos; porConfirmar = pendientes;
    }
    return (turno, recibidos, fecha) => {
      recibirAvisos({actualizado: typeof fecha === 'number' ? new Date(fecha).toISOString() : fecha, reportes: recibidos}, turno);
      return {lista: reportes.map(x => [x.id, x.estado, x.corte, x.lon]), duda: avisosMalos > 0};
    };
  `)(() => AHORA, unaPorAviso);
}

test('manda la fecha válida más reciente aunque su descarga se haya pedido antes', () => {
  const {total, previo} = COPIAS;
  for (const [primera, segunda] of [[1, 2], [2, 1]]) {
    const recibir = lecturas();
    recibir(primera, [previo], AHORA - MINUTO);
    assert.equal(recibir(segunda, [total], AHORA).lista[0][1], 'vigente');
    assert.equal(recibir(3, [previo], AHORA - MINUTO).lista[0][1], 'vigente');
    assert.equal(recibir(4, [previo], AHORA + HORA).lista[0][1], 'vigente');
    assert.equal(recibir(5, [previo], AHORA + MINUTO).lista[0][1], 'previo');
  }
});

test('una fecha imposible o sin zona horaria no puede quitar un corte ni bloquear la siguiente lectura', () => {
  const {total, previo} = COPIAS;
  for (const invalida of ['2026-02-30T11:00:00Z', '2026-03-02T11:00:00', '2026-03-01T24:00:00-11:00', null]) {
    const recibir = lecturas();
    recibir(2, [total], '2026-03-02T07:00:00-03:00');
    assert.equal(recibir(1, [previo], invalida).lista[0][1], 'vigente', String(invalida));
    assert.equal(recibir(3, [previo], '2026-03-02T10:30:00.500Z').lista[0][1], 'previo');
  }
});

test('si empatan las fechas, se conservan los cortes más graves de ambas listas hasta otra lectura', () => {
  const {total, parcial, previo, otroLugar} = COPIAS, b = aviso({id:'b'}), c = aviso({id:'c'});
  for (const menor of [parcial, previo]) for (const [antes, despues] of [[menor, total], [total, menor]]) {
    const recibir = lecturas();
    recibir(2, [antes, b], AHORA);
    const {lista, duda} = recibir(1, [despues, c], AHORA);
    assert.deepEqual(lista.map(x => x.slice(0, 3)), ['a','b','c'].map(id => [id,'vigente','total']));
    assert.equal(duda, true);
    assert.equal(recibir(3, [menor, b, c], AHORA).lista[0][1], 'vigente');
    const confirmada = recibir(4, [menor, b, c], AHORA);
    assert.deepEqual(confirmada.lista[0].slice(1, 3), [menor.estado, menor.corte]);
    assert.equal(confirmada.duda, false);
  }
  const recibir = lecturas();
  recibir(2, [otroLugar], AHORA);
  assert.equal(recibir(1, [total], AHORA).lista[0][3], otroLugar.lon);
});

// La lista con la página abierta. El reloj, la red y los textos son inventados; el resto es el código de la página.
function abrirLista() {
  const textos = {actRep: {textContent: 'Cargando los avisos…'}, vacio: {textContent: ''}}, pedidos = [], documento = {hidden: false};
  let reloj = AHORA, contador = 1000;
  const codigo = ['hace', 'relojAvisos', 'releerAvisos', 'dudaAvisos', 'revisarAvisos', 'mirarAvisos'].map(funcion).join('') +
    [/^const sinAvisos = [\s\S]*?;\n/m, /^let turnoAvisos = .*\n/m, /^let avisosFallas = .*\n/m, /^addEventListener\('online', .*\n/m, /^avisos\.catch\([\s\S]*?\n}\);\n/m].map(r => pagina.match(r)[0]).join('');
  const lista = new Function('Date', 'performance', 'fetch', 'document', '$', `
    ${relojLectura.toString()}
    const moduloReloj = Promise.resolve({relojLectura});
    let avisosLeidos = null, avisosFecha = 0, avisosMalos = 0, relectura = null, duda = '', filtro = 'vigente', fallar, conectar;
    const avisos = {catch(f) { fallar = f; }}, addEventListener = (_, f) => { conectar = f; };
    const window = {}, urlAvisos = 'reportes.json', AbortSignal = {}, horaServidor = () => Date.now(), leerAvisos = r => r;
    function recibirAvisos(fecha) {
      avisosLeidos = relojAvisos();
      avisosFecha = fecha;
      revisarAvisos();
      return true;
    }
    ${codigo}
    return {mirarAvisos, recibirAvisos, fallar, conectar};`)(
    class extends Date { static now() { return reloj; } }, {now: () => contador}, () => new Promise((si, no) => pedidos.push({si, no})), documento,
    id => id === 'listaAvisos' ? {querySelector: () => textos.vacio} : textos[id]);
  return {
    ...lista, pedidos, documento,
    ajustar(ms) { reloj += ms; },
    // Pasa el tiempo de a un minuto, como el reloj de la página, y la red contesta con `respuesta`: una fecha, o nada si no hay conexión.
    async pasar(minutos, respuesta) {
      for (let i = 0; i < minutos; i++) {
        reloj += MINUTO;
        contador += MINUTO;
        const antes = pedidos.length;
        lista.mirarAvisos();
        for (const p of pedidos.slice(antes)) respuesta ? p.si(respuesta) : p.no(new TypeError('sin conexión'));
        await new Promise(setImmediate);
      }
    },
    // En qué minutos se pide la lista, si nunca contesta.
    async minutos(cuantos) {
      const cuales = [];
      for (let i = 1; i <= cuantos; i++) {
        const antes = pedidos.length;
        await this.pasar(1);
        if (pedidos.length > antes) cuales.push(i);
      }
      return cuales;
    },
    get dice() { return [textos.actRep.textContent, textos.vacio.textContent]; }
  };
}
const FIGURAN = 'No figuran avisos vigentes en esta lista. Los anteriores están en Previos.';
const FALTAN = 'No vemos avisos vigentes, pero la lista puede estar incompleta. Los anteriores están en Previos.';

test('tras dormir sin conexión la duda persiste hasta que se vuelve a leer la lista', async () => {
  const l = abrirLista();
  l.recibirAvisos(AHORA);
  await new Promise(setImmediate);
  l.ajustar(HORA);
  const pendiente = l.mirarAvisos(true);
  assert.equal(l.dice[1], FALTAN);
  l.pedidos[0].no(new TypeError('sin conexión'));
  await pendiente;
  assert.equal(l.dice[1], FALTAN);
  l.ajustar(-HORA);
  const confirmar = l.mirarAvisos(true);
  assert.equal(l.dice[1], FALTAN);
  l.pedidos[1].si(AHORA);
  await confirmar;
  assert.equal(l.dice[1], FIGURAN);
});

test('con la página abierta, el texto cambia solo cuando la lista cumple 48 h', async () => {
  const l = abrirLista(), fecha = AHORA - 48 * HORA + 90000;
  l.recibirAvisos(fecha);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 21/12, 09:01.', FIGURAN]);
  await l.pasar(1, fecha);
  assert.equal(l.dice[1], FIGURAN);
  await l.pasar(1, fecha);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 21/12, 09:01. La lista no se actualiza desde hace más de 48 h: puede faltar alguno.', FALTAN]);
  // Llega una lista nueva: se dice otra vez lo que hay.
  await l.pasar(5, AHORA);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 23/12, 09:00.', FIGURAN]);
});

test('la lista se vuelve a leer cada 5 minutos con la página a la vista, y se avisa si hace rato que no se puede', async () => {
  const l = abrirLista();
  l.recibirAvisos(AHORA);
  await l.pasar(4, AHORA);
  assert.equal(l.pedidos.length, 0);
  await l.pasar(1, AHORA);
  assert.equal(l.pedidos.length, 1);
  // Escondida no se pide nada. Al volver, sí.
  l.documento.hidden = true;
  await l.pasar(60, AHORA);
  assert.equal(l.pedidos.length, 1);
  l.documento.hidden = false;
  await l.pasar(1, AHORA);
  assert.equal(l.pedidos.length, 2);
  // Un corte breve de la conexión no se menciona.
  await l.pasar(12);
  assert.equal(l.dice[1], FIGURAN);
  await l.pasar(1);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 23/12, 09:00. No pudimos volver a leer la lista: puede faltar alguno.', FALTAN]);
  await l.pasar(2, AHORA);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 23/12, 09:00.', FIGURAN]);
});

test('si no se puede leer se insiste cada vez menos, y enseguida si alguien vuelve o se recupera la conexión', async () => {
  // GitHub limita los pedidos de cada dirección. Si todas las páginas abiertas pidieran cada minuto, el bloqueo no se levantaría.
  const l = abrirLista();
  l.recibirAvisos(AHORA);
  assert.deepEqual(await l.minutos(31), [5, 6, 8, 11, 15, 20, 25, 30]);
  // Alguien vuelve a la pestaña: se pide ya, salvo que se haya pedido hace menos de un minuto.
  const pide = () => { const antes = l.pedidos.length; l.mirarAvisos(true); return l.pedidos.length - antes; };
  assert.equal(pide(), 1);
  l.pedidos.at(-1).no(new TypeError('sin conexión'));
  await new Promise(setImmediate);
  assert.equal(pide(), 0);
  assert.deepEqual(await l.minutos(5), [5]);
  // Vuelve la conexión: se prueba en el minuto siguiente. Sin fallas no cambia nada.
  l.conectar();
  await l.pasar(1, AHORA);
  assert.equal(l.dice[1], FIGURAN);
  l.conectar();
  assert.equal(pide(), 0);
  assert.deepEqual(await l.minutos(6), [5, 6]);
});

test('si la primera lectura falla se sigue intentando, y mientras está en camino no se pide dos veces', async () => {
  const l = abrirLista();
  l.mirarAvisos();
  assert.equal(l.pedidos.length, 0);
  l.fallar();
  assert.equal(l.dice[0], 'No se pudieron cargar los avisos. Revisá tu conexión: seguimos intentando.');
  assert.deepEqual(await l.minutos(5), [1, 3]);
  await l.pasar(1, AHORA);
  assert.deepEqual(l.dice, ['Según medios. Actualizado el 23/12, 09:00.', FIGURAN]);
  // Si la primera no contesta nunca, al minuto se pide de nuevo.
  const otra = abrirLista();
  await otra.pasar(1, AHORA);
  assert.deepEqual([otra.pedidos.length, otra.dice[1]], [1, FIGURAN]);
  // Y si falla después de eso, vale la que ya se leyó.
  otra.fallar();
  assert.deepEqual([await otra.minutos(5), otra.dice[1]], [[5], FIGURAN]);
});
