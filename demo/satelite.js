// Capa satelital: combina una vista inicial local de Copernicus Sentinel-2 (z13 de Encarnación)
// con imágenes de alta resolución de Esri (z17 base + z18-19 solo donde existen teselas reales)
// y posterga las etiquetas de lugares al activar para no competir por los 6 sockets HTTP/1.1.

export const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
export const URL_IMAGERY = ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const URL_DETALLE = URL_IMAGERY + '?blankTile=false';
export const URL_ETIQUETAS = ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
export const ATRIBUCION_ESRI = 'Imágenes © Esri, Vantor, Earthstar Geographics y la comunidad GIS';
export const ZOOM_NATIVO_IMAGERY = 17;
export const ZOOM_NATIVO_DETALLE = 19;
export const ZOOM_NATIVO_ETIQUETAS = 18;
export const ZOOM_MIN_VISTA_DELTA = 3;
export const ESPERA_MOSAICO_MS = 200;
const ESPERA_RED_MS = 32;
export const ESPERA_CACHE_MS = 60;
export const ESPERA_ETIQUETAS_MS = 4000;
export const ESPERA_REINTENTO_MOSAICO_MS = 60000;
export const CACHE_SATELITE = 'satelite-v1';

// GIF transparente 1x1 distinto de L.Util.emptyImageUrl para que Leaflet dispare 'load'.
export const VACIO = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

const HASH_SHA256 = /^[0-9a-f]{64}$/;
const LIMITES_ENCARNACION = { sur: -27.45, oeste: -56.03, norte: -27.17, este: -55.67 };

function tileLat(ty, n) {
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI;
}

export function validarMetadatos(datos) {
  if (!datos || typeof datos !== 'object') return null;
  const { z, x, y, ancho, alto, sha256, fecha } = datos;
  const enteros = [z, x, y, ancho, alto].every(Number.isInteger);
  if (!enteros || z < 0 || z > 22 || ancho < 1 || alto < 1 || ancho * alto > 256) return null;
  const max = 2 ** z;
  if (x < 0 || y < 0 || x + ancho > max || y + alto > max) return null;
  if (typeof sha256 !== 'string' || !HASH_SHA256.test(sha256)) return null;
  const anio = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha.slice(0, 4) : '';
  return { z, x, y, ancho, alto, sha256, fecha: anio ? fecha : '', anio };
}

export function limitesMosaico(mosaico) {
  const n = 2 ** mosaico.z;
  return {
    sur: tileLat(mosaico.y + mosaico.alto, n),
    oeste: mosaico.x / n * 360 - 180,
    norte: tileLat(mosaico.y, n),
    este: (mosaico.x + mosaico.ancho) / n * 360 - 180
  };
}

export function recorteMosaico(mosaico, z, x, y) {
  if (!mosaico || z !== mosaico.z) return null;
  const dx = x - mosaico.x;
  const dy = y - mosaico.y;
  if (dx < 0 || dy < 0 || dx >= mosaico.ancho || dy >= mosaico.alto) return null;
  const sx = dx * 256;
  const sy = dy * 256;
  if (mosaico.imagen && (sx + 256 > mosaico.imagen.width || sy + 256 > mosaico.imagen.height)) return null;
  return { sx, sy };
}

export function cubiertoPorMosaico(mosaico, z, x, y) {
  return recorteMosaico(mosaico, z, x, y) !== null;
}

export function vistaIntersecta(a, b) {
  if (!a || !b) return false;
  return a.sur <= b.norte && a.norte >= b.sur && a.oeste <= b.este && a.este >= b.oeste;
}

export function esConexionLenta(red = globalThis.navigator?.connection) {
  if (!red) return false;
  if (red.saveData || ['slow-2g', '2g', '3g'].includes(red.effectiveType)) return true;
  return typeof red.downlink === 'number' && red.downlink > 0 && red.downlink < 5;
}

