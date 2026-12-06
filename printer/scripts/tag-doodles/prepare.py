"""Name-tag doodles, made ready for the thermal printer (owner 2026-12-05).

The ink was painted in Krita (paint.py beside this file, run through the
owner's Krita job-runner plugin) into ink/<name>.png: black ink, white where a
doodle has a white inside (the candy cane), see-through elsewhere.

This writes print-server/server/doodles/<art>-<px>.png at the EXACT sizes
doodles.json names, so the label renderer draws them pixel for pixel and never
scales them: every pixel is pure black, pure white or fully see-through (a
1-bit printer would turn a grey edge into speckle).

    python printer/scripts/tag-doodles/prepare.py
"""
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'print-server', 'server', 'doodles')
SPEC = json.load(open(os.path.join(OUT, 'doodles.json'), encoding='utf8'))

# An art name is an ink file, or one turned around ("-back": the loop arrow
# flipped top to bottom, so it still points back, the other way up).
SOURCES = {'loop-arrow-back': ('loop-arrow', 'flip')}


def master(art):
    name, turn = SOURCES.get(art, (art, None))
    im = Image.open(os.path.join(HERE, 'ink', name + '.png')).convert('RGBA')
    im = im.crop(im.getbbox())
    if turn == 'flip':
        im = im.transpose(Image.FLIP_TOP_BOTTOM)
    return im


def sized(im, px):
    w, h = im.size
    k = px / max(w, h)
    im = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    alpha = im.split()[3].point(lambda v: 255 if v > 110 else 0)
    white = im.convert('L').point(lambda v: 255 if v > 160 else 0)
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    px_out = out.load()
    a, wl = alpha.load(), white.load()
    for y in range(im.size[1]):
        for x in range(im.size[0]):
            if a[x, y]:
                c = 255 if wl[x, y] else 0
                px_out[x, y] = (c, c, c, 255)
    return out


for old in os.listdir(OUT):
    if old.endswith('.png'):
        os.remove(os.path.join(OUT, old))   # sizes no longer named go
made = set()
for doodles in SPEC['sets'].values():
    for d in doodles:
        for px in d['sizes']:
            key = (d['art'], px)
            if key in made:
                continue
            made.add(key)
            sized(master(d['art']), px).save(os.path.join(OUT, '%s-%d.png' % key), optimize=True)
            print('made', '%s-%d.png' % key)
