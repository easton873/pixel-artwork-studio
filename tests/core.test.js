import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHex, toHex, rgbToHsv, hsvToRgb } from '../js/core/color.js';
import * as raster from '../js/core/raster.js';
import * as docs from '../js/core/doc.js';
import { History } from '../js/core/history.js';
import { serializeProject, parseProject, parsePalette, paletteToGpl, toSvg } from '../js/core/formats.js';

const RED = [255, 0, 0, 255];

test('hex and HSV conversions round-trip', () => {
  assert.deepEqual(parseHex('#f00'), RED);
  assert.equal(toHex([1, 2, 3, 4]), '#01020304');
  assert.equal(parseHex('nope'), null);
  for (const c of [[0, 0, 0], [255, 255, 255], [12, 200, 99], [255, 0, 128]]) {
    assert.deepEqual(hsvToRgb(...rgbToHsv(...c)), c);
  }
});

test('flood fill respects boundaries and global mode', () => {
  const buf = raster.createBuffer(3, 1);
  raster.setPixel(buf, 3, 1, 0, RED);
  assert.deepEqual(raster.floodRegion(buf, 3, 1, 0, 0), [0]);
  assert.deepEqual(raster.floodRegion(buf, 3, 1, 0, 0, false), [0, 2]);
});

test('shapes and mirroring', () => {
  assert.equal(raster.linePoints(0, 0, 3, 3).length, 4);
  assert.equal(raster.rectPoints(0, 0, 3, 3, false).length, 12);
  assert.equal(raster.rectPoints(3, 3, 0, 0, true).length, 16);
  assert.equal(raster.ellipsePoints(0, 0, 0, 0, false).length, 1);
  assert.equal(raster.mirrorPoints(0, 0, 4, 4, true, true).length, 4);
});

test('rotation swaps size and four turns are the identity', () => {
  const doc = docs.createDoc(3, 2);
  const id = doc.layers[0].id;
  raster.setPixel(doc.frames[0].cels[id], 3, 2, 0, RED);
  const before = doc.frames[0].cels[id].slice();
  docs.transform(doc, 'rotateCW');
  assert.deepEqual([doc.width, doc.height], [2, 3]);
  for (let i = 0; i < 3; i++) docs.transform(doc, 'rotateCW');
  assert.deepEqual(doc.frames[0].cels[id], before);
});

test('shifting moves every chosen cel, with or without wrap', () => {
  const doc = docs.createDoc(3, 1);
  docs.addLayer(doc, 1);
  docs.duplicateFrame(doc, 0);
  const layers = doc.layers.map((l) => l.id);
  for (const f of doc.frames) for (const id of layers) raster.setPixel(f.cels[id], 3, 2, 0, RED);
  const before = docs.snapshot(doc);
  docs.shiftPixels(doc, before, 1, 0, { frames: [0, 1], layers, wrap: true });
  for (const f of doc.frames) for (const id of layers) assert.deepEqual(raster.getPixel(f.cels[id], 3, 0, 0), RED);
  docs.shiftPixels(doc, before, 1, 0, { frames: [0], layers: [layers[0]], wrap: false });
  assert.ok(doc.frames[0].cels[layers[0]].every((v) => v === 0));
});

test('canvas resize keeps content at the anchor', () => {
  const doc = docs.createDoc(2, 2);
  const id = doc.layers[0].id;
  raster.setPixel(doc.frames[0].cels[id], 2, 0, 0, RED);
  docs.resizeCanvas(doc, 4, 4, 1, 1);
  assert.deepEqual(raster.getPixel(doc.frames[0].cels[id], 4, 2, 2), RED);
});

test('undo and redo restore pixels and structure', () => {
  let doc = docs.createDoc(2, 2);
  const id = doc.layers[0].id;
  const history = new History();
  history.record(doc);
  raster.setPixel(docs.editCel(doc, 0, id), 2, 0, 0, RED);
  docs.addLayer(doc, 1);
  doc = history.undo(doc);
  assert.equal(doc.layers.length, 1);
  assert.equal(doc.frames[0].cels[id][3], 0);
  doc = history.redo(doc);
  assert.equal(doc.layers.length, 2);
  assert.deepEqual(raster.getPixel(doc.frames[0].cels[id], 2, 0, 0), RED);
});

test('merge down and composite honour opacity', () => {
  const doc = docs.createDoc(1, 1);
  doc.frames[0].cels[doc.layers[0].id].set([0, 0, 0, 255]);
  const top = docs.addLayer(doc, 1);
  doc.frames[0].cels[top.id].set([255, 255, 255, 255]);
  top.opacity = 0.5;
  const flat = docs.composite(doc, 0);
  assert.ok(Math.abs(flat[0] - 128) <= 1);
  docs.mergeDown(doc, 1);
  assert.deepEqual(docs.composite(doc, 0), flat);
});

test('project files round-trip and reject bad input', async () => {
  const doc = docs.createDoc(4, 3);
  docs.duplicateFrame(doc, 0);
  raster.setPixel(doc.frames[1].cels[doc.layers[0].id], 4, 3, 2, RED);
  const loaded = await parseProject(await serializeProject(doc, ['#ff0000']));
  assert.deepEqual(docs.composite(loaded.doc, 1), docs.composite(doc, 1));
  assert.deepEqual(loaded.palette, ['#ff0000']);
  await assert.rejects(parseProject('{}'));
  await assert.rejects(parseProject('garbage'));
});

test('palettes and SVG', () => {
  assert.deepEqual(parsePalette(paletteToGpl(['#ff0000', '#00ff00'])), ['#ff0000', '#00ff00']);
  assert.deepEqual(parsePalette('ff0000\n#00ff00\njunk\n'), ['#ff0000', '#00ff00']);
  const svg = toSvg(new Uint8ClampedArray([...RED, ...RED]), 2, 1, 4);
  assert.match(svg, /width="8"/);
  assert.equal(svg.match(/<rect/g).length, 1);
});
