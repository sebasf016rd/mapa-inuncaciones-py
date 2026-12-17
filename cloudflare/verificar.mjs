// Prueba contra Wrangler local o el subdominio publicado. No guarda reportes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { validar, ventana } from '../demo/campo.js';

const origen = process.argv[2] || 'http://127.0.0.1:8787';
const version = process.argv[3];
if (version) {
  // El despliegue puede tardar unos segundos en llegar al centro de datos del ejecutor.
  let publicada;
  for (let intento = 0; intento < 18; intento++) {
    const r = await fetch(origen + '/api/reportes', {
      method: 'OPTIONS', headers: { Origin: origen }, signal: AbortSignal.timeout(10000)
    });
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
assert.equal(pagina.url, new URL('/demo/?ejemplo', origen).href);
assert.match(pagina.headers.get('x-robots-tag') || '', /noindex/);
assert.match(await pagina.text(), /id="avisoDemo"/);
for (const ruta of ['/README.md', '/reportes-pendientes.json', '/wrangler.jsonc', '/.git/config']) {
  await pedir(ruta, 404);
}
console.log('La raíz abre la demo y conserva ?ejemplo. Los archivos internos no se publican.');

const indice = await (await pedir('/demo/teselas/indice.json')).json();
const muestras = new Map();
for (const [z, columnas] of Object.entries(indice.teselas)) {
  for (const [x, filas] of Object.entries(columnas)) {
    for (const y of filas) {
      const prefijo = indice.propias[z]?.[x]?.includes(y) ? '/demo' : '';
      muestras.set(prefijo + '/' + z, prefijo + '/teselas/' + z + '/' + x + '/' + y + '.png');
    }
  }
}
assert.ok(muestras.has('/13') && muestras.has('/demo/13'));
await Promise.all([...muestras.values()].map(async ruta => {
  const r = await pedir(ruta);
  assert.equal(r.headers.get('content-type'), 'image/png', ruta);
  assert.equal(Buffer.from(await r.arrayBuffer()).readUInt32BE(), 0x89504e47, ruta);
}));
const imagen = await pedir('/demo/teselas/inicio-13.webp');
const hash = createHash('sha256').update(Buffer.from(await imagen.arrayBuffer())).digest('hex');
assert.equal(hash, indice.mosaicos[13].sha256);
console.log('Teselas de riesgo y agua disponibles en los niveles del índice. Mosaico íntegro.');

const noticias = await (await pedir('/reportes.json')).json();
assert.ok(Array.isArray(noticias.reportes));
const grilla = validar(await (await pedir('/demo/gfs.json')).json());
assert.ok(ventana(grilla, Date.now()), 'No hay 24 horas de pronóstico vigentes');
console.log(noticias.reportes.length, 'avisos. Ciclo GFS', new Date(grilla.ciclo * 1000).toISOString());

// Comprobar también la llamada real a Siteverify, sin sesión ni desafío válidos.
if (origen === 'https://demo.mapainundacionespy.org') {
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
