import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  ATRIBUCION_ESRI,
  ESPERA_REINTENTO_MOSAICO_MS,
  URL_DETALLE,
  URL_ETIQUETAS,
  URL_IMAGERY,
  VACIO,
  ZOOM_NATIVO_DETALLE,
  ZOOM_NATIVO_ETIQUETAS,
  ZOOM_NATIVO_IMAGERY,
  conectar,
  crearMaquinaSatelite,
  cubiertoPorMosaico,
  esConexionLenta,
  limitesMosaico,
  recorteMosaico,
  validarMetadatos,
  vistaIntersecta
} from '../demo/satelite.js';

const BYTES_OK = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const BYTES_MAL = new Uint8Array([9, 9, 9, 9]);
const HASH_OK = createHash('sha256').update(BYTES_OK).digest('hex');
const META_VALIDA = { z: 13, x: 2821, y: 4739, ancho: 8, alto: 7, sha256: HASH_OK, fecha: '2026-09-16' };

const ENC_BOUNDS = { sur: -27.36, oeste: -55.90, norte: -27.30, este: -55.82 };
const ASU_BOUNDS = { sur: -25.35, oeste: -57.70, norte: -25.22, este: -57.55 };

function crearEmisor() {
  const listeners = new Map();
  return {
    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
      return this;
    },
    once(ev, fn) {
      const wrap = (...a) => { this.off(ev, wrap); fn(...a); };
      wrap.fn = fn;
      return this.on(ev, wrap);
    },
    off(ev, fn) {
      // Replica L.Evented.off en Leaflet 1.9.4: quita también listeners de once() y evita que corran durante fire().
      const l = listeners.get(ev);
      for (const x of [...(l || [])]) if (x === fn || x.fn === fn) l.delete(x);
      return this;
    },
    fire(ev, data) {
      const l = listeners.get(ev);
      for (const fn of [...(l || [])]) if (l.has(fn)) fn(data);
    },
    contarListeners(ev) {
      return listeners.get(ev)?.size || 0;
    }
  };
}

function crearEntornoLeaflet({ zoom = 13, bounds = ENC_BOUNDS } = {}) {
  let zActual = zoom;
  let bActual = bounds;
  const capasMapa = new Set();
  const emisorMapa = crearEmisor();

  const map = {
    ...emisorMapa,
    getZoom: () => zActual,
    getBounds: () => ({
      getSouth: () => bActual.sur,
      getWest: () => bActual.oeste,
      getNorth: () => bActual.norte,
      getEast: () => bActual.este
    }),
    setViewState(z, b) {
      zActual = z;
      bActual = b;
    },
    addLayer(l) {
      capasMapa.add(l);
      l.fire?.('add');
    },
    removeLayer(l) {
      capasMapa.delete(l);
      l.fire?.('remove');
    },
    hasLayer: l => capasMapa.has(l)
  };

  const capasGrupo = new Set();
  const ordenAltas = [];
  const emisorGrupo = crearEmisor();
  const grupo = {
    ...emisorGrupo,
    addLayer(l) {
      capasGrupo.add(l);
      ordenAltas.push(l);
    },
    removeLayer(l) {
      if (!l || typeof l !== 'object') throw new TypeError("Cannot use 'in' operator to search for '_leaflet_id' in " + l);
      capasGrupo.delete(l);
    },
    hasLayer(l) {
      // Replica L.LayerGroup.hasLayer en Leaflet 1.9.4, que lanza TypeError si recibe null/undefined.
      if (!l || typeof l !== 'object') throw new TypeError("Cannot use 'in' operator to search for '_leaflet_id' in " + l);
      return capasGrupo.has(l);
    },
    clearLayers() {
      capasGrupo.clear();
    },
    capas: () => [...capasGrupo],
    ordenAltas: () => [...ordenAltas]
  };

  class BaseLayer {
    constructor(url, options) {
      Object.assign(this, crearEmisor());
      this.redraws = 0;
      this._tiles = {};
      if (typeof url === 'string') {
        this._url = url;
        this.options = options || {};
      } else {
        this._url = null;
        this.options = url || {};
      }
    }
    _removeTile(clave) {
      delete this._tiles[clave];
    }
    redraw() {
      this.redraws++;
      return this;
    }
    getTileUrl(coords) {
      return this._url
        .replace('{z}', coords.z)
        .replace('{y}', coords.y)
        .replace('{x}', coords.x);
    }
  }

  function extender(Super) {
    return function extend(proto) {
      return class Sub extends Super {
        constructor(...args) {
          super(...args);
          Object.assign(this, proto);
        }
      };
    };
  }
  const GridLayer = class extends BaseLayer {};
  GridLayer.extend = extender(GridLayer);
  const TileLayer = class extends BaseLayer {};
  TileLayer.extend = extender(TileLayer);

  const leaflet = {
    GridLayer,
    TileLayer,
    tileLayer: (url, opts) => new TileLayer(url, opts),
    latLngBounds: (sw, ne) => ({ sw, ne })
  };

  return { map, grupo, leaflet };
}

