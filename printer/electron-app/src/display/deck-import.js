// Cast slides (KVBC Awana 12): a PowerPoint imported as EDITABLE slides, on the lobby
// computer with its own PowerPoint (owner 2026-11-29: "Import as editable slides";
// docs/CAST-SLIDES-FORMAT.md section 6 is the contract, section 1 the format made here).
//
// For every slide PowerPoint itself is asked, through COM, for each text box: where it is
// (points), its rotation, its vertical anchor, and each paragraph's alignment, line spacing
// and runs (text, font, size, bold, italic, underline, colour). Those text boxes are then
// hidden (a box with a fill or an outline keeps its shape and only loses its words) and
// PowerPoint exports the slide as a 1920x1080 PNG: the background picture, so pictures,
// shapes, charts, SmartArt and the theme look exactly as PowerPoint draws them, and the words
// on top can be changed. Text inside a group, a table or SmartArt stays in the picture (a
// warning says so), as do videos and sounds (a still), animations and transitions (dropped).
//
// PowerPoint is driven exactly as slides-local.js drives it (CLAUDE.md "Security hardening"):
// ONE fixed PowerShell script (-EncodedCommand), file paths only through environment
// variables (AWANA_DECK_IN, AWANA_DECK_DIR, AWANA_DECK_JSON), macros force-disabled, opened
// read-only from a copy in a fresh temp folder with no window, closed WITHOUT saving,
// PowerPoint quit only when it was not already running, a time-out that kills only a
// PowerPoint this run started, one PowerPoint job at a time (shared with slides-local's
// queue when display.js hands it over). The temp folder is deleted whatever happens. The
// log names counts, sizes and times only: never the file's name or anything in it.
'use strict';

const { spawn: realSpawn, execFile: realExecFile } = require('node:child_process');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { kindOf, magic, powerPointPids, killStrays, CLOSE_GRACE_MS } = require('./slides-local');
const { linksOutside } = require('./pptx-notes');

/** A PowerPoint the desk may hand over to import, at most. */
const DECK_FILE_MAX = 100 * 1024 * 1024;
const IMPORT_TIMEOUT_MS = 240000;
const STAGE_W = 1920;
const STAGE_H = 1080;
/** The format's limits (docs/CAST-SLIDES-FORMAT.md section 1; shared/castSlides.js cleans again). */
const SLIDES_MAX = 200;
const SLIDE_ITEMS_MAX = 60;
const PARAGRAPHS_MAX = 60;
const RUN_TEXT_MAX = 2000;
const NOTES_MAX = 4000;
const TITLE_MAX = 80;
const FONT_NAME_MAX = 60;
/** Self-hosted by Cast (site/cast/church/): always drawn, never warned about. */
const CHURCH_FONTS = ['Jost', 'Almarai'];

/**
 * The one PowerShell script, the same every time. It reads ONLY the environment for what
 * changes and prints:
 *   RUNNING:<0|1>  whether a PowerPoint was already running
 *   PID:<n>        a PowerPoint this script started (so a time-out can stop just that)
 *   SLIDE:<i>/<n>  progress
 *   DONE           the JSON and every PNG are written
 *   ERROR:<words>  what went wrong (exit 1)
 * The JSON (AWANA_DECK_JSON, UTF-8): { width, height, total, exportW, exportH, fonts[],
 * slides: [{ png, hidden, notes, warnings[], shapes: [{ left, top, width, height, rotation,
 * anchor, mL, mR, mT, mB, caps, paragraphs: [{ align, within, lineRule, bulletType,
 * bulletChar, bulletNumber, size, runs: [{ text, font, size, bold, italic, underline, rgb }] }] }] }] }
 * Open(file, ReadOnly msoTrue, Untitled msoFalse, WithWindow msoFalse); MsoTriState true = -1.
 * PowerShell variable names are case-blind: $slideW and $sw would be different, $W and $w not.
 */
