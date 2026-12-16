import { DEFAULTS, WORK_SIZE, fitSize, detectWalls, detectLights, wallData, lightData } from "./detect.mjs";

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

/** Most walls one run may create: past this the settings are picking up the map's texture. */
const MAX_WALLS = 4000;
const MAX_LIGHTS = 80;

/** The scene's background image, scaled to the detection size, as `{width, height, data}`. */
async function loadImage(src) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, WORK_SIZE);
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

  constructor(scene, image) {
    super();
    this.scene = scene;
    this.image = image;
    this.settings = { ...DEFAULTS, ...(scene.getFlag(MODULE_ID, "autoWallsOptions") ?? {}) };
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
      <div class="fvtk-aw-stage"><canvas></canvas></div>
      <form class="fvtk-aw-controls">
        <p class="hint">${t("Hint")}</p>
        <fieldset><legend>${t("Walls")}</legend>
          <label class="fvtk-aw-row"><span>${t("Mode")}</span><select name="mode">
            <option value="edges" ${o.mode === "edges" ? "selected" : ""}>${t("ModeEdges")}</option>
            <option value="color" ${o.mode === "color" ? "selected" : ""}>${t("ModeColor")}</option></select></label>
          <div class="fvtk-aw-edges" ${o.mode === "edges" ? "" : "hidden"}>${slider("Sensitivity", 0, 100)}${slider("Smoothing", 0, 4)}</div>
          <div class="fvtk-aw-color" ${o.mode === "color" ? "" : "hidden"}>
            <label class="fvtk-aw-row" data-tooltip="${escape(t("ColorHint"))}"><span>${t("Color")}</span><input type="color" name="color" value="${rgbToHex(o.color)}"></label>
            ${slider("Range", 1, 60)}</div>
          ${slider("Close", 0, 6)}${slider("MinArea", 0, 1000, 10)}${slider("Detail", 0.5, 8, 0.5)}${slider("MinLength", 2, 40)}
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
    const canvas = this.element.querySelector("canvas");
    canvas.width = this.image.width;
    canvas.height = this.image.height;
    // In colour mode a click on the map picks the wall colour there.
    canvas.addEventListener("click", event => {
      if (this.settings.mode !== "color") return;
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

  #changed(event) {
    const input = event.target;
    const keys = { minarea: "minArea", minlength: "minLength" };
    const key = keys[input.name] ?? input.name;
    if (input.type === "checkbox") this.settings[key] = input.checked;
    else if (input.type === "color") this.settings[key] = hexToRgb(input.value);
    else if (input.type === "range") {
      this.settings[key] = Number(input.value);
      input.nextElementSibling.value = input.value;
    } else this.settings[key] = input.value;
    if (key === "mode") {
      this.element.querySelector(".fvtk-aw-edges").hidden = input.value !== "edges";
      this.element.querySelector(".fvtk-aw-color").hidden = input.value !== "color";
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.#detect(), 200);
  }

  #detect() {
    const started = performance.now();
    this.walls = detectWalls(this.image, this.settings);
    this.lights = this.settings.lights ? detectLights(this.image, this.settings) : [];
    this.#draw();
    const count = this.element.querySelector(".fvtk-aw-count");
    const tooMany = this.walls.length > MAX_WALLS;
    count.textContent = `${t("Found", { walls: this.walls.length, lights: this.lights.length, ms: Math.round(performance.now() - started) })}${tooMany ? ` ${t("TooMany", { max: MAX_WALLS })}` : ""}`;
    count.classList.toggle("fvtk-aw-warn", tooMany);
    this.element.querySelector('[data-action="apply"]').disabled = tooMany || !(this.walls.length || this.lights.length);
  }

  #draw() {
    const canvas = this.element.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    ctx.putImageData(this.image, 0, 0);
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = canvas.width / Math.max(1, canvas.getBoundingClientRect().width || canvas.width);
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.strokeStyle = "#ff3b30";
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of this.walls) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.fillStyle = "#ffd60a";
    for (const [x, y] of this.walls.flatMap(([x1, y1, x2, y2]) => [[x1, y1], [x2, y2]])) ctx.fillRect(x - 1, y - 1, 2, 2);
    ctx.strokeStyle = "#ffd60a";
    ctx.lineWidth = Math.max(1, 1.5 * scale);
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
