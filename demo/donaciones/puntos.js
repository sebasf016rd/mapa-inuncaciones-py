// Lugares que reciben donaciones, extraídos el 29/12/2026 del tablero «Locales de donaciones» de Esri Paraguay.
// Cómo se armó la lista, qué quedó afuera y cómo actualizarla: LEEME.md, en esta carpeta.
//   visto: última fecha en que una fuente lo dio por activo.  hasta: último día anunciado. Después deja de mostrarse.
//   fuente: [nombre, dirección] de una confirmación aparte de Esri Paraguay.  aprox: la ubicación no está verificada.
export const TABLERO = 'https://esri-paraguay.maps.arcgis.com/apps/dashboards/39a0fdc36c874b05ac6f43f8964d7104';
const MUNI = ['Municipalidad de Asunción', 'https://www.asuncion.gov.py/area-social/ciudadania-es-convocada-a-colaborar-con-donaciones-para-las-familias-afectadas-por-la-emergencia'];
const NACION = ['La Nación', 'https://www.lanacion.com.py/pais/2026/12/29/corte-suprema-municipalidad-de-asuncion-y-una-impulsan-colectas-para-familias-damnificadas/'];
const HOY = ['Hoy', 'https://www.hoy.com.py/nacionales/2026/12/09/habilitan-tres-puntos-en-asuncion-para-recibir-donaciones-para-damnificados-por-el-temporal'];
const PASTORAL = ['Última Hora', 'https://www.ultimahora.com/pastoral-social-arquidiocesana-continua-recibiendo-donaciones-en-el-ex-seminario-metropolitano'];
const SIN_ROPA = 'La Municipalidad pidió no llevar más ropa (29/12).';
const URGENTE = 'Medicamentos, agua y pañales';
const BASICO = 'Alimentos no perecederos, higiene, limpieza, frazadas y sábanas';