function crearCacheFalsa({ delayOpenMs = 0, delayKeysMs = 0, inicial = {} } = {}) {
  const store = new Map(Object.entries(inicial));
  const stats = { matches: 0, puts: 0, deletes: 0 };
  const cacheObj = {
    async keys() {
      if (delayKeysMs) await new Promise(r => setTimeout(r, delayKeysMs));
      return [...store.keys()].map(url => ({ url }));
    },
    async match(key) {
      stats.matches++;
      const bytes = store.get(key);
      if (!bytes) return undefined;
      return new Response(bytes, { headers: { 'Content-Type': 'image/webp' } });
    },
    async put(key, resp) {
      stats.puts++;
      store.set(key, new Uint8Array(await resp.arrayBuffer()));
    },
    async delete(req) {
      stats.deletes++;
      store.delete(typeof req === 'string' ? req : req.url);
    }
  };
  const caches = {
    async open() {
      if (delayOpenMs) await new Promise(r => setTimeout(r, delayOpenMs));
      return cacheObj;
    }
  };
  return { caches, store, stats };
}

async function conGlobales({ fetchImpl, cachesObj, bitmapOk = true }, fn) {
  const orig = {
    fetch: globalThis.fetch,
    caches: globalThis.caches,
    createImageBitmap: globalThis.createImageBitmap,
    location: globalThis.location
  };
  globalThis.fetch = fetchImpl;
  globalThis.caches = cachesObj;
  globalThis.location = { href: 'https://mapainundacionespy.org/' };
  globalThis.createImageBitmap = bitmapOk
    ? async () => ({ width: 8 * 256, height: 7 * 256, close() {} })
    : undefined;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig.fetch;
    globalThis.caches = orig.caches;
    globalThis.createImageBitmap = orig.createImageBitmap;
    globalThis.location = orig.location;
  }
}

test('validarMetadatos acepta registros válidos y rechaza hashes o límites inválidos', () => {
  const ok = validarMetadatos(META_VALIDA);
  assert.deepEqual(ok, { ...META_VALIDA, anio: '2026' });
  assert.equal(validarMetadatos(null), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, sha256: 'corto' }), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, sha256: 'A'.repeat(64) }), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, ancho: 0 }), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, x: 2 ** 13 }), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, z: 23 }), null);
  assert.equal(validarMetadatos({ ...META_VALIDA, fecha: 'invalida' }).anio, '');
});

test('recorteMosaico y cubiertoPorMosaico cubren solo z13 dentro del rectángulo y validan dimensiones', () => {
  const meta = validarMetadatos(META_VALIDA);
  assert.deepEqual(recorteMosaico(meta, 13, 2821, 4739), { sx: 0, sy: 0 });
  assert.deepEqual(recorteMosaico(meta, 13, 2828, 4745), { sx: 7 * 256, sy: 6 * 256 });
  assert.equal(cubiertoPorMosaico(meta, 13, 2824, 4743), true);

  assert.equal(recorteMosaico(meta, 13, 2820, 4743), null);
  assert.equal(recorteMosaico(meta, 13, 2829, 4743), null);
  assert.equal(recorteMosaico(meta, 13, 2824, 4746), null);
  assert.equal(cubiertoPorMosaico(meta, 12, 1412, 2371), false);
  assert.equal(cubiertoPorMosaico(meta, 14, 5648, 9486), false);

  const chico = { ...meta, imagen: { width: 512, height: 512 } };
  assert.deepEqual(recorteMosaico(chico, 13, 2822, 4740), { sx: 256, sy: 256 });
  assert.equal(recorteMosaico(chico, 13, 2823, 4739), null);
});

test('limitesMosaico, vistaIntersecta y esConexionLenta evalúan cobertura y red', () => {
  const lim = limitesMosaico(META_VALIDA);
  assert.ok(lim.sur < -27.43 && lim.norte > -27.20);
  assert.ok(lim.oeste < -55.99 && lim.este > -55.70);
  assert.equal(vistaIntersecta(ENC_BOUNDS, lim), true);
  assert.equal(vistaIntersecta(ASU_BOUNDS, lim), false);

  assert.equal(esConexionLenta({ saveData: true }), true);
  assert.equal(esConexionLenta({ effectiveType: '3g', downlink: 10 }), true);
  assert.equal(esConexionLenta({ effectiveType: '4g', downlink: 1.65 }), true);
  assert.equal(esConexionLenta({ effectiveType: '4g', downlink: 10 }), false);
  assert.equal(esConexionLenta(null), false);
});

test('crearMaquinaSatelite serializa mosaico -> imagery -> etiquetas e ignora turnos vencidos', () => {
  const eventos = [];
  const m = crearMaquinaSatelite({
    esperarMosaico: id => eventos.push(['esperar', id]),
    mostrarImagery: id => eventos.push(['imagery', id]),
    mostrarEtiquetas: id => eventos.push(['etiquetas', id]),
    limpiar: () => eventos.push(['limpiar'])
  });

  const t1 = m.activar(true);
  assert.equal(m.estado(), 'esperando_mosaico');
  assert.equal(m.imageryCargada(t1), false);
  assert.equal(m.desactivar(), true);
  assert.equal(m.mosaicoResuelto(t1), false);

  const t2 = m.activar(true);
  assert.equal(m.mosaicoResuelto(t2), true);
  assert.equal(m.estado(), 'cargando_imagery');
  assert.equal(m.imageryCargada(t2), true);
  assert.equal(m.estado(), 'completo');

  assert.deepEqual(eventos, [
    ['esperar', t1],
    ['limpiar'],
    ['esperar', t2],
    ['imagery', t2],
    ['etiquetas', t2]
  ]);
});

