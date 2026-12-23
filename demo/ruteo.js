// Busca caminos en auto en el navegador, con las calles de demo/calles/ (OpenStreetMap, ODbL). La salida y el destino no se
// mandan a ningún servicio. Los archivos los arma herramientas/calles.py: ahí está explicado qué trae cada uno.
// Se usa desde ruteo-worker.js, para no frenar la página. Los costos por giro son los del perfil de autos de OSRM (BSD-2).

export const FORMATO = 1;
const GRADO = 1.11195, RAD = Math.PI / 180;  // Metros por cienmilésimo de grado.
const TRACK = 14, FERRY = 15, FIRME = 1, DESTINO = 1, PRIVADO = 2, VADO = 1, CUATRO = 2;  // Valores de las filas de calles.py.
// Hasta dónde se cargan las calles chicas, en metros: alrededor de la salida y del destino, a los costados de la línea recta
// entre los dos, a los costados de cada camino encontrado y alrededor de un corte que está en el camino.
const ALREDEDOR = 10000, JUNTO_A_RECTA = 5000, JUNTO_A_CAMINO = 3000, CERCA_CORTE = 20000;
// Las huellas se leen solo cerca de las puntas. Si la calle de una punta queda suelta y la siguiente está `SALTO` metros más
// lejos, puede que la una al resto una huella que falta: se leen las de más lejos, hasta `LEJANIA`.
const SALTO = 300, LEJANIA = 40000;
// Un camino lento puede tener otro mejor por calles chicas de más lejos. Se leen los cuadros por los que convendría pasar si se
// pudiera ir a `RINDE` metros por segundo en línea recta: hasta `CUADROS`, los que menos alejan.
const RINDE = 30 / 3.6, CUADROS = 80;
const VUELTAS = 3;
const MUY_LEJOS = 30000;  // Metros hasta la calle más cercana.
const SUELTAS = 300;  // Un grupo de calles sin unión con el resto y con menos cruces que estos es un pedazo suelto.
const ESPERA_BALSA = 900;
// Pasar por un corte tiene que ser peor que cualquier desvío, pero posible: así se sabe si no hay otro camino.
const POR_CORTE = 1e6, POR_METRO = 100;
// Metros de más al marcar un corte: el camino se redondea, y lo que quede sin marcar tiene que estar libre para la revisión.
const HOLGURA = 2;
// Segundos que se acepta tardar de más para no entrar a una calle que es solo para quienes van ahí, a un vado, a un vado con
// pavimento (los hay en rutas nacionales) o a una parte que es solo para 4x4. En `traba`, cada tramo tiene un bit por cada una.
const RECARGOS = [36000, 7200, 900, 7200], POR_ENTRAR = Array.from({length: 16}, (_, t) => RECARGOS.reduce((s, r, i) => s + (t >> i & 1) * r, 0));

const metros = (ax, ay, bx, by) => Math.hypot((bx - ax) * Math.cos((ay + by) * 5e-6 * RAD), by - ay) * GRADO;

// Números de a 5 bits, como en las polilíneas de Google.
export function leerNumeros(texto) {
  let cuantos = 0;
  for (let i = 0; i < texto.length; i++) if (texto.charCodeAt(i) < 95) cuantos++;
  const v = new Int32Array(cuantos);
  let i = 0;
  for (let n = 0; n < cuantos; n++) {
    let valor = 0, corrimiento = 0, b;
    do {
      b = texto.charCodeAt(i++) - 63;
      if (!(b >= 0 && b < 64)) throw new Error('Calles inválidas');
      valor |= (b & 31) << corrimiento;
      corrimiento += 5;
    } while (b >= 32);
    v[n] = valor & 1 ? ~(valor >> 1) : valor >> 1;
  }
  if (i !== texto.length) throw new Error('Calles inválidas');
  return v;
}

// Lo que trae un archivo, ya medido. Las huellas (caminos de campo) solo se leen donde se piden.
function leerArchivo(datos, huellas) {
  const n = leerNumeros(datos.n), e = leerNumeros(datos.e), t = leerNumeros(datos.t), g = leerNumeros(datos.g), filas = datos.c;
  const X = new Int32Array(n.length / 2), Y = new Int32Array(X.length), total = (g.length - t.length) / 2 + 2 * t.length;
  for (let i = 0, x = 0, y = 0; i < X.length; i++) { X[i] = x += n[2 * i]; Y[i] = y += n[2 * i + 1]; }
  const A = new Int32Array(t.length), B = new Int32Array(t.length), fila = new Int32Array(t.length), inicio = new Int32Array(t.length + 1);
  const PX = new Int32Array(total), PY = new Int32Array(total), largo = new Float64Array(t.length), caja = new Int32Array(4 * t.length), rumbo = new Float32Array(2 * t.length);
  // Un tramo que pasa de un cuadro a otro está en los dos: se lo reconoce por el dibujo.
  const compartidos = [];
  let m = 0, q = 0;
  for (let i = 0, a = 0, p = 0; i < t.length; i++) {
    a += e[2 * i];
    const b = a + e[2 * i + 1], cuantos = g[p++], c = filas[t[i]];
    if (!(a >= 0 && b < X.length) || !c || !(cuantos >= 0) || p + 2 * cuantos > g.length) throw new Error('Calles inválidas');
    if (c[0] === TRACK && !huellas) { p += 2 * cuantos; continue; }
    if (i < datos.k) compartidos.push([X[a], Y[a], X[b], Y[b], ...g.subarray(p, p + 2 * cuantos), ...c].join());
    const p0 = q;
    let x = PX[q] = X[a], y = PY[q++] = Y[a];
    for (let k = 0; k < cuantos; k++) { PX[q] = x += g[p++]; PY[q++] = y += g[p++]; }
    PX[q] = X[b];
    PY[q++] = Y[b];
    A[m] = a;
    B[m] = b;
    fila[m] = t[i];
    let metro = 0, x0 = X[a], x1 = x0, y0 = Y[a], y1 = y0;
    for (let k = p0 + 1; k < q; k++) {
      metro += metros(PX[k - 1], PY[k - 1], PX[k], PY[k]);
      x0 = Math.min(x0, PX[k]); x1 = Math.max(x1, PX[k]);
      y0 = Math.min(y0, PY[k]); y1 = Math.max(y1, PY[k]);
    }
    largo[m] = metro;
    caja[4 * m] = x0; caja[4 * m + 1] = y0; caja[4 * m + 2] = x1; caja[4 * m + 3] = y1;
    // Hacia dónde sale el tramo desde cada punta.
    for (let lado = 0; lado < 2; lado++) {
      const de = lado ? q - 1 : p0, fin = lado ? p0 : q - 1, paso = lado ? -1 : 1;
      let k = de + paso;
      while (k !== fin && metros(PX[de], PY[de], PX[k], PY[k]) < 10) k += paso;
      rumbo[2 * m + lado] = Math.atan2((PX[k] - PX[de]) * Math.cos(PY[de] * 1e-5 * RAD), PY[k] - PY[de]) / RAD;
    }
    inicio[++m] = q;
  }
  const giros = [], s = leerNumeros(datos.s || '');
  for (let i = 0; i < s.length;) {
    const giro = [];
    for (let k = s[i++]; k > 0; k--) giro.push([s[i++], s[i++]]);
    giros.push(giro);
  }
  return {X, Y, A, B, fila, filas, inicio, PX, PY, largo, caja, rumbo, compartidos, giros, m};
}
// Una búsqueda arma la red varias veces, cada una con más archivos: cada archivo se lee una sola vez.
const leidos = new WeakMap();
function leido(datos, huellas) {
  if (!leidos.has(datos)) leidos.set(datos, []);
  return leidos.get(datos)[+!!huellas] ??= leerArchivo(datos, huellas);
}

