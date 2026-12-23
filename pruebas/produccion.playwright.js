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
    const leer = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    window.lecturasGPS = 0;
    navigator.geolocation.getCurrentPosition = (...args) => {
      window.lecturasGPS++;
      return leer(...args);
    };
  });
  const reportes = [];
  await page.route('**/*', async ruta => {
    const req = ruta.request(), url = req.url();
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
      return ruta.fulfill({json: reportes, headers: {'access-control-allow-origin': '*'}});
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
      return ruta.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'});
    }
    if (!url.startsWith(sitio + '/')) return ruta.abort();
    return ruta.continue();
  });

  await page.goto(sitio + '/?ejemplo', {waitUntil: 'domcontentloaded'});
  comprobar(await page.locator('head meta[name="google-adsense-account"]').getAttribute('content') ===
    'ca-pub-7832295076323576', 'Falta la verificación de AdSense');
  comprobar(await page.locator('#avisoDemo, #anuncio, .adsbygoogle, .publicidad').count() === 0, 'Quedó publicidad');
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
  const fila = page.getByRole('button', {name: /Corte parcial/i});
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
  comprobar(!errores.length, errores.join(', '));
  comprobar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Desborde horizontal');
  return 'Envío, reintento, privacidad, lista vecinal, mapa y contacto correctos';
}
