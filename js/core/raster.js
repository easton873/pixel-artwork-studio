// Pure pixel operations on RGBA buffers (Uint8ClampedArray, row-major).

export function createBuffer(width, height) {
  return new Uint8ClampedArray(width * height * 4);
}

export function getPixel(buf, width, x, y) {
  const i = (y * width + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

export function setPixel(buf, width, x, y, color) {
  buf.set(color, (y * width + x) * 4);
}

// Source-over blend of one RGBA pixel onto buf at byte offset i.
export function blendAt(buf, i, r, g, b, a) {
  if (a === 0) return;
  if (a === 255 || buf[i + 3] === 0) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
    return;
  }
  const sa = a / 255;
  const da = (buf[i + 3] / 255) * (1 - sa);
  const out = sa + da;
  buf[i] = (r * sa + buf[i] * da) / out;
  buf[i + 1] = (g * sa + buf[i + 1] * da) / out;
  buf[i + 2] = (b * sa + buf[i + 2] * da) / out;
  buf[i + 3] = out * 255;
}

export function linePoints(x0, y0, x1, y1) {
  const points = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    points.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return points;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

// Normalised inclusive rectangle from two corners.
export function rectFrom(x0, y0, x1, y1) {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0) + 1,
    h: Math.abs(y1 - y0) + 1,
  };
}

export function rectPoints(x0, y0, x1, y1, filled) {
  const { x, y, w, h } = rectFrom(x0, y0, x1, y1);
  const points = [];
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (filled || px === x || py === y || px === x + w - 1 || py === y + h - 1) {
        points.push([px, py]);
      }
    }
  }
  return points;
}

// Ellipse inscribed in the rectangle spanned by the two corners.
export function ellipsePoints(x0, y0, x1, y1, filled) {
  const { x, y, w, h } = rectFrom(x0, y0, x1, y1);
  const rx = w / 2;
  const ry = h / 2;
  const inside = (px, py) => {
    const dx = (px + 0.5 - x - rx) / rx;
    const dy = (py + 0.5 - y - ry) / ry;
    return dx * dx + dy * dy <= 1;
  };
  const points = [];
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (!inside(px, py)) continue;
      const edge =
        !inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1);
      if (filled || edge) points.push([px, py]);
    }
  }
  return points;
}

// Offsets covered by a brush of the given diameter.
export function brushOffsets(size, round) {
  const offsets = [];
  const start = -Math.floor((size - 1) / 2);
  const c = (size - 1) / 2;
  const r2 = (size / 2) * (size / 2);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      if (!round || size < 3 || (i - c) ** 2 + (j - c) ** 2 <= r2) {
        offsets.push([start + i, start + j]);
      }
    }
  }
  return offsets;
}

export function mirrorPoints(x, y, width, height, mirrorX, mirrorY) {
  const points = [[x, y]];
  if (mirrorX) points.push([width - 1 - x, y]);
  if (mirrorY) for (const [px, py] of points.slice()) points.push([px, height - 1 - py]);
  return points;
}

// Indices (pixel, not byte) matching the color at (x, y).
export function floodRegion(buf, width, height, x, y, contiguous = true) {
  const view = new Uint32Array(buf.buffer, buf.byteOffset, width * height);
  // All fully transparent pixels count as the same color.
  const key = (i) => (buf[i * 4 + 3] === 0 ? 0 : view[i]);
  const start = y * width + x;
  const target = key(start);
  const result = [];
  if (!contiguous) {
    for (let i = 0; i < width * height; i++) if (key(i) === target) result.push(i);
    return result;
  }
  const seen = new Uint8Array(width * height);
  const stack = [start];
  seen[start] = 1;
  const visit = (i) => {
    if (!seen[i] && key(i) === target) {
      seen[i] = 1;
      stack.push(i);
    }
  };
  while (stack.length) {
    const i = stack.pop();
    result.push(i);
    const px = i % width;
    if (px > 0) visit(i - 1);
    if (px < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  }
  return result;
}

export function extract(buf, width, height, rect) {
  const out = createBuffer(rect.w, rect.h);
  blit(out, rect.w, rect.h, buf, width, height, -rect.x, -rect.y);
  return out;
}

// Copy src onto dst at (ox, oy), clipping. With `blend`, alpha composites.
export function blit(dst, dw, dh, src, sw, sh, ox, oy, blend = false, opacity = 1) {
  const x0 = Math.max(0, -ox);
  const y0 = Math.max(0, -oy);
  const x1 = Math.min(sw, dw - ox);
  const y1 = Math.min(sh, dh - oy);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const s = (y * sw + x) * 4;
      const d = ((y + oy) * dw + x + ox) * 4;
      if (blend) {
        blendAt(dst, d, src[s], src[s + 1], src[s + 2], Math.round(src[s + 3] * opacity));
      } else {
        dst[d] = src[s];
        dst[d + 1] = src[s + 1];
        dst[d + 2] = src[s + 2];
        dst[d + 3] = src[s + 3];
      }
    }
  }
  return dst;
}

export function clearRect(buf, width, height, rect) {
  const x0 = Math.max(0, rect.x);
  const x1 = Math.min(width, rect.x + rect.w);
  const y1 = Math.min(height, rect.y + rect.h);
  for (let y = Math.max(0, rect.y); y < y1; y++) {
    if (x1 > x0) buf.fill(0, (y * width + x0) * 4, (y * width + x1) * 4);
  }
}

function remap(buf, width, height, outW, outH, source) {
  const out = createBuffer(outW, outH);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const [sx, sy] = source(x, y);
      const s = (sy * width + sx) * 4;
      out.set(buf.subarray(s, s + 4), (y * outW + x) * 4);
    }
  }
  return out;
}

export const flipH = (buf, w, h) => remap(buf, w, h, w, h, (x, y) => [w - 1 - x, y]);
export const flipV = (buf, w, h) => remap(buf, w, h, w, h, (x, y) => [x, h - 1 - y]);
// Rotations swap width and height.
export const rotateCW = (buf, w, h) => remap(buf, w, h, h, w, (x, y) => [y, h - 1 - x]);
export const rotateCCW = (buf, w, h) => remap(buf, w, h, h, w, (x, y) => [w - 1 - y, x]);

export function shiftWrap(buf, width, height, dx, dy) {
  const mod = (a, n) => ((a % n) + n) % n;
  return remap(buf, width, height, width, height, (x, y) => [mod(x - dx, width), mod(y - dy, height)]);
}

export function scaleNearest(buf, width, height, outW, outH) {
  return remap(buf, width, height, outW, outH, (x, y) => [
    Math.floor((x * width) / outW),
    Math.floor((y * height) / outH),
  ]);
}
