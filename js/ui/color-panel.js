import { hsvToRgb, rgbToHsv, parseHex, toHex, clamp } from '../core/color.js';
import { PALETTES } from '../core/palettes.js';
import { state, emit } from './state.js';

const $ = (id) => document.getElementById(id);
let hsv = rgbToHsv(...state.primary.slice(0, 3));

export function setColor(color, secondary = false) {
  if (secondary) state.secondary = [...color];
  else {
    state.primary = [...color];
    const [h, s, v] = rgbToHsv(...color.slice(0, 3));
    // Keep the hue for grays, where it is undefined.
    hsv = [s && v ? h : hsv[0], v ? s : hsv[1], v];
  }
  renderColor();
  emit('color');
}

export function swapColors() {
  const primary = state.primary;
  setColor(state.secondary);
  setColor(primary, true);
}

export function rememberColor(color) {
  const hex = toHex(color);
  state.recent = [hex, ...state.recent.filter((c) => c !== hex)].slice(0, 8);
}

function fromPicker(alpha = state.primary[3]) {
  state.primary = [...hsvToRgb(...hsv), alpha];
  renderColor();
  emit('color');
}

export function renderColor() {
  const [r, g, b, a] = state.primary;
  $('sv').style.background =
    `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv[0]} 100% 50%))`;
  $('svDot').style.left = `${hsv[1] * 100}%`;
  $('svDot').style.top = `${(1 - hsv[2]) * 100}%`;
  $('hue').value = hsv[0];
  $('alpha').value = a;
  $('alpha').style.setProperty('--c', toHex([r, g, b]));
  $('primary').style.setProperty('--c', toHex(state.primary));
  $('secondary').style.setProperty('--c', toHex(state.secondary));
  if (document.activeElement !== $('hex')) $('hex').value = toHex(state.primary);
}

function swatch(hex, onShift) {
  const button = document.createElement('button');
  button.style.setProperty('--c', hex);
  button.title = hex;
  button.addEventListener('click', (e) => {
    if (e.shiftKey && onShift) onShift();
    else setColor(parseHex(hex));
  });
  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    setColor(parseHex(hex), true);
  });
  return button;
}

export function renderPalette() {
  $('palette').replaceChildren(
    ...state.palette.map((hex, i) =>
      swatch(hex, () => {
        state.palette.splice(i, 1);
        emit();
      })),
  );
  $('recent').replaceChildren(...state.recent.map((hex) => swatch(hex)));
}

export function addSwatch() {
  const hex = toHex(state.primary);
  if (!state.palette.includes(hex)) state.palette.push(hex);
  emit();
}

export function initColorPanel() {
  const sv = $('sv');
  const pick = (e) => {
    const r = sv.getBoundingClientRect();
    hsv[1] = clamp((e.clientX - r.left) / r.width, 0, 1);
    hsv[2] = 1 - clamp((e.clientY - r.top) / r.height, 0, 1);
    fromPicker(state.primary[3] || 255);
  };
  sv.addEventListener('pointerdown', (e) => {
    sv.setPointerCapture(e.pointerId);
    pick(e);
  });
  sv.addEventListener('pointermove', (e) => {
    if (sv.hasPointerCapture(e.pointerId)) pick(e);
  });
  $('hue').addEventListener('input', (e) => {
    hsv[0] = +e.target.value;
    fromPicker();
  });
  $('alpha').addEventListener('input', (e) => fromPicker(+e.target.value));
  $('hex').addEventListener('input', (e) => {
    const color = parseHex(e.target.value);
    // Wait for a full-length value so typing isn't rewritten early.
    if (color && e.target.value.replace('#', '').length >= 6) setColor(color);
  });
  $('hex').addEventListener('change', (e) => {
    const color = parseHex(e.target.value);
    if (color) setColor(color);
    e.target.value = toHex(state.primary);
  });
  $('primary').addEventListener('click', () => $('hex').select());
  $('secondary').addEventListener('click', swapColors);

  const select = $('paletteSelect');
  select.append(new Option('Load preset…', ''), ...Object.keys(PALETTES).map((n) => new Option(n, n)));
  select.addEventListener('change', () => {
    if (PALETTES[select.value]) state.palette = [...PALETTES[select.value]];
    select.value = '';
    emit();
  });
  renderColor();
}
