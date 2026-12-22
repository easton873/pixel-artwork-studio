// Document model. Layers are shared by all frames; each frame holds one pixel
// buffer (cel) per layer. Pixel buffers are treated as immutable once they are
// part of a history snapshot: call editCel() to get a private copy to write to.

import * as raster from './raster.js';

export const MAX_SIZE = 512;
export const MAX_FRAMES = 256;
export const MAX_LAYERS = 64;

let counter = 0;
export const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function createLayer(name) {
  return { id: uid(), name, visible: true, opacity: 1 };
}

export function createFrame(doc) {
  const cels = {};
  for (const layer of doc.layers) cels[layer.id] = raster.createBuffer(doc.width, doc.height);
  return { id: uid(), cels };
}

export function createDoc(width, height) {
  if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_SIZE)) {
    throw new Error(`Canvas size must be between 1 and ${MAX_SIZE}`);
  }
  const doc = { width, height, fps: 8, layers: [createLayer('Layer 1')], frames: [] };
  doc.frames.push(createFrame(doc));
  return doc;
}

// Cheap copy: structure is cloned, pixel buffers are shared.
export function snapshot(doc) {
  return {
    ...doc,
    layers: doc.layers.map((l) => ({ ...l })),
    frames: doc.frames.map((f) => ({ id: f.id, cels: { ...f.cels } })),
  };
}

export function editCel(doc, frameIndex, layerId) {
  const frame = doc.frames[frameIndex];
  return (frame.cels[layerId] = frame.cels[layerId].slice());
}

export function composite(doc, frameIndex) {
  const out = raster.createBuffer(doc.width, doc.height);
  const frame = doc.frames[frameIndex];
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity === 0) continue;
    raster.blit(out, doc.width, doc.height, frame.cels[layer.id], doc.width, doc.height, 0, 0, true, layer.opacity);
  }
  return out;
}

export function addLayer(doc, index, name) {
  const layer = createLayer(name ?? `Layer ${doc.layers.length + 1}`);
  doc.layers.splice(index, 0, layer);
  for (const frame of doc.frames) frame.cels[layer.id] = raster.createBuffer(doc.width, doc.height);
  return layer;
}

export function duplicateLayer(doc, index) {
  const source = doc.layers[index];
  const layer = { ...source, id: uid(), name: `${source.name} copy` };
  doc.layers.splice(index + 1, 0, layer);
  for (const frame of doc.frames) frame.cels[layer.id] = frame.cels[source.id].slice();
  return layer;
}

export function removeLayer(doc, index) {
  if (doc.layers.length === 1) return false;
  const [layer] = doc.layers.splice(index, 1);
  for (const frame of doc.frames) delete frame.cels[layer.id];
  return true;
}

// Merge the layer at `index` into the one below it, in every frame.
export function mergeDown(doc, index) {
  if (index <= 0) return false;
  const top = doc.layers[index];
  const below = doc.layers[index - 1];
  const { width: w, height: h } = doc;
  for (const frame of doc.frames) {
    const out = raster.createBuffer(w, h);
    for (const l of [below, top]) {
      if (l.visible) raster.blit(out, w, h, frame.cels[l.id], w, h, 0, 0, true, l.opacity);
    }
    frame.cels[below.id] = out;
  }
  below.visible = true;
  below.opacity = 1;
  return removeLayer(doc, index);
}

export function duplicateFrame(doc, index) {
  const cels = {};
  for (const [id, buf] of Object.entries(doc.frames[index].cels)) cels[id] = buf.slice();
  doc.frames.splice(index + 1, 0, { id: uid(), cels });
}

export function move(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return false;
  list.splice(to, 0, ...list.splice(from, 1));
  return true;
}

function mapCels(doc, fn) {
  for (const frame of doc.frames) {
    for (const id of Object.keys(frame.cels)) frame.cels[id] = fn(frame.cels[id]);
  }
}

// Offset the pixels of the given frames and layers by (dx, dy), reading from
// `source` (which may be a snapshot of `doc`). With `wrap`, pixels pushed off
// one edge come back on the opposite one; otherwise they are lost.
export function shiftPixels(doc, source, dx, dy, { frames, layers, wrap }) {
  const { width: w, height: h } = doc;
  for (const i of frames) {
    for (const id of layers) {
      const buf = source.frames[i].cels[id];
      doc.frames[i].cels[id] = wrap
        ? raster.shiftWrap(buf, w, h, dx, dy)
        : raster.blit(raster.createBuffer(w, h), w, h, buf, w, h, dx, dy);
    }
  }
}

// anchorX/anchorY: 0 = left/top, 0.5 = center, 1 = right/bottom.
export function resizeCanvas(doc, width, height, anchorX = 0, anchorY = 0) {
  const ox = Math.floor((width - doc.width) * anchorX);
  const oy = Math.floor((height - doc.height) * anchorY);
  mapCels(doc, (buf) =>
    raster.blit(raster.createBuffer(width, height), width, height, buf, doc.width, doc.height, ox, oy));
  doc.width = width;
  doc.height = height;
}

export function scaleImage(doc, width, height) {
  mapCels(doc, (buf) => raster.scaleNearest(buf, doc.width, doc.height, width, height));
  doc.width = width;
  doc.height = height;
}

export function cropTo(doc, rect) {
  mapCels(doc, (buf) => raster.extract(buf, doc.width, doc.height, rect));
  doc.width = rect.w;
  doc.height = rect.h;
}

// op is one of flipH, flipV, rotateCW, rotateCCW.
export function transform(doc, op) {
  mapCels(doc, (buf) => raster[op](buf, doc.width, doc.height));
  if (op.startsWith('rotate')) [doc.width, doc.height] = [doc.height, doc.width];
}
