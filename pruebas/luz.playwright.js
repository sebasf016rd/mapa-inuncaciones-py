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
  const datos = {ahora: fecha(0), consulta: fecha(-120000), valido_hasta: fecha(780000)};
  // La hora del dispositivo está adelantada respecto del Worker.
  await page.clock.install({time: Date.now() + 16 * 60000});
  let pedidosCortos = 0, pedidosSeis = 0;
  const zona = {fila: -5061, columna: -11521, sin_luz: 3, con_luz: 0, ultimo: fecha(-60000), vence: fecha(600000)};
  let copiaCorta;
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
      if (horas === 12) return ruta.fulfill({status: 503, json: {}});
      if (horas === 2) {
        pedidosCortos++;
        if (!copiaCorta) {
          const zonas = [250, 5000, 10000, 600000].map((ms, i) => ({
            ...zona, fila: zona.fila + i, vence: fecha(ms), ultimo: fecha(ms - 7200000)
          }));
          copiaCorta = {...datos, ahora: fecha(0), horas, zonas, sueltas: zonas, barrios: {},
            recientes: {sin_luz: 12, con_luz: 0}};
          await page.clock.fastForward(500); // Vence la primera antes de recibir las cabeceras.
        }
        return ruta.fulfill({json: copiaCorta});
      }
      const ahora = horas === 6 && ++pedidosSeis > 1 ? fecha(60000) : datos.ahora;
      return ruta.fulfill({json: {...datos, ahora, horas, recientes: {sin_luz: 3, con_luz: 0}, zonas: [zona], sueltas: [],
        barrios: horas === 24 ? {b: resumen} : {a: resumen}}});
    }
    if (p === '/api/luz/historico') return ruta.fulfill({json: {...datos, dias: [
      {fecha: '2026-12-19', n: 0, con: 0, barrios: {}},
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
  await page.locator('#listaBarrios .fila').click();
  const edad = page.locator('#mapaLuz .leaflet-popup-content');
  await edad.filter({hasText: 'Último reporte hace 1 min'}).waitFor();
  await page.clock.fastForward(61000);
  await page.locator('#listaBarrios .fila').filter({hasText: 'hace 2 min'}).waitFor();
  await edad.filter({hasText: 'Último reporte hace 2 min'}).waitFor();
  await page.locator('[data-horas="0"]').click();
  await page.locator('#estadoLuz').filter({hasText: '3 participantes'}).waitFor();
  comprobar(await page.locator('#sinLuz').innerText() === '100%', 'Falta el 100% con participantes');
  await page.locator('[data-dia="-1"]').click();
  await page.locator('#vacioLuz').filter({hasText: 'Sin datos'}).waitFor();
  comprobar(await page.locator('#resumenLuz').isHidden() && await page.locator('#proporcionLuz').isHidden(),
    'Aparecen porcentajes sin participantes');
  const gris = page.locator('#mapaLuz path.barrio-sin-datos').first();
  const abrirGris = () => gris.dispatchEvent('click', {clientX: 150, clientY: 150});
  const globo = page.locator('#mapaLuz .leaflet-popup-content');
  await abrirGris();
  await globo.filter({hasText: /20 dic/}).waitFor();
  await page.locator('[data-dia="-1"]').click();
  await globo.waitFor({state: 'hidden'});
  await abrirGris();
  await globo.filter({hasText: /19 dic/}).waitFor();
  await page.locator('[data-horas="12"]').click();
  await page.locator('#vacioLuz').filter({hasText: 'No se pudieron cargar'}).waitFor();
  await abrirGris();
  await globo.filter({hasText: 'No pudimos consultar los reportes de este barrio'}).waitFor();
  comprobar(!/menos de 3/i.test(await globo.innerText()), 'Se afirmó una cantidad sin haber podido leer');

  // Incluso el único reintento trae una celda vencida. Las otras siguen vigentes.
  const reintento = page.waitForEvent('requestfinished', r => r.url().endsWith('/api/luz/externa?horas=2') && pedidosCortos === 2);
  await page.locator('[data-horas="2"]').click();
  await reintento;
  await page.locator('#estadoLuz').filter({hasText: 'Vista parcial'}).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('#zonasLuz .fila').length === 3);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.fastForward(15000);
  comprobar(await page.locator('#zonasLuz .fila').count() === 1, 'Se perdieron las zonas vigentes');
  comprobar(await page.locator('#resumenLuz').isHidden(), 'Se conservó el total vencido');
  comprobar(pedidosCortos === 2, 'Se hizo más de un reintento o se pidió al vencer una zona');
  // El adelanto del reloj también dispara las descargas diferidas de la portada.
  await page.waitForLoadState('networkidle');
  comprobar(!errores.length, errores.join(', '));
  return 'Luz en ' + raiz + ' con cartografía, histórico, reloj, fallos y vencimientos correctos';
}