test('constantes de zoom, créditos y GIF vacío cumplen requisitos de cobertura y licencia', () => {
  assert.equal(ZOOM_NATIVO_IMAGERY, 17);
  assert.equal(ZOOM_NATIVO_DETALLE, 19);
  assert.equal(ZOOM_NATIVO_ETIQUETAS, 18);
  assert.equal(ESPERA_REINTENTO_MOSAICO_MS, 60000);
  assert.match(URL_DETALLE, /\?blankTile=false$/);
  assert.match(ATRIBUCION_ESRI, /Vantor/);
  assert.notEqual(VACIO, 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=');
});

test('las teselas vacías y las cargas tardías no pueden retirar el mapa de calles', () => {
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 6, bounds: ASU_BOUNDS });
  const calles = {};
  conectar(map, grupo, { base: 'satelite/', respaldo: calles, leaflet });
  map.addLayer(calles);
  map.addLayer(grupo);
  const esri = grupo.capas().find(c => c._url === URL_IMAGERY);
  const imagen = { tile: { src: 'tesela.jpg' } };
  esri.fire('tileload', { tile: { src: VACIO } });
  esri.fire('tileload', { tile: { tagName: 'DIV' } });
  assert.ok(map.hasLayer(calles));
  map.removeLayer(grupo);
  esri.fire('tileload', imagen);
  assert.ok(map.hasLayer(calles));
  map.addLayer(grupo);
  esri.fire('tileload', imagen);
  assert.ok(!map.hasLayer(calles));
  map.removeLayer(grupo);
});

test('conectar no deja mapa en blanco tras alternar Encarnación -> Mapa -> Asunción -> Encarnación', async () => {
  let soltarImg;
  const imgPendiente = new Promise(r => { soltarImg = r; });
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      await imgPendiente;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 500 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 20));
    map.removeLayer(grupo);
    map.setViewState(13, ASU_BOUNDS);
    map.addLayer(grupo);
    soltarImg();
    await new Promise(r => setTimeout(r, 30));
    const capaEsri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.ok(capaEsri, 'Esri debe estar activa en Asunción');
    map.setViewState(13, ENC_BOUNDS);
    map.fire('moveend');
    const tieneVista = grupo.capas().some(c => !c._url);
    const tileUrl = capaEsri.getTileUrl({ z: 13, x: 2824, y: 4743 });
    if (tileUrl === VACIO) assert.equal(tieneVista, true);
    else assert.match(tileUrl, /World_Imagery/);
  });
});

test('conectar reintenta una vez con cache:reload tras hash distinto y no queda bloqueado si persiste', async () => {
  let intentosImg = 0;
  const opcionesImg = [];
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url, opts) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      intentosImg++;
      opcionesImg.push(opts?.cache || 'default');
      return new Response(intentosImg === 1 ? BYTES_MAL : BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 5000 });
    map.addLayer(grupo);
    for (let i = 0; i < 300 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(intentosImg, 2);
    assert.deepEqual(opcionesImg, ['default', 'reload']);
    const capaVista = grupo.capas().find(c => !c._url);
    const capaEsri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.ok(capaVista, 'Debe recuperar la vista tras el reload');
    assert.match(capaVista.options.attribution, /Contains modified Copernicus Sentinel data 2026/);
    assert.equal(capaVista.options.minZoom, 10);
    assert.equal(capaEsri.getTileUrl({ z: 13, x: 2824, y: 4743 }), VACIO);
    assert.equal(capaEsri.options.updateWhenIdle, undefined);
    const detalle = grupo.capas().filter(c => c._url === URL_DETALLE);
    assert.deepEqual(detalle.map(c => [c.options.minZoom, c.options.maxNativeZoom]), [[18, 18], [19, 19]],
      'Debe montar z18 y z19 por separado para que z18 se vea donde falta z19');
    assert.equal(grupo.capas().some(c => c._url === URL_ETIQUETAS), false);
    capaEsri.fire('load');
    const capaEtiquetas = grupo.capas().find(c => c._url === URL_ETIQUETAS);
    assert.ok(capaEtiquetas, 'Etiquetas deben montarse tras load de Esri');
    assert.equal(capaEtiquetas.options.maxNativeZoom, 18);
    assert.equal(capaEtiquetas.options.updateWhenIdle, undefined);
  });
});

test('conectar usa copia guardada con ahorro de datos aunque CacheStorage demore 120 ms', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches, stats } = crearCacheFalsa({ delayOpenMs: 120, inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, {
      base: 'satelite/', ahorrarDatos: true, leaflet, esperaCacheMs: 30, esperaMosaicoMs: 400
    });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 220));
    assert.equal(pedidosWebp, 0, 'Con ahorro de datos no debe bajar la imagen de red');
    assert.ok(stats.matches >= 1, 'Debe consultar la caché lenta y recuperar la imagen guardada');
    assert.ok(grupo.capas().some(c => !c._url), 'Debe mostrar la vista local recuperada');
  });
});

