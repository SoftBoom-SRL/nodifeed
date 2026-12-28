// Genera da assets/brand/mark.svg tutte le icone dell'app e l'icona di Google Play.
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

import { Resvg } from '@resvg/resvg-js';

const source = readFileSync('assets/brand/mark.svg', 'utf8').replace(/<!--[\s\S]*?-->/g, '');

/** Gli attributi dell'elemento con quell'id. */
const attrs = (id) => {
  const tag = new RegExp(`<\\w+ id="${id}"[^>]*>`).exec(source)[0];
  return Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
};
const back = attrs('back');
const front = attrs('front');
const card = attrs('card');
const check = attrs('check');

/** Il marchio con altri colori. Un valore nullo toglie il fondo. */
function colored({ bg, back: b, card: c, check: k }) {
  const set = (svg, id, name, value) =>
    svg.replace(new RegExp(`(<\\w+ id="${id}"[^>]*?) ${name}="[^"]*"`), `$1 ${name}="${value}"`);
  let svg = source;
  if (bg === null) svg = svg.replace(/<rect id="bg"[^>]*\/>/, '');
  else if (bg) svg = set(svg, 'bg', 'fill', bg);
  if (b) svg = set(svg, 'back', 'fill', b);
  if (c) svg = set(svg, 'card', 'fill', c);
  if (k) svg = set(svg, 'check', 'stroke', k);
  return svg;
}

/** Rimpicciolisce il marchio attorno al centro, senza toccare il fondo. */
const scaled = (svg, s) =>
  svg.replace('<g id="mark">', `<g id="mark" transform="translate(512 512) scale(${s}) translate(-512 -512)">`);

/**
 * La versione a un colore: bianco su trasparente, con la spunta e lo stacco fra le carte bucati.
 * Serve per le icone a tema di Android e per la notifica, dove conta solo la trasparenza.
 */
function silhouette({ scale, gap, stroke }) {
  const rect = (a, extra) => `<rect x="${a.x}" y="${a.y}" width="${a.width}" height="${a.height}" rx="${a.rx}" ${extra}/>`;
  const all = 'maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"';
  const hole = 'M0 0h1024v1024H0z';
  return scaled(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
    <mask id="gap" ${all}><path d="${hole}" fill="#fff"/><g transform="${front.transform}">${rect(card, `fill="#000" stroke="#000" stroke-width="${gap * 2}"`)}</g></mask>
    <mask id="tick" ${all}><path d="${hole}" fill="#fff"/><path d="${check.d}" fill="none" stroke="#000" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/></mask>
    <g id="mark">
      <g mask="url(#gap)">${rect(back, `fill="#fff" transform="${back.transform}"`)}</g>
      <g transform="${front.transform}"><g mask="url(#tick)">${rect(card, 'fill="#fff"')}</g></g>
    </g></svg>`, scale);
}

const draw = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();

/** PNG senza canale alfa: App Store rifiuta le icone che ce l'hanno. */
function rgbPng(image) {
  const { width, height, pixels } = image;
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      if (pixels[from + 3] !== 255) throw new Error('Questa immagine deve essere tutta opaca');
      pixels.copy(raw, y * (width * 3 + 1) + 1 + x * 3, from, from + 3);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** La distanza dal centro del punto più lontano del marchio, per farlo stare nella zona sicura. */
function reach(svg) {
  const { width, pixels } = draw(svg, 1024);
  let max = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 8) continue;
    const p = (i - 3) / 4;
    max = Math.max(max, Math.hypot((p % width) + 0.5 - 512, Math.floor(p / width) + 0.5 - 512));
  }
  return max;
}

const images = 'assets/images';
const save = (path, data) => {
  writeFileSync(path, data);
  console.log(path);
};
const png = (path, svg, size) => save(path, draw(svg, size).asPng());

// Android ritaglia l'icona adattiva: tutto il marchio sta nel cerchio sicuro, 66 dp su 108
const bare = colored({ bg: null });
const safe = ((1024 * 33) / 108 - 3) / reach(bare);

save(`${images}/icon.png`, rgbPng(draw(source, 1024)));
// iOS mette il suo fondo scuro dietro: le carte diventano chiare per non sparire
png(`${images}/icon-dark.png`, colored({ bg: null, back: '#eed6c9', card: '#6d90c6', check: '#fbfbf8' }), 1024);
// Toni di grigio su nero: il colore lo mette il telefono
save(`${images}/icon-tinted.png`, rgbPng(draw(colored({ bg: '#000000', back: '#6e6e6e', card: '#f2f2f2', check: '#000000' }), 1024)));
png(`${images}/android-foreground.png`, scaled(bare, safe), 1024);
png(`${images}/android-monochrome.png`, silhouette({ scale: safe, gap: 34, stroke: 100 }), 1024);
png(`${images}/notification.png`, silhouette({ scale: 1.36, gap: 44, stroke: 112 }), 96);
png(`${images}/splash.png`, scaled(bare, 1.2), 1024);
png(`${images}/favicon.png`, source.replace('<rect id="bg"', '<rect rx="230" id="bg"'), 48);
png('assets/brand/google-play-512.png', source, 512);
