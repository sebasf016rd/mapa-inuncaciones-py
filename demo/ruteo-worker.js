// Corre ruteo.js fuera de la página, para que el mapa no se trabe mientras se busca. Lo usa llegar.js.
import { buscadorDelSitio } from './ruteo.js';

const buscador = buscadorDelSitio();
let ultimo = 0;
// `accion` es la función del buscador que se pide. Una búsqueda nueva deja sin efecto a la anterior.
onmessage = async ({data: {id, accion, dato}}) => {
  if (accion === 'buscar') ultimo = id;
  try {
    postMessage({id, respuesta: await buscador[accion](dato, () => id === ultimo)});
  } catch (error) {
    postMessage({id, error: error.codigo || String(error)});
  }
};