export const PUNTOS = [
  {id: 'web-1', nombre: 'Municipalidad de Asunción, Bloque C', lugar: 'Av. Mariscal López 5556, Asunción', lat: -25.30455, lon: -57.56047,
    recibe: BASICO, nota: SIN_ROPA, visto: '2026-12-15', fuente: MUNI},
  {id: 'web-2', nombre: 'Centro Paraguayo Japonés', lugar: 'Julio Correa y Domingo Portillo, Asunción', lat: -25.27296, lon: -57.56457,
    recibe: URGENTE, nota: SIN_ROPA, visto: '2026-12-29', hasta: '2027-01-31', fuente: NACION},
  {id: 'web-3', nombre: 'Centro Municipal N.º 5 Koeti', lugar: 'Plaza de la Democracia, Oliva e/ Independencia Nacional y Nuestra Señora de la Asunción', lat: -25.283588, lon: -57.634703,
    recibe: BASICO, nota: SIN_ROPA, visto: '2026-12-15', fuente: MUNI},
  {id: 'web-4', nombre: 'Centro Municipal N.º 7 Marangatu', lugar: 'Av. General Santos casi Intendentes Militares, Asunción', lat: -25.27974, lon: -57.60983,
    recibe: BASICO, nota: SIN_ROPA, visto: '2026-12-15', fuente: MUNI},
  {id: 'web-5', nombre: 'Manzana de la Rivera', lugar: 'Ayolas e/ Benjamín Constant y El Paraguayo Independiente, Asunción', lat: -25.27813, lon: -57.63785,
    recibe: URGENTE, nota: SIN_ROPA, visto: '2026-12-29', hasta: '2027-01-31', fuente: NACION},
  {id: 'web-7', nombre: 'Ex COPACO, Puerto Botánico', lugar: 'Predio Ex COPACO, Asunción', lat: -25.244959, lon: -57.580473, aprox: true,
    visto: '2026-12-09', fuente: HOY},
  {id: 'web-8', nombre: 'Ex autocine de la Costanera Norte', lugar: 'A unos 200 m de Av. General Santos, Asunción', lat: -25.274411, lon: -57.61626, aprox: true,
    visto: '2026-12-09', fuente: HOY},
  {id: 'enc-1', nombre: 'Municipalidad de Filadelfia', lugar: 'Filadelfia', lat: -22.36061, lon: -60.02627,
    recibe: 'Alimentos no perecederos, ropa, frazadas e higiene', horario: 'Mañana y tarde', visto: '2026-12-12'},
  {id: 'enc-6', nombre: 'MUCI, Museo de Ciencias', lugar: 'Complejo Textilia, Av. General Santos, Asunción', lat: -25.27966, lon: -57.608333,
    recibe: 'Alimentos no perecederos, agua, ropa y medicamentos', horario: 'Mañana y tarde', visto: '2026-12-12'},
  {id: 'enc-7', nombre: 'PC Sole Asu', lugar: 'Cerca del Colegio Internacional, Asunción', lat: -25.290461, lon: -57.616457,
    recibe: 'Alimentos no perecederos, agua, ropa, frazadas e higiene', horario: 'Mañana, tarde y noche', visto: '2026-12-13'},
  {id: 'enc-8', nombre: 'Ava Mariscal López', lugar: 'Casi en frente a Luminotecnia', lat: -25.299331, lon: -57.569706,
    recibe: 'Alimentos no perecederos y agua', horario: 'Mañana y tarde', visto: '2026-12-13'},
  {id: 'enc-9', nombre: 'RI 14, Regimiento de Infantería', lugar: 'Asunción', lat: -25.298864, lon: -57.656144,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana y tarde',
    nota: 'Coordiná antes con la organización CAMSAT para que la ayuda llegue a todas las familias.', visto: '2026-12-13'},
  {id: 'enc-10', nombre: 'HA Paraguay', lugar: 'Referencia: «HA Paraguay, stock de Avelino»', lat: -25.356622, lon: -57.550941,
    recibe: 'Agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana, tarde y noche',
    nota: 'Avisá antes de llevar.', visto: '2026-12-13'},
  {id: 'enc-12', nombre: 'Los Estrellados del Movimiento Peregrino', lugar: 'Barrio Campo Grande, Luque', lat: -25.28027, lon: -57.5304,
    recibe: 'Alimentos no perecederos, ropa, frazadas e higiene', horario: '24 horas', nota: 'También ofrecen pasar a buscar.', visto: '2026-12-13'},
  {id: 'enc-13', nombre: 'Casa del Pueblo, Partido Febrerista', lugar: 'A tres cuadras de Plaza Italia, Asunción', lat: -25.286555, lon: -57.641264,
    recibe: 'Alimentos, agua, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana y tarde', visto: '2026-12-13'},
  {id: 'enc-14', nombre: 'Colegio Cristo Rey', lugar: 'Entrada principal sobre Av. Ygatymí, Asunción', lat: -25.286994, lon: -57.646505,
    recibe: 'Alimentos no perecederos y ropa', horario: 'Mañana y tarde', visto: '2026-12-14'},
  {id: 'enc-15', nombre: 'TECHO Itapúa', lugar: 'Encarnación', lat: -27.3258, lon: -55.859388,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana y tarde', visto: '2026-12-14'},
  {id: 'enc-17', nombre: 'JCI Encarnación', lugar: 'Tienda Dahlia, Encarnación', lat: -27.333018, lon: -55.859801,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana y tarde', visto: '2026-12-14'},
  {id: 'enc-18', nombre: 'Polideportivo Divino Niño Jesús', lugar: 'Encarnación', lat: -27.332267, lon: -55.847497,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana y tarde', visto: '2026-12-14'},
  {id: 'enc-19', nombre: 'Ermita Schoenstatt', lugar: 'Encarnación', lat: -27.340302, lon: -55.854232,
    recibe: 'Alimentos no perecederos, ropa y frazadas', horario: 'Tarde', visto: '2026-12-14'},
  {id: 'enc-21', nombre: 'FEUNI y TECHO Itapúa', lugar: 'Hall central de la UNI, Encarnación', lat: -27.306841, lon: -55.887458,
    recibe: 'Alimentos no perecederos, ropa, frazadas e higiene', horario: 'Tarde, hasta las 18:00', visto: '2026-12-14'},
  {id: 'enc-22', nombre: 'Casa de Don Papi', lugar: 'Asilo de la Fundación Germán y Elsa Wilcke', lat: -27.226522, lon: -56.148437,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana, tarde y noche', visto: '2026-12-14'},
  {id: 'enc-23', nombre: 'COE Encarnación', lugar: 'CEMA, Centro Municipal de Arte, Encarnación', lat: -27.338401, lon: -55.86582,
    recibe: 'Alimentos, agua, ropa, frazadas, medicamentos, higiene y alimento para animales', horario: 'Mañana, tarde y noche',
    nota: 'Centro unificado para Encarnación.', visto: '2026-12-14'},
  {id: 'enc-24', nombre: 'Parroquia Virgen del Pilar', lugar: 'Asunción', lat: -25.309417, lon: -57.571716,
    recibe: 'Alimentos no perecederos, agua e higiene', horario: 'Tarde', visto: '2026-12-16'},
  {id: 'enc-25', nombre: 'Paraguay se levanta, Pastoral Social', lugar: 'Ex Seminario Metropolitano, Kubitschek casi 25 de Mayo, Asunción', lat: -25.298198, lon: -57.604627,
    recibe: 'Alimentos no perecederos: aceite, yerba, sal y carnes enlatadas', horario: 'Lunes a miércoles, 8:00 a 17:00. Jueves 31/12, 8:00 a 12:00',
    visto: '2026-12-27', hasta: '2026-12-31', fuente: PASTORAL}
];
