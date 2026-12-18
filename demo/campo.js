// Las horas empiezan en ciclo + 1 h. No mostrar datos vencidos como actuales.
export const HORA = 3600000;
const REJILLA = ['nx','ny','norte','oeste','paso'];

function rejilla({ciclo, nx, ny, norte, oeste, paso}) {
  return Number.isSafeInteger(ciclo) && ciclo % 3600 === 0 &&
    Number.isInteger(nx) && Number.isInteger(ny) && nx >= 2 && ny >= 2 &&
    [norte, oeste, paso].every(Number.isFinite) && paso > 0;
}

function campos(h, n) {
  for (const k of ['u','v','mm','sol','t']) {
    if (!Array.isArray(h[k]) || h[k].length !== n || !h[k].every(Number.isFinite))
      throw Error('Faltan datos del pronóstico');
  }
}

export function validar(g) {
  if (!rejilla(g) || !Array.isArray(g.horas) || g.horas.length < 24) throw Error('Grilla incompleta');
  for (const h of g.horas) campos(h, g.nx * g.ny);
  return g;
}

// Archivo de una sola hora, con su propia rejilla. `hora` es la hora Unix en que empieza.
export function validarHora(h, hora) {
  if (!rejilla(h) || h.hora !== hora || h.ciclo >= hora * 3600) throw Error('Hora incompleta');
  campos(h, h.nx * h.ny);
  return h;
}

export const mismaRejilla = (a, b) => REJILLA.every(k => a[k] === b[k]);

export function ventana(g, ahora) {
  const inicio = Math.floor(ahora / HORA) * HORA;
  const offset = (inicio - g.ciclo * 1000) / HORA - 1;
  if (offset < 0 || offset + 24 > g.horas.length) return null;
  return {inicio, horas:g.horas.slice(offset, offset + 24)};
}

// Interpolar las componentes por separado para conservar la dirección
// del viento. u apunta al este y v al norte, ambas en décimas de m/s.
export function muestra(g, h, lat, lng) {
  const x = (lng - g.oeste) / g.paso;
  const y = (g.norte - lat) / g.paso;
  if (x < 0 || y < 0 || x > g.nx - 1 || y > g.ny - 1) return null;
  const i = Math.min(g.nx - 2, Math.floor(x));
  const j = Math.min(g.ny - 2, Math.floor(y));
  const a = j * g.nx + i, b = a + g.nx;
  const dx = x - i, dy = y - j;
  const interpolar = c => (c[a]*(1-dx) + c[a+1]*dx)*(1-dy) + (c[b]*(1-dx) + c[b+1]*dx)*dy;
  const u = interpolar(h.u) * .36, v = interpolar(h.v) * .36;
  return {u, v, viento:Math.hypot(u,v), mm:interpolar(h.mm)/10, sol:interpolar(h.sol), t:interpolar(h.t)/10};
}

export const escalas = {
  viento: {unidad:'km/h', valores:[0, 8, 16, 24, 36, 50], colores:['#39477a','#196ba0','#009788','#7eae47','#e48b32','#b33367']},
  mm: {unidad:'mm/h', valores:[0, .2, 1, 3, 8, 20], colores:['#e5edf2','#75cce8','#228ad5','#1a52c5','#742297','#bb2156']},
  sol: {unidad:'W/m²', valores:[0, 200, 400, 600, 800, 1000], colores:['#253765','#9386ac','#ffdf75','#ffbb28','#ed7815','#db3c25']},
  t: {unidad:'°C', valores:[0, 10, 20, 30, 35, 40], colores:['#454eb7','#248cce','#229b89','#f5ad26','#ec692a','#bd254a']}
};

// Las marcas de la leyenda están equiespaciadas incluso en escalas no lineales.
export function color(escala, valor) {
  const {valores} = escala;
  let i = 1;
  while (i < valores.length - 1 && valor > valores[i]) i++;
  const parte = (valor - valores[i-1]) / (valores[i] - valores[i-1]);
  return Math.round(255 * (i-1 + Math.max(0, Math.min(1, parte))) / (valores.length-1));
}
