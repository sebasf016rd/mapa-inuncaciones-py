// Dibuja los tramos cerrados que un aviso nombra de punta a punta («entre Villa del Rosario y Volendam») y los guarda en
// demo/tramos.js. En reportes.json cada aviso es un solo punto: sin el tramo, un viaje por la misma ruta a más de 3 km de
// ese punto no se daba por afectado.
//
//   node herramientas/tramos.mjs            vuelve a dibujar todos y escribe demo/tramos.js
//   node herramientas/tramos.mjs py12-bruguez  dibuja solo ese (o esos). Los demás quedan como están guardados. Un aviso con
//                                           "tramo" en reportes.json usa su propio id como nombre.
//   node herramientas/tramos.mjs py12-bruguez --confirmar  lo mismo, cuando cambió el lugar del aviso y ya se miró que los
//                                           puntos siguen valiendo. Sin esto se guarda el lugar anterior y sigue pendiente.
//   node herramientas/tramos.mjs --revisar  solo dice qué avisos necesitan un tramo, cambiaron o tienen algo mal. No usa la red.
//
// Hay dos formas de agregar un tramo nuevo:
// 1. En reportes.json, un campo opcional en el aviso con el comienzo y el final, y puntos en el medio si la ruta más corta
//    entre los dos es otra: "tramo": [[-24.4180, -57.0997], [-24.2644, -57.0279]]. Alcanza con correr esta herramienta. Si el
//    aviso ya tenía un tramo acá abajo, vale el de reportes.json.
// 2. Acá abajo. `por`: puntos sobre la ruta, en orden [lat, lon]; cada lista es una parte seguida. `vias`: las vías de
//    OpenStreetMap, para lo que el servicio de rutas no recorre entero. `grupo`: tramos que comparten el mismo corte.
//
// Se guarda también el `lugar` de cada aviso. Si cambia el id, el tramo se reconoce por el lugar; si cambia el lugar, o el
// aviso desaparece, «¿Puedo llegar?» sigue usando el dibujo y dice que la revisión está incompleta. Volver a dibujar los
// mismos puntos no alcanza para darlo por revisado: el corte nuevo puede ser más largo.
// Si algo no cierra (coordenadas al revés, un punto lejos de la ruta, otra ruta), se detiene y demo/tramos.js queda como estaba.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { decodificar, medir, numeros, sinUbicar, tramoDe } from '../demo/llegar.js';
import { TRAMOS as guardados } from '../demo/tramos.js';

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
    por: [[[-22.2888, -58.0316], [-22.0748, -58.6670]], [[-21.6944, -58.4998], [-21.02318, -58.48267], [-20.23839, -58.17217]]]},
  // Asunción, entre Artigas y la Costanera Norte, con las dos calzadas del final.
  'general-santos': {avisos: ['as-costanera-gralsantos'], vias: [29433323, 276364427, 407464824, 272803538, 573729833]}
};
// Sin tramo a propósito: ph-pozocolorado-py09 (el informe no dice dónde empieza ni dónde termina el corte de la PY09) y
// ph-fortincaballero-d088 (tampoco). Los viajes cercanos o por esa ruta quedan con la revisión incompleta.

