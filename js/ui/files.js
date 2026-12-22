// Import, export and autosave.

import { createDoc, composite, addLayer, editCel, MAX_SIZE, MAX_FRAMES } from '../core/doc.js';
import { serializeProject, parseProject, parsePalette, paletteToGpl, toSvg } from '../core/formats.js';
import { encodeGif } from '../core/gif.js';
import * as raster from '../core/raster.js';
import { state, emit } from './state.js';
import { paintTo, visibleDoc, fit } from './view.js';
import { change, commitFloating, replaceDoc, pasteImage } from './edit.js';
import { ask, toast } from './dialogs.js';

export function download(data, name, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const toBlob = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image is too large to export'))), 'image/png'));

let projectName = 'pixel-art';

export async function saveProject() {
  commitFloating();
  download(await serializeProject(state.doc, state.palette), `${projectName}.pxl`, 'application/json');
}

export function exportPalette() {
  download(paletteToGpl(state.palette), 'palette.gpl', 'text/plain');
}

export async function exportDialog() {
  commitFloating();
  const { width, height, frames } = state.doc;
  const animated = frames.length > 1;
  const suggested = Math.max(1, Math.min(32, Math.floor(512 / Math.max(width, height))));
  const values = await ask('Export', `
    <label>File name <input name="name" type="text" required></label>
    <label>Format <select name="format">
      <option value="png">PNG (current frame)</option>
      <option value="gif"${animated ? ' selected' : ''}>GIF ${animated ? '(animation)' : ''}</option>
      <option value="sheet">PNG sprite sheet (all frames)</option>
      <option value="svg">SVG (current frame)</option>
    </select></label>
    <label>Scale <input name="scale" type="number" min="1" max="64" value="${suggested}" required></label>
    <label>Sheet columns <input name="columns" type="number" min="1" max="${frames.length}" value="${frames.length}" required></label>
    <p class="hint" data-size></p>
    <p class="hint">GIF has no partial transparency: pixels under 50% opacity become clear.</p>`,
  'Export', (form) => {
    form.elements.name.value = projectName;
    const update = () => {
      const s = +form.elements.scale.value || 1;
      const sheet = form.elements.format.value === 'sheet';
      const cols = sheet ? Math.max(1, +form.elements.columns.value || 1) : 1;
      const rows = sheet ? Math.ceil(frames.length / cols) : 1;
      form.querySelector('[data-size]').textContent = `Output: ${width * s * cols} × ${height * s * rows} px`;
    };
    form.addEventListener('input', update);
    update();
  });
  if (!values) return;
  projectName = values.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'pixel-art';
  const scale = Math.max(1, Math.min(64, Math.round(+values.scale) || 1));
  const w = width * scale;
  const h = height * scale;
  if (w * h > 4096 * 4096) return toast('That scale is too large. Try a smaller one.');
  const render = (i) => raster.scaleNearest(composite(state.doc, i), width, height, w, h);

  if (values.format === 'png') {
    const canvas = paintTo(document.createElement('canvas'), render(state.frame), w, h);
    download(await toBlob(canvas), `${projectName}.png`);
  } else if (values.format === 'svg') {
    download(toSvg(composite(state.doc, state.frame), width, height, scale), `${projectName}.svg`, 'image/svg+xml');
  } else if (values.format === 'gif') {
    if (w * h * frames.length > 2e7) return toast('That GIF would be too large. Use a smaller scale.');
    download(encodeGif(frames.map((_, i) => render(i)), w, h, state.doc.fps), `${projectName}.gif`, 'image/gif');
  } else {
    const cols = Math.max(1, Math.min(frames.length, Math.round(+values.columns) || 1));
    const rows = Math.ceil(frames.length / cols);
    if (w * cols * h * rows > 8192 * 8192) return toast('That sheet would be too large. Use a smaller scale.');
    const canvas = document.createElement('canvas');
    canvas.width = w * cols;
    canvas.height = h * rows;
    const g = canvas.getContext('2d');
    frames.forEach((_, i) =>
      g.putImageData(new ImageData(render(i), w, h), (i % cols) * w, Math.floor(i / cols) * h));
    download(await toBlob(canvas), `${projectName}-sheet.png`);
  }
}

// ---- Import ----

function pixelsOf(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  g.drawImage(source, 0, 0, width, height);
  return g.getImageData(0, 0, width, height).data;
}

// Decodes every frame of an animated image where the browser supports it.
async function decodeImage(file) {
  if (file.type === 'image/gif' && 'ImageDecoder' in window) {
    const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    await decoder.tracks.ready;
    await decoder.completed;
    const count = Math.min(MAX_FRAMES, decoder.tracks.selectedTrack.frameCount);
    const frames = [];
    let duration = 0;
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      duration ||= image.duration;
      frames.push(image);
    }
    return { frames, width: frames[0].displayWidth, height: frames[0].displayHeight, fps: duration ? 1e6 / duration : 8 };
  }
  const bitmap = await createImageBitmap(file);
  return { frames: [bitmap], width: bitmap.width, height: bitmap.height, fps: 8 };
}

