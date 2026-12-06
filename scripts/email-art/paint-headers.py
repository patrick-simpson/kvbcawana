# Club email headers, painted with Krita's own brushes (owner 2026-12-05: "Both. Make
# sure it's high quality"). Writes painted/<name>.png (1200 x 300, no mark); then
# make.mjs sets each club's white mark on it. Seeded, so a re-run paints the same.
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


def shade(color, f):
    c = QColor(color)
    if f < 0:
        return c.darker(int(100 / (1 + f))).name()
    return c.lighter(int(100 * (1 + f))).name()


def dabs(node, v, color, op, k, box, sizes):
    x0, y0, x1, y1 = box
    for _ in range(k):
        use(v, WC, color, rnd.randint(*sizes), op)
        p = QPoint(rnd.randint(x0, x1), rnd.randint(y0, y1))
        node.paintLine(p, QPoint(p.x() + rnd.randint(-40, 40), p.y() + rnd.randint(-15, 15)), 1.0, 0.6)


def inside(path, k):
    r = path.boundingRect()
    pts = []
    while len(pts) < k:
        p = QPointF(rnd.uniform(r.left(), r.right()), rnd.uniform(r.top(), r.bottom()))
        if path.contains(p):
            pts.append(QPoint(int(p.x()), int(p.y())))
    return pts


def wave_path(x_start, lift, w=1200, h=300):
    p = QPainterPath(QPointF(x_start, h + 4))
    p.cubicTo(QPointF(x_start + 60, h - 110 - lift), QPointF(x_start + 150, h - 175 - lift), QPointF(x_start + 330, h - 172 - lift))
    p.cubicTo(QPointF(x_start + 470, h - 170 - lift), QPointF(min(x_start + 560, w - 170), h - 140 - lift), QPointF(w - 120, h - 150 - lift))  # control kept before the join: no loop, no hole
    p.cubicTo(QPointF(w - 60, h - 155 - lift), QPointF(w - 20, h - 185 - lift), QPointF(w + 4, h - 205 - lift))
    p.lineTo(QPointF(w + 4, h + 4))
    p.closeSubpath()
    return p


def wave(node, v, path, color):
    use(v, WC, color, 60, 1.0)
    node.paintPath(path, 'None', 'ForegroundColor')
    dark = -0.07 if QColor(color).lightness() > 140 else -0.18  # a pale wave darkened far goes muddy
    for c, op, k in [(shade(color, 0.16), 0.55, 18), (shade(color, dark), 0.45, 12)]:
        placed = 0
        while placed < k:
            size = rnd.randint(70, 140)
            p = inside(path, 1)[0]
            reach = size * 0.6 + 34
            # the whole dab (and its short drag) stays under the wave's edge
            if not all(path.contains(QPointF(p.x() + dx, p.y() - reach)) for dx in (-reach, 0, reach)):
                continue
            use(v, WC, c, size, op)
            node.paintLine(p, QPoint(p.x() + rnd.randint(-30, 30), p.y() + rnd.randint(0, 10)), 1.0, 0.6)
            placed += 1


def sparkle(node, v, cx, cy, r, color):
    use(v, INK, color, 5, 1.0)
    p = QPainterPath(QPointF(cx, cy - r))
    for (ax, ay), (bx, by) in [((0, -1), (1, 0)), ((1, 0), (0, 1)), ((0, 1), (-1, 0)), ((-1, 0), (0, -1))]:
        p.quadTo(QPointF(cx + (ax + bx) * r * 0.12, cy + (ay + by) * r * 0.12), QPointF(cx + bx * r, cy + by * r))
    use(v, WC, color, 10, 0.9)
    node.paintPath(p, 'None', 'ForegroundColor')
    use(v, INK, color, 4, 1.0)
    node.paintPath(p, 'ForegroundColor', 'None')


def header(name, field, waves, doodle):
    W, H = 1200, 300
    d, v = new_doc(W, H, name)
    n = d.activeNode()
    flat(n, W, H, field)
    dabs(n, v, shade(field, -0.16), 0.5, 22, (0, 0, W, H), (140, 300))
    dabs(n, v, shade(field, 0.14), 0.4, 16, (0, 0, W, H), (120, 260))
    for (x, lift, color, dx, dy) in waves:
        # a second wave is the first moved right and down, so the two never cross
        wave(n, v, wave_path(x, lift).translated(dx, dy), color)
    sparkle(n, v, 906, 62, 20, doodle)
    use(v, INK, doodle, 4, 1.0)
    n.paintEllipse(QRectF(1046, 91, 18, 18), 'ForegroundColor', 'None')
    use(v, INK, doodle, 4, 1.0)
    n.paintEllipse(QRectF(881, 111, 16, 16), 'ForegroundColor', 'ForegroundColor')
    save(d, '%s.png' % name)


LOOKS = [
    ('awana', '#4C72B8', [(640, -40, '#FAA41D', 0, 0), (640, -40, '#FCB614', 120, 30)], '#FFFFFF'),
    ('puggles', '#1A627C', [(470, 0, '#1DB6D9', 0, 0)], '#BCDCEE'),
    ('cubbies', '#4C72B8', [(470, 0, '#2F4F8A', 0, 0)], '#C4DDF3'),
    ('sparks', '#B82B32', [(470, 0, '#F04A4B', 0, 0)], '#FDDACF'),
    ('tnt', '#277A43', [(470, 0, '#58BD79', 0, 0)], '#D0E9D5'),
    ('trek', '#047E71', [(470, 0, '#02554C', 0, 0)], '#CCEAEC'),
    ('journey', '#8A649D', [(470, 0, '#56467F', 0, 0)], '#DED5EA'),
]
for look in LOOKS:
    try:
        header(*look)
    except Exception:
        import traceback
        log.append('header %s failed: %s' % (look[0], traceback.format_exc()))
