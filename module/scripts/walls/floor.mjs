/**
 * Floor squares: walls from a battle map's grid. The grid's size and offset are found from its
 * repeating lines; each square is floor when grid lines run along its edges (rock, pillars and
 * furniture have none drawn across them); walls run along the boundary between floor and the rest.
 * Pure: no Foundry globals, so it is tested in tests/auto-walls.test.mjs.
 */

import { grayscale, blur, darkMask, components, removeText, sharpBox, edgeStrength } from "./detect.mjs";

/** Pixels darker than their surroundings, summed down each column and along each row. */
function lineProfiles(image) {
  const { width, height } = image;
  const gray = grayscale(image);
  const around = blur(gray, width, height, 2);
  const cols = new Float64Array(width), rows = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = around[y * width + x] - gray[y * width + x];
      if (d > 0) {
        cols[x] += d;
        rows[y] += d;
      }
    }
  }
  return { cols, rows, gray, around };
}

/**
 * Where along one axis (`axis` "x" or "y") the faint grid lines on the floor fall, as a phase in
 * 0..size, or null when none show. Thick walls often run on the same spacing a few pixels off the
 * printed grid, and they dominate the line profiles, so only light pixels (floor) are counted here:
 * the phase where they're most often a little darker than round them is the grid's.
 */
export function floorPhase(gray, around, width, height, size, axis) {
  const sorted = Float32Array.from(around).sort();
  const light = sorted[Math.floor(sorted.length * 0.6)];
  const bins = Math.max(4, Math.round(size * 2));
  const sum = new Float64Array(bins), count = new Float64Array(bins);
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4e6)));
  for (let y = 0; y < height; y += axis === "x" ? step : 1) {
    for (let x = 0; x < width; x += axis === "x" ? 1 : step) {
      const i = y * width + x;
      if (around[i] < light) continue;
      const d = around[i] - gray[i];
      if (d > 40) continue; // a wall's edge, not a grid line
      const t = axis === "x" ? x : y;
      const b = Math.floor((((t % size) + size) % size) / size * bins) % bins;
      sum[b] += d;
      count[b]++;
    }
  }
  const mean = Array.from(sum, (v, b) => (count[b] ? v / count[b] : 0));
  const smooth = mean.map((v, b) => mean[(b + bins - 1) % bins] + 2 * v + mean[(b + 1) % bins]);
  const avg = smooth.reduce((a, b) => a + b, 0) / bins;
  let best = 0;
  for (let b = 1; b < bins; b++) if (smooth[b] > smooth[best]) best = b;
  // A grid line stands out from the floor round it; flat texture gives no clear phase.
  if (!(smooth[best] - avg > 4)) return null;
  return ((best + 0.5) / bins) * size;
}

/** How strongly lines repeat every `p` pixels from `phase` on: the mean at those points less the mean. */
function combScore(profile, p, phase, mean) {
  let sum = 0, n = 0;
  for (let t = phase; t < profile.length - 0.5; t += p) {
    sum += profile[Math.round(t)];
    n++;
  }
  return n >= 3 ? sum / n - mean : -Infinity;
}

/** The best phase for period `p`, and its score. */
function bestPhase(profile, p, mean) {
  let best = { phase: 0, score: -Infinity };
  for (let phase = 0; phase < p; phase += 0.5) {
    const score = combScore(profile, p, phase, mean);
    if (score > best.score) best = { phase, score };
  }
  return best;
}

/**
 * The period and phase of the lines repeating along one axis, between `min` and `max` pixels.
 * A multiple of the period scores as well as the period itself, so the smallest period scoring
 * close to the best wins; the result is then refined finely, since a map's squares are rarely a
 * whole number of pixels.
 */
