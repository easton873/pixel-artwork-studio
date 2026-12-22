// Project files, palettes and SVG.

import { MAX_SIZE, MAX_FRAMES, MAX_LAYERS, uid } from './doc.js';
import { parseHex, toHex } from './color.js';

async function pipe(bytes, stream) {
  const piped = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function serializeProject(doc, palette = []) {
  const encode = async (buf) => toBase64(await pipe(buf, new CompressionStream('deflate')));
  const frames = [];
  for (const frame of doc.frames) {
    const cels = [];
    for (const layer of doc.layers) cels.push(await encode(frame.cels[layer.id]));
    frames.push(cels);
  }
  return JSON.stringify({
    app: 'pixel-artwork-studio',
    version: 1,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    palette,
    layers: doc.layers.map(({ name, visible, opacity }) => ({ name, visible, opacity })),
    frames,
  });
}

export async function parseProject(text) {
  const bad = (why) => new Error(`Not a valid project file: ${why}`);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad('unreadable JSON');
  }
  if (data?.app !== 'pixel-artwork-studio' || data.version !== 1) throw bad('unknown format');
  const { width, height, layers, frames } = data;
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_SIZE;
  if (!size(width) || !size(height)) throw bad('bad canvas size');
  if (!Array.isArray(layers) || !layers.length || layers.length > MAX_LAYERS) throw bad('bad layers');
  if (!Array.isArray(frames) || !frames.length || frames.length > MAX_FRAMES) throw bad('bad frames');

  const doc = {
    width,
    height,
    fps: Math.min(60, Math.max(1, Number(data.fps) || 8)),
    layers: layers.map((l, i) => ({
      id: uid(),
      name: String(l?.name ?? `Layer ${i + 1}`).slice(0, 60),
      visible: l?.visible !== false,
      opacity: Math.min(1, Math.max(0, Number(l?.opacity ?? 1) || 0)),
    })),
    frames: [],
  };
  const expected = width * height * 4;
  for (const cels of frames) {
    if (!Array.isArray(cels) || cels.length !== doc.layers.length) throw bad('frame/layer mismatch');
    const frame = { id: uid(), cels: {} };
    for (let i = 0; i < cels.length; i++) {
      const bytes = await pipe(fromBase64(cels[i]), new DecompressionStream('deflate'));
      if (bytes.length !== expected) throw bad('pixel data has the wrong size');
      frame.cels[doc.layers[i].id] = new Uint8ClampedArray(bytes.buffer);
    }
    doc.frames.push(frame);
  }
  const palette = Array.isArray(data.palette) ? data.palette.filter((c) => parseHex(c)) : [];
  return { doc, palette };
}

// Accepts GIMP .gpl files or plain lists of hex colors (.hex / .txt).
export function parsePalette(text) {
  const lines = text.split(/\r?\n/);
  const colors = [];
  const isGpl = lines[0]?.startsWith('GIMP Palette');
  for (const line of lines) {
    let color = null;
    if (isGpl) {
      const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)/);
      if (m) color = [+m[1], +m[2], +m[3]].map((v) => Math.min(255, v));
    } else {
      color = parseHex(line);
    }
    if (color) colors.push(toHex(color));
  }
  return [...new Set(colors)].slice(0, 256);
}

export function paletteToGpl(colors) {
  const rows = colors.map((hex) => {
    const [r, g, b] = parseHex(hex);
    return `${r} ${g} ${b}\t${hex}`;
  });
  return ['GIMP Palette', 'Name: Pixel Art Studio', '#', ...rows, ''].join('\n');
}

// One <rect> per horizontal run of equal color.
export function toSvg(pixels, width, height, scale = 1) {
  const rects = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      const i = (y * width + x) * 4;
      let run = 1;
      while (x + run < width && [0, 1, 2, 3].every((k) => pixels[i + k] === pixels[i + run * 4 + k])) run++;
      const a = pixels[i + 3];
      if (a) {
        const fill = toHex([pixels[i], pixels[i + 1], pixels[i + 2]]);
        const opacity = a === 255 ? '' : ` fill-opacity="${+(a / 255).toFixed(3)}"`;
        rects.push(`<rect x="${x}" y="${y}" width="${run}" height="1" fill="${fill}"${opacity}/>`);
      }
      x += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">${rects.join('')}</svg>\n`;
}
