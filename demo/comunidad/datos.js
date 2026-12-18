import { supabaseURL, clavePublica, sitio, canal, claveSitio, accion } from './config.js';

export let local = null;
/* solo-demo */
if (canal === 'demo' && new URLSearchParams(location.search).has('ejemplo')) {
  local = await import('./ejemplo.js');
}
/* /solo-demo */
const SESION = 'mapa-inuncaciones-py/sesion';
const baseConfigurada = Boolean(canal && supabaseURL && clavePublica?.startsWith('sb_publishable_'));
export const envioConfigurado = Boolean(baseConfigurada && claveSitio && accion &&
  (canal === 'produccion' ? sitio === '' : sitio));

async function pedir(ruta, { token, espera = 15000, ...opciones } = {}) {
  const destino = ruta.startsWith('/api/') ? sitio : supabaseURL;
  const headers = { ...opciones.headers };
  if (destino === supabaseURL) headers.apikey = clavePublica;
  if (token) headers.Authorization = 'Bearer ' + token;
  if (typeof opciones.body === 'string') headers['Content-Type'] = 'application/json';
  const res = await fetch(destino + ruta, { cache: 'no-store', ...opciones, headers, signal: AbortSignal.timeout(espera) });
  if (res.ok) return res;
  const { message } = await res.json().catch(() => ({}));
  throw Object.assign(new Error(message || 'Error ' + res.status), { estado: res.status });
}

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

async function leerReportes() {
  if (local) return local.reportes();
  if (!baseConfigurada) throw new Error('base_no_configurada');
  const reportes = [];
  for (let offset = 0; ; offset += 500) {
    const pagina = await (await pedir('/rest/v1/reportes_vecinales?select=fila,columna,incidente,via,origen,creado,revision'
      + '&canal=eq.' + canal + '&order=creado&limit=500&offset=' + offset)).json();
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

async function enviar(ruta, datos, desafio) {
  if (!envioConfigurado) throw new Error('envio_no_configurado');
  if (!desafio?.respuesta) throw new Error('verificacion_invalida');
  const token = await sesion(), {id, respuesta} = desafio;
  const envio = await pedir(ruta, { method: 'POST', token, espera: 25000,
    body: JSON.stringify({ id, respuesta, ...datos }) });
  if (envio.status !== 201) throw new Error('envio_fallido');
  return token;
}

export async function enviarContacto({ correo, motivo, mensaje }, desafio) {
  await enviar('/api/contacto', { correo, motivo, mensaje }, desafio);
}

// Devuelve false si el reporte se guardó pero la foto no.
export async function guardar({ descripcion, ...reporte }, foto, desafio) {
  if (local) return local.guardar(reporte);
  const token = await enviar('/api/reportes', { ...reporte, descripcion: descripcion || null }, desafio);
  if (!foto) return true;
  return pedir(`/storage/v1/object/fotos-vecinales/${desafio.id}.jpg`, { method: 'POST', token, espera: 60000,
    headers: { 'Content-Type': 'image/jpeg' }, body: foto }).then(() => true, () => false);
}