const IMPORT_PS = String.raw`$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$before = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$wasRunning = $before.Count -gt 0
[Console]::Out.WriteLine('RUNNING:' + [int]$wasRunning)
$MAX_SLIDES = 200; $MAX_ITEMS = 60
function Num($v) { try { return [double]$v } catch { return 0 } }
function HasWords($shp) {
  try { return ($shp.HasTextFrame -eq -1 -and $shp.TextFrame.HasText -eq -1) } catch { return $false }
}
function GroupHasWords($grp) {
  try { for ($g = 1; $g -le $grp.GroupItems.Count; $g++) { if (HasWords $grp.GroupItems.Item($g)) { return $true } } } catch {}
  return $false
}
function TableHasWords($shp) {
  try {
    $tbl = $shp.Table
    for ($tr = 1; $tr -le $tbl.Rows.Count; $tr++) { for ($tc = 1; $tc -le $tbl.Columns.Count; $tc++) {
      if ($tbl.Cell($tr, $tc).Shape.TextFrame.HasText -eq -1) { return $true }
    } }
  } catch {}
  return $false
}
$fontNames = New-Object System.Collections.ArrayList
try {
  Add-Type -AssemblyName System.Drawing
  foreach ($fam in (New-Object System.Drawing.Text.InstalledFontCollection).Families) { [void]$fontNames.Add($fam.Name) }
} catch {}
foreach ($fontKey in @('HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts', 'HKCU:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts')) {
  try {
    $fontProps = Get-ItemProperty -Path $fontKey -ErrorAction Stop
    foreach ($fp in $fontProps.PSObject.Properties) { if ($fp.Name -notlike 'PS*') { [void]$fontNames.Add(($fp.Name -replace '\s*\([^)]*\)\s*$', '')) } }
  } catch {}
}
$pp = $null; $pres = $null; $oldSecurity = $null
try {
  $pp = New-Object -ComObject PowerPoint.Application
  if (-not $wasRunning) {
    foreach ($proc in @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue)) {
      if ($before -notcontains $proc.Id) { [Console]::Out.WriteLine('PID:' + $proc.Id) }
    }
  }
  $oldSecurity = $pp.AutomationSecurity
  $pp.AutomationSecurity = 3
  $pres = $pp.Presentations.Open($env:AWANA_DECK_IN, -1, 0, 0)
  $slideW = Num $pres.PageSetup.SlideWidth
  $slideH = Num $pres.PageSetup.SlideHeight
  if ([Math]::Abs($slideW / $slideH - 16 / 9) -lt 0.01) { $exportW = 1920; $exportH = 1080 }
  else {
    $fit = [Math]::Min(1920 / $slideW, 1080 / $slideH)
    $exportW = [int][Math]::Round($slideW * $fit); $exportH = [int][Math]::Round($slideH * $fit)
  }
  $majorFont = ''; $minorFont = ''
  try { $majorFont = [string]$pres.SlideMaster.Theme.ThemeFontScheme.MajorFont.Item(1).Name } catch {}
  try { $minorFont = [string]$pres.SlideMaster.Theme.ThemeFontScheme.MinorFont.Item(1).Name } catch {}
  $total = $pres.Slides.Count
  $count = [Math]::Min($total, $MAX_SLIDES)
  $slides = New-Object System.Collections.ArrayList
  for ($si = 1; $si -le $count; $si++) {
    [Console]::Out.WriteLine('SLIDE:' + $si + '/' + $count)
    $sld = $pres.Slides.Item($si)
    $warn = New-Object System.Collections.ArrayList
    $shapes = New-Object System.Collections.ArrayList
    $toHide = New-Object System.Collections.ArrayList
    $toClear = New-Object System.Collections.ArrayList
    for ($k = 1; $k -le $sld.Shapes.Count; $k++) {
      try {
        $shp = $sld.Shapes.Item($k)
        if ($shp.Visible -ne -1) { continue }
        $kind = [int]$shp.Type
        if ($kind -eq 6) { if (GroupHasWords $shp) { [void]$warn.Add('group') }; continue }
        $isTable = $false; try { $isTable = ($shp.HasTable -eq -1) } catch {}
        if ($isTable) { if (TableHasWords $shp) { [void]$warn.Add('table') }; continue }
        $isSmart = $false; try { $isSmart = ($shp.HasSmartArt -eq -1) } catch {}
        if ($isSmart) { [void]$warn.Add('smartart'); continue }
        if ($kind -eq 16) { [void]$warn.Add('media'); continue }
        if (-not (HasWords $shp)) { continue }
        if ($shapes.Count -ge $MAX_ITEMS) { [void]$warn.Add('items'); continue }
        $tf = $shp.TextFrame
        $range = $tf.TextRange
        $paras = New-Object System.Collections.ArrayList
        $pc = $range.Paragraphs().Count
        for ($pa = 1; $pa -le $pc; $pa++) {
          $para = $range.Paragraphs($pa, 1)
          $pf = $para.ParagraphFormat
          $bType = 0; $bChar = 0; $bNum = 0
          try { if ($pf.Bullet.Visible -eq -1) { $bType = [int]$pf.Bullet.Type; $bChar = [int]$pf.Bullet.Character; $bNum = [int]$pf.Bullet.Number } } catch {}
          $runs = New-Object System.Collections.ArrayList
          $rc = $para.Runs().Count
          for ($ri = 1; $ri -le $rc; $ri++) {
            $run = $para.Runs($ri, 1); $rf = $run.Font
            $fname = [string]$rf.Name
            if ($fname -like '+mj*') { $fname = $majorFont } elseif ($fname -like '+mn*') { $fname = $minorFont }
            [void]$runs.Add(@{ text = [string]$run.Text; font = $fname; size = (Num $rf.Size); bold = [int]$rf.Bold; italic = [int]$rf.Italic; underline = [int]$rf.Underline; rgb = [int]$rf.Color.RGB })
          }
          [void]$paras.Add(@{ align = [int]$pf.Alignment; within = (Num $pf.SpaceWithin); lineRule = [int]$pf.LineRuleWithin; bulletType = $bType; bulletChar = $bChar; bulletNumber = $bNum; size = (Num $para.Font.Size); runs = $runs })
        }
        $caps = 0; try { $caps = [int]$shp.TextFrame2.TextRange.Font.Allcaps } catch {}
        [void]$shapes.Add(@{ left = (Num $shp.Left); top = (Num $shp.Top); width = (Num $shp.Width); height = (Num $shp.Height); rotation = (Num $shp.Rotation); anchor = [int]$tf.VerticalAnchor; mL = (Num $tf.MarginLeft); mR = (Num $tf.MarginRight); mT = (Num $tf.MarginTop); mB = (Num $tf.MarginBottom); caps = $caps; paragraphs = $paras })
        $drawn = $false
        try { if ($shp.Fill.Visible -eq -1 -and $shp.Fill.Transparency -lt 1) { $drawn = $true } } catch {}
        try { if ($shp.Line.Visible -eq -1) { $drawn = $true } } catch {}
        if ($drawn) { [void]$toClear.Add($shp) } else { [void]$toHide.Add($shp) }
      } catch { [void]$warn.Add('shape-error') }
    }
    foreach ($h in $toHide) { $h.Visible = 0 }
    foreach ($c in $toClear) {
      try { $c.TextFrame.AutoSize = 0 } catch {}
      $c.TextFrame.TextRange.Text = ''
    }
    try { if ($sld.TimeLine.MainSequence.Count -gt 0) { [void]$warn.Add('animation') } } catch {}
    try { if ($sld.SlideShowTransition.EntryEffect -ne 0) { [void]$warn.Add('transition') } } catch {}
    $notes = ''
    try {
      $phs = $sld.NotesPage.Shapes.Placeholders
      for ($q = 1; $q -le $phs.Count; $q++) {
        $ph = $phs.Item($q)
        if ($ph.PlaceholderFormat.Type -eq 2) { $notes = [string]$ph.TextFrame.TextRange.Text; break }
      }
    } catch {}
    $png = 'slide-' + $si.ToString('000') + '.png'
    $sld.Export((Join-Path $env:AWANA_DECK_DIR $png), 'PNG', $exportW, $exportH)
    [void]$slides.Add(@{ png = $png; hidden = [int]$sld.SlideShowTransition.Hidden; notes = $notes; warnings = $warn; shapes = $shapes })
  }
  $out = @{ width = $slideW; height = $slideH; total = $total; exportW = $exportW; exportH = $exportH; fonts = $fontNames; slides = $slides }
  $json = ConvertTo-Json -InputObject $out -Depth 12 -Compress
  [IO.File]::WriteAllText($env:AWANA_DECK_JSON, $json, (New-Object System.Text.UTF8Encoding $false))
  [Console]::Out.WriteLine('DONE')
} catch {
  [Console]::Out.WriteLine('ERROR:' + ($_.Exception.Message -replace '\s+', ' '))
  exit 1
} finally {
  if ($pres) { try { $pres.Saved = -1 } catch {}; try { $pres.Close() } catch {}; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pres) }
  if ($pp) {
    if ($null -ne $oldSecurity) { try { $pp.AutomationSecurity = $oldSecurity } catch {} }
    if (-not $wasRunning) { try { $pp.Quit() } catch {} }
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp)
  }
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}`;

