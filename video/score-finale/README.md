# The scoreboard's winner films

Owner 2026-11-15: "make epic animations. Use blender where it makes sense". Picked: 3D for
the winner only, 20 seconds, no characters, one film coloured live for any team, and
"one of each, and each night a different one plays".

| Film | What happens |
| --- | --- |
| `trophy` | A dark stage; spots hunt, then find the trophy as it rises out of its plinth; rays fan out, two confetti cannons fire, confetti keeps falling. |
| `stadium` | A night arena: the towers' beams come up, a wave of the winner's colour runs round the crowd until all of it is, and fireworks build to a barrage. |
| `takeover` | A grey wall of balls; a wave of the winner's colour spreads from the middle, then rings keep rolling out and sparks drift up. |

and one more, which is NOT one of the nightly three: the game bracket's own (owner 2026-12-02:
"Should we use blender to make an epic bracket animation"; the tree itself is drawn live by
`lobby/src/presentation/views/BracketView.jsx`, this is its champion moment):

| Film | What happens |
| --- | --- |
| `champion` | A two-sided bracket of glowing bars stands in the dark, eight team plates at its ends. Eight lights race along the bars, the camera riding beside the champion's; each pair meets in sparks and the loser's bar dies (2.0 s, 3.3 s); the two finalists meet in the middle (4.8 s) and the champion's colour floods back through the whole tree while the cup rises out of the floor and a crown drops from above. They meet at 6.5 s (rays, a ring, sparks, two confetti cannons): the projector's "<TEAM> CHAMPIONS!" lands there (`shared/scoreboard.js` `BRACKET_FILM`). Then lights keep running up the tree, with rings and sparks at 9.6, 12.8, 16.4 and 18.8 s. |

`finale.py` builds and renders them (Blender 5.2, EEVEE). Owner 2026-11-15: "60fps
professional grade movie studio quality", however long it takes: 60 frames a second, 128
samples, real motion blur (a frame handler places every piece at each blur step's
sub-frame), a fog-glow bloom in the compositor, and sparks, crowd lights and glints as soft
round glowing points. About 3 to 8 seconds a frame on the laptop's RTX 4050, so a film is
one to three hours:

    blender --python finale.py -- trophy <frames folder>                (1200 frames, 1920 wide)
    blender --python finale.py -- trophy <folder> 60,300,600 0 960      (a few small frames to look at)
    blender --python finale.py -- champion <frames folder>              (the bracket's film: about 2.5 to 4 s a frame, an hour)

then each film is encoded and committed to `lobby/public/finale/<film>.mp4`:

    ffmpeg -framerate 60 -i <frames folder>/%04d.png -c:v libx264 -preset veryslow -crf 24 -pix_fmt yuv420p -movflags +faststart -an trophy.mp4

(veryslow at CRF 24 keeps each film under the 12 MB the site test allows, `site/test/largeFiles.test.mjs`:
the films stream to the projector over the church Wi-Fi.)

`champion` is so full of sparks and confetti that CRF 24 gave 24 MB, so it is encoded in two
passes to a size instead (rendered 2026-12-02 in 2 h 37 min, 2.3 s a frame for the dark
opening and about 10 s once the confetti flies):

    ffmpeg -framerate 60 -i <frames folder>/%04d.png -c:v libx264 -preset veryslow -b:v 5350k -pass 1 -pix_fmt yuv420p -an -f null NUL
    ffmpeg -framerate 60 -i <frames folder>/%04d.png -c:v libx264 -preset veryslow -b:v 5350k -pass 2 -pix_fmt yuv420p -movflags +faststart -an champion.mp4

**Backwards Night** plays `<film>-reverse.mp4` (owner 2026-11-23). The first three were made
from the finished films (2 s pieces, `-vf reverse`, joined, CRF 24). `champion-reverse.mp4`
was encoded straight from the frames in reverse order, so it is no copy of a copy: a concat
list naming `1200.png` down to `0001.png` (`file '...'` and `duration 0.0166666667` each),
then the same two passes with `-f concat -safe 0 -r 60 -i list.txt`, at 5000k. Remake a
film's reversed copy whenever the film changes.

**The inks.** A film is rendered in three pure colours on black, and the projector paints
them (`lobby/src/presentation/components/FinaleFilm.jsx`, an SVG colour matrix): red becomes
the winner's colour, green stays white, blue becomes the winner's deep shade (in a tie, the
second team's colour). So anything that should be "team coloured" is pure red in Blender.
Team colour plus white turns pastel, so white is kept for small things.

**Nothing is simulated**: every moving piece is placed each frame from the time alone, so any
frame renders by itself and a stopped render carries on (frames already written are skipped).
No words are in the films: the projector draws "<TEAM> WINS!" and the scores over them, at
the moments in `shared/scoreboard.js` `FINALE_FILMS` (the bracket's: "<TEAM>" over
"CHAMPIONS!", no scores, at `BRACKET_FILM`'s `head`).

Blender runs with its window open (the owner watches; one frame per timer step, so the
window keeps drawing and shows each finished frame), and closes it at the end, an error
included. The battery rule applies: at 20% the render waits until the battery is back to 80%.
