// La página para revisar reportes, con Supabase y el mapa inventados: no usa la red ni una cuenta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cualquiera, pendiente, ponerDocumento, unMomento } from './dom-falso.mjs';

const HORA = 3600000;
const reporte = (id, extra) => ({id, fila: -20240, columna: -43200, incidente: 'camino', via: 'cortada', origen: 'gps', creado: new Date().toISOString(),
  descripcion: 'texto de ' + id, foto: false, revision: 'pendiente', version_revision: 0, ...extra});
const ficha = n => ({access_token: 'llave ' + n, refresh_token: 'renovar ' + n, expires_in: 3600});
let pedidos, guardado, mapa, capa, veces = 0;

globalThis.sessionStorage = {getItem: () => guardado, setItem: (clave, texto) => { guardado = texto; }, removeItem: () => { guardado = null; }};
// Salvo la salida, que no espera confirmación, cada pedido queda pendiente hasta que la prueba lo responde.
globalThis.fetch = (url, {headers, body}) => {
  const p = pendiente();
  pedidos.push({ruta: url.split('.supabase.co')[1], llave: headers.Authorization?.slice(7), datos: body && JSON.parse(body),
    contestar: (datos, status = 200) => { p.responder(status === 204 ? new Response(null, {status}) : Response.json(datos, {status})); return unMomento(); }});
  if (url.includes('/auth/v1/logout')) p.responder(new Response(null, {status: 204}));
  return p;
};

async function abrir(vence = HORA, tipo = '') {
  [pedidos, guardado] = [[], JSON.stringify({token: 'llave 1', renovar: 'renovar 1', vence: Date.now() + vence})];
  const $ = ponerDocumento('revision/index.html');
  document.location = {search: tipo ? '?tipo=' + tipo : ''};
  capa = {marcas: [], addTo() { return this; }, clearLayers() { this.marcas = []; }, getLayers() { return this.marcas; }, getBounds() {}};
  mapa = {closePopup() {}, setView(centro, zoom) { this.vista = [...centro, zoom].join(); return this; }, fitBounds() { this.vista = 'los reportes'; }, invalidateSize() {}};
  globalThis.L = {...cualquiera(), map: () => mapa, control: cualquiera(), tileLayer: cualquiera(), featureGroup: () => capa, divIcon: () => ({}),
    marker: punto => ({punto, bindPopup(contenido) { this.globo = contenido; return this; }, on() { return this; }, addTo(c) { c.marcas.push(this); }})};
  await import('../demo/revision/revision.js?' + ++veces);
  $('correo').value = 'ana@example.org';
  // En la demo la página no entra sola: «Actualizar» pide la lista igual que al abrirla.
  const pedir = async parte => { await unMomento(); return pedidos.findLast(p => p.ruta.includes(parte)); };
  const actualizar = () => { $('actualizar').onclick(); return pedir('reportes_para_revisar'); };
  const pantalla = () => ({ingreso: !$('acceso').hidden, panel: !$('revision').hidden, filtros: $('filtros').textContent, lista: $('lista').textContent,
    estado: $('estado').textContent, error: $('error').textContent, correo: $('correo').value, marcas: capa.marcas.length});
  const tarjeta = i => $('lista').children[i];
  return {$, pedir, actualizar, pantalla, tarjeta};
}
const SALIDA = {ingreso: true, panel: false, filtros: '', lista: '', estado: '', error: '', correo: '', marcas: 0};
const botones = tarjeta => tarjeta.children.at(-1).children;

test('puede actualizar la lista sin AbortSignal.timeout', async () => {
  const original = AbortSignal.timeout;
  try {
    AbortSignal.timeout = undefined;
    const {actualizar, pantalla} = await abrir();
    const lista = await actualizar();
    assert.ok(lista, 'el navegador debe consultar los reportes');
    await lista.contestar([reporte('a')]);
    assert.match(pantalla().lista, /texto de a/);
  } finally {
    AbortSignal.timeout = original;
  }
});

