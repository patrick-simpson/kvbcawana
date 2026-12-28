# Race sheet files (site/grandprix/sheet/)

Loaded only when the leaders' race sheets are made (shared/raceSheet.js: for the print job after a sign-up, or on the leaders' card), from this site, never a CDN.

| File | From | Licence |
|---|---|---|
| `pdf-lib.min.js` | pdf-lib 1.17.1 (npm), `dist/pdf-lib.min.js` | MIT (`LICENSE-pdf-lib.md`) |
| `fontkit.umd.min.js` | @pdf-lib/fontkit 1.1.1 (npm), `dist/fontkit.umd.min.js` | MIT |
| `qrcode.js` | qrcode-generator 1.4.4 (npm), `qrcode.js` | MIT |
| `Figtree-Regular.ttf`, `-Bold.ttf`, `-Black.ttf` | the brand kit's `shared/brand/fonts/Figtree-Variable.ttf`, instanced at 400/700/900 and subset to Latin with fontTools | SIL OFL 1.1 (`shared/brand/fonts/OFL-Figtree.txt`) |
| `CaveatBrush.ttf` | Caveat Brush (Google Fonts), subset to the sheet's few brush words | SIL OFL 1.1 (`site/grandprix/fonts/OFL-CaveatBrush.txt`) |

Update by replacing the file from the named package version and running the race sheet tests.
