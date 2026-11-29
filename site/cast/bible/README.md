# Scripture by reference: the Bible text, the reference parser, the lookup

## The text

- Version: the King James Version (KJV).
- It is in the public domain in the United States.
- Source, downloaded 2026-11-11:
  https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json
  (one JSON file of all 66 books).
- Cleaning: outer spaces trimmed. The source already had plain verse text, with no
  braces, pilcrows, Strong's numbers or HTML.
- Files: `kjv/<NN>-<slug>.json`, NN = 01 to 66 in Protestant order, for example
  `kjv/43-john.json`. Each is one compact line:
  `{"book":"John","chapters":[["verse 1","verse 2",...],...]}`.
  Index 0 is chapter 1 and verse 1.
- `kjv/index.json` lists the 66 books as `{n, slug, file, name, chapters}`, where
  `chapters` is the number of verses in each chapter. A page can check a reference
  and find the file name without loading a book.

## The parser

`reference.js` is a pure ES module with no imports. It exports `BOOKS`,
`parseReference(text, index)`, `pagesFor(verses, from, opts)`, `fileFor(book)` and
`MAX_VERSES` (40).


## The other versions (owner 2026-11-29: "allow for the most common versions in a drop down. Default should be kjv")

The dropdown's order and names are `SCRIPTURE_VERSIONS` in `shared/classroomRemote.js`:
KJV (the default), ESV, BSB, WEB, ASV.

- **BSB**, Berean Standard Bible: dedicated to the public domain (2023). Source, downloaded
  2026-11-29: https://bereanbible.com/bsb.txt (tab separated, "Genesis 1:1<TAB>text").
  16 verses are in its footnotes, not its text (Matthew 17:21 and others): empty strings
  here, which pages skip.
- **WEB**, World English Bible (Protestant edition): public domain. Source, downloaded
  2026-11-29: https://ebible.org/Scriptures/engwebp_vpl.zip (`engwebp_vpl.txt`, "GEN 1:1 text").
  Its own numbering: Romans' closing praise is 14:24-26 (so Romans 14 has 26 verses);
  5 verses empty (Luke 17:36, Acts 8:37, 15:34, 24:7, Romans 16:25).
- **ASV**, American Standard Version (1901): public domain. Source, downloaded
  2026-11-29: https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/ASV.json.
  "[Selah" (its margin's Selah) made plain "Selah"; 16 verses empty, as the BSB's.
- **ESV**, English Standard Version: Crossway's, copyrighted, NOT in this folder. The pages
  ask the Worker (`GET /v1/scripture/esv`, worker/src/scripture.js), which asks
  api.esv.org with the Worker secret ESV_API_KEY. Crossway's terms (api.esv.org): free for
  church use; "(ESV)" after every quotation (the label does it); the notice
  (`ESV_NOTICE`) and a link to www.esv.org on each page that shows the text; at most 500
  verses at a time and kept.

Each version keeps its own numbering, so each folder has its own `index.json`; the ESV
(no folder) is read against the KJV's. `make-versions.mjs` makes the three folders from the
downloaded sources:

    node site/cast/bible/make-versions.mjs bsb.txt ASV.json engwebp_vpl.txt
    node site/cast/bible/verify.mjs

## The page code

- `reference.js` (pure): `parseReference` (separate verses "John 3:16, 18", "Romans
  3:23; 6:23", across chapters "John 3:16-4:2", other books "John 3:16; Romans 6:23": the
  answer's `segments`), `passagePages` (pages of 650 characters, each verse's number in
  brackets: "[16]", "[4:1]", "[Romans 6:23]"), `suggest` (the autocomplete's words).
- `lookup.js`: a reference and a version in, the pages out (book files fetched once; the
  ESV through the Worker).
- `autocomplete.js`: the reference box's list of books and its verse hint (an ARIA combobox).

The build copies this folder's code and the four versions to the Cast site (`/bible/`) and
to `/classroom/bible/` for the Sparks remote (site/build.mjs `copyBible`).

## Re-verify

From the repo root:

    node site/cast/bible/verify.mjs
    node --test site/test/cast-bible.test.mjs

`verify.mjs` checks every version: 66 books, 1,189 chapters, each version's verse count and
empty verses, John 3:16 and 11:35, no markup, and the King James spot checks.
