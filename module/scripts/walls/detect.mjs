/**
 * Finding walls and lights in a battle map image, with no Foundry globals so it can be tested.
 * The approach follows ThreeHats' Auto-Wall (MIT): find the walls' outlines, by edges or by a wall
 * colour, drop small specks, trace the outlines and simplify them into straight wall segments; bright
 * spots become lights. Written from scratch in plain JavaScript, so nothing large is loaded.
 *
 * An image here is `{ width, height, data }`, with `data` RGBA bytes as from `getImageData`.
 * Coordinates are in image pixels; `toScene` maps them onto the scene.
 */

/** The longest side detection works at by default: thin wall lines on a big map survive it. */
export const WORK_SIZE = 2048;
/** The sizes the GM can pick: quicker, the default, and finer for very large maps. */
export const RESOLUTIONS = Object.freeze([1024, 2048, 4096]);
/** The image size the pixel-based settings are expressed at; see `scaled`. */
export const BASE_SIZE = 1024;

export const DEFAULTS = Object.freeze({
  mode: "edges", // "edges", "contrast" (edges whose two sides differ) or "color"
  contrast: 12, // 0..100: how different the two sides of an edge must look, for "contrast"
  reach: 4, // how far (pixels) to either side of an edge its sides are read, for "contrast"
  text: 10, // lettering: pieces up to this size lying close together are dropped (0: off)
  details: false, // a second pass for small things inside the rooms
  detailSize: 40, // the details pass takes pieces up to this wide; the rooms pass leaves them
  detailMin: 12, // and at least this many pixels in area
  detailContrast: 65, // 0..100: how much darker than the floor round it a detail must be
  squareSize: 0, // Floor squares: the map's square in its own pixels (0: found from the grid lines)
  floorSensitivity: 50, // Floor squares: how faint a grid line still marks a square as floor
  crossMax: 12, // a pillar up to this wide (about a grid square) gets an X; bigger, four walls round it
  crossSize: 70, // a pillar's X spans this percent of its shape
  pillar: 12, // a small round or square shape up to this wide becomes a cross of two walls (0: off)
  sensitivity: 50, // 0..100: higher finds fainter edges
  smoothing: 1, // blur radius in pixels before finding edges
  color: [0, 0, 0], // the wall colour, for "color"
  range: 20, // 0..100: how far from the wall colour still counts
  close: 2, // gaps this many pixels wide are closed
  minArea: 80, // specks smaller than this many pixels are dropped
  detail: 2, // how far (pixels) a simplified wall may stray from the outline
  minLength: 6, // wall segments shorter than this are dropped
  margin: 3, // walls along the image's own border are dropped
  lights: true,
  brightness: 80, // 0..100: how bright a spot must be to be a light
  lightMin: 2, // a light spot's smallest area, in pixels (a torch on a big map shrinks to a few)
  lightMax: 1500, // and its largest (a bigger bright area is floor, not a lamp)
  saturation: 30, // 0..100: how colourful a light spot must be (white labels and paper aren't lamps)
  resolution: WORK_SIZE
});

/** Width and height that fit within `max` on the longer side, never enlarged. */
export function fitSize(width, height, max = WORK_SIZE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The settings for an image of this size: the pixel-based ones (gaps, areas, lengths) are given as
 * at BASE_SIZE, so a slider means the same part of the map at any resolution.
 */
export function scaled(options, image) {
  const o = { ...DEFAULTS, ...options };
  const k = Math.max(image.width, image.height) / BASE_SIZE;
  const smoothing = Math.round(o.smoothing * k);
  return {
    ...o,
    close: Math.round(o.close * k),
    smoothing,
    edgeFactor: edgeFactor(o.smoothing, smoothing),
    reach: Math.max(2, Math.round(o.reach * k)),
    minArea: o.minArea * k * k,
    detail: o.detail * k,
    minLength: o.minLength * k,
    pillar: o.pillar * k,
    crossMax: o.crossMax * k,
    text: o.text * k,
    detailSize: o.detailSize * k,
    detailMin: o.detailMin * k * k,
    margin: o.margin * k,
    lightMin: o.lightMin * k * k,
    lightMax: o.lightMax * k * k,
    merge: (o.merge ?? 20) * k
  };
}

/** Brightness of each pixel, 0..255. */
export function grayscale({ width, height, data }) {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  return gray;
}

/** A box blur of radius `r`, run twice (close to a Gaussian). */
export function blur(values, width, height, r) {
  if (r < 1) return values;
  let src = values;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0, n = 0;
        for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r); k++, n++) sum += src[y * width + k];
        tmp[y * width + x] = sum / n;
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0, n = 0;
        for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r); k++, n++) sum += tmp[k * width + x];
        out[y * width + x] = sum / n;
      }
    }
    src = out;
  }
  return src;
}

