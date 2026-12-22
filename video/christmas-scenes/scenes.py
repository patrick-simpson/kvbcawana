# The church events screen's Christmas scenes (Blender 5.2, Cycles). README beside it.
#
#   blender --python scenes.py -- <scene> <out folder> [samples] [width] [off|on|both]
#
# scene: mantel | village | table (church events), woods | drift (the snow-day slide)
# Opens Blender's window (never headless), renders <scene>-off.png and
# <scene>-on.png (the same picture with its lights out and lit), then quits.
#
# Sizes are real (metres). For mantel and table the picture is 1.6 m wide, so the
# lobby's u (1% of the screen's width) is 16 mm: ux(27) is 27u from the left,
# uy(6) is 6u from the top.

import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
SCENE = args[0]
OUT = args[1]
SAMPLES = int(args[2]) if len(args) > 2 else 48
WIDTH = int(args[3]) if len(args) > 3 else 960
WHICH = args[4] if len(args) > 4 else 'both'
os.makedirs(OUT, exist_ok=True)
R = random.Random(2412)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
scn = bpy.context.scene
COL = scn.collection
LIT = []   # (node input, value when lit): what `on` switches


def ux(u):
    return (u - 50) * 0.016


def uy(u):
    return (28.125 - u) * 0.016


# ── materials ────────────────────────────────────────────────────────────────

def mat(name, color=(.8, .8, .8), rough=.5, metal=0.0, coat=0.0, trans=0.0, sss=0.0, spec=.5):
    m = bpy.data.materials.new(name)
    if hasattr(m, 'use_nodes'):
        m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Transmission Weight'].default_value = trans
    b.inputs['Subsurface Weight'].default_value = sss
    b.inputs['Specular IOR Level'].default_value = spec
    return m, m.node_tree.nodes, m.node_tree.links, b


def ramp(nodes, links, fac, stops):
    r = nodes.new('ShaderNodeValToRGB')
    e = r.color_ramp.elements
    while len(e) < len(stops):
        e.new(.5)
    for el, (p, c) in zip(e, stops):
        el.position = p
        el.color = (*c, 1)
    links.new(fac, r.inputs['Fac'])
    return r.outputs['Color']


def noise(nodes, links, scale, detail=4, stretch=None, rough=.55):
    tc = nodes.new('ShaderNodeTexCoord')
    n = nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    if stretch:
        mp = nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = stretch
        links.new(tc.outputs['Object'], mp.inputs['Vector'])
        links.new(mp.outputs['Vector'], n.inputs['Vector'])
    else:
        links.new(tc.outputs['Object'], n.inputs['Vector'])
    return n.outputs['Fac']


def bump(nodes, links, bsdf, height, strength=.3, distance=.002):
    b = nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = strength
    b.inputs['Distance'].default_value = distance
    links.new(height, b.inputs['Height'])
    links.new(b.outputs['Normal'], bsdf.inputs['Normal'])


def per_object(nodes, links, bsdf, a, b):
    """A colour between a and b, a different one for each object."""
    info = nodes.new('ShaderNodeObjectInfo')
    links.new(ramp(nodes, links, info.outputs['Random'], [(0, a), (1, b)]), bsdf.inputs['Base Color'])


def glow(bsdf, color, strength):
    bsdf.inputs['Emission Color'].default_value = (*color, 1)
    bsdf.inputs['Emission Strength'].default_value = 0
    LIT.append((bsdf.inputs['Emission Strength'], strength))


NEEDLE, n, l, b = mat('needle', rough=.42, spec=.35)
per_object(n, l, b, (.012, .045, .016), (.045, .105, .035))
BARK, n, l, b = mat('bark', (.055, .03, .016), .85)
bump(n, l, b, noise(n, l, 400), .6)
SNOW, n, l, b = mat('snow', (.86, .9, .96), .55, sss=.25)
b.inputs['Subsurface Radius'].default_value = (.03, .04, .06)
b.inputs['Subsurface Scale'].default_value = .02
GOLD, n, l, b = mat('gold', (.83, .52, .19), .22, metal=1)
bump(n, l, b, noise(n, l, 60), .05)
BRUSHED, n, l, b = mat('brushed', (.72, .44, .17), .42, metal=1)
REDG, n, l, b = mat('redglass', (.42, .012, .018), .12, coat=1)
REDM, n, l, b = mat('redmatte', (.36, .014, .02), .55)
bump(n, l, b, noise(n, l, 900), .15)
CREAM, n, l, b = mat('cream', (.78, .68, .52), .3, coat=.4)
CAP, n, l, b = mat('cap', (.6, .47, .26), .35, metal=1)
BERRY, n, l, b = mat('berry', rough=.18, coat=.8)
per_object(n, l, b, (.30, .008, .012), (.5, .02, .02))
WIRE, n, l, b = mat('wire', (.012, .03, .014), .5)
CONE, n, l, b = mat('cone', rough=.72)
l.new(ramp(n, l, noise(n, l, 90), [(.3, (.085, .04, .018)), (.7, (.24, .13, .065))]), b.inputs['Base Color'])


def wood(name, dark, light, scale=9, rough=.45, along='x', coat=0.0):
    m, n, l, b = mat(name, rough=rough, coat=coat)
    st = {'x': (.10, 1.3, 1.3), 'z': (1.3, 1.3, .10)}[along]
    grain = noise(n, l, scale * 6, 9, st, .68)
    l.new(ramp(n, l, grain, [(.32, dark), (.68, light)]), b.inputs['Base Color'])
    bump(n, l, b, noise(n, l, scale * 14, 8, st, .7), .25, .0015)
    return m


# ── small things ─────────────────────────────────────────────────────────────

def add(name, mesh, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, material=None):
    o = bpy.data.objects.new(name, mesh)
    o.location = loc
    o.rotation_euler = rot
    o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    if material and not mesh.materials:
        mesh.materials.append(material)
    COL.objects.link(o)
    return o


def smooth(mesh):
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.update()
    return mesh


