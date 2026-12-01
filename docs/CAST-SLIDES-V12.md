# Cast slides: KVBC Awana 12 (design, owner 2026-11-29)

The owner: "What I would like for a version 12 release is effectively it to replace
PowerPoint. I want the ability to edit slides, each slide to act as its own item, and
for it to act as a rich multimedia piece ... This needs to be high quality as well."
Answers the same day:

- **Where slides are edited:** the lobby computer only (the Cast control window).
- **PowerPoints:** imported as editable slides.
- **What a slide holds:** text, pictures, shapes; video; live items (Scripture, countdown,
  clock); motion and sound "secondary, as an update if it's not practical".
- **The line-up:** "a plan with sections".
- **The bar:** "The interface needs to be clean and intuitive and not buggy."

## What people get

1. **Slides in the Cast control window.** A "Slides" place beside "Put on the TV": a list
   of slideshows (decks), each opening in a full-window editor.
2. **The editor** (Windows 11 look, like the desk):
   - left: the slides as thumbnails (drag to reorder, right-click: duplicate, delete, hide);
   - middle: the slide at 16:9, edited directly: click to select, drag to move, handles to
     resize, snapping to edges, centres and other items with guide lines, arrow keys to
     nudge, double-click text to type;
   - right: the selected item's settings (text style, colours, picture crop, video options),
     or the slide's (background, layout) when nothing is selected;
   - top: Insert (Text, Picture, Shape, Video, Scripture, Countdown, Clock), Undo / Redo,
     and "Present" (the deck goes into the plan and up on the TV).
   - Saves by itself (a "Saved" mark), Ctrl+Z / Ctrl+Y, Ctrl+D duplicate, Delete, Ctrl+C/V.
   - Starts in the church's look (Jost and Almarai, cream / charcoal / tan / green) with a
     few ready layouts (Title, Title + text, Picture, Verse, Video, Blank).
3. **Every slide is its own item in the plan.** The line-up becomes the evening's **plan**:
   sections (Welcome, Store Night, Game time...) holding slides, videos, verses, countdowns
   and imported PDFs, dragged anywhere. Next (N, the clicker, or → at a slide's end) goes
   through all of it in order; a section folds away. Today's 12-item limit goes (a plan
   holds a few hundred items).
4. **PowerPoint import, editable.** Choosing a .pptx in the editor imports it on the lobby
   computer with its own PowerPoint (11.10.0 already drives it):
   - every text box becomes editable text, in place, with its font, size, colour and
     alignment as close as the editor can draw them;
   - everything else on the slide (pictures, shapes, charts, SmartArt, the theme's
     background) becomes the slide's background picture, rendered by PowerPoint itself with
     the text boxes hidden, so the slide looks like the original and its words can be
     changed. Pictures stay pictures (they can be replaced, not moved, in an imported slide).
   - speaker notes come along.
5. **Video and live items on slides.** A slide can be a video (YouTube or a file), or hold
   one; Scripture, a countdown or the clock can be slides of their own or placed on one.
6. **Phase 2 (12.1 if it slows 12.0): motion and sound.** Transitions between slides
   (fade, push), items appearing one by one (builds), a sound or background music on a
   slide. BUILT for 12.1 (docs/CAST-SLIDES-FORMAT.md "Motion and sound"): a slide's
   transition (none, fade, push, wipe; 0.2 to 1.5 s; the standard a 0.4 s cross-fade),
   builds (appear, fade in, rise; Next reveals them one step at a time, the build state on
   the stage as `show.build`, so the TV, the desk and the phone agree), an `audio` item
   (MP3, M4A, WAV, OGG up to 50 MB; volume, loop, "keep playing into the next slides of
   this section"), the editor's Transition / Build / Sound and Preview, and the end-to-end
   harness's `motion` walk. Everything respects "reduce motion".

## How it is built

- **One slide format, one renderer.** A deck is JSON: slides of positioned items on a
  1920x1080 stage. ONE module draws it (`site/cast/slides/render.js`), used by the editor's
  canvas, the thumbnails, the phone's preview and the TV. What you edit is exactly what
  the TV shows, and the TV draws real text (sharp at any size) instead of pictures of slides.
- **Storage that lasts.** Decks and their pictures live in the Worker under their own keys
  (not the Cast room's, which is cleared when Cast turns off), with a size limit shown in
  the Slides list (the free plan's storage). Saving is a debounced edit (about 2 s after
  typing stops), so editing costs a few hundred requests a session, inside the free plan.
- **The lobby computer only.** The editor routes take the computer's own sign-in (the
  desk's); a phone's presenter token can present the plan but never edit.
- **Import** runs in KVBC Awana (Node + PowerPoint): read each slide's text boxes from the
  .pptx (positions in EMU, runs, fonts), hide them through PowerPoint, export each slide as
  a picture for the background, and hand the page the deck.
- **The plan** replaces the line-up's storage (`cast:lineup` becomes `cast:plan`: sections
  of entries, a rev check per edit as today, chunked past the storage value limit).

## Quality

- Mock-ups on the real screen before building (this round), then the editor built in
  phases, each with its tests before the next starts:
  1. the slide format + renderer + TV drawing native slides (parity tests: editor vs TV
     screenshots must match);
  2. the editor (selection, move/resize/snap, text editing, undo/redo; Playwright tests of
     every gesture);
  3. the plan with sections (replacing the line-up, with a migration of today's line-up);
  4. PowerPoint import (real PowerPoint on the laptop: the church's own decks as fixtures);
  5. video and live items; 6. motion and sound (12.1 if needed).
- Every phase is clicked through in the real Cast window on this PC before it ships.
