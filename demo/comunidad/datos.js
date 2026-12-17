// Base de datos de los reportes. Con los dos campos vacíos, los reportes quedan solo en esta pestaña.
// Solo van datos públicos. Si cambia la URL, actualizala también a connect-src en index.html.
const supabaseURL = 'https://ednqlbtpltyflissutgn.supabase.co';
const clavePublica = 'sb_publishable_d-Xn-4kMwm1BRlmJ6hxVYw_krabP5hk';

// Con ?ejemplo se ven reportes inventados y nada se envía a la base.
export const ejemplo = new URLSearchParams(location.search).has('ejemplo');
export const enLinea = !ejemplo && Boolean(supabaseURL && clavePublica.startsWith('sb_publishable_'));
const PRUEBAS = 'mapa-inuncaciones-py/demo/v1', SESION = 'mapa-inuncaciones-py/sesion';

async function pedir(ruta, { token, espera = 15000, ...opciones } = {}) {
  const headers = { apikey: clavePublica, ...opciones.headers };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (typeof opciones.body === 'string') headers['Content-Type'] = 'application/json';
  const res = await fetch(supabaseURL + ruta, { cache: 'no-store', ...opciones, headers, signal: AbortSignal.timeout(espera) });
  if (res.ok) return res;
  const { message } = await res.json().catch(() => ({}));
  throw Object.assign(new Error(message || 'Error ' + res.status), { estado: res.status });
}

// Sesión anónima, creada al enviar el primer reporte. Sirve para limitar los envíos repetidos.
async function sesion() {
  let actual = JSON.parse(localStorage.getItem(SESION) || 'null');
  if (actual?.vence > Date.now() + 60000) return actual.token;
  const entrar = (ruta, datos) => pedir('/auth/v1/' + ruta, { method: 'POST', body: JSON.stringify(datos) });
  let res;
  if (actual) {
    res = await entrar('token?grant_type=refresh_token', { refresh_token: actual.renovar })
      .catch(e => { if (!(e.estado >= 400 && e.estado < 429)) throw e; });
  }
  res ??= await entrar('signup', { data: {} });
  const datos = await res.json();
  actual = { token: datos.access_token, renovar: datos.refresh_token, vence: Date.now() + datos.expires_in * 1000 };
  localStorage.setItem(SESION, JSON.stringify(actual));
  return actual.token;
}

const recientes = () => JSON.parse(sessionStorage.getItem(PRUEBAS) || '[]')
  .filter(r => Date.now() - Date.parse(r.creado) < 48 * 3600000);

async function leerReportes() {
  if (!enLinea) return ejemplo ? [...(await import('./ejemplo.js')).reportes(), ...recientes()] : recientes();
  const reportes = [];
  for (let offset = 0; ; offset += 500) {
    const pagina = await (await pedir('/rest/v1/reportes_vecinales?select=fila,columna,incidente,via,origen,creado,revision'
      + '&order=creado&limit=500&offset=' + offset)).json();
    reportes.push(...pagina);
    if (pagina.length < 500) return reportes;
  }
}

// Agrupa los reportes de 48 h por zona, del más nuevo al más viejo.
export async function leerZonas() {
  const zonas = new Map();
  for (const r of (await leerReportes()).sort((a, b) => Date.parse(b.creado) - Date.parse(a.creado))) {
    const clave = r.fila + '/' + r.columna;
    if (!zonas.has(clave)) zonas.set(clave, { fila: r.fila, columna: r.columna, reportes: [] });
    zonas.get(clave).reportes.push(r);
  }
  return [...zonas.values()];
}

// Devuelve false si el reporte se guardó pero la foto no.
export async function guardar({ descripcion, ...reporte }, foto) {
  if (!enLinea) {
    sessionStorage.setItem(PRUEBAS, JSON.stringify([...recientes(), { ...reporte, creado: new Date().toISOString(), revision: 'pendiente' }]));
    return true;
  }
  const token = await sesion(), id = crypto.randomUUID();
  await pedir('/rest/v1/reportes_vecinales', { method: 'POST', token, headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ id, ...reporte, descripcion: descripcion || null }) });
  if (!foto) return true;
  return pedir(`/storage/v1/object/fotos-vecinales/${id}.jpg`, { method: 'POST', token, espera: 60000,
    headers: { 'Content-Type': 'image/jpeg' }, body: foto }).then(() => true, () => false);
}
