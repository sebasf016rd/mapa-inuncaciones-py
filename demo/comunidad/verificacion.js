import { accion, claveSitio } from './config.js';

let cargando = null;

function cargarTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return cargando ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fallo = () => { script.remove(); cargando = null; reject(new Error('turnstile')); };
    const limite = setTimeout(fallo, 15000);
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => {
      clearTimeout(limite);
      if (window.turnstile) resolve(window.turnstile);
      else fallo();
    };
    script.onerror = () => { clearTimeout(limite); fallo(); };
    document.head.append(script);
  });
}

function nuevoUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Qué ID lleva cada mensaje. Uno que ya se intentó enviar conserva el suyo: si había llegado y se perdió la respuesta, la base
// no lo guarda dos veces. Con cualquier cambio es otro mensaje y lleva otro ID.
export function crearIds(nuevo = nuevoUUID) {
  const enviados = new Map();
  let libre = nuevo();
  return {
    de: contenido => enviados.get(contenido) ?? libre,
    enviar(contenido) {
      if (enviados.has(contenido)) return;
      enviados.set(contenido, libre);
      libre = nuevo();
    }
  };
}

// El ID viaja en cData y en el envío. Siteverify debe devolver el mismo ID. Si no se dice cuál, cada verificación usa uno nuevo.
export function crearVerificacion(cambiar, action = accion, pedirId = nuevoUUID) {
  const caja = document.getElementById('desafio');
  const estado = document.getElementById('verificacion');
  const reintentar = document.getElementById('reintentarVerificacion');
  let widget, intento = 0;

  function quitar() {
    ++intento;
    if (widget !== undefined) window.turnstile?.remove(widget);
    widget = undefined;
    estado.textContent = '';
    reintentar.hidden = true;
    cambiar(null);
  }

  async function iniciar() {
    quitar();
    const actual = intento;
    estado.textContent = 'Verificando para evitar envíos automáticos…';
    function fallo(mensaje) {
      if (actual !== intento) return;
      cambiar(null);
      estado.textContent = mensaje;
      reintentar.hidden = false;
    }
    const error = () => { fallo('No se pudo verificar. Revisá tu conexión y reintentá.'); return true; };
    const vencio = () => fallo('La verificación venció. Completala de nuevo para enviar.');
    try {
      const api = await cargarTurnstile();
      if (actual !== intento) return;
      const id = pedirId();
      const ancho = caja.clientWidth;
      widget = api.render(caja, {
        sitekey: claveSitio, action, cData: id, language: 'es',
        size: ancho > 0 && ancho < 300 ? 'compact' : 'flexible',
        appearance: 'interaction-only', retry: 'never', 'refresh-expired': 'manual',
        'response-field': false,
        callback(respuesta) {
          if (actual !== intento) return;
          estado.textContent = '';
          reintentar.hidden = true;
          cambiar({id, respuesta});
        },
        'before-interactive-callback': () => {
          if (actual === intento) estado.textContent = 'Completá la verificación para enviar.';
        },
        'error-callback': error, 'expired-callback': vencio, 'timeout-callback': vencio,
        'unsupported-callback': error
      });
    } catch { error(); }
  }
  reintentar.onclick = iniciar;
  return {iniciar, quitar};
}
