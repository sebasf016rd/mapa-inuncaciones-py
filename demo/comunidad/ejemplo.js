// Reportes inventados para mostrar cómo se ve el mapa con muchos avisos. No se guardan ni se publican.
// [latitud, longitud, incidente, paso, horas desde el envío, verificado]
const FILAS = [
  [-27.3462, -55.8560, 'camino', 'cortada', .3, 0], [-27.3462, -55.8560, 'vivienda', 'cortada', .8, 1],
  [-27.3462, -55.8560, 'camino', 'parcial', 1.9, 1], [-27.3462, -55.8560, 'barrio', 'parcial', 3.2, 0],
  [-27.3475, -55.8560, 'vivienda', 'cortada', .6, 0], [-27.3475, -55.8547, 'camino', 'parcial', 1.1, 0],
  [-27.3505, -55.8520, 'barrio', 'cortada', 2.4, 1], [-27.3505, -55.8520, 'vivienda', 'cortada', 2.9, 0],
  [-27.3412, -55.8600, 'camino', 'parcial', 4.5, 0], [-27.3305, -55.8640, 'camino', 'sin_corte', 6, 0],
  [-27.3560, -55.8440, 'puente', 'parcial', 1.4, 1], [-27.3560, -55.8440, 'puente', 'cortada', .4, 0],
  [-27.3230, -55.8330, 'camino', 'cortada', 5.1, 0], [-27.3245, -55.8330, 'vivienda', 'parcial', 5.8, 0],
  [-27.3050, -55.8260, 'barrio', 'parcial', 9, 0], [-27.3700, -55.8200, 'camino', 'cortada', 12, 1],
  [-27.3370, -55.7850, 'camino', 'parcial', 7.5, 0], [-27.2950, -55.7900, 'puente', 'cortada', 16, 0],
  [-27.1700, -56.2370, 'camino', 'cortada', 3.6, 1], [-27.1715, -56.2370, 'vivienda', 'parcial', 4.1, 0],
  [-27.0800, -55.6400, 'camino', 'parcial', 20, 0], [-27.0350, -55.5500, 'puente', 'sin_corte', 26, 0]
];

const PRUEBAS = 'mapa-inuncaciones-py/demo/v1';
const recientes = () => {
  try {
    const lista = JSON.parse(sessionStorage.getItem(PRUEBAS) || '[]');
    return Array.isArray(lista) ? lista.filter(r => Date.now() - Date.parse(r.creado) < 48 * 3600000) : [];
  } catch {
    return [];
  }
};

export const titulo = 'Reportes inventados';
export const privacidad = 'Solo vos ves tu prueba en esta pestaña. La foto y el texto no se envían ni se guardan.';
export const boton = 'Probar reporte';
export const exito = 'Prueba completada. Solo vos ves este reporte en esta pestaña.';
export const error = 'No pudimos guardar la prueba en esta pestaña. Permití el almacenamiento del sitio y probá de nuevo.';

export function borrar() {
  try { sessionStorage.removeItem(PRUEBAS); } catch {}
}

export function guardar(reporte) {
  sessionStorage.setItem(PRUEBAS, JSON.stringify([...recientes(), { ...reporte, creado: new Date().toISOString(), revision: 'pendiente' }]));
  return true;
}

export const reportes = () => FILAS.map(([lat, lng, incidente, via, horas, verificado]) => ({
  fila: Math.round(lat * 800), columna: Math.round(lng * 750), incidente, via, origen: 'manual',
  creado: new Date(Date.now() - horas * 3600000).toISOString(), revision: verificado ? 'aprobado' : 'pendiente'
})).concat(recientes());