/** How strongly the brightness changes at each pixel (Sobel). */
export function edgeStrength(gray, width, height) {
  const out = new Float32Array(width * height);
  const at = (x, y) => gray[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      out[y * width + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

/** The edge strength a pixel needs to count, from a 0..100 sensitivity. */
/**
 * How much lower the edge threshold is when the blur is wider than at the default Detail: a wider
 * blur spreads a thin line's edge over more pixels, so each is weaker (about 1 / the blur's width),
 * and at Fine every thin wall line fell below the threshold. Never raises it.
 */
export function edgeFactor(smoothing, scaledSmoothing) {
  const normal = Math.round(smoothing * (WORK_SIZE / BASE_SIZE));
  return Math.min(1, (2 * normal + 1) / (2 * scaledSmoothing + 1));
}

export function edgeThreshold(sensitivity) {
  return 15 + (100 - Math.min(100, Math.max(0, sensitivity))) * 2.5;
}

/** Pixels on a strong edge. */
export function edgeMask(image, { sensitivity = DEFAULTS.sensitivity, smoothing = DEFAULTS.smoothing, edgeFactor = 1 } = {}) {
  const { width, height } = image;
  const strength = edgeStrength(blur(grayscale(image), width, height, smoothing), width, height);
  const threshold = edgeThreshold(sensitivity) * edgeFactor;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = strength[i] >= threshold ? 1 : 0;
  return mask;
}

/**
 * Pixels on an edge whose two sides look different: the colour a few pixels to either side, across
 * the edge, is compared, each side averaged over its surroundings. A room's edge (floor on one side,
 * rock on the other) passes; grid lines, text and texture, with the same floor on both sides, don't.
 * `contrast` 0..100 is how different the sides must be, `reach` how far out (pixels) they are read.
 */
export function contrastMask(image, { sensitivity = DEFAULTS.sensitivity, smoothing = DEFAULTS.smoothing, contrast = DEFAULTS.contrast, reach = DEFAULTS.reach, edgeFactor = 1 } = {}) {
  const { width, height, data } = image;
  const gray = blur(grayscale(image), width, height, smoothing);
  const threshold = edgeThreshold(sensitivity) * edgeFactor;
  const sideBlur = Math.max(1, Math.round(reach / 2));
  const channels = [0, 1, 2].map(c => {
    const values = new Float32Array(width * height);
    for (let i = 0; i < values.length; i++) values[i] = data[i * 4 + c];
    return blur(values, width, height, sideBlur);
  });
  const limit = (Math.min(100, Math.max(0, contrast)) / 100) * Math.sqrt(3) * 255;
  const clampX = x => Math.min(width - 1, Math.max(0, Math.round(x)));
  const clampY = y => Math.min(height - 1, Math.max(0, Math.round(y)));
  const g = (x, y) => gray[clampY(y) * width + clampX(x)];
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = g(x + 1, y - 1) + 2 * g(x + 1, y) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x - 1, y) - g(x - 1, y + 1);
      const gy = g(x - 1, y + 1) + 2 * g(x, y + 1) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x, y - 1) - g(x + 1, y - 1);
      const strength = Math.hypot(gx, gy);
      if (strength < threshold) continue;
      const nx = (gx / strength) * reach, ny = (gy / strength) * reach;
      const a = clampY(y + ny) * width + clampX(x + nx);
      const b = clampY(y - ny) * width + clampX(x - nx);
      const diff = Math.hypot(channels[0][a] - channels[0][b], channels[1][a] - channels[1][b], channels[2][a] - channels[2][b]);
      if (diff >= limit) mask[y * width + x] = 1;
    }
  }
  return mask;
}

