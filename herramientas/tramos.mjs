// Dibuja los tramos cerrados que un aviso nombra de punta a punta («entre Villa del Rosario y Volendam») y los guarda en
// demo/tramos.js. En reportes.json cada aviso es un solo punto: sin el tramo, un viaje por la misma ruta a más de 3 km de
// ese punto no se daba por afectado.
//
// Cuando hay un aviso nuevo de un tramo, o cambia uno: agregar o corregir acá su id con puntos sobre la ruta, en orden
// [lat, lon], y correr `node herramientas/tramos.mjs`. Cada lista es una parte seguida; puede haber varias. Un id puede
// apuntar a otro si es el mismo tramo. Mientras un aviso de ruta no tenga tramo, «¿Puedo llegar?» lo dice en los viajes
// que pasan a menos de 50 km.
import { writeFileSync } from 'node:fs';

const TRAMOS = {
  // PY22, 21/12 MOPC: cerrado entre Villa del Rosario y Volendam.
  'sp-py22-rosario-volendam': [[[-24.4180, -57.0997], [-24.35651, -57.10664], [-24.2644, -57.02785]]],
  // PY12, Chaco'i – General Bruguez y Chaco'i – Tte. Esteban Martínez. Empieza después del empalme con la PY09: antes
  // está la salida de Asunción por el puente Héroes del Chaco, que sigue habilitada.
  'ph-gralbruguez': [[[-25.2300, -57.6945], [-24.75729, -58.42105], [-24.6073, -58.7781], [-24.74837, -58.83319]]],
  'ph-ninfa-py12': 'ph-gralbruguez',
  'ph-esteban-martinez-py12': [[[-25.2300, -57.6945], [-24.75729, -58.42105], [-24.06702, -59.80365]]],
  // PY05, Pozo Colorado – General Díaz. Solo las partes que OpenStreetMap tiene como transitables: por el resto el
  // servicio de rutas nunca manda a nadie. Pozo Colorado queda sin tramo: ese aviso también cierra la PY09.
  'ph-generaldiaz-py05': [[[-23.57366, -60.57548], [-23.5258, -60.1885]], [[-23.4749, -59.8593], [-23.4932, -59.9297]],
    [[-23.4729, -59.8074], [-23.4688, -59.7749]]],
  // 21/12 MOPC: Toro Pampa – Bahía Negra – Puerto Casado. Sin la parte de la PY15 (Bioceánica), asfaltada, que el
  // informe no nombra: ahí el viaje queda con una alerta cercana.
  'ap-toropampa-d095': [[[-22.2888, -58.0316], [-22.0748, -58.6670]], [[-21.6944, -58.4998], [-21.02318, -58.48267], [-20.2354, -58.1805]]],
  'ap-bahianegra-py14': 'ap-toropampa-d095'
};

const SERVICIO = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
const KY = 111195;

function decodificar(texto) {
  const puntos = [];
  let i = 0, lat = 0, lng = 0;
  const numero = () => {
    let b, corrimiento = 0, valor = 0;
    do { b = texto.charCodeAt(i++) - 63; valor |= (b & 31) << corrimiento; corrimiento += 5; } while (b >= 32);
    return valor & 1 ? ~(valor >> 1) : valor >> 1;
  };
  while (i < texto.length) puntos.push([(lat += numero()) / 1e5, (lng += numero()) / 1e5]);
  return puntos;
}
function codificar(puntos) {
  let texto = '', lat = 0, lng = 0;
  const numero = v => {
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 32) { texto += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; }
    texto += String.fromCharCode(v + 63);
  };
  for (const [a, b] of puntos) {
    const x = Math.round(a * 1e5), y = Math.round(b * 1e5);
    numero(x - lat); numero(y - lng);
    [lat, lng] = [x, y];
  }
  return texto;
}
// Douglas-Peucker: quita los puntos que se apartan menos de `metros` de la línea.
function simplificar(p, metros) {
  const kx = KY * Math.cos(p[0][0] * Math.PI / 180), quedan = new Set([0, p.length - 1]), pila = [[0, p.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop(), dx = (p[b][1] - p[a][1]) * kx, dy = (p[b][0] - p[a][0]) * KY, l = dx * dx + dy * dy;
    let peor = 0, cual = -1;
    for (let i = a + 1; i < b; i++) {
      const x = (p[i][1] - p[a][1]) * kx, y = (p[i][0] - p[a][0]) * KY;
      const t = l ? Math.max(0, Math.min(1, (x * dx + y * dy) / l)) : 0, d = Math.hypot(x - t * dx, y - t * dy);
      if (d > peor) { peor = d; cual = i; }
    }
    if (peor > metros) { quedan.add(cual); pila.push([a, cual], [cual, b]); }
  }
  return p.filter((_, i) => quedan.has(i));
}

const salida = {};
for (const [id, partes] of Object.entries(TRAMOS)) {
  if (typeof partes === 'string') { salida[id] = partes; continue; }
  salida[id] = [];
  for (const puntos of partes) {
    // El servicio acepta una consulta por segundo.
    await new Promise(ok => setTimeout(ok, 1200));
    const r = await fetch(SERVICIO + puntos.map(([a, b]) => b + ',' + a).join(';') + '?overview=full&geometries=polyline');
    const d = await r.json();
    if (d.code !== 'Ok') throw new Error(`${id}: ${d.code}`);
    // Si un punto quedó lejos de la ruta, el tramo puede ir por otro camino: hay que mirarlo.
    const lejos = Math.max(...d.waypoints.map(w => w.distance));
    const linea = simplificar(decodificar(d.routes[0].geometry), 15);
    salida[id].push(codificar(linea));
    console.log(id, (d.routes[0].distance / 1000).toFixed(1) + ' km', linea.length + ' puntos', lejos > 300 ? `REVISAR: un punto quedó a ${Math.round(lejos)} m` : '');
  }
}
writeFileSync(new URL('../demo/tramos.js', import.meta.url), `// Tramos cerrados que nombran los avisos, por id. Lo escribe herramientas/tramos.mjs: no se edita a mano.
// Polilíneas codificadas (precisión 5). © OpenStreetMap contributors, ODbL; caminos de OSRM · FOSSGIS.
export const TRAMOS = ${JSON.stringify(salida, null, 2)};
`);