class ImportFailure extends Error {
  /** @param {string} reason @param {string} message */
  constructor(reason, message) { super(message); this.reason = reason; }
}

/** Bytes from the bridge (a Uint8Array, an ArrayBuffer or a Buffer), or null. @param {unknown} v */
function asBytes(v) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return null;
}

/** PowerPoint's Color.RGB (0x00BBGGRR) as '#rrggbb'. @param {unknown} v */
function bgrToHex(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return '#000000';
  const r = n & 0xff; const g = (n >> 8) & 0xff; const b = (n >> 16) & 0xff;
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Points to stage pixels: ONE uniform scale and the offsets that centre the slide. A 16:9
 * deck fills the stage (x, y, w, h = pt * 1920 / width; font px = pt * 1080 / height, the
 * same number); any other shape is fitted whole (the background then 'contain').
 * @param {number} width @param {number} height points
 */
function stageScale(width, height) {
  const w = Number(width) > 0 ? Number(width) : 960;
  const h = Number(height) > 0 ? Number(height) : 540;
  const wide = Math.abs(w / h - 16 / 9) < 0.01;
  const s = wide ? STAGE_W / w : Math.min(STAGE_W / w, STAGE_H / h);
  return { s, ox: wide ? 0 : (STAGE_W - w * s) / 2, oy: wide ? 0 : (STAGE_H - h * s) / 2, wide };
}

const round1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const VALIGN = { 1: 'top', 2: 'top', 3: 'middle', 4: 'bottom', 5: 'bottom' };
const ALIGN = { 1: 'left', 2: 'center', 3: 'right', 4: 'justify', 5: 'justify', 6: 'justify', 7: 'justify' };
const PLAIN_BULLETS = new Set(['•', '–', '-', '—', '·', '○', '■', '□', '►', '▪', '➢', '✓', '*', '>']);
const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

const WARNINGS = {
  group: 'A text box inside a group stays part of the picture (it cannot be edited).',
  table: 'Text in a table stays part of the picture.',
  smartart: 'SmartArt stays part of the picture.',
  media: 'A video or sound on this slide stays a still picture.',
  animation: 'Animations were left out.',
  transition: 'The slide transition was left out.',
  items: `Only the first ${SLIDE_ITEMS_MAX} text boxes are editable; the rest stay part of the picture.`,
  'shape-error': 'A text box could not be read and stays part of the picture.',
};

/** The bullet PowerPoint draws, as plain text ('' when none). */
function bulletText(p) {
  const type = Number(p.bulletType) || 0;
  if (type === 2) return `${Number(p.bulletNumber) || 1}. `;
  if (type === 0) return '';
  const ch = String.fromCharCode(Number(p.bulletChar) || 0x2022);
  return `${PLAIN_BULLETS.has(ch) ? ch : '•'} `;
}

/**
 * One text box (as the script read it) -> a text item of the format (id left empty), or null
 * when nothing is left. `note(words)` adds a warning to the slide; `fontSeen(name)` lists fonts.
 */
function textItem(shape, scale, note, fontSeen) {
  const { s, ox, oy } = scale;
  const mL = Number(shape.mL) || 0; const mR = Number(shape.mR) || 0;
  const mT = Number(shape.mT) || 0; const mB = Number(shape.mB) || 0;
  let cut = false;
  // Paragraphs: runs cleaned and split at PowerPoint's line breaks (vertical tab) into paragraphs.
  /** @type {{ align: string, runs: any[], lineHeight: number | null }[]} */
  const paras = [];
  for (const p of list(shape.paragraphs)) {
    const align = ALIGN[Number(p.align)] || 'left';
    const ptSize = Number(p.size) > 0 ? Number(p.size) : 18;
    let lineHeight = null;
    const within = Number(p.within);
    if (within > 0) lineHeight = Number(p.lineRule) === -1 ? within * 1.2 : within / ptSize;
    let cur = { align, runs: [], lineHeight };
    const bullet = bulletText(p);
    const runs = list(p.runs);
    if (bullet) {
      const first = runs[0] || {};
      cur.runs.push({ ...first, text: bullet });
    }
    for (const r of runs) {
      const pieces = String(r.text ?? '').replace(/[\r\n]+$/g, '').replace(/\r\n?|\n/g, '\u000b').split('\u000b');
      pieces.forEach((text, i) => {
        if (i > 0) { paras.push(cur); cur = { align, runs: [], lineHeight }; }
        if (text) cur.runs.push({ ...r, text });
      });
    }
    if (!cur.runs.length) cur.runs.push({ text: '', font: runs[0]?.font, size: ptSize, rgb: runs[0]?.rgb });
    paras.push(cur);
  }
  if (paras.length > PARAGRAPHS_MAX) { paras.length = PARAGRAPHS_MAX; cut = true; }
  const all = paras.flatMap((p) => p.runs);
  if (!all.some((r) => r.text && r.text.trim())) return null;

  // The item's own font, size and colour: the ones carrying the most characters.
  const most = (key) => {
    const tally = new Map();
    for (const r of all) tally.set(key(r), (tally.get(key(r)) || 0) + Math.max(1, r.text.length));
    return [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };
  const fontOf = (r) => String(r.font || '').trim().slice(0, FONT_NAME_MAX) || 'Jost';
  const pxOf = (r) => round1(clamp((Number(r.size) > 0 ? Number(r.size) : 18) * s, 8, 600));
  const font = most(fontOf);
  const size = most(pxOf);
  const color = most((r) => bgrToHex(r.rgb));
  const textRuns = all.filter((r) => r.text.trim());
  const allBold = textRuns.length > 0 && textRuns.every((r) => Number(r.bold) === -1);
  const lh = paras.find((p) => p.lineHeight)?.lineHeight;

  const paragraphs = paras.map((p) => {
    const out = [];
    for (const r of p.runs) {
      let text = r.text;
      if (text.length > RUN_TEXT_MAX) { text = text.slice(0, RUN_TEXT_MAX); cut = true; }
      const run = { text };
      if (!allBold && Number(r.bold) === -1) run.bold = true;
      if (Number(r.italic) === -1) run.italic = true;
      if (Number(r.underline) === -1) run.underline = true;
      const c = bgrToHex(r.rgb); if (c !== color) run.color = c;
      const px = pxOf(r); if (px !== size) run.size = px;
      const f = fontOf(r); if (f !== font) run.font = f;
      if (r.font) fontSeen(f);
      // Runs PowerPoint split for its own reasons (spelling, edits) join back up.
      const last = out[out.length - 1];
      const same = last && ['bold', 'italic', 'underline', 'color', 'size', 'font'].every((k) => last[k] === run[k]);
      if (same && last.text.length + text.length <= RUN_TEXT_MAX) last.text += text;
      else out.push(run);
    }
    return { align: p.align, runs: out };
  });
  fontSeen(font);
  if (cut) note(`Some text was cut to fit (${RUN_TEXT_MAX} characters a run, ${PARAGRAPHS_MAX} paragraphs a box).`);

  const x = ox + ((Number(shape.left) || 0) + mL) * s;
  const y = oy + ((Number(shape.top) || 0) + mT) * s;
  const w = Math.max(4, ((Number(shape.width) || 0) - mL - mR) * s);
  const h = Math.max(4, ((Number(shape.height) || 0) - mT - mB) * s);
  let rotate = Number(shape.rotation) || 0;
  if (rotate > 180) rotate -= 360;
  const item = {
    id: '', kind: 'text', x: round1(x), y: round1(y), w: round1(w), h: round1(h),
    valign: VALIGN[Number(shape.anchor)] || 'top',
    font, size, weight: allBold ? 700 : 400, color,
    lineHeight: Math.round(clamp(lh || 1.2, 0.6, 3) * 100) / 100,
    letterSpacing: 0,
    paragraphs,
  };
  if (rotate) item.rotate = round1(clamp(rotate, -360, 360));
  if (Number(shape.caps) === -1) item.caps = true;
  return item;
}

/** Is a font on this computer (or one Cast always has)? @param {Set<string>} installed */
function fontHere(name, installed) {
  const n = String(name || '').trim().toLowerCase();
  if (!n || CHURCH_FONTS.some((f) => f.toLowerCase() === n)) return true;
  if (installed.has(n)) return true;
  for (const f of installed) if (f.startsWith(`${n} `)) return true; // "Bebas Neue Regular"
  return false;
}

/** The deck's title from the file's name. @param {unknown} name */
function titleFrom(name) {
  const base = String(name || '').split(/[\\/]/).pop().replace(/\.[a-z]+$/i, '').replace(/\s+/g, ' ').trim();
  return (base || 'Imported slides').slice(0, TITLE_MAX);
}

/**
 * What the script read -> { deck, report }. Pure (the PNGs are read by the caller).
 * @param {any} raw the script's JSON @param {{ name?: string }} [o]
 */
function deckFromPowerPoint(raw, { name } = {}) {
  const scale = stageScale(raw && raw.width, raw && raw.height);
  const installed = new Set(list(raw && raw.fonts).map((f) => String(f).trim().toLowerCase()).filter(Boolean));
  const warnedFonts = new Set();
  const slides = [];
  const report = [];
  const rawSlides = list(raw && raw.slides).slice(0, SLIDES_MAX);
  rawSlides.forEach((rs, i) => {
    const warnings = [];
    const note = (w) => { if (!warnings.includes(w)) warnings.push(w); };
    if (i === 0 && !scale.wide) note('This slideshow is not 16:9: it is shown whole with black bars at the sides.');
    if (i === rawSlides.length - 1 && Number(raw.total) > rawSlides.length) note(`Only the first ${SLIDES_MAX} slides were imported (this file has ${Number(raw.total)}).`);
    const fontSeen = (f) => {
      if (warnedFonts.has(f) || fontHere(f, installed)) return;
      warnedFonts.add(f);
      note(`'${f}' is not on this computer: drawn in Jost`);
    };
    for (const code of list(rs.warnings)) if (WARNINGS[code]) note(WARNINGS[code]);
    const items = [];
    for (const shape of list(rs.shapes)) {
      if (items.length >= SLIDE_ITEMS_MAX) { note(WARNINGS.items); break; }
      const item = textItem(shape, scale, note, fontSeen);
      if (item) items.push(item);
    }
    const slide = { background: scale.wide ? { fit: 'cover' } : { color: '#000000', fit: 'contain' }, items };
    const notes = String(rs.notes ?? '').replace(/\r\n?|\u000b/g, '\n').trim().slice(0, NOTES_MAX);
    if (notes) slide.notes = notes;
    if (Number(rs.hidden) === -1) slide.hidden = true;
    slides.push(slide);
    report.push({ slide: i + 1, warnings });
  });
  return { deck: { v: 1, title: titleFrom(name), slides }, report };
}

const isPng = (b) => b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
/** A PNG's size from its IHDR. @param {Uint8Array} b */
function pngSize(b) {
  if (!isPng(b)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/**
 * @param {{
 *   log?: (...parts: any[]) => void,
 *   tempDir?: string,
 *   spawn?: typeof realSpawn,
 *   kill?: (pid: number) => void,
 *   powerPointAvailable?: () => Promise<boolean>,
 *   queued?: <T>(fn: () => Promise<T>) => Promise<T>,
 *   timeoutMs?: number,
 *   listPowerPoint?: () => Promise<number[] | null>,
 *   closeGraceMs?: number,
 *   confirmOldPpt?: (name: string) => Promise<boolean> | boolean,
 * }} [deps]
 */
function createDeckImport(deps = {}) {
  const log = deps.log || (() => {});
  const spawn = deps.spawn || realSpawn;
  const kill = deps.kill || ((pid) => process.kill(pid));
  const tempDir = deps.tempDir || os.tmpdir();
  const powerPointAvailable = deps.powerPointAvailable || (async () => process.platform === 'win32');
  const listPowerPoint = deps.listPowerPoint || (() => powerPointPids(realExecFile, process.platform));
  const closeGraceMs = deps.closeGraceMs ?? CLOSE_GRACE_MS;
  let chain = Promise.resolve();
  const queued = deps.queued || ((fn) => {
    const run = chain.then(fn, fn);
    chain = run.then(() => {}, () => {});
    return run;
  });

  /** One PowerShell run: resolves when DONE was printed and the process ended well.
   * `before`: the POWERPNT ids running before it started (slides-local.js powerPointPids). */
  function runScript(env, timeoutMs, before = null) {
    return new Promise((resolve, reject) => {
      const encoded = Buffer.from(IMPORT_PS, 'utf16le').toString('base64');
      let child;
      try {
        child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
      } catch (err) { reject(new ImportFailure('convert', `PowerShell could not start: ${err && err.message}`)); return; }
      const ours = new Set();
      let done = false;
      let out = '';
      let err = '';
      let running = '';
      let timedOut = false;
      let settled = false;
      let graceTimer = null;
      const timer = setTimeout(async () => {
        timedOut = true;
        for (const pid of ours) { try { kill(pid); } catch { /* already gone */ } }
        if (!ours.size) await killStrays({ running, before, list: listPowerPoint, kill, log, what: 'deck import' });
        try { child.kill(); } catch { /* gone */ }
      }, timeoutMs);
      const line = (l) => {
        if (l.startsWith('PID:')) { const pid = Number(l.slice(4)); if (Number.isInteger(pid) && pid > 0) ours.add(pid); }
        else if (l === 'DONE') done = true;
        else if (l.startsWith('ERROR:') && !err) err = l.slice(6);
        else if (l.startsWith('RUNNING:')) { running = l.slice(8); log('deck import: PowerPoint was', l === 'RUNNING:1' ? 'already open' : 'not open'); }
      };
      child.stdout?.setEncoding?.('utf8');
      child.stdout?.on('data', (chunk) => {
        out += String(chunk);
        let nl;
        while ((nl = out.indexOf('\n')) >= 0) { line(out.slice(0, nl).trim()); out = out.slice(nl + 1); }
      });
      child.stderr?.on('data', () => { /* PowerShell's own noise; the script prints ERROR: */ });
      child.on('error', (e) => { settled = true; clearTimeout(timer); clearTimeout(graceTimer); reject(new ImportFailure('convert', `PowerShell failed: ${e && e.message}`)); });
      // Decided on 'close', once every line is read (IP-20261202-14), as slides-local.js does.
      const finish = (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(graceTimer);
        if (out.trim()) { line(out.trim()); out = ''; }
        if (timedOut) reject(new ImportFailure('timeout', 'PowerPoint took too long.'));
        else if (code === 0 && done) resolve();
        else reject(new ImportFailure('convert', `PowerPoint could not read the slides (exit ${code}). ${err.replace(/\s+/g, ' ').slice(0, 300)}`));
      };
      child.on('exit', (code) => { if (!settled) graceTimer = setTimeout(() => finish(code), closeGraceMs); });
      child.on('close', (code) => finish(code));
    });
  }

  /**
   * The desk's PowerPoint as editable slides:
   * { ok: true, deck, backgrounds: Buffer[] (PNG, one a slide), report } | { ok: false, reason }.
   * @param {unknown} bytes @param {unknown} name @param {{ timeoutMs?: number }} [o]
   */
  async function importDeck(bytes, name, { timeoutMs = deps.timeoutMs || IMPORT_TIMEOUT_MS } = {}) {
    const b = asBytes(bytes);
    const kind = kindOf(name);
    if (!b || !kind || magic(b) !== (kind === 'ppt' ? 'ole' : 'zip')) return { ok: false, reason: 'type' };
    if (b.length > DECK_FILE_MAX) return { ok: false, reason: 'too-big' };
    // A picture or object linked to \\server\file would make Windows connect out while
    // PowerPoint draws it (IP-20261202-02): a .pptx or .odp that links outside itself is not
    // opened; the desk says why (reason 'linked', site/cast/desk/slides/import.js importWords).
    // An old binary .ppt cannot be checked for such links, so the person is asked first
    // (owner 2026-12-07, PRT2-SEC-01): no way to ask, or anything but a yes, means it is not opened.
    if (kind === 'ppt') {
      let yes = false;
      try { yes = typeof deps.confirmOldPpt === 'function' && (await deps.confirmOldPpt(String(name || ''))) === true; } catch { yes = false; }
      if (!yes) { log('deck import: an old .ppt was not confirmed; not opened'); return { ok: false, reason: 'cancelled' }; }
    }
    if (kind !== 'ppt' && linksOutside(b)) { log('deck import: the file links outside itself; not opened'); return { ok: false, reason: 'linked' }; }
    try {
      return await queued(async () => {
        if (!(await powerPointAvailable())) throw new ImportFailure('no-powerpoint', 'PowerPoint is not installed here.');
        const dir = await fsp.mkdtemp(path.join(tempDir, 'kvbc-deck-'));
        try {
          const input = path.join(dir, `in.${kind}`);
          const outDir = path.join(dir, 'out');
          const json = path.join(dir, 'deck.json');
          await fsp.mkdir(outDir);
          await fsp.writeFile(input, b);
          const before = await listPowerPoint();
          const started = Date.now();
          await runScript({ AWANA_DECK_IN: input, AWANA_DECK_DIR: outDir, AWANA_DECK_JSON: json }, timeoutMs, before);
          const raw = JSON.parse((await fsp.readFile(json, 'utf8')).replace(/^﻿/, ''));
          const { deck, report } = deckFromPowerPoint(raw, { name });
          const backgrounds = [];
          for (const rs of list(raw.slides).slice(0, deck.slides.length)) {
            const file = String(rs.png || '');
            if (!/^slide-\d{3}\.png$/.test(file)) throw new ImportFailure('convert', 'A slide picture is missing.');
            const png = await fsp.readFile(path.join(outDir, file));
            if (!isPng(png)) throw new ImportFailure('convert', 'PowerPoint made a slide picture that is not a PNG.');
            backgrounds.push(png);
          }
          if (!deck.slides.length) throw new ImportFailure('empty', 'The file has no slides.');
          log(`deck import: ${deck.slides.length} slides, ${deck.slides.reduce((n, s) => n + s.items.length, 0)} text boxes, ${backgrounds.reduce((n, p) => n + p.length, 0)} bytes of pictures in ${Date.now() - started} ms`);
          return { ok: true, deck, backgrounds, report };
        } finally {
          await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => log('deck import: could not delete the working folder'));
        }
      });
    } catch (e) {
      const reason = e instanceof ImportFailure ? e.reason : 'convert';
      log('deck import: not imported:', reason, e && e.message);
      return { ok: false, reason };
    }
  }

  return { importDeck };
}

module.exports = {
  createDeckImport, deckFromPowerPoint, textItem, stageScale, bgrToHex, fontHere, titleFrom, pngSize,
  IMPORT_PS, DECK_FILE_MAX, IMPORT_TIMEOUT_MS, SLIDES_MAX, SLIDE_ITEMS_MAX, ImportFailure,
};
