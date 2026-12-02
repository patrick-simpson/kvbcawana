# Cast slides: the format, storage, routes and bridge (KVBC Awana 12)

The contract every part of Cast slides is built against (owner 2026-11-29: "Go ahead and make
that happen. I like it!" after the mock-ups; the design is docs/CAST-SLIDES-V12.md). Change it
here first, then in every part.

## 1. The slide format (JSON)

Coordinates are on a fixed **1920 x 1080 stage** (16:9), in stage pixels, origin top-left.
Every id is a lowercase prefix letter + 10-20 [a-z0-9] (deck `d`, slide `s`, item `i`, asset `a`).

```
Deck  = { v: 1, id, title (<= 80), rev (int, the Worker's), updatedAt (ISO),
          slides: Slide[] (<= 200) }
Slide = { id, hidden?: true, notes?: string (<= 4000, never on the TV),
          background: { color?: '#rrggbb', asset?: assetId, fit?: 'cover' | 'contain' },
          transition?: { kind: 'none'|'fade'|'push'|'wipe', ms: 200..1500 (step 50) },
          items: Item[] (<= 60, drawn in order: later = on top) }
Item (every kind) = { id, kind, x, y, w, h (numbers, stage px; w, h >= 4),
          rotate?: degrees (-360..360), opacity?: 0..1 (default 1), locked?: true,
          build?: { order: 1..60, effect: 'appear'|'fade'|'rise' } (not on `audio`) }
```
Kinds:
- `text`: `{ valign: 'top'|'middle'|'bottom', font: string (<= 60, a font family name),
  size: px (8..600), weight: 300..900, color: '#rrggbb', lineHeight: 0.6..3,
  letterSpacing: em (-0.2..1), caps?: true,
  paragraphs: [{ align: 'left'|'center'|'right'|'justify',
                 runs: [{ text (<= 2000), bold?, italic?, underline?, color?, size?, font? }] }] (<= 60) }`
  A run's own color/size/font override the item's. Text never contains HTML: renderers set
  textContent only.
- `image`: `{ asset, fit: 'cover'|'contain', crop?: { x, y, w, h } (fractions 0..1 of the
  picture), radius?: px (0..540), border?: { color, width (0..40) } }`
- `shape`: `{ shape: 'rect'|'ellipse'|'line'|'arrow', fill?: '#rrggbb'|null, stroke?: '#rrggbb',
  strokeWidth?: 0..80, radius?: px (rect only) }`
- `video`: `{ youtube?: 11-char id | asset?: assetId (one of them), start?: s, end?: s,
  muted?: true, volume?: 0..100, loop?: true, onEnd: 'stay'|'next' }`
- `scripture`: `{ ref, version: 'KJV'|'ESV', label, pages: string[] (as today's scripture
  item, cut by the editor), font?, size?, color? }`
- `countdown`: `{ seconds: 15..3600 (step 15), title?: string, font?, color? }`
- `clock`: `{ font?, color? }`
- `audio` (12.1): `{ asset: assetId (an audio file), volume?: 0..100 (default 100), loop?: true,
  keep?: true }`. Never drawn on the TV, a thumbnail or a preview; the editor draws its box as
  a small speaker. It starts when the slide comes up (never a build). `keep`: "Keep playing
  into the next slides of this section" (background music), below.

Motion and sound (KVBC Awana 12.1, owner: "secondary, as an update"; everything here respects
`prefers-reduced-motion`: with it, every change is instant):
- **Transitions.** A slide's `transition` plays on the TV as the plan moves INTO that slide
  from another slide (PowerPoint's rule: the transition belongs to the slide coming up). No
  `transition` = the standard, `DEFAULT_TRANSITION` `{ kind: 'fade', ms: 400 }` (a cross-fade,
  never through black or the logo); `'none'` = a cut. `fade` cross-fades, `push` slides the new
  slide in from the right pushing the old one out, `wipe` uncovers it left to right. Between
  anything that is not a slide (or a slide and anything else) the TV still fades through
  black as before. Shared `slideTransition(slide)`.
- **Builds.** An item with `build` is hidden when its slide comes up and revealed by Next,
  one STEP at a time: the steps are the slide's distinct `order` values, lowest first (items
  sharing an order come in together). Shared `buildSteps(slide)` (the sorted orders),
  `buildCount(slide)` (how many steps), `itemStep(slide, item)` (1-based, 0 = not built) and
  `isBuilt(slide, item, build)` (shown at build state `build`). Effects: `appear` (at once),
  `fade` (fades in), `rise` (fades in rising a little). Back steps back (an item hides at
  once). Thumbnails and the editor show the slide whole; the TV and the presenter's preview
  show the build state.
- **The build state travels on the stage**, like `page`: `stage.show.build` (0..60, how many
  steps are showing; absent = 0) and `stage.show.builds` (the slide's step count when it went
  up, read by the Worker from the deck; absent = 0). Press `build {step: 1|-1} | {to: n}`
  (Cast only) moves it inside 0..builds. The plan's Next (`plan/show {next: true}`, so N, →,
  the clicker and a slide video's `onEnd: 'next'` too) first steps a slide's builds and only
  moves on once every step shows; `{prev: true}` steps back first, and moving back INTO a
  slide shows it fully built (as PowerPoint). An item press of a slide may say
  `builtAll: true` (shown whole). A save of the deck that is up updates `builds` (a slide that
  was fully built stays fully built; a step past the new count is clamped).
- **Sections on the stage.** A plan press carries the entry's section: `stage.show.section`
  (the section id; absent for a slide put up directly). The TV keeps a `keep` sound playing
  while the next things up are slides of the SAME section (no section: of the same deck)
  that hold no sound of their own; a slide whose own sound is the same file carries it on
  without a restart. Anything else going up, Take it down, and Black stop it.

Fonts: the church's Jost and Almarai are always there (self-hosted under site/cast/church/);
any other family name is drawn if the computer has it (the TV and the desk are the SAME lobby
computer, so a font PowerPoint used there draws the same in both), else falls back to Jost.

The ONE module that cleans a deck is `shared/castSlides.js` (pure, no imports, copied by
`scripts/family-assets.mjs` / site build like classroomRemote.js): `sanitizeDeck(v)`,
`sanitizeSlide`, `sanitizeItem` (the slide item, not classroomRemote's), limits as exported
constants (`SLIDES_DECK_MAX_BYTES` 2 MiB of JSON, `SLIDES_MAX` 200, `SLIDE_ITEMS_MAX` 60, ...).
The Worker, the editor and the TV all clean with it.

## 2. The ONE renderer

`site/cast/slides/render.js` (ES module, no innerHTML): `renderSlide(slide, opts)` returns an
element: a 1920x1080 box (`.cs-stage`) the caller scales with CSS (`transform: scale()`), with
every item absolutely positioned. `opts`:
`{ assetUrl(id) -> string|Promise<string>, mode: 'tv'|'edit'|'thumb', media?: hooks for video,
   scripturePage?: n, now?: () => ms (countdown/clock), skew? }`.
`mode: 'thumb'` draws videos as their poster/frame and never plays; `'edit'` the same plus
`data-item` ids for the editor's selection; `'tv'` plays videos per their settings.
What the editor shows IS what the TV shows (parity is tested by screenshots).
12.1: `opts.build` (a number) draws the slide at that build state: every built item carries
`data-build="<step>"`, and one not shown yet `.cs-unbuilt` (hidden); no `opts.build` (the
editor, thumbnails) = the whole slide. An `audio` item's box is empty and hidden except in
`'edit'` (a speaker). The motion itself is ONE module, `site/cast/slides/motion.js`
(`playTransition(oldHost, newHost, transition)`, `applyBuild(stage, build, {animate})`,
`reducedMotion()`), used by the TV and the editor's Preview.

## 3. Storage (the Worker, persistent: not the Cast room's)

Keys (the sync Worker's Durable Object): `slides:index` `{ rev, decks: [{ id, title, slides,
updatedAt, cover?: slideId, bytes, esv, builds }] , bytes }` (`esv` = the deck's ESV verses: all decks
together keep at most `ESV_SLIDES_VERSES_MAX` 50, Crossway's limit, routes.md 10.24; `builds` =
`{slideId: n}`, each slide's build steps, read when a slide goes up); `slides:deck:<id>` (the deck JSON, chunked into
`slides:deckpart:<id>:<n>` when over the storage value limit); `slides:asset:<id>`
`{ id, type, bytes, parts, name, at, done }` + `slides:assetpart:<id>:<n>` (96 KiB parts, like
the room's files). Nothing is cleared when Cast turns off. Total cap `SLIDES_STORAGE_MAX`
1 GiB (refused past it, the Slides list shows the bar). An asset no deck refers to is deleted
when the last deck using it is saved without it or deleted (reference check on save/delete).
Asset types: images `image/jpeg|png|webp|gif` (<= 15 MB), video files `video/mp4|webm|quicktime`
(<= 200 MB), sound files (12.1) `audio/mpeg|mp4|wav|ogg` (MP3, M4A, WAV, OGG; <= 50 MB; the
first bytes are checked: ID3 or an MPEG frame, an `ftyp` box, RIFF/WAVE, OggS).

## 4. Routes (worker/src/slides.js; routes.md 10.25: 10.24 was already Scripture)

Editing: the lobby computer's own sign-in ONLY ('session' routes under /v1/cast/desk/slides),
never a presenter token (owner: "Lobby computer only").
- `GET    /v1/cast/desk/slides` -> the index + `{ bytes, max }`
- `POST   /v1/cast/desk/slides {title, deck?}` -> `{ deck }` (a new id; `deck` = an imported one)
- `GET    /v1/cast/desk/slides/:id` -> `{ deck }`
- `PUT    /v1/cast/desk/slides/:id {baseRev, deck}` -> `{ deck }` (rev + 1) | 409 `stale` with the
  current deck
- `DELETE /v1/cast/desk/slides/:id` (its slides leave the plan too: a section of only them goes)
- `POST   /v1/cast/desk/slides/assets {type, bytes, name}` -> `{ id, parts, partBytes }`
- `PUT    /v1/cast/desk/slides/assets/:id/:n` (one part, in order)
- `POST   /v1/cast/desk/slides/assets/:id/done` -> `{ asset: {id, type, bytes} }`
Reading (to draw): `GET /v1/cast/desk/slides/assets/:id`; the TV: `GET /v1/cast/screen/slides/:id`,
`GET /v1/cast/screen/slides/assets/:id` (session); a presenter (the phone's preview, read
only): `GET /v1/cast/slides/:id`, `GET /v1/cast/slides/assets/:id` (token). The TV's and the
presenter's deck come without any slide's `notes` (the Worker takes them off); only the desk's
route answers them.
A save rings `changed { what: 'cast', deck: id, rev }` so the TV redraws a slide that is up
(owner: live edits show at once, the LIVE chip warns).

## 5. Slides on the TV and in the plan

A stage/plan item of kind **`slide`**: `{ id (button id), kind: 'slide', deck, slide, title }`
(classroomRemote's sanitizeItem learns it, Cast only like scripture). The TV fetches the deck
(kept in memory by rev), finds the slide, draws it with renderSlide in `'tv'` mode. A slide
that has gone (deleted) shows the house slide. The plan (phase 3) replaces the line-up:
`cast:plan { rev, sections: [{ id, title, folded?, entries: [{ id, item }] }], on, button }`.

Built (phase 3, routes.md 10.18 "The plan"): stored in parts (`cast:plan` head +
`cast:planpart:<n>`, worker/src/castplan.js); 30 sections, 300 entries, 768 KiB of items
(shared `CAST_PLAN_*`, `sanitizePlan`, `cleanPlanSections`); `PUT /v1/cast/plan {baseRev,
sections}` and `POST /v1/cast/plan/show {id, page?} | {next: true} | {prev: true}` (+ desk twins);
Next walks every section, folded ones too. A room's old `cast:lineup` reads as one section
"Plan". The plan outlives the room: open, close and reset remove only entries of the room's
files (pdf, image, clip). A slide video with `onEnd: 'next'` moves the plan on from the TV
(`POST /v1/cast/screen/next {button}`, only while that slide is still up). For one release the state still carries `lineup` (a flat list) and the line-up routes
still answer (site/cast/plan.js draws it on both pages).

**The editor's Present** (the desk window only): `window.castDesk.presentDeck(deck)` with the
deck as the editor holds it (`{id, title, slides}`, cleaned again by `sanitizeDeck`) adds a
section titled with the deck's title holding one `slide` entry per VISIBLE slide, in order
(each titled with the slide's first line of text, else "<deck> · slide n"), at the end of the
plan (an empty plan's one empty section is used instead). When a section already holds that
deck (every entry a slide of it), the desk asks first: Replace it (same place, the slides as they
are now) / Add a new section / Cancel. Then the first slide goes up (`plan/show {id}`). Answers
a promise `{ ok: true, sectionId, first }` or `{ ok: false, error }` (`error: 'cancelled'` when
the person chose Cancel). `window.castDesk.deckSaved(deck)` after a save redraws the plan's
thumbnails of that deck at once (otherwise the desk asks for a deck again at most once a minute,
`GET /v1/cast/desk/slides/:id`, and redraws when its rev changed).

## 6. PowerPoint import (KVBC Awana, the lobby computer's PowerPoint)

Bridge `awanaCastHost.importDeck(bytes, name)` (desk window only) -> 
`{ ok: true, deck: Deck-without-ids-and-assets, backgrounds: Uint8Array[] (one PNG per slide,
1920x1080), report: [{ slide: n, warnings: string[] }] }` | `{ ok: false, reason }`.
Each slide: every shape with a text frame becomes a `text` item (position and size from points
scaled to the stage; paragraphs and runs with font, size (pt scaled by 1080/slide height in
pt), bold, italic, underline, RGB colour, alignment; vertical anchor; rotation); then those
shapes are hidden through PowerPoint and the slide exported at 1920x1080 as the background
picture (pictures, shapes, charts, SmartArt and the theme stay exactly as PowerPoint draws
them). Notes come along. Warnings: a font not on this computer, a text box inside a group or a
table (kept in the picture instead), animations dropped. The desk uploads each background as
an asset, sets `background.asset`, gives ids, and POSTs the deck.
Built in `printer/electron-app/src/display/deck-import.js` (tests `test/deck-import.test.cjs`;
`AWANA_REAL_POWERPOINT=1` runs the real-PowerPoint part). Settled there: items come with
`id: ''`; `report` has one entry for EVERY slide (empty `warnings` when none); a deck that is
not 16:9 is fitted whole (one scale, centred), its background `{ color: '#000000', fit:
'contain' }` and its PNG the slide's own shape (e.g. 1440x1080); a text box with a fill or an
outline keeps its shape in the picture and loses only its words; bullets become a "• " or
"3. " run; a box's inner margins are taken off its x, y, w, h. Office's cloud fonts (Aptos,
the default theme's) are not Windows fonts, so the TV cannot draw them: they get the warning.
