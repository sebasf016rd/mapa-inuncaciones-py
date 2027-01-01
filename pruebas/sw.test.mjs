// cloudflare/sw.js, el mismo archivo que se publica, con la red y las cachés inventadas: no usa el navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

const fuente = readFileSync(new URL('../cloudflare/sw.js', import.meta.url), 'utf8');
const registro = readFileSync(new URL('../cloudflare/sw-registro.js', import.meta.url), 'utf8');
const sha256 = texto => createHash('sha256').update(texto).digest('hex');

test('el teléfono busca actualizaciones al volver sin recargar una página en uso', async () => {
  for (const [control, ahorro, tocar] of [[false, false, false], [true, false, false], [true, true, false],
    [true, false, true], [false, true, false]]) {
    const eventos = {}, acciones = [];
    const addEventListener = (evento, fn) => { eventos[evento] = fn; };
    const reg = {async update() { acciones.push('actualizar'); }};
    const sw = {controller: control ? {} : null, addEventListener,
      async register() { acciones.push('registrar'); return reg; },
      async getRegistration() { acciones.push('consultar'); return reg; }};
    const boton = {hidden:true};
    const document = {hidden: false, addEventListener, getElementById: () => boton};
    vm.runInNewContext(registro, {navigator: {serviceWorker: sw}, ahorrarDatos: ahorro,
      addEventListener, document, location: {reload: () => acciones.push('recargar')}});
    if (ahorro && !control) {
      assert.equal(eventos.load, undefined);
      continue;
    }
    await eventos.load();
    assert.deepEqual(acciones, control ? ['consultar', 'actualizar'] : ['registrar']);
    if (control) {
      document.hidden = true;
      await eventos.visibilitychange();
      assert.equal(acciones.length, 2);
      document.hidden = false;
      await eventos.online();
      assert.equal(acciones.at(-1), 'actualizar');
      assert.deepEqual(acciones.slice(2), ['consultar', 'actualizar']);
    }
    if (tocar) eventos.pointerdown();
    eventos.controllerchange();
    eventos.controllerchange();
    assert.equal(acciones.filter(a => a === 'recargar').length, control && !tocar ? 1 : 0);
    assert.equal(boton.hidden, !control || !tocar);
    if (!boton.hidden) {
      boton.onclick();
      assert.equal(acciones.at(-1), 'recargar');
    }
  }
});

// Lo que arma preparar.py: los archivos, cada página con su marca, y sw.js con la lista y los hashes.
function publicar(version, textos, comentario = '') {
  const archivos = Object.fromEntries(Object.entries(textos).map(([ruta, t]) => [ruta, ruta.endsWith('/') ? `${t}<!-- mapa-${version} ${ruta} -->\n` : t]));
  const hashes = Object.fromEntries(Object.entries(archivos).map(([ruta, t]) => [ruta, sha256(t)]));
  return {archivos, codigo: fuente.replace('__VERSION__', version).replace('__ARCHIVOS__', JSON.stringify(Object.keys(archivos)))
    .replace('__HASHES__', JSON.stringify(hashes)) + comentario};
}

