import { accion, claveSitio } from './config.js';

function cargarTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fallo = () => { script.remove(); reject(new Error('turnstile')); };
    const limite = setTimeout(fallo, 15000);
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => { clearTimeout(limite); resolve(window.turnstile); };
    script.onerror = () => { clearTimeout(limite); fallo(); };
    document.head.append(script);
  });
}

// El ID viaja en cData y en el reporte. Siteverify debe devolver el mismo ID.
export function crearVerificacion(cambiar) {
  const caja = document.getElementById('desafio');
  const estado = document.getElementById('verificacion');
  const reintentar = document.getElementById('reintentarVerificacion');
  let widget, intento = 0;

  function quitar() {
    ++intento;
    if (widget !== undefined) window.turnstile.remove(widget);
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
      const id = crypto.randomUUID();
      widget = api.render(caja, {
        sitekey: claveSitio, action: accion, cData: id, language: 'es',
        size: caja.clientWidth < 300 ? 'compact' : 'flexible',
        appearance: 'interaction-only', retry: 'never', 'refresh-expired': 'manual',
        'response-field': false,
        callback(respuesta) {
          if (actual !== intento) return;
          estado.textContent = '';
          reintentar.hidden = true;
          cambiar({id, respuesta});
        },
        'before-interactive-callback': () => {
          if (actual === intento) estado.textContent = 'Completá la verificación para enviar el reporte.';
        },
        'error-callback': error, 'expired-callback': vencio, 'timeout-callback': vencio,
        'unsupported-callback': error
      });
    } catch { error(); }
  }
  reintentar.onclick = iniciar;
  return {iniciar, quitar};
}
