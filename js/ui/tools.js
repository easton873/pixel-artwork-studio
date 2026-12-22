// Pointer handling for every tool, plus panning and pinch zoom.

import * as raster from '../core/raster.js';
import { composite, editCel, shiftPixels, snapshot } from '../core/doc.js';
import { state, emit, activeLayer } from './state.js';
import { view, draw, toPixel, zoomBy } from './view.js';
import * as edit from './edit.js';
import { rememberColor, setColor } from './color-panel.js';

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const TOOLS = [
  { id: 'pencil', name: 'Pencil', key: 'b', icon: svg('<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>') },
  { id: 'eraser', name: 'Eraser', key: 'e', icon: svg('<path d="M4 16L14 6l6 6-8 8H8zM9 11l6 6M12 20h8"/>') },
  { id: 'fill', name: 'Fill', key: 'g', icon: svg('<path d="M5 12l7-7 7 7-7 7zM12 5L9 2M5 12h14M20 16q3 4 0 5-3-1 0-5"/>') },
  { id: 'picker', name: 'Color picker', key: 'i', icon: svg('<path d="M14 6l4 4M13 9L5 17v3h3l8-8M15 3q3-2 5 0t0 5l-3 3-6-6z"/>') },
  { id: 'line', name: 'Line', key: 'l', icon: svg('<path d="M5 19L19 5"/>') },
  { id: 'rect', name: 'Rectangle', key: 'r', icon: svg('<rect x="4" y="6" width="16" height="12"/>') },
  { id: 'ellipse', name: 'Ellipse', key: 'o', icon: svg('<ellipse cx="12" cy="12" rx="9" ry="7"/>') },
  { id: 'select', name: 'Select and move', key: 'm', icon: svg('<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 3"/>') },
  { id: 'move', name: 'Move pixels', key: 'v', icon: svg('<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>') },
  { id: 'hand', name: 'Pan', key: 'h', icon: svg('<path d="M8 12V5a1.5 1.5 0 013 0v5V4a1.5 1.5 0 013 0v6V5.500a1.5 1.5 0 013 0V13q2-4 4-2l-4 8q-2 3-6 3t-6-4l-2-6q2-2 4 2z"/>') },
];

export function setTool(id) {
  if (id !== 'select') edit.deselect();
  state.tool = id;
  emit();
}

const canvas = document.getElementById('canvas');
const pointers = new Map();
let gesture = null;
let spaceDown = false;

export function setSpace(down) {
  spaceDown = down;
  canvas.style.cursor = down ? 'grab' : '';
}

// A paint session writes onto the active cel, always blending from the pixels
// as they were when it began so translucent strokes never double up.
function beginPaint(color, erase) {
  const { width, height } = state.doc;
  state.history.record(state.doc);
  const id = activeLayer().id;
  const original = state.doc.frames[state.frame].cels[id];
  const buf = editCel(state.doc, state.frame, id);
  const o = state.options;
  const offsets = raster.brushOffsets(o.brushSize, o.brushRound);

  const write = (x, y, restore) => {
    for (const [px, py] of raster.mirrorPoints(x, y, width, height, o.mirrorX, o.mirrorY)) {
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 4;
      if (erase && !restore) {
        buf.fill(0, i, i + 4);
        continue;
      }
      for (let k = 0; k < 4; k++) buf[i + k] = original[i + k];
      if (!restore) raster.blendAt(buf, i, ...color);
    }
  };

  // Drop the undo step if nothing actually changed.
  const finish = () => {
    if (buf.every((v, i) => v === original[i])) {
      state.doc.frames[state.frame].cels[id] = original;
      state.history.past.pop();
    } else if (!erase) {
      rememberColor(color);
    }
    emit();
  };

  return {
    finish,
    buf,
    original,
    plot: (x, y) => write(x, y, false),
    restore: (x, y) => write(x, y, true),
    stamp(x, y) {
      for (const [ox, oy] of offsets) write(x + ox, y + oy, false);
    },
    reset: () => buf.set(original),
  };
}

function pickColor([x, y], secondary) {
  const { width, height } = state.doc;
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const color = raster.getPixel(composite(state.doc, state.frame), width, x, y);
  if (color[3]) setColor(color, secondary);
}

// Shift constrains lines to 45 degree steps and shapes to squares/circles.
function constrain([x0, y0], [x, y]) {
  const dx = x - x0;
  const dy = y - y0;
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  if (state.tool === 'line') {
    if (Math.abs(dx) > 2 * Math.abs(dy)) return [x, y0];
    if (Math.abs(dy) > 2 * Math.abs(dx)) return [x0, y];
  }
  return [x0 + size * (Math.sign(dx) || 1), y0 + size * (Math.sign(dy) || 1)];
}

function discard() {
  edit.undo();
  state.history.future.pop();
  emit();
}