/** Pixels close to `color` ([r, g, b]); `range` 0..100 is the distance allowed. */
export function colorMask({ width, height, data }, color = DEFAULTS.color, range = DEFAULTS.range) {
  const mask = new Uint8Array(width * height);
  const limit = (Math.min(100, Math.max(0, range)) / 100) * Math.sqrt(3) * 255;
  const [r, g, b] = color;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    mask[i] = Math.hypot(data[p] - r, data[p + 1] - g, data[p + 2] - b) <= limit ? 1 : 0;
  }
  return mask;
}

/** Grows (`grow` true) or shrinks the set pixels by a square of radius `r`. */
function morph(mask, width, height, r, grow) {
  if (r < 1) return mask;
  const hit = grow ? 1 : 0;
  const tmp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 1 - hit;
      for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r); k++) if (mask[y * width + k] === hit) { v = hit; break; }
      tmp[y * width + x] = v;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 1 - hit;
      for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r); k++) if (tmp[k * width + x] === hit) { v = hit; break; }
      out[y * width + x] = v;
    }
  }
  return out;
}

export const dilate = (mask, width, height, r) => morph(mask, width, height, r, true);
export const erode = (mask, width, height, r) => morph(mask, width, height, r, false);
/** Closes gaps up to about `r` pixels wide without thickening the result. */
export const closeGaps = (mask, width, height, r) => erode(dilate(mask, width, height, r), width, height, r);

/**
 * The connected groups of set pixels (8-neighbour): each with its area, centre and, when the image is
 * given, its average colour.
 */
export function components(mask, width, height, image = null) {
  const labels = new Int32Array(mask.length).fill(-1);
  const groups = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start] !== -1) continue;
    const group = { area: 0, x: 0, y: 0, r: 0, g: 0, b: 0, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const id = groups.length;
    groups.push(group);
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % width, y = (i - x) / width;
      group.area++;
      if (x < group.minX) group.minX = x;
      if (x > group.maxX) group.maxX = x;
      if (y < group.minY) group.minY = y;
      if (y > group.maxY) group.maxY = y;
      group.x += x + 0.5;
      group.y += y + 0.5;
      if (image) {
        group.r += image.data[i * 4];
        group.g += image.data[i * 4 + 1];
        group.b += image.data[i * 4 + 2];
      }
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const j = ny * width + nx;
          if (mask[j] && labels[j] === -1) {
            labels[j] = id;
            stack.push(j);
          }
        }
      }
    }
  }
  for (const group of groups) {
    group.x /= group.area;
    group.y /= group.area;
    group.r /= group.area;
    group.g /= group.area;
    group.b /= group.area;
  }
  return { labels, groups };
}

/**
 * The mask without lettering: words, letters and numbers are small pieces (no bigger than `size`
 * pixels either way) lying close to another such piece, within half their size. Walls are long, and
 * a pillar stands further from its neighbours than its own width, so both stay.
 */
export function removeText(mask, width, height, size) {
  if (!(size > 0)) return mask;
  const { labels, groups } = components(mask, width, height);
  const small = groups.map((g, id) => ({ g, id })).filter(({ g }) => Math.max(g.maxX - g.minX, g.maxY - g.minY) + 1 <= size);
  const text = new Uint8Array(groups.length);
  const near = size / 2;
  // Sorted by left edge, so each piece is only compared with those starting before its right edge + near.
  small.sort((a, b) => a.g.minX - b.g.minX);
  for (let i = 0; i < small.length; i++) {
    const a = small[i].g;
    for (let j = i + 1; j < small.length && small[j].g.minX - a.maxX <= near; j++) {
      const b = small[j].g;
      const gapX = Math.max(0, b.minX - a.maxX, a.minX - b.maxX);
      const gapY = Math.max(0, b.minY - a.maxY, a.minY - b.maxY);
      if (gapX <= near && gapY <= near) text[small[i].id] = text[small[j].id] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i] && !text[labels[i]]) out[i] = 1;
  return out;
}

