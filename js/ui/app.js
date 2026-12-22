import * as docs from '../core/doc.js';
import { state, emit, subscribe, activeLayer } from './state.js';
import { view, draw, fit, zoomBy, paintTo, visibleDoc } from './view.js';
import { TOOLS, setTool, setSpace, busy } from './tools.js';
import { initColorPanel, renderPalette, addSwatch, swapColors } from './color-panel.js';
import * as edit from './edit.js';
import * as files from './files.js';
import { initMobile } from './mobile.js';
import { ask, isOpen, toast } from './dialogs.js';

const $ = (id) => document.getElementById(id);
const { change } = edit;

// ---- Dialogs ----

const sizeFields = (w, h) => `
  <label>Width <input name="width" type="number" min="1" max="${docs.MAX_SIZE}" value="${w}" required></label>
  <label>Height <input name="height" type="number" min="1" max="${docs.MAX_SIZE}" value="${h}" required></label>`;

const readSize = (v) => [v.width, v.height].map((n) => Math.min(docs.MAX_SIZE, Math.max(1, Math.round(+n) || 1)));

async function newDialog() {
  const presets = [8, 16, 24, 32, 48, 64, 128, 256];
  const values = await ask('New canvas', `
    <fieldset>${presets.map((n) => `<button type="button" data-size="${n}">${n}×${n}</button>`).join('')}</fieldset>
    ${sizeFields(state.doc.width, state.doc.height)}
    <p class="hint">This replaces the current artwork. Save it first if you want to keep it.</p>`,
  'Create', (form) => {
    for (const button of form.querySelectorAll('[data-size]')) {
      button.addEventListener('click', () => {
        form.elements.width.value = form.elements.height.value = button.dataset.size;
      });
    }
  });
  if (!values) return;
  edit.replaceDoc(docs.createDoc(...readSize(values)));
  fit();
}

async function canvasDialog() {
  edit.commitFloating();
  const anchors = ['↖', '↑', '↗', '←', '•', '→', '↙', '↓', '↘'];
  const values = await ask('Canvas', `
    ${sizeFields(state.doc.width, state.doc.height)}
    <label>Resize mode <select name="mode">
      <option value="canvas">Change canvas size</option>
      <option value="scale">Scale the artwork</option>
    </select></label>
    <label>Anchor <select name="anchor">
      ${anchors.map((a, i) => `<option value="${i}"${i === 4 ? ' selected' : ''}>${a}</option>`).join('')}
    </select></label>
    <fieldset>
      <button value="flipH" formnovalidate>Flip ↔</button>
      <button value="flipV" formnovalidate>Flip ↕</button>
      <button value="rotateCCW" formnovalidate>Rotate ⟲</button>
      <button value="rotateCW" formnovalidate>Rotate ⟳</button>
    </fieldset>`, 'Resize');
  if (!values) return;
  state.selection = null;
  if (values.submit !== 'ok') {
    change((doc) => docs.transform(doc, values.submit));
  } else {
    const [w, h] = readSize(values);
    if (w === state.doc.width && h === state.doc.height) return;
    const i = +values.anchor;
    change((doc) => {
      if (values.mode === 'scale') docs.scaleImage(doc, w, h);
      else docs.resizeCanvas(doc, w, h, (i % 3) / 2, Math.floor(i / 3) / 2);
    });
  }
  fit();
}

