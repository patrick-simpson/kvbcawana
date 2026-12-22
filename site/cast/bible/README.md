# Scripture by reference: the Bible text, the reference parser, the lookup

## The text

- Version: the King James Version (KJV).
- It is in the public domain in the United States.
- Source, downloaded 2026-11-11:
  https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json
  (one JSON file of all 66 books).
- Cleaning: outer spaces trimmed. The source already had plain verse text, with no
  braces, pilcrows, Strong's numbers or HTML.
  2026-12-22: stray spaces around punctuation taken out of 4,316 verses ("Bless the
  LORD , O my soul" is now "Bless the LORD, O my soul"): spaces before `, . ; : ? ! )`
  and after `(`. Only spaces went: every verse was compared with the old one and no letter
  or mark changed. A verse already saved in a plan or a slideshow keeps the old spacing
  until it is looked up again.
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


## The ESV (owner 2026-11-29: "Add ESV via its free API", then "let's only use King James and ESV")

The dropdown is `SCRIPTURE_VERSIONS` in `shared/classroomRemote.js` (Cast, the Sparks remote)
and `JOURNEY_SCRIPTURE_VERSIONS` in `shared/journeyRemote.js` (the Journey remote): KJV, the
default, and the ESV. The ESV is Crossway's, copyrighted, NOT in this folder: the pages ask
the Worker (`GET /v1/scripture/esv`, worker/src/scripture.js), which asks api.esv.org with
the Worker secret ESV_API_KEY, and is read against the KJV's index. Crossway's terms
(api.esv.org): free for church use; "(ESV)" after every quotation (the label does it); the
notice (`ESV_NOTICE`, Crossway's words exactly), the 500-verse line (`ESV_NOTICE_LIMIT`), a
link to www.esv.org and to `/copyright/` on each page that shows the text, "esv.org" on the
TVs; never more than half of a book at a time (`overHalfABook`, the Worker checks too); an
ellipsis where verses are left out; under 500 verses kept in all (the Worker's cache 150,
saved buttons 120, the line-up 120). Tests `site/test/esv-terms.test.mjs`. (The BSB, WEB and ASV were added and taken out again the same
day; git history has them and their converter.)

## The page code

- `reference.js` (pure): `parseReference` (separate verses "John 3:16, 18", "Romans
  3:23; 6:23", across chapters "John 3:16-4:2", other books "John 3:16; Romans 6:23": the
  answer's `segments`), `passagePages` (pages of 650 characters, each verse's number in
  brackets: "[16]", "[4:1]", "[Romans 6:23]"), `suggest` (the autocomplete's words).
- `lookup.js`: a reference and a version in, the pages out (book files fetched once; the
  ESV through the Worker).
- `autocomplete.js`: the reference box's list of books and its verse hint (an ARIA combobox).

The build copies this folder's code and the King James text to the Cast site (`/bible/`),
`/classroom/bible/` (the Sparks remote) and `/journey/bible/` (the Journey remote and kiosk)
(site/build.mjs `copyBible`).

## Re-verify

From the repo root:

    node site/cast/bible/verify.mjs
    node --test site/test/cast-bible.test.mjs

`verify.mjs` checks 66 books, 1,189 chapters, 31,102 verses, some known verses, and that no
verse is empty, holds markup, or has a stray space by its punctuation.
