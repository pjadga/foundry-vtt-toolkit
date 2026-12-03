/**
 * Name:    Roy's History
 * System:  any
 * Foundry: v12, v13
 * Type:    script
 *
 * Every line the Roy's Declarations macro has written in this browser, newest first, in a window
 * just for you, on two tabs: Starred (the ones you kept) and Lines (all the others), each in its
 * category's colour (filter to one with Category).
 * Each shows its first line (when, the moment and who); click it to open the rest.
 * Search them (every match opens), copy one (with or without the stage direction) to paste into chat
 * again, star the ones worth keeping, or delete them. Starred lines are never trimmed; the rest keep
 * the latest 300. Export saves them all as a text file. Nothing is posted, and nothing shows in
 * Foundry's notifications.
 *
 * The history lives in this browser's localStorage for this Foundry site, like the Gemini key, so
 * another browser or computer has its own.
 *
 * Install in a game you don't host: docs/macros/roy-declarations.md.
 */

const ROY = 'Roy "Slayer" Belmont';
// Shared with Roy's Declarations.
const STORE = "roy-declarations.";
const WINDOW_ID = "roy-history";
// The categories and colours of Roy's Declarations; keep the two in step. Lines saved without one
// count as Unique until Roy's Declarations sorts them.
const CATEGORIES = {
  Attacking: "#e74c3c", Defending: "#3498db", Healing: "#2ecc71", "Health & Mana": "#9b59b6",
  Roleplay: "#f1c40f", Unique: "#1abc9c", Rolls: "#e67e22"
};
const categoryOf = entry => CATEGORIES[entry.category] ? entry.category : "Unique";

// Lines shown at once; search to find older ones.
const SHOWN = 100;

/**
 * A date and time with the month as a word ("3 Dec 2026, 15:50" or "Dec 3, 2026, 3:50 PM", in the
 * browser's own style), so a day-first or month-first browser can't make 03/12 mean the wrong day.
 */
const when = at => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// localStorage can be blocked (private windows, site settings); there is then no history.
const store = {
  get(key) { try { return localStorage.getItem(STORE + key); } catch { return null; } },
  set(key, value) { try { value == null ? localStorage.removeItem(STORE + key) : localStorage.setItem(STORE + key, value); } catch {} },
  json(key, fallback) { try { return JSON.parse(this.get(key)) ?? fallback; } catch { return fallback; } }
};

const history = () => store.json("history", []);
// What he says goes in quotation marks, apart from what he does.
const quoted = say => `"${say}"`;
const withAction = entry => entry.act ? `*${entry.act}* ${quoted(entry.say)}` : quoted(entry.say);

// A ★ Star link on a posted line is a Foundry inline roll, so anyone can click it with nothing
// installed: it posts a small self-only roll whose flavor names the line. Foundry still sends it to
// every browser (others see a "privately rolled" stub), so while Roy's Declarations or Roy's History
// is open, his player's browser reads it and stars the line. Keep this in step with the other macro.
const STAR_CARD = /^★ Roy's line starred \(#(\d+)\)$/;
function starFrom(message) {
  const at = Number(STAR_CARD.exec(message.flavor ?? "")?.[1]);
  if (!at) return null;
  const history = store.json("history", []);
  const entry = history.find(line => line.at === at);
  if (!entry || entry.starred) return null;
  entry.starred = true;
  store.set("history", JSON.stringify(history));
  foundry.applications.instances?.get("roy-history")?.refresh?.();
  return { entry, by: (message.author ?? message.user)?.name ?? "Someone" };
}

/** Change the entry saved at `at` (a line's time is its id), or remove it when `change` returns null. */
function update(at, change) {
  const entries = history().flatMap(entry => entry.at !== at ? [entry] : [change(entry)].filter(Boolean));
  store.set("history", JSON.stringify(entries));
}

