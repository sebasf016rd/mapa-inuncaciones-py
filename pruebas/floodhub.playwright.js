// Con el servidor de desarrollo y la muestra generada como se indica en herramientas/FLOODHUB.md.
async page => {
  const sitio = 'http://127.0.0.1:8765';
  const url = sitio + '/demo/?floodhub=ejemplo';
  const contexto = page.context(), errores = [];
  const comprobar = (ok, texto) => { if (!ok) throw new Error(texto); };
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errores.push(error.message));
  await contexto.grantPermissions(['geolocation'], {origin: sitio});
  await contexto.setGeolocation({latitude: -27.31469, longitude: -55.89815, accuracy: 18});
  let modo = 'muestra', pedidos = 0;
  await contexto.route('**/*', async ruta => {
    const pedido = ruta.request(), destino = pedido.url();
    if (pedido.method() !== 'GET' || destino.includes('floodforecasting.googleapis.com')) {
      errores.push('Solicitud inesperada: ' + pedido.method() + ' ' + new URL(destino).hostname);
      return ruta.abort();
    }
    if (destino.includes('reportes_vecinales')) {
      return ruta.fulfill({json: [], headers: {'access-control-allow-origin': '*'}});
    }
    if (!destino.startsWith(sitio + '/')) return ruta.abort();
    if (destino.endsWith('ejemplo.local.json')) {
      pedidos++;
      if (modo === 'error') return ruta.abort();
      if (modo === 'sinZona') {
        const datos = await (await ruta.fetch()).json();
        datos.consulta = new Date(Date.now() + 1000).toISOString().replace(/\.\d+Z/, 'Z');
        datos.eventos = [];
        return ruta.fulfill({json: datos});
      }
    }
    return ruta.continue();
  });

  await page.goto(sitio + '/demo/');
  await page.locator('#abrirLlegar').waitFor();
  comprobar(!pedidos && !await page.locator('#abrirFluvial').count(), 'Activación sin parámetro');
  await page.goto(url);
  await page.locator('#map .onda-fluvial').first().waitFor();
  comprobar(await page.locator('#map .onda-fluvial').count() === 2, 'Cantidad de estaciones incorrecta');
  comprobar(await page.locator('#map .onda-fluvial').evaluateAll(marcas => marcas.every(marca => {
    const r = marca.getBoundingClientRect();
    return marca.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })), 'Otra parte del mapa tapa una estación');
  await page.click('#abrirFluvial');
  const panel = page.locator('#panelFluvial');
  comprobar(await panel.locator('li').count() === 3, 'Lista incompleta');
  for (const texto of ['Google Flood Hub', 'CC BY 4.0']) {
    const credito = panel.getByRole('link', {name: texto});
    comprobar(await credito.isVisible(), 'Crédito oculto: ' + texto);
    await credito.click({trial: true});
  }
  await panel.evaluate(e => { e.scrollTop = 0; });
  comprobar(await panel.evaluate(e => e.scrollWidth <= e.clientWidth), 'Desborde del panel');
  await panel.locator('input').uncheck();
  await page.locator('#map .onda-fluvial').first().waitFor({state: 'detached'});
  await panel.locator('button.fila').nth(1).click();
  await page.locator('.pop').filter({hasText: 'Ejemplo ficticio'}).waitFor();
  await page.click('.leaflet-popup-close-button');

  // La calle termina fuera de la zona de ejemplo, pero el destino elegido queda adentro.
  await page.evaluate(() => { location.hash = '#punto=-27.31646,-55.89210'; });
  await page.locator('#estadoMas .aviso-fluvial').waitFor();
  await page.click('#irPunto');
  await page.click('#salidaGPS');
  await page.click('#aceptarGPS');
  await page.waitForFunction(() => document.querySelector('#desde').value);
  await page.click('#calcular');
  const nota = page.locator('#resultadoLlegar .aviso-fluvial');
  await nota.waitFor();
  comprobar(/Ejemplo ficticio.*no confirma un corte/.test(await nota.innerText()), 'Falta aclaración en la ruta');
  modo = 'error';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await nota.filter({hasText: 'Sin actualizar'}).waitFor();
  modo = 'sinZona';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await nota.waitFor({state: 'detached'});
  comprobar(await page.locator('#resultadoLlegar h3').isVisible(), 'Se perdió el camino al actualizar');
  comprobar(!errores.length, errores.join(', '));
  return 'Lista, capas, ficha, recorrido y actualización correctos';
}
