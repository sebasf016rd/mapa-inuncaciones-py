// Con python -B herramientas/fuentes.py --servir y un navegador limpio. Ningún envío sale del navegador.
async page => {
  const base = 'http://127.0.0.1:8794', envios = [];
  const comprobar = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
  const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type,apikey',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'};
  await page.route('**/*', async ruta => {
    const req = ruta.request(), url = new URL(req.url());
    if (req.method() === 'OPTIONS') return ruta.fulfill({status: 204, headers});
    if (url.hostname === 'challenges.cloudflare.com') return ruta.fulfill({
      contentType: 'application/javascript',
      body: "window.turnstile={render(c,o){setTimeout(()=>o.callback('prueba-'+o.action),0);return 1},remove(){}}"
    });
    if (url.pathname.startsWith('/auth/')) return ruta.fulfill({headers, json: {access_token: 'prueba', expires_in: 3600}});
    if (req.method() === 'POST' && ['/api/ayuda', '/api/reportes'].includes(url.pathname)) {
      envios.push([url.pathname, req.postDataJSON()]);
      return ruta.fulfill({status: 201, headers});
    }
    if (req.method() !== 'GET') return ruta.abort();
    if (url.hostname === 'tile.openstreetmap.org') return ruta.fulfill({status: 204});
    if (url.pathname.endsWith('/reportes.json')) return ruta.fulfill({headers, json: {actualizado: new Date().toISOString(), reportes: []}});
    if (url.pathname === '/api/refugios') return ruta.fulfill({json: {fecha: '2000-01-01', lista: []}});
    if (url.pathname.startsWith('/rest/')) return ruta.fulfill({headers, json: []});
    return url.origin === base ? ruta.fallback() : ruta.abort();
  });
  await page.setViewportSize({width: 375, height: 667});
  await page.goto(base + '/demo/#reportar', {waitUntil: 'domcontentloaded'});
  const radio = name => page.getByRole('radio', {name, exact: true}).check();
  const boton = id => page.locator('#' + id).click();
  const marcar = async () => {
    comprobar(await page.locator('#enviar').isDisabled(), 'No se puede enviar sin lugar');
    await boton('marcar');
    const acercar = page.locator('#mapaReporte .leaflet-control-zoom-in');
    for (let i = 0; i < 14 && await page.locator('#confirmar').isDisabled(); i++) {
      await acercar.click();
      await page.waitForTimeout(350);
    }
    await boton('confirmar');
  };
  for (const [opcion, tipo] of [['Refugio', 'refugio'], ['Donaciones', 'donacion']]) {
    await radio(opcion);
    comprobar(await page.locator('#localizar').isHidden(), 'Una propuesta no debe publicar el GPS');
    await page.locator('#nombreAyuda').fill('Centro de prueba');
    await page.locator('#ciudadAyuda').fill('Ciudad de prueba');
    await marcar();
    await boton('enviar');
    await page.locator('#resultado').waitFor();
    const [url, datos] = envios.at(-1);
    comprobar(url === '/api/ayuda' && datos.tipo === tipo && datos.respuesta === 'prueba-ayuda', 'Envío de ayuda incorrecto');
    comprobar(Number.isFinite(datos.lat) && Number.isFinite(datos.lon) && !('via' in datos), 'Coordenadas o campos incorrectos');
    comprobar(await page.locator('#ver').isHidden() && (await page.locator('#resultado').innerText()).includes('revisión'),
      'Un punto pendiente no se presenta como publicado');
    await boton('otro');
  }
  await radio('Inundación');
  await radio('Calle o ruta');
  await radio('Sin corte');
  await marcar();
  await boton('enviar');
  await page.locator('#resultado').waitFor();
  const [url, datos] = envios.at(-1);
  comprobar(envios.length === 3 && url === '/api/reportes' && datos.respuesta === 'prueba-reportar', 'No cambió de formulario');
  comprobar(Number.isInteger(datos.fila) && Number.isInteger(datos.columna) && !('lat' in datos) && !('lon' in datos),
    'El reporte de inundación conserva la zona aproximada');
  return 'Refugio, donaciones e inundación correctos';
}
