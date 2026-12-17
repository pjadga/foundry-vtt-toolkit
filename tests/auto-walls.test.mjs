import test from "node:test";
import assert from "node:assert/strict";
import {
  fitSize, colorMask, edgeMask, contrastMask, removeText, closeGaps, removeSmall, components, traceOutlines, simplify, simplifyLoop,
  loopSegments, pillarBox, detectWalls, detectAll, detectLights, lightCircles, scaled, toScene, wallData, lightData, edgeThreshold, edgeFactor
} from "../module/scripts/walls/detect.mjs";

/** A test image filled with `bg`, painted by `paint(x, y)` returning a colour or null. */
function image(width, height, paint, bg = [200, 190, 170]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y) ?? bg;
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

// A square room: a dark wall 4 px thick from 20 to 80, a door gap on the right, on a light floor.
const room = image(100, 100, (x, y) => {
  const inRing = x >= 20 && x < 80 && y >= 20 && y < 80 && !(x >= 24 && x < 76 && y >= 24 && y < 76);
  const door = x >= 76 && y >= 45 && y < 55;
  return inRing && !door ? [20, 20, 20] : null;
});

test("fitSize shrinks the longer side to the limit and never enlarges", () => {
  assert.deepEqual(fitSize(4096, 2048, 1024), { width: 1024, height: 512 });
  assert.deepEqual(fitSize(500, 300, 1024), { width: 500, height: 300 });
});

test("colorMask picks the wall colour within the range", () => {
  const mask = colorMask(room, [0, 0, 0], 15);
  assert.equal(mask[21 * 100 + 21], 1);
  assert.equal(mask[50 * 100 + 50], 0);
  assert.equal(mask[50 * 100 + 78], 0, "the door gap is floor");
});

test("edgeMask finds the wall's edges and not the flat floor", () => {
  const mask = edgeMask(room, { sensitivity: 50, smoothing: 1 });
  assert.equal(mask[50 * 100 + 50], 0);
  assert.equal(mask[5 * 100 + 5], 0);
  assert.ok(mask[50 * 100 + 20] || mask[50 * 100 + 19], "the wall's outer edge");
  assert.ok(edgeThreshold(100) < edgeThreshold(0));
});

test("closeGaps joins a one-pixel break and removeSmall drops specks", () => {
  const mask = new Uint8Array(20 * 5);
  for (let x = 2; x < 18; x++) if (x !== 9) mask[2 * 20 + x] = 1;
  assert.equal(components(mask, 20, 5).groups.length, 2);
  assert.equal(components(closeGaps(mask, 20, 5, 1), 20, 5).groups.length, 1);
  const specks = new Uint8Array(10 * 10);
  specks[11] = 1;
  for (let i = 50; i < 58; i++) specks[i] = 1;
  const kept = removeSmall(specks, 10, 10, 3);
  assert.equal(kept[11], 0);
  assert.equal(kept[52], 1);
});

test("traceOutlines finds the outer edge and the hole of a ring", () => {
  const mask = new Uint8Array(10 * 10);
  for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) if (x < 3 || x > 6 || y < 3 || y > 6) mask[y * 10 + x] = 1;
  const loops = traceOutlines(mask, 10, 10);
  assert.equal(loops.length, 2);
  const corners = loops.map(loop => simplifyLoop(loop, 0.5).length).sort();
  assert.deepEqual(corners, [4, 4]);
});

test("simplify keeps the corners of a staircase within the tolerance", () => {
  const line = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3]];
  assert.deepEqual(simplify(line, 0.5), [[0, 0], [4, 0], [4, 3]]);
});

test("loopSegments drops short pieces and the image's own border", () => {
  const frame = [[0, 0], [100, 0], [100, 100], [0, 100]];
  assert.deepEqual(loopSegments([frame], { width: 100, height: 100 }), []);
  const box = [[10, 10], [50, 10], [50, 12], [10, 12]];
  assert.deepEqual(loopSegments([box], { width: 100, height: 100, minLength: 5, detail: 0.5 }), [[10, 10, 50, 10], [50, 12, 10, 12]]);
});

