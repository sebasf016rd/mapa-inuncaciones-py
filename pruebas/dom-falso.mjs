// Lo mínimo de un navegador para probar en Node los archivos que se publican, sin abrir una página.
import { readFileSync } from 'node:fs';

// Acepta cualquier uso y no hace nada: para lo que un archivo toca al cargarse y la prueba no mira.
export const cualquiera = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? () => [][Symbol.iterator]() : k === 'then' ? undefined : t[k] ??= cualquiera(),
  set: (t, k, v) => { t[k] = v; return true; },
  apply: () => cualquiera()
});

export class Elemento {
  hidden = false; disabled = false; value = ''; clientWidth = 0; children = []; atributos = {}; #oyentes = {}; #buscados = {};
  classList = {toggle() {}, add() {}, remove() {}};
  // `dentro`: el HTML que ya tenía, si es un elemento de la página.
  constructor(etiqueta = '', dentro = '') { Object.assign(this, {etiqueta, dentro}); }
  get textContent() { return this.children.map(h => typeof h === 'string' ? h : h.textContent).join(''); }
  set textContent(texto) { this.children = texto ? [String(texto)] : []; }
  append(...hijos) { this.children.push(...hijos); }
  replaceChildren(...hijos) { this.children = hijos; }
  replaceWith() {}
  remove() {}
  setAttribute(nombre, valor) { this.atributos[nombre] = String(valor); }
  // Una etiqueta o un atributo, entre lo que agregó el archivo o en el HTML de la página. Lo que no está da null.
  querySelector(selector) {
    const [, etiqueta, atributo, valor] = selector.match(/^([a-z]*)(?:\[([a-z-]+)=([a-z]+)])?$/);
    for (const h of this.children) if (h instanceof Elemento) {
      const e = (!etiqueta || h.etiqueta === etiqueta) && (!atributo || h.atributos[atributo] === valor) ? h : h.querySelector(selector);
      if (e) return e;
    }
    return !atributo && this.dentro.includes('<' + etiqueta) ? this.#buscados[etiqueta] ??= new Elemento(etiqueta) : null;
  }
  addEventListener(tipo, f) { (this.#oyentes[tipo] ??= []).push(f); }
  avisar(tipo) { for (const f of this.#oyentes[tipo] || []) f({type: tipo}); }
  focus() {}
  setCustomValidity() {}
  reportValidity() {}
}

// `$` busca por ID en el HTML de la página: si el archivo usa un ID que la página no tiene, da null y la prueba falla.
export function ponerDocumento(pagina) {
  const html = readFileSync(new URL('../demo/' + pagina, import.meta.url), 'utf8'), porId = new Map();
  for (const [abre, etiqueta, id] of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
    const e = new Elemento(etiqueta, html.split(abre)[1].split(`</${etiqueta}>`)[0]);
    e.hidden = /\shidden\b/.test(abre);
    e.disabled = /\sdisabled\b/.test(abre);
    // Vaciar un formulario vacía sus campos.
    if (etiqueta === 'form') e.reset = () => { for (const [, campo] of e.dentro.matchAll(/<(?:input|select|textarea)\b[^>]*\sid="([^"]+)"/g)) porId.get(campo).value = ''; };
    porId.set(id, e);
  }
  const $ = id => porId.get(id) ?? null;
  globalThis.document = Object.assign(new Elemento(), {getElementById: $, createElement: etiqueta => new Elemento(etiqueta), head: new Elemento()});
  return $;
}

// Un pedido que se contesta cuando la prueba quiere.
export function pendiente() {
  let responder;
  const promesa = new Promise(ok => { responder = ok; });
  return Object.assign(promesa, {responder});
}
export const unMomento = () => new Promise(ok => setTimeout(ok));
