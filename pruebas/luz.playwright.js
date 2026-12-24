// Con cualquiera de los dos paquetes en el puerto 8787. Leer solo archivos locales y simular las fuentes.
async page => {
  const local = 'http://127.0.0.1:8787', contexto = page.context();
  const raiz = new URL((await contexto.request.get(local + '/')).url()).pathname;
  const origen = raiz === '/demo/' ? 'https://demo.mapainundacionespy.org' : 'https://mapainundacionespy.org';
  const comprobar = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    delete Navigator.prototype.serviceWorker; // Tampoco guardar estas respuestas de prueba en el perfil.
    AbortSignal.timeout = undefined;
  });
  const fecha = ms => new Date(Date.now() + ms).toISOString();
  const datos = {consulta: fecha(0), valido_hasta: fecha(900000)};
  const zona = {fila: -5061, columna: -11521, sin_luz: 3, con_luz: 0, ultimo: fecha(-60000), vence: fecha(600000)};
  const resumen = {n: 3, sin: 100, ultimo: zona.ultimo};
  const barrio = {nombre: 'Prueba', ciudad: 'Asunción',
    anillos: [[[-57.61, -25.31], [-57.61, -25.30], [-57.60, -25.30], [-57.61, -25.31]]]};
  await contexto.route('**/*', async ruta => {
    const req = ruta.request(), url = new URL(req.url()), p = url.pathname;
    if (req.method() !== 'GET' || p === '/api/luz') {
      errores.push(req.method() + ' ' + p);
      return ruta.abort();
    }
    if (p.endsWith('/reportes_vecinales')) return ruta.fulfill({json: [], headers: {'access-control-allow-origin': '*'}});
    if (url.origin !== origen) return ruta.abort();
    if (p === '/api/luz/barrios') return ruta.fulfill({json: {...datos, barrios: {a: barrio}}});
    if (p === '/api/luz/externa') {
      const horas = +url.searchParams.get('horas');
      return ruta.fulfill({json: {...datos, horas, recientes: {sin_luz: 3, con_luz: 0}, zonas: [zona], sueltas: [],
        barrios: horas === 24 ? {b: resumen} : {a: resumen}}});
    }
    if (p === '/api/luz/historico') return ruta.fulfill({json: {...datos, dias: [
      {fecha: '2026-12-20', n: 0, con: 0, barrios: {}},
      {fecha: '2026-12-21', n: 3, con: 0, barrios: {a: {n: 3, sin: 100}}}
    ]}});
    return ruta.fulfill({response: await contexto.request.get(local + p + url.search, {maxRedirects: 0})});
  });

  await page.goto(origen + raiz + '#luz');
  await page.locator('#estadoLuz').filter({hasText: 'Falta cartografía'}).waitFor();
  comprobar(await page.locator('#mapaLuz .marca-luz').count() === 1, 'Falta la marca aproximada');
  comprobar(await page.locator('#vacioLuz').isHidden(), 'El mapa dice que no hay reportes');
  await page.locator('#zonasLuz .fila').click();
  await page.locator('#mapaLuz .leaflet-popup').filter({hasText: 'CC BY 4.0'}).waitFor();
  await page.locator('#mapaLuz .leaflet-popup-close-button').click();
  await page.locator('[data-horas="6"]').click();
  await page.locator('#listaBarrios .fila').filter({hasText: '3 de 3 sin luz'}).waitFor();
  comprobar(!await page.locator('#zonasLuz .fila').count(), 'El barrio se cuenta dos veces');
  await page.locator('[data-horas="0"]').click();
  await page.locator('#estadoLuz').filter({hasText: '3 participantes'}).waitFor();
  comprobar(await page.locator('#sinLuz').innerText() === '100%', 'Falta el 100% con participantes');
  await page.locator('[data-dia="-1"]').click();
  await page.locator('#vacioLuz').filter({hasText: 'Sin datos'}).waitFor();
  comprobar(await page.locator('#resumenLuz').isHidden() && await page.locator('#proporcionLuz').isHidden(),
    'Aparecen porcentajes sin participantes');
  comprobar(!errores.length, errores.join(', '));
  return 'Luz en ' + raiz + ' con y sin cartografía, fuentes e histórico correctos';
}