test('conectar no descarga la vista en z6 y la carga al entrar a Encarnación en z11', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 6, bounds: ENC_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 300 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 40));
    assert.equal(pedidosWebp, 0, 'En z6 no debe descargar los 354 KiB de Encarnación');
    assert.equal(grupo.capas().some(c => !c._url), false, 'En z6 no debe agregar capaVista ni su crédito');

    map.setViewState(11, ENC_BOUNDS);
    map.fire('moveend');
    await new Promise(r => setTimeout(r, 60));
    assert.equal(pedidosWebp, 1);
    assert.equal(grupo.capas().some(c => !c._url), true);

    map.setViewState(11, ASU_BOUNDS);
    map.fire('moveend');
    assert.equal(grupo.capas().some(c => !c._url), false);
  });
});

test('llegada tardía del mosaico en z13 no produce parches en Esri durante esa vista', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches } = crearCacheFalsa({ delayOpenMs: 80, inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      return new Response('', { status: 500 });
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaCacheMs: 15, esperaMosaicoMs: 25 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 40));
    const capaEsri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.ok(capaEsri);
    await new Promise(r => setTimeout(r, 90));
    assert.match(capaEsri.getTileUrl({ z: 13, x: 2824, y: 4743 }), /World_Imagery/);
    map.removeLayer(grupo);
    map.addLayer(grupo);
    assert.equal(capaEsri.getTileUrl({ z: 13, x: 2824, y: 4743 }), VACIO);
  });
});

test('la copia que llega tarde en z13 reemplaza las calles si Esri sigue sin imágenes', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches } = crearCacheFalsa({ inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet();
  const calles = {};
  await conGlobales({
    cachesObj: caches,
    fetchImpl: async () => new Response(JSON.stringify(META_VALIDA))
  }, async () => {
    const sat = conectar(map, grupo, { base: 'satelite/', respaldo: calles, leaflet, esperaMosaicoMs: 0 });
    map.addLayer(calles);
    map.addLayer(grupo);
    const esri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.ok(esri);
    assert.ok(await sat.precargar());
    const vista = grupo.capas().find(c => !c._url);
    assert.ok(vista, 'Una vista local tardía debe aparecer si no hay otra imagen');
    assert.equal(esri.redraws, 1);
    assert.equal(esri.getTileUrl({ z: 13, x: 2824, y: 4743 }), VACIO);
    assert.ok(map.hasLayer(calles));
    vista.fire('tileload', { tile: { tagName: 'CANVAS' } });
    assert.ok(!map.hasLayer(calles));
    map.removeLayer(grupo);
  });
});

for (const [etapa, demora] of [['sin respuesta', 5], ['con el cuerpo demorado', 80]]) {
  test(`al elegir Satélite en z13 no se espera una precarga ${etapa}`, async () => {
    const { map, grupo, leaflet } = crearEntornoLeaflet();
    let reloj = 1000, iniciar, senal;
    const enRed = new Promise(ok => { iniciar = ok; });
    const pendiente = () => {
      iniciar();
      return new Promise((_, mal) => senal.addEventListener('abort', () => mal(new Error('Abortado'))));
    };
    await conGlobales({
      cachesObj: crearCacheFalsa().caches,
      fetchImpl: async (url, { signal } = {}) => {
        if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
        senal = signal;
        return etapa === 'sin respuesta' ? pendiente() : { ok: true, blob: pendiente };
      }
    }, async () => {
      const sat = conectar(map, grupo, { base: 'satelite/', leaflet, ahora: () => reloj });
      const precarga = sat.precargar();
      await enRed;
      reloj += demora;
      map.addLayer(grupo);
      assert.ok(grupo.capas().some(c => c._url === URL_IMAGERY), 'Esri debe empezar al elegir Satélite');
      assert.ok(senal.aborted);
      assert.equal(await precarga, null);
      map.removeLayer(grupo);
    });
  });
}

test('si acaba de llegar la respuesta de la precarga se aprovecha el cuerpo rápido', async () => {
  const { map, grupo, leaflet } = crearEntornoLeaflet();
  let reloj = 1000, iniciar, terminar;
  const recibiendo = new Promise(ok => { iniciar = ok; });
  const cuerpo = new Promise(ok => { terminar = ok; });
  await conGlobales({
    cachesObj: crearCacheFalsa().caches,
    fetchImpl: async url => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      reloj += 100;
      return { ok: true, blob() { iniciar(); return cuerpo; } };
    }
  }, async () => {
    const sat = conectar(map, grupo, { base: 'satelite/', leaflet, ahora: () => reloj });
    const precarga = sat.precargar();
    await recibiendo;
    map.addLayer(grupo);
    assert.equal(sat.estado(), 'esperando_mosaico');
    terminar(new Blob([BYTES_OK]));
    assert.ok(await precarga);
    assert.ok(grupo.capas().some(c => !c._url));
    map.removeLayer(grupo);
  });
});

test('al vencer esperaMosaicoMs en z13 cancela la descarga lenta por red para no competir con Esri', async () => {
  let senalWebp = null;
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url, opts) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      senalWebp = opts?.signal || null;
      return new Promise((_, mal) => {
        opts?.signal?.addEventListener('abort', () => mal(new DOMException('Abortado', 'AbortError')));
      });
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 30 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 80));
    assert.ok(senalWebp, 'La descarga WebP debe recibir AbortSignal');
    assert.equal(senalWebp.aborted, true, 'La descarga lenta debe abortarse al vencer esperaMosaicoMs');
    const capaEsri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.ok(capaEsri);
    assert.match(capaEsri.getTileUrl({ z: 13, x: 2824, y: 4743 }), /World_Imagery/);
  });
});

