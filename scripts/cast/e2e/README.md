# Cast slides, end to end (a developer tool)

Every part of KVBC Awana 12's Cast slides has its own tests against stand-in APIs. This
harness proves the parts work TOGETHER, on the lobby computer's own engine (Electron):

- the **real Worker**: `wrangler dev --local` (workerd, a local Durable Object store in a
  fresh folder each run), signed in the way every client signs in (passphrase v2, the
  family's `shared/cloud-crypto.js`); nothing reaches TwoTimTwo, GitHub, Microsoft or a print
  station (`CLOUD_CHECKIN`, `CLOUD_PRINT`, `SINGLE_PUBLISHER`, `YM_CHECKOUT` off);
- the **real Cast site**: `site/dist-cast` over HTTPS on its real origin,
  `https://cast.kvbchurch.org` (Electron's `--host-resolver-rules` maps that one name to this
  computer; a throwaway self-signed certificate is trusted by the harness's own sessions
  only), with the site's real `_headers` (the CSP included, joined as Cloudflare Pages joins
  them) and `/api/*` passed to the Worker as the Pages Function does, the live channel's
  WebSocket too. Any request to the church's real services is blocked and reported;
- the **real Cast preload** (`printer/electron-app/static/display/cast-preload.cjs`,
  unchanged). Its IPC channels are answered in `lib/host.cjs` the way `display.js` answers
  them, with the real modules doing the work: `screens.js castHostAllowed` checks every
  caller, `deck-import.js` and `slides-local.js` drive **this computer's own PowerPoint**,
  `cast-preview.js` rate-limits the desk's TV miniature. (`display.js` itself needs the whole
  app: tray, config, the lobby window.)
- three pages driven together: the TV (`/screen/`, 1920 x 1080), the Cast control desk
  (`/desk/`, 1600 x 900, the same session as the TV, as on the lobby computer) and a phone
  (`/`, 390 x 844, its own session, joined with the room's code).

Windows are offscreen (never shown); pictures are taken with `capturePage` only (never the
screen); audio is muted (`--mute-audio` and each page muted).

## Run it

On the Windows laptop (PowerPoint installed, Git for Windows' `openssl` and `ffmpeg` on the
PATH, `worker/node_modules` installed):

```
cd site && node build.mjs && cd ..
# CAST_MOCKUPS = the cast-mockups folder (it holds node_modules\.bin\electron and v12\shots);
# set it to wherever yours lives. The repo root is found from the script's own place.
set CAST_MOCKUPS=<your cast-mockups folder>
%CAST_MOCKUPS%\node_modules\.bin\electron scripts/cast/e2e/run.cjs --shots %CAST_MOCKUPS%\v12\shots\e2e
```

(PowerShell: `$env:CAST_MOCKUPS = '<folder>'`, then `& "$env:CAST_MOCKUPS\node_modules\.bin\electron" ...`.
With no mock-ups folder, use any Electron 30+ and any `--shots` folder, below.)

Optional: `CAST_E2E_RICH_PPTX` = the path of a richer PowerPoint to import beside `sample.pptx`;
unset, the import step runs on `sample.pptx` alone and the log says so.

Any Electron 30+ works (`npx electron@44 scripts/cast/e2e/run.cjs`). Options:
`--shots <dir>` (default: a temp folder), `--only author,import,...` (one or more steps;
most steps build on the ones before), `--keep` (leave the Worker running). Ports:
`CAST_E2E_SITE_PORT` (18443), `CAST_E2E_WORKER_PORT` (18787). It ends with every check's
result, writes `results.json` beside the screenshots, and exits 1 when any check failed.

It is not run in CI: the import step needs Microsoft PowerPoint, and the whole run needs a
display stack for Electron. On Linux the other steps would run under `xvfb-run` if the
import step were skipped (it reports PowerPoint missing as a failed check).

## The steps

| step | what it proves |
| --- | --- |
| `start` | the TV opens a room with the computer's sign-in; the desk shows its code; the Worker sees the TV online |
| `author` | New slideshow is stored at once; the title and the slide's words typed with real keys (a real double-click); a picture uploaded in parts and placed; dragged, snapped to the middle, resized by a handle (shape kept), undo / redo; a reload opens it exactly as saved |
| `import` | `sample.pptx` and the richer `rich.pptx` through the real PowerPoint: every background uploaded as an asset, the text boxes editable, opened in the editor, a word typed and saved with the runs' look kept |
| `present` | Present puts the deck in the plan as a section and slide 1 on the TV drawn natively; a second deck from the Slides list is a second section; N and → walk the plan across sections; an edit to the slide that is up shows on the TV in about 2 s and the TV never goes blank; Black and Show again; dragging on the desk's miniature moves the TV's dot |
| `media` | a video file with "When it ends: next", Scripture, a countdown and the clock on slides; presenting again asks Replace (over the editor) and keeps one section; the video plays on the TV and the plan moves on exactly once when it ends; the verse, the running countdown and the clock draw on the TV |
| `phone` | the phone joins with the code; the visitor's page (12.2): something up shows its preview with big Back and Next in words, the small menu, Show something else (the tiles), tonight's plan to run but never edit; fits 390 px; its Next moves the TV; the same page at a laptop's 1366 x 768; Advanced controls (a quiet link) show the plan with Edit, Back to simple puts them away |
| `offon` | a picture added to the plan (a room file); Cast off (the TV window closed, the room closed): the decks all stay, the plan keeps every slide and drops the picture, the phone is let go; Cast on: a new code on the desk by itself, the kept plan's slide goes up |
| `thumbs` | after a fresh page load, the editor's thumbnails, the Slides list's cover, the plan's thumbnails and the TV wrap every text box exactly as the big slide does |
| `parity` | the mock-ups' suspect ("Opening · Handbook · Store" at 150 px) in a cold window (nothing cached, fonts still loading): thumbnail and big slide wrap the same |
| `simple` | 12.2, super simple: the desk at 1920 x 1080 and 1366 x 768, light and dark (the main screen, Add's seven tiles, Video, More with the list in Edit, Connect a phone); Take it down small beside Black; a video file shown now brings play / time / volume under the picture and Add closes itself, taken down they go; the editor's small panel by a text box and More options |
| `between` | from one slide to the next the TV cross-fades (12.1; it faded through black in 12.0), never through the church logo |
| `motion` | 12.1: a new slideshow gets a sound (Insert > Sound…, an MP3 sent as an asset, "keep playing" and loop on), a slide that pushes in with two builds (fade, rise; their step numbers on the canvas) and one that wipes in; the thumbnails say so; Preview plays it in the canvas; presented, the music plays on the TV (muted here), N pushes slide 2 in over slide 1 with its builds hidden while the music plays on, N reveals each build (the desk's preview and the plan's Next agree), ← hides one again, N wipes slide 3 in, ← into slide 2 shows it whole, Black stops the music, another section stops it, Take it down stops it |
| `delete` | deleting a deck that is on the TV says so, the TV goes to the house slide, its pictures are deleted, and its slides leave the plan |

The fixtures are made in the temp folder on the first run: a picture (`table.png`), a
four-second test-card MP4 (ffmpeg), twenty seconds of a soft tone as `music.mp3` (ffmpeg; the
harness never plays sound: every window is muted), `scripts/cast/test/sample.pptx`, and `rich.pptx` when the
import work's scratch copy is still on this laptop.
