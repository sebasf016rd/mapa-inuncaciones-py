// Dibuja los tramos cerrados que un aviso nombra de punta a punta («entre Villa del Rosario y Volendam») y los guarda en
// demo/tramos.js. En reportes.json cada aviso es un solo punto: sin el tramo, un viaje por la misma ruta a más de 3 km de
// ese punto no se daba por afectado.
//
//   node herramientas/tramos.mjs            vuelve a dibujar todos y escribe demo/tramos.js
//   node herramientas/tramos.mjs --revisar  solo dice qué avisos necesitan un tramo o cambiaron. No usa la red.
//
// Hay dos formas de agregar un tramo nuevo:
// 1. En reportes.json, un campo opcional en el aviso con el comienzo y el final, y puntos en el medio si la ruta más corta
//    entre los dos es otra: "tramo": [[-24.4180, -57.0997], [-24.2644, -57.0279]]. Alcanza con correr esta herramienta.
// 2. Acá abajo. `por`: puntos sobre la ruta, en orden [lat, lon]; cada lista es una parte seguida. `vias`: las vías de
//    OpenStreetMap, para lo que el servicio de rutas no recorre entero. `grupo`: tramos que comparten el mismo corte.
//
// Se guarda también el `lugar` de cada aviso. Si cambia el id, el tramo se reconoce por el lugar; si cambia el lugar, o el
// aviso desaparece, «¿Puedo llegar?» sigue usando el dibujo y dice que la revisión está incompleta.
import { readFileSync, writeFileSync } from 'node:fs';

const TRAMOS = {
  // PY22, 21/12 MOPC: cerrado entre Villa del Rosario y Volendam.
  'py22-rosario-volendam': {avisos: ['sp-py22-rosario-volendam'],
    por: [[[-24.4180, -57.0997], [-24.35651, -57.10664], [-24.2644, -57.02785]]]},
  // PY12, Chaco'i – General Bruguez y Chaco'i – Tte. Esteban Martínez. Empieza después del empalme con la PY09: antes
  // está la salida de Asunción por el puente Héroes del Chaco, que sigue habilitada.
  'py12-bruguez': {grupo: 'py12', avisos: ['ph-gralbruguez', 'ph-ninfa-py12'],
    por: [[[-25.2300, -57.6945], [-24.75729, -58.42105], [-24.6073, -58.7781], [-24.74837, -58.83319]]]},
  'py12-esteban-martinez': {grupo: 'py12', avisos: ['ph-esteban-martinez-py12'],
    por: [[[-25.2300, -57.6945], [-24.75729, -58.42105], [-24.06702, -59.80365]]]},
  // PY05, Pozo Colorado – General Díaz: toda la parte de tierra, desde el empalme con la PY09. Va por vías porque el
  // servicio de rutas la recorre solo de a pedazos.
  'py05-general-diaz': {avisos: ['ph-generaldiaz-py05'],
    vias: [166118827, 442783745, 538067979, 538067978, 715363806, 715363807, 268951326, 442783749, 442783751, 268877584]},
  // 21/12 MOPC: Toro Pampa – Bahía Negra – Puerto Casado. Sin la parte de la PY15 (Bioceánica), asfaltada, que el
  // informe no nombra: ahí el viaje queda con una alerta cercana.
  'toro-pampa-bahia-negra': {avisos: ['ap-toropampa-d095', 'ap-bahianegra-py14'],
    por: [[[-22.2888, -58.0316], [-22.0748, -58.6670]], [[-21.6944, -58.4998], [-21.02318, -58.48267], [-20.2354, -58.1805]]]},
  // Asunción, entre Artigas y la Costanera Norte, con las dos calzadas del final.
  'general-santos': {avisos: ['as-costanera-gralsantos'], vias: [29433323, 276364427, 407464824, 272803538, 573729833]}
};
// Sin tramo a propósito: ph-pozocolorado-py09 (el informe no dice dónde empieza ni dónde termina el corte de la PY09) y
// ph-fortincaballero-d088 (tampoco). Los viajes cercanos o por esa ruta quedan con la revisión incompleta.

const RAIZ = new URL('../', import.meta.url);
const { reportes } = JSON.parse(readFileSync(new URL('reportes.json', RAIZ), 'utf8'));
const porId = new Map(reportes.map(x => [x.id, x]));
const agregados = new Set(Object.values(TRAMOS).flatMap(t => t.avisos));
for (const x of reportes) if (x.tramo && !agregados.has(x.id)) TRAMOS[x.id] = {avisos: [x.id], por: [x.tramo]};