// Grupos de cruces unidos entre sí.
function agrupar(n) {
  const raiz = new Int32Array(n), tam = new Int32Array(n).fill(1);
  for (let i = 0; i < n; i++) raiz[i] = i;
  const de = i => { while (raiz[i] !== i) i = raiz[i] = raiz[raiz[i]]; return i; };
  return {de, tam, unir(a, b) {
    a = de(a);
    b = de(b);
    if (a !== b) { raiz[a] = b; tam[b] += tam[a]; }
  }};
}

const clave = (x, y) => (x + 2 ** 23) * 2 ** 24 + y + 2 ** 23;
// Junta archivos en una sola red. `partes`: [{datos, huellas}].
// Cada tramo `e` tiene dos sentidos: 2e va de A a B y 2e + 1, de B a A.
export function armarRed(partes) {
  const archivos = partes.map(({datos, huellas}) => leido(datos, huellas)), suma = f => archivos.reduce((s, a) => s + f(a), 0);
  const nMax = suma(a => a.X.length), mMax = suma(a => a.m), pMax = suma(a => a.inicio[a.m]), numero = new Map(), vistos = new Set(), filas = [];
  const X = new Int32Array(nMax), Y = new Int32Array(nMax), A = new Int32Array(mMax), B = new Int32Array(mMax), fila = new Int32Array(mMax), inicio = new Int32Array(mMax + 1);
  const PX = new Int32Array(pMax), PY = new Int32Array(pMax), largo = new Float64Array(mMax), caja = new Int32Array(4 * mMax), rumbo = new Float32Array(2 * mMax);
  let n = 0, m = 0, q = 0;
  for (const a of archivos) {
    // Dos archivos hablan del mismo cruce si tiene las mismas coordenadas.
    const local = new Int32Array(a.X.length), base = filas.length;
    for (let i = 0; i < local.length; i++) {
      const c = clave(a.X[i], a.Y[i]);
      let k = numero.get(c);
      if (k === undefined) {
        numero.set(c, k = n);
        X[n] = a.X[i];
        Y[n++] = a.Y[i];
      }
      local[i] = k;
    }
    for (const f of a.filas) filas.push(f);
    const copiar = (desde, hasta) => {
      const p0 = a.inicio[desde], p1 = a.inicio[hasta];
      PX.set(a.PX.subarray(p0, p1), q);
      PY.set(a.PY.subarray(p0, p1), q);
      largo.set(a.largo.subarray(desde, hasta), m);
      caja.set(a.caja.subarray(4 * desde, 4 * hasta), 4 * m);
      rumbo.set(a.rumbo.subarray(2 * desde, 2 * hasta), 2 * m);
      for (let i = desde; i < hasta; i++) {
        A[m] = local[a.A[i]];
        B[m] = local[a.B[i]];
        fila[m] = base + a.fila[i];
        inicio[++m] = q + a.inicio[i + 1] - p0;
      }
      q += p1 - p0;
    };
    a.compartidos.forEach((c, i) => { if (!vistos.has(c)) { vistos.add(c); copiar(i, i + 1); } });
    copiar(a.compartidos.length, a.m);
  }
  const red = {n, m, X, Y, A, B, fila, filas, inicio, PX, PY, largo, caja, rumbo, grado: new Int32Array(n), desde: new Int32Array(n + 1), salen: null,
    tiempo: new Float64Array(2 * m), mano: new Uint8Array(m), traba: new Uint8Array(m), zona: new Int32Array(m), vmax: filas.reduce((v, c) => Math.max(v, c[1]), 1) / 3.6,
    giros: new Map(), estados: [], grupo: new Int32Array(n), isla: new Uint8Array(n)};
  const {grado, desde, tiempo, mano, traba} = red;
  for (let e = 0; e < m; e++) {
    const c = filas[fila[e]];
    tiempo[2 * e] = tiempo[2 * e + 1] = largo[e] / (c[1] * c[2] / 360) + (c[0] === FERRY ? ESPERA_BALSA : 0);
    mano[e] = c[3];
    traba[e] = [c[5] === DESTINO, c[6] & VADO && c[4] !== FIRME, c[6] & VADO && c[4] === FIRME, c[6] & CUATRO].reduce((t, si, i) => t | !!si << i, 0);
    grado[A[e]]++;
    grado[B[e]]++;
    if (mano[e] !== 2) desde[A[e] + 1]++;
    if (mano[e] !== 1) desde[B[e] + 1]++;
  }
  for (let i = 0; i < n; i++) desde[i + 1] += desde[i];
  const lugar = desde.slice();
  red.salen = new Int32Array(desde[n]);
  for (let e = 0; e < m; e++) {
    if (mano[e] !== 2) red.salen[lugar[A[e]]++] = 2 * e;
    if (mano[e] !== 1) red.salen[lugar[B[e]]++] = 2 * e + 1;
  }
  // Un giro prohibido es una fila de cruces que no se puede recorrer entera. Con más de tres hay que saber si se la viene
  // siguiendo: quien llega así a un tramo queda en un estado aparte, que recuerda la fila, y quien llega de otro lado no.
  const numeros = new Map();
  for (const giro of archivos.flatMap(a => a.giros)) {
    const cruces = giro.map(([x, y]) => numero.get(clave(x, y)));
    if (cruces.includes(undefined)) continue;
    for (let k = 1; k < cruces.length - 1; k++) {
      let sigue = -1;
      if (k < cruces.length - 2) {
        const hasta = cruces.slice(0, k + 2), nombre = hasta.join();
        if (!numeros.has(nombre)) numeros.set(nombre, red.estados.push(hasta) - 1);
        sigue = numeros.get(nombre);
      }
      if (!red.giros.has(cruces[k])) red.giros.set(cruces[k], []);
      red.giros.get(cruces[k]).push({antes: cruces.slice(0, k), hacia: cruces[k + 1], sigue});
    }
  }
  // Una calle privada sirve para salir de ahí o para llegar, no para pasar. De las calles unidas entre sí, son de todos las del
  // grupo más grande que se recorre sin entrar a una privada: ahí `zona` es -1. En las otras dice de qué parte privada son, con
  // lo que quedó encerrado adentro. Un camino solo usa las de la zona de la salida y las de la zona del destino.
  const unidas = agrupar(n), libres = agrupar(n), zonas = agrupar(n), mayor = new Int32Array(n).fill(-1), privada = e => filas[fila[e]][5] === PRIVADO;
  for (let e = 0; e < m; e++) {
    unidas.unir(A[e], B[e]);
    if (!privada(e)) libres.unir(A[e], B[e]);
  }
  for (let i = 0; i < n; i++) {
    const u = red.grupo[i] = unidas.de(i), l = libres.de(i);
    if (mayor[u] < 0 || libres.tam[l] > libres.tam[mayor[u]]) mayor[u] = l;
  }
  const encerrado = i => libres.de(i) !== mayor[red.grupo[i]];
  for (let e = 0; e < m; e++) if (encerrado(A[e]) && encerrado(B[e])) zonas.unir(A[e], B[e]);
  for (let e = 0; e < m; e++) red.zona[e] = encerrado(A[e]) ? zonas.de(A[e]) : encerrado(B[e]) ? zonas.de(B[e]) : privada(e) ? n + e : -1;
  // Los grupos muy chicos son restos sin conexión: no sirven para salir ni para llegar.
  const pocas = Math.min(SUELTAS, unidas.tam.reduce((a, b) => Math.max(a, b), 0));
  for (let i = 0; i < n; i++) red.isla[i] = +(unidas.tam[red.grupo[i]] < pocas);
  return red;
}

