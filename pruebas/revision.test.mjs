// La página para revisar reportes, con Supabase y el mapa inventados: no usa la red ni una cuenta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cualquiera, pendiente, ponerDocumento, unMomento } from './dom-falso.mjs';

const HORA = 3600000;
const reporte = (id, extra) => ({id, fila: -20240, columna: -43200, incidente: 'camino', via: 'cortada', origen: 'gps', creado: new Date().toISOString(),
  descripcion: 'texto de ' + id, foto: false, revision: 'pendiente', ...extra});
const ficha = n => ({access_token: 'llave ' + n, refresh_token: 'renovar ' + n, expires_in: 3600});
let pedidos, guardado, mapa, capa, veces = 0;

globalThis.sessionStorage = {getItem: () => guardado, setItem: (clave, texto) => { guardado = texto; }, removeItem: () => { guardado = null; }};
// Cada pedido queda sin contestar hasta que la prueba lo responde.
globalThis.fetch = (url, {headers, body}) => {
  const p = pendiente();
  pedidos.push({ruta: url.split('.supabase.co')[1], llave: headers.Authorization?.slice(7), datos: body && JSON.parse(body),
    contestar: (datos, status = 200) => { p.responder(status === 204 ? new Response(null, {status}) : Response.json(datos, {status})); return unMomento(); }});
  return p;
};

async function abrir(vence = HORA) {
  [pedidos, guardado] = [[], JSON.stringify({token: 'llave 1', renovar: 'renovar 1', vence: Date.now() + vence})];
  const $ = ponerDocumento();
  capa = {marcas: [], addTo() { return this; }, clearLayers() { this.marcas = []; }, getLayers() { return this.marcas; }, getBounds() {}};
  mapa = {setView(centro, zoom) { this.vista = [...centro, zoom].join(); return this; }, fitBounds() { this.vista = 'los reportes'; }, invalidateSize() {}};
  globalThis.L = {...cualquiera(), map: () => mapa, control: cualquiera(), tileLayer: cualquiera(), featureGroup: () => capa, divIcon: () => ({}),
    marker: () => ({on() { return this; }, addTo(c) { c.marcas.push(this); }})};
  await import('../demo/revision/revision.js?' + ++veces);
  $('revision').hidden = true;
  // En la demo la página no entra sola: «Actualizar» pide la lista igual que al abrirla.
  const pedir = async parte => { await unMomento(); return pedidos.findLast(p => p.ruta.includes(parte)); };
  const actualizar = () => { $('actualizar').onclick(); return pedir('reportes_para_revisar'); };
  const pantalla = () => ({ingreso: !$('acceso').hidden, panel: !$('revision').hidden, filtros: $('filtros').textContent, lista: $('lista').textContent,
    estado: $('estado').textContent, error: $('error').textContent, marcas: capa.marcas.length});
  const tarjeta = i => $('lista').children[i];
  return {$, pedir, actualizar, pantalla, tarjeta};
}
const SALIDA = {ingreso: true, panel: false, filtros: '', lista: '', estado: '', error: '', marcas: 0};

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
    assert.deepEqual([pantalla(), guardado, mapa.vista, $('entrar').vaciado], [SALIDA, null, '-25.3,-57.5,7', true]);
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
