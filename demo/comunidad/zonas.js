export const vias = {
  sin_corte: 'Sin corte',
  parcial: 'Corte parcial',
  cortada: 'Corte total'
};
export const incidentes = {
  camino: 'Calle o ruta',
  puente: 'Puente',
  barrio: 'Barrio',
  vivienda: 'Vivienda'
};

// En Paraguay, una celda mide aprox. 139 × 131–140 m. Incluso una esquina
// queda a menos de 100 m del centro. La precisión del sensor es independiente.
export function zonaGPS({ latitude, longitude, accuracy }) {
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100) {
    throw new Error('La precisión supera los 100 m. Activá la ubicación precisa y volvé a intentar.');
  }
  if (!(latitude >= -28 && latitude <= -19 && longitude >= -63 && longitude <= -54)) {
    throw new Error('Tu ubicación está fuera del área de reportes de Paraguay.');
  }
  return celda(latitude, longitude);
}

export const celda = (lat, lng) => ({ fila: Math.round(lat * 800), columna: Math.round(lng * 750) });
export const centro = ({ fila, columna }) => [fila / 800, columna / 750];
export const horaPY = fecha => new Date(fecha).toLocaleString('es-PY', {
  timeZone: 'America/Asuncion', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: false
});
