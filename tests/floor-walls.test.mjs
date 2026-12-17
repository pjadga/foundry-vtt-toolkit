import test from "node:test";
import assert from "node:assert/strict";
import { findPeriod, detectGrid, classifySquares, tidyFloor, floodSquares, floorWalls, floorPillars, applyFixes, gridFit } from "../module/scripts/walls/floor.mjs";

const S = 10.5, OX = 3, OY = 5;
// Pseudo-random but repeatable texture for the rock.
const noise = (x, y) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;

/**
 * A battle map 30 × 20 squares of 10.5 px: rock everywhere, room A (squares 2–11 × 2–9) with a
 * 2×2 pillar at 6–7 × 5–6, room B (16–25 × 4–13), and a corridor (row 6, squares 12–15) joining them.
 * Floor is light with dark grid lines; rock is mottled with no grid.
 */
function battleMap() {
  const width = Math.ceil(OX + 30 * S + 6), height = Math.ceil(OY + 20 * S + 6);
  const data = new Uint8ClampedArray(width * height * 4);
  const isFloor = (c, r) =>
    (c >= 2 && c <= 11 && r >= 2 && r <= 9 && !(c >= 6 && c <= 7 && r >= 5 && r <= 6)) ||
    (c >= 16 && c <= 25 && r >= 4 && r <= 13) ||
    (r === 6 && c >= 12 && c <= 15);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = Math.floor((x - OX) / S), r = Math.floor((y - OY) / S);
      let v;
      if (isFloor(c, r)) {
        const onLine = Math.abs(((x - OX) % S + S) % S) < 1 || Math.abs(((y - OY) % S + S) % S) < 1;
        v = onLine ? 120 : 190;
      } else v = 70 + noise(x, y) * 60;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { image: { width, height, data }, isFloor };
}

test("findPeriod finds a fractional repeat and skips its multiples", () => {
  const profile = new Float64Array(400);
  for (let t = 4; t < 400; t += 10.5) profile[Math.round(t)] = 100;
  const found = findPeriod(profile, { min: 5, max: 60 });
  assert.ok(Math.abs(found.size - 10.5) < 0.05, `size ${found.size}`);
  assert.ok(Math.abs(found.offset - 4) < 1, `offset ${found.offset}`);
});

test("detectGrid finds a battle map's square size and offset", () => {
  const { image } = battleMap();
  const grid = detectGrid(image);
  assert.ok(Math.abs(grid.size - S) < 0.1, JSON.stringify(grid));
  assert.ok(Math.abs(((grid.x - OX) % S + S + 0.5) % S - 0.5) < 1.2, JSON.stringify(grid));
  assert.ok(Math.abs(((grid.y - OY) % S + S + 0.5) % S - 0.5) < 1.2, JSON.stringify(grid));
});

test("classifySquares marks floor by its grid lines, not rock or pillars", () => {
  const { image, isFloor } = battleMap();
  const squares = classifySquares(image, { size: S, x: OX, y: OY });
  let wrong = 0, checked = 0;
  for (let r = 0; r < squares.rows; r++) {
    for (let c = 0; c < squares.cols; c++) {
      checked++;
      if (squares.floor[r * squares.cols + c] !== (isFloor(c, r) ? 1 : 0)) wrong++;
    }
  }
  assert.ok(wrong <= 4, `${wrong} of ${checked} wrong`);
  assert.equal(squares.floor[5 * squares.cols + 6], 0, "the pillar isn't floor");
  assert.equal(squares.floor[3 * squares.cols + 3], 1, "the room is");
});

test("tidyFloor drops lone squares and fills a square hidden by a label", () => {
  const cols = 5, rows = 5;
  const floor = new Uint8Array(25).fill(0);
  for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) floor[r * cols + c] = 1;
  floor[2 * cols + 2] = 0; // a number written on the middle square
  floor[0 * cols + 4] = 1; // a lone speck
  const out = tidyFloor(floor, cols, rows);
  assert.equal(out[2 * cols + 2], 1);
  assert.equal(out[0 * cols + 4], 0);
});