export function findPeriod(profile, { min = 5, max = 120 } = {}) {
  // Smoothed a little, so a line one pixel wide still lands under a slightly-off comb.
  const smooth = new Float64Array(profile.length);
  for (let i = 0; i < profile.length; i++) smooth[i] = (profile[i - 1] ?? profile[i]) + 2 * profile[i] + (profile[i + 1] ?? profile[i]);
  const mean = smooth.reduce((a, b) => a + b, 0) / smooth.length;
  const scores = [];
  for (let p = min; p <= Math.min(max, profile.length / 3); p += 0.25) scores.push({ p, ...bestPhase(smooth, p, mean) });
  if (!scores.length) return null;
  const top = Math.max(...scores.map(s => s.score));
  if (!(top > 0)) return null;
  const refine = (around, span) => {
    let best = { p: around, ...bestPhase(smooth, around, mean) };
    for (let p = around - span; p <= around + span; p += 0.01) {
      const s = bestPhase(smooth, p, mean);
      if (s.score > best.score) best = { p, ...s };
    }
    return best;
  };
  let best = refine(scores.find(s => s.score === top).p, 0.3);
  // A multiple of the period scores as well as the period (and noise favours fewer, larger steps),
  // so the smallest whole fraction of it that still scores well is the period.
  for (let k = Math.floor(best.p / min); k >= 2; k--) {
    const part = refine(best.p / k, 0.15);
    if (part.p >= min && part.score >= best.score * 0.6) {
      best = part;
      break;
    }
  }
  return { size: best.p, offset: best.phase % best.p, strength: best.score / mean };
}

/**
 * The map's grid: `{size, x, y}` (square size and the image position of a grid line, each axis
 * found on its own and the sizes averaged when they agree), or null when no grid stands out.
 */
export function detectGrid(image, options = {}) {
  const { cols, rows, gray, around } = lineProfiles(image);
  const across = findPeriod(cols, options), down = findPeriod(rows, options);
  if (!across || !down) return null;
  const { width, height } = image;
  // The lines on the floor place the grid; the strongest lines overall may be walls beside it.
  const x = floorPhase(gray, around, width, height, across.size, "x") ?? across.offset;
  const y = floorPhase(gray, around, width, height, down.size, "y") ?? down.offset;
  const close = Math.abs(across.size - down.size) / Math.min(across.size, down.size) < 0.06;
  return { size: close ? (across.size + down.size) / 2 : across.size, sizeX: across.size, sizeY: down.size, x, y };
}

/**
 * Which squares are floor. Along each of a square's four edges the grid line is compared with the
 * pixels a little to either side of it: an edge shows a grid line when along most of it the line is
 * `threshold` grey levels darker than both sides (texture is darker only here and there) but not
 * near black (a wall's or pillar's outline, not the faint grid). A square with grid lines on at least
 * two edges, and about as light inside as typical floor, is floor: a pillar's face has its outline
 * and no grid round it, while the shadow beside a pillar still has grid lines drawn through it.
 * Returns `{cols, rows, floor, x, y, sizeX, sizeY}` with `floor` a Uint8Array, one per square.
 */