/** The mask without groups smaller than `minArea` pixels. */
export function removeSmall(mask, width, height, minArea) {
  if (minArea <= 1) return mask;
  const { labels, groups } = components(mask, width, height);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i] && groups[labels[i]].area >= minArea) out[i] = 1;
  return out;
}

/**
 * Every outline of the set pixels, outer edges and holes alike, as closed loops of points on the
 * pixel corners ([x, y], from 0 to width / height). Each loop runs along the boundary between set
 * and unset pixels; the image's outside counts as unset.
 */
export function traceOutlines(mask, width, height) {
  const W = width + 1;
  const set = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  const from = [];
  const to = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!set(x, y)) continue;
      // Clockwise round the pixel (y down), each side only where the neighbour is unset.
      if (!set(x, y - 1)) { from.push(y * W + x); to.push(y * W + x + 1); }
      if (!set(x + 1, y)) { from.push(y * W + x + 1); to.push((y + 1) * W + x + 1); }
      if (!set(x, y + 1)) { from.push((y + 1) * W + x + 1); to.push((y + 1) * W + x); }
      if (!set(x - 1, y)) { from.push((y + 1) * W + x); to.push(y * W + x); }
    }
  }
  // At most two sides leave any corner (two where pixels touch only diagonally).
  const out1 = new Int32Array(W * (height + 1)).fill(-1);
  const out2 = new Int32Array(W * (height + 1)).fill(-1);
  for (let e = 0; e < from.length; e++) {
    if (out1[from[e]] === -1) out1[from[e]] = e;
    else out2[from[e]] = e;
  }
  const used = new Uint8Array(from.length);
  const loops = [];
  for (let first = 0; first < from.length; first++) {
    if (used[first]) continue;
    const loop = [];
    let e = first;
    while (e !== -1 && !used[e]) {
      used[e] = 1;
      loop.push([from[e] % W, Math.floor(from[e] / W)]);
      const v = to[e];
      e = out1[v] !== -1 && !used[out1[v]] ? out1[v] : out2[v] !== -1 && !used[out2[v]] ? out2[v] : -1;
    }
    if (loop.length >= 4) loops.push(loop);
  }
  return loops;
}

/** Distance from point `p` to the segment a–b. */
function pointToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Douglas–Peucker: the fewest points that keep the line within `epsilon` of the original. */
export function simplify(points, epsilon) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, best = epsilon;
    for (let i = a + 1; i < b; i++) {
      const d = pointToSegment(points[i], points[a], points[b]);
      if (d > best) { best = d; far = i; }
    }
    if (far !== -1) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** `simplify` for a closed loop: split at the point farthest from the first, simplify both halves. */
export function simplifyLoop(loop, epsilon) {
  if (loop.length < 4) return loop.slice();
  let far = 0, best = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > best) { best = d; far = i; }
  }
  const one = simplify(loop.slice(0, far + 1), epsilon);
  const two = simplify([...loop.slice(far), loop[0]], epsilon);
  const points = [...one, ...two.slice(1, -1)];
  // The two split points can sit midway along a side: drop any point its neighbours already cover.
  for (let i = 0; points.length > 3 && i < points.length;) {
    const prev = points[(i + points.length - 1) % points.length], next = points[(i + 1) % points.length];
    if (pointToSegment(points[i], prev, next) <= epsilon) points.splice(i, 1);
    else i++;
  }
  return points;
}

/**
 * Where the pillar itself sits in a box found round it and its shadow: the box of the sharpest edges
 * there (at least half the strongest), since a pillar's outline is crisp and its shadow soft.
 * `strength` is `edgeStrength` of the image. Returns the box unchanged when nothing stands out.
 */
