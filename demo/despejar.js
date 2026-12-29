// Mientras se mueve o acerca el mapa, los controles que lo tapan se desvanecen (ver .moviendo en app.css).
// Flotan sobre el mapa, así que al ocultarlos no cambia de tamaño ni salta.
const ESPERA = 500; // Evita parpadeos entre un gesto y el siguiente.

export function despejar(mapa) {
  const clases = document.body.classList;
  let empezar, volver;
  const ocultar = () => {
    clearTimeout(empezar);
    clearTimeout(volver);
    clases.add('moviendo');
    // Cierra el teclado del celular si quedó abierto en el buscador.
    if (document.activeElement?.id === 'q') document.activeElement.blur();
  };
  const mostrar = () => {
    clearTimeout(empezar);
    clearTimeout(volver);
    clases.remove('moviendo');
  };
  mapa.on('dragstart', ocultar);
  // Un cambio de zoom sin animación (buscar, abrir un aviso) termina en el acto y no oculta nada.
  mapa.on('zoomstart', () => { clearTimeout(empezar); empezar = setTimeout(ocultar); });
  mapa.on('moveend', () => {
    clearTimeout(empezar);
    clearTimeout(volver);
    volver = setTimeout(mostrar, ESPERA);
  });
  mapa.on('unload', mostrar);
  return mostrar;
}
