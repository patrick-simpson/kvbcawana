# Troubleshooting Guide

Having issues with KVBC Awana's label printing? This guide covers common problems and solutions. Settings are explained in [SETUP.md](docs/SETUP.md); the club-night checklist is [NIGHT-OF.md](docs/NIGHT-OF.md).

## Windows App (.exe) Issues

### SmartScreen "Windows protected your PC"

This is Windows being cautious about a new community-built app. The installer is not signed with a
paid certificate. Click **More info**, then **Run anyway** (the install steps are in the [README](README.md#install)). It only appears on first install.

If there is no **Run anyway** button, Windows 11's Smart App Control is probably blocking the installer. Ask a director first, then open Windows Security, App & browser control, Smart App Control settings, choose **Off** and run the installer again.

After that the app updates itself, including mid-club-night (how it does so is in [SETUP.md §1](docs/SETUP.md#1-first-start-and-updates)). If you'd rather it not surprise you, watch the tray menu: under App it shows "Update ready, restarting..." for the few seconds before it happens.

### Phones can't open the check-in page

Phones use **awana.kvbchurch.org/checkin** on any network. There is no address to find on the laptop, no PIN and no Wi-Fi setting any more: the print server listens only on the laptop itself (owner, 2026-10-11: online only), so an old bookmark to `http://<laptop-ip>:3456/phone` will not load. Send the phone to awana.kvbchurch.org/checkin instead. If that page itself will not load, the phone has no internet; check it is on the church Wi-Fi or mobile data.

**With no internet at the church** nothing checks in or prints: use the paper sheet ([NIGHT-OF.md](docs/NIGHT-OF.md#paper-sheet-when-the-internet-is-down)).

### A check-in made on TwoTimTwo's own page printed nothing

The "KVBC Kids Check-in Extension" prints that tag. The app keeps its folder (`%APPDATA%\awana-label-printer\chrome-extension`) up to date, but Chrome has to load it once: open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick that folder (a new or replacement laptop needs this). Do not remove it from `chrome://extensions`. After an app update that changes the extension, the app closes Chrome and opens it again so the new version loads.

### "Name tags cannot print. Another program is in the way: ..."

An older copy of the app, or a leftover part of it, is still running.
Click **Stop it** (**Leave it** changes nothing). When the app started with Windows there is no
such box, only a Windows notice: open KVBC Awana and press **Start printing**, and the box
comes. If it keeps coming back on every start of the computer, find what starts it in
Task Manager's **Startup apps** tab and turn it off.

### "Name tags are not printing." in the window

Press **Start printing**. If it says "Part of the app did not load", or a box comes up with
the title "KVBC Awana: the update needs repair", click **Repair now**: it gets the whole app again.
If neither helps, restart the computer, then send a director a photo of what the window
says under **For the owner**. Reinstalling the latest
release is safe: your roster and settings live in `%APPDATA%\awana-label-printer`, not in the
install folder. (That folder is still named after the app's pre-v5.9.0 name,
"Awana Label Printer": renaming it would orphan the data.)

---

## Phone check-in problems

**Phone can't open the page**: see [Phones can't open the check-in page](#phones-cant-open-the-check-in-page) above.

**A check-in worked but no label came out.** The label prints on the
laptop running KVBC Awana as a print server, signed in with the passphrase.
Check its tray icon is there and the settings page → Printing → At the
laptop has no warning; then reprint from Printing → *Reprint a name tag* (or the + menu on /checkin).

**Phone shows a kid as not checked in when they are (or vice versa).**
The page re-reads the list on its own, so check-ins made on other devices
(and undos made on TwoTimTwo) appear by themselves. If a phone seems frozen
anyway, its connection likely dropped; it catches up as soon as the check-in
website answers again.

**Asked to sign in.** The phone page signs in with the church passphrase (the
same word every screen types), not a PIN. "That is not the passphrase" means a
typo or an old one; too many wrong tries locks that phone out for a few minutes.

---

## Runtime Issues

### TwoTimTwo changed its pages

The check-in website reads TwoTimTwo's pages (its check-in page, the report, the
roster). If TwoTimTwo ships new markup, /checkin may stop loading the list or
check-ins may be refused with a reason. Use the paper sheet
([NIGHT-OF.md](docs/NIGHT-OF.md#paper-sheet-when-the-internet-is-down)) and
report it: the check-in website needs an update.

### Labels print but look wrong

**Problem:** Labels appear cut off, text is wrong size, or formatting is broken.

**Checklist:**
1. **Verify label size:** Settings → Printers → Your Printer → Preferences → Paper size should be **4×2 inches**
2. **Check printer driver:** Some printers need specific label-size drivers
3. **Test with a manual print:** Use Windows print dialog to test one label manually
4. **Check for paper jams:** Some printers fail silently

**Solution:** Set the printer's paper size to 4×2 inches in Windows, then print a test label from the settings page (Printing → At the laptop).

---

### "Connection refused" or "Server not reachable"

**Problem:** The settings page says the print server can't be reached.

**Solution:** Make sure the KVBC Awana app is running (its tray icon, near the clock). Launch it again from the desktop if the icon is missing. Open the settings page in Chrome on this same computer: opened on another device, *At the laptop* can only say to use the check-in computer.

---

### No label prints at all

**Problem:** Child checks in, but nothing happens: no print and no dialog.

**Debug steps:**
1. Is the KVBC Awana tray icon there, with the print role on? Launch it again if not.
2. Is the laptop signed in to the check-in website? The settings page → Printing →
   At the laptop → *This laptop's sign-in*.
3. The settings page → Printing → At the laptop shows the printer, its
   warnings and a list of the tags that failed tonight (shown only when one failed). **CHECK THE PRINTER** means a label
   was sent and its outcome is unknown: look, reprint if it is missing, then
   press *I looked at it* (settings page, Printing, At the laptop), or click the tray
   item that says Check the printer.

---

## General Debugging

The app's own window (click the KVBC Awana icon near the clock) says whether name tags can print, what is wrong, and what to do. Its page *For the owner* names the version, the printer, and the reason when the part that prints did not start. awana.kvbchurch.org/settings → Printing → At the laptop → *Run diagnostics* lists four checks: server running, printer detected, roster loaded, label drawn. The log of a computer is on the Computers part of awana.kvbchurch.org/settings → Screens: find the row for that computer, then *Show its log*. For a computer that prints, it is the app's own log, which has the print lines (from version 13; before that, a computer that only prints shows *Nothing yet*). For a computer that only runs a screen, it is the screen's log.

---

## Quick Checklist

Before getting help, verify:
- [ ] Windows 10+ is running
- [ ] Printer is connected and appears in Windows Settings
- [ ] Printer has paper
- [ ] The KVBC Awana app is running (tray icon)
- [ ] The laptop is signed in to the check-in website (the settings page → Printing → At the laptop)

## Still Stuck?

If none of these solutions work:

1. **Collect information:**
   - Screenshot of the error message
   - The settings page's Printing, At the laptop, *Run diagnostics* list
   - Windows printer name (Settings → Printers & scanners)

2. **Check the GitHub issues:** https://github.com/patrick-simpson/kvbcawana/issues
   - Your issue might already be documented

3. **Create a new issue** with the information above
