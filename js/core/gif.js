// Minimal animated GIF89a encoder. Each frame gets its own color table with
// index 0 reserved for transparency (GIF has no partial alpha).

function buildPalette(pixels) {
  const counts = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const colors = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, 255);
  const lookup = new Map(colors.map((c, i) => [c, i + 1]));
  return { colors, lookup };
}

function nearest(key, colors) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    const d =
      ((c >> 16) - (key >> 16)) ** 2 +
      (((c >> 8) & 255) - ((key >> 8) & 255)) ** 2 +
      ((c & 255) - (key & 255)) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best + 1;
}

function toIndices(pixels, { colors, lookup }) {
  const out = new Uint8Array(pixels.length / 4);
  for (let i = 0; i < out.length; i++) {
    const p = i * 4;
    if (pixels[p + 3] < 128) continue;
    const key = (pixels[p] << 16) | (pixels[p + 1] << 8) | pixels[p + 2];
    let index = lookup.get(key);
    if (index === undefined) lookup.set(key, (index = nearest(key, colors)));
    out[i] = index;
  }
  return out;
}

function lzw(indices, bytes) {
  const minSize = 8;
  const clear = 1 << minSize;
  const end = clear + 1;
  const data = [];
  let bits = 0;
  let bitCount = 0;
  let codeSize = minSize + 1;
  let next = end + 1;
  const table = new Map();

  const emit = (code) => {
    bits |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      data.push(bits & 255);
      bits >>>= 8;
      bitCount -= 8;
    }
  };

  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table.clear();
      next = end + 1;
      codeSize = minSize + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bitCount) data.push(bits & 255);

  bytes.push(minSize);
  for (let i = 0; i < data.length; i += 255) {
    const block = data.slice(i, i + 255);
    bytes.push(block.length, ...block);
  }
  bytes.push(0);
}

// frames: array of RGBA buffers, all width x height.
export function encodeGif(frames, width, height, fps = 8) {
  const bytes = [];
  const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
  const text = (s) => bytes.push(...[...s].map((c) => c.charCodeAt(0)));
  const delay = Math.max(2, Math.round(100 / fps));

  text('GIF89a');
  u16(width);
  u16(height);
  bytes.push(0, 0, 0);
  if (frames.length > 1) {
    bytes.push(0x21, 0xff, 11);
    text('NETSCAPE2.0');
    bytes.push(3, 1, 0, 0, 0);
  }
  for (const pixels of frames) {
    const palette = buildPalette(pixels);
    // Graphic control: restore to background, transparent index 0.
    bytes.push(0x21, 0xf9, 4, 0x09);
    u16(delay);
    bytes.push(0, 0);
    bytes.push(0x2c);
    u16(0);
    u16(0);
    u16(width);
    u16(height);
    bytes.push(0x87); // local color table with 256 entries
    for (let i = 0; i < 256; i++) {
      const c = palette.colors[i - 1] ?? 0;
      bytes.push((c >> 16) & 255, (c >> 8) & 255, c & 255);
    }
    lzw(toIndices(pixels, palette), bytes);
  }
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}