const punta = (red, d) => d & 1 ? red.A[d >> 1] : red.B[d >> 1], cola = (red, d) => d & 1 ? red.B[d >> 1] : red.A[d >> 1];
const datos = (red, e) => red.filas[red.fila[e]];

// Lo más cerca que pasa un tramo de un punto: a qué distancia, en qué parte de su dibujo y a cuántos metros de la punta A.
function acercar(red, e, x, y) {
  const {inicio, PX, PY} = red, k = Math.cos(y * 1e-5 * RAD), mejor = {e, d: Infinity};
  let recorrido = 0;
  for (let i = inicio[e]; i < inicio[e + 1] - 1; i++) {
    const ax = (PX[i] - x) * k, ay = PY[i] - y, dx = (PX[i + 1] - PX[i]) * k, dy = PY[i + 1] - PY[i], q = dx * dx + dy * dy;
    const t = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy) * GRADO;
    const largo = metros(PX[i], PY[i], PX[i + 1], PY[i + 1]);
    if (d < mejor.d) Object.assign(mejor, {d, i, metro: recorrido + t * largo, x: PX[i] + t * (PX[i + 1] - PX[i]), y: PY[i] + t * dy});
    recorrido += largo;
  }
  return mejor;
}
const fueraDeCaja = (red, e, x, y, radio) => {
  const r = radio / GRADO, rx = r / .87, c = red.caja, i = 4 * e;
  return x < c[i] - rx || x > c[i + 2] + rx || y < c[i + 1] - r || y > c[i + 3] + r;
};

// Las calles más cercanas a un punto, de menor a mayor distancia. Casi siempre alcanza con la primera; las otras sirven si
// desde esa no se puede salir. En una esquina van primero las comunes: si no, quien sale de ahí tomaría la privada como atajo.
// `suelta`: a cuántos metros hay una que no está unida al resto. `cercana`: a cuántos está la primera, sirva o no.
export function pegar(red, [lat, lng]) {
  const x = lng * 1e5, y = lat * 1e5;
  let cerca = [], limite = MUY_LEJOS, suelta = Infinity, cercana = Infinity;
  for (let e = 0; e < red.m; e++) {
    if (datos(red, e)[0] === FERRY || fueraDeCaja(red, e, x, y, limite)) continue;
    const p = acercar(red, e, x, y);
    if (p.d > limite) continue;
    cercana = Math.min(cercana, p.d);
    if (red.isla[red.A[e]]) { suelta = Math.min(suelta, p.d); continue; }
    cerca.push(p);
    limite = Math.min(limite, p.d + 200);
  }
  const orden = ({d, e}) => d + (red.zona[e] >= 0 || red.traba[e] ? 5 : 0);
  cerca = cerca.filter(p => p.d <= limite).sort((a, b) => orden(a) - orden(b) || a.e - b.e);
  return {cerca: cerca.slice(0, 6), suelta, cercana};
}

// Demora de un giro de `a` grados, en segundos. A la izquierda cuesta más que a la derecha.
const DEMORAS = Float64Array.from({length: 361}, (_, i) => {
  const a = i - 180;
  return 7.5 / (1 + Math.exp(a >= 0 ? -(13 / 1.075 * a / 180 - 6.5 * 1.075) : -(13 * 1.075 * -a / 180 - 6.5 / 1.075)));
});
function demora(red, d, f) {
  if (red.grado[punta(red, d)] <= 2) return 0;
  const a = red.rumbo[f] - red.rumbo[d ^ 1] - 180;
  return DEMORAS[Math.round(a - 360 * Math.round(a / 360)) + 180];
}