if (process.argv.includes('--revisar')) {
  const { TRAMOS: guardados } = await import(new URL('demo/tramos.js', RAIZ));
  const { sinUbicar } = await import(new URL('demo/llegar.js', RAIZ));
  let pendientes = 0;
  const decir = (...a) => { pendientes++; console.log(...a); };
  for (const [clave, t] of Object.entries(guardados)) for (const id of Object.keys(t.avisos))
    if (!porId.has(id)) decir(`${clave}: ya no existe el aviso ${id}`);
  for (const x of reportes) if (sinUbicar(x)) decir(`${x.id}: sin tramo, o cambió desde que se dibujó · ${x.lugar}`);
  console.log(pendientes ? `${pendientes} para mirar.` : 'Todos los cortes de ruta tienen su tramo.');
  process.exit();
}

const SERVICIO = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
const VIAS = 'https://overpass-api.de/api/interpreter';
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
const largo = p => p.slice(1).reduce((s, b, i) => s + Math.hypot((b[0] - p[i][0]) * KY, (b[1] - p[i][1]) * KY * Math.cos(b[0] * Math.PI / 180)), 0);
// Une las vías que se tocan en una punta.
function unir(lineas) {
  const igual = (a, b) => a[0] === b[0] && a[1] === b[1], salida = [];
  const quedan = [...lineas];
  while (quedan.length) {
    let l = quedan.shift();
    for (let i = 0; i < quedan.length; i++) {
      const o = quedan[i];
      const junta = igual(l.at(-1), o[0]) ? [...l, ...o.slice(1)] : igual(l.at(-1), o.at(-1)) ? [...l, ...[...o].reverse().slice(1)]
        : igual(l[0], o.at(-1)) ? [...o, ...l.slice(1)] : igual(l[0], o[0]) ? [...[...o].reverse(), ...l.slice(1)] : null;
      if (junta) { l = junta; quedan.splice(i, 1); i = -1; }
    }
    salida.push(l);
  }
  return salida;
}
const esperar = ms => new Promise(ok => setTimeout(ok, ms));
async function porRutas(clave, puntos) {
  await esperar(1200);  // El servicio acepta una consulta por segundo.
  const r = await fetch(SERVICIO + puntos.map(([a, b]) => b + ',' + a).join(';') + '?overview=full&geometries=polyline');
  const d = await r.json();
  if (d.code !== 'Ok') throw new Error(`${clave}: ${d.code}`);
  // Si un punto quedó lejos de la ruta, el tramo puede ir por otro camino: hay que mirarlo.
  const lejos = Math.max(...d.waypoints.map(w => w.distance));
  if (lejos > 300) console.log(`REVISAR ${clave}: un punto quedó a ${Math.round(lejos)} m de la ruta`);
  return decodificar(d.routes[0].geometry);
}
async function porVias(clave, vias) {
  for (let intento = 1; ; intento++) {
    const r = await fetch(VIAS, {method: 'POST', headers: {'User-Agent': 'flood-map-tools/1.0'}, body: new URLSearchParams({data: `[out:json][timeout:40];way(id:${vias});out geom;`})}).catch(e => e);
    const d = r.ok && await r.json().catch(() => null);
    if (d) {
      const faltan = vias.filter(id => !d.elements.some(e => e.id === id));
      if (faltan.length) throw new Error(`${clave}: OpenStreetMap ya no tiene las vías ${faltan}`);
      return unir(vias.map(id => d.elements.find(e => e.id === id).geometry.map(p => [p.lat, p.lon])));
    }
    if (intento === 5) throw new Error(`${clave}: no respondió el servidor de OpenStreetMap (${r.status || r.message}). Probá de nuevo en unos minutos.`);
    await esperar(5000);
  }
}

const salida = {};
for (const [clave, t] of Object.entries(TRAMOS)) {
  const avisos = t.avisos.map(id => porId.get(id) || (() => { throw new Error(`${clave}: no existe el aviso ${id}`); })());
  const partes = t.vias ? await porVias(clave, t.vias) : [];
  for (const puntos of t.por || []) partes.push(await porRutas(clave, puntos));
  const lineas = partes.map(p => simplificar(p, 5));
  salida[clave] = {titulo: avisos[0].titulo, ...(t.grupo && {grupo: t.grupo}),
    avisos: Object.fromEntries(avisos.map(x => [x.id, x.lugar + (x.tramo ? JSON.stringify(x.tramo) : '')])), lineas: lineas.map(codificar)};
  console.log(clave, lineas.map(l => (largo(l) / 1000).toFixed(1) + ' km, ' + l.length + ' puntos').join(' + '));
}
writeFileSync(new URL('demo/tramos.js', RAIZ), `// Tramos cerrados que nombran los avisos. Lo escribe herramientas/tramos.mjs: no se edita a mano.
// Polilíneas codificadas (precisión 5). © OpenStreetMap contributors, ODbL; caminos de OSRM · FOSSGIS.
export const TRAMOS = ${JSON.stringify(salida, null, 2)};
`);
