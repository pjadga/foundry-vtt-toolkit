import { zoomAt } from "../images/prompts.mjs";
import { DEFAULTS, RESOLUTIONS, fitSize, scaled, detectAll, detectLights, lightCircles, wallData, lightData } from "./detect.mjs";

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
  const d = scene.dimensions;
  return {
    x: d.sceneX + (scene.background?.offsetX ?? 0),
    y: d.sceneY + (scene.background?.offsetY ?? 0),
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
            <option value="color" ${o.mode === "color" ? "selected" : ""}>${t("ModeColor")}</option></select></label>
          <div class="fvtk-aw-edges" ${o.mode !== "color" ? "" : "hidden"}>${slider("Sensitivity", 0, 100)}${slider("Smoothing", 0, 4)}</div>
          <div class="fvtk-aw-contrast" ${o.mode === "contrast" ? "" : "hidden"}>${slider("Contrast", 1, 50)}${slider("Reach", 1, 12)}</div>
          <div class="fvtk-aw-color" ${o.mode === "color" ? "" : "hidden"}>
            <label class="fvtk-aw-row" data-tooltip="${escape(t("ColorHint"))}"><span>${t("Color")}</span><input type="color" name="color" value="${rgbToHex(o.color)}"></label>
            ${slider("Range", 1, 60)}</div>
          ${slider("Close", 0, 6)}${slider("MinArea", 0, 1000, 10)}${slider("Detail", 0.5, 8, 0.5)}${slider("MinLength", 2, 40)}${slider("Text", 0, 30)}
        </fieldset>
        <fieldset><legend><label data-tooltip="${escape(t("DetailsHint"))}"><input type="checkbox" name="details" ${o.details ? "checked" : ""}> ${t("Details")}</label></legend>
          ${slider("DetailContrast", 0, 100)}${slider("DetailSize", 10, 120, 5)}${slider("DetailMin", 2, 80)}${slider("Pillar", 0, 40)}${slider("CrossSize", 20, 100, 5)}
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
    canvas.addEventListener("click", event => {
      if (this.settings.mode !== "color" || this.dragged) return;
      const box = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - box.left) / box.width) * this.image.width);
      const y = Math.floor(((event.clientY - box.top) / box.height) * this.image.height);
      const p = (y * this.image.width + x) * 4;
      this.settings.color = [this.image.data[p], this.image.data[p + 1], this.image.data[p + 2]];
      form.elements.color.value = rgbToHex(this.settings.color);
      this.#detect();
    });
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
    stage.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !this.view) return;
      drag = { px: event.clientX, py: event.clientY, x: this.view.x, y: this.view.y };
      this.dragged = false;
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointermove", event => {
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
      stage.style.cursor = "";
      // The click that ends a drag comes after pointerup: forget the drag once it has passed.
      setTimeout(() => (this.dragged = false), 0);
    };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    stage.addEventListener("dblclick", fit);
  }


  #changed(event) {
    const input = event.target;
    const keys = { minarea: "minArea", minlength: "minLength", detailsize: "detailSize", detailmin: "detailMin", detailcontrast: "detailContrast", crosssize: "crossSize" };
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
      this.element.querySelector(".fvtk-aw-edges").hidden = input.value === "color";
      this.element.querySelector(".fvtk-aw-contrast").hidden = input.value !== "contrast";
      this.element.querySelector(".fvtk-aw-color").hidden = input.value !== "color";
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.#detect(), 200);
  }

  #detect() {
    const started = performance.now();
    // Lights first: walls skip their glow, or a torch by a wall gets walled round.
    const options = scaled(this.settings, this.image);
    this.lights = this.settings.lights ? detectLights(this.image, options) : [];
    const found = detectAll(this.image, { ...options, avoid: lightCircles(this.lights) });
    this.rooms = found.walls;
    this.details = found.details;
    this.walls = [...found.walls, ...found.details];
    this.#draw();
    const count = this.element.querySelector(".fvtk-aw-count");
    const tooMany = this.walls.length > MAX_WALLS;
    const many = !tooMany && this.walls.length > MANY_WALLS;
    const note = tooMany ? ` ${t("TooMany", { max: MAX_WALLS })}` : many ? ` ${t("ManyWalls")}` : "";
    const small = this.details.length ? ` ${t("FoundDetails", { details: this.details.length })}` : "";
    count.textContent = `${t("Found", { walls: this.walls.length, lights: this.lights.length, ms: Math.round(performance.now() - started) })}${small}${note}`;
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