const RAIZ = new URL('../', import.meta.url);
const { reportes } = JSON.parse(readFileSync(new URL('reportes.json', RAIZ), 'utf8'));
const porId = new Map(reportes.map(x => [x.id, x]));
const KY = 111195;
const metros = ([a, b], [c, d]) => Math.hypot((c - a) * KY, (d - b) * KY * Math.cos(a * Math.PI / 180));
const largo = p => p.slice(1).reduce((s, b, i) => s + metros(p[i], b), 0);
// Lo que está mal en un "tramo" de reportes.json, o nada.
function errorDe(tramo) {
  if (!Array.isArray(tramo) || tramo.length < 2 || tramo.length > 20) return 'tiene que ser una lista de 2 a 20 puntos';
  if (!tramo.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return 'cada punto va como [lat, lon], con números';
  const dentro = ([lat, lon]) => lat > -27.7 && lat < -19.2 && lon > -62.7 && lon < -54.2;
  if (tramo.every(([a, b]) => dentro([b, a]))) return 'los puntos están al revés: van como [lat, lon]';
  if (!tramo.every(dentro)) return 'hay un punto fuera de Paraguay';
  if (tramo.some((p, i) => i && metros(tramo[i - 1], p) < 50)) return 'hay dos puntos seguidos en el mismo lugar';
}
const errores = [];
for (const x of reportes) if (x.tramo) {
  const error = errorDe(x.tramo);
  if (error) { errores.push(`${x.id}: "tramo" ${error}`); continue; }
  // El de reportes.json reemplaza al de acá, que queda para los demás avisos que lo compartían.
  let grupo;
  for (const [clave, t] of Object.entries(TRAMOS)) if (t.avisos.includes(x.id)) {
    grupo = t.grupo;
    t.avisos = t.avisos.filter(id => id !== x.id);
    if (!t.avisos.length) delete TRAMOS[clave];
  }
  TRAMOS[x.id] = {...(grupo && {grupo}), avisos: [x.id], por: [x.tramo], deReportes: true};
}

if (process.argv.includes('--revisar')) {
  let pendientes = 0;
  const decir = (...a) => { pendientes++; console.log(...a); };
  for (const [clave, t] of Object.entries(guardados)) for (const id of Object.keys(t.avisos))
    if (!porId.has(id)) decir(`${clave}: ya no existe el aviso ${id}`);
  for (const e of errores) decir(e);
  for (const x of reportes) {
    if (sinUbicar(x)) decir(`${x.id}: sin tramo, o cambió desde que se dibujó · ${x.lugar}`);
    const t = tramoDe(x), lejos = t ? Math.min(...t.lineas.map(l => medir(decodificar(l), x.lat, x.lon).distancia)) : 0;
    if (lejos > 100) decir(`${x.id}: el dibujo queda a ${Math.round(lejos)} m del punto del aviso · ${x.lugar}`);
  }
  console.log(pendientes ? `${pendientes} para mirar.` : 'Todos los cortes de ruta tienen su tramo.');
  process.exit();
}

const SERVICIO = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
// Dos servidores públicos con los mismos datos: se prueban por turno, porque a veces no responden.
const VIAS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
if (errores.length) throw new Error(errores.join('\n'));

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
async function porRutas(clave, puntos, {deReportes, avisos}) {
  await esperar(1200);  // El servicio acepta una consulta por segundo.
  const r = await fetch(SERVICIO + puntos.map(([a, b]) => b + ',' + a).join(';') + '?overview=full&geometries=polyline&steps=true');
  const d = await r.json();
  if (d.code !== 'Ok') throw new Error(`${clave}: ${d.code}`);
  // Si un punto quedó lejos de la ruta, el tramo puede ir por otro camino.
  const lejos = Math.max(...d.waypoints.map(w => w.distance));
  if (lejos > 300) throw new Error(`${clave}: un punto quedó a ${Math.round(lejos)} m de la ruta. Corregilo y volvé a correr la herramienta.`);
  const linea = decodificar(d.routes[0].geometry), pasos = d.routes[0].legs.flatMap(l => l.steps), total = largo(linea);
  if (linea.length < 2 || total < 50) throw new Error(`${clave}: el camino entre los puntos salió vacío.`);
  if (deReportes) {
    // Nadie miró todavía este dibujo: entre dos puntos lejanos el camino más corto puede ir por otra ruta.
    const suyas = avisos.flatMap(x => numeros(x.lugar)), suma = pasos => pasos.reduce((s, p) => s + p.distance, 0);
    const parte = suma(pasos.filter(p => numeros(p.ref + ' ' + p.name).some(n => suyas.includes(n)))) / suma(pasos);
    if (suyas.length && !(parte >= .5)) throw new Error(`${clave}: solo ${Math.round(parte * 100) || 0} % del camino va por ${suyas.join(', ')}. Agregá puntos en el medio, sobre la ruta cortada.`);
    if (total > 1.5 * largo(puntos) + 1000) throw new Error(`${clave}: el camino da una vuelta de ${Math.round(total / 1000)} km. Agregá puntos en el medio, sobre la ruta cortada.`);
    console.log(`  ${clave} va por: ${[...new Set(pasos.map(p => p.ref || p.name).filter(Boolean))].join(', ')}`);
  }
  return linea;
}
// Todas las vías en una sola consulta: el servidor es compartido y a veces no responde.
async function leerVias(ids) {
  for (let intento = 1; ids.length; intento++) {
    const r = await fetch(VIAS[(intento - 1) % VIAS.length], {signal: AbortSignal.timeout(45000), method: 'POST', headers: {'User-Agent': 'flood-map-tools/1.0'},
      body: new URLSearchParams({data: `[out:json][timeout:40];way(id:${ids});out geom;`})}).catch(e => e);
    const d = r.ok && await r.json().catch(() => null);
    if (d) return new Map(d.elements.map(e => [e.id, e.geometry.map(p => [p.lat, p.lon])]));
    if (intento === 6) throw new Error(`No respondió el servidor de OpenStreetMap (${r.status || r.message}). Probá de nuevo en unos minutos.`);
    await esperar(5000);
  }
}
const pedidos = process.argv.slice(2).filter(a => a !== '--confirmar'), confirmar = process.argv.includes('--confirmar');
for (const p of pedidos) if (!TRAMOS[p]) throw new Error(`No hay un tramo «${p}». Están: ${Object.keys(TRAMOS).join(', ')}`);
if (confirmar && !pedidos.length) throw new Error('Con --confirmar hay que decir qué tramo se miró.');
const claves = pedidos.length ? pedidos : Object.keys(TRAMOS);
const vias = await leerVias(claves.flatMap(clave => TRAMOS[clave].vias || []));
function porVias(clave, ids) {
  const faltan = ids.filter(id => !vias.has(id));
  if (faltan.length) throw new Error(`${clave}: OpenStreetMap ya no tiene las vías ${faltan}`);
  return unir(ids.map(id => vias.get(id)));
}
// El lugar que se guarda dice para qué corte se miraron los puntos. Si cambió y los puntos son los mismos, queda el anterior
// hasta que alguien lo confirme: así «--revisar» y el mapa lo siguen dando por pendiente.
function revisado(clave, x) {
  const puntos = x.tramo ? JSON.stringify(x.tramo) : '', ahora = x.lugar + puntos, antes = guardados[clave]?.avisos[x.id];
  if (antes === undefined || antes === ahora || confirmar || (puntos && !antes.endsWith(puntos))) return ahora;
  console.log(`REVISAR ${clave}: cambió el lugar de ${x.id}\n  antes: ${antes}\n  ahora: ${ahora}\n  Si los puntos siguen valiendo: node herramientas/tramos.mjs ${clave} --confirmar`);
  return antes;
}

const salida = pedidos.length ? structuredClone(guardados) : {};
for (const clave of claves) {
  const t = TRAMOS[clave], avisos = t.avisos.map(id => porId.get(id) || (() => { throw new Error(`${clave}: no existe el aviso ${id}`); })());
  const partes = t.vias ? porVias(clave, t.vias) : [];
  for (const puntos of t.por || []) partes.push(await porRutas(clave, puntos, {...t, avisos}));
  const lineas = partes.map(p => simplificar(p, 5));
  // Un aviso que ahora tiene su propio tramo sale del que compartía. El otro no se vuelve a dibujar.
  for (const [otra, o] of Object.entries(salida)) if (otra !== clave) {
    for (const id of t.avisos) delete o.avisos[id];
    if (!Object.keys(o.avisos).length) delete salida[otra];
  }
  salida[clave] = {titulo: avisos[0].titulo, ...(t.grupo && {grupo: t.grupo}),
    avisos: Object.fromEntries(avisos.map(x => [x.id, revisado(clave, x)])), lineas: lineas.map(codificar)};
  console.log(clave, lineas.map(l => (largo(l) / 1000).toFixed(1) + ' km, ' + l.length + ' puntos').join(' + '));
}
// Primero en un archivo aparte: si se corta a la mitad, demo/tramos.js queda entero.
const destino = new URL('demo/tramos.js', RAIZ), nuevo = new URL('demo/tramos.js.nuevo', RAIZ);
writeFileSync(nuevo, `// Tramos cerrados que nombran los avisos. Lo escribe herramientas/tramos.mjs: no se edita a mano.
// Polilíneas codificadas (precisión 5). © OpenStreetMap contributors, ODbL; caminos de OSRM · FOSSGIS.
export const TRAMOS = ${JSON.stringify(salida, null, 2)};
`);
renameSync(nuevo, destino);