export function classifySquares(image, grid, { sensitivity = 50 } = {}) {
  const { width, height } = image;
  const gray = grayscale(image);
  const sizeX = grid.sizeX ?? grid.size, sizeY = grid.sizeY ?? grid.size;
  const x0 = ((grid.x % sizeX) + sizeX) % sizeX, y0 = ((grid.y % sizeY) + sizeY) % sizeY;
  const cols = Math.floor((width - x0) / sizeX), rows = Math.floor((height - y0) / sizeY);
  let threshold = 4 + (100 - sensitivity) * 0.24;
  const share = 0.6;
  const at = (x, y) => gray[Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))];
  const side = Math.max(2, Math.round(Math.min(sizeX, sizeY) * 0.2));
  // How light each square is inside (its middle, away from the lines).
  const inside = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0, n = 0;
      for (let y = y0 + (r + 0.25) * sizeY; y <= y0 + (r + 0.75) * sizeY; y += 1) {
        for (let x = x0 + (c + 0.25) * sizeX; x <= x0 + (c + 0.75) * sizeX; x += 1) {
          sum += at(x, y);
          n++;
        }
      }
      inside[r * cols + c] = n ? sum / n : 0;
    }
  }
  // Floor is usually the lightest part of a battle map: a line darker than light floor by much more
  // than a grid line is is an outline.
  const sorted = [...inside].sort((a, b) => a - b);
  const lightFloor = sorted[Math.floor(sorted.length * 0.75)] ?? 0;
  const outline = lightFloor - 120;
  // A faint grid (a few grey levels) needs a lower bar: halfway between how much darker the lines
  // are and how much darker the floor between them is, on light floor, when that's below the bar.
  const dip = (x, y) => Math.min(at(x - side, y), at(x + side, y)) - Math.min(at(x - 0.5, y), at(x, y), at(x + 0.5, y));
  const onLine = [], between = [];
  const stepY = Math.max(1, Math.floor(height / 400));
  for (let c = 1; c < cols; c++) {
    for (let y = 0; y < height; y += stepY) {
      for (const [list, x] of [[onLine, x0 + c * sizeX], [between, x0 + (c - 0.5) * sizeX]]) {
        if (Math.min(at(x - side, y), at(x + side, y)) >= lightFloor - 50) list.push(dip(x, y));
      }
    }
  }
  if (onLine.length > 50 && between.length > 50) {
    onLine.sort((a, b) => a - b);
    between.sort((a, b) => a - b);
    const lines = onLine[Math.floor(onLine.length * (1 - share))], texture = between[Math.floor(between.length * 0.75)];
    if (lines > texture) threshold = Math.min(threshold, Math.max(1.5, (lines + texture) / 2));
  }
  // The share of an edge whose line is a grid line: `threshold` darker than both sides, not an outline.
  const vertical = (x, ya, yb) => {
    let grid = 0, n = 0;
    for (let y = ya + (yb - ya) * 0.15; y <= yb - (yb - ya) * 0.15; y += 1) {
      const line = Math.min(at(x - 0.5, y), at(x, y), at(x + 0.5, y));
      if (line >= outline && at(x - side, y) - line >= threshold && at(x + side, y) - line >= threshold) grid++;
      n++;
    }
    return n ? grid / n : 0;
  };
  const horizontal = (y, xa, xb) => {
    let grid = 0, n = 0;
    for (let x = xa + (xb - xa) * 0.15; x <= xb - (xb - xa) * 0.15; x += 1) {
      const line = Math.min(at(x, y - 0.5), at(x, y), at(x, y + 0.5));
      if (line >= outline && at(x, y - side) - line >= threshold && at(x, y + side) - line >= threshold) grid++;
      n++;
    }
    return n ? grid / n : 0;
  };
  // Edge scores, shared by neighbouring squares: vEdge[r][c] is the line at the left of square c.
  const vEdge = Array.from({ length: rows }, (_, r) => Array.from({ length: cols + 1 }, (_, c) => vertical(x0 + c * sizeX, y0 + r * sizeY, y0 + (r + 1) * sizeY)));
  const hEdge = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols }, (_, c) => horizontal(y0 + r * sizeY, x0 + c * sizeX, x0 + (c + 1) * sizeX)));
  const lined = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lines = [vEdge[r][c], vEdge[r][c + 1], hEdge[r][c], hEdge[r + 1][c]].filter(s => s >= share).length;
      if (lines >= 2) lined[r * cols + c] = 1;
    }
  }
  // And about as light inside as the typical lined square.
  const light = [...inside.filter((_, i) => lined[i])].sort((a, b) => a - b);
  const typical = light.length ? light[Math.floor(light.length / 2)] : 0;
  const darkest = typical - (25 + sensitivity * 0.5);
  const floor = new Uint8Array(cols * rows), fillable = new Uint8Array(cols * rows);
  for (let i = 0; i < floor.length; i++) {
    fillable[i] = inside[i] >= darkest ? 1 : 0;
    if (lined[i] && fillable[i]) floor[i] = 1;
  }
  // Walls drawn as thick dark lines between squares (a maze on a grid) leave floor on both sides:
  // an edge with a dark band across most of it, near the grid line, is a wall of its own.
  const wallDark = lightFloor - 40;
  const reach = Math.max(2, Math.round(Math.min(sizeX, sizeY) * 0.25));
  const thick = Math.max(3, Math.round(Math.min(sizeX, sizeY) * 0.2));
  const banded = (across, a0, a1, vertical) => {
    let wall = 0, n = 0;
    for (let t = a0 + (a1 - a0) * 0.15; t <= a1 - (a1 - a0) * 0.15; t += 1) {
      let dark = 0;
      for (let k = -reach; k <= reach; k++) if ((vertical ? at(across + k, t) : at(t, across + k)) < wallDark) dark++;
      if (dark >= thick) wall++;
      n++;
    }
    return n ? wall / n >= share : false;
  };
  const wallV = new Uint8Array(rows * (cols + 1)), wallH = new Uint8Array((rows + 1) * cols);
  for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) wallV[r * (cols + 1) + c] = banded(x0 + c * sizeX, y0 + r * sizeY, y0 + (r + 1) * sizeY, true) ? 1 : 0;
  for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) wallH[r * cols + c] = banded(y0 + r * sizeY, x0 + c * sizeX, x0 + (c + 1) * sizeX, false) ? 1 : 0;
  return { cols, rows, floor: tidyFloor(floor, cols, rows, fillable), wallV, wallH, x: x0, y: y0, sizeX, sizeY };
}