test('al volver en z13 recupera la vista local sin depender de Esri ni descargarla otra vez', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 300 });
    map.addLayer(grupo);
    for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    const vista = grupo.capas().find(c => !c._url);
    const capaEsri = grupo.capas().find(c => c._url === URL_IMAGERY);
    assert.equal(capaEsri.getTileUrl({ z: 13, x: 2828, y: 4743 }), VACIO);
    assert.equal(capaEsri.redraws, 0);

    map.setViewState(13, { sur: -27.36, oeste: -55.66, norte: -27.30, este: -55.50 });
    map.fire('moveend');
    assert.equal(grupo.capas().some(c => !c._url), false);
    assert.equal(capaEsri.redraws, 1);
    assert.match(capaEsri.getTileUrl({ z: 13, x: 2828, y: 4743 }), /World_Imagery/);

    map.setViewState(13, { sur: -27.36, oeste: -55.72, norte: -27.30, este: -55.56 });
    map.fire('move');
    assert.ok(grupo.hasLayer(vista), 'Debe reaparecer la misma vista aunque Esri esté sin conexión');
    assert.equal(capaEsri.getTileUrl({ z: 13, x: 2828, y: 4743 }), VACIO);
    assert.match(capaEsri.getTileUrl({ z: 13, x: 2829, y: 4743 }), /World_Imagery/);
    map.fire('moveend');
    assert.ok(grupo.hasLayer(vista));
    assert.equal(pedidosWebp, 1);
    map.removeLayer(grupo);
    assert.equal(map.contarListeners('move'), 0);
    assert.equal(map.contarListeners('moveend'), 0);
  });
});

test('un error HTTP libera la espera de red y permite usar una copia local lenta en z13', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches, stats } = crearCacheFalsa({ delayOpenMs: 100, inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet();
  await conGlobales({
    cachesObj: caches,
    fetchImpl: async url => url.endsWith('satelite.json')
      ? new Response(JSON.stringify(META_VALIDA))
      : new Response(null, { status: 503 })
  }, async () => {
    const sat = conectar(map, grupo, { base: 'satelite/', leaflet, esperaCacheMs: 5, esperaMosaicoMs: 500 });
    map.addLayer(grupo);
    assert.ok(await sat.precargar());
    assert.equal(stats.matches, 1);
    assert.ok(grupo.capas().some(c => !c._url), 'Debe verse la copia local al terminar la lectura');
    map.removeLayer(grupo);
  });
});

test('respuesta corrupta o interrumpida cae a la caché lenta y sin CacheStorage ahorro de datos no pide red', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches } = crearCacheFalsa({ delayOpenMs: 120, inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });
  let decodificaciones = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      return { ok: true, async blob() { throw new Error('stream cortado'); } };
    }
  }, async () => {
    const origBmp = globalThis.createImageBitmap;
    globalThis.createImageBitmap = async (...a) => { decodificaciones++; return origBmp(...a); };
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaCacheMs: 25, esperaMosaicoMs: 400 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 220));
    assert.equal(decodificaciones, 1);
    assert.equal(grupo.capas().some(c => !c._url), true, 'Debe recuperar la copia de caché tras error de lectura de red');
  });

  let pedidosMeta = 0;
  const ent2 = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });
  await conGlobales({
    cachesObj: undefined,
    fetchImpl: async () => { pedidosMeta++; return new Response(JSON.stringify(META_VALIDA)); }
  }, async () => {
    conectar(ent2.map, ent2.grupo, { base: 'satelite/', ahorrarDatos: true, leaflet: ent2.leaflet, esperaMosaicoMs: 300 });
    ent2.map.addLayer(ent2.grupo);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(pedidosMeta, 0, 'Sin CacheStorage y con ahorro de datos no debe pedir satelite.json');
  });
});

test('si el hash nunca coincide no vuelve a bajar la imagen al mover el mapa ni al precargar', async () => {
  let pedidosWebp = 0;
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 14, bounds: ENC_BOUNDS });
  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_MAL);
    }
  }, async () => {
    const satelite = conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet });
    map.addLayer(grupo);
    assert.equal(await satelite.precargar(), null);
    assert.equal(pedidosWebp, 2, 'Pedido normal y un solo reintento con cache:reload');
    for (let i = 0; i < 4; i++) {
      map.fire('moveend');
      assert.equal(await satelite.precargar(), null);
    }
    assert.equal(pedidosWebp, 2);
  });
});

test('al salir del mosaico en z14 quita las teselas vacías de z13 y conserva las demás', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });
  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => new Response(url.endsWith('satelite.json') ? JSON.stringify(META_VALIDA) : BYTES_OK)
  }, async () => {
    const satelite = conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet });
    await satelite.precargar();
    map.addLayer(grupo);
    const esri = grupo.capas().find(c => c._url === URL_IMAGERY);
    const tesela = (z, src) => ({ coords: { z }, el: { getAttribute: () => src } });
    esri._tiles = { vacia: tesela(13, VACIO), real: tesela(13, 'https://x/13'), actual: tesela(14, 'https://x/14') };
    map.setViewState(14, ASU_BOUNDS);
    map.fire('moveend');
    assert.deepEqual(Object.keys(esri._tiles), ['real', 'actual']);
    assert.equal(esri.redraws, 0);
  });
});

