# Setup guide

First-time setup, after the install in [the README](../README.md#install). Problems: [TROUBLESHOOTING.md](../TROUBLESHOOTING.md). The club-night checklist: [NIGHT-OF.md](NIGHT-OF.md).

## 1. First start, and updates

The app opens its window on the setup at the first start: what this computer does (print name tags, run a TV, or both), the church passphrase (which signs this computer in to the sync service), a name for the computer, then the label printer (name tags) and the screen, TV and hours (a TV). Later, tray → *App* → *Set up this computer...* opens the same pages as a list, and each saves only itself. The app then lives in the system tray and starts with Windows. Start with Windows is one setting for both roles; the tray, *Screen settings...* and the app's window all set it.

A laptop upgrading from an 8.x install is a print server with the screen off and setup done, so it never sees the setup or the screen. The print server listens only on this computer, so Windows has nothing to ask about the network.

The tray's **Settings page...** opens the one settings page (awana.kvbchurch.org/settings). One click on the tray icon opens the app's own window: what this computer is doing, what to do when something is wrong, and a test tag. A computer that also runs a screen has a second tray item, **Screen settings...** (*Display settings...* before version 13): that one is for the screen, not the settings page.

**Updates.** The app checks the update feed at awana.kvbchurch.org/updates/printer/ on every launch and every ten minutes after that, so a release reaches a laptop within about ten minutes. Nothing needs setting up.

Updates install themselves once downloaded, usually within about ten to twelve minutes of a release going out (the ten-minute check, the download, then up to a minute of waiting for a label), **deliberately even mid-club-night**, since a release that ships while a club is running is almost always an urgent fix. A print server waits only while a label is in flight (a printing request still open, a job on the printer chain, a stretch reprint), capped at a minute; a display-only computer waits five seconds. The tray menu shows "Update ready, restarting..." for those few seconds. The print server comes back up on its own within seconds; nobody needs to touch the laptop.

## 2. The check-in extension (back since 12.10.0)

Check-in is **awana.kvbchurch.org/checkin** (§4); the sync service reads
TwoTimTwo for the roster, the completed books, the meeting report's award slips
and the Trek and Journey check-out, and this computer prints the jobs it
leases.

A check-in made on TwoTimTwo's own page, in this laptop's Chrome, prints a tag
only through the KVBC Kids Check-in Extension. The app writes it into
`%APPDATA%\awana-label-printer\chrome-extension` on every start and keeps it up
to date. **On a new or replacement laptop, load it in Chrome once:** open
`chrome://extensions`, turn on Developer mode, choose Load unpacked and pick
that folder. A laptop that already had it needs nothing done. Do not remove it
from `chrome://extensions`: without it, a check-in made on TwoTimTwo's own page
prints nothing.

When an app update changes the extension, the app closes Chrome and opens it
again so the new version loads. An update that does not change it leaves Chrome alone.

## 3. Settings: awana.kvbchurch.org/settings

Everything is set on the one settings page. Open it in Chrome **on this
computer** (the tray's *Settings page...* opens it): the **Printing** section's *At the laptop* card
finds the print server on `localhost:3456` by itself, after you sign in under
Account & app with the church passphrase. Chrome may ask once to let the site
connect to devices on your computer: allow it. Opened on any other device, *At
the laptop* says to open the page on the check-in laptop; everything else on
the page, the rest of Printing included, works from anywhere.

The print dashboard that used to be at `http://localhost:3456` is retired
(owner, 2026-10-11: online only). **With no internet nothing checks in or
prints: the desk uses the paper sheet ([NIGHT-OF.md](NIGHT-OF.md#paper-sheet-when-the-internet-is-down)).**

What Printing holds (the church-wide settings work from any device; *At the laptop* needs this computer):

- **This laptop**: status and warnings, a test label, diagnostics, *Clear
  waiting labels*, the test tune, **Rehearsal mode** (every label a TEST label,
  nothing recorded, off by itself after 2 hours), and a list of tonight's
  print failures (shown only when a tag failed).
- **This laptop’s sign-in** (At the laptop): this laptop's own sign-in. If the church passphrase is
  ever changed, sign the laptop in again here with the new one. (A computer
  that has never been signed in is signed in in the app's own window: tray → *App* →
  *Set up this computer...*.) Signing in installs the church's display key, so
  names go out sealed; there is no key to generate or paste any more.
- **Printers**: the label printer and the backup ("if it fails, print on").
- **Labels**: the footer, the visitor palette, the trophy band and connect
  cards. **Each club’s label** is each club's layout. Church-wide: saved in
  the sync service and followed by the laptop. The musical printer and the
  update beacon stay with this laptop (At the laptop).
- **Pickup list**, **Club night schedule** (the schedule and the late grace; the
  season is the one Season choice under Slides & look). The schedule has one row per slot of the night (club, from,
  activity, place), filled in with the church's 2026-27 schedule until you
  change it; a late check-in's label gets a "Go to:" line naming where the club
  is now.
- **Reprint a name tag**: tonight's checked-in children, a search box and a
  *Reprint* on each (no passphrase; /checkin's + menu has the same). **Reprint this
  stretch** (a from and to time; it counts and names them first, and prints only
  when you confirm).
- **Name tags and labels**: **Leader name tag** (remembered leaders, one tap to
  reprint), **Walk-in name tag** (a lost tag, or a child who isn't checking in
  tonight; welcomed on the screens, never counted) and **Custom label** (one
  line of text, nothing recorded).

One thing is not on the page on purpose: the **check-in URL** is set in the
app's own window (*For the owner*), because it is handed to
the Windows shell.

## 4. Phone check-in

Phones use **awana.kvbchurch.org/checkin** (and `/checkin/ym` for the youth
leaders), on any network: there is no laptop address, no PIN and no Wi-Fi
setting any more. A volunteer signs in with the church passphrase. The check-in
itself is made by the sync service on TwoTimTwo, and a label job is handed to
this laptop, which prints it through the normal (deduplicated) path while it is
signed in to the sync service. **The print server no longer listens on the
network at all**: it answers only the computer it runs on, so the roster,
check-in history and allergy list are not reachable from the church Wi-Fi.

The page's **+** menu prints a **walk-in name tag** (welcomed, never counted),
a **leader tag** (never counted) and a **custom label**, each a sealed job to
the print stations. The Tonight list shows who is checked in, with Undo
check-in. How volunteers use it on club night is in [NIGHT-OF.md](NIGHT-OF.md).
With the laptop off, or with no internet on the laptop, the page still checks
children in from a phone, but nothing prints until the laptop is back. Use the
paper way for those children ([NIGHT-OF.md](NIGHT-OF.md#paper-sheet-when-the-internet-is-down)).

Leaders who have had a tag printed are remembered in the church settings
(names only, no contact details) and offered back as chips on /checkin and the
settings page. Every club list reads the one club table (`shared/clubs.js`).

See [SECURITY.md](../SECURITY.md) for the full trust model, what it
deliberately does not defend against, and the fork checklist.

## 5. Lock the disk on the check-in laptop

The roster, the allergy notes, guardian contacts and the history sit as plain files on this laptop. If the laptop is stolen and its disk is not encrypted, anyone can read them. Do this once, well before a club night:

1. Open Windows Settings, Privacy & security, **Device encryption** and turn it on. On Windows 11 Pro there may be no such page: search the Start menu for **BitLocker** and turn it on for drive C.
2. When Windows shows the **recovery key**, save it where the church can find it (printed and kept in the church office, or on the Microsoft account page the laptop signs in to). Not only on this laptop. Without it, a laptop that asks for the key on a club night stays locked.
3. The app does not check this for you. Look once a season.

## 6. Before this computer leaves the church

Uninstalling the app does not remove the children's records: they stay in `%APPDATA%\awana-label-printer\`. When a computer is given away, sold or thrown out, use Windows' **Reset this PC** and choose **Remove everything**. That is what clears the children's records. Then, if the computer is listed on the settings page under Screens, press **Forget** on its row. Forget only takes it off that list; it clears nothing on the computer. See [SECURITY.md](../SECURITY.md#before-this-computer-leaves-the-church).

## 7. Church configuration

`print-server/church-config.json` holds the check-in URL, the club-night windows
(when live broadcasts run), the shared club ids and the live channel's name (`pusherChannel`). Baked
KVBC defaults apply if the file is missing. Forks change this one file.
