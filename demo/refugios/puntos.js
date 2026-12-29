// Refugios fuera de la lista municipal de Asunción, reunidos el 29/12/2026 de medios y organismos.
//   visto: última fecha en que la fuente lo nombró como refugio. Con más de 7 días pasa a «Sin confirmar».
//   aprox: la ubicación no es la del edificio exacto.  animales: no recibe personas.
export const PORTAL = 'https://emergencia.asuncion.gov.py/';
const ABC = 'ABC Color', UH = 'Última Hora';
const NAVIDAD = [ABC, 'https://www.abc.com.py/nacionales/2026/12/25/concepcion-una-navidad-diferente-fuera-de-casa-y-familias-separadas-por-inundaciones/'];
const SOLIDARIDAD = [UH, 'https://www.ultimahora.com/gesto-de-solidaridad-lleva-una-sorpresa-navidena-a-500-familias-damnificadas-en-concepcion'];
const GUIA = [ABC, 'https://www.abc.com.py/nacionales/2026/12/15/que-hacer-en-una-inundacion-albergues-rutas-cortadas-y-telefonos-de-emergencia/'];
const VILLETA = [ABC, 'https://www.abc.com.py/nacionales/2026/12/26/inundaciones-villeta-habilita-refugios-para-alberdenos-y-coordina-asistencia-integral/'];
const EMERGENCIA = [ABC, 'https://www.abc.com.py/clima/2026/12/15/declaran-emergencia-en-neembucu-ante-las-inundaciones-y-la-crecida-de-los-rios/'];
const MEC = [ABC + ', lista del MEC', 'https://www.abc.com.py/nacionales/2026/12/13/mec-habilita-59-instituciones-educativas-como-albergues-temporales-en-siete-departamentos-y-capital/'];
const COE = 'Varios refugios de Concepción están llenos. Consultá antes en el Centro de Operaciones de Emergencia, en la Casa de la Cultura.';
const ALBERDI = 'Previsto por el gobierno para las familias evacuadas de Alberdi.';
const ESCUELAS = 'El MEC habilitó las escuelas por 48 a 72 horas.';