test('con ahorro de datos y copia en caché, al pasar de z6 a Encarnación en z11 monta capaVista sin pedir WebP por red', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches, stats } = crearCacheFalsa({ inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 6, bounds: ENC_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: true, leaflet, esperaMosaicoMs: 300 });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(pedidosWebp, 0);
    assert.equal(grupo.capas().some(c => !c._url), false);

    map.setViewState(11, ENC_BOUNDS);
    map.fire('moveend');
    for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(pedidosWebp, 0, 'Con ahorro de datos no debe descargar WebP por red');
    assert.ok(stats.matches >= 1, 'Debe consultar la copia en CacheStorage');
    assert.equal(grupo.capas().some(c => !c._url), true, 'Debe montar capaVista desde caché al entrar a z11');
  });
});

test('con ahorro de datos y copia en caché, activar directamente en z11 monta capaVista sin pedir WebP por red', async () => {
  const clave = `https://mapainundacionespy.org/satelite/satelite-13.webp?v=${HASH_OK}`;
  const { caches, stats } = crearCacheFalsa({ inicial: { [clave]: BYTES_OK } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 11, bounds: ENC_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: true, leaflet, esperaMosaicoMs: 300 });
    map.addLayer(grupo);
    for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(pedidosWebp, 0, 'Con ahorro de datos no debe descargar WebP por red');
    assert.ok(stats.matches >= 1, 'Debe consultar la copia en CacheStorage');
    assert.equal(grupo.capas().some(c => !c._url), true, 'Debe montar capaVista al activar en z11');
  });
});

test('HTTP 404 en satelite-13.webp aplica espera de reintento y recupera tras vencer el plazo', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 14, bounds: ENC_BOUNDS });
  let reloj = 1_000_000;
  let disponible = false;
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return disponible ? new Response(BYTES_OK) : new Response('', { status: 404 });
    }
  }, async () => {
    const satelite = conectar(map, grupo, {
      base: 'satelite/',
      ahorrarDatos: false,
      leaflet,
      esperaReintentoMs: 60000,
      ahora: () => reloj
    });
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 40));
    assert.equal(pedidosWebp, 1);
    assert.equal(grupo.capas().some(c => !c._url), false);

    for (let i = 0; i < 4; i++) {
      reloj += 10000;
      map.fire('moveend');
      assert.equal(await satelite.precargar(), null);
      await new Promise(r => setTimeout(r, 10));
    }
    assert.equal(pedidosWebp, 1, 'No debe repetir pedidos durante la espera de reintento');

    disponible = true;
    reloj += 30000;
    map.fire('moveend');
    for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(pedidosWebp, 2, 'Debe reintentar una vez vencido el plazo');
    assert.equal(grupo.capas().some(c => !c._url), true, 'Debe montar capaVista al recuperarse el servidor');
  });
});

test('desajuste persistente de SHA-256 permanece bloqueado incluso después de vencer esperaReintentoMs', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 14, bounds: ENC_BOUNDS });
  let reloj = 1_000_000;
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_MAL);
    }
  }, async () => {
    const satelite = conectar(map, grupo, {
      base: 'satelite/',
      ahorrarDatos: false,
      leaflet,
      esperaReintentoMs: 60000,
      ahora: () => reloj
    });
    map.addLayer(grupo);
    assert.equal(await satelite.precargar(), null);
    assert.equal(pedidosWebp, 2, 'Pedido normal y un solo reintento con cache:reload');

    reloj += 600000;
    map.fire('moveend');
    assert.equal(await satelite.precargar(), null);
    map.removeLayer(grupo);
    map.addLayer(grupo);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(pedidosWebp, 2, 'Un hash inválido persistente debe quedar bloqueado toda la sesión');
  });
});

test('la espera por ahorro de datos sin caché se omite al desactivar el ahorro de datos', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 11, bounds: ENC_BOUNDS });
  const red = { saveData: true, effectiveType: '4g', downlink: 10 };
  const descNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let reloj = 1_000_000;
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    Object.defineProperty(globalThis, 'navigator', { value: { connection: red }, configurable: true });
    try {
      conectar(map, grupo, {
        base: 'satelite/',
        ahorrarDatos: null,
        leaflet,
        esperaReintentoMs: 60000,
        ahora: () => reloj
      });
      map.addLayer(grupo);
      await new Promise(r => setTimeout(r, 40));
      assert.equal(pedidosWebp, 0, 'Con ahorro de datos y caché vacía no debe bajar WebP');

      red.saveData = false;
      reloj += 5000;
      map.fire('moveend');
      for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
      assert.equal(pedidosWebp, 1, 'Al desactivar ahorro de datos debe omitir la espera soloAhorro');
      assert.equal(grupo.capas().some(c => !c._url), true);
    } finally {
      if (descNav) Object.defineProperty(globalThis, 'navigator', descNav);
    }
  });
});

