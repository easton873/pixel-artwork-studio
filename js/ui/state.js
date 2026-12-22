import { createDoc } from '../core/doc.js';
import { History } from '../core/history.js';
import { PALETTES } from '../core/palettes.js';

export const state = {
  doc: createDoc(32, 32),
  history: new History(),
  frame: 0,
  layer: 0,
  tool: 'pencil',
  primary: [26, 28, 44, 255],
  secondary: [255, 255, 255, 255],
  palette: [...PALETTES['Sweetie 16']],
  recent: [],
  selection: null, // {x, y, w, h}
  floating: null, // pixels lifted off the layer: {x, y, w, h, pixels}
  options: {
    brushSize: 1,
    brushRound: true,
    pixelPerfect: false,
    filled: false,
    contiguous: true,
    mirrorX: false,
    mirrorY: false,
    grid: true,
    tile: false,
    onion: false,
    moveAllLayers: true,
    moveAllFrames: true,
    moveWrap: true,
  },
};

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);

// what: 'pixels' (cheap redraw) or 'all' (rebuild panels too)
export function emit(what = 'all') {
  for (const fn of listeners) fn(what);
}

export const activeLayer = () => state.doc.layers[state.layer];
export const activeCel = () => state.doc.frames[state.frame].cels[activeLayer().id];
