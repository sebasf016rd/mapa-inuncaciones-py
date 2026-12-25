// Como en luz.playwright.js, el Worker local sirve la aplicación y el pronóstico es de prueba.
async page => {
  const local = 'http://127.0.0.1:8787', contexto = page.context();
  const raiz = new URL((await contexto.request.get(local + '/')).url()).pathname;
  const origen = raiz === '/demo/' ? 'https://demo.mapainundacionespy.org' : 'https://mapainundacionespy.org';
  const errores = [], HORA = 3600000, inicio = Date.parse('2026-12-25T03:25:00Z');
  const comprobar = (bien, mensaje) => { if (!bien) throw new Error(mensaje); };
  page.on('pageerror', e => errores.push(e.message));
  page.setDefaultTimeout(10000);
  await page.clock.install({time: inicio - 10000});
  await page.clock.pauseAt(inicio);
  await page.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  let primera, resto, falla = false;
  const horaNueva = Math.floor(inicio / HORA) + 25;
  const cabeceras = {'access-control-allow-origin': '*'};
  await page.route('**/*', async ruta => {
    const url = new URL(ruta.request().url()), p = url.pathname;
    const hora = Number(p.match(/\/gfs\/(\d+)\.json$/)?.[1]);
    if (hora) {
      const nueva = hora >= horaNueva;
      if (nueva && falla) {
        if (hora === horaNueva) await primera;
        else {
          await resto;
          return ruta.fulfill({status: 503, headers: cabeceras, json: {}});
        }
      }
      const valores = n => [n, n, n, n];
      return ruta.fulfill({headers: cabeceras, json: {
        hora, ciclo: (horaNueva - (nueva ? 1 : 26)) * 3600, nx: 2, ny: 2, norte: -10, oeste: -70, paso: 24,
        u: valores(100), v: valores(0), sol: valores(50), mm: valores(10), t: valores(nueva ? 310 : 220)
      }});
    }
    if (p.endsWith('/gfs.json')) return ruta.fulfill({status: 503, headers: cabeceras, json: {}});
    if (url.origin !== origen || ruta.request().method() !== 'GET') return ruta.abort();
    return ruta.fulfill({response: await contexto.request.get(local + p + url.search, {maxRedirects: 0})});
  });
  const controles = page.locator('#reproducir:enabled'), datos = page.locator('#datosTiempo');
  await page.goto(origen + raiz + '#pronostico');
  await controles.waitFor();
  await page.locator('#t').filter({hasText: '22 °C'}).waitFor();
  await controles.click();
  let mostrar, cortar;
  primera = new Promise(ok => { mostrar = ok; });
  resto = new Promise(ok => { cortar = ok; });
  falla = true;
  await page.clock.setSystemTime(inicio + 25 * HORA);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  try {
    await page.locator('#mensajeTiempo').filter({hasText: 'Actualizando'}).waitFor();
    comprobar(await datos.isHidden() && await page.locator('#lectura').isHidden(), 'Quedó el pronóstico vencido');
    mostrar();
    await page.locator('#t').filter({hasText: '31 °C'}).waitFor();
    comprobar(await page.locator('#reproducir').isDisabled() && await page.locator('#horaTiempo').isDisabled(),
      'Se puede reproducir una serie incompleta');
    await page.locator('#reproducir').evaluate(b => b.click());
  } finally {
    mostrar();
    cortar();
  }
  await page.locator('#reintentarTiempo').waitFor();
  await page.clock.runFor(2500);
  comprobar(await datos.isHidden() && await page.locator('#reproducir').isDisabled(), 'Sigue activo al fallar');
  falla = false;
  await page.locator('#reintentarTiempo').click();
  await controles.waitFor();
  await controles.click();
  await page.clock.runFor(1150);
  comprobar(await page.locator('#horaTiempo').inputValue() === '1', 'No se recuperó la reproducción');
  comprobar(!errores.length, errores.join(', '));
  return 'Pronóstico en ' + raiz + ' con cambio de hora, falla y reintento correctos';
}