test('activar ahorro de datos mientras llegan metadatos o tras hash distinto impide iniciar pedidos WebP', async () => {
  const claveVieja = 'https://mapainundacionespy.org/satelite/satelite-13.webp?v=' + '0'.repeat(64);
  const { caches } = crearCacheFalsa({ inicial: { [claveVieja]: BYTES_MAL } });
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 11, bounds: ENC_BOUNDS });
  const red = { saveData: false, effectiveType: '4g', downlink: 10 };
  const descNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let soltarMeta;
  const metaPendiente = new Promise(r => { soltarMeta = r; });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) {
        await metaPendiente;
        return new Response(JSON.stringify(META_VALIDA));
      }
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    Object.defineProperty(globalThis, 'navigator', { value: { connection: red }, configurable: true });
    try {
      conectar(map, grupo, { base: 'satelite/', ahorrarDatos: null, leaflet });
      map.addLayer(grupo);
      await new Promise(r => setTimeout(r, 30));
      red.saveData = true;
      soltarMeta();
      await new Promise(r => setTimeout(r, 50));
      assert.equal(pedidosWebp, 0, 'Con saveData activado antes de descargar, no debe pedir WebP');
    } finally {
      if (descNav) Object.defineProperty(globalThis, 'navigator', descNav);
    }
  });

  const ent2 = crearEntornoLeaflet({ zoom: 11, bounds: ENC_BOUNDS });
  const { caches: caches2 } = crearCacheFalsa({ delayOpenMs: 30 });
  const red2 = { saveData: false, effectiveType: '4g', downlink: 10 };
  let pedidosImg = 0, pedidosReload = 0, decodificaciones = 0, devolverOk = false;
  let reloj2 = 1_000_000;
  await conGlobales({
    cachesObj: caches2,
    fetchImpl: async (url, opts) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosImg++;
      if (opts?.cache === 'reload') pedidosReload++;
      if (devolverOk) return new Response(BYTES_OK);
      return {
        ok: true,
        async blob() {
          red2.saveData = true;
          return new Blob([BYTES_MAL]);
        }
      };
    }
  }, async () => {
    const origBmp = globalThis.createImageBitmap;
    globalThis.createImageBitmap = async (...a) => { decodificaciones++; return origBmp(...a); };
    const origOpen = caches2.open.bind(caches2);
    caches2.open = async (...a) => {
      const c = await origOpen(...a);
      const origMatch = c.match.bind(c);
      c.match = async (...m) => {
        red2.saveData = false;
        return origMatch(...m);
      };
      return c;
    };
    Object.defineProperty(globalThis, 'navigator', { value: { connection: red2 }, configurable: true });
    try {
      conectar(ent2.map, ent2.grupo, {
        base: 'satelite/',
        ahorrarDatos: null,
        leaflet: ent2.leaflet,
        esperaCacheMs: 10,
        esperaReintentoMs: 60000,
        ahora: () => reloj2
      });
      ent2.map.addLayer(ent2.grupo);
      await new Promise(r => setTimeout(r, 90));
      assert.equal(decodificaciones, 1, 'Debe haber decodificado el primer intento con hash distinto');
      assert.equal(pedidosReload, 0, 'Con saveData activado al verificar hash, no debe bajar WebP con reload');
      assert.equal(pedidosImg, 1);

      // Si saveData se desactivó durante la consulta de caché, NO debe quedar marcado como inválido permanente.
      devolverOk = true;
      reloj2 += 120000;
      ent2.map.fire('moveend');
      for (let i = 0; i < 100 && !ent2.grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
      assert.equal(pedidosImg, 2, 'Al desactivar ahorro de datos debe poder recuperarse sin bloqueo permanente');
      assert.equal(ent2.grupo.capas().some(c => !c._url), true);
    } finally {
      if (descNav) Object.defineProperty(globalThis, 'navigator', descNav);
    }
  });
});

test('activar ahorro de datos por evento change en medio de la descarga aborta la transferencia y quita el listener', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 11, bounds: ENC_BOUNDS });
  const listeners = new Set();
  const red = {
    saveData: false,
    effectiveType: '4g',
    downlink: 10,
    addEventListener(ev, fn) { if (ev === 'change') listeners.add(fn); },
    removeEventListener(ev, fn) { if (ev === 'change') listeners.delete(fn); },
    dispararCambio() { for (const fn of [...listeners]) fn(); }
  };
  const descNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let senalWebp = null;
  let inicioWebp;
  const webpIniciado = new Promise(r => { inicioWebp = r; });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url, opts) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      senalWebp = opts?.signal || null;
      inicioWebp();
      return new Promise((_, mal) => {
        opts?.signal?.addEventListener('abort', () => mal(new DOMException('Abortado', 'AbortError')));
      });
    }
  }, async () => {
    Object.defineProperty(globalThis, 'navigator', { value: { connection: red }, configurable: true });
    try {
      const sat = conectar(map, grupo, { base: 'satelite/', ahorrarDatos: null, leaflet });
      const p = sat.precargar();
      await webpIniciado;
      assert.equal(listeners.size, 1, 'Debe suscribirse a change durante la descarga');
      red.saveData = true;
      red.dispararCambio();
      assert.equal(senalWebp.aborted, true, 'El evento change con saveData debe abortar la descarga en curso');
      assert.equal(await p, null);
      assert.equal(listeners.size, 0, 'Debe quitar el listener change al finalizar');

      // Al desactivar ahorro de datos, la espera soloAhorro debe permitir reintentar de inmediato.
      red.saveData = false;
      let recuperado = false;
      globalThis.fetch = async (url) => {
        if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
        recuperado = true;
        return new Response(BYTES_OK);
      };
      const listo = await sat.precargar();
      assert.equal(recuperado, true, 'Debe descargar de inmediato al desactivar ahorro de datos tras abortar');
      assert.ok(listo);
    } finally {
      if (descNav) Object.defineProperty(globalThis, 'navigator', descNav);
    }
  });
});

