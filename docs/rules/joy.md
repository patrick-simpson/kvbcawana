# The joyful moves

Part of the project rules (index in the root `CLAUDE.md`). Read this before adding or changing anything that moves on an Awana screen for fun: a name that is tossed, a number that turns over, a marble. How each screen draws its own moves is in that app's file; this one is what they all share, `shared/joy.js`.

## What the owner said

- 2026-12-22: "I would also like the awana displays all around to have more joyful and kid friendly animations throughout." And: "I don't want characters added to the screens."
- The same evening, about another project: "There's too much on the screen and it feels cluttered."
- 2026-12-23, after watching the demo: "I like all eight of the moves you suggested". So the timing and look of the demo ARE the decision. The numbers in `joy.js` are the demo's, and `shared/joy.test.js` holds them. Do not tune them without showing the owner.

What that means every time:

- **No characters, animals, faces or creatures are ever added.** Cubbie, Sparky and the club marks stay exactly as they are.
- **One thing at a time, in an empty place, then still.** Every move ends on the picture the screen shows without it, to the pixel.
- **Calm moments stay calm**: the pledges, prayer, the lesson, Scripture, a notice, the pickup board.
- **Volunteers do nothing.** No button, no setting.

## The eight moves

| | Move | Where | Made of |
|---|---|---|---|
| 1 | The name gets tossed and caught | Lobby TV (and the Journey room by day, which shows the lobby) | `toss` |
| 2 | The number tips over | all five screens | `tip`, `tipPlate`, `createCount` |
| 3 | The name built letter by letter | classroom, Cubbies and Sparks | `pushUp`, `nudge` |
| 4 | Big paper at six o'clock | gym projector (the other rooms copy it) | `flutter`, `toss` |
| 5 | Make room for a friend | Journey room, Journey and Trek | `shove`, `toss` |
| 6 | Tossed up to the count | check-in desk | `follow`, then move 2 |
| 7 | The marble | Journey room's waiting screen, Trek's card | `rollPath` |
| 8 | The drop of paint | Lobby TV | the lobby's own drawing, on the same curves |

Three more were on paper (the minute lands, good night letters, hoops). The owner has not seen them and they are not built. Show the owner first.

## Two voices

| | Little ones (lobby, Cubbies, Sparks) | Older rooms (Journey, Trek, the gym during games) |
|---|---|---|
| Landing | squashes, two small rebounds | stops dead, gives 2% at most |
| Letters | each on its own | whole words |
| Length | up to 5 s | under 1 s, except the marble |
| Shapes round it | three dots at most | none |

A sixteen year old should see something neat, not something cute.

## `shared/joy.js`

It **imports nothing**, on purpose. `shared/motion.js` reads `tokens.json`, which needs a bundler, and the classroom, Journey and the desk are plain pages. `lobby/src/lib/squish.js` lives in the lobby, where the projector may not reach. So the kit's curves and times and the squish's spring are written out in `joy.js`, and the test compares them with `shared/brand/tokens.json` and `squish.js`. If that test fails, the kit changed: decide what the moves should do, do not just copy the number.

A move is a **track**: plain numbers, `{ dur, x, y, rotate, scaleX, scaleY, opacity }`, each a list of `[ms, value, curve]`. `asFramer(track)` turns it into what the lobby and the projector use, `asWaapi(track)` into what `element.animate()` uses. Lengths are in the caller's unit, usually `u`, 1% of the screen's width. `asWaapi` leaves out the frames a straight line already gives, by at most an eighth of a pixel (`far: 0.5` for the 24 papers, half a pixel). Say the unit in px if you can (`(n) => n * u + 'px'`): then it knows how big one is.

Each of these has a test:

- The last key of every track is the thing at rest: 0, 0, 0, 1, 1, 1.
- Waiting is a held first key (`after()`), never `initial` plus a delay (`lobby.md`, the M rule).
- Only transform and opacity come out.
- Random numbers come from a seed, never `Math.random()`.
- What is squashed is on the ground for as long as it is squashed.

Times (ms): toss 180 dip, 300 up, 80 hang, 260 down; letters up from an edge 230 and 120, 115 apart; tip 850, and on every tenth child a second turn that starts at 950 (1800 in all); shove 330 in, 150 pressed, 180 push; along a line 640, the last stretch 175. The rest are the kit's own.

**The number** (`createCount`, one copy of these rules for five screens): the units turn first, the tens 80 later, and only digits that changed. Several children at once are one turn, straight to the newest number. A number going down just changes (someone undid a check-in), and so does the first number a screen gets. One screen never starts two turns within 2 s. The turning copy is `aria-hidden` over the real text and goes at the end. Never on the pickup board's numbers.

## The director: one on each screen

```js
const joy = createDirector({
  still: () => lowPower || reducedMotion,
  places: { name: () => true, wave: () => !cardIsUp },   // is each place empty now?
  calm: ({ id, place, kind, size }) => boolean,          // this screen's list, below
  store: { get: () => JSON.parse(localStorage.getItem(KEY)), set: (v) => localStorage.setItem(KEY, JSON.stringify(v)) },
});
joy.offer({ id: 'marble', place: 'wave', ms: 5900, kind: 'idle', play: (piece) => { piece.keep(el); piece.at(4950, sink); }, leave, end });
```

