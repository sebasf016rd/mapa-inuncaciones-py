// Lectura de la planilla que publica la Municipalidad. Solo se usan el número, el nombre, las familias y el estado:
// también trae nombres y teléfonos de funcionarios, que no se muestran ni se guardan.
export const API = 'https://emergencia.asuncion.gov.py/api/refugios';
const limpio = t => String(t).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

export function filasCSV(texto) {
  const filas = [];
  let fila = [], celda = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c !== '"') celda += c;
      else if (texto[i + 1] === '"') { celda += '"'; i++; } else comillas = false;
    } else if (c === '"') comillas = true;
    else if (c === ',' || c === '\n') {
      fila.push(celda.trim());
      celda = '';
      if (c === '\n') { filas.push(fila); fila = []; }
    } else celda += c;
  }
  if (celda || fila.length) filas.push([...fila, celda.trim()]);
  return filas;
}

// Devuelve la fecha del último recuento y las filas por número. Si la planilla cambió de forma, falla y queda la copia guardada.
export function leerLista(texto, ahora) {
  const filas = filasCSV(texto), inicio = filas.findIndex(f => f[0] === 'ID' && f.includes('Nombre del refugio'));
  if (inicio < 0) throw new Error('Planilla desconocida');
  const titulos = filas[inicio], col = n => titulos.indexOf(n);
  const [n, nombre, duenho, notas, base] = ['N', 'Nombre del refugio', 'Propietario', 'Observaciones', 'Cantidad de Familias'].map(col);
  const dias = titulos.flatMap((t, i) => /^\d{1,2}\/\d{1,2}$/.test(t) ? [i] : []);
  if ([n, duenho, notas, base].includes(-1) || !dias.length) throw new Error('Faltan columnas');
  const lista = new Map();
  let ultimo = -1;
  for (const f of filas.slice(inicio + 1)) {
    if (!/^\d+$/.test(f[n]) || !f[nombre]) continue;
    const dia = dias.findLast(i => /^\d+$/.test(f[i]));
    if (dia > ultimo) ultimo = dia;
    const familias = dia === undefined ? f[base] : f[dia];
    lista.set(Number(f[n]), {
      nombre: f[nombre], familias: /^\d+$/.test(familias) ? Number(familias) : null,
      lleno: /albergue lleno/i.test(f[notas]), ocupacion: /ocupaci/i.test(f[duenho]),
      cerrado: /inundad|utilizado por ffaa/i.test(f[duenho])
    });
  }
  if (ultimo < 0) throw new Error('Planilla sin recuentos');
  // La planilla no dice el año: es el más reciente que no quede en el futuro.
  const [d, m] = titulos[ultimo].split('/').map(Number), hoy = new Date(ahora + 86400000);
  const fecha = a => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let anho = hoy.getUTCFullYear();
  if (Date.parse(fecha(anho)) > hoy) anho--;
  return {fecha: fecha(anho), lista};
}

// Los datos nuevos se aplican al refugio con el mismo número y nombre. El que ya no figura, o cerró, deja de mostrarse.
export function combinar(municipales, nueva) {
  const iguales = municipales.filter(([n, nombre]) => limpio(nueva.get(n)?.nombre ?? '') === limpio(nombre));
  // Si casi nada coincide, la planilla se renumeró: es preferible la copia guardada.
  if (iguales.length < municipales.length / 2) throw new Error('La lista no coincide');
  return iguales.flatMap(([n, nombre, , lat, lon, marcas]) => {
    const r = nueva.get(n);
    if (r.cerrado || r.familias === 0) return [];
    return [[n, nombre, r.familias, lat, lon, (marcas.includes('v') ? 'v' : '') + (r.ocupacion ? 'o' : '') + (r.lleno ? 'l' : '')]];
  });
}