function startGesture(event) {
  const start = toPixel(event);
  const [x, y] = start;
  const secondary = event.button === 2;
  const color = secondary ? state.secondary : state.primary;
  const { width, height } = state.doc;
  const tool = event.altKey && !['move', 'select'].includes(state.tool) ? 'picker' : state.tool;

  if (event.button === 1 || spaceDown || tool === 'hand') {
    let last = [event.clientX, event.clientY];
    return {
      move(e) {
        view.x += e.clientX - last[0];
        view.y += e.clientY - last[1];
        last = [e.clientX, e.clientY];
        draw();
      },
    };
  }

  if (tool === 'picker') {
    pickColor(start, secondary);
    return { move: (e) => pickColor(toPixel(e), secondary) };
  }

  if (tool === 'select') return selectGesture(start);

  if (!activeLayer().visible && !(tool === 'move' && state.options.moveAllLayers)) {
    emit('hidden-layer');
    return null;
  }

  if (tool === 'move') {
    edit.commitFloating();
    state.selection = null;
    state.history.record(state.doc);
    const before = snapshot(state.doc);
    const scope = edit.moveScope();
    let last = '';
    let moved = false;
    return {
      move(e) {
        const [nx, ny] = toPixel(e);
        // Alt temporarily flips the wrap option.
        const wrap = state.options.moveWrap !== e.altKey;
        const key = `${nx},${ny},${wrap}`;
        if (key === last) return;
        last = key;
        moved = nx !== x || ny !== y;
        shiftPixels(state.doc, before, nx - x, ny - y, { ...scope, wrap });
        emit('pixels');
      },
      end() {
        if (!moved) state.history.past.pop();
        emit();
      },
      cancel: discard,
    };
  }

  if (tool === 'fill') {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const paint = beginPaint(color, false);
    const o = state.options;
    for (const [sx, sy] of raster.mirrorPoints(x, y, width, height, o.mirrorX, o.mirrorY)) {
      const region = raster.floodRegion(paint.original, width, height, sx, sy, o.contiguous);
      for (const i of region) paint.buf.set(color, i * 4);
    }
    paint.finish();
    return null;
  }

  const erase = tool === 'eraser';
  const paint = beginPaint(color, erase);

  if (tool === 'pencil' || tool === 'eraser') {
    let last = start;
    const trail = [start];
    const perfect = tool === 'pencil' && state.options.pixelPerfect && state.options.brushSize === 1;
    paint.stamp(x, y);
    emit('pixels');
    return {
      move(e) {
        const next = toPixel(e);
        if (next[0] === last[0] && next[1] === last[1]) return;
        for (const [px, py] of raster.linePoints(...last, ...next).slice(1)) {
          paint.stamp(px, py);
          if (!perfect) continue;
          trail.push([px, py]);
          const [a, b, c] = trail.slice(-3);
          // Drop the corner pixel of an L-shaped step.
          if (c && Math.abs(a[0] - c[0]) === 1 && Math.abs(a[1] - c[1]) === 1 &&
              (b[0] === a[0] || b[1] === a[1]) && (b[0] === c[0] || b[1] === c[1])) {
            paint.restore(...b);
            trail.splice(-2, 1);
          }
        }
        last = next;
        emit('pixels');
      },
      end: paint.finish,
      cancel: discard,
    };
  }

  const shape = (e) => {
    let end = toPixel(e);
    if (e.shiftKey) end = constrain(start, end);
    paint.reset();
    const o = state.options;
    let points;
    if (tool === 'line') points = raster.linePoints(x, y, ...end);
    else if (tool === 'rect') points = raster.rectPoints(x, y, ...end, o.filled);
    else points = raster.ellipsePoints(x, y, ...end, o.filled);
    for (const [px, py] of points) {
      if (o.filled && tool !== 'line') paint.plot(px, py);
      else paint.stamp(px, py);
    }
    emit('pixels');
  };
  shape(event);
  return { move: shape, end: paint.finish, cancel: discard };
}

function selectGesture([x, y]) {
  const s = state.selection;
  const inside = s && x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
  if (inside) {
    edit.liftSelection();
    const ox = x - state.floating.x;
    const oy = y - state.floating.y;
    return {
      move(e) {
        const [nx, ny] = toPixel(e);
        edit.moveFloating(nx - ox, ny - oy);
      },
      end: () => emit(),
    };
  }
  edit.deselect();
  const { width, height } = state.doc;
  const clampX = (v) => Math.max(0, Math.min(width - 1, v));
  const clampY = (v) => Math.max(0, Math.min(height - 1, v));
  const from = [clampX(x), clampY(y)];
  let dragged = false;
  return {
    move(e) {
      const [nx, ny] = toPixel(e);
      dragged = true;
      state.selection = raster.rectFrom(...from, clampX(nx), clampY(ny));
      emit('pixels');
    },
    end() {
      if (!dragged) state.selection = null;
      emit();
    },
    cancel: () => edit.deselect(),
  };
}

// Two fingers: pan and zoom together.
function pinch() {
  const [a, b] = [...pointers.values()];
  return {
    cx: (a.clientX + b.clientX) / 2,
    cy: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
  };
}
let pinchLast = null;

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  document.activeElement?.blur();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
  if (pointers.size === 2) {
    gesture?.cancel?.();
    gesture = null;
    pinchLast = pinch();
    return;
  }
  if (pointers.size === 1 && !view.playing) gesture = startGesture(e);
});

canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e);
  if (pointers.size === 2 && pinchLast) {
    const now = pinch();
    view.x += now.cx - pinchLast.cx;
    view.y += now.cy - pinchLast.cy;
    const r = canvas.getBoundingClientRect();
    zoomBy(now.distance / pinchLast.distance, now.cx - r.left, now.cy - r.top);
    pinchLast = now;
    emit('view');
    return;
  }
  view.hover = toPixel(e);
  emit('hover');
  gesture?.move?.(e);
  draw();
});

function release(e) {
  if (!pointers.delete(e.pointerId)) return;
  pinchLast = null;
  gesture?.end?.();
  gesture = null;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => {
  view.hover = null;
  emit('hover');
  draw();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  emit('view');
}, { passive: false });

export const busy = () => gesture !== null;
