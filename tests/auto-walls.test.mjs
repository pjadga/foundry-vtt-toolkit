import test from "node:test";
import assert from "node:assert/strict";
import {
  fitSize, colorMask, edgeMask, closeGaps, removeSmall, components, traceOutlines, simplify, simplifyLoop,
  loopSegments, detectWalls, detectLights, toScene, wallData, lightData, edgeThreshold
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