function navegador() {
  const guardadas = new Map(), pedidos = [], ventanas = [], activaciones = [];
  const abrirCache = nombre => {
    if (!guardadas.has(nombre)) guardadas.set(nombre, new Map());
    const cache = guardadas.get(nombre);
    return {
      match: async ruta => cache.has(ruta) ? new Response(cache.get(ruta)) : undefined,
      delete: async ruta => cache.delete(ruta),
      put: async (ruta, r) => { cache.set(ruta, await r.text()); }
    };
  };
  const caches = {open: async n => abrirCache(n), has: async n => guardadas.has(n), keys: async () => [...guardadas.keys()], delete: async n => guardadas.delete(n)};
  let activo = null, dejar = false, reloj = Date.parse('2026-12-23T12:00:00Z'), red = () => { throw new TypeError('sin conexión'); };
  const avisar = async (eventos, tipo, datos = {}) => {
    let espera;
    eventos[tipo]({...datos, waitUntil: p => { espera = p; }, respondWith: p => { espera = p; }});
    return espera;
  };
  return {
    guardadas, pedidos, ventanas, activaciones,
    conectar(nueva) { red = nueva; },
    pasar(horas) { reloj += horas * 3600000; },
    get activa() { return !!activo; },
    // Las cachés con una versión: sin la que lleva la cuenta de los intentos fallidos.
    get versiones() { return [...guardadas.keys()].filter(c => c !== 'mapa-fallas'); },
    // Como el navegador: la versión nueva reemplaza a la activa solo si se instala entera, y darse de baja espera a que termine.
    async actualizar({codigo}) {
      const eventos = {};
      vm.runInNewContext(codigo, {
        self: {clients: {matchAll: async () => ventanas.map(id => ({id, url: 'https://mapa.test/'}))},
          skipWaiting: async () => activaciones.push('activar'), addEventListener: (tipo, f) => { eventos[tipo] = f; }, registration: {unregister: async () => dejar = true}},
        location: {origin: 'https://mapa.test'}, Date: {now: () => reloj}, caches, crypto: webcrypto, Response, URL,
        fetch: async (ruta, opciones) => { pedidos.push([ruta, opciones?.cache]); return red(ruta, opciones?.cache); }
      });
      try { await avisar(eventos, 'install'); } catch {
        if (dejar) activo = null;
        dejar = false;
        return false;
      }
      await avisar(eventos, 'activate');
      activo = eventos;
      return true;
    },
    async abrir(ruta, clientId = "", modo = "navigate") {
      const r = await avisar(activo, 'fetch', {clientId, request: {method: 'GET', mode: modo, referrer: '', url: 'https://mapa.test' + ruta}});
      return r?.text();
    }
  };
}
const servir = ({archivos}, cambios = {}) => (ruta, cache) => {
  const cambio = typeof cambios[ruta] === 'function' ? cambios[ruta](cache) : cambios[ruta];
  return cambio instanceof Response ? cambio : new Response(cambio ?? archivos[ruta]);
};
const caida = () => new Response('', {status: 503});
const sinRed = () => { throw new TypeError('sin conexión'); };

const V1 = publicar('uno', {'/': 'portada 1', '/zonas.js': 'zonas 1', '/igual.css': 'estilo'});
const V2 = publicar('dos', {'/': 'portada 2', '/zonas.js': 'zonas 2', '/igual.css': 'estilo'});
async function conV1() {
  const n = navegador();
  n.conectar(servir(V1));
  assert.equal(await n.actualizar(V1), true);
  n.pedidos.length = 0;
  return n;
}

test('una versión mezclada no se instala y la anterior sigue abriendo sin conexión', async () => {
  const n = await conV1();
  n.conectar(servir(V2, {'/zonas.js': 'zonas 1'}));
  assert.equal(await n.actualizar(V2), false);
  // Se pidió dos veces, la segunda sin cachés.
  assert.deepEqual(n.pedidos.filter(([ruta]) => ruta === '/zonas.js').map(([, cache]) => cache), ['no-cache', 'reload']);
  n.conectar(sinRed);
  assert.deepEqual(n.versiones, ['mapa-uno']);
  assert.deepEqual([await n.abrir('/'), await n.abrir('/zonas.js')], [V1.archivos['/'], 'zonas 1']);
  // El intento siguiente, ya con los archivos correctos, la instala.
  n.conectar(servir(V2));
  assert.equal(await n.actualizar(V2), true);
  n.conectar(sinRed);
  assert.deepEqual([...n.guardadas.keys()], ['mapa-dos']);
  assert.deepEqual([await n.abrir('/'), await n.abrir('/zonas.js')], [V2.archivos['/'], 'zonas 2']);
});

