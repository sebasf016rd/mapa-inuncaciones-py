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

// Todos los reportes vigentes de una zona, con el peor primero. Uno nuevo sin corte no tapa un corte anterior:
// si se contradicen, se dice.
export function resumirZona(reportes, ahora = Date.now()) {
  const orden = r => ({cortada: 3, parcial: 2, sin_corte: 0})[r.via] ?? 1;
  const actuales = reportes.filter(r => ahora - Date.parse(r.creado) < 48 * 3600000)
    .sort((a, b) => orden(b) - orden(a) || (b.revision === 'aprobado') - (a.revision === 'aprobado') || Date.parse(b.creado) - Date.parse(a.creado));
  if (!actuales.length) return null;
  const estados = [...new Set(actuales.map(r => r.via))];
  return {peor: Object.hasOwn(vias, actuales[0].via) ? actuales[0].via : 'desconocido', reportes: actuales,
    contradictorio: estados.length > 1 && estados.includes('sin_corte')};
}