/**
 * Tidied floor: a lone square with floor on at most one side is noise (rock that happened to show
 * lines), and a light square (`fillable`, when given) boxed in by floor on all four sides is floor
 * (a number or letter written on it hid its lines). A dark one, a pillar, stays.
 */
export function tidyFloor(floor, cols, rows, fillable = null) {
  const out = floor.slice();
  const f = (c, r) => (c >= 0 && r >= 0 && c < cols && r < rows ? floor[r * cols + c] : 0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const around = f(c - 1, r) + f(c + 1, r) + f(c, r - 1) + f(c, r + 1);
      if (floor[r * cols + c] && around <= 1) out[r * cols + c] = 0;
      if (!floor[r * cols + c] && around === 4 && (!fillable || fillable[r * cols + c])) out[r * cols + c] = 1;
    }
  }
  return out;
}

/** The floor squares joined (side by side) to the square at `start` ({c, r}), as a Uint8Array. */
export function floodSquares(floor, cols, rows, start, { wallV, wallH } = {}) {
  const out = new Uint8Array(floor.length);
  const first = start.r * cols + start.c;
  if (start.c < 0 || start.r < 0 || start.c >= cols || start.r >= rows || !floor[first]) return out;
  const stack = [first];
  out[first] = 1;
  while (stack.length) {
    const i = stack.pop();
    const c = i % cols, r = (i - c) / cols;
    // Neighbours, unless a wall line is drawn between (vertical edge left of a column, horizontal above a row).
    const blocked = [wallV?.[r * (cols + 1) + c], wallV?.[r * (cols + 1) + c + 1], wallH?.[r * cols + c], wallH?.[(r + 1) * cols + c]];
    for (const [k, [nc, nr]] of [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].entries()) {
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || blocked[k]) continue;
      const j = nr * cols + nc;
      if (floor[j] && !out[j]) {
        out[j] = 1;
        stack.push(j);
      }
    }
  }
  return out;
}

/**
 * Walls ([x1, y1, x2, y2] in image pixels) along every edge between a floor square and anything
 * else, the map's edge included, and along edges between floor squares where `classifySquares`
 * found a wall line drawn (`wallV`, `wallH`); edges in a line are joined into one wall.
 */
export function floorWalls(squares, floor = squares.floor) {
  const { cols, rows, x, y, sizeX, sizeY, wallV, wallH } = squares;
  const f = (c, r) => (c >= 0 && r >= 0 && c < cols && r < rows ? floor[r * cols + c] : 0);
  // An edge between two floor squares with a wall line drawn along it is a wall too.
  const lineH = (c, r) => !!wallH?.[r * cols + c] && f(c, r - 1) === 1 && f(c, r) === 1;
  const lineV = (c, r) => !!wallV?.[r * (cols + 1) + c] && f(c - 1, r) === 1 && f(c, r) === 1;
  const walls = [];
  // Horizontal edges: the line above row r.
  for (let r = 0; r <= rows; r++) {
    let start = -1;
    for (let c = 0; c <= cols; c++) {
      const edge = c < cols && (f(c, r - 1) !== f(c, r) || lineH(c, r));
      if (edge && start < 0) start = c;
      if (!edge && start >= 0) {
        walls.push([x + start * sizeX, y + r * sizeY, x + c * sizeX, y + r * sizeY]);
        start = -1;
      }
    }
  }
  // Vertical edges: the line left of column c.
  for (let c = 0; c <= cols; c++) {
    let start = -1;
    for (let r = 0; r <= rows; r++) {
      const edge = r < rows && (f(c - 1, r) !== f(c, r) || lineV(c, r));
      if (edge && start < 0) start = r;
      if (!edge && start >= 0) {
        walls.push([x + c * sizeX, y + start * sizeY, x + c * sizeX, y + r * sizeY]);
        start = -1;
      }
    }
  }
  return walls;
}