test('la primera vez tampoco se guarda una mezcla, y una copia vieja que aparece una sola vez no impide instalar', async () => {
  const n = navegador();
  n.conectar(servir(V2, {'/zonas.js': 'zonas 1'}));
  assert.equal(await n.actualizar(V2), false);
  assert.deepEqual(n.versiones, []);
  n.conectar(servir(V2, {'/zonas.js': cache => cache === 'reload' ? 'zonas 2' : 'zonas 1'}));
  assert.equal(await n.actualizar(V2), true);
  assert.equal(await n.abrir('/zonas.js'), 'zonas 2');
});

test('una actualización que falla no borra la versión activa, cambie o no el identificador', async () => {
  // Solo cambió sw.js: el identificador y la caché son los mismos. Con todo guardado no hace falta pedir nada.
  const soloCodigo = {...V1, codigo: V1.codigo + '\n// otro sw.js\n'};
  let n = await conV1();
  n.conectar(sinRed);
  assert.equal(await n.actualizar(soloCodigo), true);
  assert.equal(n.pedidos.length, 0);
  // Le falta un archivo y no se puede bajar: lo demás queda. Después se completa.
  n = await conV1();
  n.guardadas.get('mapa-uno').delete('/zonas.js');
  n.conectar(servir(V1, {'/zonas.js': caida}));
  assert.equal(await n.actualizar(soloCodigo), false);
  assert.equal(await n.abrir('/'), V1.archivos['/']);
  n.conectar(servir(V1));
  assert.equal(await n.actualizar(soloCodigo), true);
  assert.deepEqual(n.pedidos.map(([ruta]) => ruta), ['/zonas.js', '/zonas.js']);
  n.conectar(sinRed);
  assert.equal(await n.abrir('/zonas.js'), 'zonas 1');
  // Cambió la versión.
  n = await conV1();
  n.conectar(servir(V2, {'/zonas.js': caida}));
  assert.equal(await n.actualizar(V2), false);
  n.conectar(sinRed);
  assert.deepEqual([[...n.guardadas.keys()], await n.abrir('/')], [['mapa-uno'], V1.archivos['/']]);
});

test('lo que no cambió se copia de la versión anterior, salvo que esa copia esté alterada', async () => {
  let n = await conV1();
  n.conectar(servir(V2));
  assert.equal(await n.actualizar(V2), true);
  assert.deepEqual(n.pedidos.map(([ruta]) => ruta).sort(), ['/', '/zonas.js']);
  n = await conV1();
  n.guardadas.get('mapa-uno').set('/igual.css', 'alterado');
  n.conectar(servir(V2));
  assert.equal(await n.actualizar(V2), true);
  assert.equal(await n.abrir('/igual.css'), 'estilo');
});

test('un script agregado en el camino no deja a nadie con la versión vieja', async () => {
  const agregar = v => v.archivos['/'].replace('portada', '<script src="https://antivirus.test/"></script>portada');
  let n = await conV1();
  n.conectar(servir(V2, {'/': agregar(V2)}));
  assert.equal(await n.actualizar(V2), true);
  assert.match(await n.abrir('/'), /portada 2/);
  // La página de otra versión, con o sin ese script, no se acepta. Y en un archivo que no es una página no se tolera ningún cambio.
  for (const cambios of [{'/': V1.archivos['/']}, {'/': agregar(V1)}, {'/zonas.js': 'zonas 2 /* <!-- mapa-dos /zonas.js --> */'}]) {
    n = await conV1();
    n.conectar(servir(V2, cambios));
    assert.equal(await n.actualizar(V2), false, JSON.stringify(cambios));
  }
});

test('una página de esta misma versión no se guarda en el lugar de otra', async () => {
  const V = publicar('tres', {'/': 'portada 3', '/acerca/': 'acerca 3', '/contacto/': 'contacto 3'}), acerca = V.archivos['/acerca/'];
  for (const otra of [acerca, acerca.replace('acerca', '<script src="https://antivirus.test/"></script>acerca'), V.archivos['/']]) {
    const n = await conV1();
    n.conectar(servir(V, {'/contacto/': otra}));
    assert.equal(await n.actualizar(V), false, otra);
    n.conectar(servir(V));
    assert.equal(await n.actualizar(V), true);
    assert.equal(await n.abrir('/contacto/'), V.archivos['/contacto/']);
  }
});