function helpDialog() {
  const rows = [
    ...TOOLS.map((t) => [t.key.toUpperCase(), t.name]),
    ['X', 'Swap colors'], ['[  ]', 'Brush size'], ['Alt + click', 'Pick color'],
    ['Right click', 'Paint with secondary color'], ['Shift + drag', 'Straight lines, squares, circles'],
    ['Space + drag', 'Pan'], ['Wheel / pinch', 'Zoom'], ['+  −  0', 'Zoom in, out, fit'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / X / V', 'Copy / cut / paste'],
    ['Ctrl+A / Esc', 'Select all / deselect'], ['Arrows', 'Shift 1 px (selection, or what Move is set to)'],
    [',  .', 'Previous / next frame'], ['Enter', 'Play animation'], ['#  T', 'Grid / tiled preview'],
  ];
  ask('Keyboard shortcuts', `<table>${rows.map(([k, d]) => `<tr><td><b>${k}</b></td><td>${d}</td></tr>`).join('')}</table>`, null);
}

// ---- Animation ----

let playTimer = null;
let playFrom = 0;

function stop() {
  if (!view.playing) return;
  clearInterval(playTimer);
  view.playing = false;
  state.frame = playFrom;
  emit();
}

function play() {
  if (view.playing) return stop();
  if (state.doc.frames.length < 2) return toast('Add a second frame to animate.');
  edit.deselect();
  view.playing = true;
  playFrom = state.frame;
  playTimer = setInterval(() => {
    state.frame = (state.frame + 1) % state.doc.frames.length;
    emit('pixels');
  }, 1000 / state.doc.fps);
  emit();
}

function goToFrame(i) {
  stop();
  edit.deselect();
  state.frame = (i + state.doc.frames.length) % state.doc.frames.length;
  emit();
}

// ---- Actions ----

function addFrame(duplicate) {
  if (state.doc.frames.length >= docs.MAX_FRAMES) return toast('Frame limit reached.');
  change((doc) => {
    if (duplicate) docs.duplicateFrame(doc, state.frame);
    else doc.frames.splice(state.frame + 1, 0, docs.createFrame(doc));
    state.frame++;
  });
}

function moveFrame(delta) {
  change((doc) => {
    if (!docs.move(doc.frames, state.frame, state.frame + delta)) return false;
    state.frame += delta;
  });
}

function addLayer(duplicate) {
  if (state.doc.layers.length >= docs.MAX_LAYERS) return toast('Layer limit reached.');
  change((doc) => {
    if (duplicate) docs.duplicateLayer(doc, state.layer);
    else docs.addLayer(doc, state.layer + 1);
    state.layer++;
  });
}

function moveLayer(delta) {
  change((doc) => {
    if (!docs.move(doc.layers, state.layer, state.layer + delta)) return false;
    state.layer += delta;
  });
}

async function copyToSystem() {
  const { w, h, pixels } = edit.copy();
  try {
    const blob = await files.toBlob(paintTo(document.createElement('canvas'), pixels.slice(), w, h));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    systemClipboardStale = false;
  } catch {
    systemClipboardStale = true;
  }
}
let systemClipboardStale = false;

const actions = {
  new: newDialog,
  open: () => $('fileInput').click(),
  save: files.saveProject,
  export: files.exportDialog,
  canvas: canvasDialog,
  undo: edit.undo,
  redo: edit.redo,
  zoomIn: () => { zoomBy(1.25); emit('view'); },
  zoomOut: () => { zoomBy(0.8); emit('view'); },
  fit: () => { fit(); emit('view'); },
  help: helpDialog,
  swap: swapColors,
  addSwatch,
  exportPalette: files.exportPalette,
  copy: copyToSystem,
  cut: async () => { await copyToSystem(); edit.deleteSelection(); },
  paste: edit.pasteClipboard,
  delete: edit.deleteSelection,
  deselect: edit.deselect,
  crop: () => {
    edit.commitFloating();
    const rect = state.selection;
    if (!rect) return toast('Make a selection first.');
    state.selection = null;
    change((doc) => docs.cropTo(doc, rect));
    fit();
  },
  layerAdd: () => addLayer(false),
  layerDup: () => addLayer(true),
  layerUp: () => moveLayer(1),
  layerDown: () => moveLayer(-1),
  layerMerge: () => change((doc) => {
    if (!docs.mergeDown(doc, state.layer)) return false;
    state.layer--;
  }),
  layerDel: () => change((doc) => docs.removeLayer(doc, state.layer)),
  shiftLeft: () => edit.nudge(-1, 0),
  shiftRight: () => edit.nudge(1, 0),
  shiftUp: () => edit.nudge(0, -1),
  shiftDown: () => edit.nudge(0, 1),
  play,
  frameAdd: () => addFrame(false),
  frameDup: () => addFrame(true),
  frameLeft: () => moveFrame(-1),
  frameRight: () => moveFrame(1),
  frameDel: () => change((doc) => {
    if (doc.frames.length === 1) return false;
    doc.frames.splice(state.frame, 1);
  }),
};

// Actions that leave playback running.
const PLAY_SAFE = new Set(['play', 'zoomIn', 'zoomOut', 'fit', 'help', 'swap']);

function run(name) {
  // A change in the middle of a stroke would corrupt the undo history.
  if (busy()) return;
  if (!PLAY_SAFE.has(name)) stop();
  actions[name]?.();
}

document.addEventListener('click', (e) => {
  const action = e.target.closest('[data-action]');
  if (action) {
    run(action.dataset.action);
    action.blur();
  }
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    state.options[toggle.dataset.toggle] ^= true;
    emit();
    toggle.blur();
  }
});

// ---- Rendering of panels ----

