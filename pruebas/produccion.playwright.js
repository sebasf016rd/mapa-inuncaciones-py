async page => {
  const sitio = 'http://127.0.0.1:8787';
  const contexto = page.context();
  const comprobar = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
  const errores = [], envios = [], consultas = [], mensajes = [];
  page.on('pageerror', error => errores.push(error.message));
  page.setDefaultTimeout(10000);
  await contexto.grantPermissions(['geolocation'], {origin: sitio});
  await contexto.setGeolocation({latitude: -27.318, longitude: -55.885, accuracy: 20});
  await page.addInitScript(() => {
    // En la primera visita no instalar el service worker: la prueba necesita simular varios fallos de red.
    const red = location.search === '?sinSatelite' ? {saveData: true} : undefined;
    Object.defineProperty(navigator, 'connection', {value: red, configurable: true});
    const leer = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    window.lecturasGPS = 0;
    navigator.geolocation.getCurrentPosition = (...args) => {
      window.lecturasGPS++;
      return leer(...args);
    };
  });
  const reportes = [];
  let entregarModulo, entregarImagenes;
  const moduloPendiente = new Promise(ok => { entregarModulo = ok; });
  const imagenesPendientes = new Promise(ok => { entregarImagenes = ok; });
  await page.route('**/*', async ruta => {
    const req = ruta.request(), url = req.url();
    if (url === sitio + '/satelite.js') {
      await moduloPendiente;
      return ruta.fulfill({status: 503, body: ''});
    }
    if (url.includes('World_Imagery/MapServer/')) await imagenesPendientes;
    if (/googlesyndication|doubleclick|googleadservices|fundingchoicesmessages/i.test(url)) {
      errores.push('Se pidió publicidad con anuncios desactivados');
      return ruta.abort();
    }
    if (url.startsWith('https://challenges.cloudflare.com/turnstile/v0/api.js')) {
      return ruta.fulfill({contentType: 'text/javascript', body:
        'let n = 0; window.turnstile = {render(el, o) { setTimeout(() => o.callback(o.action + ":" + o.cData + ":" + ++n), 0); return "widget"; }, remove() {}};'});
    }
    if (url.includes('/rest/v1/reportes_vecinales?') && req.method() === 'GET') {
      consultas.push(url);
      return ruta.fulfill({json: reportes, headers: {'access-control-allow-origin': '*',
        'access-control-expose-headers': 'Date', date: new Date().toUTCString()}});
    }
    if (url.endsWith('/auth/v1/signup')) {
      return ruta.fulfill({json: {access_token: 'local', expires_in: 3600, refresh_token: 'local'},
        headers: {'access-control-allow-origin': '*'}});
    }
    if (url === sitio + '/api/reportes' && req.method() === 'POST') {
      const datos = req.postDataJSON();
      envios.push(datos);
      if (envios.length === 1) return ruta.fulfill({status: 503, json: {message: 'envio_fallido'}});
      const {fila, columna, incidente, via, origen} = datos;
      reportes.push({fila, columna, incidente, via, origen, creado: new Date().toISOString(), revision: 'pendiente'});
      return ruta.fulfill({status: 201, body: ''});
    }
    if (url === sitio + '/api/contacto' && req.method() === 'POST') {
      mensajes.push(req.postDataJSON());
      if (mensajes.length === 1) return ruta.fulfill({status: 429, json: {message: 'limite_horario'}});
      return ruta.fulfill({status: 201, body: ''});
    }
    if (req.method() !== 'GET' || url.includes('.supabase.co/')) {
      errores.push(req.method() + ' ' + url);
      return ruta.abort();
    }
    if (url === sitio + '/reportes.json') return ruta.fulfill({status: 503, json: {}});
    if (req.resourceType() === 'image' && !url.startsWith(sitio + '/')) {
      if (/World_Imagery\/MapServer\/tile\/19\/.*\?blankTile=false$/.test(url)) {
        return ruta.fulfill({status: 404, body: ''});
      }
      return ruta.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'});
    }
    if (!url.startsWith(sitio + '/')) return ruta.abort();
    return ruta.continue();
  });

  const elegirSatelite = async () => {
    await page.mouse.move(1, 1);
    await page.locator('#map .leaflet-control-layers').hover();
    await page.locator('.leaflet-control-layers-base label', {hasText: 'Satélite'}).click();
  };
  // Al agotarse los reintentos el mismo clic no debe abrir una ficha debajo del menú.
  let pedidosModulo = 0;
  const fallarModulo = ruta => { pedidosModulo++; return ruta.fulfill({status: 503, body: ''}); };
  await page.route(sitio + '/satelite.js*', fallarModulo);
  await page.goto(sitio + '/?sinSatelite', {waitUntil: 'domcontentloaded'});
  await page.locator('#zona:enabled').waitFor();
  for (let intento = 1; intento <= 4; intento++) {
    const antes = pedidosModulo;
    await elegirSatelite();
    await page.locator('#avisoSatelite').filter({hasText: intento < 3 ? /Probá de nuevo/ : /Recargá la página/}).waitFor();
    comprobar(await page.locator('#estado').isHidden(), 'Un reintento consultó un punto del mapa');
    if (intento === 4) comprobar(pedidosModulo === antes, 'Se superó el límite de reintentos de Satélite');
  }
  await page.unroute(sitio + '/satelite.js*', fallarModulo);
  await page.goto(sitio + '/?ejemplo', {waitUntil: 'domcontentloaded'});
  comprobar(await page.locator('head meta[name="google-adsense-account"]').getAttribute('content') ===
    'ca-pub-7832295076323576', 'Falta la verificación de AdSense');
  comprobar(await page.locator('#avisoDemo, #anuncio, .adsbygoogle, .publicidad').count() === 0, 'Quedó publicidad');
  await page.locator('#zona:enabled').waitFor();
  let pedidosWebp = 0, z13Pedido = false, z19DetallePedido = false;
  const esriCubiertasZ13 = [], zoomsBase = [], zoomsDetalle = [], zoomsEtiquetas = [];
  const observarSatelite = req => {
    const url = req.url();
    if (/\/satelite\/satelite-13\.webp(\?|$)/.test(url)) pedidosWebp++;
    if (url.includes('/teselas/13/')) z13Pedido = true;
    const m = url.match(/World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)(\?blankTile=false)?$/);
    if (m) {
      const z = +m[1], y = +m[2], x = +m[3], esDetalle = Boolean(m[4]);
      if (esDetalle) {
        zoomsDetalle.push(z);
        if (z === 19) z19DetallePedido = true;
      } else {
        zoomsBase.push(z);
        if (z === 13 && x >= 2821 && x <= 2828 && y >= 4739 && y <= 4745) esriCubiertasZ13.push(`${x}/${y}`);
      }
    }
    const mEt = url.match(/World_Boundaries_and_Places\/MapServer\/tile\/(\d+)\//);
    if (mEt) zoomsEtiquetas.push(+mEt[1]);
  };
  page.on('request', observarSatelite);
  const comprobarCreditos = async conCalles => {
    const tamano = page.viewportSize();
    await page.mouse.move(1, 1);
    await page.setViewportSize({width: 320, height: 568});
    await page.locator('#map').click({position: {x: 172, y: 300}});
    await page.locator('#estadoTxt h2').waitFor();
    await page.locator('body.con-estado:not(.moviendo)').waitFor();
    comprobar(await page.locator('#avisoSatelite').isHidden(), 'El aviso de Satélite tapa la ficha o los créditos');
    const creditos = page.locator('#map .leaflet-control-attribution');
    for (const [width, height] of [[320, 568], [560, 550], [480, 320]]) {
      await page.setViewportSize({width, height});
      await creditos.locator('a[href*="esa-worldcover"]').click({trial: true});
      if (conCalles) await creditos.getByText('OpenStreetMap').click({trial: true});
      comprobar(await creditos.evaluate(e => {
        const caja = e.getBoundingClientRect(), busca = document.querySelector('#busca').getBoundingClientRect();
        return (caja.left >= busca.right || caja.top >= busca.bottom) && caja.bottom <= innerHeight;
      }), 'Créditos fuera de la zona libre del mapa a ' + width + ' px');
    }
    await page.locator('#cerrar').click();
    await page.setViewportSize(tamano);
  };
  try {
    const calles = page.locator('#map .base img.leaflet-tile-loaded').first();
    await calles.waitFor();
    await elegirSatelite();
    comprobar(await calles.isVisible(), 'Se retiró el mapa antes de cargar el módulo de Satélite');
    entregarModulo();
    await page.locator('#avisoSatelite').waitFor();
    comprobar(await calles.isVisible() && await page.getByRole('radio', {name: 'Mapa', includeHidden: true}).isChecked(),
      'No se recuperó el mapa al fallar Satélite');
    await comprobarCreditos(true);
    await elegirSatelite();
    await page.locator('.leaflet-control-attribution').filter({hasText: /Esri/}).waitFor();
    comprobar(await calles.isVisible(), 'Se retiró el mapa antes de recibir imágenes');
    entregarImagenes();
    await page.locator('#map img.leaflet-tile-loaded[src*="World_Imagery/"]').first().waitFor();
    await calles.waitFor({state: 'detached'});
    comprobar(pedidosWebp === 0, 'Se descargó satelite-13.webp en la vista nacional');
    comprobar(!/Copernicus Sentinel/.test(await page.locator('.leaflet-control-attribution').innerText()),
      'Apareció crédito de Copernicus Sentinel en la vista nacional');
    await page.mouse.move(1, 1);
    z13Pedido = false; // La consulta anterior también lee una tesela de riesgo de z13.
    await page.locator('#zona').selectOption('0');
    await page.locator('.leaflet-control-attribution').filter({hasText: /Copernicus Sentinel/}).waitFor();
    comprobar(pedidosWebp >= 1, 'No se descargó satelite-13.webp al entrar a Encarnación');
    for (let i = 0; i < 5 && !z13Pedido; i++) {
      const esperaZ13 = page.waitForRequest(r => r.url().includes('/teselas/13/'), {timeout: 700}).catch(() => null);
      await page.locator('#map .leaflet-control-zoom-in').click();
      await esperaZ13;
    }
    comprobar(z13Pedido, 'No se alcanzó z13 al acercar Encarnación');
    await page.locator('.leaflet-tile-pane .leaflet-layer:not(.riesgo) canvas.leaflet-tile').first().waitFor();
    await page.locator('.leaflet-tile-pane .leaflet-layer:not(.riesgo) img.leaflet-tile[src^="data:image/gif"]').first().waitFor();
    comprobar(esriCubiertasZ13.length === 0,
      'Se pidieron teselas Esri z13 cubiertas por el mosaico: ' + esriCubiertasZ13.join(', '));
    await comprobarCreditos(false);
    for (let i = 0; i < 7 && !z19DetallePedido; i++) {
      const esperaZ19 = page.waitForRequest(r => /World_Imagery\/MapServer\/tile\/19\/.*\?blankTile=false$/.test(r.url()), {timeout: 700}).catch(() => null);
      await page.locator('#map .leaflet-control-zoom-in').click();
      await esperaZ19;
    }
    comprobar(z19DetallePedido, 'No se alcanzó z19 en Satélite');
    await page.locator('.leaflet-tile-pane img.leaflet-tile-loaded[src*="World_Imagery/MapServer/tile/18/"][src*="blankTile=false"]').first().waitFor();
    await page.locator('.leaflet-tile-pane img.leaflet-tile-loaded[src*="World_Imagery/MapServer/tile/17/"]').first().waitFor();
    comprobar(zoomsBase.length > 0 && Math.max(...zoomsBase) <= 17, 'World_Imagery base superó z17: ' + zoomsBase.join(','));
    comprobar(zoomsDetalle.includes(18) && zoomsDetalle.includes(19), 'Faltó detalle z18/z19: ' + zoomsDetalle.join(','));
    comprobar(zoomsEtiquetas.every(z => z <= 18), 'Etiquetas superaron z18: ' + zoomsEtiquetas.join(','));
    await page.locator('#map .leaflet-control-layers').hover();
    await page.locator('.leaflet-control-layers-base label', {hasText: 'Mapa'}).click();
    await page.waitForFunction(() => {
      const texto = document.querySelector('#map .leaflet-control-attribution')?.textContent || '';
      return /OpenStreetMap/.test(texto) && !/Copernicus Sentinel|Esri/.test(texto);
    });
    await page.mouse.move(1, 1);
  } finally {
    entregarModulo();
    entregarImagenes();
    page.off('request', observarSatelite);
  }
  await page.goto(sitio + '/?ejemplo', {waitUntil: 'domcontentloaded'});
  await page.locator('#abrirLlegar').click();
  await page.locator('#llegar #formLlegar:not([inert])').waitFor();
  await page.locator('#llegar .volver-mapa').click();
  // A 540 × 365 «Mi ubicación» se superponía al botón para alejar el mapa.
  const original = page.viewportSize();
  for (const [width, height] of [[480, 320], [540, 365], [559, 320], [560, 320]]) {
    await page.setViewportSize({width, height});
    for (const selector of ['#yo', '#zona', '#map .leaflet-control-zoom-in', '#map .leaflet-control-zoom-out',
      '#map .leaflet-control-attribution a:last-child']) {
      await page.locator(selector).click({trial: true});
    }
    // El hover de un clic de prueba abre Capas y oculta el propio botón.
    comprobar(await page.locator('#map .leaflet-control-layers-toggle').evaluate(e => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'Capas quedó tapado a ' + width + ' px');
    comprobar(await page.evaluate(() => {
      const mapa = document.querySelector('#map').getBoundingClientRect();
      const panel = document.querySelector('#inundaciones').getBoundingClientRect();
      return panel.right <= mapa.left && mapa.right <= innerWidth;
    }), 'El panel tapa el mapa a ' + width + ' px');
  }
  await page.setViewportSize({width: 540, height: 365});
  const control = await page.locator('#map .leaflet-control-layers-toggle').boundingBox();
  await page.mouse.move(control.x + control.width / 2, control.y + control.height / 2);
  const capas = page.locator('#map .leaflet-control-layers-expanded');
  await capas.waitFor();
  await capas.locator('input').last().click({trial: true});
  comprobar(await capas.evaluate(e => e.getBoundingClientRect().bottom <=
    document.querySelector('#map .leaflet-control-attribution').getBoundingClientRect().top),
    'Capas tapa los créditos');
  await page.mouse.move(1, 1);
  await page.locator('#map .leaflet-control-zoom-out').waitFor();
  await page.setViewportSize(original);
  await page.locator('#yo').click();
  await page.locator('#omitirGPS').click();
  comprobar(await page.evaluate(() => window.lecturasGPS === 0), 'Se leyó el GPS sin permiso en el mapa');
  await page.locator('.pestanas a[href="#reportar"]').click();
  await page.locator('#localizar').click();
  await page.locator('#permisoGPS[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#permisoGPS').waitFor({state: 'hidden'});
  comprobar(await page.evaluate(() => window.lecturasGPS === 0), 'Se leyó el GPS al cancelar un reporte');
  await page.locator('#localizar').click();
  await page.locator('#aceptarGPS').click();
  await page.locator('#cambiar').waitFor();
  comprobar(await page.evaluate(() => window.lecturasGPS === 1), 'Lectura de GPS inesperada');
  await page.locator('#incidentes label').first().click();
  await page.locator('#vias label').nth(1).click();
  await page.locator('#descripcion').fill('Detalle privado');
  // Si la lectura venció, cancelar la renovación no debe leer el GPS ni enviar el reporte.
  await page.evaluate(() => {
    window.relojReal = Date.now;
    Date.now = () => window.relojReal() + 121000;
  });
  await page.locator('#enviar').click();
  await page.locator('#omitirGPS').click();
  await page.locator('#localizar:enabled').waitFor();
  await page.evaluate(() => { Date.now = window.relojReal; });
  comprobar(!envios.length && await page.evaluate(() => window.lecturasGPS === 1), 'Se renovó el GPS sin permiso');
  comprobar(await page.locator('#descripcion').inputValue() === 'Detalle privado', 'Se borró el borrador');
  await page.locator('#localizar').click();
  await page.locator('#aceptarGPS').click();
  await page.locator('#enviar').click();
  await page.locator('#error:not(:empty)').waitFor();
  comprobar(await page.locator('#descripcion').inputValue() === 'Detalle privado', 'Se perdió el texto al fallar');
  await page.locator('#enviar').click();
  await page.locator('#resultado').waitFor();
  comprobar(envios.length === 2 && envios[0].id !== envios[1].id, 'El reintento necesita otra verificación');
  const datos = envios[1];
  comprobar(datos.respuesta.startsWith('reportar:' + datos.id + ':'), 'Verificación de reporte incorrecta');
  comprobar(datos.fila === -21854 && datos.columna === -41914 && datos.via === 'parcial', 'Zona o estado incorrectos');
  comprobar(!/27\.318|55\.885/.test(JSON.stringify(datos)), 'Se enviaron coordenadas exactas');

  await page.locator('.pestanas a[href="#avisos"]').click();
  await page.getByRole('button', {name: /Vecinales/i}).click();
  const fila = page.locator('#avisos').getByRole('button', {name: /Corte parcial/i});
  await fila.waitFor();
  comprobar(/sin verificar/i.test(await fila.innerText()), 'El reporte pendiente no está identificado');
  comprobar(!(await page.locator('#avisos').innerText()).includes('Detalle privado'), 'Texto privado visible');
  await fila.click();
  await page.locator('#map .leaflet-popup .vecinales').waitFor();
  comprobar(consultas.length > 0 && consultas.every(c => /[?&]canal=eq\.produccion(&|$)/.test(c)), 'Consulta sin filtro de producción');
  await page.locator('.pestanas a[href="#avisos"]').click();
  await page.locator('a[href*="contacto"]:visible').first().click();
  await page.waitForURL(sitio + '/contacto/');
  const correo = page.locator('input[type=email]');
  await correo.fill('prueba@ejemplo');
  comprobar(await correo.evaluate(el => el.validity.patternMismatch), 'El navegador no aplica el patrón de correo');
  await correo.fill('prueba@example.org');
  await page.locator('select').selectOption('correccion');
  const mensaje = page.locator('textarea'), enviar = page.locator('button[type=submit]');
  await mensaje.fill('Corrección de prueba');
  await enviar.click();
  await page.getByRole('alert').filter({hasText: /tres mensajes por hora/i}).waitFor();
  comprobar(await mensaje.inputValue() === 'Corrección de prueba', 'Se perdió el mensaje al fallar');
  await enviar.click();
  await page.getByRole('heading', {name: 'Recibimos tu mensaje'}).waitFor();
  // El mismo mensaje conserva su ID, para que la base no lo guarde dos veces. La verificación sirve para un solo envío.
  comprobar(mensajes.length === 2 && mensajes[0].id === mensajes[1].id, 'El reintento cambió el ID del mensaje');
  comprobar(mensajes[0].respuesta !== mensajes[1].respuesta, 'Se reutilizó la verificación de contacto');
  comprobar(mensajes.every(m => m.respuesta.startsWith('contacto:' + m.id + ':') && m.correo === 'prueba@example.org' &&
    m.motivo === 'correccion' && m.mensaje === 'Corrección de prueba'), 'Mensaje o verificación incorrectos');
  comprobar(page.url() === sitio + '/contacto/', 'El envío modificó la dirección');
  // Misma fecha editorial, pero la primera respuesta llega tarde y ya da el paso por habilitado.
  await page.setViewportSize({width: 568, height: 320});
  await page.clock.install();
  await page.addInitScript(() => { AbortSignal.timeout = undefined; });
  const actualizado = new Date().toISOString(), aviso = i => ({
    id: 'puente-' + i, titulo: 'Puente ' + i, lugar: 'Acceso al puente', tipo: 'puente', lat: -25.3, lon: -57.5 + i / 100,
    estado: 'vigente', corte: 'total', aprox: false, detalle: 'Usá el desvío indicado. '.repeat(32), fuentes: []
  });
  let soltar, colgar = false, lecturas = 0, lista = Array.from({length: 18}, (_, i) => aviso(i));
  const inicial = new Promise(ok => { soltar = ok; });
  await page.route(sitio + '/reportes.json', async ruta => {
    const n = ++lecturas;
    if (n === 1) await inicial;
    if (colgar) return; // El navegador debe cancelar el pedido por tiempo.
    const reportes = n === 1 ? lista.map(x => ({...x, estado: 'previo'})) : lista;
    await ruta.fulfill({json: {actualizado, reportes}});
  });
  await page.goto(sitio + '/#avisos');
  await page.clock.fastForward(61000);
  const filaPuente = page.locator('#listaAvisos .fila').filter({hasText: 'Puente 12'});
  await filaPuente.waitFor();
  const descarga = () => page.waitForEvent('requestfinished', r => r.url() === sitio + '/reportes.json');
  const tardia = descarga();
  soltar();
  await tardia;
  await page.clock.runFor(50);
  comprobar(await filaPuente.isVisible(), 'La respuesta inicial ocultó el cierre');
  const posicion = () => filaPuente.evaluate(e => [e === document.activeElement, e.getBoundingClientRect().top]);
  await filaPuente.evaluate(e => { e.scrollIntoView({block: 'center'}); e.focus(); });
  const [, antes] = await posicion();
  lista = [aviso(20), ...lista];
  await page.clock.fastForward(301000);
  await page.getByText('Puente 20', {exact: true}).waitFor();
  const [foco, despues] = await posicion();
  comprobar(foco && Math.abs(antes - despues) <= 1, 'Se perdió el lugar en la lista');
  await filaPuente.click();
  const globo = page.locator('#map .leaflet-popup-content');
  await globo.waitFor();
  await page.waitForFunction(() => {
    const r = sel => document.querySelector(sel).getBoundingClientRect(), mapa = r('#map'), caja = r('.leaflet-popup-content-wrapper');
    return caja.left >= mapa.left && caja.right <= mapa.right && caja.top >= mapa.top && caja.bottom <= r('#map .leaflet-control-attribution').top;
  });
  comprobar(await globo.evaluate(e => e.scrollHeight > e.clientHeight && e.scrollWidth <= e.clientWidth), 'El aviso largo no se puede leer');
  lista = lista.map(x => x.id === 'puente-12' ? {...x, detalle: 'Desvío actualizado.'} : x);
  await page.clock.fastForward(301000);
  await globo.getByText('Desvío actualizado.').waitFor();
  await page.locator('#map .leaflet-popup-close-button').click();
  // Una copia con la misma fecha no alcanza para dar por abierto el puente.
  lista = lista.map(x => x.id === 'puente-12' ? {...x, estado: 'previo'} : x);
  const avanzar = async ms => {
    const fin = descarga();
    await page.clock.fastForward(ms);
    await fin;
    await page.clock.runFor(50);
  };
  await avanzar(301000);
  comprobar(await filaPuente.isVisible(), 'Se dio por habilitado sin confirmación');
  await avanzar(301000);
  comprobar(!await filaPuente.count(), 'No se reconoció la reapertura confirmada');
  // Sin AbortSignal.timeout también se libera la lectura y se advierte si ya pasaron doce minutos.
  colgar = true;
  const previas = lecturas;
  for (let i = 0; i < 3; i++) {
    const cancelada = page.waitForEvent('requestfailed', r => r.url() === sitio + '/reportes.json');
    await page.clock.fastForward(301000);
    await page.clock.fastForward(11000);
    await cancelada;
  }
  comprobar(lecturas > previas + 1 && /volver a leer/.test(await page.locator('#actRep').innerText()), 'Relectura bloqueada');
  colgar = false;
  await avanzar(301000);
  comprobar(!/volver a leer/.test(await page.locator('#actRep').innerText()), 'Sigue el aviso tras recuperar conexión');
  comprobar(!errores.length, errores.join(', '));
  comprobar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Desborde horizontal');
  // Al volver a Vecinales se conserva el botón y, tras una actualización, el lugar de esa celda.
  const vecinal = i => ({fila: -21854 + i, columna: -41914, incidente: 'camino', via: 'cortada',
    origen: 'manual', creado: actualizado, revision: 'aprobado'});
  reportes.splice(0, reportes.length, ...Array.from({length: 20}, (_, i) => vecinal(i)));
  await avanzar(301000);
  await page.locator('[data-estado="vecinal"]').click();
  const celda = page.locator('#listaAvisos [data-aviso="-21844/-41914"]');
  await celda.waitFor();
  const inicioFila = await celda.evaluate(e => {
    e.scrollIntoView({block: 'center'});
    e.focus();
    document.dispatchEvent(new Event('visibilitychange'));
    return document.activeElement === e && e.getBoundingClientRect().top;
  });
  comprobar(inicioFila !== false, 'Se perdió el foco al volver a la pestaña');
  reportes.unshift(vecinal(25));
  await avanzar(301000);
  await page.locator('#listaAvisos [data-aviso="-21829/-41914"]').waitFor();
  comprobar(await celda.evaluate((e, y) => document.activeElement === e && Math.abs(e.getBoundingClientRect().top - y) <= 1,
    inicioFila), 'Se perdió el foco o la posición al insertar un aviso vecinal');
  reportes.unshift({...vecinal(10), creado: new Date(Date.parse(actualizado) + 1000).toISOString()});
  await avanzar(301000);
  await page.locator('#listaAvisos li:first-child [data-aviso="-21844/-41914"]').waitFor();
  comprobar(await celda.evaluate(e => {
    const rect = e.getBoundingClientRect(), panel = document.getElementById('avisos');
    return e === document.activeElement && rect.top >= panel.querySelector('.vista-cabecera').getBoundingClientRect().bottom - 1 &&
      rect.bottom <= panel.getBoundingClientRect().bottom + 1;
  }), 'El foco quedó fuera de la pantalla al reordenarse la lista');
  // Un enlace directo solo debe pedir la vista del punto. Una coordenada inválida conserva la vista nacional.
  for (const [hash, valido] of [['-27.31800,-55.88500', true], ['99.123,200.100', false]]) {
    const nivelesBase = [];
    const observar = req => {
      const url = new URL(req.url());
      if (url.hostname === 'tile.openstreetmap.org') nivelesBase.push(+url.pathname.split('/')[1]);
    };
    page.on('request', observar);
    await page.goto(sitio + '/?prueba=' + valido + '#punto=' + hash);
    if (valido) await page.locator('#estadoTxt h2').waitFor();
    page.off('request', observar);
    comprobar(nivelesBase.length && nivelesBase.every(z => valido ? z === 16 : z <= 8), 'Descarga inicial fuera de la vista');
  }
  // En el borde de un píxel de Encarnación, redondear sin mirar la tesela cambiaba alto por sin marca.
  const anterior = page.viewportSize();
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(sitio + '/?origen=prueba#punto=-27.3177132,-55.8859052');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {value: async ({url}) => { window.enlace = url; }}));
  await page.locator('#compartir').click();
  const enlace = await page.evaluate(() => window.enlace);
  comprobar(await page.locator('#estadoTxt h2').innerText() === 'Riesgo alto', 'Píxel de prueba sin riesgo alto');
  comprobar(enlace === sitio + '/?origen=prueba#punto=-27.31771,-55.88590', 'Se compartió otro píxel');
  await page.goto(enlace);
  await page.locator('#estadoTxt h2').filter({hasText: 'Riesgo alto'}).waitFor();
  await page.locator('#cerrar').click();
  comprobar(page.url() === sitio + '/?origen=prueba#mapa', 'Al cerrar quedó un punto viejo en la URL');
  await page.goto(enlace);
  await page.locator('#estadoTxt h2').waitFor();
  await page.mouse.click(153, 198);
  await page.locator('#estadoTxt .lugar').filter({hasText: 'Punto elegido'}).waitFor();
  comprobar(page.url() === sitio + '/?origen=prueba#mapa', 'Al consultar otro punto quedó el enlace anterior');
  await page.setViewportSize(anterior);
  // La serie independiente no mueve la fecha ni el área de la simulación.
  const niveles = await (await contexto.request.get(sitio + '/crecidas/niveles.json')).json();
  const datosRios = {version: 1, lecturas: Object.fromEntries(niveles.reglas.map(r =>
    [r.id, {'2026-12-21': 4, '2026-12-22': 4.14}]))};
  let disponible = true;
  await page.route('**/datos-rios/lecturas.json', ruta => disponible
    ? ruta.fulfill({json: datosRios, headers: {'access-control-allow-origin': '*'}}) : ruta.abort());
  await page.goto(sitio + '/crecidas/#tendencia');
  await page.locator('#estadoTendencia:empty').waitFor({state: 'attached'});
  await page.locator('#play:not(:disabled)').waitFor();
  const escenario = () => page.locator('.titulos').innerText();
  const escenarioInicial = await escenario();
  comprobar((await page.locator('#listaTendencia tr').count()) === niveles.reglas.length, 'Faltan estaciones');
  comprobar((await page.locator('#cambioTendencia').innerText()).includes('+14 cm'), 'Cambio diario incorrecto');
  await page.locator('#reglaTendencia').selectOption('cde');
  disponible = false;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.locator('#estadoTendencia').filter({hasText: /guardadas/}).waitFor();
  comprobar(await page.locator('#reglaTendencia').inputValue() === 'cde', 'Cambió la estación');
  comprobar(await escenario() === escenarioInicial, 'Cambió la simulación');
  // Mientras esta pestaña espera, otra guarda el día siguiente. La respuesta tardía
  // no puede reemplazar esa lectura ni en la pantalla ni al volver a abrir sin red.
  const rios = '**/datos-rios/lecturas.json', cabeceras = {'access-control-allow-origin': '*'};
  let responder;
  const espera = new Promise(ok => { responder = ok; });
  await page.route(rios, async ruta => {
    await espera;
    await ruta.fulfill({json: datosRios, headers: cabeceras});
  }, {times: 1});
  const solicitud = page.waitForRequest(rios), terminada = page.waitForEvent('requestfinished', r => r.url().endsWith('/datos-rios/lecturas.json'));
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await solicitud;
  const otra = await contexto.newPage();
  try {
    const actual = {version: 1, revision: 2, lecturas: Object.fromEntries(niveles.reglas.map(r =>
      [r.id, {'2026-12-22': 4.14, '2026-12-23': 4.25}]))};
    await otra.route('**/*', ruta => ruta.request().url().startsWith(sitio + '/') ? ruta.continue() : ruta.abort());
    await otra.route(rios, ruta => ruta.fulfill({json: actual, headers: cabeceras}));
    await otra.goto(sitio + '/crecidas/#tendencia');
    await otra.locator('#fechaTendencia').filter({hasText: '23/12'}).waitFor();
  } finally {
    responder();
    await otra.close();
  }
  await terminada;
  await page.locator('#fechaTendencia').filter({hasText: '23/12'}).waitFor();
  comprobar(await page.locator('#reglaTendencia').inputValue() === 'cde', 'Se perdió la estación al leer la otra pestaña');
  await page.reload();
  await page.locator('#estadoTendencia').filter({hasText: /guardadas/}).waitFor();
  comprobar((await page.locator('#fechaTendencia').innerText()).includes('23/12'), 'La respuesta tardía reemplazó la copia guardada');
  // Una revisión anterior de la misma fecha tampoco puede pisar una corrección a la baja.
  const atrasada = {version: 1, revision: 1, lecturas: Object.fromEntries(niveles.reglas.map(r =>
    [r.id, {'2026-12-22': 4.14, '2026-12-23': 4.26}]))};
  await page.route(rios, ruta => ruta.fulfill({json: atrasada, headers: cabeceras}), {times: 1});
  await page.reload();
  await page.locator('#estadoTendencia').filter({hasText: /guardadas/}).waitFor();
  comprobar(/4[,.]25/.test(await page.locator('#nivelTendencia').innerText()), 'Se perdió la corrección de la misma fecha');
  // La lectura vecinal es independiente del resultado de una tesela.
  await page.route('**/comunidad/zonas.js', ruta => ruta.abort());
  await page.goto(sitio + '/?sinVecinales=1#punto=-27.31771,-55.88590');
  await page.locator('#estadoTxt h2').filter({hasText: 'Riesgo alto'}).waitFor();
  comprobar(!errores.length, errores.join(', '));
  return 'Envíos, privacidad, mapa, contacto, avisos, caminos y lecturas correctos';
}
