# Name-tag doodles, painted with Krita's own ink brush (owner 2026-12-05: "Both.
# Make sure it's high quality"). Writes <out>/tag-<name>.png (300 x 300, black ink
# on see-through); copy them to ink/<name>.png, then run prepare.py.
#
# Krita runs it through a small job-runner plugin (pykrita "awana_paint", kept on the
# owner's laptop under %APPDATA%\krita\pykrita): the plugin reads
# %APPDATA%\krita\awana_job.json {"script": <this file>, "out": <folder>}, runs the
# script with Krita's own objects (app, job, log), then saves and quits. Krita 5.3.
import math, random
from krita import InfoObject, ManagedColor
from PyQt5.QtCore import QPoint, QPointF, QRectF, Qt
from PyQt5.QtGui import QColor, QImage, QPainterPath

out = job['out']
presets = app.resources('preset')
win = app.activeWindow()
rnd = random.Random(20261206)
INK = 'Ink-7 Brush Rough'
WC = 'Watercolor Texture'


def preset(name):
    return presets[next(k for k in presets if name in k)]


def new_doc(w, h, name):
    d = app.createDocument(w, h, name, 'RGBA', 'U8', '', 72.0)
    d.setBatchmode(True)
    return d, win.addView(d)


def use(v, name, color, size, opacity=1.0):
    v.setCurrentBrushPreset(preset(name))
    v.setForeGroundColor(ManagedColor.fromQColor(QColor(color), v.canvas()))
    v.setBrushSize(size)
    v.setPaintingOpacity(opacity)


def flat(node, w, h, color):
    img = QImage(w, h, QImage.Format_ARGB32)
    img.fill(QColor(color) if color else Qt.transparent)
    bits = img.constBits()
    bits.setsize(img.sizeInBytes())
    node.setPixelData(bytes(bits), 0, 0, w, h)


def save(d, name):
    d.refreshProjection()
    d.waitForDone()
    log.append('%s %s' % (name, d.exportImage(out + '/' + name, InfoObject())))
    d.setModified(False)
    d.close()



# ── 4. Name-tag doodles: black ink only ────────────────────────────────────────
S = 300
BLACK = '#000000'


def tag(name, draw):
    d, v = new_doc(S, S, name)
    n = d.activeNode()
    flat(n, S, S, None)
    use(v, INK, BLACK, 9, 1.0)
    draw(n, v)
    save(d, 'tag-%s.png' % name)


def L(n, a, b, p1=1.0, p2=0.8):
    n.paintLine(QPoint(int(a[0]), int(a[1])), QPoint(int(b[0]), int(b[1])), p1, p2)


def t_star(n, v):
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        r = 125 if i % 2 == 0 else 52
        pts.append(QPointF(150 + r * math.cos(a), 158 + r * math.sin(a)))
    p = QPainterPath(pts[0])
    for q in pts[1:]:
        p.lineTo(q)
    p.closeSubpath()
    n.paintPath(p, 'ForegroundColor', 'None')
    use(v, INK, BLACK, 5, 1.0)
    for (a, b) in [((40, 40), (58, 58)), ((262, 40), (244, 58))]:
        L(n, a, b)


def t_ornament(n, v):
    """A Christmas ball: outline, cap, loop, a zigzag band and a shine. Reads as
    an ornament at any size (holly, tried first, read as a bat, then as antlers,
    once it was under a centimetre in pure black, so it is not in this set)."""
    n.paintEllipse(QRectF(58, 92, 184, 184), 'ForegroundColor', 'None')
    n.paintRectangle(QRectF(124, 64, 52, 30), 'ForegroundColor', 'None')
    use(v, INK, BLACK, 8, 1.0)
    n.paintEllipse(QRectF(138, 30, 24, 34), 'ForegroundColor', 'None')
    zig = [(66, 184)] + [(66 + 21 * i, 184 + (-16 if i % 2 else 0)) for i in range(1, 9)]
    for a, b in zip(zig, zig[1:]):
        L(n, a, b, 1.0, 1.0)
    use(v, INK, BLACK, 6, 1.0)
    L(n, (96, 150), (112, 126), 1.0, 0.6)   # the shine


def t_snow(n, v):
    for i in range(6):
        a = i * math.pi / 3
        L(n, (150, 150), (150 + 125 * math.cos(a), 150 + 125 * math.sin(a)))
        for t, s in [(0.45, 36), (0.72, 26)]:
            bx, by = 150 + 125 * t * math.cos(a), 150 + 125 * t * math.sin(a)
            for side in (-1, 1):
                b = a + side * math.pi / 4
                L(n, (bx, by), (bx + s * math.cos(b), by + s * math.sin(b)), 1.0, 0.5)


def t_cane(n, v):
    p = QPainterPath(QPointF(118, 285))
    p.lineTo(QPointF(118, 120))
    p.arcTo(QRectF(118, 50, 120, 120), 180, -180)
    p.lineTo(QPointF(238, 140))
    use(v, INK, BLACK, 46, 1.0)
    n.paintPath(p, 'ForegroundColor', 'None')
    use(v, INK, '#FFFFFF', 30, 1.0)
    n.paintPath(p, 'ForegroundColor', 'None')
    use(v, INK, BLACK, 10, 1.0)
    for y in range(265, 130, -30):
        L(n, (104, y + 10), (132, y - 10), 1.0, 1.0)
    for ang in (205, 250, 295, 340):
        r = math.radians(ang)
        cx, cy = 178 + 60 * math.cos(r), 110 + 60 * math.sin(r)
        nx, ny = math.cos(r), math.sin(r)
        L(n, (cx - 13 * nx - 7 * ny, cy - 13 * ny + 7 * nx), (cx + 13 * nx + 7 * ny, cy + 13 * ny - 7 * nx), 1.0, 1.0)


def t_rewind(n, v):
    """Backwards Night: a rewind sign, two triangles pointing back."""
    for x0 in (150, 40):
        p = QPainterPath(QPointF(x0 + 110, 80))
        p.lineTo(QPointF(x0 + 110, 220))
        p.lineTo(QPointF(x0, 150))
        p.closeSubpath()
        n.paintPath(p, 'ForegroundColor', 'None')


def t_arrow(n, v):
    """Backwards Night: a loop-the-loop arrow that turns back on itself."""
    p = QPainterPath(QPointF(270, 200))
    p.cubicTo(QPointF(200, 210), QPointF(130, 230), QPointF(130, 150))
    p.cubicTo(QPointF(130, 80), QPointF(230, 80), QPointF(220, 150))
    p.cubicTo(QPointF(210, 210), QPointF(110, 230), QPointF(40, 180))
    n.paintPath(p, 'ForegroundColor', 'None')
    L(n, (40, 180), (78, 168))
    L(n, (40, 180), (60, 214))


for name, fn in [('star', t_star), ('snowflake', t_snow), ('candy-cane', t_cane), ('ornament', t_ornament), ('rewind', t_rewind), ('loop-arrow', t_arrow)]:
    try:
        tag(name, fn)
    except Exception:
        import traceback
        log.append('tag %s failed: %s' % (name, traceback.format_exc()))