export const PUNTOS = [
  {id: 'co-abasto', nombre: 'Futuro Mercado de Abasto', lugar: 'Concepción', lat: -23.39826, lon: -57.41891, visto: '2026-12-28', nota: COE,
    fuente: ['RDN', 'https://www.rdn.com.py/2026/12/28/damnificados-de-concepcion-reclaman-a-fretes-por-las-condiciones-de-los-banos-del-albergue']},
  {id: 'co-polideportivo', nombre: 'Polideportivo Municipal', lugar: 'Concepción', lat: -23.41349, lon: -57.43754, visto: '2026-12-25', nota: COE, fuente: NAVIDAD},
  {id: 'co-paipintos', nombre: "Cancha del Club Pa'i Pintos", lugar: 'Concepción', lat: -23.40427, lon: -57.4409, visto: '2026-12-26', nota: COE, fuente: SOLIDARIDAD},
  {id: 'co-aquinocue', nombre: 'Aquino Cué', lugar: 'Concepción', lat: -23.42143, lon: -57.43445, aprox: true, visto: '2026-12-26', nota: COE, fuente: SOLIDARIDAD},
  {id: 'co-exponorte', nombre: 'Predio de la Expo Norte (Asociación Rural)', lugar: 'Ruta PY05, Concepción', lat: -23.41129, lon: -57.3987, visto: '2026-12-21', nota: COE,
    fuente: ['ADN Digital', 'https://www.adndigital.com.py/un-desastre-concepcion-tiene-miles-de-desplazados-y-busca-mas-lugares-para-albergarlos/']},
  {id: 'co-samaniego', nombre: 'Escuela N.º 179 Arminda Samaniego', lugar: 'Concepción', lat: -23.38499, lon: -57.43725, visto: '2026-12-13', nota: ESCUELAS, fuente: MEC},
  {id: 'co-antequera', nombre: 'Escuela N.º 185 José de Antequera y Castro', lugar: 'Concepción', lat: -23.41404, lon: -57.44856, visto: '2026-12-13', nota: ESCUELAS, fuente: MEC},
  {id: 'ne-pilar-sanlorenzo', nombre: 'Colegio Nacional San Lorenzo', lugar: 'Barrio Loma Clavel, Pilar', lat: -26.87942, lon: -58.30119, visto: '2026-12-15', fuente: EMERGENCIA},
  {id: 'ne-pilar-sanramon', nombre: 'Escuela N.º 1288 San Ramón', lugar: 'Villa Paso, Pilar', lat: -26.85597, lon: -58.28802, visto: '2026-12-15', fuente: EMERGENCIA},
  {id: 'ne-pilar-juanpablo', nombre: 'Escuela N.º 7241 Juan Pablo II', lugar: 'Villa Paso, Pilar', lat: -26.83989, lon: -58.30271, visto: '2026-12-15', fuente: EMERGENCIA},
  {id: 'ne-mayormartinez', nombre: 'Colegio Nacional Coronel Manuel Chávez', lugar: 'Mayor Martínez (Ñeembucú)', lat: -27.14451, lon: -58.23321, visto: '2026-12-15', fuente: EMERGENCIA},
  {id: 'ne-villalbin', nombre: 'Asociación Ganadera de Villalbín', lugar: 'Villalbín (Ñeembucú)', lat: -27.14536, lon: -57.93389, visto: '2026-12-15', fuente: EMERGENCIA},
  {id: 'ne-cerrito', nombre: 'Colegio Nacional Cerrito', lugar: 'Cerrito (Ñeembucú)', lat: -27.34368, lon: -57.64137, visto: '2026-12-13', nota: ESCUELAS, fuente: MEC},
  {id: 'vi-arca', nombre: 'Casa de Retiro El Arca', lugar: 'Naranjaisy, Villeta', lat: -25.50077, lon: -57.5113, previsto: 640, visto: '2026-12-26', nota: ALBERDI, fuente: GUIA},
  {id: 'vi-12octubre', nombre: 'Club 12 de Octubre', lugar: 'Naranjaisy, Villeta', lat: -25.50572, lon: -57.51736, previsto: 440, visto: '2026-12-26', nota: ALBERDI, fuente: GUIA},
  {id: 'vi-avay', nombre: 'Escuela y Colegio Avay', lugar: 'Villeta', lat: -25.50611, lon: -57.51611, previsto: 240, visto: '2026-12-26', nota: ALBERDI, fuente: GUIA},
  {id: 'vi-polideportivo', nombre: 'Polideportivo Municipal de Villeta', lugar: 'Villeta', lat: -25.5146, lon: -57.55399, visto: '2026-12-26', nota: 'Habilitado por la Municipalidad de Villeta para las familias de Alberdi.', fuente: VILLETA},
  {id: 'as-mascotas', nombre: 'Refugio temporal de mascotas, ex Buen Pastor', lugar: 'Av. Choferes del Chaco, Recoleta, Asunción', lat: -25.2902, lon: -57.59142, animales: true, visto: '2026-12-14',
    nota: 'Recibe perros y gatos. No es para personas.', fuente: ['GeoResiliencia Paraguay', 'https://georesiliencia.com.py/#/l/RF-CPM69Q']}
];

// Refugios municipales donde un medio informó agua. Se borra cuando otra nota diga que bajó.
const REUBICAR = [UH, 'https://www.ultimahora.com/asuncion-crecida-del-rio-no-para-y-buscan-nuevos-predios-para-reubicar-a-mas-familias'];
export const CON_AGUA = {
  5: ['2026-12-27', REUBICAR],
  16: ['2026-12-27', REUBICAR],
  29: ['2026-12-27', REUBICAR],
  7: ['2026-12-28', [ABC, 'https://www.abc.com.py/nacionales/2026/12/28/crecida-en-asuncion-deja-1000-familias-reevacuadas-y-hay-otras-1000-por-reubicar/']]
};
