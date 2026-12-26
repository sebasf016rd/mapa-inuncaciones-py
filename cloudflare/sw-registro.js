// preparar.py agrega este texto al final de la página del mapa. GitHub Pages no lo lleva porque no publica sw.js.
// Cuando hay una versión nueva, la página se recarga sola si todavía nadie la tocó; si ya se la está usando,
// el cambio queda para la próxima vez que se abra. Con ahorro de datos no se instala uno nuevo si todavía no existe.
const guardada = !!navigator.serviceWorker?.controller;
if ('serviceWorker' in navigator && (!ahorrarDatos || guardada)) {
  const sw = navigator.serviceWorker;
  let tocada = false, pedido = false, recargando = false;
  for (const evento of ['pointerdown', 'keydown']) {
    addEventListener(evento, () => { tocada = true; }, {capture: true, once: true});
  }
  const activar = nueva => {
    if (!guardada || tocada) return;
    pedido = true;
    nueva.postMessage('activar');
  };
  const seguir = nueva => {
    if (!nueva) return;
    if (nueva.state === 'installed') return activar(nueva);
    nueva.addEventListener('statechange', () => {
      if (nueva.state === 'installed') activar(nueva);
    });
  };
  sw.addEventListener('controllerchange', () => {
    if (guardada && !recargando && (pedido || !tocada)) {
      recargando = true;
      location.reload();
    }
  });
  addEventListener('load', () => (ahorrarDatos ? sw.getRegistration() : sw.register('sw.js')).then(registro => {
    if (!registro) return;
    if (registro.waiting) activar(registro.waiting);
    if (registro.installing) seguir(registro.installing);
    registro.addEventListener('updatefound', () => seguir(registro.installing));
  }).catch(() => {}));
}