// El recorrido de menor costo entre dos puntos pegados a la red. `cortes` es lo que da marcarCortes y `recargo`, los tramos que
// conviene no repetir. `ciego` no mira vados ni 4x4, como otra aplicación. Se busca de tramo en tramo y no de cruce en cruce,
// para respetar los giros prohibidos. Da los tramos en orden, cada uno con su sentido, o qué tramos se alcanzan si no se llega.
function recorrer(red, o, f, {cortes = null, recargo = null, ciego = false} = {}) {
  const {X, Y, A, B, largo, desde, salen, giros, estados, mano, traba, zona} = red, dobles = 2 * red.m, total = dobles + estados.length;
  const costo = new Float64Array(total).fill(Infinity), por = new Int32Array(total).fill(-1), hechos = new Uint8Array(total), sentido = new Int32Array(estados.length);
  const zonaSalida = zona[o.e], zonaLlegada = zona[f.e], miradas = ciego ? 1 : 15;
  const tiempo = cortes?.size || recargo?.size ? red.tiempo.slice() : red.tiempo;
  for (const e of recargo || []) for (const lado of [0, 1]) tiempo[2 * e + lado] *= 1.5;
  // Lo que suman los cortes que se tocan al ir por una parte de un tramo. `a` y `b`: metros desde la punta A. `lado`: 0 si se
  // va de A a B y 1 si se vuelve.
  const castigo = (e, a, b, lado) => {
    let suma = 0;
    for (const parte of cortes?.get(e)?.values() || []) {
      const m = dentro(parte, a, b, lado);
      if (m > 0) suma += POR_CORTE + POR_METRO * m;
    }
    return suma;
  };
  const andar = (e, a, b, lado) => tiempo[2 * e + lado] * (largo[e] ? (b - a) / largo[e] : 1) + castigo(e, a, b, lado);
  // De la salida a cada punta de su tramo, y de cada punta del último tramo al destino: por el sentido en que se va.
  const salir = [andar(o.e, o.metro, largo[o.e], 0), andar(o.e, 0, o.metro, 1)], llegar = [andar(f.e, 0, f.metro, 0), andar(f.e, f.metro, largo[f.e], 1)];
  const directo = [0, 1].map(lado => o.e === f.e && (lado ? f.metro <= o.metro : f.metro >= o.metro)
    ? andar(o.e, Math.min(o.metro, f.metro), Math.max(o.metro, f.metro), lado) : Infinity);
  for (const e of cortes?.keys() || []) for (const lado of [0, 1]) tiempo[2 * e + lado] += castigo(e, 0, largo[e], lado);
  // Lo que falta en línea recta a la mayor velocidad: nunca es más que lo que falta de verdad.
  const kx = Math.cos(Math.max(...[o.y, f.y].map(Math.abs), 2.8e6) * 1e-5 * RAD), kt = GRADO * .998 / red.vmax;
  const falta = n => { const x = (X[n] - f.x) * kx, y = Y[n] - f.y; return Math.sqrt(x * x + y * y) * kt; };
  const claves = [], valores = [];
  const poner = (k, d) => {
    let i = claves.length;
    while (i) {
      const p = (i - 1) >> 1;
      if (claves[p] <= k) break;
      claves[i] = claves[p]; valores[i] = valores[p]; i = p;
    }
    claves[i] = k; valores[i] = d;
  };
  const sacar = () => {
    const d = valores[0], k = claves.pop(), v = valores.pop(), n = claves.length;
    if (n) {
      let i = 0;
      for (;;) {
        let j = 2 * i + 1;
        if (j >= n) break;
        if (j + 1 < n && claves[j + 1] < claves[j]) j++;
        if (claves[j] >= k) break;
        claves[i] = claves[j]; valores[i] = valores[j]; i = j;
      }
      claves[i] = k; valores[i] = v;
    }
    return d;
  };
  // Un estado es un tramo en un sentido (2e o 2e + 1) o, a partir de `dobles`, uno de los que recuerdan de dónde se viene.
  const ir = v => v < dobles ? v : sentido[v - dobles];
  const anotar = (v, d, c, antes) => {
    if (c >= costo[v]) return;
    costo[v] = c;
    por[v] = antes;
    if (v >= dobles) sentido[v - dobles] = d;
    poner(c + falta(punta(red, d)), v);
  };
  // En qué estado se queda al seguir por `s` desde el estado `v`, o -1 si eso completa un giro prohibido.
  const seguir = (reglas, v, s) => {
    const hacia = punta(red, s), pasos = v < dobles ? [cola(red, v), punta(red, v)] : estados[v - dobles];
    let queda = s, largo = 0;
    for (const {antes, hacia: cual, sigue} of reglas) {
      if (cual !== hacia || !antes.every((n, k) => n === pasos[pasos.length - 1 - antes.length + k])) continue;
      if (sigue < 0) return -1;
      // La fila más larga recuerda también a las más cortas.
      if (antes.length > largo) { largo = antes.length; queda = dobles + sigue; }
    }
    return queda;
  };
  // `ultimo` es el estado antes del tramo de llegada, y `entrada`, el sentido en que se entra a ese.
  let fin = Infinity, ultimo = -1, entrada = -1;
  for (const d of [2 * o.e, 2 * o.e + 1]) if (mano[o.e] !== 2 - (d & 1)) {
    if (directo[d & 1] < fin) { fin = directo[d & 1]; entrada = d; }
    anotar(d, d, salir[d & 1], -1);
  }
  while (claves.length) {
    if (claves[0] >= fin) break;
    const v = sacar();
    if (hechos[v]) continue;
    hechos[v] = 1;
    const d = ir(v), n = d & 1 ? A[d >> 1] : B[d >> 1], reglas = giros.get(n), libres = miradas & ~traba[d >> 1];
    for (let i = desde[n]; i < desde[n + 1]; i++) {
      const s = salen[i], e = s >> 1;
      if (s === (d ^ 1) || (zona[e] >= 0 && zona[e] !== zonaSalida && zona[e] !== zonaLlegada)) continue;
      const w = reglas ? seguir(reglas, v, s) : s;
      if (w < 0) continue;
      const c = costo[v] + demora(red, d, s) + POR_ENTRAR[traba[e] & libres];
      if (e === f.e) {
        const llega = c + llegar[s & 1];
        if (llega < fin) { fin = llega; ultimo = v; entrada = s; }
      }
      if (!hechos[w]) anotar(w, s, c + tiempo[s], v);
    }
  }
  if (fin === Infinity) {
    const alcanzados = new Uint8Array(red.m);
    for (let v = 0; v < total; v++) if (costo[v] < Infinity) alcanzados[ir(v) >> 1] = 1;
    return {alcanzados};
  }
  const sentidos = [entrada];
  for (let v = ultimo; v >= 0; v = por[v]) sentidos.push(ir(v));
  return {sentidos: sentidos.reverse()};
}
export function camino(red, o, f, opciones) {
  const {sentidos} = recorrer(red, o, f, opciones);
  return sentidos ? describir(red, o, f, sentidos) : null;
}

