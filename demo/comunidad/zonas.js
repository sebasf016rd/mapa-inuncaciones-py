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

// El teléfono puede cambiar de hora mientras la página está abierta. Si el contador se
// detuvo al dormir, solo otra respuesta del servidor puede confirmar cuánto tiempo pasó.
export function relojLectura(fecha, {reloj = Date.now(), contador = performance.now(), incierto = false} = {}) {
  return {
    servidor: Number.isFinite(fecha) ? fecha : reloj,
    get edad() { return Math.max(0, performance.now() - contador); },
    get ahora() { return this.servidor + this.edad; },
    get incierto() {
      // Volver a ajustar el reloj no confirma una lectura que ya quedó en duda.
      return incierto ||= Math.abs(Date.now() - reloj - this.edad) > 2000;
    }
  };
}

const VISIBLES = 4;  // Reportes que se muestran de cada zona. Los destacados entran siempre.
// Los reportes de una zona y qué dicen en conjunto. Uno nuevo sin corte no tapa un corte anterior, ni un corte viejo tapa
// uno verificado después: si se contradicen se muestran los dos, primero el más nuevo.
// El mapa ya descarta las filas vencidas según la hora de la respuesta de la base.
export function resumirZona(reportes) {
  const gravedad = r => ({cortada: 3, parcial: 2, sin_corte: 0})[r.via] ?? 1;
  const fecha = r => Date.parse(r.creado), verificado = r => r.revision === 'aprobado';
  const actuales = [...reportes].sort((a, b) => fecha(b) - fecha(a));
  if (!actuales.length) return null;
  const [principal] = [...actuales].sort((a, b) => gravedad(b) - gravedad(a) || verificado(b) - verificado(a));
  const peorNuevo = actuales.find(r => gravedad(r) === gravedad(principal));
  const leves = actuales.filter(r => gravedad(r) < gravedad(principal));
  // Un revisor confirmó algo menos grave después del último reporte grave.
  const mejora = leves.find(r => verificado(r) && fecha(r) > fecha(peorNuevo)), mejoro = !!mejora;
  const libres = leves.filter(r => r.via === 'sin_corte'), contradictorio = mejoro || libres.length > 0;
  // Lo que no puede faltar: el último reporte, el último grave, el grave verificado, el que lo mejora y uno sin corte.
  const destacados = actuales.filter(r => [actuales[0], peorNuevo, principal, mejora, libres.find(verificado) || libres[0]].includes(r));
  return {peor: Object.hasOwn(vias, principal.via) ? principal.via : 'desconocido', principal, contradictorio, mejoro, destacados, visibles: Math.max(VISIBLES, destacados.length),
    verificado: contradictorio ? destacados.every(verificado) : verificado(principal), reportes: [...destacados, ...actuales.filter(r => !destacados.includes(r))]};
}