test("detectWalls traces the room by colour, leaving the door open", () => {
  const segments = detectWalls(room, { mode: "color", color: [0, 0, 0], range: 15, close: 0, minArea: 20 });
  assert.ok(segments.length >= 8 && segments.length <= 16, `${segments.length} segments`);
  // No wall crosses the doorway at x 76–80, y 46–54.
  const crossesDoor = segments.some(([x1, y1, x2, y2]) => Math.min(x1, x2) >= 75 && Math.max(x1, x2) <= 81 && Math.min(y1, y2) < 50 && Math.max(y1, y2) > 50);
  assert.ok(!crossesDoor);
  // Long straight walls, not a staircase of pixels.
  assert.ok(segments.some(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) >= 50));
});

test("detectWalls by edges finds the same room", () => {
  const segments = detectWalls(room, { mode: "edges", sensitivity: 50, smoothing: 1 });
  assert.ok(segments.length >= 4, `${segments.length} segments`);
  assert.ok(segments.every(s => s.every(v => v >= 10 && v <= 90)), "nothing out on the plain floor");
});

test("detectLights finds a small bright spot and ignores a big bright area", () => {
  const map = image(120, 80, (x, y) => {
    if (Math.hypot(x - 30, y - 40) < 3) return [255, 230, 160]; // a torch
    if (Math.hypot(x - 34, y - 40) < 2) return [255, 240, 200]; // its glow, merged into it
    if (x > 80) return [250, 250, 250]; // a big white area
    return [60, 55, 50];
  });
  const lights = detectLights(map, { brightness: 85, lightMin: 4, lightMax: 400 });
  assert.equal(lights.length, 1);
  assert.ok(Math.abs(lights[0].x - 31) < 2 && Math.abs(lights[0].y - 40.5) < 1.5);
  assert.match(lights[0].color, /^#ff[0-9a-f]{4}$/);
});

test("walls skip a torch's glow against a wall and run straight past it", () => {
  // A dark wall across the map at y 40–44, with a torch touching its lower face at (60, 49).
  const map = image(120, 90, (x, y) => {
    const d = Math.hypot(x - 60, y - 49);
    if (d < 2.5) return [255, 240, 190];
    if (d < 5) return [250, 200, 110];
    if (y >= 40 && y < 45 && x >= 10 && x < 110) return [25, 22, 20];
    return null;
  });
  const lights = detectLights(map, { lightMin: 2 });
  assert.equal(lights.length, 1);
  const plain = detectWalls(map, { mode: "edges", smoothing: 0, minArea: 10, text: 0 });
  const skipped = detectWalls(map, { mode: "edges", smoothing: 0, minArea: 10, text: 0, avoid: lightCircles(lights) });
  const nearTorch = segs => segs.filter(([x1, y1, x2, y2]) => [[x1, y1], [x2, y2]].some(([x, y]) => Math.hypot(x - 60, y - 49) < 7 && y > 46));
  assert.ok(nearTorch(plain).length > 0, "without avoiding, the glow is walled round");
  assert.equal(nearTorch(skipped).length, 0);
  // The wall's lower face still spans the torch.
  assert.ok(skipped.some(([x1, y1, x2, y2]) => Math.min(x1, x2) < 50 && Math.max(x1, x2) > 70 && Math.abs(y1 - y2) < 3), JSON.stringify(skipped));
});

test("contrastMask keeps a room's edge and drops grid lines and text inside it", () => {
  // A light room on dark rock, with dark grid lines and a row of text-like marks on its floor.
  const map = image(200, 150, (x, y) => {
    const inRoom = x >= 40 && x < 160 && y >= 30 && y < 120;
    if (!inRoom) return [70, 70, 66];
    if (x % 14 === 0 || y % 14 === 0) return [60, 55, 50];
    if (x > 80 && x < 100 && y > 60 && y < 66 && x % 3 === 0) return [30, 25, 25];
    return [180, 175, 160];
  });
  const inside = mask => {
    let n = 0;
    for (let y = 36; y < 114; y++) for (let x = 46; x < 154; x++) n += mask[y * 200 + x];
    return n;
  };
  const edges = edgeMask(map, { smoothing: 0 });
  const sides = contrastMask(map, { smoothing: 0, contrast: 12, reach: 4 });
  assert.ok(inside(edges) > 1000, `plain edges keep the grid: ${inside(edges)}`);
  assert.ok(inside(sides) < 60, `two-sided edges drop it: ${inside(sides)}`);
  // The room's own edge is still found.
  assert.ok(sides[75 * 200 + 40] || sides[75 * 200 + 39] || sides[75 * 200 + 41]);
});

test("a free-standing pillar becomes an X of two walls", () => {
  // A round dark pillar (radius 5 at 50, 40) on a light floor.
  const map = image(100, 80, (x, y) => (Math.hypot(x - 50, y - 40) <= 5 ? [20, 20, 20] : null));
  const byColour = { mode: "color", color: [0, 0, 0], range: 15, close: 0, minArea: 10, minLength: 2, detail: 0.5 };
  const outline = detectWalls(map, { ...byColour, pillar: 0 });
  const cross = detectWalls(map, { ...byColour, pillar: 14 });
  assert.ok(outline.length >= 6, `${outline.length} walls round it`);
  assert.equal(cross.length, 2);
  // An X: both diagonals cross at the pillar's centre and span most of it.
  for (const [x1, y1, x2, y2] of cross) {
    assert.ok(Math.abs((x1 + x2) / 2 - 50.5) <= 1 && Math.abs((y1 + y2) / 2 - 40.5) <= 1);
    assert.ok(Math.abs(x2 - x1) >= 6 && Math.abs(y2 - y1) >= 6 && Math.abs(Math.abs(x2 - x1) - Math.abs(y2 - y1)) < 1);
  }
  assert.ok(Math.sign(cross[0][3] - cross[0][1]) !== Math.sign(cross[1][3] - cross[1][1]), "one each way");
  // Traced by its edges it is a ring: still one cross, the hole inside it dropped.
  assert.equal(detectWalls(map, { mode: "edges", smoothing: 0, minArea: 10, minLength: 2, pillar: 18, crossMax: 20 }).length, 2);
  // Too big to be a pillar: outlined as usual.
  assert.ok(detectWalls(map, { ...byColour, pillar: 6 }).length >= 6);
  assert.equal(pillarBox([[0, 0], [30, 0], [30, 2], [0, 2]], 40), null, "a thin stub isn't a pillar");
});

test("removeText drops lettering and keeps walls and lone pillars", () => {
  const w = 120, h = 80;
  const mask = new Uint8Array(w * h);
  const fill = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[y * w + x] = 1; };
  fill(5, 5, 114, 7); // a wall
  for (let i = 0; i < 4; i++) fill(20 + i * 8, 30, 25 + i * 8, 37); // a word: 6×8 letters, 2 px apart
  fill(90, 40, 97, 47); // a lone pillar
  fill(60, 60, 67, 67); fill(80, 60, 87, 67); // pillars in a row, 12 px apart
  const out = removeText(mask, w, h, 10);
  const at = (x, y) => out[y * w + x];
  assert.equal(at(50, 6), 1, "wall kept");
  for (let i = 0; i < 4; i++) assert.equal(at(22 + i * 8, 33), 0, `letter ${i} dropped`);
  assert.equal(at(93, 43), 1, "lone pillar kept");
  assert.equal(at(63, 63) && at(83, 63), 1, "spaced pillars kept");
  assert.equal(removeText(mask, w, h, 0), mask, "0 turns it off");
});

