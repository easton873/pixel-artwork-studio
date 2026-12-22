// Minimal layout for phones. The canvas fills the screen; everything else is
// borrowed from the full editor into a bottom sheet when asked for, so both
// layouts share the same controls and behaviour.

import { parseHex, toHex } from '../core/color.js';
import { state, subscribe } from './state.js';
import { TOOLS, setTool } from './tools.js';
import { setColor } from './color-panel.js';
import { fit } from './view.js';

const $ = (id) => document.getElementById(id);
const small = window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)');
const PREFERENCE = 'pixel-art-studio-layout';
const QUICK = ['pencil', 'eraser', 'fill', 'picker'];

const SHEETS = {
  tools: ['Tools', '#toolbar', '#options'],
  color: ['Color', '#colorSection', '#paletteSection'],
  layers: ['Layers', '#layersSection'],
  frames: ['Frames', '#timeline'],
  menu: ['Menu', '#fileNav', '#viewNav'],
};

let open = null;
let borrowed = []; // [element, placeholder]

function closeSheet() {
  for (const [el, placeholder] of borrowed) placeholder.replaceWith(el);
  borrowed = [];
  open = null;
  $('sheet').hidden = $('scrim').hidden = true;
  for (const button of document.querySelectorAll('[data-sheet]')) button.setAttribute('aria-expanded', 'false');
}

function openSheet(name) {
  const again = open === name;
  closeSheet();
  if (again) return;
  const [title, ...selectors] = SHEETS[name];
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    const placeholder = document.createComment(selector);
    el.before(placeholder);
    $('sheetBody').append(el);
    borrowed.push([el, placeholder]);
  }
  open = name;
  $('sheetTitle').textContent = title;
  $('sheet').hidden = $('scrim').hidden = false;
  document.querySelector(`[data-sheet="${name}"]`).setAttribute('aria-expanded', 'true');
}

function preference() {
  try {
    return localStorage.getItem(PREFERENCE);
  } catch {
    return null; // storage can be blocked
  }
}

function apply() {
  const mobile = small.matches && preference() !== 'full';
  // Offer the way back only where the mobile view makes sense.
  $('useMobile').hidden = mobile || !small.matches;
  if (mobile === document.body.classList.contains('mobile')) return;
  closeSheet();
  document.body.classList.toggle('mobile', mobile);
  requestAnimationFrame(fit);
}

function choose(layout) {
  try {
    localStorage.setItem(PREFERENCE, layout);
  } catch {
    // Without storage the choice can't be remembered.
  }
  apply();
}

function render() {
  for (const button of $('quickTools').children) {
    button.setAttribute('aria-pressed', button.dataset.quick === state.tool);
  }
  $('mobileColor').style.setProperty('--c', toHex(state.primary));
  const current = toHex(state.primary);
  $('mobilePalette').replaceChildren(...state.palette.map((hex) => {
    const button = document.createElement('button');
    button.style.setProperty('--c', hex);
    button.setAttribute('aria-label', hex);
    button.setAttribute('aria-pressed', hex === current);
    button.addEventListener('click', () => setColor(parseHex(hex)));
    return button;
  }));
}

export function initMobile() {
  for (const id of QUICK) {
    const tool = TOOLS.find((t) => t.id === id);
    const button = document.createElement('button');
    button.dataset.quick = id;
    button.setAttribute('aria-label', tool.name);
    button.innerHTML = tool.icon;
    button.addEventListener('click', () => {
      closeSheet();
      setTool(id);
    });
    $('quickTools').append(button);
  }
  for (const button of document.querySelectorAll('[data-sheet]')) {
    button.addEventListener('click', () => openSheet(button.dataset.sheet));
  }
  $('sheetClose').addEventListener('click', closeSheet);
  $('scrim').addEventListener('click', closeSheet);
  // Menu entries open dialogs or act on the canvas, so get out of the way.
  $('sheetBody').addEventListener('click', (e) => {
    const button = e.target.closest('#fileNav button, #help, #useFull');
    if (button && open === 'menu') closeSheet();
  });
  $('useFull').addEventListener('click', () => choose('full'));
  $('useMobile').addEventListener('click', () => choose('mobile'));
  small.addEventListener('change', apply);
  subscribe((what) => (what === 'all' || what === 'color') && render());
  apply();
  render();
}
