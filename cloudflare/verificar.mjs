import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { validar, ventana } from '../demo/campo.js';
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

const pagina = await pedir('/?ejemplo');
assert.equal(pagina.url, new URL(base + '/?ejemplo', origen).href);
const html = await pagina.text();
const robots = pagina.headers.get('x-robots-tag') || '';
if (produccion) {
  assert.doesNotMatch(robots, /noindex/i);
  assert.match(html, /id="reportar"/);
  assert.doesNotMatch(html, /noindex|id="avisoDemo"|id="anuncio"|demo\.mapainundacionespy\.org/i);
  for (const ruta of ['/demo/', '/comunidad/ejemplo.js', '/publicidad.css', '/vivero.svg']) {
    await pedir(ruta, 404);
  }
} else {
  assert.match(robots, /noindex/);
  assert.match(html, /id="avisoDemo"/);
}
for (const ruta of ['/README.md', '/reportes-pendientes.json', '/wrangler.jsonc', '/wrangler.produccion.jsonc', '/.git/config']) {
  await pedir(ruta, 404);
}
const origenPrueba = produccion ? publico : 'https://sebasf016rd.github.io';
for (const ruta of ['/api/reportes', '/api/contacto']) {
  const respuesta = await preflight(origenPrueba, ruta);
  assert.equal(respuesta.status, 204, ruta);
  assert.equal(respuesta.headers.get('Access-Control-Allow-Origin'), origenPrueba);
  assert.equal((await preflight(produccion ? demo : publico, ruta)).status, 403, ruta);
}
assert.match(html, /href="(?:\.\/)?contacto\/"/);
const contacto = await (await pedir(base + '/contacto/')).text();
assert.match(contacto, /type="email"/);
assert.match(contacto, /<textarea/);
assert.doesNotMatch(contacto, /id="anuncio"|adsbygoogle|id="map"/);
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

const indice = await (await pedir(base + '/teselas/indice.json')).json();
const muestras = new Map();
for (const [z, columnas] of Object.entries(indice.teselas)) {
  for (const [x, filas] of Object.entries(columnas)) {
    for (const y of filas) {
      const prefijo = indice.propias[z]?.[x]?.includes(y) ? '/demo' : '';
      muestras.set(prefijo + '/' + z, (produccion ? '' : prefijo) + '/teselas/' + z + '/' + x + '/' + y + '.png');
    }
  }
}
assert.ok(muestras.has('/13') && muestras.has('/demo/13'));
await Promise.all([...muestras.values()].map(async ruta => {
  const r = await pedir(ruta);
  assert.equal(r.headers.get('content-type'), 'image/png', ruta);
  assert.equal(Buffer.from(await r.arrayBuffer()).readUInt32BE(), 0x89504e47, ruta);
}));
const imagen = await pedir(base + '/teselas/inicio-13.webp');
const hash = createHash('sha256').update(Buffer.from(await imagen.arrayBuffer())).digest('hex');
assert.equal(hash, indice.mosaicos[13].sha256);
console.log('Teselas de riesgo y agua disponibles en los niveles del índice. Mosaico íntegro.');

const noticias = await (await pedir('/reportes.json')).json();
assert.ok(Array.isArray(noticias.reportes));
const grilla = validar(await (await pedir(base + '/gfs.json')).json());
assert.ok(ventana(grilla, Date.now()), 'No hay 24 horas de pronóstico vigentes');
console.log(noticias.reportes.length, 'avisos. Ciclo GFS', new Date(grilla.ciclo * 1000).toISOString());

// Comprobar también la llamada real a Siteverify, sin sesión ni desafío válidos.
if (origen === demo) {
  const r = await fetch(origen + '/api/reportes', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Origin: origen, 'Content-Type': 'application/json', Authorization: 'Bearer prueba' },
    body: JSON.stringify({ id: crypto.randomUUID(), fila: -21864, columna: -41873, incidente: 'camino',
      via: 'parcial', origen: 'manual', descripcion: null, respuesta: 'invalida' })
  });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).message, 'verificacion_invalida');
  console.log('Turnstile rechaza el desafío inválido.');
}