test("two passes: rooms first, then the small things inside them", () => {
  // A room with a thick dark wall, two round pillars and a short wall stub inside.
  const map = image(200, 150, (x, y) => {
    const inner = x >= 30 && x < 170 && y >= 25 && y < 125;
    const outer = x >= 22 && x < 178 && y >= 17 && y < 133;
    if (outer && !inner) return [20, 20, 20];
    if (Math.hypot(x - 70, y - 60) <= 5 || Math.hypot(x - 130, y - 60) <= 5) return [20, 20, 20];
    if (x >= 95 && x < 115 && y >= 95 && y < 99) return [20, 20, 20];
    return null;
  });
  const o = { mode: "color", color: [0, 0, 0], range: 15, close: 1, minArea: 60, minLength: 4, detail: 1, pillar: 14, text: 0, detailSize: 30, detailMin: 8 };
  const one = detectAll(map, { ...o, details: false });
  const two = detectAll(map, { ...o, details: true });
  assert.equal(one.details.length, 0);
  // Rooms pass: only the room's two outlines, no small things.
  assert.ok(two.walls.length >= 8 && two.walls.length <= 10, JSON.stringify(two.walls));
  assert.ok(two.walls.every(([x1, y1, x2, y2]) => [x1, x2].some(x => x <= 31 || x >= 169) || [y1, y2].some(y => y <= 26 || y >= 124)));
  // Details pass: a cross per pillar and the stub's outline.
  const cross = (cx, cy) => two.details.filter(([x1, y1, x2, y2]) => Math.abs((x1 + x2) / 2 - cx) < 2 && Math.abs((y1 + y2) / 2 - cy) < 2);
  assert.equal(cross(70.5, 60.5).length, 2);
  assert.equal(cross(130.5, 60.5).length, 2);
  assert.ok(two.details.some(([x1, y1, x2, y2]) => Math.abs(y1 - y2) < 1 && Math.min(x1, x2) <= 96 && Math.max(x1, x2) >= 114), "the stub is walled");
  assert.equal(detectWalls(map, { ...o, details: true }).length, one.walls.length, "detectWalls is the one-pass result");
});

