// Lo mínimo de un navegador para probar en Node los archivos que se publican, sin abrir una página.

// Acepta cualquier uso y no hace nada: para lo que un archivo toca al cargarse y la prueba no mira.
export const cualquiera = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? () => [][Symbol.iterator]() : k === 'then' ? undefined : t[k] ??= cualquiera(),
  set: (t, k, v) => { t[k] = v; return true; },
  apply: () => cualquiera()
});

export class Elemento {
  hidden = false; disabled = false; value = ''; clientWidth = 0; children = []; atributos = {}; #oyentes = {}; #buscados = {};
  classList = {toggle() {}, add() {}, remove() {}};
  get textContent() { return this.children.map(h => typeof h === 'string' ? h : h.textContent).join(''); }
  set textContent(texto) { this.children = texto ? [String(texto)] : []; }
  append(...hijos) { this.children.push(...hijos); }
  replaceChildren(...hijos) { this.children = hijos; }
  replaceWith() {}
  remove() {}
  setAttribute(nombre, valor) { this.atributos[nombre] = String(valor); }
  querySelector(selector) { return this.#buscados[selector] ??= new Elemento(); }
  addEventListener(tipo, f) { (this.#oyentes[tipo] ??= []).push(f); }
  avisar(tipo) { for (const f of this.#oyentes[tipo] || []) f({type: tipo}); }
  focus() {}
  setCustomValidity() {}
  reportValidity() {}
  reset() { this.vaciado = true; }
}

// `$` busca por ID, como en la página: el mismo ID da siempre el mismo elemento.
export function ponerDocumento() {
  const porId = new Map(), $ = id => porId.get(id) || porId.set(id, new Elemento()).get(id);
  const documento = new Elemento();
  globalThis.document = Object.assign(documento, {getElementById: $, createElement: () => new Elemento(), head: new Elemento()});
  return $;
}

// Un pedido que se contesta cuando la prueba quiere.
export function pendiente() {
  let responder;
  const promesa = new Promise(ok => { responder = ok; });
  return Object.assign(promesa, {responder});
}
export const unMomento = () => new Promise(ok => setTimeout(ok));