def from_bm(bm, name, *materials, shade=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in materials:
        me.materials.append(m)
    return smooth(me) if shade else me


def lathe(name, profile, material, seg=48):
    """A turned shape from (radius, z) points."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((max(r, 1e-5) * math.cos(a), max(r, 1e-5) * math.sin(a), z))
                      for a in (2 * math.pi * i / seg for i in range(seg))])
    for a, c in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], c[(i + 1) % seg], c[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(bm, name, material)


def box(name, size, loc, material, bevel=.004, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector(v.co[i] * size[i] for i in range(3))
    o = add(name, from_bm(bm, name, material, shade=False), loc, rot)
    if bevel:
        m = o.modifiers.new('b', 'BEVEL')
        m.width = bevel
        m.segments = 3
    return o


def twig_mesh(seed, length=.13, needles=330, needle=.021, snow=False):
    """One fir twig: a bent stem and flat pointed needles all round it."""
    r = random.Random(seed)
    bm = bmesh.new()
    bend = r.uniform(-.02, .02)

    def stem(t):
        return Vector((t * length, bend * math.sin(t * 2.4), -.012 * t * t))
    prev = None
    for i in range(9):
        t = i / 8
        rad = .0017 * (1 - .75 * t)
        ring = [bm.verts.new(stem(t) + Vector((0, rad * math.cos(a), rad * math.sin(a)))) for a in (0, 2.1, 4.2)]
        if prev:
            for k in range(3):
                bm.faces.new((prev[k], prev[(k + 1) % 3], ring[(k + 1) % 3], ring[k])).material_index = 1
        prev = ring
    for i in range(needles):
        t = .03 + .97 * (i + r.random()) / needles
        a = r.uniform(0, 2 * math.pi)
        # Firs carry their needles to the sides and up, few straight down.
        if math.sin(a) < -.5 and r.random() < .7:
            a = -a
        out = Vector((0, math.cos(a), math.sin(a)))
        ahead = r.uniform(.45, .95) + (.9 if t > .93 else 0)
        d = (out + Vector((ahead, 0, 0)) + Vector((r.gauss(0, .1), r.gauss(0, .1), r.gauss(0, .1)))).normalized()
        ln = needle * r.uniform(.75, 1.1) * (1 - .35 * t ** 4)
        side = d.cross(out).normalized() * .00072
        p = stem(t)
        up = out * .0012
        q = [p - side, p + side, p + d * ln * .6 + side + up, p + d * ln * .6 - side + up]
        v = [bm.verts.new(c) for c in q] + [bm.verts.new(p + d * ln)]
        bm.faces.new((v[0], v[1], v[2], v[3]))
        bm.faces.new((v[3], v[2], v[4]))
    return from_bm(bm, f'twig{seed}', SNOW if snow else NEEDLE, BARK)


TWIGS = [twig_mesh(s) for s in range(7)]


def frame(direction, roll=0.0):
    """Euler that turns +X toward `direction`, rolled about it."""
    q = Vector(direction).normalized().to_track_quat('X', 'Z')
    return (q.to_matrix() @ Matrix.Rotation(roll, 3, 'X')).to_euler()


def twig(loc, direction, scale=1.0, roll=None):
    return add('twig', R.choice(TWIGS), loc, frame(direction, R.uniform(-.7, .7) if roll is None else roll), scale)


def bough(loc, direction, length=.3, spread=.9, scale=1.0, up=(0, 0, 1)):
    """A flat fir bough: twigs off both sides of a stem, shorter toward its tip."""
    d = Vector(direction).normalized()
    side = d.cross(Vector(up)).normalized()
    p = Vector(loc)
    k = max(3, int(length / .032))
    for i in range(k):
        t = i / k
        at = p + d * length * t + Vector((R.gauss(0, .004), R.gauss(0, .004), R.gauss(0, .004)))
        for s in (-1, 1):
            twig(at, d * R.uniform(.75, 1.1) + side * s * spread + Vector(up) * R.uniform(-.1, .22), scale * (1.0 - .55 * t) * R.uniform(.85, 1.1))
    twig(p + d * length * .92, d, scale * .8)
    bm = bmesh.new()
    a = [bm.verts.new(p + Vector((0, .003 * math.cos(q), .003 * math.sin(q)))) for q in (0, 2.1, 4.2)]
    e = [bm.verts.new(p + d * length + Vector((0, .001 * math.cos(q), .001 * math.sin(q)))) for q in (0, 2.1, 4.2)]
    for j in range(3):
        bm.faces.new((a[j], a[(j + 1) % 3], e[(j + 1) % 3], e[j]))
    add('stem', from_bm(bm, 'stem', BARK))


BALL = lathe('ball', [(math.sin(t) , -math.cos(t)) for t in [math.pi * i / 32 for i in range(33)]], GOLD, 64)
BALLS = {}
CAPM = lathe('cap', [(.0, 1.16), (.15, 1.16), (.2, 1.12), (.2, .98), (.19, .96)], CAP, 32)


def bauble(loc, radius, material, tilt=(0, 0, 0)):
    if material.name not in BALLS:
        me = BALL.copy()
        me.materials.clear()
        me.materials.append(material)
        BALLS[material.name] = me
    add('bauble', BALLS[material.name], loc, tilt, radius)
    add('cap', CAPM, loc, tilt, radius)


def cone_mesh():
    """A pine cone: scales set round a core on the golden angle."""
    bm = bmesh.new()
    n = 105
    for i in range(n):
        t = i / (n - 1)
        a = i * 2.399963
        z = -.034 + .068 * t
        rad = .0205 * math.sin(math.pi * (.14 + .80 * (1 - t))) ** .8
        open_ = .95 - 1.05 * t
        m = Matrix.Translation((0, 0, z)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((rad * .35, 0, 0)) @ Matrix.Rotation(-(.95 - open_ * .75), 4, 'Y')
        ln, w, h = rad * 1.05 + .004, .0052 + rad * .20, .0011
        pts = [(0, -w * .45, 0), (0, w * .45, 0), (ln * .72, w, 0), (ln, w * .5, .0016), (ln, -w * .5, .0016), (ln * .72, -w, 0)]
        lo = [bm.verts.new(m @ Vector((x, y, q - h))) for x, y, q in pts]
        hi = [bm.verts.new(m @ Vector((x, y, q + h * (1.0 + 1.6 * (x / ln))))) for x, y, q in pts]
        bm.faces.new(hi)
        bm.faces.new(lo[::-1])
        for k in range(6):
            bm.faces.new((lo[k], lo[(k + 1) % 6], hi[(k + 1) % 6], hi[k]))
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=.009, matrix=Matrix.Diagonal((1, 1, 3.2, 1)))
    return from_bm(bm, 'cone', CONE, shade=False)


CONE_ME = cone_mesh()


def berries(loc, n=6, r=.0065, spread=.013):
    me = BALLS.get('berry')
    if not me:
        me = BALL.copy()
        me.materials.clear()
        me.materials.append(BERRY)
        BALLS['berry'] = me
    for _ in range(n):
        add('berry', me, Vector(loc) + Vector((R.gauss(0, spread), R.gauss(0, spread * .6), R.gauss(0, spread))), (R.random() * 3, R.random() * 3, 0), r * R.uniform(.8, 1.15))


BULB_COLORS = {'red': (1, .035, .03), 'gold': (1, .42, .06), 'white': (1, .66, .34), 'green': (.03, .55, .10)}
BULBS = {}


def bulb(loc, direction, color, scale=1.0, power=9.0):
    """An old C9 bulb: coloured glass that glows from inside, in a green socket."""
    if color not in BULBS:
        c = BULB_COLORS[color]
        m, n, l, b = mat('bulb-' + color, tuple(.06 + .5 * x if x > .3 else x * .6 for x in c), .16, coat=1, sss=.2)
        glow(b, c, power * {'red': 1.1, 'gold': 1, 'white': .8, 'green': 1.5}[color])
        prof = [(.0052, 0), (.0085, .005), (.0112, .012), (.0117, .018), (.0100, .027), (.0062, .036), (.0025, .041), (0, .0425)]
        BULBS[color] = lathe('bulb-' + color, prof, m, 32)
    rot = (Vector(direction).normalized().to_track_quat('Z', 'Y')).to_euler()
    add('bulb', BULBS[color], loc, rot, scale)
    add('socket', SOCKET, loc, rot, scale)


SOCKET = lathe('socket', [(0, -.018), (.0062, -.018), (.0068, -.016), (.0068, .002), (.0055, .004)], WIRE, 24)


def tube(points, radius, material, name='wire'):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    sp = cu.splines.new('POLY')
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    cu.materials.append(material)
    o = bpy.data.objects.new(name, cu)
    COL.objects.link(o)
    return o


def area(loc, target, size, power, color=(1, 1, 1), lit=False):
    li = bpy.data.lights.new('area', 'AREA')
    li.shape = 'RECTANGLE'
    li.size, li.size_y = size
    li.energy = power
    li.color = color
    o = bpy.data.objects.new('area', li)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    COL.objects.link(o)
    return li


def point(loc, power, color, radius=.01):
    li = bpy.data.lights.new('point', 'POINT')
    li.shadow_soft_size = radius
    li.color = color
    li.energy = 0
    o = bpy.data.objects.new('point', li)
    o.location = loc
    COL.objects.link(o)
    LIT.append((li, power))
    return o


def world(strength, hdri='interior.exr', tint=(1, 1, 1), color=None, visible=False):
    w = bpy.data.worlds.new('w')
    if hasattr(w, 'use_nodes'):
        w.use_nodes = True
    scn.world = w
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = next(x for x in n if x.type == 'BACKGROUND')
    bg.inputs['Strength'].default_value = strength
    if color:
        bg.inputs['Color'].default_value = (*color, 1)
        return n, l, bg
    env = n.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', hdri))
    mix = n.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1
    mix.inputs[7].default_value = (*tint, 1)
    l.new(env.outputs['Color'], mix.inputs[6])
    l.new(mix.outputs[2], bg.inputs['Color'])
    return n, l, bg


def camera(loc, target, lens, fstop=None, focus=None):
    c = bpy.data.cameras.new('cam')
    c.lens = lens
    c.sensor_width = 36
    c.clip_end = 5000
    o = bpy.data.objects.new('cam', c)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    COL.objects.link(o)
    scn.camera = o
    if fstop:
        c.dof.use_dof = True
        c.dof.aperture_fstop = fstop
        c.dof.focus_distance = focus
    return o


# ── the scenes ───────────────────────────────────────────────────────────────

def mantel():
    """A red board wall, a lit fir garland along the top and a wooden mantel below."""
    paint, n, l, b = mat('paint', rough=.55, coat=.04)
    l.new(ramp(n, l, noise(n, l, 5, 5, (1, 1, .25)), [(.3, (.155, .008, .012)), (.7, (.225, .014, .019))]), b.inputs['Base Color'])
    bump(n, l, b, noise(n, l, 60, 8, (1, 1, .06), .7), .22, .0012)
    x = -1.1
    while x < 1.1:
        w = .118
        box('board', (w - .0025, .02, 1.6), (x + w / 2, .01 + R.uniform(0, .0012), 0), paint, .0035)
        x += w
    dark, *_ = mat('gap', (.02, .002, .003), .9)
    box('behind', (3, .01, 2), (0, .024, 0), dark, 0)

    oak = wood('mantelwood', (.055, .024, .011), (.23, .115, .055), 7, .42)
    top = uy(50.6)
    box('mantel', (2.4, .20, .05), (0, -.098, top - .025), oak, .006)
    box('lip', (2.4, .175, .03), (0, -.0855, top - .064), oak, .008)
    box('under', (2.4, .15, .3), (0, -.075, top - .228), oak, .004)

    # The garland: two swags, fuller where it is tied up.
    def path(u):
        t = (u - 14) / 45
        k = abs((t % 1) - .5) * 2
        return Vector((ux(u), -.045, uy(-.2 + 3.3 * (1 - k * k))))
    u = 8.0
    while u < 108:
        p = path(u)
        d = (path(u + .5) - p).normalized()
        for _ in range(7):
            a = R.uniform(0, 2 * math.pi)
            out = Vector((0, -abs(math.cos(a)) * .9, math.sin(a)))
            twig(p + out * .012 + Vector((R.gauss(0, .006), 0, 0)), d * R.choice((1, 1, -.6)) + out * R.uniform(.5, 1.15), R.uniform(.62, .95))
        u += 1.05
    # Lights strung along it.
    names = ['gold', 'red', 'white', 'green']
    pts, i, u = [], 0, 10.5
    while u < 107:
        p = path(u) + Vector((0, -.075 + R.uniform(-.006, .012), R.uniform(-.045, .018)))
        hang = Vector((R.uniform(-.5, .5), -.55, R.uniform(-1.1, .1)))
        bulb(p, hang, names[i % 4], 1.0, 1.5)
        c = BULB_COLORS[names[i % 4]]
        point(p + Vector((0, .05, -.045)), .11, c, .02)
        pts += [p - hang.normalized() * .018, path(u + 1.6) + Vector((0, -.05, R.uniform(-.03, .01)))]
        i += 1
        u += 3.25
    tube(pts, .0016, WIRE)
    for u, r, m, dz in ((34, .025, GOLD, 3.9), (48.5, .021, REDG, 2.5), (60.5, .027, BRUSHED, 2.7), (71, .022, REDG, 4.7), (84, .026, GOLD, 5.0), (25.5, .019, BRUSHED, 3.0)):
        p = path(u) + Vector((0, -.085, -(dz - 1.2) * .016))
        bauble(p, r, m, (R.uniform(-.1, .1), R.uniform(-.15, .15), 0))
    for u in (29, 40, 54, 58.5, 66, 78, 90):
        berries(path(u) + Vector((0, -.085, R.uniform(-.03, .0))), 7)
    for u in (37, 57, 75.5):
        add('cone', CONE_ME, path(u) + Vector((0, -.085, -.02)), (R.uniform(1, 1.6), R.uniform(-.6, .6), R.random() * 3), .95)

    # On the mantel: candles, boughs, cones, gold and red.
    wax, n, l, b = mat('wax', (.86, .74, .55), .45, sss=.7)
    b.inputs['Subsurface Radius'].default_value = (.03, .012, .005)
    b.inputs['Subsurface Scale'].default_value = .6
    glow(b, (1, .33, .08), .10)
    flame, n, l, b = mat('flame', (0, 0, 0), .5)
    glow(b, (1, .50, .13), 34)
    wick, *_ = mat('wick', (.01, .008, .006), .9)
    for u, rad, h in ((5.2, .031, .112), (9.6, .034, .078), (13.6, .027, .052)):
        x, y = ux(u), -.14 + R.uniform(-.015, .015)
        z = top
        add('candle', lathe('candle', [(0, 0), (rad, 0), (rad, h - .004), (rad - .003, h), (rad - .009, h - .0015), (rad * .45, h - .006), (0, h - .007)], wax), (x, y, z))
        tube([(x, y, z + h - .008), (x + .001, y, z + h + .006)], .0009, wick)
        add('flame', lathe('flame', [(0, 0), (.0036, .005), (.0047, .011), (.0034, .021), (.0012, .030), (0, .034)], flame, 20), (x + .001, y, z + h + .003))
        point((x, y - .012, z + h + .022), .42, (1, .50, .20), .012)
    # Three loose groups along it, with bare wood between them.
    for u, d, ln, k in ((-1, (1, -.10, .10), .24, 1.0), (16, (1, -.25, .10), .24, 1.15), (15, (1, .05, .32), .20, 1.0), (24, (-1, -.35, .08), .16, 1.1), (21, (1, -.2, .22), .20, 1.05), (28, (1, -.12, .04), .17, 1.0),
                        (58, (-1, -.25, .08), .28, 1.15), (57, (-1, .05, .30), .19, 1.0), (47, (1, -.35, .10), .18, 1.1), (54, (1, -.2, .20), .22, 1.05), (61, (1, -.15, .05), .20, 1.0), (45, (-1, -.15, .04), .14, .95),
                        (76, (1, -.25, .10), .26, 1.15), (78, (1, .05, .32), .20, 1.0), (92, (-1, -.3, .10), .24, 1.1), (90, (1, -.15, .15), .28, 1.1), (77, (-1, -.15, .05), .15, .95)):
        for lift in (0, .014):
            bough((ux(u + R.uniform(-1, 1)), -.045 + R.uniform(-.015, .015), top + .018 + lift), Vector(d) + Vector((0, R.uniform(-.1, .1), R.uniform(-.03, .08))), ln, .85, k)
    for u, r, m, y, dz in ((17.5, .031, REDG, -.135, 0), (21.4, .022, GOLD, -.15, 0), (24.6, .027, BRUSHED, -.115, 0), (30.5, .019, REDM, -.14, 0),
                           (48, .023, GOLD, -.145, 0), (51.6, .033, REDG, -.13, 0), (56, .025, GOLD, -.14, 0), (61.2, .020, REDM, -.14, 0),
                           (78, .030, GOLD, -.13, 0), (82, .023, REDG, -.145, 0), (90, .030, REDM, -.13, 0)):
        bauble((ux(u), y - .03, top + r + dz), r, m, (R.uniform(.7, 1.4), R.uniform(-1, 1), 0))
    for u, t in ((27.4, 1.45), (45.2, 1.5), (59, 1.4), (75.2, 1.5), (86, 1.45)):
        add('cone', CONE_ME, (ux(u), -.165, top + .026), (t, R.uniform(-.3, .3), R.random() * 6), 1.2)
    for u in (15.4, 19.6, 25.8, 49.8, 53.8, 58, 80, 88):
        berries((ux(u), -.135, top + .040), 9)

    world(.22, 'interior.exr', (1, .82, .66))
    area((-1.5, -2.2, 1.5), (0, 0, 0), (1.4, 1.0), 62, (1, .82, .64))
    area((1.9, -1.8, .5), (.2, 0, -.1), (.7, 1.4), 12, (.72, .82, 1))
    camera((0, -4.2, .02), (0, 0, 0), 94.5, 5.6, 4.10)
    scn.view_settings.exposure = .1


def tree(loc, height, seed, snow_twigs):
    """A fir: uneven whorls of drooping boughs, snow lying on each."""
    r = random.Random(seed)
    base = Vector(loc)
    layers = int(24 + height * 1.1)
    lean = r.uniform(.23, .30)
    for i in range(layers):
        t = (i + r.uniform(-.35, .35)) / (layers - 1)
        t = min(1, max(0, t))
        z = height * (.07 + .90 * t)
        reach = (height * lean * (1 - t) ** .9 + height * .012) * r.uniform(.86, 1.08)
        k = max(4, int(12 * (1 - t) + 4))
        off = r.random() * 6
        for j in range(k):
            a = off + 2 * math.pi * j / k + r.gauss(0, .2)
            droop = -.42 + .75 * t + r.gauss(0, .09)
            d = Vector((math.cos(a), math.sin(a), droop))
            q = r.uniform(.68, 1.18)
            s = reach / .13 * q
            at = base + Vector((0, 0, z + r.gauss(0, height * .008)))
            rot = frame(d, r.gauss(0, .15))
            add('b', r.choice(TREE_TWIGS), at, rot, (s, s * 1.5, s * .9))
            if r.random() < .9:
                add('s', r.choice(snow_twigs), at + Vector((0, 0, reach * .055 * q)), rot, (s * .95, s * 1.25, s * .42))
    add('trunk', lathe('trunk', [(height * .022, 0), (height * .004, height * .95)], BARK, 12), loc)


TREE_TWIGS = []


def snowy_ground(size, res, height, name='ground', material=None):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=res, y_segments=res, size=1)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y = size[1] + (v.co.y + 1) * .5 * (size[2] - size[1])
        v.co.z = height(v.co.x, v.co.y)
    return add(name, from_bm(bm, name, material or SNOW))


def village():
    """Blue dusk: a small white church in the snow with its windows lit."""
    from mathutils import noise as mn
    # 1u is 0.42 m at the church; the camera looks slightly up so the sky is most of it.
    snowy, n, l, b = mat('ground', (.80, .86, .95), .62, sss=.15)
    b.inputs['Subsurface Radius'].default_value = (.2, .3, .5)
    b.inputs['Subsurface Scale'].default_value = .15
    bump(n, l, b, noise(n, l, 3.5, 8), .35, .05)

    def h(x, y):
        z = .9 * mn.noise(Vector((x * .05, y * .05, 3))) + .22 * mn.noise(Vector((x * .22, y * .22, 7)))
        z += max(0, (y - 34)) * .045 + 2.2 * math.exp(-((x + 46) / 14) ** 2) * min(1, max(0, (y - 12) / 26)) + 1.8 * math.exp(-((x - 24) / 11) ** 2) * min(1, max(0, (y - 14) / 26))
        flat = math.exp(-(((x + 28) / 9) ** 2 + ((y - 26) / 10) ** 2))
        return z * (1 - flat)
    snowy_ground((105, -64, 110), 340, h, 'ground', snowy)

    for s in range(4):
        TREE_TWIGS.append(twig_mesh(40 + s, needles=170, needle=.034))
    snow_twigs = [twig_mesh(60 + s, needles=120, needle=.030, snow=True) for s in range(3)]
    r = random.Random(9)
    spots = [(-37, 33, 10.5), (-41, 27, 8), (-20.5, 38, 9.5), (-17, 34, 7.5), (-13, 40, 11), (-9, 36, 8.5), (24, 33, 9), (28.5, 27, 7), (32, 31, 11), (36.5, 25, 9.5), (40, 31, 12)]
    spots += [(-45 + i * 2.55 + r.uniform(-1, 1), r.uniform(44, 62), r.uniform(7.5, 13)) for i in range(40)]
    for i, (x, y, t) in enumerate(spots):
        tree((x, y, h(x, y) - .2), t, i, snow_twigs)

    # The church.
    white, n, l, b = mat('clapboard', (.78, .80, .82), .6)
    tc = n.new('ShaderNodeTexCoord')
    w = n.new('ShaderNodeTexWave')
    w.bands_direction = 'Z'
    w.wave_profile = 'SAW'
    w.inputs['Scale'].default_value = 1.55
    l.new(tc.outputs['Object'], w.inputs['Vector'])
    bump(n, l, b, w.outputs['Fac'], .9, .03)
    trim, *_ = mat('trim', (.82, .84, .86), .5)
    pane, n, l, b = mat('pane', (.02, .02, .03), .15)
    glow(b, (1, .46, .13), 2.6)
    door, *_ = mat('door', (.11, .008, .010), .5)
    slate, *_ = mat('slate', (.05, .055, .07), .7)
    C = Vector((-28.5, 26, 0))
    yaw = Matrix.Rotation(-.50, 4, 'Z')

    def put(o):
        o.matrix_world = Matrix.Translation(C) @ yaw @ o.matrix_world
        return o

    def cbox(size, loc, m, bevel=.02, rot=(0, 0, 0)):
        o = box('c', size, loc, m, bevel, rot)
        bpy.context.view_layer.update()
        return put(o)

    def prism(w_, d, rise, loc, m, over=0.0, thick=None):
        bm = bmesh.new()
        hw = w_ / 2 + over
        pts = [(-hw, 0), (0, rise * hw / (w_ / 2)), (hw, 0)]
        if thick:
            pts = pts[::-1] + [(-hw, thick), (0, rise * hw / (w_ / 2) + thick * 1.15), (hw, thick)]
        a = [bm.verts.new((x, -d / 2 - over, z)) for x, z in pts]
        c = [bm.verts.new((x, d / 2 + over, z)) for x, z in pts]
        bm.faces.new(a)
        bm.faces.new(c[::-1])
        for i in range(len(pts)):
            bm.faces.new((a[i], c[i], c[(i + 1) % len(pts)], a[(i + 1) % len(pts)]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = add('prism', from_bm(bm, 'prism', m, shade=False), loc)
        if thick:
            md = o.modifiers.new('b', 'BEVEL')
            md.width = thick * .42
            md.segments = 4
        bpy.context.view_layer.update()
        return put(o)

    def window(x, y, z, face, wd=.62, ht=1.75):
        """An arched window with its frame and bars; face 'side' or 'front'."""
        rot = Matrix.Identity(4) if face == 'front' else Matrix.Rotation(math.pi / 2, 4, 'Z')
        m = Matrix.Translation((x, y, z)) @ rot
        bm = bmesh.new()
        arc = [(-wd / 2, 0), (wd / 2, 0)] + [(wd / 2 * math.cos(a), ht - wd / 2 + wd / 2 * math.sin(a) * 1.35) for a in [math.pi * i / 12 for i in range(13)]]
        vs = [bm.verts.new((px, -.03, pz)) for px, pz in arc]
        bm.faces.new(vs)
        o = add('pane', from_bm(bm, 'pane', pane, shade=False))
        o.matrix_world = m
        put(o)
        rim = tube([(px, -.05, pz) for px, pz in arc + arc[:1]], .055, trim)
        rim.matrix_world = m
        put(rim)
        for seg in ([(0, -.05, 0), (0, -.05, ht)], [(-wd / 2, -.05, ht * .36), (wd / 2, -.05, ht * .36)], [(-wd / 2, -.05, ht * .68), (wd / 2, -.05, ht * .68)]):
            t = tube(seg, .022, trim)
            t.matrix_world = m
            put(t)

    # The nave runs back from the front wall at y = -3.4.
    cbox((4.6, 7.4, 3.1), (0, .3, 1.55), white)
    prism(4.6, 7.4, 2.35, (0, .3, 3.1), white)
    prism(4.6, 7.4, 2.35, (0, .3, 3.12), slate, .22, .08)
    prism(4.6, 7.4, 2.35, (0, .3, 3.20), SNOW, .27, .24)
    for y in (-2.3, -.6, 1.1, 2.8):
        window(2.31, y, .85, 'side')
    # The tower, belfry and spire.
    cbox((1.9, 1.9, 5.7), (0, -3.9, 2.85), white)
    cbox((2.12, 2.12, .16), (0, -3.9, 5.72), trim)
    cbox((2.05, 2.05, .13), (0, -3.9, 5.86), SNOW, .05)
    cbox((1.35, 1.35, 1.5), (0, -3.9, 6.6), white)
    cbox((1.56, 1.56, .13), (0, -3.9, 7.40), trim)
    cbox((1.5, 1.5, .12), (0, -3.9, 7.52), SNOW, .05)
    window(0, -4.585, 6.0, 'front', .5, 1.15)
    window(.69, -3.9, 6.0, 'side', .5, 1.15)
    spire = lathe('spire', [(.78, 0), (.70, .05), (0.03, 3.3)], slate, 8)
    spire.polygons.foreach_set('use_smooth', [False] * len(spire.polygons))
    o = add('spire', spire, (0, -3.9, 7.55), (0, 0, math.pi / 8))
    bpy.context.view_layer.update()
    put(o)
    cap = lathe('spiresnow', [(.80, 0), (.72, .10), (.40, 1.45), (.36, 1.3)], SNOW, 8)
    cbox((.055, .055, .75), (0, -3.9, 11.1), GOLD, .01)
    cbox((.40, .055, .055), (0, -3.9, 11.2), GOLD, .01)
    window(0, -4.86, 3.35, 'front', .62, 1.3)
    cbox((1.22, .10, 2.2), (0, -4.88, 1.15), trim)
    cbox((.98, .10, 1.95), (0, -4.92, 1.05), door)
    cbox((1.9, 1.0, .22), (0, -5.3, .05), SNOW, .08)
    # A wreath on the door, its red bow, and the lamp over it.
    for i in range(26):
        a = 2 * math.pi * i / 26
        o = add('w', TWIGS[i % 7], (.24 * math.cos(a), -5.0, 1.45 + .24 * math.sin(a)), frame((-math.sin(a), -.3, math.cos(a)), i), 1.3)
        bpy.context.view_layer.update()
        put(o)
    front = Matrix.Translation(C) @ yaw
    lamp, n, l, b = mat('lamp', (.1, .1, .1), .3)
    glow(b, (1, .56, .2), 14)
    put(add('lamp', lathe('lamp', [(0, -.09), (.07, -.05), (.08, .02), (0, .09)], lamp, 16), (0, -5.1, 2.62)))
    point(front @ Vector((0, -5.6, 2.55)), 75, (1, .55, .22), .08)
    for y in (-2.3, -.6, 1.1, 2.8):
        point(front @ Vector((2.95, y, 1.7)), 42, (1, .52, .2), .3)
    # A trodden path to the door, two small lanterns beside it.
    for x, y in ((-1.5, -8.0), (1.5, -8.0), (-1.7, -11.5), (1.7, -11.5)):
        p = front @ Vector((x, y, 0))
        p.z = h(p.x, p.y)
        add('post', lathe('post', [(.06, 0), (.05, .8), (.12, .82), (.12, .86), (0, .87)], WIRE, 12), p)
        add('lantern', lathe('lant', [(0, .87), (.075, .88), (.085, 1.1), (0, 1.12)], lamp, 12), p)
        add('roof', lathe('lroof', [(.14, 1.1), (.09, 1.2), (0, 1.25)], SNOW, 12), p)
        point(p + Vector((0, -.05, 1.25)), 24, (1, .55, .22), .06)

    # A lit tree beside it.
    tx, ty = -17.6, 22.5
    tree((tx, ty, h(tx, ty)), 5.0, 77, snow_twigs)
    names = ['gold', 'red', 'white', 'green']
    for i in range(110):
        t = i / 110
        a = i * 2.39996
        r = 5.0 * (.27 * (1 - t) ** .85 + .012) * .97
        bulb((tx + r * math.cos(a), ty + r * math.sin(a), h(tx, ty) + 5.0 * (.13 + .85 * t) - r * .3), (math.cos(a), math.sin(a), .3), names[i % 4], 2.9, 16)
    star, n, l, b = mat('star', (.8, .55, .2), .3, metal=1)
    glow(b, (1, .58, .18), 7)
    bm = bmesh.new()
    pts = [((.36 if k % 2 == 0 else .15) * math.sin(math.pi * k / 5), (.36 if k % 2 == 0 else .15) * math.cos(math.pi * k / 5)) for k in range(10)]
    f, g = bm.verts.new((0, -.09, 0)), bm.verts.new((0, .09, 0))
    ring = [bm.verts.new((x, 0, z)) for x, z in pts]
    for k in range(10):
        bm.faces.new((f, ring[k], ring[(k + 1) % 10]))
        bm.faces.new((g, ring[(k + 1) % 10], ring[k]))
    add('star', from_bm(bm, 'star', star, shade=False), (tx, ty, h(tx, ty) + 5.2))
    point((tx, ty - 1.2, h(tx, ty) + 1.6), 60, (1, .45, .18), .6)

    # Falling snow, near and far (the near flakes go soft in the lens).
    flake = lathe('flake', [(math.sin(math.pi * i / 6), -math.cos(math.pi * i / 6)) for i in range(7)], SNOW, 8)
    for _ in range(900):
        y = -48 + 80 * R.random() ** .8
        half = (y + 62) * .43
        add('flake', flake, (R.uniform(-half, half), y, R.uniform(-1, 34)), (0, 0, 0), R.uniform(.016, .042))

    # The sky: a deep blue that warms a little at the hills, with stars.
    n, l, bg = world(1.0, color=(.02, .03, .07))
    tc = n.new('ShaderNodeTexCoord')
    sep = n.new('ShaderNodeSeparateXYZ')
    l.new(tc.outputs['Generated'], sep.inputs['Vector'])
    sky = ramp(n, l, sep.outputs['Z'], [(0, (.105, .085, .150)), (.07, (.060, .072, .165)), (.20, (.020, .036, .105)), (.55, (.006, .013, .045))])
    vor = n.new('ShaderNodeTexVoronoi')
    vor.inputs['Scale'].default_value = 190
    l.new(tc.outputs['Generated'], vor.inputs['Vector'])
    st = ramp(n, l, vor.outputs['Distance'], [(0, (1.6, 1.6, 1.8)), (.05, (.35, .35, .45)), (.09, (0, 0, 0))])
    pick = n.new('ShaderNodeSeparateColor')
    l.new(vor.outputs['Color'], pick.inputs['Color'])
    few = n.new('ShaderNodeMath')
    few.operation = 'GREATER_THAN'
    few.inputs[1].default_value = .80
    l.new(pick.outputs[0], few.inputs[0])
    m1 = n.new('ShaderNodeMix')
    m1.data_type = 'RGBA'
    m1.blend_type = 'ADD'
    l.new(few.outputs[0], m1.inputs[0])
    l.new(sky, m1.inputs[6])
    l.new(st, m1.inputs[7])
    l.new(m1.outputs[2], bg.inputs['Color'])
    moon = bpy.data.lights.new('moon', 'SUN')
    moon.energy = .95
    moon.angle = .03
    moon.color = (.58, .72, 1)
    mo = bpy.data.objects.new('moon', moon)
    mo.rotation_euler = (math.radians(48), 0, math.radians(-34))
    COL.objects.link(mo)
    # 71 m across at the church (y 26), the horizon low: the words have the sky.
    c = camera((0, -62, 4.2), (0, 26, 4.2), 44.6, 1.4, 86)
    c.data.shift_y = .192
    scn.view_settings.exposure = .35


def table():
    """Looking down on a dark wooden table edged with fir, gold and red."""
    walnut = wood('walnut', (.022, .010, .006), (.085, .041, .022), 6, .48, coat=.1)
    z = -.6
    k = 0
    while z < .6:
        w = .145
        o = box('plank', (2.2, .02, w - .002), (R.uniform(-.05, .05), .01 + R.uniform(0, .0015), z + w / 2), walnut, .003)
        o.delta_location.x = k * .001
        z += w
        k += 1
    dark, *_ = mat('gap', (.004, .002, .002), .9)
    box('behind', (3, .01, 2), (0, .026, 0), dark, 0)
    up = (0, -1, 0)

    def lie(u, v, deg, ln=.3, s=.95):
        a = math.radians(deg)
        bough((ux(u), -.016, uy(v)), (math.cos(a), -.05, math.sin(a)), ln, .85, s, up)
    # Along the foot and up the right side; a little along the top.
    for u, v, d, ln in ((-3, 47, -12, .36), (-2, 54, 14, .36), (14, 56, 8, .30), (22, 52.5, -10, .27), (33, 56, 9, .30), (46, 57, 12, .28), (58, 55, -4, .30), (70, 57.5, 14, .3), (84, 55, -5, .3),
                        (102, 50, 158, .32), (103, 41, 172, .22), (102, 57, 160, .36), (103, 7, 196, .30), (102, -1, 200, .36), (86, -1.5, 187, .32), (72, -2, 176, .28), (60, -2.5, 188, .28),
                        (45, -2.5, 176, .28), (32, -1.5, -8, .22), (-3, 37, -30, .26), (103, 16, 190, .14)):
        lie(u, v, d, ln)

    def ball(u, v, r, m):
        bauble((ux(u), -r * .98, uy(v)), r, m, (R.uniform(-.6, .6), R.uniform(-1.5, 1.5), 0))
    for u, v, r, m in ((6.5, 49.8, .034, REDG), (11.4, 52.6, .025, GOLD), (3, 44.6, .021, BRUSHED), (27.5, 53.2, .028, GOLD), (31.5, 55.2, .021, REDM), (52, 53.7, .030, REDG), (56.6, 55.6, .021, BRUSHED),
                       (76, 54, .029, GOLD), (96, 3.5, .030, REDG), (91.4, 1.2, .021, GOLD), (66, .6, .024, REDM), (50.5, .2, .021, GOLD), (98.5, 47.5, .023, GOLD)):
        ball(u, v, r, m)
    for u, v in ((17.5, 51.6), (40, 54.2), (63.5, 53.6), (98, 9), (79.5, .8), (38.5, .4), (0.8, 40.5)):
        add('cone', CONE_ME, (ux(u), -.024, uy(v)), (R.uniform(-.3, .3), R.uniform(-1.5, 1.5), R.random() * 6), 1.15)
    for u, v in ((9.5, 46.6), (24, 50.8), (36, 52.8), (48, 54.6), (60, 52.4), (71.5, 52.8), (88, 3.6), (73, 1.6), (57, .8), (100.5, 12)):
        berries((ux(u), -.02, uy(v)), 8, .0065, .012)
    # Small warm lights on a thin wire, winding through the fir.
    names = ['white', 'gold']
    pts, i = [], 0
    run = [(-2, 51), (12, 49.5), (24, 54.5), (38, 51.6), (50, 56), (64, 52), (78, 55.6), (92, 52.2), (103, 46)]
    run2 = [(28, 1.4), (42, 3.2), (56, -.4), (70, 3.4), (82, .2), (94, 6.4), (102, 11)]
    for line in (run, run2):
        pts = []
        for (a, c), (d, e) in zip(line, line[1:]):
            for k in range(8):
                t = k / 8
                s = t * t * (3 - 2 * t)
                pts.append(Vector((ux(a + (d - a) * t), -.026 + .008 * math.sin(i), uy(c + (e - c) * s))))
                i += 1
        tube(pts, .0009, CAP)
        for j in range(1, len(pts), 3):
            p = pts[j]
            bulb(p, (R.uniform(-1, 1), -.6, R.uniform(-1, 1)), names[j % 2], .36, 26)
            point(p + Vector((0, -.022, 0)), .10, (1, .52, .18), .008)

    world(.25, 'interior.exr', (1, .86, .72))
    area((-1.7, -1.5, 1.5), (0, 0, 0), (1.1, .8), 46, (1, .86, .70))
    area((1.6, -2.6, -.6), (0, 0, 0), (1.2, 1.2), 9, (.72, .82, 1))
    camera((0, -4.2, 0), (0, 0, 0), 94.5, 8, 4.17)
    scn.view_settings.exposure = .15


def woods():
    """The snow-day slide's night: snowy firs out of focus, a house light far off."""
    from mathutils import noise as mn
    for q in range(4):
        TREE_TWIGS.append(twig_mesh(40 + q, needles=150, needle=.034))
    snow_twigs = [twig_mesh(60 + q, needles=150, needle=.032, snow=True) for q in range(3)]

    def h(x, y):
        return .5 * mn.noise(Vector((x * .09, y * .09, 1))) + max(0, y - 10) * .05
    snowy_ground((60, -14, 80), 160, h)
    for i, (x, y, t) in enumerate([(-11, 13, 10), (-7.5, 19, 9), (-15, 20, 12), (-3.2, 26, 9.5), (-19, 27, 12), (.8, 31, 9), (4.4, 27, 8), (8, 21, 10), (11.8, 15, 9.5), (15, 21, 12), (19, 25, 11), (-10, 33, 13), (12, 33, 13), (5, 38, 11), (-4, 40, 12), (22, 34, 14), (-24, 34, 14)] + [(-34 + q * 3.1 + R.uniform(-1, 1), R.uniform(42, 60), R.uniform(9, 14)) for q in range(23)]):
        tree((x, y, h(x, y) - .2), t, 100 + i, snow_twigs)
    warm, n, l, b = mat('warm', (.1, .1, .1), .4)
    glow(b, (1, .52, .18), 16)
    for x, y, z in ((2.3, 36, 2.6), (3.0, 36, 2.6), (1.6, 36.2, 2.6), (-6.3, 44, 3.6), (-5.6, 44, 3.6), (8.8, 46, 4.2)):
        box('w', (.42, .05, .62), (x, y, z), warm, 0)
    n, l, bg = world(1.0, color=(.02, .03, .07))
    tc = n.new('ShaderNodeTexCoord')
    sep = n.new('ShaderNodeSeparateXYZ')
    l.new(tc.outputs['Generated'], sep.inputs['Vector'])
    l.new(ramp(n, l, sep.outputs['Z'], [(0, (.050, .085, .20)), (.12, (.022, .046, .135)), (.5, (.006, .013, .050))]), bg.inputs['Color'])
    moon = bpy.data.lights.new('moon', 'SUN')
    moon.energy = .75
    moon.angle = .05
    moon.color = (.55, .70, 1)
    mo = bpy.data.objects.new('moon', moon)
    mo.rotation_euler = (math.radians(50), 0, math.radians(-40))
    COL.objects.link(mo)
    c = camera((0, -8, 2.0), (0, 20, 3.6), 30, .75, 4)
    c.data.shift_y = .06
    scn.view_settings.exposure = .5


def drift():
    """The snow the phone stands in, close up: 100u is 0.40 m, a real phone's scale."""
    from mathutils import noise as mn
    k = .0040   # metres in 1u
    fresh, n, l, b = mat('fresh', (.90, .93, .98), .5, sss=.5)
    b.inputs['Subsurface Radius'].default_value = (.010, .013, .018)
    b.inputs['Subsurface Scale'].default_value = .5
    g1 = noise(n, l, 420, 6, None, .75)
    g2 = noise(n, l, 1500, 3, None, .7)
    add_ = n.new('ShaderNodeMath')
    add_.operation = 'ADD'
    l.new(g1, add_.inputs[0])
    l.new(g2, add_.inputs[1])
    bump(n, l, b, add_.outputs[0], .75, .0016)

    def h(x, y):
        """Height at x (u from the middle) and y (u behind the glass, 0 at the phone)."""
        z = 1.5 * mn.noise(Vector((x * .045, y * .05, 5))) + .75 * mn.noise(Vector((x * .13, y * .12, 9))) + .16 * mn.noise(Vector((x * .5, y * .5, 2)))
        z += 2.6 * math.exp(-((x - 25) / 13.5) ** 2 - ((y + 1.0) / 7) ** 2)          # banked round the phone
        z += 1.5 * math.exp(-((x + 47) / 12) ** 2)
        z -= .03 * max(0, -y)                                                            # down toward the viewer
        return z
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=700, y_segments=420, size=1)
    base = (28.125 - 48.2)
    for v in bm.verts:
        x, y = v.co.x * 66, -70 + (v.co.y + 1) * .5 * 78
        z = h(x, y)
        v.co = Vector((x * k, y * k, (base + z) * k))
    add('drift', from_bm(bm, 'drift', fresh))
    lump = []
    for q in range(5):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
        for v in bm.verts:
            v.co *= 1 + .42 * mn.noise(v.co * 1.3 + Vector((q * 9, 0, 0))) + .12 * mn.noise(v.co * 5)
        lump.append(from_bm(bm, 'lump', fresh))
    for _ in range(150):
        near = R.random() < .6
        x = R.gauss(25, 10) if near else R.uniform(-60, 60)
        y = R.gauss(-3.5, 2.5) if near else R.uniform(-22, 4)
        r = .05 + .36 * R.random() ** 5
        add('lump', R.choice(lump), (x * k, y * k, (base + h(x, y) + r * .1) * k), (R.random() * 6, R.random() * 6, 0), r * k)
    world(1.0, color=(.035, .060, .135))
    area((-.5, .35, .42), (0, 0, -.08), (.35, .35), 2.0, (.58, .73, 1))
    area((.45, .30, .35), (.1, 0, -.08), (.3, .3), 1.1, (.55, .70, 1))
    area((25 * k, -.012, -.02), (25 * k, -.10, -.085), (.07, .10), .10, (.62, .76, 1))   # the screen's light
    scn.render.film_transparent = True
    camera((0, -1.3, .10), (0, 0, 0), 36 * 1.3037 / .40, 11, 1.29)
    scn.view_settings.exposure = .55