test("a pillar's X sits on the pillar, not on its soft shadow", () => {
  // A dark pillar (radius 5 at 60, 50) with a soft shadow fading out to the lower right.
  const map = image(140, 110, (x, y) => {
    if (Math.hypot(x - 60, y - 50) <= 5) return [30, 30, 30];
    const d = Math.hypot(x - 66, y - 56);
    if (d <= 10) { const v = 120 + d * 6; return [v, v, v]; }
    return null;
  });
  const { details } = detectAll(map, { mode: "edges", details: true, detailContrast: 65, detailSize: 40, detailMin: 8, minArea: 500, pillar: 40, crossSize: 100, text: 0, minLength: 2 });
  assert.equal(details.length, 2, JSON.stringify(details));
  for (const [x1, y1, x2, y2] of details) {
    assert.ok(Math.abs((x1 + x2) / 2 - 60.5) <= 1.5 && Math.abs((y1 + y2) / 2 - 50.5) <= 1.5, JSON.stringify(details));
  }
});

test("a pillar bigger than a grid square gets a closed outline, not an X", () => {
  // A 20×30 square pillar, shaded: only its right and bottom sides are dark, its face mid grey.
  const map = image(140, 110, (x, y) => {
    if (x < 50 || x >= 70 || y < 30 || y >= 60) return null;
    return x >= 66 || y >= 56 ? [25, 25, 25] : [95, 95, 95];
  });
  const o = { mode: "edges", details: true, detailContrast: 65, detailSize: 40, detailMin: 8, minArea: 2000, crossMax: 12, text: 0, minLength: 2, detail: 1 };
  const { details } = detectAll(map, o);
  assert.ok(details.length >= 3 && details.length <= 6, JSON.stringify(details));
  // Closed: every corner is shared by two walls, and it spans the whole pillar.
  const ends = details.flatMap(([x1, y1, x2, y2]) => [`${x1},${y1}`, `${x2},${y2}`]);
  assert.ok(ends.every(e => ends.filter(f => f === e).length === 2), "closed");
  const xs = details.flatMap(s => [s[0], s[2]]), ys = details.flatMap(s => [s[1], s[3]]);
  assert.ok(Math.min(...xs) <= 51 && Math.max(...xs) >= 69 && Math.min(...ys) <= 31 && Math.max(...ys) >= 59, JSON.stringify(details));
  // Up to a grid square it is an X.
  assert.equal(detectAll(map, { ...o, crossMax: 40 }).details.length, 2);
});