// Dibujo, distancia, tiempo y partes de un camino ya elegido. `vados`: a cuántos metros de la salida está cada uno.
// `partes`: qué se recorre de cada tramo, en metros desde su punta A, y para qué lado. `cruces`: en qué punto del dibujo empieza
// cada tramo, menos el primero. `peligros`: qué vados, partes para 4x4, balsas y partes privadas son, para saber si dos caminos
// pasan por los mismos.
function describir(red, o, f, sentidos) {
  const {inicio, PX, PY, largo} = red, puntos = [], rutas = [], vados = [], partes = [], cruces = [], peligros = [];
  let total = 0, segundos = 0, tierra = 0, cuatro = 0, balsa = false, privado = false, mojado = false, ruta = null;
  const poner = (lista, x, y) => {
    const p = [Math.round(y) / 1e5, Math.round(x) / 1e5], u = lista.at(-1);
    if (!u || u[0] !== p[0] || u[1] !== p[1]) lista.push(p);
  };
  sentidos.forEach((d, n) => {
    const e = d >> 1, atras = d & 1, [clase, velocidad, , , piso, acceso, cuidado, nombre] = datos(red, e), primero = n === 0, final = n === sentidos.length - 1;
    const [de, hasta] = [primero ? o : null, final ? f : null], trozo = [];
    if (de) poner(trozo, de.x, de.y);
    // Los puntos del dibujo que quedan entre los dos extremos, en el sentido en que se va.
    const i0 = de ? (atras ? de.i : de.i + 1) : (atras ? inicio[e + 1] - 1 : inicio[e]);
    const i1 = hasta ? (atras ? hasta.i + 1 : hasta.i) : (atras ? inicio[e] : inicio[e + 1] - 1);
    for (let i = i0; atras ? i >= i1 : i <= i1; i += atras ? -1 : 1) poner(trozo, PX[i], PY[i]);
    if (hasta) poner(trozo, hasta.x, hasta.y);
    const desdeA = de ? de.metro : atras ? largo[e] : 0, hastaA = hasta ? hasta.metro : atras ? 0 : largo[e], m = Math.abs(hastaA - desdeA);
    partes.push([e, Math.min(desdeA, hastaA), Math.max(desdeA, hastaA), atras]);
    // Tocar apenas la punta de un tramo no es pasar por él.
    if (m > .5) {
      if (cuidado & VADO && !mojado) vados.push(total);
      mojado = !!(cuidado & VADO);
      if (cuidado & CUATRO) cuatro += m;
      if (acceso === PRIVADO) privado = true;
      // Con las dos puntas: dos calles que terminan en la misma esquina pueden medir lo mismo.
      if (cuidado & (VADO | CUATRO) || acceso === PRIVADO || clase === FERRY) {
        const a = inicio[e], b = inicio[e + 1] - 1;
        peligros.push([a, (a + b) >> 1, b].flatMap(i => [PX[i], PY[i]]).concat(b - a, Math.round(largo[e])).join());
      }
    }
    total += m;
    segundos += m / (velocidad / 3.6) + (clase === FERRY ? ESPERA_BALSA : 0) + (n ? demora(red, sentidos[n - 1], d) : 0);
    if (piso === 2) tierra += m;
    if (clase === FERRY) balsa = true;
    if (n) cruces.push(puntos.length - 1);
    for (const p of trozo) poner(puntos, p[1] * 1e5, p[0] * 1e5);
    if (!nombre) ruta = null;
    else {
      if (ruta?.ref !== nombre) rutas.push(ruta = {ref: nombre, puntos: []});
      for (const p of trozo) poner(ruta.puntos, p[1] * 1e5, p[0] * 1e5);
    }
  });
  if (puntos.length < 2) puntos.push([...puntos[0]]);
  return {puntos, cruces, metros: total, segundos, tierra, balsa, vados, cuatro, privado, peligros, rutas: rutas.filter(r => r.puntos.length > 1),
    tramos: sentidos.map(d => d >> 1), partes};
}

// Entre qué metros de un tramo se está a menos de `radio` de un punto.
function dentroDe(red, e, x, y, radio) {
  const {inicio, PX, PY} = red, k = Math.cos(y * 1e-5 * RAD), r = radio / GRADO;
  let recorrido = 0, desde = Infinity, hasta = -Infinity;
  for (let i = inicio[e]; i < inicio[e + 1] - 1; i++) {
    const ax = (PX[i] - x) * k, ay = PY[i] - y, dx = (PX[i + 1] - PX[i]) * k, dy = PY[i + 1] - PY[i], q = dx * dx + dy * dy;
    const largo = metros(PX[i], PY[i], PX[i + 1], PY[i + 1]), b = ax * dx + ay * dy, raiz = Math.sqrt(b * b - q * (ax * ax + ay * ay - r * r));
    const [t0, t1] = [Math.max(0, (-b - raiz) / q), Math.min(1, (-b + raiz) / q)];
    if (t0 <= t1) {
      desde = Math.min(desde, recorrido + t0 * largo);
      hasta = Math.max(hasta, recorrido + t1 * largo);
    }
    recorrido += largo;
  }
  return desde <= hasta ? [desde, hasta] : null;
}

