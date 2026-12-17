# Release notes

The module's version is set from the git tag when a release is published.

## Unreleased

### Building a campaign from NotebookLM (new kinds)

- **Rollable tables, card stacks and combat encounters:** new entry types `table`, `cards` and
  `encounter`. A scene names them in `encounter:`, `tables:` and `card_stacks:`; **Build campaign**
  makes rollable tables and card stacks (in the new *NotebookLM Rollable Tables* and *NotebookLM
  Card Stacks* compendiums too), an encounter journal, and a combat encounter on the scene holding
  hidden tokens for its combatants. **Pack campaign** and cleaning a campaign include them.
  Prompt 0 (both kits) has the new types, and **Prompt 7b** asks NotebookLM for what the scenes need.
- Prompt 0's BUILD MODE heading is now OUTPUT: with playtest mode gone, every request gets entries,
  so queries no longer need to say which mode to answer in.
- **Copy prompt** in the *Scene images* window tells ChatGPT to follow each scene's own time of
  day, weather and lighting even when earlier images in the chat looked different.
- `campaign-tools.mjs verify` checks a saved NotebookLM answer for text outside the entries,
  squashed or repeated entries, code fences and unmatched markers.
- **Prompt 0 has no playtest mode** any more: it only builds the campaign (and handles **campaign
  over**). It's about 2,000 characters shorter.

### Scenes

- **Auto walls** (Scenes tab's **Toolkit** menu, and a button among the wall tools) finds the walls
  and lights in the viewed scene's background image and shows them over the map. Sliders tune it:
  find walls by edges or by a wall colour (click a wall to pick it), sensitivity, smoothing, close
  gaps, smallest piece, straightness, shortest wall, and light brightness. **Apply** adds them as
  walls and torch-like lights; running it again replaces only the walls and lights it made, and
  **Remove auto walls** takes them away. Doors aren't found. Based on ThreeHats' Auto-Wall (MIT),
  rewritten in plain JavaScript: nothing is downloaded and nothing leaves the browser.
  - **Detail** (Fast, Normal, Fine) reads big maps finely enough for thin wall lines; the sliders
    mean the same part of the map at any detail.
  - **Edges between different areas** keeps only edges whose two sides look different, so grid
    lines, text and floor patterns drop out.
  - **Ignore text up to:** words, letters and numbers on the map get no walls.
  - **Small details (second pass):** rooms and halls first, then the small dark shapes inside
    them (pillars, statues, short walls, furniture), with **Detail contrast**, **Details up to**
    and **Smallest detail**.
  - **Pillars as crosses:** a pillar of about one grid square gets an X of two walls; a bigger
    one a closed outline of three or more walls. **Cross size** sets how far an X reaches, and
    **X up to** the limit on gridless scenes.
  - **Floor squares (grid maps):** finds the map's printed grid, counts squares showing grid
    lines as floor and walls the floor's edge along the grid. Click a room to wall only that room
    (shift-click adds rooms, **All floor** goes back); ctrl-click or ctrl-drag switches squares
    between floor and not floor, and those fixes are kept with the scene (**Clear fixes** forgets
    them). **Square size** and **Floor sensitivity** tune it; small round pillars get an X. Thick
    wall lines drawn between squares become walls along the grid, and faint grids are read too.
  - **Align scene grid** resizes the scene so a map square is one Foundry square and lines the
    grids up.
  - The preview zooms (scroll), pans (drag) and fits again (double-click).
  - Walls run straight past a torch's glow instead of round it, and white spots such as labels
    aren't lights.

### Settings

- **Gemini**, **YouTube** and **OpenAI** buttons at the top of the toolkit's settings open a dialog
  with that service's key and options, so the settings page is shorter.
- The other settings are grouped under headings, each setting's description is a tooltip on its
  name instead of a paragraph, and the API keys show as dots, with an eye button to show them.
- All the toolkit's settings are GM-only: players no longer see them.
- The model settings (GM Assistant, music search, Gemini image, OpenAI image) are dropdowns listing
  the models your Gemini or OpenAI key can use. *Gemini model* is now called **Music search model**,
  which is what it's for. Each model shows a rough strength in brackets (Low, Medium, High, Extra,
  Max), read from its name.

### Macros