export function sharpBox(strength, width, height, box) {
  const x0 = Math.max(0, Math.floor(box.minX) - 1), x1 = Math.min(width - 1, Math.ceil(box.maxX));
  const y0 = Math.max(0, Math.floor(box.minY) - 1), y1 = Math.min(height - 1, Math.ceil(box.maxY));
  let top = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) top = Math.max(top, strength[y * width + x]);
  if (!top) return box;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const points = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (strength[y * width + x] < top / 2) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      points.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
    }
  }
  if (maxX - minX < 2 || maxY - minY < 2) return box;
  return { minX, minY, maxX: maxX + 1, maxY: maxY + 1, hull: convexHull(points) };
}

/** The convex hull of points ([x, y]), anticlockwise as drawn (y down), without repeats. */
export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Twice the signed area of a loop: positive for an outer edge as traced, negative for a hole. */
function signedArea(loop) {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum;
}

/**
 * A pillar: a small, compact loop no wider than `size`, round or square rather than a thin stub.
 * Returns its box, or null.
 */
/** A loop's bounding box. */
function loopBox(loop) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of loop) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function pillarBox(loop, size) {
  if (!(size > 0)) return null;
  const { minX, minY, maxX, maxY } = loopBox(loop);
  const w = maxX - minX, h = maxY - minY;
  if (!w || !h || Math.max(w, h) > size || Math.max(w, h) / Math.min(w, h) > 2.5) return null;
  if (Math.abs(signedArea(loop)) / 2 / (w * h) < 0.45) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Wall segments ([x1, y1, x2, y2]) along each simplified loop, without the short ones and those
 * lying along the image's own border. A pillar (see `pillarBox`, up to `pillar` pixels across)
 * becomes an X of two walls through its middle when it is no wider than `crossMax`, or a closed
 * outline of three or more walls following its shape when bigger; the small hole inside a traced pillar ring is
 * dropped. With `refine` (the details pass) every small outer shape is boxed by it and walled
 * that way unless the box is long and thin (a short wall, traced as usual), so a shaded pillar
 * whose dark side alone was found still gets its whole box.
 */
export function loopSegments(loops, { width, height, minLength = DEFAULTS.minLength, margin = DEFAULTS.margin, detail = DEFAULTS.detail, avoid = [], pillar = 0, crossSize = DEFAULTS.crossSize, crossMax = Infinity, refine = null } = {}) {
  // A torch's glow touching a wall joins the wall's outline: points inside a light's circle are
  // left out, so the wall runs straight past it (and a glow on its own leaves no loop at all).
  const outside = point => !avoid.some(c => Math.hypot(point[0] - c.x, point[1] - c.y) < c.r);
  if (avoid.length) loops = loops.map(loop => loop.filter(outside)).filter(loop => loop.length >= 4);
  const onBorder = (a, b) =>
    (a[0] <= margin && b[0] <= margin) || (a[1] <= margin && b[1] <= margin) ||
    (a[0] >= width - margin && b[0] >= width - margin) || (a[1] >= height - margin && b[1] >= height - margin);
  const segments = [];
  for (const loop of loops) {
    let box = null;
    if (refine) {
      const outer = loopBox(loop);
      if (pillar > 0 && Math.max(outer.maxX - outer.minX, outer.maxY - outer.minY) <= pillar) {
        if (signedArea(loop) < 0) continue; // the inside of a small shape's outline
        const sharp = refine(outer);
        const w = sharp.maxX - sharp.minX, h = sharp.maxY - sharp.minY;
        if (w && h && Math.max(w, h) / Math.min(w, h) <= 3) box = sharp;
      }
    } else box = pillarBox(loop, pillar);
    if (box) {
      // The inside of a pillar's outline, or a speck too small for any wall (as before crosses).
      if (signedArea(loop) < 0 || Math.max(box.maxX - box.minX, box.maxY - box.minY) < minLength) continue;
      if (Math.max(box.maxX - box.minX, box.maxY - box.minY) > crossMax) {
        // Bigger than a grid square: a closed outline of its shape, three walls or more (its crisp
        // edges' hull in the details pass, else its own outline), every side kept so it's sealed.
        let shape = simplifyLoop(box.hull ?? loop, Math.max(1, detail));
        if (shape.length < 3) {
          const { minX, minY, maxX, maxY } = box;
          shape = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
        }
        for (let i = 0; i < shape.length; i++) {
          const a = shape[i], b = shape[(i + 1) % shape.length];
          segments.push([a[0], a[1], b[0], b[1]]);
        }
        continue;
      }
      // An X across its box, `crossSize` percent of it.
      const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
      const k = Math.min(100, Math.max(10, crossSize)) / 200;
      const hx = (box.maxX - box.minX) * k, hy = (box.maxY - box.minY) * k;
      segments.push([cx - hx, cy - hy, cx + hx, cy + hy], [cx - hx, cy + hy, cx + hx, cy - hy]);
      continue;
    }
    const points = simplifyLoop(loop, detail);
    if (points.length < 2) continue;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < minLength || onBorder(a, b)) continue;
      segments.push([a[0], a[1], b[0], b[1]]);
    }
  }
  return segments;
}

