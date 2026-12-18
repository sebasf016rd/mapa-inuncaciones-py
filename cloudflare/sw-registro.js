// preparar.py agrega este texto al final de la página del mapa. GitHub Pages no lo lleva porque no publica sw.js.
// Cuando hay una versión nueva, la página se recarga sola si todavía nadie la tocó; si ya se la está usando,
// el cambio queda para la próxima vez que se abra. Con ahorro de datos no se guarda nada: serían descargas de más.
if ('serviceWorker' in navigator && !ahorrarDatos) {
  const sw = navigator.serviceWorker, guardada = !!sw.controller;
  let tocada = false, pedido = false;
  for (const evento of ['pointerdown', 'keydown']) {
    addEventListener(evento, () => { tocada = true; }, {capture: true, once: true});
  }
  const activar = nueva => {
    if (!guardada || tocada) return;
    pedido = true;
    nueva.postMessage('activar');
  };
  sw.addEventListener('controllerchange', () => {
    if (guardada && (pedido || !tocada)) location.reload();
  });
  addEventListener('load', () => sw.register('sw.js').then(registro => {
    if (registro.waiting) activar(registro.waiting);
    registro.addEventListener('updatefound', () => {
      const nueva = registro.installing;
      nueva.addEventListener('statechange', () => {
        if (nueva.state === 'installed') activar(nueva);
      });
    });
  }).catch(() => {}));
}
