import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { validar, validarHora, ventana } from '../demo/campo.js';
import { clavePublica, supabaseURL } from '../demo/comunidad/config.js';

const { values: { produccion }, positionals } = parseArgs({
  options: { produccion: { type: 'boolean' } }, allowPositionals: true
});
const [origen = 'http://127.0.0.1:8787', version] = positionals;
const base = produccion ? '' : '/demo';
const publico = 'https://mapainundacionespy.org';
const demo = 'https://demo.mapainundacionespy.org';
const permitido = produccion ? publico : demo;
if (new URL(origen).origin === permitido) {
  await import('./verificar-base.mjs');
  const bandeja = await fetch(supabaseURL + '/rest/v1/mensajes_contacto?select=id&limit=0', {
    headers: { apikey: clavePublica }, redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  assert.ok([401, 403].includes(bandeja.status), 'Revisá la migración y los permisos de mensajes_contacto');
  assert.equal((await bandeja.json()).code, '42501', 'Supabase debe denegar la lectura de los mensajes');
  // Sin una sesión de revisor no se leen los textos ni se cambia el estado de un reporte.
  const privadas = [['reportes_para_revisar', { canal: 'demo' }],
    ['revisar_reporte', { id: crypto.randomUUID(), revision: 'aprobado', version_esperada: 0 }]];
  if (produccion) privadas.push(
    ['ayuda_para_revisar', { tipo_lugar: 'refugio', canal: 'produccion' }],
    ['revisar_ayuda', { canal: 'produccion', id: null, revision: 'pendiente', version_esperada: null }]
  );
  for (const [funcion, datos] of privadas) {
    const r = await fetch(supabaseURL + '/rest/v1/rpc/' + funcion, {
      method: 'POST', headers: { apikey: clavePublica, 'Content-Type': 'application/json' },
      body: JSON.stringify(datos), redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    assert.equal((await r.json()).code, '42501', 'Revisá los permisos de la función ' + funcion);
  }
}
async function preflight(dominio, ruta = '/api/reportes') {
  return fetch(new URL(ruta, origen), {
    method: 'OPTIONS', headers: { Origin: dominio }, signal: AbortSignal.timeout(10000)
  });
}
if (version) {
  // El despliegue puede tardar unos segundos en llegar al centro de datos del ejecutor.
  let publicada;
  for (let intento = 0; intento < 18; intento++) {
    const r = await preflight(permitido);
    publicada = r.headers.get('X-Version-Mapa');
    if (publicada === version) break;
    await esperar(5000);
  }
  assert.equal(publicada, version, 'El servidor todavía no responde con la versión publicada');
}
async function pedir(ruta, estado = 200) {
  const r = await fetch(new URL(ruta, origen), { signal: AbortSignal.timeout(30000) });
  assert.equal(r.status, estado, ruta + ' -> ' + r.url);
  return r;
}

// Abrir todas las conexiones a la vez agota el tiempo de conexión en GitHub Actions.
async function comprobarPorLotes(rutas, comprobar) {
  const lote = 6;
  for (let i = 0; i < rutas.length; i += lote) {
    await Promise.all(rutas.slice(i, i + lote).map(comprobar));
  }
}

const pagina = await pedir('/?ejemplo');
assert.equal(pagina.url, new URL(base + '/?ejemplo', origen).href);
assert.equal(pagina.headers.get('x-frame-options'), 'DENY');
assert.match(pagina.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
const html = await pagina.text();
const robots = pagina.headers.get('x-robots-tag') || '';
const sinAnuncios = /adsbygoogle|googlesyndication|doubleclick\.net|googleadservices|fundingchoicesmessages|data-ad-(slot|client)/i;
assert.doesNotMatch(html, sinAnuncios);
assert.doesNotMatch(html, /routing\.openstreetmap\.de/, 'El camino se calcula en el navegador');
if (produccion) {
  const etiquetas = html.match(/<meta name="google-adsense-account"[^>]*>/g) || [];
  assert.deepEqual(etiquetas, ['<meta name="google-adsense-account" content="ca-pub-7832295076323576">']);
  assert.ok(html.split('</head>')[0].includes(etiquetas[0]));
  const vendedores = await pedir('/ads.txt');
  assert.equal(vendedores.redirected, false);
  assert.match(vendedores.headers.get('content-type') || '', /^text\/plain\b/);
  assert.equal((await vendedores.text()).trim(), 'google.com, pub-7832295076323576, DIRECT, f08c47fec0942fa0');
  assert.doesNotMatch(robots, /noindex/i);
  assert.match(html, /id="reportar"/);
  assert.match(html, /id="tipoReporte"/);
  assert.doesNotMatch(html, /noindex|id="avisoDemo"|id="anuncio"|demo\.mapainundacionespy\.org|floodhub|irFuentes|accesoFuentes|externos\//i);
  for (const ruta of ['/demo/', '/comunidad/ejemplo.js', '/publicidad.css', '/vivero.svg']) {
    await pedir(ruta, 404);
  }
} else {
  assert.doesNotMatch(html, /google-adsense-account|ca-pub-/);
  await pedir('/ads.txt', 404);
  await pedir('/demo/ads.txt', 404);
  assert.match(robots, /noindex/);
  assert.match(html, /id="avisoDemo"/);
  assert.match(html, /id="tipoReporte"/);
  assert.match(html, /Publicidad de ejemplo/);
  assert.match(html, /floodhub\/visor\.js/);
  assert.match(html, /externos\/visor\.js/);
  assert.match(html, /id="accesoFuentes" href="#fuentes"/);
  assert.match(html, /id="irFuentes"[^>]*href="#fuentes"/);
  const entradaFuentes = await pedir('/demo/revisar-fuentes');
  assert.equal(entradaFuentes.redirected, false);
  assert.match(await entradaFuentes.text(), /id="irFuentes"/);
  const muestra = await (await pedir('/demo/floodhub/ejemplo.json')).json();
  assert.equal(muestra.ejemplo, true);
  assert.equal(muestra.alertas.length, 2);
  assert.equal(muestra.eventos.length, 1);
}
for (const nombre of ['datos.local.json', 'ejemplo.local.json']) await pedir(base + '/floodhub/' + nombre, 404);
for (const nombre of ['datos.js', 'visor.js', 'visor.css']) await pedir(base + '/floodhub/' + nombre, produccion ? 404 : 200);
if (produccion) await pedir('/floodhub/ejemplo.json', 404);
for (const nombre of ['municipales.js', 'puntos.js', 'lista.js', 'capa.js', 'capa.css']) await pedir(base + '/refugios/' + nombre);
for (const nombre of ['puntos.js', 'capa.js', 'capa.css']) await pedir(base + '/donaciones/' + nombre);
await pedir(base + '/externos/datos.local.json', 404);
for (const nombre of ['datos.js', 'mapa.js', 'visor.js', 'visor.css']) await pedir(base + '/externos/' + nombre, produccion ? 404 : 200);
await pedir('/api/fuentes/desconocida', 404);
if (produccion) await pedir('/api/fuentes/alerta', 404);
else {
  // El despliegue debe responder por cada fuente aun cuando falle un proveedor externo.
  await comprobarPorLotes(['alerta', 'mopc', 'asuncion', 'encarnacion', 'glofas'], async nombre => {
    const r = await pedir('/api/fuentes/' + nombre);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const datos = await r.json();
    assert.equal(datos.version, 1);
    assert.equal(datos.fuente, nombre);
    assert.ok(Array.isArray(datos.grupo.items));
    assert.ok(datos.grupo.fallo || Number.isFinite(Date.parse(datos.grupo.consulta)));
  });
}
assert.match(html, /id="llegar"/);
assert.match(html, /href="#llegar"/);
for (const ruta of ['llegar.js', 'llegar.css', 'limite.js', 'tramos.js', 'ruteo.js', 'ruteo-worker.js']) {
  await pedir(base + '/' + ruta);
}
// Las rutas principales y las calles de Asunción, tal como las pide el navegador.
const calles = await (await pedir(base + '/calles/indice.json')).json();
assert.ok(Object.keys(calles.archivos).length > 500);
// La licencia va con los datos.
const licencia = await pedir(base + '/calles/LEEME.txt');
assert.match(licencia.headers.get('content-type') || '', /^text\/plain\b/);
for (const texto of [calles.licencia, await licencia.text()]) assert.match(texto, /https:\/\/opendatacommons\.org\/licenses\/odbl\/1-0\//);
for (const nombre of ['principal', '-231_-102']) {
  const r = await pedir(`${base}/calles/${nombre}.json?${calles.archivos[nombre]}`);
  assert.match(r.headers.get('cache-control') || '', /max-age=86400/);
  assert.ok(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex').startsWith(calles.archivos[nombre]), nombre);
}
// Electricidad: la pestaña y las rutas del Worker. Un período inválido se rechaza sin consultar a Mapa de Emergencia,
// así una caída de esa fuente no detiene una publicación.
assert.match(html, /id="pestanaLuz"/);
assert.equal((await (await pedir('/api/luz/externa?horas=1', 400)).json()).error, 'periodo_invalido');
await pedir(base + '/comunidad/luz.js');
for (const ruta of ['/README.md', '/reportes-pendientes.json', '/wrangler.jsonc', '/wrangler.produccion.jsonc', '/.git/config']) {
  await pedir(ruta, 404);
}
const origenPrueba = produccion ? publico : 'https://sebasf016rd.github.io';
for (const ruta of ['/api/reportes', '/api/contacto', '/api/ayuda']) {
  const respuesta = await preflight(origenPrueba, ruta);
  assert.equal(respuesta.status, 204, ruta);
  assert.equal(respuesta.headers.get('Access-Control-Allow-Origin'), origenPrueba);
  assert.equal((await preflight(produccion ? demo : publico, ruta)).status, 403, ruta);
}
assert.match(html, /href="(?:\.\/)?contacto\/"/);
const contacto = await (await pedir(base + '/contacto/')).text();
assert.doesNotMatch(contacto, sinAnuncios);
for (const seccion of ['acerca', 'privacidad']) {
  assert.ok(html.includes(`href="${seccion}/"`));
  assert.ok(contacto.includes(`href="../${seccion}/"`));
  const info = await (await pedir(base + '/' + seccion + '/')).text();
  assert.match(info, seccion === 'acerca' ? /<h1>Acerca del mapa<\/h1>/ : /<h1>Privacidad<\/h1>/);
  if (seccion === 'privacidad') assert.match(info, /Abrir en Google Maps/);
  assert.equal(info.includes('noindex'), !produccion);
  assert.doesNotMatch(info, sinAnuncios);
  assert.doesNotMatch(info, /google-adsense-account|ca-pub-/);
}
assert.match(contacto, /type="email"/);
assert.match(contacto, /<textarea/);
assert.doesNotMatch(contacto, /id="anuncio"|adsbygoogle|id="map"/);
// Los teléfonos de emergencia, bajo «Ayuda».
assert.match(contacto, /<details class="ayuda">[^]*href="tel:911"/);
if (produccion) {
  const revision = await pedir('/revision/');
  assert.match(revision.headers.get('x-frame-options') || '', /DENY/);
  assert.match(revision.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  assert.match(revision.headers.get('cross-origin-opener-policy') || '', /same-origin/);
  const paginaRevision = await revision.text();
  assert.match(paginaRevision, /name="robots" content="noindex/);
  // La revisión no comparte con el mapa nada que se ejecute o dé estilo: usa sus copias, que sw.js no guarda.
  const codigoRevision = await (await pedir('/revision/revision.js')).text();
  for (const tipo of ['refugio', 'donacion']) assert.ok(paginaRevision.includes(`href="?tipo=${tipo}"`), tipo);
  for (const funcion of ['ayuda_para_revisar', 'revisar_ayuda']) assert.ok(codigoRevision.includes('/rpc/' + funcion), funcion);
  assert.doesNotMatch(paginaRevision + codigoRevision, /\.\.\/[^"'\s]*\.(?:js|css)\b/, 'La revisión usa un archivo compartido con el mapa');
  for (const nombre of ['leaflet.min.js', 'leaflet.min.css', 'contacto.css', 'config.js', 'zonas.js']) {
    assert.ok(paginaRevision.includes(`"${nombre}"`) || codigoRevision.includes(`'./${nombre}'`), nombre);
    assert.doesNotMatch((await pedir('/revision/' + nombre)).headers.get('cache-control') || '', /immutable|max-age=[1-9]/, nombre);
  }
} else {
  await pedir('/demo/revision/', 404);
}
assert.doesNotMatch(html + contacto, /revision\//, 'La página de revisión no se enlaza desde el sitio público');
// El ícono de la pestaña se publica junto con las dos páginas que lo enlazan.
assert.match(html, /rel="icon" href="favicon\.svg"/);
assert.match(contacto, /rel="icon" href="\.\.\/favicon\.svg"/);
for (const [ruta, tipo] of [['/favicon.svg', 'image/svg+xml'], ['/favicon-96.png', 'image/png'], ['/apple-touch-icon.png', 'image/png']]) {
  assert.equal((await pedir(base + ruta)).headers.get('content-type').split(';')[0], tipo, ruta);
}
// Cloudflare agrega su script de visitas a cada página; sin este permiso el navegador lo bloquea.
for (const documento of [html, contacto]) {
  assert.match(documento, /script-src [^;"]*https:\/\/static\.cloudflareinsights\.com/);
}
console.log('Portada, contacto, archivos privados y origen de envíos comprobados para', permitido);

// El navegador guarda la aplicación entera o no la guarda: si falta un archivo de la lista de sw.js,
// nadie recibe la versión nueva. Tampoco puede quedar sw.js guardado, o no se enterarían de que hay otra.
const actualizar = await pedir(base + '/actualizar/');
assert.match(await actualizar.text(), /registro\.update\(\)/);
assert.match(html, /id="actualizarMapa"/);
const servicio = await pedir(base + '/sw.js');
assert.match(servicio.headers.get('content-type'), /javascript/);
assert.doesNotMatch(servicio.headers.get('cache-control') || '', /immutable|max-age=[1-9]/);
const guardado = await servicio.text();
const [, versionGuardada] = guardado.match(/const VERSION = '([0-9a-f]{12})';/);
const hashes = JSON.parse(guardado.match(/const HASHES = (\{[^}]*\});/)[1]);
const guardados = JSON.parse(guardado.match(/const ARCHIVOS = (\[[^\]]*\]);/)[1]);
assert.ok(!guardados.includes('/ads.txt'));
assert.ok(!guardados.includes(base + '/actualizar/'));
assert.ok(!guardados.some(ruta => ruta.includes('/floodhub/')), 'La muestra fluvial solo debe descargarse al abrirla');
assert.ok(!guardados.some(ruta => ruta.includes('/externos/')), 'Las referencias no deben precargarse para uso sin conexión');
for (const ruta of ['/acerca/', '/privacidad/', '/informacion.css']) assert.ok(guardados.includes(base + ruta));
for (const ruta of ['/', '/app.css', '/contacto/', '/teselas/indice.json', '/comunidad/zonas.js', '/comunidad/luz.js']) {
  assert.ok(guardados.includes(base + ruta), 'sw.js no guarda ' + ruta);
}
assert.ok(!guardados.some(ruta => /\/teselas\/inicio-\d+\.webp$/.test(ruta)), 'El mosaico no debe condicionar la instalación');
assert.ok(guardados.includes('/vendor/leaflet-1.9.4/leaflet.min.js'));
assert.ok(!guardados.some(ruta => /reportes|gfs|\/teselas\/\d|\/calles\/|\/api\/|\/revision\//.test(ruta)), 'sw.js no debe guardar datos, teselas sueltas, calles ni la revisión');
// sw.js solo instala archivos iguales a los publicados. Si algo los cambia en el camino, nadie recibiría esta versión.
// Lo único que se acepta de más es el script de visitas que Cloudflare agrega a las páginas.
const visitas = /<script\b[^>]*\ssrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js[^"]*"[^>]*><\/script>\n?/;
await comprobarPorLotes(guardados, async ruta => {
  const r = await pedir(ruta);
  assert.equal(r.redirected, false, ruta);
  const contenido = Buffer.from(await r.arrayBuffer());
  const igual = c => createHash('sha256').update(c).digest('hex') === hashes[ruta];
  assert.ok(igual(contenido) || (ruta.endsWith('/') && igual(contenido.toString().replace(visitas, ''))), 'No es el archivo publicado: ' + ruta);
  if (ruta.endsWith('/')) assert.ok(contenido.includes(`<!-- mapa-${versionGuardada} ${ruta} -->`), 'Falta la marca de la página: ' + ruta);
});
assert.match(html, /\.register\('sw\.js'\)/);
for (const ruta of ['/vendor/leaflet-1.9.4/leaflet.min.js', base + '/fuentes/barlow-400.woff2']) {
  assert.match((await pedir(ruta)).headers.get('cache-control') || '', /immutable/, ruta);
}
console.log('El navegador puede guardar los', guardados.length, 'archivos de la aplicación.');

const indice = await (await pedir(base + '/teselas/indice.json')).json();
assert.ok(indice.zonas.some(zona => zona.nombre === 'Chaco'), 'Falta la zona del Chaco');
assert.match(html, /href="crecidas\/"/);
const visor = await (await pedir(base + '/crecidas/')).text();
assert.match(visor, /id="play"/);
assert.doesNotMatch(visor, sinAnuncios);
assert.match(visor, /id="tendencia"/);
assert.match(visor, /src="tendencia\.js"/);
assert.match(visor, /href="tendencia\.css"/);
assert.match(visor, /connect-src 'self' https:\/\/raw\.githubusercontent\.com/);
await pedir(base + '/crecidas/tendencia.css');
assert.match(await (await pedir(base + '/crecidas/tendencia.js')).text(), /datos-rios\/lecturas\.json/);
const niveles = await (await pedir(base + '/crecidas/niveles.json')).json();
assert.ok(niveles.escenarios.some(e => e.tipo === 'serie') && niveles.escenarios.some(e => e.tipo === 'escenario'));
const crecidas = await (await pedir(base + '/crecidas/teselas/indice.json')).json();
const [columna, filas] = Object.entries(crecidas.teselas[crecidas.zmax])[0];
const cauce = await pedir(`${base}/crecidas/teselas/${crecidas.zmax}/${columna}/${filas[0]}.png`);
assert.equal(cauce.headers.get('content-type'), 'image/png');
assert.equal(Buffer.from(await cauce.arrayBuffer()).readUInt32BE(), 0x89504e47);
console.log('Chaco y visor de crecidas disponibles con', niveles.escenarios.length, 'pasos.');
const muestras = new Map();
for (const [z, columnas] of Object.entries(indice.teselas)) {
  for (const [x, filas] of Object.entries(columnas)) {
    for (const y of filas) {
      if (indice.lote && +z === indice.zmax) {
        // El nivel máximo se publica en lotes, junto al índice (cloudflare/preparar.py).
        const n = indice.lote;
        muestras.set('lote/' + z, base + '/teselas/' + z + '/lote-' + Math.floor(x / n) + '-' + Math.floor(y / n) + '.png');
        continue;
      }
      const prefijo = indice.propias[z]?.[x]?.includes(y) ? '/demo' : '';
      muestras.set(prefijo + '/' + z, (produccion ? '' : prefijo) + '/teselas/' + z + '/' + x + '/' + y + '.png');
    }
  }
}
assert.ok(indice.lote ? muestras.has('lote/' + indice.zmax) && muestras.has('/demo/12')
                      : muestras.has('/13') && muestras.has('/demo/13'));
await comprobarPorLotes([...muestras.values()], async ruta => {
  const r = await pedir(ruta);
  assert.equal(r.headers.get('content-type'), 'image/png', ruta);
  assert.equal(Buffer.from(await r.arrayBuffer()).readUInt32BE(), 0x89504e47, ruta);
});
const imagen = await pedir(base + '/teselas/inicio-13.webp');
const hash = createHash('sha256').update(Buffer.from(await imagen.arrayBuffer())).digest('hex');
assert.equal(hash, indice.mosaicos[13].sha256);
console.log('Teselas de riesgo y agua disponibles en los niveles del índice. Mosaico íntegro.');

const noticias = await (await pedir('/reportes.json')).json();
assert.ok(Array.isArray(noticias.reportes));
const grilla = validar(await (await pedir(base + '/gfs.json')).json());
assert.ok(ventana(grilla, Date.now()), 'No hay 24 horas de pronóstico vigentes');
console.log(noticias.reportes.length, 'avisos. Ciclo GFS', new Date(grilla.ciclo * 1000).toISOString());
// La página pide primero un archivo por hora, de la misma rama de datos. Si el flujo del pronóstico
// todavía no los publicó, usa la grilla entera: por eso acá solo es obligatoria la regla que redirige.
const hora = Math.floor(Date.now() / 3600000);
const salto = await fetch(new URL(base + '/gfs/' + hora + '.json', origen), { redirect: 'manual', signal: AbortSignal.timeout(30000) });
assert.equal(salto.status, 302, 'Falta la redirección de los archivos por hora');
assert.match(salto.headers.get('location'), new RegExp('^https://raw\\.githubusercontent\\.com/[^/]+/[^/]+/datos-gfs/gfs/' + hora + '\\.json$'));
const porHora = await fetch(salto.headers.get('location'), { signal: AbortSignal.timeout(30000) });
if (porHora.ok) validarHora(await porHora.json(), hora);
console.log(porHora.ok ? 'Pronóstico por hora disponible.' : 'Pronóstico por hora todavía sin publicar: la página usa la grilla entera.');

// Comprobar también la llamada real a Siteverify en demo y producción, sin sesión ni desafío válidos.
if (new URL(origen).origin === permitido) {
  for (const [ruta, cuerpo] of [
    ['/api/reportes', { id: crypto.randomUUID(), fila: -21864, columna: -41873, incidente: 'camino',
      via: 'parcial', origen: 'manual', descripcion: null, respuesta: 'invalida' }],
    ['/api/ayuda', { id: crypto.randomUUID(), tipo: 'refugio', nombre: 'Prueba de rechazo', lugar: 'Prueba',
      lat: -25.32, lon: -57.64, detalle: '', respuesta: 'invalida' }],
    ['/api/contacto', { id: crypto.randomUUID(), correo: 'prueba@example.org', motivo: 'consulta',
      mensaje: 'Prueba de rechazo', respuesta: 'invalida' }]
  ]) {
    const r = await fetch(new URL(ruta, origen), {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Origin: permitido, 'Content-Type': 'application/json', Authorization: 'Bearer prueba' },
      body: JSON.stringify(cuerpo)
    });
    assert.equal(r.status, 403, ruta);
    assert.equal((await r.json()).message, 'verificacion_invalida', ruta);
  }
  console.log('Turnstile rechaza el desafío inválido en reportes, ayuda y contacto.');
}