test('si algo cambia siempre el mismo archivo en el camino, después de un día se deja de usar la copia vieja', async () => {
  const cambiado = servir(V2, {'/zonas.js': 'zonas 2 /* un filtro */'});
  const n = await conV1();
  n.conectar(cambiado);
  // Muchos intentos el mismo día no alcanzan: puede ser una publicación que todavía no llegó a todos lados.
  for (let i = 0; i < 5; i++) {
    assert.equal(await n.actualizar(V2), false);
    assert.equal(n.activa, true, String(i));
    n.pasar(4);
  }
  n.pasar(4);
  assert.equal(await n.actualizar(V2), false);
  assert.equal(n.activa, false);
  // Otra pestaña aún controlada puede reactivar el registro anterior. No debe quedar una portada vieja para servir.
  assert.deepEqual(n.versiones, []);
  assert.equal(await n.actualizar(V2), false);
  assert.deepEqual(n.versiones, []);
  // Si deja de pasar, se instala y la cuenta empieza de nuevo.
  n.conectar(servir(V2));
  assert.equal(await n.actualizar(V2), true);
  assert.deepEqual([...n.guardadas.keys()], ['mapa-dos']);
  const V3 = publicar('tres', {'/': 'portada 3', '/zonas.js': 'zonas 3'});
  n.conectar(servir(V3, {'/zonas.js': 'zonas 3 /* un filtro */'}));
  assert.equal(await n.actualizar(V3), false);
  assert.equal(n.activa, true);
});

test('dos intentos separados por días, o sin conexión, no alcanzan para dejar la copia', async () => {
  const n = await conV1();
  n.conectar(servir(V2, {'/zonas.js': 'zonas 1'}));
  assert.equal(await n.actualizar(V2), false);
  n.pasar(100);
  assert.equal(await n.actualizar(V2), false);
  assert.equal(n.activa, true);
  for (const red of [sinRed, servir(V2, {'/zonas.js': caida}), servir(V2, {'/': caida, '/zonas.js': caida})]) for (let i = 0; i < 4; i++) {
    n.conectar(red);
    n.pasar(30);
    assert.equal(await n.actualizar(V2), false);
    assert.equal(n.activa, true);
  }
  n.conectar(sinRed);
  assert.equal(await n.abrir('/'), V1.archivos['/']);
});

test('una versión completa se activa sin la ayuda de la portada anterior y respeta cada pestaña', async () => {
  const n = await conV1();
  n.ventanas.push('vieja');
  n.activaciones.length = 0;
  n.conectar(servir(V2, {'/zonas.js': caida}));
  assert.equal(await n.actualizar(V2), false);
  assert.equal(n.activaciones.length, 0);
  n.conectar(servir(V2));
  assert.equal(await n.actualizar(V2), true);
  assert.equal(n.activaciones.length, 1);
  n.conectar(sinRed);
  assert.equal(await n.abrir('/', 'vieja'), V2.archivos['/']);
  assert.equal(await n.abrir('/zonas.js', 'vieja', 'cors'), 'zonas 1');
  assert.equal(await n.abrir('/zonas.js', 'nueva', 'cors'), 'zonas 2');
  n.ventanas.push('nueva');
  const v3 = publicar('tres', {'/': 'portada 3', '/zonas.js': 'zonas 3'});
  n.conectar(servir(v3));
  assert.equal(await n.actualizar(v3), true);
  assert.equal(await n.abrir('/zonas.js', 'vieja', 'cors'), 'zonas 1');
  assert.equal(await n.abrir('/zonas.js', 'nueva', 'cors'), 'zonas 2');
  assert.equal(await n.abrir('/zonas.js', 'otra', 'cors'), 'zonas 3');
  n.ventanas.length = 0;
  assert.equal(await n.actualizar(v3), true);
  assert.deepEqual(n.versiones, ['mapa-tres']);
});
