import { zoomAt } from "../images/prompts.mjs";
import { DEFAULTS, RESOLUTIONS, fitSize, scaled, detectAll, detectLights, lightCircles, wallData, lightData } from "./detect.mjs";
import { detectGrid, classifySquares, floodSquares, floorWalls, applyFixes, pillarCandidates, pillarsOnFloor, gridFit } from "./floor.mjs";

/**
 * Auto walls: finds walls and lights in the viewed scene's background image (see detect.mjs), shows
 * them over the map with a few sliders, and creates them on Apply. Everything it creates is flagged,
 * so running it again replaces its own walls and lights and Remove takes them away; walls and lights
 * the GM drew are never touched.
 */

const MODULE_ID = "foundry-vtt-toolkit";
const FLAG = "autoWalls";
const escape = s => foundry.utils.escapeHTML(String(s ?? ""));
const t = (key, data) => (data ? game.i18n.format(`FVTK.AutoWalls.${key}`, data) : game.i18n.localize(`FVTK.AutoWalls.${key}`));

/** Most walls one run may create: past this the settings are tracing the map's texture. */
const MAX_WALLS = 20000;
/** Past this many walls a warning says Foundry may slow down (a whole dungeon complex can need it). */
const MANY_WALLS = 6000;
const MAX_LIGHTS = 80;

/** The scene's background image, decoded. */
async function loadImage(src) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  return img;
}

/** The image scaled to fit `max` on its longer side, as `{width, height, data}`. */
function sample(img, max) {
  const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, max);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/** Where the background image sits, in canvas pixels. */
function backgroundFrame(scene) {
  // v13 draws the background at the scene's corner, and that corner already has the background
  // offset taken off (the padding corner less the offset): don't add it again.
  const d = scene.dimensions;
  return {
    x: d.sceneX,
    y: d.sceneY,
    width: d.sceneWidth,
    height: d.sceneHeight
  };
}

const flagged = collection => collection.filter(doc => doc.getFlag(MODULE_ID, FLAG)).map(doc => doc.id);

/** Delete the walls and lights an earlier run made on the scene. */
async function removeOwn(scene) {
  const walls = flagged(scene.walls);
  const lights = flagged(scene.lights);
  if (walls.length) await scene.deleteEmbeddedDocuments("Wall", walls);
  if (lights.length) await scene.deleteEmbeddedDocuments("AmbientLight", lights);
  return { walls: walls.length, lights: lights.length };
}

