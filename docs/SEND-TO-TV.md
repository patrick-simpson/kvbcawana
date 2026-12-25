# Send to a TV (owner 2026-12-09)

Owner: "when I'm opening any of the screens pages from a phone, a way to cast them easily to a TV and not have to leave the phone open". Picked: a mix of TVs (the church's KVBC Awana computers AND a Chromecast), and for the Chromecast the free public receiver "DashCast" (a third party: its code sees the address it loads, so NO secret ever goes in that address).

The phone only starts things. Once a TV shows the screen, the phone can be closed: the TV runs the page itself.

## The four screens

`lobby` = /lobby/, `projector` = /lobby/countdown, `classroom` = /classroom/, `journey` = /journey/. ONE table (`TV_SCREENS` in `shared/sendToTv.js`, pure, no imports): id, the words ("Lobby TV", "Projector", "Downstairs classroom", "Journey"), the path. The Worker and the pages use that table and nothing else.

## Three ways, one phone page

The phone page is awana.kvbchurch.org/tv/send/?screen=<id> (`site/tv/send/`). Each screen page shows a small "Send to a TV" button ONLY on a phone-like device (coarse pointer and a narrow window), never in the KVBC Awana app, never in `?configure=1`, never in an iframe, never on the settings page. The button links to the phone page with that screen picked. /links gets a TV link beside each Screens entry too.

The phone page has the church sign-in (the shared `awanaSyncSession.v1`; signed out = a passphrase box, as the other tools). The screen choice sits at the top (pre-picked from `?screen=`). Then:

1. **A church TV** (a computer with KVBC Awana). The list = this account's `computer` screens with the display role, from the screens list the settings page reads, with each one's name and On now / Off. A tap sends the screen action `show-screen {screen}` (`SCREEN_ACTIONS.computer`, QUEUED like Journey's). The app switches its display to that screen as if it were picked by hand (a Cast that is on gives way to it, and its room closes). Outside the computer's hours the screen stays up for three hours, as the tray's Show now does (13.0.0). The page shows "Sent. The TV switches in a few seconds" and then the computer's next status confirms it. A computer that is Off says so and still lets the user send (it runs at the next hello).
2. **A Chromecast** (shown only where the Google Cast sender works: Chrome on Android or a computer). "Cast to a Chromecast" opens Chrome's device picker (Cast Web Sender SDK from gstatic, app id `84912283` = DashCast, namespace `urn:x-cast:com.madmod.dashcast`, message `{url, force: true, reload: false, reload_time: 0}`). The url is `https://awana.kvbchurch.org/tv/#screen=<id>`, with no secret. Then the page asks "Type the code the TV shows" (step 3's box).
3. **Any TV with a web browser** (a smart TV, a Fire TV, a laptop on the TV). "On the TV, open awana.kvbchurch.org/tv and type the code it shows here." Same code box.

## The TV page: awana.kvbchurch.org/tv/

A small static page (`site/tv/`, church-wide look like Cast's TV: `site/cast/church/` kit, big readable type, made for 1080p at 3 m).

- Signed in already (`awanaSyncSession.v1` checked with the Worker) and a `#screen=` given: go straight to that screen.
- Otherwise it asks the Worker for a pairing (`POST /v1/tv/pair`) and shows the six-digit code very large: "Type this code on your phone: awana.kvbchurch.org/tv/send". It waits for the phone (it collects every 3 s, see below). A fresh code every 10 min while nobody pairs. It stops asking after 30 min with no pairing ("Refresh to get a new code"), so a forgotten TV does not spend the daily request budget.
- Paired: it saves the session (and the display key the session's sign-in answer carries, the same way a passphrase sign-in on a screen does) in the SAME slots every screen uses, then opens the screen the PHONE picked.

## The Worker (routes.md 10.29)

- `POST /v1/tv/pair` (no session) -> `{pairId, code, expiresAt}`. `pairId` = 16 random bytes (url-safe) known only to the TV. `code` = six digits, unique among live pairings. Lives 10 min, in memory or storage (implementer's call, a Worker restart may forget it: the TV just gets a new code). At most 5 live pairings at once per IP and 30 in all; 60 an hour per IP.
- `POST /v1/tv/approve {code, screen}` (session) -> 200 `{ok: true}`, 404 `{error: 'no-code'}`, 400 bad screen. Wrong codes count like Cast's join: 20 wrong in 10 min locks approving for 10 min. Approving stores the approval on the pairing (screen + a FRESH session minted for the TV, exactly like a passphrase sign-in makes one, display key included) and rings the live channel `changed {what: 'tv-pair'}` is NOT used (the TV is not signed in); the TV collects.
- `POST /v1/tv/collect {pairId}` (no session) -> `{waiting: true}` or, ONCE, `{session, displayKey, screen}` (then the pairing is deleted), or 404 when expired. The TV calls it every 3 s.
- The change log records "A TV was paired" with the approving device's name (10.5), never the code or the session.
- `show-screen` joins `SCREEN_ACTIONS.computer` (`lobby/src/lib/syncSpecs.js`, `data: {screen}` checked against `TV_SCREENS`) and `SCREEN_ACTION_QUEUED_KINDS`. The Worker rings `screen-action` with the computer's id as it did for the old `show-presentation`.

## The app (KVBC Awana 12.7.0; first released in 12.8.0)

- `device-sync.js ACTIONS` gains `show-screen`; main.js's `onAction` runs it (display role only): `display.showScreen(id)` for an id in the display's CHOOSABLE screens (`lobby`, `projector`, `classroom`, `journey`); a Cast that is on gives way to it in one change (its room closes; 13.0.0, before that `castOff` came first and the desktop showed outside the hours), the same screen already up is left alone. Logged in display.log ("screen from a phone: lobby").
- It hears the press AT ONCE: the live-channel bell socket for the display role comes back (`print-server/station-wake.js` with no station id, `isScreenRing` for this computer's id -> `deviceSync.wake()`), as 10.8.0 had it for the old Presentation button. A socket down = the next hello.

## Not doing

- No Chromecast receiver of our own (that costs $5 at Google). No AirPlay. No sound room / desk changes.
- The phone page never shows the session, the display key or a passphrase.
