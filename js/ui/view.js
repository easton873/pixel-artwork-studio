// The main canvas: zoom, pan and drawing of the document with overlays.

import * as raster from '../core/raster.js';
import { composite, snapshot } from '../core/doc.js';
import { state, activeLayer } from './state.js';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

export const view = { zoom: 10, x: 0, y: 0, hover: null, playing: false };

const sheet = document.createElement('canvas');
const onionSheet = document.createElement('canvas');

export function paintTo(target, pixels, width, height) {
  target.width = width;
  target.height = height;
  target.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  return target;
}

// The document with any floating pixels applied to the active layer.
export function visibleDoc() {
  const f = state.floating;
  if (!f) return state.doc;
  const doc = snapshot(state.doc);
  const id = activeLayer().id;
  const buf = doc.frames[state.frame].cels[id].slice();
  raster.blit(buf, doc.width, doc.height, f.pixels, f.w, f.h, f.x, f.y, true);
  doc.frames[state.frame].cels[id] = buf;
  return doc;
}

export function fit() {
  const { clientWidth: w, clientHeight: h } = canvas;
  const { width, height } = state.doc;
  view.zoom = Math.max(0.5, Math.min((w - 40) / width, (h - 40) / height));
  if (view.zoom > 1) view.zoom = Math.floor(view.zoom);
  view.x = Math.round((w - width * view.zoom) / 2);
  view.y = Math.round((h - height * view.zoom) / 2);
  draw();
}

export function zoomBy(factor, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) {
  const zoom = Math.min(80, Math.max(0.5, view.zoom * factor));
  view.x = cx - ((cx - view.x) * zoom) / view.zoom;
  view.y = cy - ((cy - view.y) * zoom) / view.zoom;
  view.zoom = zoom;
  draw();
}

export function toPixel(event) {
  const r = canvas.getBoundingClientRect();
  return [
    Math.floor((event.clientX - r.left - view.x) / view.zoom),
    Math.floor((event.clientY - r.top - view.y) / view.zoom),
  ];
}

let checker = null;
function checkerPattern() {
  if (!checker) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d');
    g.fillStyle = '#eeeef2';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#c9c9d1';
    g.fillRect(0, 0, 8, 8);
    g.fillRect(8, 8, 8, 8);
    checker = ctx.createPattern(c, 'repeat');
  }
  return checker;
}

let queued = false;
export function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(render);
}

function render() {
  queued = false;
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = false;

  const doc = visibleDoc();
  const { width, height } = doc;
  const z = view.zoom;
  const w = width * z;
  const h = height * z;
  const { x, y } = view;

  ctx.fillStyle = checkerPattern();
  ctx.fillRect(x, y, w, h);

  if (state.options.onion && !view.playing && state.frame > 0) {
    ctx.globalAlpha = 0.3;
    ctx.drawImage(paintTo(onionSheet, composite(doc, state.frame - 1), width, height), x, y, w, h);
    ctx.globalAlpha = 1;
  }

  paintTo(sheet, composite(doc, state.frame), width, height);
  if (state.options.tile) {
    ctx.globalAlpha = 0.55;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) if (i || j) ctx.drawImage(sheet, x + i * w, y + j * h, w, h);
    }
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(sheet, x, y, w, h);

  if (state.options.grid && z >= 6) {
    ctx.beginPath();
    for (let i = 1; i < width; i++) {
      const px = Math.round(x + i * z) + 0.5;
      ctx.moveTo(px, y);
      ctx.lineTo(px, y + h);
    }
    for (let j = 1; j < height; j++) {
      const py = Math.round(y + j * z) + 0.5;
      ctx.moveTo(x, py);
      ctx.lineTo(x + w, py);
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.lineWidth = 1;
  ctx.strokeStyle = '#000';
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);

  ctx.strokeStyle = 'rgba(91, 140, 255, 0.9)';
  ctx.beginPath();
  if (state.options.mirrorX) {
    ctx.moveTo(x + w / 2, y - 8);
    ctx.lineTo(x + w / 2, y + h + 8);
  }
  if (state.options.mirrorY) {
    ctx.moveTo(x - 8, y + h / 2);
    ctx.lineTo(x + w + 8, y + h / 2);
  }
  ctx.stroke();

  const outline = (rx, ry, rw, rh) => {
    ctx.strokeStyle = '#000';
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
    ctx.setLineDash([]);
  };

  const s = state.selection;
  if (s) outline(x + s.x * z, y + s.y * z, s.w * z, s.h * z);

  if (view.hover && ['pencil', 'eraser', 'line', 'rect', 'ellipse', 'fill', 'picker'].includes(state.tool)) {
    const [hx, hy] = view.hover;
    const brushed = !['fill', 'picker'].includes(state.tool);
    const offsets = brushed
      ? raster.brushOffsets(state.options.brushSize, state.options.brushRound)
      : [[0, 0]];
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    for (const [ox, oy] of offsets) ctx.fillRect(x + (hx + ox) * z, y + (hy + oy) * z, z, z);
    if (offsets.length === 1) outline(x + hx * z, y + hy * z, z, z);
  }
}

new ResizeObserver(draw).observe(canvas);