// Metros de una parte de un tramo que tocan un corte, si se va para ese lado. Un corte sin lado vale para los dos.
const dentro = ([desde, hasta, cerrado], a, b, lado) => cerrado === undefined || cerrado === lado ? Math.min(b, hasta) - Math.max(a, desde) : 0;

// Qué parte de cada tramo toca cada corte. `lineas` son tramos cerrados dibujados: cuenta avanzar a lo largo de ellos, no
// cruzarlos. `manos` son iguales, pero solo está cerrado ir en el orden del dibujo. `puntos` son [lat, lng, radio]. Devuelve un
// Map de tramo a otro Map, del número de corte (en ese orden) a [desde, hasta], en metros desde la punta A del tramo. Los de
// `manos` dicen también el lado cerrado: 0 es ir de A a B.
export function marcarCortes(red, {lineas = [], manos = [], puntos = []}) {
  const marcados = new Map(), SOBRE = 25, CELDA = 60;
  const marcar = (e, c, parte) => { if (!marcados.has(e)) marcados.set(e, new Map()); marcados.get(e).set(c, parte); };
  [...lineas, ...manos].forEach((linea, c) => {
    const p = linea.map(([lat, lng]) => [lng * 1e5, lat * 1e5]), celdas = new Map(), caja = [Infinity, Infinity, -Infinity, -Infinity];
    let metro = 0;
    for (let i = 1; i < p.length; i++) {
      const [[ax, ay], [bx, by]] = [p[i - 1], p[i]], l = metros(ax, ay, bx, by), partes = Math.ceil(l / 50) || 1;
      for (let k = 0; k < partes; k++) {
        const x = ax + (bx - ax) * k / partes, y = ay + (by - ay) * k / partes, trozo = {x, y, dx: (bx - ax) / partes, dy: (by - ay) / partes, metro: metro + l * k / partes, l: l / partes};
        const cx = Math.floor(x / CELDA), cy = Math.floor(y / CELDA);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const clave = (cx + i) * 2 ** 22 + cy + j;
          if (!celdas.has(clave)) celdas.set(clave, []);
          celdas.get(clave).push(trozo);
        }
      }
      metro += l;
    }
    for (const [x, y] of p) { caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y); caja[2] = Math.max(caja[2], x); caja[3] = Math.max(caja[3], y); }
    const enLinea = (x, y) => {
      let mejor = null, menor = SOBRE;
      for (const t of celdas.get(Math.floor(x / CELDA) * 2 ** 22 + Math.floor(y / CELDA)) || []) {
        const k = Math.cos(y * 1e-5 * RAD), ax = (t.x - x) * k, ay = t.y - y, dx = t.dx * k, q = dx * dx + t.dy * t.dy;
        const f = q ? Math.max(0, Math.min(1, -(ax * dx + ay * t.dy) / q)) : 0, d = Math.hypot(ax + f * dx, ay + f * t.dy) * GRADO;
        if (d <= menor) { menor = d; mejor = t.metro + f * t.l; }
      }
      return mejor;
    };
    for (let e = 0; e < red.m; e++) {
      const k = 4 * e;
      if (red.caja[k] > caja[2] + 20 || red.caja[k + 2] < caja[0] - 20 || red.caja[k + 1] > caja[3] + 20 || red.caja[k + 3] < caja[1] - 20) continue;
      const avances = [0, 0];  // Yendo de A a B, y volviendo.
      let antes = null, recorrido = 0, desde = Infinity, hasta = 0;
      for (let i = red.inicio[e]; i < red.inicio[e + 1] - 1; i++) {
        const l = metros(red.PX[i], red.PY[i], red.PX[i + 1], red.PY[i + 1]), partes = Math.ceil(l / 20) || 1;
        for (let j = 0; j <= partes; j++) {
          const en = enLinea(red.PX[i] + (red.PX[i + 1] - red.PX[i]) * j / partes, red.PY[i] + (red.PY[i + 1] - red.PY[i]) * j / partes);
          if (en !== null && antes !== null) avances[+(en < antes)] += Math.min(Math.abs(en - antes), l / partes);
          if (en !== null) {
            hasta = recorrido + l * j / partes;
            desde = Math.min(desde, hasta);
          }
          antes = en;
        }
        recorrido += l;
      }
      const [ida, vuelta] = avances, mano = c >= lineas.length, avance = mano ? Math.max(ida, vuelta) : ida + vuelta;
      if (avance >= 75 || (red.largo[e] > 5 && avance >= .8 * red.largo[e])) marcar(e, c, [desde, hasta, ...(mano ? [+(vuelta > ida)] : [])]);
    }
  });
  puntos.forEach(([lat, lng, radio], i) => {
    const x = lng * 1e5, y = lat * 1e5;
    for (let e = 0; e < red.m; e++) {
      const parte = !fueraDeCaja(red, e, x, y, radio) && dentroDe(red, e, x, y, radio);
      if (parte) marcar(e, lineas.length + manos.length + i, parte);
    }
  });
  return marcados;
}

// El mejor camino entre dos lugares ya pegados. Desde la calle más cercana puede no haber salida, o no poderse llegar a ella: se
// prueba con las siguientes. Una búsqueda sin camino ya recorrió todo lo que se alcanza desde esa salida: las otras llegadas a las
// que no llegó se saltean, salvo que estén en una parte privada, donde no entró. `saltos`: cuántos metros más lejos que la calle
// más cercana está la que se usa, en cada punta. `sueltas`: lo mismo, contra la más cercana que no está unida al resto.
function unir(red, salida, llegada, opciones) {
  const {zona, grupo, A} = red, sinLlegar = new Map(salida.cerca.map(o => [o, new Set()]));
  const pares = salida.cerca.flatMap((o, a) => llegada.cerca.map((f, b) => ({o, f, orden: a + b}))).sort((p, q) => p.orden - q.orden);
  for (const {o, f} of pares) {
    if (grupo[A[o.e]] !== grupo[A[f.e]] || sinLlegar.get(o).has(f)) continue;
    const {sentidos, alcanzados} = recorrer(red, o, f, opciones);
    if (sentidos) return {...describir(red, o, f, sentidos), saltos: [o.d - salida.cercana, f.d - llegada.cercana],
      sueltas: [o.d - salida.suelta, f.d - llegada.suelta].map(m => Math.max(0, m))};
    for (const otra of llegada.cerca) if (!alcanzados[otra.e] && [-1, zona[o.e], zona[f.e]].includes(zona[otra.e])) sinLlegar.get(o).add(otra);
  }
  return null;
}

