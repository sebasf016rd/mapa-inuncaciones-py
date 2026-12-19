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
  if (!enArea(latitude, longitude)) throw new Error('Tu ubicación está fuera del área de reportes de Paraguay.');
  return celda(latitude, longitude);
}

export const enArea = (lat, lng) => lat >= -28 && lat <= -19 && lng >= -63 && lng <= -54;

export const celda = (lat, lng) => ({ fila: Math.round(lat * 800), columna: Math.round(lng * 750) });
export const centro = ({ fila, columna }) => [fila / 800, columna / 750];

// Lectura pública de los reportes. Solo puede nombrar columnas que el público tiene permiso de leer:
// con otra (id, por ejemplo) Supabase rechaza todo el pedido. verificar-base.mjs prueba esta misma lectura.
export const lecturaReportes = 'select=fila,columna,incidente,via,origen,creado,revision&order=creado.desc';