const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, "0")).join("")}`;

class AutoWalls extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "fvtk-auto-walls",
    classes: ["fvtk", "fvtk-auto-walls"],
    window: { title: "FVTK.AutoWalls.Title", icon: "fa-solid fa-dungeon", resizable: true },
    position: { width: 980, height: 680 },
    actions: {
      apply: AutoWalls.#onApply,
      remove: AutoWalls.#onRemove
    }
  };

  constructor(scene, source) {
    super();
    this.scene = scene;
    this.source = source;
    this.settings = { ...DEFAULTS, ...(scene.getFlag(MODULE_ID, "autoWallsOptions") ?? {}) };
    if (!RESOLUTIONS.includes(Number(this.settings.resolution))) this.settings.resolution = DEFAULTS.resolution;
    this.image = sample(source, Number(this.settings.resolution));
    this.walls = [];
    this.picks = [];
    this.fixes = new Map();
    this.lights = [];
    this.timer = null;
  }

  get title() {
    return `${t("Title")}: ${this.scene.name}`;
  }

  async _renderHTML() {
    const o = this.settings;
    const own = { walls: flagged(this.scene.walls).length, lights: flagged(this.scene.lights).length };
    const slider = (name, min, max, step = 1) => `<label class="fvtk-aw-row" data-tooltip="${escape(t(`${name}Hint`))}">
        <span>${t(name)}</span><input type="range" name="${name.toLowerCase()}" min="${min}" max="${max}" step="${step}" value="${o[name[0].toLowerCase() + name.slice(1)]}">
        <output>${o[name[0].toLowerCase() + name.slice(1)]}</output></label>`;
    return `<div class="fvtk-aw-body">
      <div class="fvtk-aw-stage"><canvas class="fvtk-aw-map"></canvas><canvas class="fvtk-aw-lines"></canvas></div>
      <form class="fvtk-aw-controls">
        <p class="hint">${t("Hint")}</p>
        <label class="fvtk-aw-row" data-tooltip="${escape(t("ResolutionHint"))}"><span>${t("Resolution")}</span><select name="resolution">
          ${RESOLUTIONS.map((size, i) => `<option value="${size}" ${Number(o.resolution) === size ? "selected" : ""}>${t(["ResFast", "ResNormal", "ResFine"][i], { size })}</option>`).join("")}</select></label>
        <fieldset><legend>${t("Walls")}</legend>
          <label class="fvtk-aw-row"><span>${t("Mode")}</span><select name="mode">
            <option value="edges" ${o.mode === "edges" ? "selected" : ""}>${t("ModeEdges")}</option>
            <option value="contrast" ${o.mode === "contrast" ? "selected" : ""}>${t("ModeContrast")}</option>
            <option value="color" ${o.mode === "color" ? "selected" : ""}>${t("ModeColor")}</option>
            <option value="grid" ${o.mode === "grid" ? "selected" : ""}>${t("ModeGrid")}</option></select></label>
          <div class="fvtk-aw-grid" ${o.mode === "grid" ? "" : "hidden"}>
            <p class="hint">${t("GridHint")}</p>
            ${slider("SquareSize", 0, 120, 0.5)}${slider("FloorSensitivity", 0, 100)}
            <div class="fvtk-aw-buttons">
              <button type="button" class="fvtk-aw-clear"><i class="fa-solid fa-expand"></i> ${t("ClearRooms")}</button>
              <button type="button" class="fvtk-aw-unfix" data-tooltip="${escape(t("ClearFixesHint"))}"><i class="fa-solid fa-eraser"></i> ${t("ClearFixes")}</button>
              <button type="button" class="fvtk-aw-align" data-tooltip="${escape(t("AlignHint"))}"><i class="fa-solid fa-border-all"></i> ${t("Align")}</button></div></div>
          <div class="fvtk-aw-edges" ${o.mode === "edges" || o.mode === "contrast" ? "" : "hidden"}>${slider("Sensitivity", 0, 100)}${slider("Smoothing", 0, 4)}</div>
          <div class="fvtk-aw-contrast" ${o.mode === "contrast" ? "" : "hidden"}>${slider("Contrast", 1, 50)}${slider("Reach", 1, 12)}</div>
          <div class="fvtk-aw-color" ${o.mode === "color" ? "" : "hidden"}>
            <label class="fvtk-aw-row" data-tooltip="${escape(t("ColorHint"))}"><span>${t("Color")}</span><input type="color" name="color" value="${rgbToHex(o.color)}"></label>
            ${slider("Range", 1, 60)}</div>
          <div class="fvtk-aw-trace" ${o.mode === "grid" ? "hidden" : ""}>${slider("Close", 0, 6)}${slider("MinArea", 0, 1000, 10)}${slider("Detail", 0.5, 8, 0.5)}${slider("MinLength", 2, 40)}${slider("Text", 0, 30)}</div>
        </fieldset>
        <fieldset class="fvtk-aw-details" ${o.mode === "grid" ? "hidden" : ""}><legend><label data-tooltip="${escape(t("DetailsHint"))}"><input type="checkbox" name="details" ${o.details ? "checked" : ""}> ${t("Details")}</label></legend>
          ${slider("DetailContrast", 0, 100)}${slider("DetailSize", 10, 120, 5)}${slider("DetailMin", 2, 80)}${slider("Pillar", 0, 40)}${this.#gridCell() ? "" : slider("CrossMax", 4, 40)}${slider("CrossSize", 20, 100, 5)}
        </fieldset>
        <fieldset><legend><label><input type="checkbox" name="lights" ${o.lights ? "checked" : ""}> ${t("Lights")}</label></legend>
          ${slider("Brightness", 60, 100)}
        </fieldset>
        <p class="fvtk-aw-count"></p>
        <footer>
          <button type="button" data-action="remove" ${own.walls || own.lights ? "" : "disabled"}><i class="fa-solid fa-trash"></i> ${t("Remove", own)}</button>
          <button type="button" data-action="apply"><i class="fa-solid fa-check"></i> ${t("Apply")}</button>
        </footer>
      </form></div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const form = this.element.querySelector("form");
    form.addEventListener("input", event => this.#changed(event));
    form.addEventListener("submit", event => event.preventDefault());
    const canvas = this.element.querySelector(".fvtk-aw-map");
    canvas.width = this.image.width;
    canvas.height = this.image.height;
    this.#drawMap(canvas);
    this.#zoomable(canvas);
    // In colour mode a click on the map picks the wall colour there (not the end of a drag).
    // In Floor squares mode a click picks the room under it (shift-click adds one), so only the
    // picked rooms are walled.
    canvas.addEventListener("click", event => {
      if (this.dragged) return;
      const box = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - box.left) / box.width) * this.image.width);
      const y = Math.floor(((event.clientY - box.top) / box.height) * this.image.height);
      if (this.settings.mode === "grid") {
        const s = this.squares;
        if (!s) return;
        const pick = { c: Math.floor((x - s.x) / s.sizeX), r: Math.floor((y - s.y) / s.sizeY) };
        this.picks = event.shiftKey ? [...this.picks, pick] : [pick];
        return this.#detect();
      }
      if (this.settings.mode !== "color") return;
      const p = (y * this.image.width + x) * 4;
      this.settings.color = [this.image.data[p], this.image.data[p + 1], this.image.data[p + 2]];
      form.elements.color.value = rgbToHex(this.settings.color);
      this.#detect();
    });
    this.element.querySelector(".fvtk-aw-clear")?.addEventListener("click", () => {
      this.picks = [];
      this.#detect();
    });
    this.element.querySelector(".fvtk-aw-unfix")?.addEventListener("click", () => {
      this.fixes = new Map();
      this.#detect();
    });
    this.element.querySelector(".fvtk-aw-align")?.addEventListener("click", () => this.#alignGrid());
    this.#detect();
  }

  /**
   * Zoom and pan for the preview: the wheel zooms round the pointer, dragging moves the map and a
   * double-click fits it again. The view survives a re-render; the lines are redrawn thinner as you
   * zoom in, so they stay readable over the walls.
   */
  #zoomable(canvas) {
    const stage = canvas.parentElement;
    const help = document.createElement("div");
    help.className = "fvtk-aw-help";
    help.textContent = t("ZoomHelp");
    stage.append(help);
    const show = () => {
      canvas.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.scale})`;
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.#draw());
    };
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = stage;
      if (!w || !h) return;
      const scale = Math.min(w / this.image.width, h / this.image.height);
      this.view = { scale, x: (w - this.image.width * scale) / 2, y: (h - this.image.height * scale) / 2, zoomed: false };
      show();
    };
    if (this.view?.zoomed) show();
    else requestAnimationFrame(fit);
    new ResizeObserver(() => (this.view?.zoomed ? this.#draw() : fit())).observe(stage);
    const point = event => {
      const box = stage.getBoundingClientRect();
      return [event.clientX - box.left, event.clientY - box.top];
    };
    stage.addEventListener("wheel", event => {
      event.preventDefault();
      if (!this.view) return;
      const [px, py] = point(event);
      this.view = { ...zoomAt(this.view, px, py, event.deltaY < 0), zoomed: true };
      show();
    }, { passive: false });
    let drag = null;
    // Floor squares: ctrl-click flips a square between floor and not; ctrl-drag paints that value.
    let paint = null;
    stage.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !this.view) return;
      if ((event.ctrlKey || event.metaKey) && this.settings.mode === "grid" && this.squares) {
        const square = this.#squareAt(event);
        if (!square) return;
        paint = this.base?.[square.i] ? 0 : 1;
        this.dragged = true; // not a click: no room is picked
        this.#fix(square, paint);
        stage.setPointerCapture(event.pointerId);
        return;
      }
      drag = { px: event.clientX, py: event.clientY, x: this.view.x, y: this.view.y };
      this.dragged = false;
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointermove", event => {
      if (paint !== null) return this.#fix(this.#squareAt(event), paint);
      if (!drag) return;
      const dx = event.clientX - drag.px, dy = event.clientY - drag.py;
      if (!this.dragged && Math.hypot(dx, dy) < 4) return;
      this.dragged = true;
      stage.style.cursor = "grabbing";
      this.view = { ...this.view, x: drag.x + dx, y: drag.y + dy, zoomed: true };
      show();
    });
    const end = () => {
      drag = null;
      paint = null;
      stage.style.cursor = "";
      // The click that ends a drag comes after pointerup: forget the drag once it has passed.
      setTimeout(() => (this.dragged = false), 0);
    };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    stage.addEventListener("dblclick", fit);
  }


  /**
   * The map's grid in image pixels, found from its lines (near Square size when that is set, in
   * the map's own pixels), cached until the image or the size changes; then its floor squares.
   */
  #squares() {
    const natural = this.image.width / this.source.naturalWidth;
    const want = Number(this.settings.squareSize) * natural;
    const key = `${this.image.width}:${want}`;
    if (this.gridKey !== key) {
      this.gridKey = key;
      this.grid = detectGrid(this.image, want ? { min: Math.max(3, want - 0.4), max: want + 0.4 } : { min: 4, max: 120 * natural + 4 });
      this.classKey = null;
    }
    if (!this.grid) return null;
    const classKey = `${key}:${this.settings.floorSensitivity}`;
    if (this.classKey !== classKey) {
      this.classKey = classKey;
      this.classified = classifySquares(this.image, this.grid, { sensitivity: this.settings.floorSensitivity });
      this.candidates = null;
      this.#loadFixes(this.classified);
    }
    return this.classified;
  }

  /** What identifies the map's grid for saved fixes: its squares, counted, and their size on the map. */
  #gridSignature(s) {
    return `${s.cols}x${s.rows}:${(s.sizeX * this.source.naturalWidth / this.image.width).toFixed(2)}`;
  }

  /** The GM's square fixes saved with the scene, if they were made on this same grid. */
  #loadFixes(s) {
    if (this.fixesFor === this.#gridSignature(s)) return;
    this.fixesFor = this.#gridSignature(s);
    const saved = this.scene.getFlag(MODULE_ID, "autoWallsFixes");
    this.fixes = new Map(saved?.grid === this.fixesFor ? saved.fixes : []);
  }

  /** The square under a pointer event, as `{c, r, i}`, or null off the grid. */
  #squareAt(event) {
    const s = this.squares;
    if (!s) return null;
    const box = this.element.querySelector(".fvtk-aw-map").getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * this.image.width;
    const y = ((event.clientY - box.top) / box.height) * this.image.height;
    const c = Math.floor((x - s.x) / s.sizeX), r = Math.floor((y - s.y) / s.sizeY);
    return c >= 0 && r >= 0 && c < s.cols && r < s.rows ? { c, r, i: r * s.cols + c } : null;
  }

  /** Marks a square floor (1) or not (0), and redraws on the next frame. */
  #fix(square, value) {
    if (!square || this.base?.[square.i] === value) return;
    this.fixes.set(square.i, value);
    if (this.base) this.base[square.i] = value;
    cancelAnimationFrame(this.fixFrame);
    this.fixFrame = requestAnimationFrame(() => this.#detect());
  }

  /**
   * Fits the scene to the map's grid: the scene is resized so a map square is one Foundry square
   * (100 px, square grid) and the background shifted so the lines meet. Walls this tool made are
   * removed first, since they'd no longer sit on the map.
   */
  async #alignGrid() {
    if (!this.grid) return ui.notifications.warn(t("NoGrid"));
    const natural = this.source.naturalWidth / this.image.width;
    const measure = {
      square: this.grid.size * natural, lineX: this.grid.x * natural, lineY: this.grid.y * natural,
      imageWidth: this.source.naturalWidth, imageHeight: this.source.naturalHeight, size: 100
    };
    const fit = gridFit(measure);
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("Align") },
      content: `<p>${t("AlignConfirm", { square: (this.grid.size * natural).toFixed(2), width: fit.width, height: fit.height })}</p>`
    });
    if (!ok) return;
    await removeOwn(this.scene);
    await this.scene.update({ width: fit.width, height: fit.height, grid: { type: CONST.GRID_TYPES.SQUARE, size: fit.size }, background: { fit: "fill" } });
    // Foundry's grid starts at the canvas corner, and the background is drawn at the padding corner
    // less its offset: line the map up from there.
    const { sceneX, sceneY } = this.scene.dimensions;
    const lined = gridFit({ ...measure, padX: sceneX + this.scene.background.offsetX, padY: sceneY + this.scene.background.offsetY });
    await this.scene.update({ background: { offsetX: lined.offsetX, offsetY: lined.offsetY } });
    ui.notifications.info(t("Aligned", { scene: this.scene.name, size: fit.size }));
    this.render();
  }

  /** One grid square in image pixels, or 0 on a gridless scene. */
  #gridCell() {
    const grid = this.scene.grid;
    if (!grid?.type) return 0;
    return (grid.size * this.image.width) / backgroundFrame(this.scene).width;
  }

  #changed(event) {
    const input = event.target;
    const keys = { minarea: "minArea", minlength: "minLength", detailsize: "detailSize", detailmin: "detailMin", detailcontrast: "detailContrast", crosssize: "crossSize", crossmax: "crossMax", squaresize: "squareSize", floorsensitivity: "floorSensitivity" };
    const key = keys[input.name] ?? input.name;
    if (input.type === "checkbox") this.settings[key] = input.checked;
    else if (input.type === "color") this.settings[key] = hexToRgb(input.value);
    else if (input.type === "range") {
      this.settings[key] = Number(input.value);
      input.nextElementSibling.value = input.value;
    } else this.settings[key] = input.value;
    if (key === "resolution") {
      // A new size: sample the image again and start the view afresh.
      this.settings.resolution = Number(input.value);
      this.image = sample(this.source, this.settings.resolution);
      this.view = null;
      return this.render();
    }
    if (key === "mode") {
      const show = (selector, on) => (this.element.querySelector(selector).hidden = !on);
      show(".fvtk-aw-edges", input.value === "edges" || input.value === "contrast");
      show(".fvtk-aw-contrast", input.value === "contrast");
      show(".fvtk-aw-color", input.value === "color");
      show(".fvtk-aw-grid", input.value === "grid");
      show(".fvtk-aw-trace", input.value !== "grid");
      show(".fvtk-aw-details", input.value !== "grid");
    }
    if (key === "squareSize") this.picks = [];
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.#detect(), 200);
  }

  #detect() {
    const started = performance.now();
    // Lights first: walls skip their glow, or a torch by a wall gets walled round.
    const options = scaled(this.settings, this.image);
    // On a gridded scene a pillar up to about one square gets an X, bigger ones an outline.
    const cell = this.#gridCell();
    if (cell) options.crossMax = cell * 1.25;
    // Kept between runs with the same light settings, so fixing squares redraws quickly.
    const lightKey = [this.image.width, this.settings.lights, this.settings.brightness, this.settings.lightMin, this.settings.lightMax, this.settings.saturation].join(":");
    if (this.lightKey !== lightKey) {
      this.lightKey = lightKey;
      this.lights = this.settings.lights ? detectLights(this.image, options) : [];
    }
    let gridNote = "";
    if (this.settings.mode === "grid") {
      this.squares = this.#squares();
      this.details = [];
      this.floor = null;
      if (this.squares) {
        const s = this.squares;
        // The floor read from the map, with the GM's fixes, then only the picked rooms if any.
        this.base = applyFixes(s.floor, this.fixes);
        const picked = this.picks.filter(p => p.c >= 0 && p.r >= 0 && p.c < s.cols && p.r < s.rows);
        this.floor = picked.length ? picked.reduce((all, p) => {
          const room = floodSquares(this.base, s.cols, s.rows, p, s);
          for (let i = 0; i < all.length; i++) all[i] |= room[i];
          return all;
        }, new Uint8Array(s.floor.length)) : this.base;
        this.rooms = floorWalls(s, this.floor);
        // Small pillars standing on the floor get an X each (blue, like the details pass); the
        // search for them is slow, so it's kept until the grid or the contrast changes.
        const candidateKey = `${this.classKey}:${this.settings.detailContrast}`;
        if (!this.candidates || this.candidateKey !== candidateKey) {
          this.candidateKey = candidateKey;
          this.candidates = pillarCandidates(this.image, s, { sensitivity: this.settings.detailContrast });
        }
        this.details = pillarsOnFloor(this.candidates, s, this.floor, { crossSize: this.settings.crossSize });
        gridNote = ` ${t("GridFound", { size: (s.sizeX * this.source.naturalWidth / this.image.width).toFixed(1), rooms: picked.length, fixes: this.fixes.size })}`;
      } else {
        this.rooms = [];
        gridNote = ` ${t("NoGrid")}`;
      }
    } else {
      const found = detectAll(this.image, { ...options, avoid: lightCircles(this.lights) });
      this.rooms = found.walls;
      this.details = found.details;
      this.floor = null;
    }
    this.walls = [...this.rooms, ...this.details];
    this.#draw();
    const count = this.element.querySelector(".fvtk-aw-count");
    const tooMany = this.walls.length > MAX_WALLS;
    const many = !tooMany && this.walls.length > MANY_WALLS;
    const note = tooMany ? ` ${t("TooMany", { max: MAX_WALLS })}` : many ? ` ${t("ManyWalls")}` : "";
    const small = this.details.length ? ` ${t("FoundDetails", { details: this.details.length })}` : "";
    count.textContent = `${t("Found", { walls: this.walls.length, lights: this.lights.length, ms: Math.round(performance.now() - started) })}${small}${gridNote}${note}`;
    count.classList.toggle("fvtk-aw-warn", tooMany || many);
    this.element.querySelector('[data-action="apply"]').disabled = tooMany || !(this.walls.length || this.lights.length);
  }

  /** The map itself, a little darkened so the lines stand out. */
  #drawMap(canvas) {
    const ctx = canvas.getContext("2d");
    ctx.putImageData(this.image, 0, 0);
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  /**
   * Walls and lights on their own canvas the size of the view, drawn at screen resolution through
   * the zoom, so they stay sharp and about 2 pixels wide however far you zoom in.
   */
  #draw() {
    const lines = this.element?.querySelector(".fvtk-aw-lines");
    if (!lines || !this.view) return;
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = lines.parentElement;
    if (lines.width !== Math.round(w * dpr) || lines.height !== Math.round(h * dpr)) {
      lines.width = Math.round(w * dpr);
      lines.height = Math.round(h * dpr);
    }
    const ctx = lines.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lines.width, lines.height);
    const { x, y, scale: s } = this.view;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * x, dpr * y);
    // Image pixels per screen pixel.
    const scale = 1 / s;
    ctx.lineWidth = 2 * scale;
    // Floor squares mode: the floor (or the picked rooms) lightly tinted, so the mask can be checked.
    if (this.settings.mode === "grid" && this.squares && this.floor) {
      const s = this.squares;
      ctx.fillStyle = "rgba(50, 210, 255, 0.18)";
      for (let r = 0; r < s.rows; r++) {
        for (let c = 0; c < s.cols; c++) if (this.floor[r * s.cols + c]) ctx.fillRect(s.x + c * s.sizeX, s.y + r * s.sizeY, s.sizeX, s.sizeY);
      }
    }
    // Rooms and halls in red, the details pass in blue.
    for (const [segments, colour] of [[this.rooms ?? [], "#ff3b30"], [this.details ?? [], "#32d2ff"]]) {
      ctx.strokeStyle = colour;
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segments) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
    ctx.fillStyle = "#ffd60a";
    const dot = 3 * scale;
    for (const [px, py] of this.walls.flatMap(([x1, y1, x2, y2]) => [[x1, y1], [x2, y2]])) ctx.fillRect(px - dot / 2, py - dot / 2, dot, dot);
    ctx.strokeStyle = "#ffd60a";
    ctx.lineWidth = 1.5 * scale;
    for (const light of this.lights) {
      ctx.beginPath();
      ctx.arc(light.x, light.y, Math.max(4 * scale, light.radius + 3 * scale), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  static async #onApply() {
    const scene = this.scene;
    const frame = backgroundFrame(scene);
    const flag = { [MODULE_ID]: { [FLAG]: true } };
    const walls = wallData(this.walls, frame, this.image, flag);
    const lights = lightData(this.lights.slice(0, MAX_LIGHTS), frame, this.image, { distance: scene.grid.distance, flag });
    const button = this.element.querySelector('[data-action="apply"]');
    button.disabled = true;
    try {
      await removeOwn(scene);
      if (walls.length) await scene.createEmbeddedDocuments("Wall", walls);
      if (lights.length) await scene.createEmbeddedDocuments("AmbientLight", lights);
      await scene.setFlag(MODULE_ID, "autoWallsOptions", this.settings);
      // The square fixes are kept with the grid they were made on, so a different grid ignores them.
      if (this.fixesFor) await scene.setFlag(MODULE_ID, "autoWallsFixes", { grid: this.fixesFor, fixes: [...this.fixes] });
      ui.notifications.info(t("Applied", { walls: walls.length, lights: lights.length, scene: scene.name }));
      this.close();
    } catch (err) {
      console.error(`${MODULE_ID} | Auto walls failed`, err);
      ui.notifications.error(t("Failed", { message: err.message }));
      button.disabled = false;
    }
  }

  static async #onRemove() {
    const removed = await removeOwn(this.scene);
    ui.notifications.info(t("Removed", { ...removed, scene: this.scene.name }));
    this.render();
  }
}

/** Open Auto walls for a scene (the one being viewed by default). GM only. */
export async function openAutoWalls(scene = canvas?.scene) {
  if (!game.user.isGM) return;
  if (!scene) return ui.notifications.warn(t("NoScene"));
  const src = scene.background?.src;
  if (!src) return ui.notifications.warn(t("NoImage", { scene: scene.name }));
  let image;
  try {
    image = await loadImage(src);
  } catch (err) {
    console.error(`${MODULE_ID} | Auto walls could not read ${src}`, err);
    return ui.notifications.error(t("LoadFailed", { src }));
  }
  foundry.applications.instances.get("fvtk-auto-walls")?.close();
  return new AutoWalls(scene, image).render({ force: true });
}

/** An Auto walls button among the wall tools, for the scene being viewed. */
export function setupAutoWalls() {
  Hooks.on("getSceneControlButtons", controls => {
    const walls = controls.walls;
    if (!game.user.isGM || !walls?.tools) return;
    walls.tools.fvtkAutoWalls = {
      name: "fvtkAutoWalls",
      title: "FVTK.AutoWalls.Button",
      icon: "fa-solid fa-wand-magic-sparkles",
      order: Object.keys(walls.tools).length + 1,
      button: true,
      onChange: () => openAutoWalls()
    };
  });
}