// `traer(nombre, version)` da el contenido de un archivo de calles/. Lo que devuelve busca caminos: `firmes` son cortes con
// lugar conocido (`lineas`, `manos` y `puntos`) y `quizas`, los de ubicación aproximada, por los que no se propone cualquier
// desvío. Los radios son los que mira la revisión.
export function crearBuscador(traer) {
  const archivos = new Map();
  let ultima = null;
  // Cada archivo se guarda con la versión que le da el índice: después de una publicación no se mezclan calles viejas y nuevas.
  // Si falla una descarga, la próxima búsqueda la intenta de nuevo, con el índice de ese momento.
  const archivo = (nombre, version) => {
    const guardado = archivos.get(nombre);
    if (guardado && guardado.version === version) return guardado.datos;
    const nuevo = {version, datos: traer(nombre, version).catch(error => {
      if (archivos.get(nombre) === nuevo) archivos.delete(nombre);
      archivos.delete('indice');
      throw error;
    })};
    archivos.set(nombre, nuevo);
    return nuevo.datos;
  };
  async function indice() {
    const i = await archivo('indice');
    if (i.formato !== FORMATO) throw Object.assign(new Error('Otra versión'), {codigo: 'version'});
    return i;
  }
  const cuadros = (i, [x, y], radio) => {
    const r = radio / GRADO, c = v => Math.floor(v / i.cuadro), nombres = [];
    for (let a = c(x - r / .9); a <= c(x + r / .9); a++) for (let b = c(y - r); b <= c(y + r); b++) if (i.archivos[a + '_' + b]) nombres.push(a + '_' + b);
    return nombres;
  };
  // `sigue()` dice si la búsqueda todavía le interesa a alguien: puede haber llegado otra.
  const seguir = sigue => { if (!sigue()) throw Object.assign(new Error('Cancelada'), {codigo: 'cancelada'}); };
  // Las huellas solo se usan cerca de las puntas: un viaje largo no va por caminos de campo.
  async function cargar(i, conHuellas, otros, sigue) {
    const nombres = ['principal', ...conHuellas, ...otros], clave = nombres.map(n => n + ' ' + i.archivos[n]).join() + '|' + conHuellas.length;
    if (ultima?.clave === clave) return ultima.red;
    const partes = await Promise.all(nombres.map(async (n, k) => ({datos: await archivo(n, i.archivos[n]), huellas: k > 0 && k <= conHuellas.length})));
    seguir(sigue);  // `guiar` usa la red de la última: una cancelada no la cambia.
    ultima = {clave, red: armarRed(partes)};
    return ultima.red;
  }
  async function intentar({extremos, firmes = {}, quizas = []}, sigue) {
    const i = await indice(), puntas = extremos.map(([lat, lng]) => [lng * 1e5, lat * 1e5]);
    const recta = Array.from({length: 101}, (_, k) => puntas[0].map((v, c) => v + (puntas[1][c] - v) * k / 100));
    const radios = puntas.map(() => ALREDEDOR), deLasPuntas = () => [...new Set(puntas.flatMap((p, k) => cuadros(i, p, radios[k])))].sort(), otros = new Set();
    let cerca = deLasPuntas();
    const sumar = (lugares, radio) => {
      for (const p of lugares) for (const n of cuadros(i, p, radio)) if (!cerca.includes(n)) otros.add(n);
    };
    sumar(recta, JUNTO_A_RECTA);
    // `rodeo`: metros en línea recta de la salida al borde de un cuadro y de ahí al destino.
    const porRodeo = Object.keys(i.archivos).filter(n => n !== 'principal').map(n => {
      const [x, y] = n.split('_').map(v => v * i.cuadro), dentro = (v, desde) => Math.max(desde, Math.min(desde + i.cuadro, v));
      return {n, rodeo: puntas.reduce((s, [px, py]) => s + metros(px, py, dentro(px, x), dentro(py, y)), 0)};
    }).sort((a, b) => a.rodeo - b.rodeo).slice(0, CUADROS);
    // De un corte que ya abarca la salida o el destino no hay forma de alejarse: no sirve para elegir por dónde ir.
    const evitable = ([lat, lng, radio]) => puntas.every(([x, y]) => metros(x, y, lng * 1e5, lat * 1e5) > radio);
    const {lineas = [], manos = []} = firmes, puntos = (firmes.puntos || []).filter(evitable), seguros = lineas.length + manos.length + puntos.length;
    const cortes = {lineas, manos, puntos: [...puntos, ...quizas.filter(evitable)].map(([lat, lng, radio]) => [lat, lng, radio + HOLGURA])};
    let red, pegados, marcados, ir, tocados, rapido, sinFirmes, sinNinguno, hallados = 0;
    // Los firmes primero: rodear uno vale aunque se pase cerca de uno dudoso.
    const menos = (a, b) => { const [p, q] = [a, b].map(tocados); return p.firmes < q.firmes || (p.firmes === q.firmes && p.total < q.total); };
    for (;;) {
      for (;;) {
        red = await cargar(i, cerca, [...otros].filter(n => !cerca.includes(n)).sort(), sigue);
        await new Promise(ok => setTimeout(ok));  // Deja entrar los mensajes.
        seguir(sigue);
        pegados = extremos.map(p => pegar(red, p));
        const cortas = [0, 1].filter(k => radios[k] < LEJANIA && (pegados[k].cerca[0]?.d ?? MUY_LEJOS) - pegados[k].suelta > SALTO);
        if (!cortas.length) break;
        for (const k of cortas) radios[k] *= 2;
        cerca = deLasPuntas();
      }
      if (pegados.some(p => !p.cerca.length)) return {codigo: 'lejos', caminos: []};
      marcados = marcarCortes(red, cortes);
      const firmesAca = new Map([...marcados].map(([e, c]) => [e, new Map([...c].filter(([n]) => n < seguros))]).filter(([, c]) => c.size));
      const cortesDe = ([e, a, b, lado]) => [...marcados.get(e) || []].filter(([, parte]) => dentro(parte, a, b, lado) > 0).map(([n]) => n);
      tocados = c => {
        const suyos = new Set(c.partes.flatMap(cortesDe));
        return {total: suyos.size, firmes: [...suyos].filter(n => n < seguros).length};
      };
      ir = opciones => unir(red, ...pegados, opciones);
      rapido = ir();
      sinFirmes = rapido && tocados(rapido).firmes ? ir({cortes: firmesAca}) : null;
      if (sinFirmes && !menos(sinFirmes, rapido)) sinFirmes = null;
      const base = sinFirmes || rapido;
      sinNinguno = base && tocados(base).total > tocados(base).firmes ? ir({cortes: marcados}) : null;
      // Por un corte de ubicación aproximada no se propone un viaje mucho más largo: puede no estar en el camino.
      if (sinNinguno && !(menos(sinNinguno, base) && sinNinguno.segundos <= base.segundos * 1.5 + 1200)) sinNinguno = null;
      // Con las calles chicas de alrededor puede haber algo mejor, y hacen falta para rodear un corte.
      const antes = otros.size + cerca.length;
      if (!rapido) {
        radios.fill(Math.max(CERCA_CORTE, ...radios));
        cerca = deLasPuntas();
        sumar(recta, CERCA_CORTE);
      }
      for (const c of [rapido, sinFirmes, sinNinguno]) if (c) {
        for (const {n, rodeo} of porRodeo) if (rodeo < c.segundos * RINDE && !cerca.includes(n)) otros.add(n);
        sumar(c.puntos.map(([lat, lng]) => [lng * 1e5, lat * 1e5]), JUNTO_A_CAMINO);
        sumar(c.partes.filter(p => cortesDe(p).length).flatMap(([e]) => [red.A[e], red.B[e]].map(n => [red.X[n], red.Y[n]])), CERCA_CORTE);
      }
      if (rapido) hallados++;
      if (otros.size + cerca.length === antes || hallados === VUELTAS || (hallados === 2 && !sinFirmes && !sinNinguno)) break;
    }
    if (!rapido) return {codigo: 'sinCamino', caminos: []};
    const caminos = [{...rapido, tipo: 'rapido'}], igual = c => caminos.some(p => p.tramos.length === c.tramos.length && p.tramos.every((e, k) => e === c.tramos[k]));
    for (const c of [sinFirmes, sinNinguno]) if (c && !igual(c)) caminos.push({...c, tipo: 'desvio'});
    if (caminos.length < 3) {
      // Otro camino razonable, para elegir: no mucho más largo y distinto en una buena parte.
      const base = caminos.at(-1), usados = new Set(base.tramos), otro = ir({cortes: marcados, recargo: usados});
      if (otro && otro.segundos <= base.segundos * 1.3 + 120 && !menos(base, otro)) {
        const comun = otro.tramos.reduce((s, e) => s + (usados.has(e) ? red.largo[e] : 0), 0);
        if (comun <= .75 * base.metros && !igual(otro)) caminos.push({...otro, tipo: 'otro'});
      }
    }
    return {codigo: 'ok', fecha: i.fecha, caminos: caminos.map(({tramos, partes, ...c}) => c)};
  }
  return {
    // Si en el medio se publicaron otras calles, lo que se baja no es lo que dice el índice: se empieza otra vez con el nuevo.
    buscar: (pedido, sigue = () => true) => intentar(pedido, sigue).catch(error => {
      if (error.cambio && sigue()) return intentar(pedido, sigue);
      throw error;
    }),
    // Por dónde iría otra aplicación para pasar por esas paradas: no conoce los cortes ni los vados. Usa las calles de la última
    // búsqueda. Da un camino como los de `buscar`, o null.
    async guiar(paradas) {
      if (!ultima) return null;
      const {red} = ultima, lugares = paradas.map(p => pegar(red, p));
      let todo = null;
      for (let k = 1; k < lugares.length; k++) {
        const c = unir(red, lugares[k - 1], lugares[k], {ciego: true});
        if (!c) return null;
        const antes = todo?.puntos.length;
        todo = todo ? {puntos: [...todo.puntos, ...c.puntos], cruces: [...todo.cruces, antes, ...c.cruces.map(i => i + antes)], metros: todo.metros + c.metros,
          segundos: todo.segundos + c.segundos, tierra: todo.tierra + c.tierra, balsa: todo.balsa || c.balsa, vados: [...todo.vados, ...c.vados.map(m => m + todo.metros)],
          cuatro: todo.cuatro + c.cuatro, privado: todo.privado || c.privado, peligros: [...todo.peligros, ...c.peligros], rutas: [...todo.rutas, ...c.rutas],
          saltos: [todo.saltos[0], c.saltos[1]], sueltas: [todo.sueltas[0], c.sueltas[1]]} : c;
      }
      return todo;
    },
    // Adelanta la descarga de lo que usan todos los viajes.
    async preparar() {
      const i = await indice();
      await archivo('principal', i.archivos.principal);
    }
  };
}