test("detectLights ignores white spots such as labels", () => {
  const map = image(80, 60, (x, y) => {
    if (Math.hypot(x - 20, y - 30) < 3) return [255, 225, 150]; // a torch
    if (Math.hypot(x - 60, y - 30) < 3) return [250, 250, 250]; // a white label
    return [60, 55, 50];
  });
  const lights = detectLights(map, { brightness: 80, lightMin: 2 });
  assert.equal(lights.length, 1);
  assert.ok(Math.abs(lights[0].x - 20.5) < 1.5);
  assert.equal(detectLights(map, { brightness: 80, lightMin: 2, saturation: 0 }).length, 2);
});

test("scaled keeps the pixel settings the same part of the map at any resolution", () => {
  const o = scaled({ close: 2, minArea: 80, detail: 2, minLength: 6, lightMin: 2, sensitivity: 50 }, { width: 2048, height: 1400 });
  assert.deepEqual([o.close, o.minArea, o.detail, o.minLength, o.lightMin, o.sensitivity], [4, 320, 4, 12, 8, 50]);
  assert.equal(scaled({ minArea: 80 }, { width: 1024, height: 700 }).minArea, 80);
});

test("toScene, wallData and lightData place things on the scene's background", () => {
  const frame = { x: 500, y: 250, width: 2000, height: 1000 };
  const size = { width: 1000, height: 500 };
  assert.deepEqual(toScene([500, 250], frame, size), [1500, 750]);
  const flag = { "foundry-vtt-toolkit": { autoWalls: true } };
  assert.deepEqual(wallData([[0, 0, 10, 0], [5, 5, 5.1, 5.1]], frame, size, flag), [{ c: [500, 250, 520, 250], flags: flag }]);
  const [light] = lightData([{ x: 100, y: 100, radius: 3, color: "#ffcc88" }], frame, size, { distance: 5, flag });
  assert.deepEqual([light.x, light.y, light.config.bright, light.config.dim, light.config.color], [700, 450, 10, 20, "#ffcc88"]);
  assert.equal(light.flags, flag);
});

test("thin wall lines give walls at Fine detail as well as at Normal", () => {
  // A plan of rooms with thin dark walls on light floor, read at the Normal and Fine sizes: the
  // lines are 3 pixels at Normal and 6 at Fine, as when one map is read at either size.
  const plan = size => {
    // A 4 × 2 block of rooms inside a margin, like one floor of a plan.
    const width = size, height = Math.round(size * 0.7), cell = Math.round(size / 8), m = cell;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const lw = Math.round(size / 680);
        const inside = x >= m && x < m + 4 * cell + lw && y >= m && y < m + 2 * cell + lw;
        const line = inside && ((x - m) % cell < lw || (y - m) % cell < lw);
        const v = line ? 40 : 200;
        data.set([v, v, v, 255], (y * width + x) * 4);
      }
    }
    return { width, height, data };
  };
  for (const size of [2048, 4096]) {
    const image = plan(size);
    const { walls } = detectAll(image, scaled({ mode: "edges" }, image));
    assert.ok(walls.length >= 8, `${size}: ${walls.length} walls`);
  }
  assert.equal(edgeFactor(1, 2), 1, "Normal is unchanged");
  assert.ok(Math.abs(edgeFactor(1, 4) - 5 / 9) < 1e-9);
  assert.equal(edgeFactor(1, 1), 1, "never raised");
});
