# The lobby's 3D winter pictures

Still pictures for two lobby slides, built from nothing in Blender 5.2 (Cycles). No downloaded models or textures.

| Scene | Where it shows | Files |
|---|---|---|
| `mantel`, `village`, `table` | Church events, the Christmas look | `lobby/src/assets/church-events/<scene>-off.webp` and `-on.webp` |
| `woods`, `drift` | Snow-alerts slide | `lobby/src/assets/snow-alerts/` |

The first three come in pairs, lights off and lights on, from the same camera. The slide shows the dark one and fades the lit one in over it, so the TV only ever draws two pictures.

## Making them again

```
blender --python scenes.py -- <scene> <renders folder> [samples] [width] [off|on|both]
python finish.py <renders folder> <web files folder>
```

The files in the lobby used 1920 wide: 420 samples `both` for the first three, 300 samples `on` for `woods` and `drift`. Try 32 samples at 960 first. `finish.py` adds the soft glow round the bulbs, a little grain so the sky does not band, crops the drift, and saves the small web files; it expects all five scenes in the folder.

Keep the middle of a church events scene calm and dark: the words go there. The bottom of the screen belongs to the tickers.