/** Every saved line as readable text, newest first, starred ones marked. */
function exportText(entries) {
  const starred = entries.filter(entry => entry.starred).length;
  const lines = [
    `${ROY}: declarations`,
    `Exported ${when(Date.now())} · ${entries.length} line${entries.length === 1 ? "" : "s"}${starred ? ` (${starred} starred)` : ""}`,
    ""
  ];
  for (const entry of entries) {
    lines.push(`${entry.starred ? "★ " : ""}${when(entry.at)} · ${categoryOf(entry)}${entry.label ? ` · ${entry.label}` : ""}`, withAction(entry), "");
  }
  return lines.join("\n");
}

/** Copy text to the clipboard: Foundry's helper where there is one, else the browser's. */
async function copyText(text) {
  if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text);
  else await navigator.clipboard.writeText(text);
}

/**
 * The history window. Every message shows inside it, not in Foundry's notifications. Roy's
 * Declarations calls refresh() when it writes a new line while this is open.
 */
class RoyHistory extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: WINDOW_ID,
    classes: ["roy-history"],
    window: { title: `${ROY}: history`, icon: "fa-solid fa-scroll", resizable: true },
    position: { width: 620, height: 640 },
    // Called with the window as `this`.
    actions: {
      copySay(event, button) { const entry = this.entry(button); this.copy(entry && quoted(entry.say)); },
      copyAct(event, button) { const entry = this.entry(button); this.copy(entry && withAction(entry)); },
      star(event, button) {
        update(Number(button.closest("[data-at]").dataset.at), entry => ({ ...entry, starred: !entry.starred }));
        this.refresh();
      },
      exportAll() { this.exportAll(); },
      showTab(event, button) {
        this.tab = button.dataset.tab;
        store.set("historyTab", this.tab);
        this.refresh();
      },
      toggle(event, head) { this.toggle(head.closest("[data-at]")); },
      remove(event, button) {
        update(Number(button.closest("[data-at]").dataset.at), () => null);
        this.status("Line deleted.");
        this.refresh();
      }
    }
  };

  // Entries opened by hand, kept while the window is open. During a search every match opens;
  // ones closed by hand during that search are in searchClosed until the search changes.
  expanded = new Set();
  searchClosed = new Set();
  lastSearch = "";
  // "starred" or "lines" (every line not starred); remembered in this browser.
  tab = store.get("historyTab") === "starred" ? "starred" : "lines";

  async _renderHTML() {
    return `<style>
        .roy-history .window-content { display: flex; flex-direction: column; gap: 8px; }
        .roy-history .roy-row { display: flex; gap: 6px; align-items: center; }
        .roy-history .roy-row input[type=search] { flex: 1; }
        .roy-history .roy-row > button { flex: 0 0 auto; width: auto; }
        .roy-history .roy-row label { flex: 0 0 auto; display: flex; gap: 4px; align-items: center; white-space: nowrap; }
        .roy-history .roy-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
        .roy-history .roy-entry { padding: 4px 8px; border-radius: 4px; background: rgba(127, 127, 127, 0.12); border-left: 4px solid var(--roy-cat, transparent); }
        .roy-history .roy-row select { flex: 0 0 auto; width: auto; }
        .roy-history .roy-head { display: flex; gap: 6px; align-items: center; margin: 0; cursor: pointer; }
        .roy-history .roy-head-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .roy-history .roy-chevron { flex: 0 0 auto; margin: 0; transition: transform 0.15s; }
        .roy-history .roy-entry.roy-open .roy-chevron { transform: rotate(90deg); }
        .roy-history .roy-entry-body { margin-top: 2px; }
        .roy-history .roy-entry p { margin: 2px 0; user-select: text; }
        .roy-history .roy-entry .roy-say { font-size: 1.05em; }
        .roy-history .roy-entry button { flex: 0 0 auto; width: auto; height: 28px; align-items: center; justify-content: center; }
        /* Icon-only buttons get no text line to size them, so they match the others by hand. */
        .roy-history .roy-entry button[data-action="star"], .roy-history .roy-entry button[data-action="remove"] { width: 36px; padding: 0; }
        /* v12 puts a margin after a button's icon, for the text that would follow it. */
        .roy-history .roy-entry button[data-action="star"] i, .roy-history .roy-entry button[data-action="remove"] i { margin: 0; }
        .roy-history .roy-entry .roy-starred { color: #d4a017; }
        .roy-history .roy-tabs { display: flex; gap: 4px; border-bottom: 1px solid rgba(127, 127, 127, 0.4); }
        .roy-history .roy-tabs button { flex: 1; border-radius: 4px 4px 0 0; opacity: 0.65; }
        .roy-history .roy-tabs button[aria-selected="true"] { opacity: 1; font-weight: bold; border-bottom: 2px solid #d4a017; }
        .roy-history .roy-status { padding: 6px 8px; border-radius: 4px; background: rgba(127, 127, 127, 0.15); }
        .roy-history .roy-status[data-kind="error"] { outline: 1px solid #c0392b; }
        .roy-history [hidden] { display: none !important; }
      </style>
      <nav class="roy-tabs" role="tablist">
        <button type="button" role="tab" data-action="showTab" data-tab="starred"><i class="fa-solid fa-star roy-starred"></i> Starred</button>
        <button type="button" role="tab" data-action="showTab" data-tab="lines"><i class="fa-solid fa-scroll"></i> Lines</button>
      </nav>
      <div class="roy-row">
        <input type="search" name="search" placeholder="Search lines, moments and names">
        <select name="category" title="Show one category">
          <option value="">All categories</option>
          ${Object.keys(CATEGORIES).map(category => `<option value="${esc(category)}">${esc(category)}</option>`).join("")}
        </select>
        <button type="button" data-action="exportAll" title="Save every line as a text file"><i class="fa-solid fa-file-export"></i> Export</button>
      </div>
      <div class="roy-status" role="status" aria-live="polite" hidden></div>
      <p class="hint roy-count"></p>
      <div class="roy-list"></div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    // A ★ Star click on one of his posted lines, by anyone, while this is open.
    this.starHook ??= Hooks.on("createChatMessage", message => {
      const star = starFrom(message);
      if (star) this.status(`★ ${star.by} starred a line.`);
    });
    this.find("[name=search]")?.addEventListener("input", () => this.refresh());
    this.find("[name=category]")?.addEventListener("change", () => this.refresh());
    // The first lines open and close from the keyboard too.
    this.find(".roy-list")?.addEventListener("keydown", event => {
      const head = event.target.closest?.(".roy-head");
      if (head && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); this.toggle(head.closest("[data-at]")); }
    });
    this.refresh();
    this.find("[name=search]")?.focus();
  }

  _onClose(options) {
    super._onClose?.(options);
    if (this.starHook) Hooks.off("createChatMessage", this.starHook);
    this.starHook = null;
  }

  find(selector) {
    return this.element?.querySelector(selector) ?? null;
  }

  entry(button) {
    const at = Number(button.closest("[data-at]")?.dataset.at);
    return history().find(entry => entry.at === at);
  }

  /** Open or close one entry, and remember it for the next redraw. */
  toggle(entryEl) {
    if (!entryEl) return;
    const at = Number(entryEl.dataset.at);
    const open = !entryEl.classList.contains("roy-open");
    if (this.lastSearch) open ? this.searchClosed.delete(at) : this.searchClosed.add(at);
    else open ? this.expanded.add(at) : this.expanded.delete(at);
    entryEl.classList.toggle("roy-open", open);
    entryEl.querySelector(".roy-entry-body").hidden = !open;
    entryEl.querySelector(".roy-head").setAttribute("aria-expanded", String(open));
  }

  /** Redraw the list from what is saved, keeping the search, filter and opened entries. */
  refresh() {
    const list = this.find(".roy-list");
    if (!list) return;
    const search = (this.find("[name=search]")?.value ?? "").trim().toLowerCase();
    if (search !== this.lastSearch) this.searchClosed.clear();
    this.lastSearch = search;
    const words = search.split(/\s+/).filter(Boolean);
    const category = this.find("[name=category]")?.value;
    const all = history();
    // The tab's lines (starred, or all the others), newest first, as saved.
    const starredTab = this.tab === "starred";
    const entries = all.filter(entry => Boolean(entry.starred) === starredTab);
    const starredCount = all.filter(entry => entry.starred).length;
    for (const button of this.element.querySelectorAll(".roy-tabs [data-tab]")) {
      const selected = button.dataset.tab === this.tab;
      button.setAttribute("aria-selected", String(selected));
      const count = button.dataset.tab === "starred" ? starredCount : all.length - starredCount;
      button.lastChild.textContent = ` ${button.dataset.tab === "starred" ? "Starred" : "Lines"} (${count})`;
    }
    const matches = entries.filter(entry => (!category || categoryOf(entry) === category)
      && words.every(word => `${categoryOf(entry)} ${entry.label} ${entry.act} ${entry.say}`.toLowerCase().includes(word)));
    const shown = matches.slice(0, SHOWN);
    this.find(".roy-count").textContent = !all.length
      ? "No lines yet. Lines from Roy's Declarations appear here."
      : !entries.length
        ? (starredTab ? "No starred lines yet. Star a line on the Lines tab to keep it here." : "Every line is starred: they're on the Starred tab.")
        : `${matches.length} of ${entries.length} ${starredTab ? "starred " : ""}lines${matches.length > shown.length ? `, newest ${shown.length} shown: search to find older ones` : ""}.`;
    list.innerHTML = shown.map(entry => {
      const open = search ? !this.searchClosed.has(entry.at) : this.expanded.has(entry.at);
      const head = `${when(entry.at)}${entry.label ? ` · ${entry.label}` : ""}`;
      return `<div class="roy-entry${open ? " roy-open" : ""}" data-at="${entry.at}" style="--roy-cat: ${CATEGORIES[categoryOf(entry)]};">
        <p class="hint roy-head" data-action="toggle" role="button" tabindex="0" aria-expanded="${open}" title="${esc(`${categoryOf(entry)}: ${head}`)}">
          <i class="fa-solid fa-chevron-right roy-chevron"></i>
          ${entry.starred ? '<i class="fa-solid fa-star roy-starred" style="margin: 0;"></i>' : ""}
          <span class="roy-head-text">${esc(head)}</span>
        </p>
        <div class="roy-entry-body"${open ? "" : " hidden"}>
        ${entry.act ? `<p><em>${esc(entry.act)}</em></p>` : ""}
        <p class="roy-say">${esc(quoted(entry.say))}</p>
        <div class="roy-row">
          <button type="button" data-action="copySay"><i class="fa-solid fa-copy"></i> Copy words</button>
          <button type="button" data-action="copyAct"><i class="fa-solid fa-copy"></i> Copy with action</button>
          <button type="button" data-action="star" title="${entry.starred ? "Unstar" : "Star to keep"}"><i class="fa-${entry.starred ? "solid roy-starred" : "regular"} fa-star"></i></button>
          <button type="button" data-action="remove" title="Delete"><i class="fa-solid fa-trash"></i></button>
        </div>
        </div>
      </div>`;
    }).join("");
  }

  /** A message in the window, "error" outlined. */
  status(text, kind = "") {
    const box = this.find(".roy-status");
    if (!box) return;
    box.textContent = text;
    box.dataset.kind = kind;
    box.hidden = !text;
  }

  /** Save every line, whatever the search, to a text file in this browser's downloads. */
  exportAll() {
    const entries = history();
    if (!entries.length) return this.status("No lines to export yet.", "error");
    const name = `roy-declarations-${new Date().toISOString().slice(0, 10)}.txt`;
    const save = foundry.utils.saveDataToFile ?? globalThis.saveDataToFile;
    try {
      save(exportText(entries), "text/plain", name);
      this.status(`Exported ${entries.length} line${entries.length === 1 ? "" : "s"} to ${name}.`);
    } catch (error) {
      this.status(`Couldn't export (${error.message}).`, "error");
    }
  }

  async copy(text) {
    if (!text) return;
    try {
      await copyText(text);
      this.status("Copied. Paste it into chat when you're ready.");
    } catch (error) {
      this.status(`Couldn't copy (${error.message}). Select the text and copy it yourself.`, "error");
    }
  }
}

// One window: clicking the macro again brings it back instead of opening another.
const open = foundry.applications.instances?.get(WINDOW_ID);
if (open?.rendered) {
  open.maximize?.();
  open.bringToFront?.();
} else {
  new RoyHistory().render({ force: true });
}
