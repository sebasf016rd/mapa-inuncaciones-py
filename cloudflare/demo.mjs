// Punto de entrada exclusivo de wrangler.jsonc. Producción sigue usando worker.mjs directamente.
import mapa from './worker.mjs';
import {atenderFuente} from './api-fuentes.mjs';
import {atenderRefugios} from './api-refugios.mjs';
import respaldo from './.fuentes-demo.json' with {type: 'json'};

export default {
  fetch(request, env, ctx) {
    const {pathname} = new URL(request.url);
    if ((env.CANAL ?? 'demo') === 'demo') {
      if (pathname.startsWith('/api/fuentes/')) return atenderFuente(request, ctx, respaldo);
      if (pathname === '/api/refugios') return atenderRefugios(request, ctx);
    }
    return mapa.fetch(request, env, ctx);
  }
};