test('si la precarga termina mientras Esri baja sus teselas, la vista queda montada', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 12, bounds: ENC_BOUNDS });
  let entregar;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: url => url.endsWith('satelite.json')
      ? Promise.resolve(new Response(JSON.stringify(META_VALIDA)))
      : new Promise(ok => { entregar = () => ok(new Response(BYTES_OK)); })
  }, async () => {
    let cargando = true;
    leaflet.TileLayer.prototype.isLoading = () => cargando;
    const satelite = conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet });
    const precarga = satelite.precargar();
    map.addLayer(grupo);
    for (let i = 0; i < 100 && !entregar; i++) await new Promise(r => setTimeout(r, 10));
    entregar();
    await precarga;

    cargando = false;
    grupo.capas().find(c => c._url === URL_IMAGERY).fire('load');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(grupo.capas().some(c => !c._url), true, 'La vista Sentinel-2 debe quedar montada');
  });
});

test('en segundo plano espera al evento load de Esri cuando está cargando teselas y cancela si sale de Encarnación', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 6, bounds: ASU_BOUNDS });
  let pedidosWebp = 0;

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet });
    map.addLayer(grupo);
    const esri = grupo.capas().find(c => c._url === URL_IMAGERY);
    let cargando = true;
    esri.isLoading = () => cargando;

    map.setViewState(11, ENC_BOUNDS);
    map.fire('moveend');
    await new Promise(r => setTimeout(r, 40));
    assert.equal(pedidosWebp, 0, 'No debe competir con Esri mientras isLoading() sea true');

    // En el primer load también corre mostrarEtiquetas(); no debe cancelar esperaEsriMosaico.
    cargando = false;
    esri.fire('load');
    for (let i = 0; i < 100 && !grupo.capas().some(c => !c._url); i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(pedidosWebp, 1, 'Debe bajar el mosaico una vez terminado el primer load de Esri');
    assert.equal(grupo.capas().some(c => !c._url), true);
  });

  // Salir de Encarnación antes de que termine load cancela la espera pendiente.
  let pedidosWebp2 = 0;
  const ent2 = crearEntornoLeaflet({ zoom: 6, bounds: ASU_BOUNDS });
  await conGlobales({
    cachesObj: crearCacheFalsa().caches,
    fetchImpl: async (url) => {
      if (url.endsWith('satelite.json')) return new Response(JSON.stringify(META_VALIDA));
      pedidosWebp2++;
      return new Response(BYTES_OK);
    }
  }, async () => {
    conectar(ent2.map, ent2.grupo, { base: 'satelite/', ahorrarDatos: false, leaflet: ent2.leaflet });
    ent2.map.addLayer(ent2.grupo);
    const esri2 = ent2.grupo.capas().find(c => c._url === URL_IMAGERY);
    let cargando2 = true;
    esri2.isLoading = () => cargando2;

    ent2.map.setViewState(11, ENC_BOUNDS);
    ent2.map.fire('moveend');
    ent2.map.setViewState(11, ASU_BOUNDS);
    ent2.map.fire('moveend');
    cargando2 = false;
    esri2.fire('load');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(pedidosWebp2, 0, 'Salir de Encarnación debe cancelar la espera pendiente en load');
  });
});

test('conectar activa de inmediato si el grupo ya estaba en el mapa y ordena zIndex de vista, Esri y etiquetas', async () => {
  const { caches } = crearCacheFalsa();
  const { map, grupo, leaflet } = crearEntornoLeaflet({ zoom: 13, bounds: ENC_BOUNDS });

  await conGlobales({
    cachesObj: caches,
    fetchImpl: async (url) => new Response(url.endsWith('satelite.json') ? JSON.stringify(META_VALIDA) : BYTES_OK)
  }, async () => {
    map.addLayer(grupo);
    conectar(map, grupo, { base: 'satelite/', ahorrarDatos: false, leaflet, esperaMosaicoMs: 300 });
    for (let i = 0; i < 100 && !grupo.capas().some(c => c._url === URL_IMAGERY); i++) {
      await new Promise(r => setTimeout(r, 10));
    }
    const vista = grupo.capas().find(c => !c._url);
    const esri = grupo.capas().find(c => c._url === URL_IMAGERY);
    const detalles = grupo.capas().filter(c => c._url === URL_DETALLE);
    assert.ok(vista && esri && detalles.length === 2, 'Debe activar al conectar si el grupo ya estaba agregado');
    esri.fire('load');
    const etiquetas = grupo.capas().find(c => c._url === URL_ETIQUETAS);
    assert.ok(etiquetas);
    assert.ok(vista.options.zIndex < esri.options.zIndex, 'Esri debe ir encima de la vista Sentinel-2');
    for (const d of detalles) {
      assert.ok(d.options.zIndex >= esri.options.zIndex);
      assert.ok(d.options.zIndex < etiquetas.options.zIndex, 'Las etiquetas deben ir encima del detalle z18/z19');
    }
    assert.ok(etiquetas.options.zIndex > esri.options.zIndex, 'Las etiquetas deben ir encima de la imagen');
  });
});