/**
 * How to fit a scene to the map's grid so Foundry's squares land on the map's: the map's square,
 * `square` image pixels (in the image's own, natural size), becomes `size` scene pixels, and the
 * background shifts so a map grid line at `lineX`, `lineY` falls on a Foundry grid line. Foundry's
 * lines start at the canvas corner, and v13 draws the background at the padding corner less the
 * offset (`padX`, `padY`: the scene's corner plus its current offset, which depend on the new
 * size), so call once for the size, then again with them.
 * Returns `{width, height, size, offsetX, offsetY}`.
 */
export function gridFit({ square, lineX, lineY, imageWidth, imageHeight, size = 100, padX = 0, padY = 0 }) {
  const k = size / square;
  // The image sits at pad - offset, so the line lands on the grid when offset ≡ pad + line (mod size).
  const shift = (line, start) => {
    const at = (((start + line * k) % size) + size) % size;
    return Math.round(at > size / 2 ? at - size : at);
  };
  return { width: Math.round(imageWidth * k), height: Math.round(imageHeight * k), size, offsetX: shift(lineX, padX), offsetY: shift(lineY, padY) };
}

/**
 * The floor with the GM's fixes: `fixes` maps a square's index (row × cols + column) to 1 (floor)
 * or 0 (not floor), overriding what was read from the map.
 */
export function applyFixes(floor, fixes) {
  if (!fixes?.size) return floor;
  const out = floor.slice();
  for (const [i, value] of fixes) if (i >= 0 && i < out.length) out[i] = value ? 1 : 0;
  return out;
}

/**
 * Candidates for small pillars standing on the floor, such as round ones on the grid's corners,
 * which cover too little of any one square to keep it from being floor: dark shapes between a
 * third of a square and one and a half squares across, each with its middle and the box of its
 * crisp edges. Slow (it reads the whole image), so found once and filtered by `pillarsOnFloor`.
 */
export function pillarCandidates(image, squares, { sensitivity = 65 } = {}) {
  const { width, height } = image;
  const size = Math.max(squares.sizeX, squares.sizeY);
  let mask = darkMask(image, { sensitivity, radius: size * 1.5 });
  mask = removeText(mask, width, height, size * 0.9);
  const { groups } = components(mask, width, height);
  const strength = edgeStrength(grayscale(image), width, height);
  const found = [];
  for (const g of groups) {
    const w = g.maxX - g.minX + 1, h = g.maxY - g.minY + 1;
    if (Math.max(w, h) > size * 1.5 || Math.min(w, h) < size / 3 || Math.max(w, h) / Math.min(w, h) > 2) continue;
    found.push({ x: g.x, y: g.y, box: sharpBox(strength, width, height, { minX: g.minX, minY: g.minY, maxX: g.maxX + 1, maxY: g.maxY + 1 }) });
  }
  return found;
}

/** An X (`crossSize` percent of its box) on each candidate with floor in the squares all round it. */
export function pillarsOnFloor(candidates, squares, floor = squares.floor, { crossSize = 70 } = {}) {
  const { cols, rows, x, y, sizeX, sizeY } = squares;
  const isFloor = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && floor[r * cols + c] === 1;
  const k = Math.min(100, Math.max(10, crossSize)) / 200;
  const walls = [];
  for (const { x: px, y: py, box } of candidates) {
    const c = Math.floor((px - x) / sizeX), r = Math.floor((py - y) / sizeY);
    let around = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) around += isFloor(c + dc, r + dr) ? 1 : 0;
    if (around < 7) continue;
    const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
    const hx = (box.maxX - box.minX) * k, hy = (box.maxY - box.minY) * k;
    walls.push([cx - hx, cy - hy, cx + hx, cy + hy], [cx - hx, cy + hy, cx + hx, cy - hy]);
  }
  return walls;
}

/** Small pillars standing on the floor, each walled with an X; see `pillarCandidates`. */
export function floorPillars(image, squares, floor = squares.floor, { sensitivity = 65, crossSize = 70 } = {}) {
  return pillarsOnFloor(pillarCandidates(image, squares, { sensitivity }), squares, floor, { crossSize });
}