SCENES = {'mantel': mantel, 'village': village, 'table': table, 'woods': woods, 'drift': drift}
SCENES[SCENE]()

# ── render ───────────────────────────────────────────────────────────────────
scn.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == kind
        scn.cycles.device = 'GPU'
        break
    except Exception as e:  # noqa: BLE001
        print('no', kind, e)
c = scn.cycles
c.samples = SAMPLES
c.use_adaptive_sampling = True
c.adaptive_threshold = .015
c.use_denoising = True
c.denoiser = 'OPENIMAGEDENOISE'
c.max_bounces = 8
c.transparent_max_bounces = 8
c.sample_clamp_indirect = 6
c.caustics_reflective = False
c.caustics_refractive = False
c.seed = 7
scn.render.use_persistent_data = True
scn.render.resolution_x = WIDTH
scn.render.resolution_y = round(WIDTH * 9 / 16)
scn.render.resolution_percentage = 100
scn.render.image_settings.file_format = 'PNG'
scn.render.image_settings.color_depth = '16'
scn.view_settings.view_transform = 'AgX'
scn.view_settings.look = 'AgX - Medium High Contrast'

queue = ['off', 'on'] if WHICH == 'both' else [WHICH]
state = {'busy': False}


def light(on):
    for target, value in LIT:
        v = value if on else 0
        if hasattr(target, 'energy'):
            target.energy = v
        else:
            target.default_value = v


def finished(*_):
    state['busy'] = False


bpy.app.handlers.render_complete.append(finished)
bpy.app.handlers.render_cancel.append(finished)


def step():
    if state['busy']:
        return .5
    if not queue:
        print('done', SCENE)
        bpy.ops.wm.quit_blender()
        return None
    which = queue.pop(0)
    light(which == 'on')
    scn.render.filepath = os.path.join(OUT, f'{SCENE}-{which}.png')
    state['busy'] = True
    bpy.ops.render.render('INVOKE_DEFAULT', write_still=True)
    return 1.0


bpy.app.timers.register(step, first_interval=1.5)