test("floorWalls outlines rooms and pillars with long straight walls, and floodSquares picks a room", () => {
  const { image } = battleMap();
  const squares = classifySquares(image, { size: S, x: OX, y: OY });
  const walls = floorWalls(squares);
  // Every wall is straight along a grid line, and the pillar is boxed by four walls.
  assert.ok(walls.every(([x1, y1, x2, y2]) => x1 === x2 || y1 === y2));
  const px0 = OX + 6 * S, px1 = OX + 8 * S, py0 = OY + 5 * S, py1 = OY + 7 * S;
  const near = (a, b) => Math.abs(a - b) < 0.01;
  const box = walls.filter(([x1, y1, x2, y2]) => Math.min(x1, x2) >= px0 - 0.01 && Math.max(x1, x2) <= px1 + 0.01 && Math.min(y1, y2) >= py0 - 0.01 && Math.max(y1, y2) <= py1 + 0.01);
  assert.equal(box.length, 4, JSON.stringify(box));
  // Room A's top wall is one wall ten squares long.
  assert.ok(walls.some(([x1, y1, x2, y2]) => near(y1, OY + 2 * S) && near(y2, y1) && near(Math.abs(x2 - x1), 10 * S)));
  // The corridor joins both rooms into one floor area; with the corridor gone, a click picks one room.
  const all = floodSquares(squares.floor, squares.cols, squares.rows, { c: 3, r: 3 });
  assert.equal(all[8 * squares.cols + 20], 1, "the corridor reaches room B");
  const cut = squares.floor.slice();
  for (let c = 12; c <= 15; c++) cut[6 * squares.cols + c] = 0;
  const roomA = floodSquares(cut, squares.cols, squares.rows, { c: 3, r: 3 });
  assert.equal(roomA[8 * squares.cols + 20], 0);
  assert.equal(roomA[9 * squares.cols + 11], 1);
  assert.ok(floorWalls(squares, roomA).length < walls.length);
});

test("gridFit scales the scene so a map square is one Foundry square and lines it up", () => {
  const fit = gridFit({ square: 9.33, lineX: 4.2, lineY: 7.9, imageWidth: 1400, imageHeight: 2000, size: 100 });
  assert.equal(fit.size, 100);
  assert.equal(fit.width, Math.round(1400 * 100 / 9.33));
  assert.equal(fit.height, Math.round(2000 * 100 / 9.33));
  // A map line, moved by the offset from where the scene sits, lands on a multiple of the grid size.
  // Foundry draws the background at the padding corner less the offset.
  const placed = gridFit({ square: 9.33, lineX: 4.2, lineY: 7.9, imageWidth: 1400, imageHeight: 2000, size: 100, padX: 1800, padY: 2500 });
  for (const [line, offset, start] of [[4.2, placed.offsetX, 1800], [7.9, placed.offsetY, 2500], [4.2, fit.offsetX, 0]]) {
    const at = start - offset + line * 100 / 9.33;
    const off = ((at % 100) + 100) % 100;
    assert.ok(Math.min(off, 100 - off) <= 0.5, `${at}`);
  }
});

test("a pillar outlined on the grid lines isn't floor, and a label on floor is", () => {
  // Floor 12 × 10 squares of 10 px with grid lines; a dark 1×1 pillar at (4, 4) inside lined
  // edges; a light square at (8, 5) whose lines are hidden under a label.
  const S2 = 10, width = 121, height = 101;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = Math.floor(x / S2), r = Math.floor(y / S2);
      const onLine = x % S2 === 0 || y % S2 === 0;
      let v = onLine ? 120 : 190;
      if (c === 4 && r === 4 && !onLine) v = 60;
      if (c === 8 && r === 5) v = 170;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const squares = classifySquares({ width, height, data }, { size: S2, x: 0, y: 0 });
  assert.equal(squares.floor[4 * squares.cols + 4], 0, "the pillar");
  assert.equal(squares.floor[5 * squares.cols + 8], 1, "the label");
  assert.equal(squares.floor[2 * squares.cols + 2], 1);
  assert.ok(floorWalls(squares).some(([x1, y1, x2, y2]) => x1 === 40 && x2 === 50 && y1 === 40 && y2 === 40), "walled above the pillar");
});

test("floorPillars puts an X on a small pillar standing on a grid corner", () => {
  // Floor 14 × 12 squares of 10 px; a round dark pillar of radius 4 on the corner at (70, 60).
  const S2 = 10, width = 141, height = 121;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = x % S2 === 0 || y % S2 === 0 ? 120 : 190;
      if (Math.hypot(x - 70, y - 60) <= 4) v = 40;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const image = { width, height, data };
  const squares = classifySquares(image, { size: S2, x: 0, y: 0 });
  const xs = floorPillars(image, squares, squares.floor, { crossSize: 100 });
  assert.equal(xs.length, 2, JSON.stringify(xs));
  for (const [x1, y1, x2, y2] of xs) {
    assert.ok(Math.abs((x1 + x2) / 2 - 70.5) <= 1.5 && Math.abs((y1 + y2) / 2 - 60.5) <= 1.5, JSON.stringify(xs));
    assert.ok(Math.abs(x2 - x1) >= 6);
  }
});