export function crearMaquinaSatelite(acciones) {
  let estado = 'inactivo';
  let turno = 0;
  return {
    estado: () => estado,
    turno: () => turno,
    activar(esperarMosaico) {
      turno++;
      const actual = turno;
      if (esperarMosaico) {
        estado = 'esperando_mosaico';
        acciones.esperarMosaico(actual);
        return actual;
      }
      estado = 'cargando_imagery';
      acciones.mostrarImagery(actual);
      return actual;
    },
    mosaicoResuelto(id) {
      if (id !== turno || estado !== 'esperando_mosaico') return false;
      estado = 'cargando_imagery';
      acciones.mostrarImagery(id);
      return true;
    },
    imageryCargada(id) {
      if (id !== turno || estado !== 'cargando_imagery') return false;
      estado = 'completo';
      acciones.mostrarEtiquetas(id);
      return true;
    },
    desactivar() {
      turno++;
      const estabaActivo = estado !== 'inactivo';
      estado = 'inactivo';
      if (estabaActivo) acciones.limpiar();
      return estabaActivo;
    }
  };
}

function convertirLimites(bounds) {
  if (!bounds) return null;
  if (typeof bounds.getSouth === 'function') {
    return {
      sur: bounds.getSouth(),
      oeste: bounds.getWest(),
      norte: bounds.getNorth(),
      este: bounds.getEast()
    };
  }
  return bounds;
}

