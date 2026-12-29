// Punto de entrada exclusivo de wrangler.jsonc. Producción sigue usando worker.mjs directamente.
import mapa from './worker.mjs';
import {atenderFuente} from './api-fuentes.mjs';
import respaldo from './.fuentes-demo.json' with {type: 'json'};

export default {
  fetch(request, env, ctx) {
    if ((env.CANAL ?? 'demo') === 'demo' && new URL(request.url).pathname.startsWith('/api/fuentes/'))
      return atenderFuente(request, ctx, respaldo);
    return mapa.fetch(request, env, ctx);
  }
};