test("a shaded pillar: its face isn't floor, the shadow beside it is", () => {
  // Floor 12 × 10 squares of 10 px. A 2×2 pillar on squares 4–5 × 3–4: mid-grey face, black
  // outline on its edges. Its shadow covers squares 6 × 3–4, with grid lines still drawn through it.
  const S2 = 10, width = 121, height = 101;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onLine = x % S2 === 0 || y % S2 === 0;
      let v = onLine ? 130 : 190;
      const inPillar = x >= 40 && x <= 60 && y >= 30 && y <= 50;
      if (inPillar) v = x === 40 || x === 60 || y === 30 || y === 50 || x === 41 || x === 59 || y === 31 || y === 49 ? 20 : 135;
      else if (x > 60 && x < 70 && y >= 30 && y <= 50) v = onLine ? 95 : 145;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const squares = classifySquares({ width, height, data }, { size: S2, x: 0, y: 0 });
  const f = (c, r) => squares.floor[r * squares.cols + c];
  assert.deepEqual([f(4, 3), f(5, 3), f(4, 4), f(5, 4)], [0, 0, 0, 0], "the face");
  assert.deepEqual([f(6, 3), f(6, 4)], [1, 1], "the shadow");
  assert.equal(f(2, 2), 1);
});

test("applyFixes overrides the floor read from the map, square by square", () => {
  const floor = Uint8Array.from([1, 1, 0, 0]);
  assert.deepEqual([...applyFixes(floor, new Map([[0, 0], [2, 1], [9, 1]]))], [0, 1, 1, 0]);
  assert.equal(applyFixes(floor, new Map()), floor);
  assert.deepEqual([...floor], [1, 1, 0, 0], "the original is left alone");
});

test("detectGrid places the grid by the faint lines on the floor, not thick walls beside them", () => {
  // Squares of 20 px. Faint grid lines (6 darker) at multiples of 20; thick black walls, 5 px wide,
  // on the same spacing but centred 7 px off the grid, in broken runs like a maze.
  const size = 20, width = 401, height = 401;
  const data = new Uint8ClampedArray(width * height * 4);
  const wall = t => t % size >= 5 && t % size < 10;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = x % size === 0 || y % size === 0 ? 118 : 124;
      if ((wall(x) && (Math.floor(y / size) + Math.floor(x / size)) % 3 === 0) || (wall(y) && (Math.floor(x / size) * 2 + Math.floor(y / size)) % 3 === 1)) v = 30;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const grid = detectGrid({ width, height, data }, { min: 8, max: 40 });
  assert.ok(Math.abs(grid.size - size) < 0.3, `size ${grid.size}`);
  const off = t => Math.min(t % size, size - (t % size));
  assert.ok(off(grid.x) <= 1 && off(grid.y) <= 1, `offset ${grid.x}, ${grid.y}`);
});

test("classifySquares reads a faint grid, a few grey levels darker than textured floor", () => {
  // Floor 124 with ±2 noise, grid lines 5 darker every 16 px; a black block of rock in one corner.
  const size = 16, width = 321, height = 241;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 4 - 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = (x % size === 0 || y % size === 0 ? 119 : 124) + noise();
      if (x < 96 && y < 64) v = 40 + noise();
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const squares = classifySquares({ width, height, data }, { size, x: 0, y: 0 });
  let floor = 0, rock = 0;
  for (let r = 0; r < squares.rows; r++) {
    for (let c = 0; c < squares.cols; c++) {
      const f = squares.floor[r * squares.cols + c];
      if (c < 6 && r < 4) rock += f;
      else floor += f;
    }
  }
  assert.equal(rock, 0, "rock isn't floor");
  assert.ok(floor >= squares.cols * squares.rows - 24 - 4, `floor ${floor}`);
});

test("thick wall lines between floor squares become walls, and stop a room pick", () => {
  // Floor 124 with grid lines 5 darker every 16 px, 10 × 6 squares. A thick dark wall (6 px, grey 60)
  // runs down the line at x = 80 (between columns 4 and 5) for rows 0–5, so the left and right
  // halves are separate rooms.
  const size = 16, width = 161, height = 97;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = x % size === 0 || y % size === 0 ? 119 : 124;
      if (x >= 75 && x <= 80) v = 60;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  const squares = classifySquares({ width, height, data }, { size, x: 0, y: 0 });
  assert.ok(squares.floor.every(f => f === 1), "every square is floor");
  const walls = floorWalls(squares);
  assert.ok(walls.some(([x1, y1, x2, y2]) => x1 === 80 && x2 === 80 && y1 === 0 && y2 === 96), "the wall line is a wall");
  const left = floodSquares(squares.floor, squares.cols, squares.rows, { c: 1, r: 1 }, squares);
  assert.equal(left.reduce((a, b) => a + b, 0), 5 * 6, "a pick fills only the left room");
});