async function verificarSha256(buffer) {
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

async function abrirCache() {
  if (typeof globalThis.caches?.open !== 'function') return null;
  try { return await globalThis.caches.open(CACHE_SATELITE); } catch { return null; }
}

function esperar(ms) {
  return new Promise(ok => setTimeout(ok, ms));
}

function claveCache(urlImagen, sha256) {
  const url = new URL(urlImagen, globalThis.location?.href || 'https://localhost/');
  url.searchParams.set('v', sha256);
  return url.href;
}

async function leerCache(cache, urlImagen, meta) {
  if (!cache) return null;
  try {
    const guardada = await cache.match(claveCache(urlImagen, meta.sha256));
    if (!guardada) return null;
    const imagen = await createImageBitmap(await guardada.blob());
    if (imagen.width === meta.ancho * 256 && imagen.height === meta.alto * 256) {
      return { ...meta, imagen };
    }
    imagen.close?.();
  } catch {}
  return null;
}

async function guardarEnCache(cache, urlImagen, sha256, blob) {
  if (!cache) return;
  const clave = claveCache(urlImagen, sha256);
  try {
    await cache.put(clave, new Response(blob, { headers: { 'Content-Type': 'image/webp' } }));
    for (const req of await cache.keys()) {
      if (req.url !== clave) await cache.delete(req);
    }
  } catch {}
}

async function decodificarYVerificar(blob, meta) {
  if (!blob) return null;
  let imagen = null;
  try {
    const [sha, bmp] = await Promise.all([
      blob.arrayBuffer().then(verificarSha256),
      createImageBitmap(blob)
    ]);
    imagen = bmp;
    if (sha !== meta.sha256 || imagen.width !== meta.ancho * 256 || imagen.height !== meta.alto * 256) {
      imagen.close?.();
      return { desajuste: true };
    }
    return { blob, imagen };
  } catch {
    imagen?.close?.();
    return null;
  }
}

export function conectar(map, grupo, {
  base,
  respaldo = null,
  ahorrarDatos = null,
  limitesIniciales = null,
  leaflet = globalThis.L,
  esperaMosaicoMs = ESPERA_MOSAICO_MS,
  esperaCacheMs = ESPERA_CACHE_MS,
  esperaEtiquetasMs = ESPERA_ETIQUETAS_MS,
  esperaReintentoMs = ESPERA_REINTENTO_MOSAICO_MS,
  ahora = () => Date.now()
}) {
  let mosaico = null;
  let pedidoMosaico = null;
  let controlDescarga = null;
  let estadoMosaico = { tipo: 'listo' };
  let capaVista = null;
  let capaEsri = null;
  let capasDetalle = null;
  let capaEtiquetas = null;
  let relojMosaico = null;
  let limiteMosaico = 0, limiteRed = Infinity;
  let relojEtiquetas = null;
  let finCargaImagery = null;
  let esperaEsriMosaico = null;

  const sinDescargaPesada = () => (typeof ahorrarDatos === 'boolean' ? ahorrarDatos : esConexionLenta());
  const vistaMontada = () => Boolean(capaVista && grupo.hasLayer(capaVista));
  const usandoRespaldo = () => respaldo && map.hasLayer(respaldo) && map.hasLayer(grupo);

  function mosaicoBloqueado(evitarRed = sinDescargaPesada()) {
    if (estadoMosaico.tipo === 'invalido') return true;
    if (estadoMosaico.tipo !== 'espera') return false;
    if (ahora() >= estadoMosaico.hasta) {
      estadoMosaico = { tipo: 'listo' };
      return false;
    }
    if (estadoMosaico.soloAhorro && !evitarRed) return false;
    return true;
  }

  function referenciaVista() {
    return mosaico
      ? limitesMosaico(mosaico)
      : (convertirLimites(limitesIniciales?.()) || LIMITES_ENCARNACION);
  }

  function vistaElegible() {
    const zBase = mosaico ? mosaico.z : 13;
    return map.getZoom() >= zBase - ZOOM_MIN_VISTA_DELTA &&
      vistaIntersecta(convertirLimites(map.getBounds()), referenciaVista());
  }

  function cancelarEsperaEsri() {
    if (capaEsri && esperaEsriMosaico) {
      capaEsri.off('load', esperaEsriMosaico);
      esperaEsriMosaico = null;
    }
  }

  function cancelarRelojes() {
    clearTimeout(relojMosaico);
    clearTimeout(relojEtiquetas);
    relojMosaico = null;
    relojEtiquetas = null;
    if (capaEsri && finCargaImagery) {
      capaEsri.off('load', finCargaImagery);
      finCargaImagery = null;
    }
  }

  // La lectura local y la decodificación tienen más margen que la descarga.
  function ajustarEsperaMosaico() {
    if (maquina.estado() !== 'esperando_mosaico') return;
    clearTimeout(relojMosaico);
    const id = maquina.turno();
    const vencer = () => {
      relojMosaico = null;
      controlDescarga?.abort();
      maquina.mosaicoResuelto(id);
    };
    const restante = Math.min(limiteMosaico, limiteRed) - ahora();
    if (restante <= 0) vencer();
    else relojMosaico = setTimeout(vencer, restante);
  }

  function cargarMosaico() {
    if (mosaico) return Promise.resolve(mosaico);
    if (pedidoMosaico) return pedidoMosaico;
    if (mosaicoBloqueado(sinDescargaPesada()) || typeof globalThis.createImageBitmap !== 'function' || !globalThis.crypto?.subtle) {
      return Promise.resolve(null);
    }

    const urlMeta = base + 'satelite.json';
    const urlImg = base + 'satelite-13.webp';
    const pCache = abrirCache();
    const control = typeof AbortController === 'function' ? new AbortController() : null;
    const signal = control?.signal;
    controlDescarga = control;
    let canceladoPorAhorro = false;
    const red = typeof ahorrarDatos === 'boolean' ? null : globalThis.navigator?.connection;
    const alCambiarRed = () => {
      if (sinDescargaPesada()) {
        canceladoPorAhorro = true;
        control?.abort();
      }
    };
    red?.addEventListener?.('change', alCambiarRed);
    const bajarImagen = async (url, opciones = {}) => {
      // No frenar a Esri por una precarga sin respuesta. Si ya llegaron las cabeceras,
      // darle al cuerpo un margen breve sin reiniciar el plazo al elegir Satélite.
      const precarga = maquina.estado() !== 'esperando_mosaico';
      limiteRed = precarga ? 0 : ahora() + ESPERA_RED_MS;
      ajustarEsperaMosaico();
      const respuesta = await fetch(url, { priority: 'high', ...opciones, signal }).catch(() => null);
      if (precarga && respuesta?.ok) limiteRed = ahora() + ESPERA_RED_MS;
      return respuesta;
    };
    let pMeta = null;
    const pedirMeta = () => (pMeta ??= fetch(urlMeta).then(r => (r.ok ? r.json() : null)).catch(() => null));
    if (!sinDescargaPesada()) pedirMeta();

    const enCurso = (async () => {
      // Durante la instalación inicial de sw.js, CacheStorage puede demorar; no frenar la descarga más de esperaCacheMs.
      const PENDIENTE = Symbol('pendiente');
      const estadoApertura = await Promise.race([
        pCache.then(c => ({ cache: c })),
        esperar(esperaCacheMs).then(() => PENDIENTE)
      ]);
      const cacheRapida = estadoApertura === PENDIENTE ? null : estadoApertura.cache;
      let tieneCopiaLocal = false;
      let cacheRespondio = estadoApertura !== PENDIENTE && !cacheRapida;
      if (cacheRapida) {
        try {
          const estadoCache = await Promise.race([
            cacheRapida.keys().then(k => ({ ok: true, tiene: k.length > 0 })),
            esperar(esperaCacheMs).then(() => ({ ok: false, tiene: false }))
          ]);
          cacheRespondio = estadoCache.ok;
          tieneCopiaLocal = estadoCache.tiene;
        } catch {
          cacheRespondio = true;
        }
      }

      if (sinDescargaPesada() && cacheRespondio && !tieneCopiaLocal) {
        estadoMosaico = { tipo: 'espera', hasta: ahora() + esperaReintentoMs, soloAhorro: true };
        return null;
      }

      const pImgRed = (!tieneCopiaLocal && !sinDescargaPesada() && !signal?.aborted)
        ? bajarImagen(urlImg)
        : null;

      const meta = validarMetadatos(await pedirMeta());
      if (!meta) {
        control?.abort();
        estadoMosaico = { tipo: 'espera', hasta: ahora() + esperaReintentoMs, soloAhorro: canceladoPorAhorro || sinDescargaPesada() };
        return null;
      }

      const urlFinal = base + `satelite-${meta.z}.webp`;
      const recuperarCopia = async () => {
        const copia = await leerCache(cacheRapida || await pCache, urlFinal, meta);
        if (!copia) return null;
        estadoMosaico = { tipo: 'listo' };
        return mosaico = copia;
      };
      if (tieneCopiaLocal && await recuperarCopia()) return mosaico;

      const verificar = async pedido => {
        const respuesta = await pedido;
        const blob = respuesta?.ok && !signal?.aborted ? await respuesta.blob().catch(() => null) : null;
        limiteRed = Infinity;
        ajustarEsperaMosaico();
        return decodificarYVerificar(blob, meta);
      };
      let resultado = null;
      let porAhorro = sinDescargaPesada();
      if (porAhorro || signal?.aborted) {
        control?.abort();
        limiteRed = Infinity;
        ajustarEsperaMosaico();
      } else {
        resultado = await verificar(pImgRed && urlFinal === urlImg ? pImgRed : bajarImagen(urlFinal));
        if (resultado?.desajuste) {
          porAhorro = sinDescargaPesada();
          if (!porAhorro && !signal?.aborted) resultado = await verificar(bajarImagen(urlFinal, { cache: 'reload' }));
        }
      }
      if (!resultado || resultado.desajuste) {
        if (!tieneCopiaLocal && await recuperarCopia()) return mosaico;
        porAhorro ||= canceladoPorAhorro;
        estadoMosaico = (resultado?.desajuste && !porAhorro && !signal?.aborted)
          ? { tipo: 'invalido' }
          : { tipo: 'espera', hasta: ahora() + esperaReintentoMs, soloAhorro: porAhorro };
        return null;
      }

      pCache.then(cache => guardarEnCache(cache, urlFinal, meta.sha256, resultado.blob));
      estadoMosaico = { tipo: 'listo' };
      return mosaico = { ...meta, imagen: resultado.imagen };
    })().catch(() => {
      estadoMosaico = { tipo: 'espera', hasta: ahora() + esperaReintentoMs, soloAhorro: canceladoPorAhorro || sinDescargaPesada() };
      return null;
    }).finally(() => {
      limiteRed = Infinity;
      red?.removeEventListener?.('change', alCambiarRed);
      if (pedidoMosaico === enCurso) pedidoMosaico = null;
      if (controlDescarga === control) controlDescarga = null;
    });
    pedidoMosaico = enCurso;
    return enCurso;
  }

  function retirarRespaldo({ tile }) {
    if (!usandoRespaldo()) return;
    if (tile.tagName === 'CANVAS' || (tile.src && tile.src !== VACIO)) map.removeLayer(respaldo);
  }

  function asegurarCapaVista() {
    if (!mosaico) return null;
    if (capaVista) return capaVista;
    const lim = limitesMosaico(mosaico);
    // Margen mínimo hacia adentro para que un redondeo de punto flotante no pida una tesela vecina vacía.
    const eps = 1e-6;
    const bounds = leaflet.latLngBounds([lim.sur + eps, lim.oeste + eps], [lim.norte - eps, lim.este - eps]);
    const atribucion = mosaico.anio
      ? `Vista inicial: Contains modified Copernicus Sentinel data ${mosaico.anio}`
      : 'Vista inicial: Contains modified Copernicus Sentinel data';
    const CapaVista = leaflet.GridLayer.extend({
      createTile(coords) {
        const r = recorteMosaico(mosaico, coords.z, coords.x, coords.y);
        if (!r) return document.createElement('div');
        const tile = document.createElement('canvas');
        tile.width = tile.height = 256;
        tile.getContext('2d').drawImage(mosaico.imagen, r.sx, r.sy, 256, 256, 0, 0, 256, 256);
        return tile;
      }
    });
    capaVista = new CapaVista({
      minZoom: mosaico.z - ZOOM_MIN_VISTA_DELTA,
      maxZoom: 19,
      minNativeZoom: mosaico.z,
      maxNativeZoom: mosaico.z,
      bounds,
      zIndex: 1,
      attribution: atribucion
    }).on('tileload', retirarRespaldo);
    return capaVista;
  }

  function asegurarCapaEsri() {
    if (capaEsri) return capaEsri;
    const CapaEsri = leaflet.TileLayer.extend({
      getTileUrl(coords) {
        if (mosaico && vistaMontada() &&
            cubiertoPorMosaico(mosaico, coords.z, coords.x, coords.y)) {
          return VACIO;
        }
        return leaflet.TileLayer.prototype.getTileUrl.call(this, coords);
      }
    });
    capaEsri = new CapaEsri(URL_IMAGERY, {
      maxZoom: 19,
      maxNativeZoom: ZOOM_NATIVO_IMAGERY,
      updateWhenZooming: false,
      zIndex: 2,
      attribution: ATRIBUCION_ESRI
    }).on('tileload', retirarRespaldo);
    return capaEsri;
  }

  function asegurarCapasDetalle() {
    // ?blankTile=false devuelve 404 donde no hay cobertura. Una capa por nivel deja ver z18 donde falta z19, y z17 donde faltan ambos.
    return capasDetalle ??= [ZOOM_NATIVO_IMAGERY + 1, ZOOM_NATIVO_DETALLE].map(z => leaflet.tileLayer(URL_DETALLE, {
      minZoom: z,
      maxZoom: 19,
      maxNativeZoom: z,
      updateWhenZooming: false,
      errorTileUrl: VACIO,
      zIndex: 2
    }).on('tileload', retirarRespaldo));
  }

  function asegurarCapaEtiquetas() {
    if (capaEtiquetas) return capaEtiquetas;
    capaEtiquetas = leaflet.tileLayer(URL_ETIQUETAS, {
      maxZoom: 19,
      maxNativeZoom: ZOOM_NATIVO_ETIQUETAS,
      updateWhenZooming: false,
      zIndex: 3
    });
    return capaEtiquetas;
  }

  function retirarCapaVista() {
    if (!vistaMontada()) return;
    grupo.removeLayer(capaVista);
    if (!capaEsri || !mosaico) return;
    // Leaflet conserva en caché teselas VACIO recién salidas del borde: redibujar Esri en z13 evita franjas en blanco.
    if (map.getZoom() === mosaico.z) {
      capaEsri.redraw();
      return;
    }
    // En otro zoom, quitar solo las teselas VACIO de z13 que Leaflet guarda como respaldo mientras carga el zoom nuevo.
    for (const [clave, tesela] of Object.entries(capaEsri._tiles || {})) {
      if (tesela.coords?.z === mosaico.z && tesela.el?.getAttribute?.('src') === VACIO) {
        capaEsri._removeTile?.(clave);
      }
    }
  }

  function pedirMosaicoEnSegundoPlano(id) {
    if (mosaico || mosaicoBloqueado()) return;
    const iniciar = () => {
      if (id !== maquina.turno() || !vistaElegible()) return;
      if (mosaico) return sincronizarCapaVista();
      if (mosaicoBloqueado()) return;
      cargarMosaico().then(listo => {
        if (!listo || id !== maquina.turno()) return;
        sincronizarCapaVista();
      });
    };
    if (!pedidoMosaico && !sinDescargaPesada() && capaEsri?.isLoading?.()) {
      cancelarEsperaEsri();
      esperaEsriMosaico = () => {
        esperaEsriMosaico = null;
        iniciar();
      };
      capaEsri.once('load', esperaEsriMosaico);
      return;
    }
    iniciar();
  }

  // Al volver, reponer la vista antes de que Leaflet pida las teselas del nuevo encuadre.
  function recuperarVista() {
    if (capaVista && !vistaMontada() && vistaElegible()) grupo.addLayer(capaVista);
  }

  function sincronizarCapaVista() {
    if (maquina.estado() === 'inactivo' || maquina.estado() === 'esperando_mosaico') return;
    if (!vistaElegible()) {
      cancelarEsperaEsri();
      retirarCapaVista();
      return;
    }
    if (mosaico) {
      if (vistaMontada()) return;
      // Si todavía se ven las calles, una copia tardía sí sirve. Evitá mezclarla con parches de Esri.
      const tardia = !capaVista && map.getZoom() === mosaico.z;
      if (tardia && !usandoRespaldo()) return;
      grupo.addLayer(asegurarCapaVista());
      if (tardia) capaEsri.redraw();
      return;
    }
    pedirMosaicoEnSegundoPlano(maquina.turno());
  }

  const maquina = crearMaquinaSatelite({
    esperarMosaico(id) {
      limiteMosaico = ahora() + esperaMosaicoMs;
      ajustarEsperaMosaico();
      cargarMosaico().then(listo => {
        if (id !== maquina.turno()) return;
        clearTimeout(relojMosaico);
        relojMosaico = null;
        if (maquina.estado() === 'esperando_mosaico') {
          maquina.mosaicoResuelto(id);
        } else if (listo) {
          sincronizarCapaVista();
        }
      });
    },
    mostrarImagery(id) {
      if (mosaico && vistaElegible()) {
        const vista = asegurarCapaVista();
        if (vista && !grupo.hasLayer(vista)) grupo.addLayer(vista);
      }
      const esri = asegurarCapaEsri();
      finCargaImagery = () => maquina.imageryCargada(id);
      esri.once('load', finCargaImagery);
      relojEtiquetas = setTimeout(() => {
        relojEtiquetas = null;
        maquina.imageryCargada(id);
      }, esperaEtiquetasMs);
      if (!grupo.hasLayer(esri)) grupo.addLayer(esri);
      for (const detalle of asegurarCapasDetalle()) {
        if (!grupo.hasLayer(detalle)) grupo.addLayer(detalle);
      }
    },
    mostrarEtiquetas() {
      cancelarRelojes();
      const etiquetas = asegurarCapaEtiquetas();
      if (!grupo.hasLayer(etiquetas)) grupo.addLayer(etiquetas);
    },
    limpiar() {
      cancelarRelojes();
      cancelarEsperaEsri();
      map.off('move', recuperarVista);
      map.off('moveend', sincronizarCapaVista);
      for (const detalle of capasDetalle || []) {
        if (grupo.hasLayer(detalle)) grupo.removeLayer(detalle);
      }
      grupo.clearLayers();
    }
  });

  function activar() {
    const elegible = vistaElegible();
    const zoomVista = mosaico ? mosaico.z : 13;
    const bloqueado = mosaicoBloqueado();
    const puedeEsperar = !mosaico && !bloqueado && elegible && map.getZoom() === zoomVista;
    map.on('move', recuperarVista);
    const id = maquina.activar(puedeEsperar);
    map.on('moveend', sincronizarCapaVista);
    if (!puedeEsperar && !mosaico && !bloqueado && elegible) {
      pedirMosaicoEnSegundoPlano(id);
    }
  }

  function desactivar() {
    maquina.desactivar();
  }

  function precargar() {
    const evitarRed = sinDescargaPesada();
    if (mosaico || !vistaElegible() || evitarRed || mosaicoBloqueado(evitarRed)) return Promise.resolve(mosaico);
    return cargarMosaico();
  }

  grupo.on('add', activar);
  grupo.on('remove', desactivar);
  if (map.hasLayer(grupo)) activar();
  return { activar, desactivar, precargar, estado: maquina.estado };
}
