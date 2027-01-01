// preparar.py agrega este texto al final de la página del mapa. GitHub Pages no lo lleva porque no publica sw.js.
// Cuando hay una versión nueva, la página se recarga sola si todavía nadie la tocó; si ya se la está usando,
// el cambio queda para la próxima vez que se abra. Con ahorro de datos no se instala uno nuevo si todavía no existe.
const guardada = !!navigator.serviceWorker?.controller;
if ('serviceWorker' in navigator && (!ahorrarDatos || guardada)) {
  const sw = navigator.serviceWorker;
  let tocada = false, recargando = false;
  for (const evento of ['pointerdown', 'keydown', 'input']) {
    addEventListener(evento, () => { tocada = true; }, {capture: true, once: true});
  }
  const boton = document.getElementById('actualizarMapa');
  boton.onclick = () => location.reload();
  sw.addEventListener('controllerchange', () => {
    if (!guardada || recargando) return;
    if (tocada) {
      boton.hidden = false;
      return;
    }
    recargando = true;
    location.reload();
  });
  let comprobando = false, ultima = 0;
  async function comprobar() {
    if (comprobando || recargando) return;
    comprobando = true;
    ultima = Date.now();
    try {
      const registro = guardada && await sw.getRegistration();
      if (registro) await registro.update();
      else if (!ahorrarDatos) await sw.register('sw.js');
    } catch {
      // Sin red sigue disponible la última copia completa.
    } finally {
      comprobando = false;
    }
  }
  addEventListener('load', comprobar);
  if (guardada) {
    const alVolver = () => {
      if (!document.hidden && Date.now() - ultima >= 60000) return comprobar();
    };
    document.addEventListener('visibilitychange', alVolver);
    addEventListener('pageshow', e => { if (e.persisted) alVolver(); });
    addEventListener('online', comprobar);
  }
}
