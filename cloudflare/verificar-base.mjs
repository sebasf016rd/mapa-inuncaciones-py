import { clavePublica, supabaseURL } from '../demo/comunidad/config.js';
import { lecturaReportes } from '../demo/comunidad/zonas.js';

const url = new URL('/rest/v1/reportes_vecinales', supabaseURL);
// La misma lectura que hace la página, para que un cambio en ella se pruebe contra la base real.
url.search = lecturaReportes + '&canal=eq.demo&limit=0';
const respuesta = await fetch(url, {
  headers: { apikey: clavePublica }, redirect: 'error', signal: AbortSignal.timeout(15000)
});
if (!respuesta.ok) {
  throw new Error(`Supabase no permite consultar el canal de reportes (HTTP ${respuesta.status}). Revisá la migración separar_canales y el permiso de lectura.`);
}
if (!Array.isArray(await respuesta.json())) throw new Error('Respuesta inesperada de Supabase');
console.log('Supabase admite la lectura de reportes por canal.');