function renderLayers() {
  const items = state.doc.layers.map((layer, i) => {
    const li = document.createElement('li');
    li.className = i === state.layer ? 'active' : '';
    li.title = 'Double-click to rename';
    const eye = document.createElement('button');
    eye.textContent = layer.visible ? '👁' : '—';
    eye.title = layer.visible ? 'Hide layer' : 'Show layer';
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      stop();
      change((doc) => { doc.layers[i].visible = !doc.layers[i].visible; });
    });
    const name = document.createElement('span');
    name.textContent = layer.name;
    li.append(eye, name);
    li.addEventListener('click', () => {
      if (i === state.layer) return;
      edit.commitFloating();
      state.layer = i;
      emit();
    });
    li.addEventListener('dblclick', async () => {
      const values = await ask('Rename layer', '<label>Name <input name="name" type="text" maxlength="60" required></label>',
        'Rename', (form) => {
          form.elements.name.value = layer.name;
          form.elements.name.select();
        });
      if (values?.name.trim()) change((doc) => { doc.layers[i].name = values.name.trim(); });
    });
    return li;
  });
  $('layers').replaceChildren(...items.reverse());
  $('layerOpacity').value = Math.round(activeLayer().opacity * 100);
}

function renderFrames() {
  const doc = visibleDoc();
  const host = $('frames');
  while (host.children.length > doc.frames.length) host.lastChild.remove();
  doc.frames.forEach((_, i) => {
    let button = host.children[i];
    if (!button) {
      button = document.createElement('button');
      button.append(document.createElement('canvas'), document.createElement('small'));
      button.addEventListener('click', () => goToFrame(i));
      host.append(button);
    }
    button.className = i === state.frame ? 'active' : '';
    button.lastChild.textContent = i + 1;
    paintTo(button.firstChild, docs.composite(doc, i), doc.width, doc.height);
  });
}

function renderTools() {
  for (const button of $('toolbar').children) button.setAttribute('aria-pressed', button.dataset.tool === state.tool);
  for (const el of document.querySelectorAll('#options [data-for]')) {
    el.hidden = !el.dataset.for.split(' ').includes(state.tool);
  }
  for (const button of document.querySelectorAll('[data-toggle]')) {
    button.setAttribute('aria-pressed', !!state.options[button.dataset.toggle]);
  }
}

function renderStatus() {
  const { width, height } = state.doc;
  const h = view.hover;
  $('statusPos').textContent = h && h[0] >= 0 && h[1] >= 0 && h[0] < width && h[1] < height ? `${h[0]}, ${h[1]}` : '';
  const s = state.selection;
  $('statusSize').textContent = `${width} × ${height}` + (s ? `  ·  selection ${s.w} × ${s.h}` : '');
  $('zoomLabel').textContent = `${Math.round(view.zoom * 100)}%`;
}

function renderAll() {
  renderTools();
  renderLayers();
  renderFrames();
  renderPalette();
  renderStatus();
  $('fps').value = state.doc.fps;
  $('playBtn').textContent = view.playing ? '■' : '▶';
  for (const b of document.querySelectorAll('[data-action="undo"]')) b.disabled = !state.history.past.length;
  for (const b of document.querySelectorAll('[data-action="redo"]')) b.disabled = !state.history.future.length;
}

// ---- Autosave ----

let saveTimer = null;
let dirty = false;

async function saveNow() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  try {
    await files.autosave();
    $('statusSave').textContent = 'Saved in this browser';
  } catch (err) {
    console.error(err);
    dirty = true;
    $('statusSave').textContent = 'Autosave failed. Use Save to keep your work.';
  }
}

function scheduleSave() {
  if (view.playing) return;
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 600);
}

document.addEventListener('visibilitychange', () => document.hidden && saveNow());

subscribe((what) => {
  if (what === 'hidden-layer') return toast('This layer is hidden. Show it to paint.');
  if (what === 'hover' || what === 'view') return renderStatus();
  if (what === 'all') renderAll();
  else renderStatus();
  draw();
  if (what !== 'color') scheduleSave();
});

// ---- Inputs ----

for (const tool of TOOLS) {
  const button = document.createElement('button');
  button.dataset.tool = tool.id;
  button.title = `${tool.name} (${tool.key.toUpperCase()})`;
  button.setAttribute('aria-label', tool.name);
  button.innerHTML = tool.icon;
  button.addEventListener('click', () => {
    setTool(tool.id);
    button.blur();
  });
  $('toolbar').append(button);
}

