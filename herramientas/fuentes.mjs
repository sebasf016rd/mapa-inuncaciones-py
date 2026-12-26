// Comparten lector la copia local y el respaldo privado de la demo. Nada de la copia local va al Worker.
import {readFile, writeFile} from 'node:fs/promises';
import {consultar, nombres, referencias} from '../cloudflare/fuentes.mjs';

const ruta = nombre => new URL('../' + nombre, import.meta.url);
const leer = async nombre => JSON.parse(await readFile(ruta(nombre), 'utf8'));
const demo = process.argv[2] === '--demo';
if (!demo && process.argv[2] !== '--local') throw new Error('Elegí --local o --demo');
const citas = referencias(await leer('reportes.json'), await leer('reportes-pendientes.json'));
const previo = demo ? null : await leer('demo/externos/datos.local.json').catch(() => null);
const ahora = Date.now();
const fuentes = Object.fromEntries(await Promise.all(nombres.map(async fuente => {
  const grupo = await consultar(fuente, ahora, citas, previo?.version === 1 ? previo.fuentes?.[fuente] : null);
  return [fuente, grupo];
})));
if (demo) {
  // Archivo de entrada del empaquetador. No se copia al directorio de recursos públicos.
  await writeFile(ruta('cloudflare/.fuentes-demo.json'), JSON.stringify({citas, fuentes}));
  for (const [nombre, grupo] of Object.entries(fuentes))
    console.log(nombre, grupo.fallo ? 'sin respaldo' : grupo.items.length, grupo.parcial ? 'parcial' : '');
} else {
  process.stdout.write(JSON.stringify({version: 1, intento: new Date(ahora).toISOString(), fuentes}));
}
