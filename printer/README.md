# Club Label Printer

**Automatic label printing for TwoTimTwo.com check-in system**

> Not affiliated with, endorsed by, or approved by Awana Clubs International, or by TwoTimTwo.com. It is a community-built tool that works alongside their systems. (Called "Awana Label Printer" before v5.9.0.)

When a child checks in during club, automatically print a 4" × 2" label to your label printer with zero dialogs or manual steps.

The Windows app is **KVBC Awana** (since 9.0.0): one app for every KVBC Awana computer. A computer runs the print server, the lobby display, or both.

> **More docs:** [SETUP.md](docs/SETUP.md) (first-time setup, the settings page, phone check-in) ·
> [NIGHT-OF.md](docs/NIGHT-OF.md) (print-and-tape checklist for club night) ·
> [TROUBLESHOOTING.md](TROUBLESHOOTING.md) (problems and fixes; "Still stuck?" is at the end) ·
> [CONTRACT.md](CONTRACT.md) (event bus).

## Install

1. **[Download KVBC-Awana-Setup.exe](https://awana.kvbchurch.org/download/kvbc-awana)** (if SmartScreen shows "Windows protected your PC", click **More info → Run anyway**; see [TROUBLESHOOTING.md](TROUBLESHOOTING.md#smartscreen-windows-protected-your-pc))
2. Double-click to install (one-click, per-user, no admin needed)
3. The app launches and opens its window on the setup. Continue with [SETUP.md](docs/SETUP.md).

No PowerShell, no Node.js install, no terminal window.

## What it does on club night

- **Prints automatically** when a kid checks in at awana.kvbchurch.org/checkin (the desk, or a volunteer's phone) or on TwoTimTwo's own check-in page: the sync Worker hands this computer a sealed print job, and it prints within seconds.
- **Name tags with a club picture** (owner 2026-12-22): the child's first name as large as it fits, a big black-and-white picture of the club's own (a different one each week for each child, from twelve a club), the club's official mark in white on a black hill, and a warning sign with a word under it for every allergy and for no photos. A church can switch back to the old tag on the settings page (Printing → Name tags and labels). The next bullet describes the old tag's pieces too.
- **Enriched labels**: set in the Awana 2026-27 catalog's fonts (Paytone One, Londrina Solid, Figtree; Puggles and Cubbies in Comic Neue, Trek and Journey in Playfair Display; all of them are bundled, so every PC prints the same label) with the club's TwoTimTwo logo or, when that can't be fetched, its official one-colour club mark; handbook group, allergy/birthday/no-photo icons, store-night share balances, Step Up Night, attendance milestones ("10th club night!"), and a "Go to:" line for late arrivals (from the dashboard's group schedule).
- **Broadcasts the party**: the lobby welcome display and the countdown app's live per-club counts are fed from this server's live-channel events (first names only, ever; see CONTRACT.md).
- **Tells you when it's sick**: an end-to-end "Night Test" canary, visible print failures, CHECK THE PRINTER when a job's outcome is unknown, and a status card on the settings page (awana.kvbchurch.org/settings → Printing → At the laptop).

### With no internet

Nothing at church checks in or prints without the internet. The desk uses TwoTimTwo's paper sign-in sheet and hand-written name tags, and the sheet is keyed into TwoTimTwo when the connection is back ([NIGHT-OF.md](docs/NIGHT-OF.md#paper-sheet-when-the-internet-is-down)).

## Technical Details

### Architecture

- **KVBC Awana app** (`electron-app/`): Windows installer, tray app and auto-updater. It runs the print server when the print role is on, and the lobby display when the display role is on.
- **The Chrome extension** (retired in 10.0.0, back in 12.10.0): the sync Worker (`worker/`) reads TwoTimTwo (the roster, completed books, the youth check-out) and the app prints the jobs it leases; the extension prints a tag when a child is checked in on TwoTimTwo's own page in the laptop's Chrome. The app writes it into `%APPDATA%\awana-label-printer\chrome-extension` on every start; a new laptop loads it in Chrome once ([SETUP.md](docs/SETUP.md#2-the-check-in-extension-back-since-12100)).
- **Node.js print server**: runs on the computer that has the print role, generates PDFs and prints silently. It answers only the computer it runs on: phones use awana.kvbchurch.org/checkin, and every setting is on awana.kvbchurch.org/settings ([SETUP.md](docs/SETUP.md#3-settings-awanakvbchurchorgsettings)).
- **React web UI** (optional): Simulator and configuration reference

### Building it

The installed app needs no Node.js. To work on the code you need Node.js 22 or newer (see the root `CLAUDE.md` for the commands). The print server uses `express` and `@napi-rs/canvas` and hands each label to Windows through PowerShell; there is no separate browser download.

### Label Format

- **Size:** 4 inches wide × 2 inches tall
- **Content:** see "What it does on club night" above
- **Print quality:** 203 DPI (the label printer's own)

## Limitations

- **Windows only**: the app requires Windows 10+ (a Raspberry Pi print station runs the server under CUPS)
- **Printer must be Windows-compatible**: Uses Windows printer drivers
- **TwoTimTwo.com structure**: If the site's HTML changes, the sync Worker's readers may need updates
- **Online only**: the server is reachable from this computer alone, and check-in, printing and settings all need the internet; with none, the desk uses the paper sheet

## Releases

The installer is built and released by GitHub Actions on Windows. Never create a release tag by hand: dispatch `printer-release.yml` with the version, as [CLAUDE.md](CLAUDE.md) ("Releasing the Windows app") describes. Users download from https://awana.kvbchurch.org/download/kvbc-awana, which serves the newest release named in `site/updates/printer/latest.yml`.

## Credits

Built with:
- [Electron](https://www.electronjs.org/) for the desktop app
- [React](https://react.dev/) for the UI
- [Vite](https://vitejs.dev/) for fast builds
- [Express.js](https://expressjs.com/) for the print server
- [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) for drawing the labels

## License

MIT

## Disclaimer

"Awana" and "Awana Clubs" are trademarks of Awana Clubs International, used here only to describe what this tool is for. Use at your own discretion.