for (const id of ['brushRound', 'pixelPerfect', 'filled', 'contiguous', 'mirrorX', 'mirrorY', 'onion', 'moveAllLayers', 'moveAllFrames', 'moveWrap']) {
  $(id).checked = state.options[id];
  $(id).addEventListener('change', (e) => {
    state.options[id] = e.target.checked;
    emit('color');
  });
}

function setBrushSize(size) {
  state.options.brushSize = Math.max(1, Math.min(32, size));
  $('brushSize').value = $('brushSizeOut').value = state.options.brushSize;
  draw();
}
$('brushSize').addEventListener('input', (e) => setBrushSize(+e.target.value));

// One undo step per slider drag.
let opacityDragging = false;
$('layerOpacity').addEventListener('input', (e) => {
  if (!opacityDragging) {
    stop();
    edit.commitFloating();
    state.history.record(state.doc);
    opacityDragging = true;
  }
  activeLayer().opacity = e.target.value / 100;
  emit('pixels');
});
$('layerOpacity').addEventListener('change', () => {
  opacityDragging = false;
  emit();
});

$('fps').addEventListener('change', (e) => {
  stop();
  state.doc.fps = Math.max(1, Math.min(60, Math.round(+e.target.value) || 8));
  emit();
});

// Looping preview in the corner of the timeline.
let previewFrame = 0;
let previewTime = 0;
function animatePreview(time) {
  if (time - previewTime >= 1000 / state.doc.fps) {
    previewTime = time;
    const { width, height, frames } = state.doc;
    previewFrame = (previewFrame + 1) % frames.length;
    if (frames.length > 1 || !busy()) paintTo($('preview'), docs.composite(state.doc, previewFrame), width, height);
  }
  requestAnimationFrame(animatePreview);
}

$('fileInput').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (file) await files.importFile(file);
});

document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const [file] = e.dataTransfer.files;
  if (file && !isOpen()) {
    stop();
    files.importFile(file);
  }
});

const typing = (el) => el.matches?.('input[type="text"], input[type="number"], textarea, select');

document.addEventListener('paste', (e) => {
  if (isOpen() || typing(e.target) || busy()) return;
  e.preventDefault();
  stop();
  const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
  if (item && !systemClipboardStale) files.importFile(item.getAsFile());
  else edit.pasteClipboard();
});

document.addEventListener('keydown', (e) => {
  if (isOpen() || typing(e.target)) return;
  const key = e.key.toLowerCase();
  const command = e.ctrlKey || e.metaKey;
  if (e.key === ' ') {
    e.preventDefault();
    return setSpace(true);
  }
  let action = null;
  if (command) {
    if (key === 'z') action = e.shiftKey ? 'redo' : 'undo';
    else if (key === 'a') {
      e.preventDefault();
      if (busy()) return;
      stop();
      setTool('select');
      edit.deselect();
      state.selection = { x: 0, y: 0, w: state.doc.width, h: state.doc.height };
      return emit();
    } else {
      // Ctrl+V is left to the browser so the paste event fires.
      action = { y: 'redo', s: 'save', o: 'open', e: 'export', c: 'copy', x: 'cut' }[key];
    }
  } else if (e.altKey) {
    if (e.code === 'KeyN') action = 'new';
  } else {
    const tool = TOOLS.find((t) => t.key === key);
    if (tool) return busy() ? undefined : setTool(tool.id);
    action = {
      x: 'swap', '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', 0: 'fit', '?': 'help',
      delete: 'delete', backspace: 'delete', escape: 'deselect', enter: 'play',
    }[key];
    if (key === 'enter' && e.target.tagName === 'BUTTON') action = null;
    if (key === '[') setBrushSize(state.options.brushSize - 1);
    if (key === ']') setBrushSize(state.options.brushSize + 1);
    if (key === ',') goToFrame(state.frame - 1);
    if (key === '.') goToFrame(state.frame + 1);
    if (key === '#') { state.options.grid ^= true; emit(); }
    if (key === 't') { state.options.tile ^= true; emit(); }
    const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (arrow && !e.target.matches('input[type="range"]') && !busy()) {
      e.preventDefault();
      stop();
      edit.nudge(...arrow);
    }
  }
  if (action) {
    e.preventDefault();
    run(action);
  }
});
document.addEventListener('keyup', (e) => e.key === ' ' && setSpace(false));
window.addEventListener('blur', () => setSpace(false));

// ---- Start ----

initColorPanel();
initMobile();
try {
  await files.restore();
} catch (err) {
  console.error(err);
  toast('Could not restore your last session.');
}
renderAll();
fit();
renderStatus();
requestAnimationFrame(animatePreview);
