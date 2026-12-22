// Document-changing operations shared by the tools and the menus.

import * as raster from '../core/raster.js';
import { editCel, shiftPixels, snapshot } from '../core/doc.js';
import { state, emit, activeLayer, activeCel } from './state.js';

export function clampIndices() {
  state.frame = Math.min(state.frame, state.doc.frames.length - 1);
  state.layer = Math.min(state.layer, state.doc.layers.length - 1);
}

// Stamp floating pixels into the active layer. History was already recorded
// when they were lifted or pasted.
export function commitFloating() {
  const f = state.floating;
  if (!f) return;
  const { width, height } = state.doc;
  const buf = editCel(state.doc, state.frame, activeLayer().id);
  raster.blit(buf, width, height, f.pixels, f.w, f.h, f.x, f.y, true);
  state.floating = null;
  emit();
}

export function deselect() {
  commitFloating();
  state.selection = null;
  emit('pixels');
}

// Run a structural change as one undoable step.
export function change(fn) {
  commitFloating();
  state.history.record(state.doc);
  if (fn(state.doc) === false) {
    state.history.past.pop();
    return false;
  }
  clampIndices();
  const s = state.selection;
  if (s && (s.x >= state.doc.width || s.y >= state.doc.height)) state.selection = null;
  emit();
  return true;
}

function step(direction) {
  commitFloating();
  const next = state.history[direction](state.doc);
  if (!next) return;
  state.selection = null;
  state.doc = next;
  clampIndices();
  emit();
}
export const undo = () => step('undo');
export const redo = () => step('redo');

export function replaceDoc(doc) {
  state.doc = doc;
  state.history.clear();
  state.frame = 0;
  state.layer = doc.layers.length - 1;
  state.selection = state.floating = null;
  emit();
}

// ---- Clipboard and selection ----

let clipboard = null;

export function copy() {
  if (state.floating) {
    const { w, h, pixels } = state.floating;
    clipboard = { w, h, pixels: pixels.slice() };
  } else {
    const { width, height } = state.doc;
    const rect = state.selection ?? { x: 0, y: 0, w: width, h: height };
    clipboard = { w: rect.w, h: rect.h, pixels: raster.extract(activeCel(), width, height, rect) };
  }
  return clipboard;
}

export function deleteSelection() {
  if (state.floating) {
    state.floating = null;
    emit();
    return;
  }
  const { width, height } = state.doc;
  const rect = state.selection ?? { x: 0, y: 0, w: width, h: height };
  change((doc) => raster.clearRect(editCel(doc, state.frame, activeLayer().id), width, height, rect));
}

export function pasteClipboard() {
  if (clipboard) pasteImage(clipboard);
}

export function pasteImage({ w, h, pixels }) {
  commitFloating();
  state.history.record(state.doc);
  const s = state.selection;
  const x = s ? s.x : 0;
  const y = s ? s.y : 0;
  state.floating = { x, y, w, h, pixels: pixels.slice() };
  state.selection = { x, y, w, h };
  state.tool = 'select';
  emit();
}

// Lift the selected pixels so they can be dragged around.
export function liftSelection() {
  if (state.floating || !state.selection) return;
  const { width, height } = state.doc;
  const rect = state.selection;
  state.history.record(state.doc);
  const pixels = raster.extract(activeCel(), width, height, rect);
  raster.clearRect(editCel(state.doc, state.frame, activeLayer().id), width, height, rect);
  state.floating = { ...rect, pixels };
}

export function moveFloating(x, y) {
  state.floating.x = state.selection.x = x;
  state.floating.y = state.selection.y = y;
  emit('pixels');
}

// Which cels the move tool affects, according to its options.
export function moveScope() {
  const { moveAllLayers, moveAllFrames } = state.options;
  return {
    layers: moveAllLayers ? state.doc.layers.map((l) => l.id) : [activeLayer().id],
    frames: moveAllFrames ? state.doc.frames.map((_, i) => i) : [state.frame],
  };
}

// Shift by a step: the selection if there is one, else what the move tool is set
// to, else (with other tools) the active layer.
export function nudge(dx, dy) {
  if (state.selection) {
    liftSelection();
    moveFloating(state.floating.x + dx, state.floating.y + dy);
    return;
  }
  const scope = state.tool === 'move'
    ? { ...moveScope(), wrap: state.options.moveWrap }
    : { layers: [activeLayer().id], frames: [state.frame], wrap: false };
  change((doc) => shiftPixels(doc, snapshot(doc), dx, dy, scope));
}