test('vale la última lista pedida, aunque una anterior llegue después', async () => {
  const {actualizar, pantalla} = await abrir();
  const vieja = await actualizar(), nueva = await actualizar();
  await nueva.contestar([reporte('b'), reporte('a', {revision: 'aprobado'})]);
  const bien = pantalla();
  assert.match(bien.filtros, /Pendientes1Verificados1/);
  assert.match(bien.lista, /texto de b/);
  await vieja.contestar([reporte('a')]);
  assert.deepEqual(pantalla(), bien);
  // Tampoco si la anterior termina mal.
  const lenta = await actualizar(), otra = await actualizar();
  await otra.contestar([reporte('b')]);
  await lenta.contestar({message: 'x'}, 503);
  assert.deepEqual([pantalla().estado, pantalla().filtros], ['', 'Pendientes1Verificados0Rechazados0']);
  // Si la última falla, se muestra la anterior cuando llega.
  const primera = await actualizar(), ultima = await actualizar();
  await ultima.contestar({message: 'x'}, 503);
  assert.match(pantalla().estado, /No se pudieron cargar/);
  await primera.contestar([reporte('c')]);
  assert.match(pantalla().lista, /texto de c/);
});

test('al salir no queda nada a la vista y lo que llega tarde no cambia la pantalla', async () => {
  for (const [datos, estado] of [[[reporte('b')], 200], [{message: 'x'}, 503], [{message: 'JWT expired'}, 401], [{message: 'sin_permiso'}, 400]]) {
    const {$, actualizar, pantalla, pedir} = await abrir();
    await (await actualizar()).contestar([reporte('a')]);
    assert.deepEqual([pantalla().marcas, mapa.vista], [1, 'los reportes']);
    const tarde = await actualizar();
    $('salir').onclick();
    // La pantalla no espera a que Supabase conteste.
    assert.deepEqual([pantalla(), guardado, mapa.vista], [SALIDA, null, '-25.3,-57.5,7']);
    assert.equal((await pedir('/logout')).llave, 'llave 1');
    await tarde.contestar(datos, estado);
    assert.deepEqual([pantalla(), guardado], [SALIDA, null], String(estado));
  }
});

test('una decisión o una foto que terminan después de salir no cambian la pantalla', async () => {
  for (const estado of [200, 401, 503]) {
    const {$, actualizar, pantalla, pedir, tarjeta} = await abrir();
    await (await actualizar()).contestar([reporte('a', {foto: true})]);
    const [foto, , acciones] = tarjeta(0).children.slice(-3);
    foto.onclick();
    acciones.children[0].onclick();
    const [bajada, decision] = [await pedir('/storage/'), await pedir('revisar_reporte')];
    $('salir').onclick();
    await decision.contestar({}, estado);
    await bajada.contestar({}, estado);
    assert.deepEqual([pantalla(), guardado], [SALIDA, null], String(estado));
  }
});

test('si la sesión vence o la cuenta no tiene permiso, tampoco queda nada y se dice por qué', async () => {
  for (const [datos, estado, error] of [[{message: 'JWT expired'}, 401, 'La sesión venció. Entrá de nuevo.'],
    [{message: 'sin_permiso'}, 400, 'Esta cuenta no tiene permiso para revisar reportes.']]) {
    const {actualizar, pantalla} = await abrir();
    await (await actualizar()).contestar([reporte('a')]);
    assert.equal(pantalla().correo, 'ana@example.org');
    await (await actualizar()).contestar(datos, estado);
    assert.deepEqual([pantalla(), guardado], [{...SALIDA, error}, null]);
  }
});

test('al llegar una decisión manda la lista del servidor, aunque se haya perdido la respuesta', async () => {
  for (const [estado, revision] of [[200, 'rechazado'], [503, 'aprobado']]) {
    const {actualizar, pedir, pantalla, tarjeta} = await abrir();
    const inicial = await actualizar();
    await inicial.contestar([reporte('a')]);
    botones(tarjeta(0))[0].onclick();
    const guardar = await pedir('revisar_reporte');
    const vieja = await actualizar();
    await guardar.contestar({}, estado);
    const real = await pedir('reportes_para_revisar');
    assert.notEqual(real, vieja);
    await real.contestar([reporte('a', {revision})]);
    await vieja.contestar([reporte('a')]);
    assert.equal(pantalla().filtros, revision === 'aprobado' ? 'Pendientes0Verificados1Rechazados0' : 'Pendientes0Verificados0Rechazados1');
    assert.match(pantalla().estado, revision === 'aprobado' ? /verificado/ : /rechazado/);
  }
});