1. **One thing at a time.** While something plays, `offer` answers false. The one thing that waits is a number: it turns after what is playing, once, to the newest count.
2. **A child beats an idle piece.** The idle piece gets 280 ms to leave (`leave`), and the name starts at once. A name never waits for a joke.
3. **It knows the empty places.** The piece names its place. Not empty, or not a place it knows: no piece.
4. **It is quiet in calm moments.** It asks `calm()` before a start and ten times a second while a piece plays. `tick()` makes it look at once.
5. **Big moments once a night.** `size: 'big'` is remembered in the store as a date and the piece's name, never anything about a child. Each screen has its own store key: all our pages share one browser storage.
6. **Off means finished, not missing.** Under `?lowPower=1` or reduced motion every `offer` is false. When it answers false nothing is called: **the page must already show the finished picture**, or show it then.
7. **Nothing leaks.** One timer for each piece. Hand every element and animation a piece makes to `piece.keep()` and it is taken away at the end, however it ends. No endless loop.
8. **It never breaks the screen.** An error inside a piece is caught and what it kept is taken away. Nothing is written to the console, because a message could hold a child's name.

When `offer` answers true, `end(why)` is called exactly once (a waiting number whose place is taken by a newer one is not told; `createCount` looks after that). `longer(id, ms)` keeps a piece going when more joins it (the desk's squares).

- If the page tests with its own clock, `now` must answer milliseconds.
- `ms` counts from when `play` is through. An animation starts a frame or two after that, so give a piece 50 ms more than its longest track, or its very end is cut.
- `play`, `leave` and the steps of `at()` are ordinary functions, not `async`: an error after an `await` is out of the director's sight, and the browser writes it to the console.
- With React: one director for the page, made outside the components. A part of the page that goes away calls `done(id)` for its own piece, and only then: calling `done('count')` each time the count changes throws the waiting number away. A big piece taken back within a tenth of a second does not count as played, because strict mode mounts everything twice.
- The desk's count is knocked up at 714 and rings for 450, which is longer than the square's own piece (740), and the number turns inside it (774). Do not `keep()` the knock, or it stops short when the square is gone: let it run out by itself (`fill: 'none'`), and when the number turns add what is left of it to the plate's move with `together()`, as the demo did. Two animations on one `transform` do not add up: the later one wins, and the count would jump.
- A count can arrive a moment before the name of the same child. Then hold `count.set()` back a moment, or the name cuts the number's turn short and it just changes.
- A page in a frame has the same browser storage as the page round it. The opening ceremony the other rooms copy (`countdown.html?mirror=1`) is one: give a copy its own store key, or on a computer that shows both, one of them never gets the big paper.
- Where a page shows the lobby in a frame, only the framed lobby's director plays. The page round it is calm while the frame is up.

### Always quiet while

| Screen | |
|---|---|
| Lobby TV | a held poster or video, a serious notice, the pickup board, the share banner, a copied ceremony, the score bar taking over, Configure mode |
| Gym projector | the pledges, a film, Scripture or anything sent from a remote, a notice, the last 10 seconds before 6:00, the last 2 minutes of a game, a score being typed, the pickup board, setup and preview |
| Classroom | the black gap (except a welcome), a video or picture from the remote, Scripture, a notice, the pickup board, a copied ceremony |
| Journey room | Begin Video onward (the lesson), the black gap (except a welcome), Scripture, a notice, the pickup board, settings, Configure mode; any mouse, key or remote press also stops a piece |
| Check-in desk | an open sheet or message, a field with the cursor in it, a failed or waiting check-in on the same tile |

## How each page gets it

| Page | |
|---|---|
| Lobby, projector | `import` from `shared/joy.js` |
| Classroom, Journey | a copy made by `node scripts/family-assets.mjs` (`JOURNEY_MODULES`, `COPIES.classroom.moduleList`), in `public/src/shared/`, loaded with the page's `?v=` like the modules beside it. The copies are ignored by git: never edit them |
| Check-in desk | `/checkin/joy.js`, one line in the list in `site/checkin/checkin-page.mjs`. Loaded on its own, not together with what checks children in: if it does not load, the desk works and the number just changes |

## Tried, and it looked wrong

- **Letters 70 ms apart**: a four year old cannot tell them apart. 115.
- **Letters falling from above** crossed WELCOME, and cutting them off at a line nobody can see looked broken. They come up from behind the plate's own edge, which is a real edge.
- **The Cubbies plate dipping**: Cubbie is on it. Only the letters move there.
- **Letters with round sides leaning toward each other** (O and N) touched. Neighbours lean the same way.
- **A tossed letter above the top of the wave** is white on pale sky. That is the limit of how high it goes.
- **The tenth child's number rolling straight through** looked like a mistake. It stops to be read, then turns again.
- **Digit cells all one width**: the number jumped sideways when the turn was over. Each cell is as wide as its digit.
- **A shaded block on a white plate** is a grey box. There, only the digit gets lighter, down to .55 edge on.
- **3D turns** do not work on parts of an SVG in Chrome. The tip is drawn flat.
- **A plate opened in slices** with stretched middles showed hairlines. Two whole plates slide apart over each other.
- **A name cut off by the edge of the card** read as a mistake. It comes in whole, over the black.
- **An arc across the desk** crossed children's names. The square keeps to the gaps between the cards.
- **The marble by true physics alone** took over 9 seconds and nearly stopped on a rise nobody can see. The slope's pull and the drag change along the way.
- **The marble squashed after it had left the wave**: wrong at any size.
- **A paper half circle hanging round side up over a strip** was a mushroom. A test holds that it cannot; for another seed, count or size, look at the frames again.
- **Paper behind the club marks** showed through them, because they are line drawings. Each has a solid black shape behind it.
- **Writing out the 24 papers when they are thrown** takes about a tenth of a second. Do it during the countdown.
- **The edge of the paint** with round lobes was foam, with many small bumps sand. Three smooth shapes with two or three wide swells each.
- **Taking the old words away before the paint comes** left a blank screen for most of a second. They stay until they are covered.