- **Roy's Declarations** stops repeating move names: it avoids every move in Roy's last 120 lines
  (not just the last 8) and sends back a line whose move is a repeat, even reworded. A word from one
  of his last 10 move names rests until then, and lines no longer keep opening the same way ("Let
  the…", "Feel the…"): each gets a random opening and move-naming style. About one line in three
  now opens with its move.
- **Roy's Declarations** has a **Quote Victor's Saga** setting: every line quotes his grandfather's
  sacred adventuring guide by volume and chapter. The macro picks a volume and chapter he hasn't
  quoted (Volume One to Twenty, Chapter One to Nineteen) and starts over only when all 380 are used;
  occasional quotes with the setting off follow the same rule. A Saga line names no move, so this
  setting and **Always name a move** can't both be on.
- Roy no longer calls himself the Shield of the Village, and mentions his mother or father in only
  about one line in a hundred.
- **Roy's Declarations** has a 🎤 microphone next to **Speak**: say the moment instead of typing it,
  using the browser's speech recognition (Chrome and Edge). The words go into the box; nothing is
  sent until you click **Speak**.
- **Roy's Declarations**' Rolls page has three pages (Combat, Checks & Features; Spells & items;
  Class checks), with ◀ ▶ and a list of pages. **Features** (race abilities, combat feats and other
  features with no dice) post their card to chat, and Roy says a line about using them.
- **Roy's Declarations**' stage directions strike varied, JoJo-style poses instead of mostly
  gripping his right wrist, which now comes up in about one line in seven; no two of his last six
  stage directions open alike. Prompts that called his mace a flail now call it a mace.
- **Roy's History** shows dates with the month as a word ("3 Dec 2026, 15:50"), so a day-first
  browser's 03/12 can't be read as 12 March.
- **Roy's History** has two tabs, **Starred** and **Lines**, instead of the *Starred only* checkbox.

### Removed

- **Cloudflare Workers AI** as a scene image generator, with its *Cloudflare Worker URL* and *token*
  settings and `docs/images/cloudflare-worker.js`. A browser still set to it uses Pollinations.

### Sidebar

- **Toolkit** button on every sidebar tab, opening a menu of that tab's toolkit actions.
- **Import X and Export X** on every sidebar tab (Actors, Items, Scenes, Playlists, Card Stacks,
  Rollable Tables, Journal, Combat Encounters): export a tab's documents and folders as one JSON
  file, and import the toolkit's files or Foundry's own single-document exports. On the Compendium
  tab, **Import Compendium** and **Export Compendium** work on a compendium you choose.
- **Build campaign** moved from the Journal sidebar to the Compendium sidebar's Toolkit menu, next
  to **Pack campaign**. **GM Assistant** (Journal) and **YouTube tracks** (Playlists) are in their
  tabs' Toolkit menus.

### Building a campaign from NotebookLM

- **Build campaign builds into compendiums first:** journals, actors, items, scenes and playlists go
  into the world compendiums *NotebookLM Journals*, *Actors*, *Items*, *Scenes* and *Playlists* (in a
  *NotebookLM* compendium folder, with the same folders), then into the world from there, keeping
  their ids. Scenes are finished in the world (tokens, pins, soundtrack, numbering) and copied back,
  so the compendiums hold the campaign as built.
- **A campaign is already imported:** Build campaign asks whether to *Clean the world first* (after
  archiving the old campaign in *NotebookLM Campaigns*, ticked by default) or *Keep it and add to it*.
  Nothing is removed until the preview is confirmed, and nothing at all if the archive fails.

### Scene images

- **OpenAI GPT Image generator:** choose *OpenAI GPT Image* as the **Scene image generator** and set
  **OpenAI API key**, **OpenAI image model** (`gpt-image-2.5-flare` by default) and **OpenAI image
  quality**. Images are 16:9 WebP. When an OpenAI request fails, Pollinations draws that image
  instead and the review card (or a notification in the GM Assistant) says why.
- **Paste your own images:** every card in the *Scene images* window has **Copy prompt** and
  **Paste**, and takes an image pasted with Ctrl+V or dropped on it, so pictures made in ChatGPT or
  any other tool are named and uploaded for you. **Copy prompt** copies a request ready for
  ChatGPT (the scene's name, a wide 16:9 picture, then the prompt). The *Paste my own* generator
  makes nothing itself and waits for your images. A card's **Pollinations** button draws that one
  image with Pollinations instead, for free.
- Click an image in the *Scene images* window to open it full size in its own window, where the
  mouse wheel zooms and dragging pans, to check the details before uploading.
- NotebookLM's Prompt 0 (both kits) asks for a `visual:` of at least a paragraph on every location
  and scene instead of one sentence (adding mood, feeling, and scents or tastes where they matter), and image prompts may now run to 1,200 characters.
  Prompt 0, the location and scene prompts and the GM Assistant's image prompt no longer tell the
  writer to leave out text, signs, logos or named people. The group kit's Prompt 0 says "a group of N
  players", and `campaign-tools.mjs prompt0 cpred-group <dir> <players>` fills in the number.
- The default **Scene image style** no longer ends with "no text, no letters, no watermark".

### Designing a campaign

- **Group prompt kit** for 3 to 5 players (`docs/notebooklm/cyberpunk-red-group-prompts.md`): a group
  Prompt 0 (something for every character in each scene, a side thread per character, no
  companion, playtests with several characters), Prompts 1 to 8 for a crew, and an optional
  Prompt 9 that writes the player characters as `character` entries. `campaign-tools.mjs prompt0
  cpred-group` writes it for the campaign-designer skill.

### Fixed

- Imported NPCs and player characters keep specialised skills such as `Language (Mandarin)` and
  `Local Expert (Watson)`. They were dropped with a note on the sheet because they aren't core skill
  names; now the first Local Expert takes the core *Local Expert (Your Home)* slot and the rest
  are added as extra skills.
- Imported cyberware options (Wolvers) are installed inside their foundational piece (the
  Cyberarm), and the compendium Cyberarm's two missing option ids are no longer copied.
- Combat resolution recognises cyberware weapons such as Wolvers, so their melee attacks roll the
  NPC's Evasion instead of asking the GM for *Hit* or *Miss*.

## 0.2.0

### Building a campaign from NotebookLM

- **Player characters (Cyberpunk RED):** a `type: character` entry imports as a player character in
  NotebookLM / Characters, owned by the Foundry user its `player` field names. It gets role and rank,
  stats, skills, gear (equipped and installed), HP and Humanity, eddies, IP, reputation, alias,
  appearance, backstory and every lifepath field. Prompt 0 lists the fields, so paste the new
  Prompt 0 into the notebook's chat configuration, then ask NotebookLM for your character as a
  `character` entry.

## 0.1.1

### Licence

- The toolkit and its macros are under the **MIT No Attribution (MIT-0)** licence (`LICENSE`); both
  module manifests link to it.

## 0.1.0

The first release. It turns a NotebookLM campaign into a ready-to-run Foundry VTT v13 world, with
music and a GM Assistant.

### Designing a campaign with Claude

- A **campaign-designer** skill for Claude Code (`.claude/skills/campaign-designer/`): from a system,
  its rulebook and your direction, it writes a rules digest and a campaign draft in `##ENTRY` format,
  runs the campaign check on it, then drives NotebookLM (Gemini Notebook) in your browser: a new
  notebook, the rulebooks and the draft as sources, the prompt kit's Prompt 0 as the chat
  configuration, and refinement queries, saving each answer. Cyberpunk RED first.
- `node scripts/campaign-tools.mjs check <entries.txt>` runs Build campaign's campaign check outside
  Foundry, and `prompt0 <system> <campaign-dir>` writes the notebook's chat configuration from the
  prompt kit (checking NotebookLM's 10,000-character limit).
- `node scripts/answer-sink.mjs <folder>` is a local receiver (127.0.0.1, notebook.google.com only) the
  skill uses to save long NotebookLM answers.
- `campaigns/` is git-ignored: campaign drafts and rulebook PDFs stay on your machine.

### Building a campaign from NotebookLM

- **Build campaign** (Journal sidebar) imports NotebookLM `##ENTRY` bundles, pasted or from a file.
  It turns them into journals (campaign, story threads, locations, scenes), playlists, and, in
  Cyberpunk RED, real items and mook NPCs.
- **Preview:** shows what each entry becomes, whether it's new, replaces an earlier import or is
  kept, and which image each scene gets.
- **Campaign check:** finds broken links, unconnected NPCs, unused items, unvisited locations and
  missing fields, with a **Copy fix prompt** for NotebookLM.
- **Replacing and re-linking:** `replaces:` entries update documents in place, keeping their ids.
  Later builds link earlier imports to anything new.
- **Summary:** shows what was built and skipped, with a button to activate the build's first scene.
- **Tolerant parsing:** copying out of NotebookLM is cleaned up (code fences, citations, escapes,
  bold or bulleted field lines).

### Scenes

- **Scenes:** locations and scenes with an image become gridless scenes sized to the image. Story
  scenes are numbered and sorted by session.
- **Scene setup:** hidden tokens for the NPCs present, a pin that opens the journal, and the scene's
  `soundtrack` playlist. Re-imports update only what the toolkit placed.
- **Scene images:** free generation for scenes without an image, through Pollinations (no account)
  or your own Cloudflare Workers AI Worker (FLUX.1 schnell), or Gemini's *Nano Banana* models on
  an API key with billing (a key without billing gets a clear message instead). A review window
  lets you regenerate, edit prompts and leave images out, and an optional setting keeps everything
  without review.

### Music

- **YouTube playlists:** tracks play for everyone through YouTube's visible embedded player, synced
  with Foundry's playlist controls. Nothing is downloaded.
- **YouTube track picker** (Playlists sidebar): searches with your YouTube Data API key. With a
  Gemini key, Gemini suggests searches and real tracks, checked on YouTube.
- **Auto-pick:** fills new playlists during a build, stops cleanly when the daily quota runs out,
  and avoids repeating tracks across playlists.

### GM Assistant

- **GM Assistant** (Journal sidebar, or `/gm <question>` in chat): a Gemini chat with the whole
  campaign as context. Answers link to campaign documents, and new content comes as entries with a
  **Build campaign** button.
- **Pictures:** "Draw a portrait of Rook", or the **Image** button. Gemini writes the prompt from
  the campaign and the scene image generator draws it. Pictures can be saved, or set as an actor's
  portrait and token or a scene's background.
- **Sources:** a Foundry folder of rulebooks and notes, synced to Gemini File Search. Answers search
  them and cite what they used, with PDF page numbers.

### Combat

- **Attack resolution** in Cyberpunk RED:
  - Ranged attacks are checked against the range DV, from the weapon's DV table and the distance
    between the tokens. NPCs with REF 8+ dodge when it's their better chance.
  - In melee, targeted NPCs roll Evasion automatically, and player characters are asked to roll it.
  - The defender wins ties. A Combat card shows the result, with Hit and Miss buttons for the GM.
- **Damage:** a damage roll confirms the hit, and is applied automatically to NPCs (optional for
  everyone) through the system's own Apply Damage.
- **Combat narration** by Gemini:
  - Misses are narrated straight away, and hits after damage, with the damage, Critical Injuries,
    armor and wound state.
  - Hits name the target's armor, its current SP (after ablation) and how much it stopped.
  - The narration knows the fire mode (single shot, aimed, autofire, thrown or melee) and any
    natural 10 or 1, and a target under REF 8 is never described dodging a bullet.
  - Changing a narrated miss into a hit, with the Hit button or by rolling damage, removes the miss's
    narration, so players don't read both.
  - NPCs react in their own voice, and NPC attackers taunt.
  - It follows the chat log and earlier narration, so lines and descriptions aren't repeated.

### Packing and campaign end

- **Pack campaign** (Compendium sidebar): packs the campaign into a Foundry Adventure, and can
  remove it from the world afterwards to start a new one.
- **NotebookLM prompt kit:**
  - Prompt 0 is a chat configuration with build mode (the default), playtest mode with reports and
    fixes, and the choice to scrap or continue when a campaign ends.
  - Prompts 1–8 write a complete Cyberpunk RED solo campaign.

### Cyberpunk RED

- **Items** are built on the closest core compendium item.
- **NPCs** get their role, stats, skills, HP, gear (equipped or installed), Humanity and EMP.
- **GM-only secret sections** are shown to owners on the system's sheets.

### Macros

- A **Custom-Macros** compendium with every macro below, in folders (Core, Characters, D&D 5e, Sword
  World 2.5, Cyberpunk RED), in its own module, **Foundry VTT Toolkit: Custom Macros**
  (`foundry-vtt-toolkit-macros`, Foundry v12 and v13), so it works without the main toolkit and in
  v12 worlds. Players can open it and drag macros to their hotbar.
- Import from NotebookLM, Toggle Selected Tokens Hidden, Token Info and Whisper Roll to GM for any
  system.
- **Toggle Acted** (`macros/core/toggle-acted.js`, Foundry v12 and v13, any system): tints your
  selected tokens red to show they've acted this turn, and takes the tint off on the next click.
  With nothing selected it uses your assigned character's token, and a token's own tint comes back
  afterwards. Players can use it on tokens they own.
- Party Passive Perception for D&D 5e.
- Actor data inspectors for Cyberpunk RED and Sword World 2.5.
- **Roy's Declarations** and **Roy's History** (`macros/characters/`), a player's own macros for a
  game they don't host, on Foundry v12 and v13 in any system:
  - It asks what's happening, then Gemini writes a fresh line for Roy "Slayer" Belmont that fits
    the moment: a battle cry, an introduction or a victory quirk. The Gemini key is kept in that
    browser.
  - One-click moments for what comes up most: Melee miss and hit; Protect ally, Block attack, Light
    and Heavy wound; Heal ally, Heal self, After combat and Before rest; Half and Low HP, Half and
    Low MP; Resting, Eating, Preparing and Celebrating. Typed text is added as detail.
  - Targeted tokens are named, as the enemy, ally or attacker the moment calls for, or as ally or
    enemy by disposition for a typed moment. Moments about Roy alone leave them out. A target line
    shows who is targeted as it changes, and warns when no one is.
  - Gemini gets 45 seconds to answer.
  - One window that stays open: the line appears in it, with Copy words, Copy with action and
    Another line, ready for the next moment. Waiting, errors and "copied" show in the window, not in
    Foundry's notifications, and nothing is posted to chat, so no other user sees anything. The
    Gemini key is entered in the window too.
  - Roy's History lists every line, starred ones first, then newest first, to search, copy again,
    star (starred lines are always kept; the rest keep the latest 300) or delete. Each line is
    collapsed to its first line until clicked, and every search match opens. It is kept in that
    browser. Export saves every line as a text file.
  - Six colour-coded categories (Attacking, Defending, Healing, Health & Mana, Roleplay, and Unique
    for anything typed): the buttons, Roy's line and his history all show them, and the history has
    a Category filter.
  - A Rolls page (Sword World 2.5) with a button for every dice roll on the character's sheet: it
    rolls through the sheet as usual, then Gemini writes Roy's line for the result, in a new Rolls
    category. The buttons follow changes to the sheet.
  - When Gemini fails, Ask again asks for the same moment again; a roll isn't rolled again.
  - Named moves for fights and spells only (Health & Mana and Roleplay have none), always at the end
    of what he says as its own exclamation ("…every wound! DIVINE MIRACLE!" rather than "…every wound
    in the DIVINE MIRACLE!"), with his anime declaration now and then rather than every time.
  - What he says is in quotation marks wherever it's shown or copied, apart from what he does.
  - A Settings tab with the Gemini key, **Character for rolls** (whose sheet the Rolls page reads, by
    name; blank for your assigned character), **Always name a move**, and **Put Roy's line on roll cards**,
    which writes the line first and puts it on the roll's chat card (off by default, the one setting
    that shows a line to others).
  - A line on a roll card has a ★ Star link anyone can click; while Roy's Declarations or Roy's
    History is open, the self-only roll it posts stars the line in his player's history.
  - Roy keeps his faith to himself: no gods (bar "godly"), his god's name or vampires in his words;
    he channels his power through the Sacred Crusher, and any god that slips in becomes it.
  - Lines keep Roy's holy, retribution-paladin tone, vary their focus and move names, and are sent
    back once if they call his power dark.
  - Install guide: [docs/macros/roy-declarations.md](docs/macros/roy-declarations.md).

### Fixed before release

From end-to-end testing:

- **Auto walls:** at **Detail** Fine, Edges and Edges between different areas found no walls on
  maps drawn with thin wall lines (a crisp floor plan): the wider blur at Fine weakened each line's
  edge below the threshold. The threshold now drops with the blur, so Fine reads them as Normal does.

- **Scene images:** Pollinations' free limit (one image per 45 seconds, `402 FREE_LIMIT`) is waited
  out instead of failing. A failed upload no longer records a missing image path.
- **Image review:** the window keeps your cursor while it updates, unticked images aren't generated,
  failures are counted separately, and the cards no longer stretch to the window's height.
- **Campaign check:** no longer flags rulebook gear or epilogues, and earlier copies of the same
  bundle no longer hide gaps.
- **Existing scenes** get their one-time setup, and overwrite updates, without their image being
  supplied again.
- **Playlist links** now resolve in journals. Empty input says so. The preview marks entries that
  already exist.
- **GM Assistant:**
  - Entries Gemini writes without a code block are shown as code, not as Markdown, and keep their
    line breaks.
  - The lite model is the default, because the full model could hang for minutes.
- **Sources:** syncing uploads the actual file (not Foundry's 404 page), and waits for each document
  to finish indexing.
- **Wording:** "1 gap", "1 entry" and similar now read correctly.

From the first live combat tests:

- **Combat narration:**
  - A natural 10 or 1 reached the Combat card but not the narration; now it reaches both.
  - A single shot was narrated as a burst, because the fire mode wasn't passed on.
  - A REF 6 target was narrated sidestepping bullets.
  - The hit detail said only how much damage got through. It named an armor's base SP, ignoring
    ablation, so damage estimates for targets whose damage isn't applied automatically came out
    too low.
- **Roy's Declarations:** lines from the built-in bank often didn't suit the moment, so the bank, the
  menu of kinds and the click shortcuts are gone: every line is written by Gemini for what's
  happening. Posting to chat is gone too, so the player no longer juggles roll modes to preview a
  line.
- **Roy's Declarations** windows closed after every click and messages went to Foundry's
  notifications; it is now one window that stays open and keeps its messages inside. Saving an
  empty key field no longer removes the key: there is a Remove button for that.
- **Roy's Declarations:** lines leaned on the same words (two in three said heaven or celestial, and
  later freezing or absolute onslaught). Any longer word in two of his last four lines now rests for
  a line. His magic keeps its celestial tone in silver and moonlight (with
  crimson-ruby embers, spectral spears, silver threads, a crimson eye flash), described only when
  his magic is in the moment and with a range of other colour words; in 10 test lines celestial
  came up twice and the silver and crimson colours in six, mostly in spell moments.
- **Roy's Declarations:** lines called his right arm "my righteous arm" or "my glowing arm"; he only
  ever calls it his crushing arm or the Sacred Crusher. His profile now says so, and any other
  "my … arm" or "my … limb" in his words becomes "my crushing arm" (his shield arm and left arm are
  left alone).
- **Roy's Declarations:** lines kept calling Roy "the SlayArm", a title left over from the old
  built-in lines that isn't in his notebook. It's gone from his profile, which now names his right
  arm the way the notebook does: the Sacred Crusher, or his crushing arm.
- **Roy's Declarations:** the party came from the old built-in lines too, with one line each and a
  "Clusti" who isn't in the party. The party is now Keira, Maeve, Urist and Ùna, described from the
  notebook with only what Roy knows so far, and Roy treats everyone but Keira as companions he has
  just met. He still calls them the Slayer's Fellowship, a name he proclaimed to the Adventurer's
  Guild that no one agreed to or corrected. His profile also has his adventurer handle, Slayer,
  which he uses in the heat of combat and with NPCs he doesn't trust.
- **Roy's Declarations:** a line called Roy's weapon a blade. His weapon is now one `WEAPON` setting
  (his mace, the Star of Retribution), which Gemini is told is his only weapon, and which the
  profile and melee moments follow when it changes.
- **Roy's Declarations:** when Gemini blocked a line or sent no text, the window said "Unexpected
  end of JSON input"; it now says "no line" with Gemini's reason (such as SAFETY).
- **Roy's Declarations:** on a sheet with no weapon equipped, the Rolls page showed two broken
  buttons, ": Accuracy" and ": Damage", from the sheet's empty weapon slot. They're left out now.

See [docs/user-guide.md](docs/user-guide.md#known-issues-and-limitations) for known issues.