test('un conflicto avisa aunque coincidan las decisiones, sin reintentar con la versión nueva', async () => {
  const {$, actualizar, pantalla, pedir, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a', {version_revision: 4})]);
  botones(tarjeta(0))[0].onclick();
  const guardar = await pedir('revisar_reporte');
  assert.deepEqual(guardar.datos, {id: 'a', revision: 'aprobado', version_esperada: 4});
  await guardar.contestar({message: 'revision_desactualizada'}, 409);
  await (await pedir('reportes_para_revisar')).contestar([reporte('a', {revision: 'aprobado', version_revision: 5})]);
  assert.match(pantalla().estado, /No se guardó tu decisión.*verificado/);
  assert.equal(pedidos.filter(p => p.ruta.endsWith('revisar_reporte')).length, 1);
  $('filtros').children[1].onclick();
  botones(tarjeta(0))[0].onclick();
  const rechazo = await pedir('revisar_reporte');
  assert.deepEqual(rechazo.datos, {id: 'a', revision: 'rechazado', version_esperada: 5});
  await rechazo.contestar(null, 204);
  await (await pedir('reportes_para_revisar')).contestar([reporte('a', {revision: 'rechazado', version_revision: 6})]);
  assert.match(pantalla().filtros, /Rechazados1/);
});

test('si falla la lectura tras el conflicto, sólo se vuelve a decidir con una lista nueva', async () => {
  const {actualizar, pantalla, pedir, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a'), reporte('b')]);
  botones(tarjeta(0))[0].onclick();
  await (await pedir('revisar_reporte')).contestar({message: 'revision_desactualizada'}, 409);
  await (await pedir('reportes_para_revisar')).contestar({}, 503);
  assert.match(pantalla().estado, /Actualizar/);
  assert.ok(botones(tarjeta(0)).every(b => b.disabled));
  assert.ok(botones(tarjeta(1)).every(b => !b.disabled));
  await (await actualizar()).contestar([reporte('a', {version_revision: 2})]);
  assert.ok(botones(tarjeta(0)).every(b => !b.disabled));
});

test('una lista sin versión no puede enviar decisiones sin control de concurrencia', async () => {
  const {actualizar, pantalla, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a', {version_revision: undefined})]);
  assert.ok(botones(tarjeta(0)).every(b => b.disabled));
  assert.match(pantalla().estado, /Actualizar/);
});

test('mientras se guarda una decisión no se puede tomar otra sobre el mismo reporte', async () => {
  const {$, actualizar, pantalla, pedir, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a'), reporte('b')]);
  botones(tarjeta(0))[0].onclick();
  const primera = await pedir('revisar_reporte');
  assert.deepEqual(primera.datos, {id: 'a', revision: 'aprobado', version_esperada: 0});
  // La base ya la guardó pero la respuesta tarda. Se actualiza la lista: hay un reporte nuevo y los números cambian.
  await (await actualizar()).contestar([reporte('n'), reporte('a', {revision: 'aprobado'}), reporte('b')]);
  $('filtros').children[1].onclick();
  assert.match(pantalla().lista, /texto de a/);
  assert.deepEqual(botones(tarjeta(0)).map(b => b.disabled), [true, true]);
  await primera.contestar({});
  await (await pedir('reportes_para_revisar')).contestar([reporte('n'), reporte('a', {revision: 'aprobado', version_revision: 1}), reporte('b')]);
  assert.equal(pantalla().estado, 'El reporte 2 quedó verificado.');
  assert.deepEqual(botones(tarjeta(0)).map(b => b.disabled), [false, false]);
  // Ahora sí se puede cambiar, y lo que se ve es lo último que se guardó. Los otros reportes nunca se frenaron.
  botones(tarjeta(0))[0].onclick();
  $('filtros').children[0].onclick();
  assert.deepEqual([...botones(tarjeta(0)), ...botones(tarjeta(1))].map(b => b.disabled), [false, false, false, false]);
  const segunda = await pedir('revisar_reporte');
  assert.deepEqual(segunda.datos, {id: 'a', revision: 'rechazado', version_esperada: 1});
  await segunda.contestar({});
  await (await pedir('reportes_para_revisar')).contestar([reporte('n'), reporte('a', {revision: 'rechazado'}), reporte('b')]);
  assert.deepEqual([pantalla().estado, pantalla().filtros], ['El reporte 2 quedó rechazado y sale del mapa.', 'Pendientes2Verificados0Rechazados1']);
});

test('si una decisión no se guarda, se puede volver a intentar en la lista que se ve', async () => {
  const {actualizar, pantalla, pedir, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a')]);
  botones(tarjeta(0))[0].onclick();
  const falla = await pedir('revisar_reporte');
  await (await actualizar()).contestar([reporte('n'), reporte('a')]);
  assert.deepEqual([...botones(tarjeta(0)), ...botones(tarjeta(1))].map(b => b.disabled), [false, false, true, true]);
  await falla.contestar({message: 'x'}, 503);
  await (await pedir('reportes_para_revisar')).contestar([reporte('n'), reporte('a')]);
  assert.match(pantalla().estado, /reporte 2 figura como pendiente/);
  assert.deepEqual(botones(tarjeta(1)).map(b => b.disabled), [false, false]);
  // Si mientras tanto el reporte salió de la lista, no se le pone el número de otro.
  botones(tarjeta(1))[0].onclick();
  const otra = await pedir('revisar_reporte');
  await (await actualizar()).contestar([reporte('n'), reporte('m')]);
  await otra.contestar({});
  await (await pedir('reportes_para_revisar')).contestar([reporte('n'), reporte('m')]);
  assert.equal(pantalla().estado, 'El reporte ya no está en la lista.');
});

test('una decisión sin confirmar no frena al reporte en la sesión siguiente', async () => {
  const {$, actualizar, pantalla, pedir, tarjeta} = await abrir();
  await (await actualizar()).contestar([reporte('a')]);
  botones(tarjeta(0))[0].onclick();
  const vieja = await pedir('revisar_reporte');
  $('salir').onclick();
  $('entrar').onsubmit({preventDefault() {}});
  await (await pedir('grant_type=password')).contestar(ficha(2));
  await (await pedir('reportes_para_revisar')).contestar([reporte('a')]);
  assert.deepEqual(botones(tarjeta(0)).map(b => b.disabled), [false, false]);
  botones(tarjeta(0))[1].onclick();
  const bien = pantalla();
  await vieja.contestar({});
  assert.deepEqual([pantalla(), botones(tarjeta(0)).map(b => b.disabled)], [bien, [true, true]]);
  const nueva = await pedir('reportes_para_revisar');
  assert.equal(nueva.llave, 'llave 2');
  await nueva.contestar([reporte('a', {revision: 'aprobado'})]);
  assert.match(pantalla().filtros, /Verificados1/);
  await (await pedir('revisar_reporte')).contestar(null, 204);
  await (await pedir('reportes_para_revisar')).contestar([reporte('a', {revision: 'rechazado'})]);
  assert.match(pantalla().filtros, /Rechazados1/);
});

test('lo pedido en una sesión no aparece en la siguiente', async () => {
  const {$, actualizar, pantalla, pedir} = await abrir();
  const vieja = await actualizar();
  $('salir').onclick();
  $('entrar').onsubmit({preventDefault() {}});
  await (await pedir('grant_type=password')).contestar(ficha(2));
  await (await pedir('reportes_para_revisar')).contestar([reporte('b')]);
  const bien = pantalla();
  assert.match(bien.lista, /texto de b/);
  await vieja.contestar({message: 'JWT expired'}, 401);
  assert.deepEqual([pantalla(), JSON.parse(guardado).token], [bien, 'llave 2']);
});

test('renovar la sesión después de salir no la vuelve a guardar, pero sirve para cerrarla', async () => {
  const {$, actualizar, pantalla, pedir} = await abrir(1000);
  $('actualizar').onclick();
  const renovacion = await pedir('grant_type=refresh_token');
  $('salir').onclick();
  assert.deepEqual([pantalla(), guardado], [SALIDA, null]);
  await renovacion.contestar(ficha(2));
  assert.deepEqual([pantalla(), guardado], [SALIDA, null]);
  // Una sola renovación, el cierre con la llave nueva y ningún otro pedido.
  assert.deepEqual(pedidos.map(p => [p.ruta.split('?')[0], p.llave]), [['/auth/v1/token', undefined], ['/auth/v1/logout', 'llave 2']]);
  await actualizar();
  assert.equal(pedidos.length, 2, 'sin sesión no se pide la lista');
});

test('una sesión renovada sigue siendo la misma', async () => {
  const {actualizar, pantalla, pedir} = await abrir(1000);
  await actualizar();
  await (await pedir('grant_type=refresh_token')).contestar(ficha(2));
  const lista = await pedir('reportes_para_revisar');
  assert.equal(lista.llave, 'llave 2');
  await lista.contestar([reporte('a')]);
  assert.match(pantalla().lista, /texto de a/);
  assert.deepEqual(Object.keys(JSON.parse(guardado)), ['token', 'renovar', 'vence']);
  assert.equal(JSON.parse(guardado).token, 'llave 2');
});

const lugar = (tipo, extra) => ({id:'lugar', tipo, nombre:'Centro de prueba', lugar:'Barrio', detalle:'Texto de prueba',
  lat:-25.35, lon:-57.57, visto:'2027-01-01', hasta:null, vencido:false, revision:'pendiente', version_revision:2, ...extra});

for (const tipo of ['refugio', 'donacion']) {
  test('el mapa permite revisar ' + tipo + ' sin tocar los reportes de inundación', async () => {
    const {$, pedir, pantalla, tarjeta} = await abrir(HORA, tipo);
    $('actualizar').onclick();
    const lista = await pedir('ayuda_para_revisar');
    assert.deepEqual(lista.datos, {tipo_lugar:tipo,canal:'produccion'});
    await lista.contestar([lugar(tipo)]);
    assert.deepEqual(capa.marcas[0].punto, [-25.35, -57.57]);
    const globo = capa.marcas[0].globo().children[0];
    assert.match(globo.textContent, /Centro de prueba.*Barrio.*Texto de prueba/);
    const [aprobar, rechazar] = botones(globo);
    assert.equal(aprobar.textContent, 'Aprobar');
    aprobar.onclick();
    rechazar.onclick();
    assert.ok(botones(tarjeta(0)).every(b => b.disabled));
    const cambio = await pedir('revisar_ayuda');
    assert.deepEqual(cambio.datos, {id:'lugar',revision:'aprobado',version_esperada:2,canal:'produccion'});
    assert.equal(pedidos.filter(p => p.ruta.endsWith('/revisar_ayuda')).length, 1);
    await cambio.contestar({}, 204);
    await (await pedir('ayuda_para_revisar')).contestar([lugar(tipo,{revision:'aprobado',version_revision:3})]);
    assert.match(pantalla().filtros,/Pendientes0Aprobados1/);
    assert.equal(pantalla().marcas,0);
    assert.ok(!pedidos.some(p => p.ruta.includes('reporte')));
    $('salir').onclick();
    assert.deepEqual(pantalla(), SALIDA);
  });
}

test('no se ofrece aprobar un lugar vencido ni guardar uno sin versión', async () => {
  const {$,pedir,tarjeta} = await abrir(HORA,'refugio');
  $('actualizar').onclick();
  await (await pedir('ayuda_para_revisar')).contestar([lugar('refugio',{vencido:true,hasta:'2027-01-02'}),
    lugar('refugio',{id:'otra',version_revision:null})]);
  assert.deepEqual(botones(tarjeta(0)).map(b => b.textContent), ['Rechazar']);
  assert.ok(botones(tarjeta(1)).every(b => b.disabled));
});

test('revisar una propuesta de prueba mantiene lectura y decisión en la demo', async () => {
  const {$, pedir, tarjeta} = await abrir(HORA, 'refugio&prueba=1');
  assert.equal($('canalAyuda').textContent, 'Mapa de prueba');
  assert.equal($('donacion').href, '?tipo=donacion&prueba=1');
  $('actualizar').onclick();
  const lista = await pedir('ayuda_para_revisar');
  assert.deepEqual(lista.datos, {tipo_lugar:'refugio',canal:'demo'});
  await lista.contestar([lugar('refugio')]);
  botones(tarjeta(0))[0].onclick();
  const decision = await pedir('revisar_ayuda');
  assert.equal(decision.datos.canal, 'demo');
  await decision.contestar({}, 204);
  await (await pedir('ayuda_para_revisar')).contestar([]);
  $('salir').onclick();
});