/** The raw mask for the mode: edges, edges between different areas, or one colour. */
function modeMask(image, o) {
  return o.mode === "color" ? colorMask(image, o.color, o.range) : o.mode === "contrast" ? contrastMask(image, o) : edgeMask(image, o);
}

/**
 * The mask with only its pieces no bigger than `size` pixels either way (`small` true), or only
 * the bigger ones (`small` false).
 */
export function bySize(mask, width, height, size, small) {
  const { labels, groups } = components(mask, width, height);
  const fits = groups.map(g => Math.max(g.maxX - g.minX, g.maxY - g.minY) + 1 <= size);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i] && fits[labels[i]] === small) out[i] = 1;
  return out;
}

/**
 * The mask of what counts as wall, from the options. With `details` on this is the rooms pass:
 * pieces no bigger than `detailSize` are left to `detailMask`.
 */
export function wallMask(image, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const { width, height } = image;
  let mask = removeText(modeMask(image, o), width, height, o.text);
  mask = closeGaps(mask, width, height, o.close);
  mask = removeSmall(mask, width, height, o.minArea);
  return o.details ? bySize(mask, width, height, o.detailSize, false) : mask;
}

/**
 * Pixels clearly darker than the floor around them (its average over `radius` pixels), with lines
 * one or two pixels thin (grid lines, hatching) opened away and what's left filled in: pillars,
 * statues and furniture, which are drawn as solid shapes and shadows, whatever colour the walls are.
 */
export function darkMask(image, { sensitivity = DEFAULTS.sensitivity, radius = 20 } = {}) {
  const { width, height } = image;
  const gray = grayscale(image);
  const around = blur(gray, width, height, Math.max(2, Math.round(radius)));
  const threshold = 20 + (100 - sensitivity) * 0.4;
  let mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) if (around[i] - gray[i] > threshold) mask[i] = 1;
  mask = dilate(erode(mask, width, height, 1), width, height, 1);
  return closeGaps(mask, width, height, 2);
}

/**
 * The details pass: `darkMask` (at `detailContrast`), whatever the rooms pass reads, since a pillar or statue is rarely
 * the walls' colour. It keeps only pieces no bigger than `detailSize` (pillars, statues, short
 * walls, furniture) and at least `detailMin` pixels in area, without lettering, and away from the
 * rooms pass's walls (`rooms`, its mask).
 */
export function detailMask(image, rooms, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const { width, height } = image;
  let mask = darkMask(image, { sensitivity: o.detailContrast, radius: o.detailSize / 2 });
  mask = bySize(mask, width, height, o.detailSize, true);
  mask = removeSmall(removeText(mask, width, height, o.text), width, height, o.detailMin);
  const near = dilate(rooms, width, height, Math.max(2, o.close + 1));
  for (let i = 0; i < mask.length; i++) if (near[i]) mask[i] = 0;
  return mask;
}

/** Wall segments in image pixels; see `detectAll` for the details pass too. */
export function detectWalls(image, options = {}) {
  return detectAll(image, { ...options, details: false }).walls;
}

/**
 * Both passes: `walls` along rooms and halls, and with `details` on, `details`: the small
 * things inside them, traced finely, with pillars as crosses.
 */