const suma = async datos => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', datos)), b => b.toString(16).padStart(2, '0')).join('');
// Para la página: pide a este mismo sitio y con la versión de cada archivo, así el navegador puede reutilizar su copia.
export function buscadorDelSitio() {
  return crearBuscador(async (nombre, version) => {
    const control = new AbortController(), limite = setTimeout(() => control.abort(), 50000);
    try {
      // La dirección lleva la versión, pero el servidor da siempre la que está publicada: se comprueba que sea esa. La copia del
      // navegador puede ser de un momento en que no coincidían. Sin https no hay con qué comprobarla.
      for (const cache of version ? ['default', 'reload'] : ['no-cache']) {
        const r = await fetch(new URL(`calles/${nombre}.json${version ? '?' + version : ''}`, import.meta.url), {signal: control.signal, cache});
        if (!r.ok) throw new Error('Error ' + r.status);
        const datos = await r.arrayBuffer();
        if (!version || !globalThis.crypto?.subtle || (await suma(datos)).startsWith(version)) return JSON.parse(new TextDecoder().decode(datos));
      }
      throw Object.assign(new Error('Se publicaron otras calles'), {cambio: true});
    } catch (error) {
      throw Object.assign(new Error(String(error)), {codigo: 'red', cambio: error.cambio});
    } finally { clearTimeout(limite); }
  });
}
