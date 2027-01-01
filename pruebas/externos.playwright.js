// Con python -B herramientas/fuentes.py --servir. Los servicios remotos y el archivo de revisión se simulan.
async page => {
  const base = 'http://127.0.0.1:8794';
  const comprobar = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
  const ahora = new Date().toISOString(), ayer = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  // Las marcas de lectura persisten al recargar. No heredar las de otra ejecución en este navegador.
  const prefijo = Date.now().toString(16);
  const nota = (id, titulo, extras = {}) => ({id, titulo, tipo: 'Tránsito', fecha: ayer, lugar: '', detalle: 'Para revisar',
    citada: [], enlaces: ['https://example.org/noticia'], lectura: prefijo + id.padStart(24 - prefijo.length, '0'), ...extras});
  const grupo = (...items) => ({consulta: ahora, items});
  const caudal = {ciudad: 'Encarnación', rio: 'Paraná', celda: [-27.375, -55.925], valores: [0, 12, null, 13, 9, 8, 8]};
  const originales = {version: 1, intento: ahora, fuentes: {
    alerta: grupo(nota('1', 'Puente en Concepción', {rutas: ['PY05'],
      area: {nivel: 'distrito', centro: [-23.4, -57.44], nombre: 'Concepción'}}),
      nota('2', '<b>Sin fecha</b>', {fecha: null, area: {nivel: 'distrito', centro: [-23.4, -57.44], nombre: 'Concepción'}})),
    mopc: grupo(nota('3', 'Reapertura de la PY05', {rutas: ['PY05'], citada: ['avisos']})),
    asuncion: grupo(...Array.from({length: 22}, (_, i) => nota(String(i + 10), 'Calle ' + i))),
    encarnacion: grupo(nota('4', 'Barrio San Pedro', {zona: [-27.31, -55.87]})),
    glofas: {...grupo(caudal), fechas: Array.from({length: 7}, (_, i) => new Date(Date.now() + i * 86400000).toISOString().slice(0, 10))}
  }};
  const errores = [], pedidos = [];
  page.on('pageerror', e => errores.push(e.message));
  let copia = structuredClone(originales);
  await page.route('**/*', async ruta => {
    const u = new URL(ruta.request().url());
    if (ruta.request().method() !== 'GET') { errores.push('Escritura en ' + u.hostname); return ruta.abort(); }
    if (u.pathname.endsWith('/reportes.json')) return ruta.fulfill({json: {actualizado: ahora, reportes: [
      {id: 'puente', titulo: 'Aviso del puente', estado: 'vigente', lat: -23.4, lon: -57.44, aprox: false, fecha: ayer}
    ]}});
    if (u.pathname.endsWith('datos.local.json')) {
      pedidos.push(u.href);
      return ruta.fulfill({json: copia});
    }
    if (u.hostname.endsWith('.supabase.co')) return ruta.fulfill({json: [], headers: {'access-control-allow-origin': '*'}});
    if (u.hostname === 'tile.openstreetmap.org') return ruta.fulfill({contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"></svg>'});
    if (u.origin !== base) { errores.push('Pedido inesperado a ' + u.hostname); return ruta.abort(); }
    return ruta.continue();
  });
  const ver = selector => page.locator(selector).waitFor({state: 'visible'});
  const boton = name => page.getByRole('button', {name, exact: true});
  const lista = page.locator('#listaExternos');
  const filtrar = id => page.selectOption('#origenExterno', id);
  const visibles = async n => page.waitForFunction(n => document.querySelector('#listaExternos').childElementCount === n, n);
  const volver = async () => {
    await page.click('.leaflet-popup-content a[href="#fuentes"]');
    await ver('#externos');
    await page.locator('.leaflet-popup-content').waitFor({state: 'detached'});
  };
  page.setDefaultTimeout(10000);
  await page.goto(base + '/demo/#avisos', {waitUntil: 'domcontentloaded'});
  await ver('#listaAvisos li:first-child');
  comprobar(!pedidos.length && !await page.locator('#irFuentes').isVisible(), 'El servidor local exige la opción local');
  await page.goto(base + '/demo/?fuentes=local', {waitUntil: 'domcontentloaded'});
  await ver('#accesoFuentes');
  const externas = page.locator('#map .con-externos');
  const mixto = page.locator('#map .con-externos[title*="1 aviso vigente"][title*="Concepción"]');
  await mixto.waitFor();
  comprobar(pedidos.length === 1 && await externas.count() === 2, 'Faltan las dos zonas con fecha y ubicación');
  comprobar(await mixto.innerText() === '2' && await externas.filter({hasText: /^1$/}).count() === 1,
    'El aviso debe compartir el círculo con el reporte del distrito y la otra zona debe quedar sola');
  await mixto.click();
  const globo = page.locator('.reportes-externos');
  await globo.waitFor();
  comprobar((await globo.innerText()).includes('Solo distrito') && (await globo.innerText()).includes('Alerta PY') &&
    (await globo.innerText()).includes(ayer.split('-').reverse().join('/')), 'Faltan precisión, fuente o fecha');
  comprobar(await globo.locator('article').count() === 1 && await globo.locator('h3').innerText() === '2 reportes',
    'El desglose no corresponde al total del círculo');
  await globo.getByRole('button', {name: 'Ver 1 aviso vigente'}).click();
  await page.locator('#map .leaflet-popup-content h3').filter({hasText: 'Aviso del puente'}).waitFor();
  comprobar(!await externas.count(), 'Las zonas aproximadas no se deben ver a nivel de calle');
  await page.reload({waitUntil: 'domcontentloaded'});
  await mixto.waitFor();
  const capas = page.locator('#map .leaflet-control-layers-toggle');
  const casilla = page.locator('#map .leaflet-control-layers label').filter({hasText: 'Reportes externos'}).locator('input');
  if (!await casilla.isVisible()) await capas.hover({force: true});
  if (!await casilla.isVisible()) await capas.press('Enter');
  comprobar(await casilla.isChecked(), 'La capa debe estar habilitada por defecto');
  await casilla.press('Space');
  await externas.first().waitFor({state: 'detached'});
  comprobar(!await casilla.isChecked() && await page.locator('#map .aviso.vigente').count() === 1,
    'Ocultar las referencias debe devolver el aviso individual');
  comprobar(await page.textContent('#numAvisos') === '1', 'Las referencias no cambian el total de avisos vigentes');
  await casilla.press('Space');
  await mixto.waitFor();
  await page.click('#accesoFuentes');
  await visibles(20);
  await page.locator('#volverFuentes[href="#mapa"]').click();
  await ver('#accesoFuentes');
  await page.locator('.pestanas a[href="#avisos"]').click();
  await ver('#listaAvisos li:first-child');
  const insignia = await page.textContent('#numAvisos');
  await page.click('#irFuentes');
  await visibles(20);
  await ver('#volverFuentes[href="#avisos"]');
  comprobar(pedidos.length === 2 && (await page.title()).includes('inundaciones'), 'Vista incorrecta');
  await boton('Ver más').click();
  await visibles(25);
  await filtrar('alerta');
  await page.selectOption('#fechaExterna', 'duda');
  comprobar((await lista.innerText()).includes('<b>Sin fecha</b>') && !await lista.locator('strong b').count(),
    'Se perdió el caso sin fecha o se interpretó texto como HTML');
  await page.selectOption('#fechaExterna', 'dia');
  await page.fill('#buscarExterno', 'concePcion');
  await lista.locator('summary').click();
  comprobar(await boton('Ver distrito').isVisible(), 'Falta el acceso al distrito');
  await boton('Comparar PY05').click();
  await visibles(2);
  comprobar((await lista.innerText()).includes('Fuente ya citada en avisos'), 'Falta la referencia previa');
  comprobar((await lista.innerText()).includes('Menciona PY05 en el texto'), 'Falta explicar la coincidencia en el texto');
  await filtrar('mopc');
  await lista.locator('summary').click();
  await boton('Marcar como leída').click();
  await page.reload({waitUntil: 'domcontentloaded'});
  await ver('#datosExternos');
  await filtrar('mopc');
  await page.check('#ocultarLeidos');
  comprobar((await lista.innerText()).includes('Sin coincidencias'), 'No se conservó la lectura local');
  copia.fuentes.mopc.items[0] = nota('5', 'Corrección de la nota');
  await boton('Actualizar fuentes').click();
  await lista.getByText('Corrección de la nota').waitFor();
  await filtrar('encarnacion');
  await lista.locator('summary').click();
  await boton('Ver zona').click();
  await ver('.leaflet-popup-content');
  comprobar((await page.innerText('.leaflet-popup-content')).includes('No confirma un corte'), 'Zona sin advertencia');
  await volver();
  await boton('Caudal previsto').click();
  const dias = await page.locator('#serieExterna tbody tr').allInnerTexts();
  comprobar(dias.length === 7 && dias[0].endsWith('0') && dias[2].includes('Sin dato'), 'Serie incompleta o cero ambiguo');
  await boton('Ver celda en el mapa').click();
  await ver('.leaflet-popup-content');
  comprobar((await page.innerText('.leaflet-popup-content')).includes('No es una zona inundada'), 'Celda sin advertencia');
  await volver();
  copia.fuentes.glofas.consulta = new Date(Date.now() - 25 * 3600000).toISOString();
  copia.fuentes.mopc.fallo = true;
  copia.fuentes.encarnacion = {consulta: null, fallo: true, items: []};
  await boton('Actualizar fuentes').click();
  await page.getByText(/GloFAS · Copia vencida/).waitFor();
  comprobar(!await page.locator('#serieExterna table').count(), 'Se conserva un pronóstico vencido');
  await boton('Para revisar').click();
  comprobar((await page.textContent('#totalExternos')) === 'Sin datos', 'Una fuente caída no significa cero');
  await filtrar('mopc');
  comprobar((await lista.innerText()).includes('Corrección'), 'Una caída borró otras fuentes');
  copia = {version: 0};
  await boton('Actualizar fuentes').click();
  await page.getByText(/No se pudo leer la copia local/).waitFor();
  copia = originales;
  await boton('Actualizar fuentes').click();
  await ver('#datosExternos');
  await page.locator('#externos a[href="#avisos"]').click();
  await ver('#avisos');
  comprobar(insignia === await page.textContent('#numAvisos'), 'Se modificó el recuento de avisos');
  comprobar(!errores.length, errores.join(', '));
  return 'Se verificaron círculos mixtos, filtros, comparación, lectura, zonas, caudal, fallos y aislamiento.';
}