export function detectAll(image, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const { width, height } = image;
  const rooms = wallMask(image, o);
  const common = { width, height, margin: o.margin, avoid: o.avoid ?? [] };
  const walls = loopSegments(traceOutlines(rooms, width, height), { ...common, minLength: o.minLength, detail: o.detail, pillar: o.details ? 0 : o.pillar, crossSize: o.crossSize, crossMax: o.crossMax });
  if (!o.details) return { walls, details: [] };
  const fine = detailMask(image, rooms, o);
  const strength = edgeStrength(grayscale(image), width, height);
  const details = loopSegments(traceOutlines(fine, width, height), { ...common, minLength: Math.max(1, o.minLength / 3), detail: Math.max(0.5, o.detail / 2), pillar: o.detailSize, crossSize: o.crossSize, crossMax: o.crossMax, refine: box => sharpBox(strength, width, height, box) });
  return { walls, details };
}

/** Circles round found lights that walls should skip: the bright core and its glow. */
export function lightCircles(lights) {
  return lights.map(light => ({ x: light.x, y: light.y, r: light.radius * 2.5 + 4 }));
}

const hex = n => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");

/**
 * Lights: spots brighter than `brightness` (0..100) between `lightMin` and `lightMax` pixels in area,
 * merged when closer than `merge` pixels. Each is `{x, y, radius, color}` in image pixels.
 */
export function detectLights(image, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const { width, height } = image;
  const gray = grayscale(image);
  const limit = (Math.min(100, Math.max(0, o.brightness)) / 100) * 255;
  let mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = gray[i] >= limit ? 1 : 0;
  mask = closeGaps(mask, width, height, 1);
  const colourful = g => {
    const top = Math.max(g.r, g.g, g.b);
    return top > 0 && (top - Math.min(g.r, g.g, g.b)) / top >= o.saturation / 100;
  };
  const spots = components(mask, width, height, image).groups.filter(g => g.area >= o.lightMin && g.area <= o.lightMax && colourful(g));
  const merge = o.merge ?? 20;
  const lights = [];
  for (const spot of spots.sort((a, b) => b.area - a.area)) {
    const near = lights.find(light => Math.hypot(light.x - spot.x, light.y - spot.y) < merge);
    if (near) {
      const area = near.area + spot.area;
      near.x = (near.x * near.area + spot.x * spot.area) / area;
      near.y = (near.y * near.area + spot.y * spot.area) / area;
      near.area = area;
      continue;
    }
    lights.push({ x: spot.x, y: spot.y, area: spot.area, color: `#${hex(spot.r)}${hex(spot.g)}${hex(spot.b)}` });
  }
  return lights.map(({ x, y, area, color }) => ({ x, y, radius: Math.sqrt(area / Math.PI), color }));
}

/**
 * Where the image sits on the scene: `frame` is `{x, y, width, height}` of the scene's background in
 * canvas pixels, `image` the detection image's size.
 */
export function toScene([x, y], frame, image) {
  return [Math.round(frame.x + (x / image.width) * frame.width), Math.round(frame.y + (y / image.height) * frame.height)];
}

/** Wall document data for the segments: normal walls, flagged so a later run can replace them. */
export function wallData(segments, frame, image, flag) {
  return segments.map(([x1, y1, x2, y2]) => {
    const a = toScene([x1, y1], frame, image);
    const b = toScene([x2, y2], frame, image);
    return { c: [...a, ...b], flags: flag };
  }).filter(({ c }) => c[0] !== c[2] || c[1] !== c[3]);
}

/**
 * Ambient light data: bright light for `bright` and dim for `dim` grid squares, in the scene's
 * distance units, a gentle torch flicker and the spot's own colour.
 */
export function lightData(lights, frame, image, { distance = 5, bright = 2, dim = 4, flag } = {}) {
  return lights.map(light => {
    const [x, y] = toScene([light.x, light.y], frame, image);
    return {
      x, y,
      config: { bright: bright * distance, dim: dim * distance, color: light.color, alpha: 0.4, animation: { type: "torch", speed: 2, intensity: 2 } },
      flags: flag
    };
  });
}
