// Con el sitio de producción servido en http://127.0.0.1:8787 y un navegador limpio.
async page => {
  const sitio = 'http://127.0.0.1:8787';
  const comprobar = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  page.setDefaultTimeout(10000);

  const ahora = new Date().toISOString();
  const hoy = ahora.slice(0, 10);
  const reportes = {
    actualizado: ahora,
    reportes: [
      {
        id: 'corte-1', titulo: 'Ruta PY01 cortada', lugar: 'San Lorenzo', tipo: 'ruta',
        lat: -25.34, lon: -57.51, estado: 'vigente', corte: 'total', aprox: false,
        fecha: hoy, detalle: 'Corte total por raudal.', fuentes: []
      },
      {
        id: 'corte-2', titulo: 'Puente inundado', lugar: 'Encarnación', tipo: 'puente',
        lat: -27.33, lon: -55.86, estado: 'vigente', corte: 'parcial', aprox: false,
        fecha: hoy, detalle: 'Paso limitado.', fuentes: []
      },
      {
        id: 'previo-1', titulo: 'Desborde resuelto', lugar: 'Concepción', tipo: 'barrio',
        lat: -23.40, lon: -57.44, estado: 'previo', aprox: false,
        fecha: hoy, detalle: 'Agua en descenso.', fuentes: []
      }
    ]
  };

  await page.route('**/*', async ruta => {
    const req = ruta.request(), url = req.url(), p = new URL(url).pathname;
    if (url.startsWith('https://challenges.cloudflare.com/turnstile/v0/api.js')) {
      return ruta.fulfill({contentType: 'text/javascript', body: 'window.turnstile={render(){return 1},remove(){}}'});
    }
    const hora = Number(p.match(/\/gfs\/(\d+)\.json$/)?.[1]);
    if (hora) {
      return ruta.fulfill({json: {hora, ciclo: (hora - 1) * 3600, nx: 2, ny: 2, norte: -10, oeste: -70, paso: 24,
        u: [0, 0, 0, 0], v: [0, 0, 0, 0], sol: [0, 0, 0, 0], mm: [0, 0, 0, 0], t: [250, 250, 250, 250]}});
    }
    if (url === sitio + '/reportes.json') return ruta.fulfill({json: reportes});
    if (url === sitio + '/api/refugios') return ruta.fulfill({json: {fecha: '2000-01-01', lista: []}});
    if (url.includes('.supabase.co/')) {
      return ruta.fulfill({json: [], headers: {'access-control-allow-origin': '*', 'access-control-expose-headers': 'Date', date: new Date().toUTCString()}});
    }
    if (req.resourceType() === 'image' && !url.startsWith(sitio + '/')) {
      return ruta.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'});
    }
    if (!url.startsWith(sitio + '/')) return ruta.abort();
    return ruta.continue();
  });

  const abrirCapas = async () => {
    const lista = page.locator('#map .leaflet-control-layers-expanded');
    const boton = page.locator('#map .leaflet-control-layers-toggle');
    if (!await lista.isVisible()) await boton.hover({force: true});
    if (!await lista.isVisible()) await boton.click();
    await lista.waitFor();
    return lista;
  };
  const cerrarCapas = async () => {
    const lista = page.locator('#map .leaflet-control-layers-expanded');
    if (await lista.isVisible()) {
      await page.mouse.move(1, 1);
      if (await lista.isVisible()) await page.mouse.click(20, 200);
      await lista.waitFor({state: 'hidden'});
    }
  };
  const casilla = nombre => page.locator('#map .leaflet-control-layers label').filter({hasText: nombre}).locator('input');

  await page.setViewportSize({width: 390, height: 844});
  await page.goto(sitio + '/', {waitUntil: 'networkidle'});
  await page.locator('#chipCortes').filter({hasText: 'Cortes · 2'}).waitFor();
  await page.locator('#chipRefugios:not([hidden])').waitFor();
  await page.locator('#chipDonaciones:not([hidden])').waitFor();

  comprobar(await page.locator('#q').getAttribute('placeholder') === 'Buscá dirección o tocá el mapa', 'Placeholder incorrecto');
  comprobar(await page.locator('.pestanas a[href*="contacto"]').count() === 0, 'Contacto no debe seguir en la barra inferior');
  comprobar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Desborde horizontal a 390 px');

  // Avisos previos, Refugios y Donaciones inician apagados en celular vertical; Cortes inicia activo.
  comprobar(await page.locator('#chipCortes').getAttribute('aria-pressed') === 'true', 'Cortes debe iniciar activo');
  comprobar(await page.locator('#chipRefugios').getAttribute('aria-pressed') === 'false', 'Refugios debe iniciar apagado en móvil');
  comprobar(await page.locator('#chipDonaciones').getAttribute('aria-pressed') === 'false', 'Donaciones debe iniciar apagado en móvil');
  comprobar(await page.locator('#map .aviso.previo').count() === 0, 'Avisos previos no debe dibujarse al inicio');
  comprobar(await page.locator('#map .refugio, #map .donacion').count() === 0, 'Ayuda no debe dibujarse al inicio en móvil');

  await abrirCapas();
  comprobar(await casilla('Avisos vigentes').isChecked(), 'Avisos vigentes debe estar marcado');
  comprobar(!await casilla('Avisos previos').isChecked(), 'Avisos previos debe iniciar desmarcado');
  comprobar(!await casilla('Refugios').isChecked(), 'Refugios debe iniciar desmarcado en móvil');
  comprobar(!await casilla('Puntos de donación').isChecked(), 'Donaciones debe iniciar desmarcado en móvil');
  await cerrarCapas();

  // Sincronización bidireccional entre chips y Capas.
  await page.locator('#chipRefugios').click();
  comprobar(await page.locator('#chipRefugios').getAttribute('aria-pressed') === 'true', 'Chip Refugios no se activó');
  await page.locator('#map .refugio').first().waitFor();
  await abrirCapas();
  comprobar(await casilla('Refugios').isChecked(), 'Capas no reflejó chip Refugios');
  await casilla('Refugios').click();
  comprobar(await page.locator('#chipRefugios').getAttribute('aria-pressed') === 'false', 'Chip Refugios no se sincronizó al desmarcar Capas');
  await cerrarCapas();
  comprobar(await page.locator('#map .refugio').count() === 0, 'Refugios siguió dibujado al apagar');

  await page.locator('#chipDonaciones').click();
  comprobar(await page.locator('#chipDonaciones').getAttribute('aria-pressed') === 'true', 'Chip Donaciones no se activó');
  await page.locator('#map .donacion').first().waitFor();
  await page.locator('#chipDonaciones').click();
  comprobar(await page.locator('#chipDonaciones').getAttribute('aria-pressed') === 'false', 'Chip Donaciones no se desactivó');

  await page.locator('#chipCortes').click();
  comprobar(await page.locator('#chipCortes').getAttribute('aria-pressed') === 'false', 'Chip Cortes no se desactivó');
  await abrirCapas();
  comprobar(!await casilla('Avisos vigentes').isChecked(), 'Capas no reflejó chip Cortes');
  await casilla('Avisos vigentes').click();
  comprobar(await page.locator('#chipCortes').getAttribute('aria-pressed') === 'true', 'Chip Cortes no se reactivó desde Capas');
  await cerrarCapas();

  // Abrir un aviso previo desde la pestaña Avisos enciende la capa y muestra el globo.
  await page.locator('.pestanas a[href="#avisos"]').click();
  await page.getByRole('button', {name: /Previos/i}).click();
  await page.getByRole('button', {name: /Desborde resuelto/i}).click();
  await page.locator('#map .leaflet-popup-content h3').filter({hasText: 'Desborde resuelto'}).waitFor();
  await page.locator('#map .leaflet-popup-close-button').click();
  await abrirCapas();
  comprobar(await casilla('Avisos previos').isChecked(), 'Abrir un aviso previo debe encender su capa');
  await cerrarCapas();

  // Fuentes plegables detrás del botón i, con Esri Paraguay y OpenStreetMap a un toque.
  comprobar(await page.locator('#map .leaflet-control-attribution').isHidden(), 'La atribución fija debe ocultarse en móvil');
  comprobar(await page.locator('#botonFuentes').isVisible(), 'Falta el botón de fuentes');
  comprobar(await page.locator('#botonFuentes').getAttribute('aria-expanded') === 'false', 'Fuentes debe iniciar cerrado');
  comprobar(await page.evaluate(() => {
    const b = document.getElementById('botonFuentes').getBoundingClientRect();
    const l = document.querySelector('.leyenda').getBoundingClientRect();
    const yo = document.getElementById('yo').getBoundingClientRect();
    const items = [...document.querySelectorAll('#niveles-mapa span')].map(e => e.getBoundingClientRect().top);
    return l.left >= b.right && Math.round(yo.width) === 48 && Math.round(yo.height) === 48 &&
      Math.max(...items) - Math.min(...items) <= 2;
  }), 'Geometría inferior móvil incorrecta a 390 px');

  await page.locator('#botonFuentes').click();
  await page.locator('#panelFuentes').waitFor();
  comprobar(await page.locator('#yo').isHidden(), 'Mi ubicación no debe tapar panelFuentes');
  comprobar(await page.locator('#botonFuentes').getAttribute('aria-expanded') === 'true', 'aria-expanded no pasó a true');
  const textoFuentes = await page.locator('#panelFuentes').innerText();
  for (const esperado of ['OpenStreetMap', 'ESA WorldCover', 'Sebastián Fernández Romero', 'Steven Kuo', 'Municipalidad de Asunción', 'Esri Paraguay', '911']) {
    comprobar(textoFuentes.includes(esperado), 'Falta crédito en panelFuentes: ' + esperado);
  }
  comprobar(await page.locator('#textoFuentes a[href*="esri-paraguay"]').count() === 1, 'Falta enlace a Esri Paraguay');
  comprobar(await page.locator('#panelFuentes a[href="contacto/"]').isVisible(), 'Falta enlace a Contacto en fuentes');
  await page.keyboard.press('Escape');
  await page.locator('#panelFuentes').waitFor({state: 'hidden'});
  comprobar(await page.evaluate(() => document.activeElement?.id === 'botonFuentes'), 'Escape no devolvió el foco al botón i');

  // Cambiar a Satélite actualiza el crédito del mapa base en #panelFuentes.
  await abrirCapas();
  await casilla('Satélite').click();
  await cerrarCapas();
  await page.locator('#botonFuentes').click();
  comprobar((await page.locator('#textoFuentes').innerText()).includes('Imágenes © Esri'), 'No se actualizó crédito a Satélite');
  await page.locator('#cerrarFuentes').click();
  await page.locator('#panelFuentes').waitFor({state: 'hidden'});
  comprobar(await page.evaluate(() => document.activeElement?.id === 'botonFuentes'), 'Cerrar fuentes no devolvió el foco');

  // Barra inferior estilo etiqueta activa en 390 px y 320 px (incluso con 5 pestañas y luz.css cargada).
  await page.evaluate(() => new Promise((ok, mal) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'comunidad/luz.css';
    l.onload = ok;
    l.onerror = mal;
    document.head.append(l);
  }));
  for (const [width, height] of [[390, 844], [320, 568]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => { document.getElementById('pestanaLuz').hidden = false; });
    for (const hash of ['#mapa', '#avisos', '#reportar', '#pronostico']) {
      await page.locator(`.pestanas a[href="${hash}"]`).click();
      await page.locator(`.pestanas a[href="${hash}"][aria-current="page"]`).waitFor();
      const ok = await page.evaluate(h => {
        const nav = document.querySelector('.pestanas');
        if (nav.getBoundingClientRect().height > 60) return 'alto:' + Math.round(nav.getBoundingClientRect().height);
        if (document.documentElement.scrollWidth > innerWidth || nav.scrollWidth > nav.clientWidth + 1) return 'overflow';
        for (const a of nav.querySelectorAll('a:not([hidden])')) {
          const r = a.getBoundingClientRect();
          if (r.left < -1 || r.right > innerWidth + 1) return 'fuera:' + a.hash;
          const et = a.querySelector('.etiqueta').getBoundingClientRect();
          if (a.hash === h) {
            if (et.width < 20 || et.height > 26) return 'activa:' + a.hash;
            if (h === '#avisos') {
              const badge = document.getElementById('numAvisos').getBoundingClientRect();
              if (badge.width > 0 && badge.right > et.left + 1) return 'badge-tapa-etiqueta';
            }
          } else if (et.width > 2) return 'inactiva-visible:' + a.hash;
        }
        return 'ok';
      }, hash);
      comprobar(ok === 'ok', `Pestañas a ${width}px en ${hash}: ${ok}`);
    }
    await page.locator('.pestanas a[href="#mapa"]').click();
    comprobar(await page.evaluate(() => {
      const b = document.getElementById('botonFuentes').getBoundingClientRect();
      const l = document.querySelector('.leyenda').getBoundingClientRect();
      const items = [...document.querySelectorAll('#niveles-mapa span')].map(e => e.getBoundingClientRect().top);
      return l.left >= b.right && Math.max(...items) - Math.min(...items) <= 2;
    }), `Leyenda en una línea falló a ${width}px`);
  }

  // Escritorio: Refugios y Donaciones inician activos, Avisos previos apagado, créditos clásicos y chips ocultos.
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto(sitio + '/', {waitUntil: 'networkidle'});
  await page.locator('#map .refugio').first().waitFor();
  await page.locator('#map .donacion').first().waitFor();
  comprobar(await page.locator('#map .aviso.previo').count() === 0, 'Avisos previos debe iniciar apagado también en escritorio');
  comprobar(await page.locator('#botonFuentes').isHidden(), 'Botón i debe ocultarse en escritorio');
  comprobar(await page.locator('#map .leaflet-control-attribution').isVisible(), 'Créditos clásicos deben verse en escritorio');
  comprobar(await page.locator('#chipCortes').isHidden(), 'Los chips deben ocultarse en escritorio');
  comprobar(await page.locator('#yo .solo-panel').isVisible(), 'Mi ubicación debe mostrar su texto en escritorio');
  comprobar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Desborde horizontal en escritorio');

  comprobar(!errores.length, errores.join(', '));
  return 'Móvil, chips, fuentes plegables, barra activa y escritorio verificados';
}
