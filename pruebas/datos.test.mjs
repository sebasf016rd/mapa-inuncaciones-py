// La lectura de reportes vecinales, con respuestas inventadas: no usa la red.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = {search: ''};
const lecturas = [];
let envio;
globalThis.fetch = async (url, opciones = {}) => {
  if (url.includes('/auth/')) return Response.json({access_token: 't', refresh_token: 'r', expires_in: 3600});
  if (url.includes('/api/reportes')) return envio();
  assert.equal(opciones.method ?? 'GET', 'GET');
  return new Promise(ok => lecturas.push(reportes => ok(Response.json(reportes))));
};
const { guardar, leerZonas, precargar } = await import('../demo/comunidad/datos.js');
const REPORTE = {fila: 1, columna: 1, via: 'cortada', creado: '2026-12-22T00:00:00Z'};
const enviar = () => guardar({...REPORTE, descripcion: ''}, null, {id: 'x', respuesta: 'y'});
const turno = () => new Promise(ok => setTimeout(ok));

test('después de enviar un reporte se lee de nuevo, aunque haya una lectura en curso', async () => {
  for (const [nombre, respuesta] of [['guardado', () => new Response('', {status: 201})], ['sin confirmar', () => { throw new TypeError('sin red'); }]]) {
    lecturas.length = 0;
    envio = respuesta;
    const vieja = leerZonas();
    assert.equal(leerZonas(), vieja, 'mientras tanto es la misma');
    await enviar().catch(() => {});
    const nueva = leerZonas();
    await turno();
    assert.equal(lecturas.length, 2, nombre);
    // La vieja termina primero y no se lleva a la que está en curso.
    lecturas[0]([]);
    assert.equal((await vieja).length, 0);
    assert.equal(leerZonas(), nueva);
    lecturas[1]([REPORTE]);
    assert.equal((await nueva)[0].reportes[0].via, 'cortada');
  }
});

test('la lectura que se adelantó al abrir la página tampoco vale después de enviar', async () => {
  lecturas.length = 0;
  envio = () => new Response('', {status: 201});
  precargar();
  await enviar();
  const nueva = leerZonas();
  await turno();
  assert.equal(lecturas.length, 2);
  lecturas[1]([REPORTE]);
  assert.equal((await nueva).length, 1);
});