async function importImage(file) {
  let image;
  try {
    image = await decodeImage(file);
  } catch {
    return toast('Could not read that image.');
  }
  const { width, height } = image;
  const shrink = Math.min(1, MAX_SIZE / Math.max(width, height));
  const values = await ask('Import image', `
    <p class="hint">${width} × ${height} px, ${image.frames.length} frame(s)</p>
    <label>Import as <select name="mode">
      <option value="new">New project</option>
      <option value="layer">New layer in this project</option>
      <option value="paste">Movable selection</option>
    </select></label>
    <label>Downscale by <input name="divide" type="number" min="1" step="1" max="${Math.max(width, height)}" value="${Math.ceil(1 / shrink)}" required></label>
    <p class="hint">For enlarged pixel art, enter its scale (e.g. 8) to recover the original pixels. The result can be at most ${MAX_SIZE} px per side.</p>`,
  'Import');
  if (!values) return;
  const divide = Math.max(1, +values.divide || 1);
  const w = Math.max(1, Math.round(width / divide));
  const h = Math.max(1, Math.round(height / divide));
  if (w > MAX_SIZE || h > MAX_SIZE) return toast(`Still larger than ${MAX_SIZE} px. Downscale more.`);
  const sample = (source) => raster.scaleNearest(pixelsOf(source, width, height), width, height, w, h);

  if (values.mode === 'new') {
    const doc = createDoc(w, h);
    const id = doc.layers[0].id;
    doc.fps = Math.max(1, Math.min(60, Math.round(image.fps)));
    doc.frames = image.frames.map((source, i) => ({ id: `${doc.frames[0].id}-${i}`, cels: { [id]: sample(source) } }));
    projectName = file.name.replace(/\.[^.]+$/, '') || projectName;
    replaceDoc(doc);
    fit();
  } else if (values.mode === 'layer') {
    change((doc) => {
      const layer = addLayer(doc, doc.layers.length, file.name.slice(0, 40));
      const buf = editCel(doc, state.frame, layer.id);
      raster.blit(buf, doc.width, doc.height, sample(image.frames[0]), w, h, 0, 0);
      state.layer = doc.layers.length - 1;
    });
  } else {
    pasteImage({ w, h, pixels: sample(image.frames[0]) });
  }
}

export async function importFile(file) {
  const name = file.name.toLowerCase();
  try {
    if (/\.(pxl|json)$/.test(name)) {
      const { doc, palette } = await parseProject(await file.text());
      replaceDoc(doc);
      if (palette.length) state.palette = palette;
      projectName = file.name.replace(/\.[^.]+$/, '');
      emit();
      fit();
    } else if (/\.(gpl|hex|txt)$/.test(name)) {
      const colors = parsePalette(await file.text());
      if (!colors.length) return toast('No colors found in that file.');
      state.palette = colors;
      emit();
      toast(`Loaded ${colors.length} colors.`);
    } else if (file.type.startsWith('image/')) {
      await importImage(file);
    } else {
      toast('Unsupported file type.');
    }
  } catch (err) {
    console.error(err);
    toast(err.message || 'Could not open that file.');
  }
}

// ---- Autosave (IndexedDB) ----

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pixel-art-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('autosave');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(mode, fn) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('autosave', mode);
    const request = fn(tx.objectStore('autosave'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }).finally(() => db.close());
}

export async function autosave() {
  const project = await serializeProject(visibleDoc(), state.palette);
  await store('readwrite', (s) => s.put({ project, name: projectName }, 'current'));
}

export async function restore() {
  const saved = await store('readonly', (s) => s.get('current'));
  if (!saved) return false;
  const { doc, palette } = await parseProject(saved.project);
  replaceDoc(doc);
  state.palette = palette;
  projectName = saved.name;
  emit();
  return true;
}
