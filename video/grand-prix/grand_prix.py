"""
Awana Grand Prix - 22-second silent promo  (Blender 5.2 LTS)
============================================================

What this file does, in plain English
-------------------------------------
It is a recipe. Blender reads it top to bottom and BUILDS our own sanctuary
and race from scratch, matched to the owner's photo of the real room (2025):
the bright room with its peaked white ceiling and rows of can lights, tan
walls, the projector screen high under the ridge, the dark-carpeted stage
with its honey-oak steps, the long shiny ribbed aluminium 4-lane track
running from the start gate at the back of the stage down over the steps to
the floor, four homemade pinewood cars at the gate, the flags, trophies and
drums on the left, the red table with the black numbered car board, the
checkered cloth and the blue screen on the right. Then it renders the 3D
shots, lays the flat brand cards over them (made in HTML by cards.mjs with
the kit's own fonts and colours) and glues it all into a silent .mp4.

    blender --factory-startup -b -P grand_prix.py -- --mode preview [--ref photo.jpg]
        960x540, 30 fps, EEVEE: output/Grand Prix - PREVIEW.mp4 + output/contact.png
        (+ output/compare.png, the photo beside frame 1, given --ref)
    blender --factory-startup -b -P grand_prix.py -- --mode final
        1920x1080, 60 fps, Cycles on the graphics card, motion blur:
        output/Grand Prix.mp4
    blender --factory-startup -b -P grand_prix.py -- --mode stills --frames 60,200,400
        a few raw 3D frames (no cards) into output/stills, for checking the look
    blender --factory-startup -b -P grand_prix.py
        just builds the scene and saves output/Grand Prix.blend to look around

The look: a calm church announcement, not a car commercial. Real-world units
(metres; a car is 7 in = 0.178 m), bright, even daylight, slow pushes and
smooth tracking, shallow focus. No shake, no whip pans, no tilted horizons,
no sparks, no coloured gels, no lens streaks, no flares.

The story (seconds; 30 fps frame = seconds x 30 + 1)
-----------------------------------------------------
  0-4.5   From where the photo was taken (on the floor in front of the
          steps, the whole room in view), a slow push up along the track to
          the start gate where four cars wait.
          Card: "The Awana Grand Prix is back."
  4.5-11  The pins drop; the cars roll and pick up speed down the long
          track (gentle slow motion); the camera rolls back down the track
          ahead of them, looking back up at them with the room behind, and
          they come to rest on the run-out. No words.
  11-16   A slow sideways dolly along the numbered car board on the red
          table. Card: "This year, grown-ups race too." then, smaller,
          "Kids race first. Then Trek, Journey and adults race together."
  16-22   The end card (title, leagues, dates, the church's two-line logo),
          at rest from 16.7 s to the end.
"""

import bpy, bmesh, json, math, os, random, subprocess, sys, time, shutil
from mathutils import Vector, Matrix, Euler, Quaternion
from bpy_extras import anim_utils

# ---------------------------------------------------------------- settings --
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
BRAND = os.path.join(REPO, "shared", "brand")
FONTS = os.path.join(BRAND, "fonts")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    if name in ARGS:
        i = ARGS.index(name)
        return ARGS[i + 1] if i + 1 < len(ARGS) and not ARGS[i + 1].startswith("--") else True
    return default


MODE = arg("--mode", "build")        # build | preview | final | stills
OUT_DIR = arg("--out", os.path.join(HERE, "output"))
FPS = 30
F_END = 660                            # the whole video (22 s)
F_3D = 490                             # the 3D shots end here (the end card covers the rest)
RATE = int(arg("--fps", 60 if MODE == "final" else FPS))
assert RATE % FPS == 0, "--fps must be a multiple of 30"
KR = RATE // FPS
PRE = "[grand-prix]"

# ------------------------------------------------------------- the walls ---
# The church's FRONT wall (the one behind the stage, the projection screen
# and the track's start gate; BACK_WALL in the room's own coordinates below)
# is painted slate blue-gray since 2026. ONE number to adjust after a photo:
# linear RGB, as in the owner's kvbc3d model (its wall_slate); about #8B9BAA.
FRONT_WALL_RGB = (0.26, 0.33, 0.40)
# The side walls (and the wall behind the camera): cream (kvbc3d wall_cream).
SIDE_WALL_RGB = (0.80, 0.74, 0.60)
# Poly Haven's CC0 painted_plaster_wall texture, from the kvbc3d model's
# folder; without it the walls get a faint procedural mottle instead.
TEX_DIR = arg("--tex", os.path.join(os.path.expanduser("~"), "kvbc3d", "tex"))

# ------------------------------------------------------------- the timeline --
# frame numbers at 30 fps (frame 1 = 0.00 s, frame 31 = 1.00 s)
T = dict(
    race=136,          # CUT: beside the gate (4.5 s)
    pins=150,          # the pins drop, the cars go
    board=331,         # CUT: the car board (11.0 s)
    card1=(31, 126),   # card 1 in, out
    card2=(352, 462),  # card 2 headline in, out
    card2b=376,        # its smaller line, a beat later
    wipe=(466, 486),   # the end card's field wipes up over the board shot
    end_text=(482, 500),  # the end card's words settle; at rest from 500 (16.6 s)
)
CUTS = [T["race"], T["board"]]

# ---------------------------------------------------------------- brand ---
with open(os.path.join(BRAND, "tokens.json")) as fh:
    TOK = json.load(fh)
HOUSE = TOK["house"]


def lin(hexstr, a=1.0):
    """'#B3D0E7' -> linear RGBA (what Blender's colour sockets want)."""
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, a)


# ------------------------------------------------- real-world dimensions ---
IN = 0.0254
CAR_L = 7.0 * IN                 # 7 inches long
CAR_W = 1.75 * IN
BLOCK_H = 1.25 * IN
WHEEL_R = 0.59 * IN              # 1.18 in plastic wheels (the Awana kit)
WHEEL_W = 0.35 * IN
WHEELBASE = 4.375 * IN
AXLE_Z = WHEEL_R
BODY_Z = AXLE_Z - 0.3 * IN       # underside of the block
WHEEL_Y = CAR_W / 2 + 0.0008 + WHEEL_W / 2
LANE_PITCH = 3.5 * IN
LANES_Y = [(i - 1.5) * LANE_PITCH for i in range(4)]
GUIDE_W, GUIDE_H = 1.6 * IN, 0.25 * IN
TRACK_HW = 2 * LANE_PITCH + 0.02

# The world: x runs along the track from the gate (x = 0) toward the camera
# that took the reference photo (x = CAM0.x); y across (+y is the right of
# the picture); z up. The track lies along y = 0.
#
# The room is built in its own frame ("room local") and turned a little:
# in the photo the stage front is not square to the track (its right end is
# nearer the camera), and the track runs 0.7 m left of the room's centre
# line (the ridge and the projector screen are right of it). ROOM_O is the
# room's origin in the world, ROOM_YAW its turn.
ROOM_O = Vector((0.0, 0.70, 0.0))
ROOM_YAW = math.radians(-7.0)
_RC, _RS = math.cos(ROOM_YAW), math.sin(ROOM_YAW)


def l2w(x, y, z=0.0):
    """Room-local point -> world."""
    return Vector((ROOM_O.x + _RC * x - _RS * y, ROOM_O.y + _RS * x + _RC * y, z))


def w2l(x, y, z=0.0):
    """World point -> room-local."""
    dx, dy = x - ROOM_O.x, y - ROOM_O.y
    return Vector((_RC * dx + _RS * dy, -_RS * dx + _RC * dy, z))


# the room, in room-local metres (measured off the reference photo)
STAGE_H = 0.60
STAGE_FRONT = 2.85               # the stage's front edge
STEP_D, STEP_H = 0.35, 0.20      # two oak treads, three risers
N_STEPS = 2
BACK_WALL = -1.05
FRONT_WALL = 14.0
ROOM_HW = 6.2                    # half the room's width
EAVE_Z, RIDGE_Z = 2.75, 3.95     # the peaked ceiling: walls meet it, its ridge
CAM0 = Vector((5.5, 0.95, 1.70))  # where the photo was taken (world)


def ceil_z(y_local):
    return RIDGE_Z - (RIDGE_Z - EAVE_Z) * min(abs(y_local), ROOM_HW) / ROOM_HW


# the track profile (world x -> lane surface height), read off the photo:
# the gate up on its stand at the back of the stage, a steep drop, then a
# long, gentle run over the stage edge and the steps, down to the floor
# behind the camera, and a flat run-out
X_START, X_END = -0.32, 12.0
TRACK_PTS = [(-0.32, 1.76), (0.0, 1.66), (0.55, 1.42), (1.25, 1.08), (2.0, 0.90), (2.9, 0.82),
             (4.4, 0.75), (6.6, 0.48), (8.6, 0.12), (9.6, 0.045), (12.0, 0.045)]
Z_TOP = TRACK_PTS[1][1]
_XS = [X_START + i * 0.005 for i in range(int((X_END - X_START) / 0.005) + 1)]


def _smooth(t):
    t = max(0.0, min(1.0, t)); return t * t * (3 - 2 * t)


def _pchip(pts):
    """Monotone cubic through the points (no overshoot, smooth slope)."""
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    n = len(pts)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [d[0]] + [0.0] * (n - 2) + [d[-1]]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(x):
        i = max(0, min(n - 2, next((k for k in range(n - 1) if x <= xs[k + 1]), n - 2)))
        t = (x - xs[i]) / h[i]
        h00, h10 = 2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t
        h01, h11 = -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2
        return h00 * ys[i] + h10 * h[i] * m[i] + h01 * ys[i + 1] + h11 * h[i] * m[i + 1]
    return f


_PF = _pchip(TRACK_PTS)
_ZS = [_PF(x) for x in _XS]


def _idx(x):
    return min(max(int((x - X_START) / 0.005), 0), len(_XS) - 2)


def tz(x):
    i = _idx(x); t = (x - _XS[i]) / 0.005
    return _ZS[i] + (_ZS[i + 1] - _ZS[i]) * t


def tslope(x):
    i = _idx(x)
    return (_ZS[i + 1] - _ZS[i]) / 0.005


# arclength table: s = 0 at the gate (x = 0)
_SS = [0.0]
for _i in range(1, len(_XS)):
    _SS.append(_SS[-1] + math.hypot(0.005, _ZS[_i] - _ZS[_i - 1]))
_S0 = _SS[_idx(0.0)]
_SS = [s - _S0 for s in _SS]


def s2x(s):
    import bisect
    i = min(max(bisect.bisect_left(_SS, s), 1), len(_SS) - 1)
    s0, s1 = _SS[i - 1], _SS[i]
    return _XS[i - 1] + 0.005 * (s - s0) / max(s1 - s0, 1e-9)


def ground_local(xl):
    """Height of the floor (stage, steps, sanctuary floor) at room-local x."""
    if xl < STAGE_FRONT:
        return STAGE_H
    k = int((xl - STAGE_FRONT) / STEP_D) + 1
    return max(0.0, STAGE_H - k * STEP_H)


def ground(x, y=0.0):
    """Height of the floor under the world point (x, y)."""
    return ground_local(w2l(x, y).x)


def track_point(s, y, h=0.0):
    """Point on the lane surface at arclength s, across-track y, h above it."""
    x = s2x(s)
    n = Vector((-tslope(x), 0, 1)).normalized()
    return Vector((x, y, tz(x))) + n * h


def track_pitch(s):
    return math.atan(-tslope(s2x(s)))


for _x in [i * 0.05 for i in range(int(X_END / 0.05))]:
    for _y in (-0.2, 0.2):
        assert tz(_x) > ground(_x, _y) + 0.03, f"track hits the stage/steps at x={_x:.2f}"


# ------------------------------------------------------------------ easing --
def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(t):
    return _smooth(t)


def ease_io(t):
    t = clamp(t); return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def ease_out(t):
    t = clamp(t); return 1 - (1 - t) ** 3


def ramp(f, a, b):
    return clamp((f - a) / max(b - a, 1e-9))


def lerp(a, b, t):
    return a + (b - a) * t


def bezier(p1x, p1y, p2x, p2y):
    """CSS cubic-bezier(p1x, p1y, p2x, p2y) as a function of t in 0..1
    (the kit's motion curves, tokens.json motion.curves)."""
    def bx(u, a, b):
        return 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3

    def f(t):
        t = clamp(t)
        lo, hi = 0.0, 1.0
        for _ in range(40):
            mid = (lo + hi) / 2
            if bx(mid, p1x, p2x) < t:
                lo = mid
            else:
                hi = mid
        return bx((lo + hi) / 2, p1y, p2y)
    return f


CURVE = {k: bezier(*v) for k, v in TOK["motion"]["curves"].items()}


# ---------------------------------------------------------- bake helpers ---
def channelbag(idb):
    ad = idb.animation_data
    return anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)


TRACKS = {}


def K(owner, attr, f, val, interp="LINEAR"):
    """Queue a key: owner.attr = val at frame f. Flushed in one go by flush()."""
    k = (owner.as_pointer(), attr)
    if k not in TRACKS:
        TRACKS[k] = [owner, attr, {}, interp]
    if isinstance(val, (Vector, Quaternion, Euler)):
        val = tuple(val)
    TRACKS[k][2][f] = val


def flush():
    """Write every queued key straight into the f-curves, LINEAR, with a
    CONSTANT hold on the frame before each cut so motion blur and the 60 fps
    in-betweens never smear one shot into the next."""
    cut_before = {c - 1 for c in CUTS}
    n = 0
    for owner, attr, d, interp in TRACKS.values():
        frames = sorted(d)
        v0 = d[frames[0]]
        multi = isinstance(v0, tuple)
        cur = getattr(owner, attr)
        if multi:
            for i, v in enumerate(v0):
                cur[i] = v
        else:
            setattr(owner, attr, v0)
        owner.keyframe_insert(attr, frame=frames[0])
        path = owner.path_from_id(attr)
        cb = channelbag(owner.id_data)
        for i in (range(len(v0)) if multi else [-1]):
            fc = next(fc for fc in cb.fcurves if fc.data_path == path and (i < 0 or fc.array_index == i))
            kp = fc.keyframe_points
            kp.clear(); kp.add(len(frames))
            co = []
            for f in frames:
                co += [float(f), float(d[f][i] if multi else d[f])]
            kp.foreach_set("co", co)
            for j, f in enumerate(frames):
                kp[j].interpolation = "CONSTANT" if (interp == "CONSTANT" or f in cut_before) else interp
            fc.update()
            n += len(frames)
    print(f"{PRE} baked {n} keys on {len(TRACKS)} channels", flush=True)


# ------------------------------------------------------- scene helpers -----
def link(obj, coll):
    coll.objects.link(obj)
    return obj


def new_coll(name, sc=None):
    c = bpy.data.collections.new(name)
    (sc or bpy.context.scene).collection.children.link(c)
    return c


def mesh_obj(name, verts, faces, coll, mats=()):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = link(bpy.data.objects.new(name, me), coll)
    for m in mats:
        me.materials.append(m)
    return o


def bm_obj(name, bm, coll, mats=()):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me), coll)
    for m in mats:
        me.materials.append(m)
    return o


def _faces_of(verts):
    return {f for v in verts for f in v.link_faces}


def bm_box(bm, center, size, mat=0, rot=None):
    m = Matrix.Translation(Vector(center)) @ (rot.to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*size, 1))
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    for f in _faces_of(r["verts"]):
        f.material_index = mat
    return r["verts"]


def bm_cyl(bm, center, r, depth, axis="Z", mat=0, seg=20, r2=None):
    rot = {"Z": Matrix(), "Y": Matrix.Rotation(math.pi / 2, 4, "X"), "X": Matrix.Rotation(math.pi / 2, 4, "Y")}[axis]
    m = Matrix.Translation(Vector(center)) @ rot
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                                radius2=r if r2 is None else r2, depth=depth, matrix=m)
    for f in _faces_of(res["verts"]):
        f.material_index = mat
    return res["verts"]


def bm_sphere(bm, center, r, mat=0, scale=(1, 1, 1)):
    res = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r,
                                    matrix=Matrix.Translation(Vector(center)) @ Matrix.Diagonal((*scale, 1)))
    for f in _faces_of(res["verts"]):
        f.material_index = mat
    return res["verts"]


def look_quat(loc, target):
    """Level camera (no roll) at loc looking at target."""
    return (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.name = "Grand Prix"
    sc.render.fps = RATE
    sc.render.frame_map_old, sc.render.frame_map_new = FPS, RATE
    sc.frame_start, sc.frame_end = 1, F_3D * KR
    sc.unit_settings.system = "METRIC"
    return sc


# ------------------------------------------------------------- materials ---
def _bsdf_mat(name):
    m = bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (600, 0)
    b = nt.nodes.new("ShaderNodeBsdfPrincipled"); b.location = (300, 0)
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m, nt, b


def mat(name, color, rough=0.5, metal=0.0, coat=0.0, emit=0.0, emit_color=None):
    m, nt, b = _bsdf_mat(name)
    c = lin(color) if isinstance(color, str) else color
    b.inputs["Base Color"].default_value = c
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.08
    if emit:
        b.inputs["Emission Color"].default_value = lin(emit_color) if emit_color else c
        b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = c
    return m


def emit_mat(name, color, strength=1.0):
    m = bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = lin(color)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m


def mixc(nt, fac, a, b):
    n = nt.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"
    ins = [s for s in n.inputs if s.type == "RGBA"]
    fin = [s for s in n.inputs if s.name == "Factor" and s.type == "VALUE"][0]
    for sock, v in ((fin, fac), (ins[0], a), (ins[1], b)):
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, sock)
        else:
            sock.default_value = v
    return [o for o in n.outputs if o.type == "RGBA"][0]


def math_node(nt, op, a, b=None, c=None):
    n = nt.nodes.new("ShaderNodeMath"); n.operation = op
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, n.inputs[i])
        else:
            n.inputs[i].default_value = v
    return n.outputs[0]


def grain(nt, light_c, dark_c, scale, stretch=(1.0, 14.0, 14.0)):
    """Wood grain along object X: stretched noise between two colours."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale; nz.inputs["Detail"].default_value = 6.0
    nz.inputs["Distortion"].default_value = 0.6
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    r = nt.nodes.new("ShaderNodeValToRGB")
    r.color_ramp.elements[0].position = 0.3; r.color_ramp.elements[0].color = lin(light_c)
    r.color_ramp.elements[1].position = 0.75; r.color_ramp.elements[1].color = lin(dark_c)
    nt.links.new(nz.outputs["Fac"], r.inputs[0])
    return r.outputs["Color"]


def wood_mat(name, light_c="#E6C594", dark_c="#C99A62", rough=0.6, coat=0.0, scale=6.0,
             stretch=(1.0, 14.0, 14.0)):
    m, nt, b = _bsdf_mat(name)
    nt.links.new(grain(nt, light_c, dark_c, scale, stretch), b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.12
    m.diffuse_color = lin(light_c)
    return m


def derby_paint(name, base, stripes=(), zones=(), rough=0.30, coat=1.0, coat_rough=0.035):
    """A hand-painted pinewood car: enamel (base colour; None = natural pine
    under varnish) over the block's grain, which shows a little through the
    paint as colour and as raised grain; faint brush streaks along the car;
    roughness that varies a little; paint pooled darker in the crevices and
    thinner (lighter) on sharp edges (Cycles); a glossy clearcoat with a
    trace of orange peel. stripes: (y centre, half width, colour) painted
    down the car (object y); zones: (x0, x1, z0, z1, |y| max, colour) such
    as painted windows or a cockpit."""
    m, nt, b = _bsdf_mat(name)
    N, L = nt.nodes, nt.links
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sep.inputs[0])
    # the pine: growth rings as bands along the car, wobbled by noise
    wv = N.new("ShaderNodeTexWave"); wv.wave_type = "BANDS"; wv.bands_direction = "Y"
    wv.inputs["Scale"].default_value = 260.0; wv.inputs["Distortion"].default_value = 14.0
    wv.inputs["Detail"].default_value = 3.0; wv.inputs["Detail Scale"].default_value = 1.5
    mpw = N.new("ShaderNodeMapping"); mpw.inputs["Scale"].default_value = (0.08, 1.0, 1.6)
    L.new(tc.outputs["Object"], mpw.inputs["Vector"]); L.new(mpw.outputs["Vector"], wv.inputs["Vector"])
    ring = math_node(nt, "POWER", wv.outputs["Fac"], 3.0)
    # brush streaks: noise stretched along x
    br = N.new("ShaderNodeTexNoise"); br.inputs["Scale"].default_value = 420.0; br.inputs["Detail"].default_value = 4.0
    mpb = N.new("ShaderNodeMapping"); mpb.inputs["Scale"].default_value = (0.06, 1.0, 1.0)
    L.new(tc.outputs["Object"], mpb.inputs["Vector"]); L.new(mpb.outputs["Vector"], br.inputs["Vector"])
    if base is None:
        col = mixc(nt, math_node(nt, "MULTIPLY", ring, 0.75), lin("#EACD9C"), lin("#C99258"))
    else:
        col = mixc(nt, math_node(nt, "MULTIPLY", ring, 0.06), lin(base), (0.0, 0.0, 0.0, 1.0))
    for (yc, w, sc) in stripes:
        d = math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", sep.outputs["Y"], yc))
        k = math_node(nt, "LESS_THAN", d, w)
        k = math_node(nt, "MULTIPLY", k, math_node(nt, "GREATER_THAN", sep.outputs["Z"], BODY_Z + 0.002))
        col = mixc(nt, k, col, mixc(nt, math_node(nt, "MULTIPLY", ring, 0.05), lin(sc), (0, 0, 0, 1)))
    for (x0, x1, z0, z1, ym, zc) in zones:
        k = math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", sep.outputs["X"], x0),
                      math_node(nt, "LESS_THAN", sep.outputs["X"], x1))
        k = math_node(nt, "MULTIPLY", k, math_node(nt, "MULTIPLY",
                      math_node(nt, "GREATER_THAN", sep.outputs["Z"], z0), math_node(nt, "LESS_THAN", sep.outputs["Z"], z1)))
        k = math_node(nt, "MULTIPLY", k, math_node(nt, "LESS_THAN", math_node(nt, "ABSOLUTE", sep.outputs["Y"]), ym))
        col = mixc(nt, k, col, lin(zc))
    # paint thinner on the sharp edges, pooled in the crevices
    geo = N.new("ShaderNodeNewGeometry")
    edge = math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", geo.outputs["Pointiness"], 0.52), 3.0)
    edge = math_node(nt, "MINIMUM", math_node(nt, "MAXIMUM", edge, 0.0), 0.25)
    col = mixc(nt, edge, col, (1.0, 0.97, 0.92, 1.0))
    ao = N.new("ShaderNodeAmbientOcclusion"); ao.inputs["Distance"].default_value = 0.004; ao.samples = 8
    L.new(col, ao.inputs["Color"])
    col = mixc(nt, math_node(nt, "SUBTRACT", 1.0, ao.outputs["AO"]), ao.outputs["Color"],
               mixc(nt, 0.35, ao.outputs["Color"], (0, 0, 0, 1)))
    L.new(col, b.inputs["Base Color"])
    L.new(math_node(nt, "MULTIPLY_ADD", br.outputs["Fac"], 0.14, rough - 0.07), b.inputs["Roughness"])
    # raised grain and the brush, under the paint
    bh = math_node(nt, "ADD", math_node(nt, "MULTIPLY", ring, 0.5), br.outputs["Fac"])
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.10 if base is not None else 0.16
    bump.inputs["Distance"].default_value = 0.00015
    L.new(bh, bump.inputs["Height"]); L.new(bump.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = coat_rough
    b.inputs["Coat IOR"].default_value = 1.5
    if coat:   # orange peel: the faintest ripple in the clearcoat
        op = N.new("ShaderNodeTexNoise"); op.inputs["Scale"].default_value = 2600.0
        L.new(tc.outputs["Object"], op.inputs["Vector"])
        cb = N.new("ShaderNodeBump"); cb.inputs["Strength"].default_value = 0.025
        cb.inputs["Distance"].default_value = 0.00005
        L.new(op.outputs["Fac"], cb.inputs["Height"]); L.new(cb.outputs["Normal"], b.inputs["Coat Normal"])
    m.diffuse_color = lin(base) if base else lin("#E2C18E")
    return m


def paint_mat(name, base, stripe=None, stripe_w=0.004, rough=0.4, coat=0.0):
    """A board car's paint (see derby_paint): one optional centre stripe."""
    return derby_paint(name, base, [(0.0, stripe_w, stripe)] if stripe else (), rough=rough,
                       coat=max(coat, 0.35), coat_rough=0.05 if coat else 0.12)


def plastic_mat(name, color, rough):
    """Moulded black plastic: a slight sheen, a little roughness variation."""
    m, nt, b = _bsdf_mat(name)
    b.inputs["Base Color"].default_value = lin(color)
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 900.0
    nt.links.new(math_node(nt, "MULTIPLY_ADD", nz.outputs["Fac"], 0.12, rough - 0.06), b.inputs["Roughness"])
    b.inputs["Specular IOR Level"].default_value = 0.55
    m.diffuse_color = lin(color)
    return m


def tungsten_mat():
    """Tungsten putty-grey metal, ground flat: dull, with fine swirl marks."""
    m, nt, b = _bsdf_mat("Tungsten")
    b.inputs["Base Color"].default_value = lin("#8A8C90")
    b.inputs["Metallic"].default_value = 1.0
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1500.0
    nt.links.new(math_node(nt, "MULTIPLY_ADD", nz.outputs["Fac"], 0.15, 0.22), b.inputs["Roughness"])
    m.diffuse_color = lin("#8A8C90")
    return m


def plaster_mat(name, tint, rough=0.88, scale=0.4):
    """Painted plaster in the given colour (linear RGB), as in the owner's
    kvbc3d model: Poly Haven's CC0 painted_plaster_wall photo (box-projected,
    its light and dark only, at +-4 %) when TEX_DIR has it, else a faint
    procedural mottle."""
    m, nt, b = _bsdf_mat(name)
    N, L = nt.nodes, nt.links
    tc = N.new("ShaderNodeTexCoord")
    mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (scale, scale, scale)
    L.new(tc.outputs["Object"], mp.inputs["Vector"])
    diff = os.path.join(TEX_DIR, "painted_plaster_wall-diff.jpg")
    if os.path.exists(diff):
        im = N.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(diff, check_existing=True)
        im.projection = "BOX"; im.projection_blend = 0.3
        L.new(mp.outputs["Vector"], im.inputs["Vector"])
        val = N.new("ShaderNodeRGBToBW"); L.new(im.outputs["Color"], val.inputs["Color"])
        v = val.outputs["Val"]
    else:
        nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 18.0; nz.inputs["Detail"].default_value = 8.0
        L.new(mp.outputs["Vector"], nz.inputs["Vector"])
        v = nz.outputs["Fac"]
    mr = N.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.2; mr.inputs["From Max"].default_value = 0.8
    mr.inputs["To Min"].default_value = 0.96; mr.inputs["To Max"].default_value = 1.04
    L.new(v, mr.inputs["Value"])
    mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    ins = [s for s in mul.inputs if s.type == "RGBA"]
    ins[0].default_value = (*tint, 1.0)
    L.new(mr.outputs["Result"], ins[1])
    L.new([o for o in mul.outputs if o.type == "RGBA"][0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.04; bp.inputs["Distance"].default_value = 0.003
    L.new(v, bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    m.diffuse_color = (*tint, 1.0)
    return m


def ribbed_alu(name):
    """The track: bright, shiny extruded aluminium with fine ribs along its
    length. Fully metallic and nearly polished, so the ceiling cans show in it
    as bright streaks across the lanes (the ribs smear each one sideways)."""
    m, nt, b = _bsdf_mat(name)
    N, L = nt.nodes, nt.links
    b.inputs["Base Color"].default_value = lin("#D2D5D9")
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = 0.08
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sep.inputs[0])
    w = math_node(nt, "SINE", math_node(nt, "MULTIPLY", sep.outputs["Y"], 2 * math.pi / 0.016))
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = float(arg("--tb", 0.05))
    bump.inputs["Distance"].default_value = 0.0008
    L.new(bump.outputs["Normal"], b.inputs["Normal"])
    # faint brushed streaks so it is not a perfect mirror
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 3.0
    mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (0.02, 260.0, 260.0)
    L.new(tc.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], nz.inputs["Vector"])
    L.new(math_node(nt, "MULTIPLY_ADD", nz.outputs["Fac"], 0.10, float(arg("--tr", 0.07))), b.inputs["Roughness"])
    L.new(w, bump.inputs["Height"])
    m.diffuse_color = lin("#D4D8DC")
    return m


def load_font(fname):
    return bpy.data.fonts.load(os.path.join(FONTS, fname), check_existing=True)


def text_obj(name, body, font, size, coll, mat_=None, extrude=0.0):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body; cu.font = font; cu.size = size; cu.extrude = extrude
    cu.align_x = "CENTER"; cu.align_y = "CENTER"; cu.resolution_u = 4
    o = link(bpy.data.objects.new(name, cu), coll)
    if mat_:
        cu.materials.append(mat_)
    return o


def light(name, kind, loc, target, energy, color="#FFFFFF", size=0.1, coll=None, spot_deg=60, blend=0.6,
          size_y=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy; d.color = lin(color)[:3]
    if kind == "AREA":
        d.shape = "RECTANGLE" if size_y else "DISK"
        d.size = size
        if size_y:
            d.size_y = size_y
    else:
        d.shadow_soft_size = size
        if kind == "SPOT":
            d.spot_size = math.radians(spot_deg); d.spot_blend = blend
    o = link(bpy.data.objects.new(name, d), coll)
    o.location = loc
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = look_quat(loc, target)
    return o


# ==================================================================== cars ===
# Hand-built pinewood derby cars, true to the Awana kit: one pine block 7 in
# long, 1.75 in wide and at most 1.25 in tall, cut to shape, sanded round,
# painted in glossy enamel under a clearcoat (the pine's grain still shows a
# little through it), with 3/32 in nail axles and 1.18 in plastic wheels.
#
# A body is lofted from cross-sections along the car (x, rear -CAR_L/2 to
# front +CAR_L/2), every corner filleted and both ends rounded, so nothing
# is a box. Profiles give the section at x: top (height above the underside),
# hw (half width at the bottom), and optionally tw (half width at the top:
# a cabin or an engine cover narrower than the block) and hs (the height
# where the sides turn in toward it).
def p_wedge(hr, hf):
    return lambda x: hf + (hr - hf) * (CAR_L / 2 - x) / CAR_L


def p_block(h, r=0.03):
    def f(x):
        d = x - (CAR_L / 2 - r)
        return h if d <= 0 else max(0.006, h - (r - math.sqrt(max(r * r - d * d, 0))) * h / r)
    return f


def p_bullet(h):
    def f(x):
        u = (x + CAR_L / 2) / CAR_L
        return max(0.007, h * math.sin(math.pi * clamp(0.12 + 0.8 * u)) ** 0.6)
    return f


def p_sleek(peak=0.021, nose=0.006, tail=0.014, at=-0.025):
    def f(x):
        if x < at:
            t = (x + CAR_L / 2) / (at + CAR_L / 2)
            return tail + (peak - tail) * math.sin(t * math.pi / 2)
        t = (x - at) / (CAR_L / 2 - at)
        return nose + (peak - nose) * math.cos(t * math.pi / 2) ** 1.4
    return f


def hw_plain(x):
    return CAR_W / 2


def hw_taper(x):
    return CAR_W / 2 - (0.004 * (x / (CAR_L / 2)) ** 2 if x > 0 else 0.0)


def u_of(x):
    """0 at the car's rear, 1 at its nose."""
    return (x + CAR_L / 2) / CAR_L


def x_of(u):
    return -CAR_L / 2 + u * CAR_L


def sstep(a, b, u):
    return smooth(clamp((u - a) / (b - a))) if b != a else float(u >= a)


def fillet_poly(pts, radii, seg=5):
    """A closed polygon (2D) with each corner rounded by its radius. Every
    corner gives seg + 1 points, so sections with the same corner count
    always have the same number of points (they can be lofted)."""
    out = []
    n = len(pts)
    for i in range(n):
        p = Vector(pts[i]); a = Vector(pts[i - 1]); b = Vector(pts[(i + 1) % n])
        da, db = a - p, b - p
        la, lb = da.length, db.length
        r = radii[i]
        ang = math.acos(max(-1.0, min(1.0, da.normalized().dot(db.normalized())))) if la > 1e-7 and lb > 1e-7 else math.pi
        if r < 1e-5 or ang > math.pi - 2e-3:
            # straight through (or no rounding): spread the points a hair
            # along the two edges so no face has zero size
            e = 0.00008
            for k in range(seg + 1):
                t = 1 - 2 * k / seg
                q = p + (da.normalized() * e * t if t > 0 else -db.normalized() * e * t) if la > 1e-7 and lb > 1e-7 else p
                out.append((q.x, q.y))
            continue
        da.normalize(); db.normalize()
        t = r / math.tan(ang / 2)
        tmax = 0.48 * min(la, lb)
        if t > tmax:
            t = tmax; r = t * math.tan(ang / 2)
        c = p + (da + db).normalized() * (r / math.sin(ang / 2))
        v1, v2 = p + da * t - c, p + db * t - c
        a1, a2 = math.atan2(v1.y, v1.x), math.atan2(v2.y, v2.x)
        d = a2 - a1
        while d > math.pi:
            d -= 2 * math.pi
        while d < -math.pi:
            d += 2 * math.pi
        for k in range(seg + 1):
            aa = a1 + d * k / seg
            out.append((c.x + r * math.cos(aa), c.y + r * math.sin(aa)))
    return out


def body_mesh(name, top, hw, zb, tw=None, hs=None, rt=0.003, rb=0.0012, ends=(0.0025, 0.003),
              x0=None, x1=None, n=64, seg=5):
    """The lofted, rounded body (see the note above). rt: radius of the top
    edges (a number or a function of x); ends: radius of the rear and front
    ends' rounding; x0/x1: the part's length (default the whole block)."""
    x0 = -CAR_L / 2 if x0 is None else x0
    x1 = CAR_L / 2 if x1 is None else x1

    def sect(x, d):
        xc = min(max(x, x0 + 1e-6), x1 - 1e-6)
        h, w = top(xc), hw(xc)
        t = min(tw(xc), w) if tw else w
        s = hs(xc) if hs else h * 0.5
        r_t = rt(xc) if callable(rt) else rt
        w, t, h, z0 = w - d, t - d, h - d, d
        s = min(max(s - d * 0.5, z0 + 0.0004), h - 0.0003)
        r_t = max(0.0004, min(r_t, (h - z0) * 0.45))
        pts = [(-w, z0), (w, z0), (w, s), (t, h), (-t, h), (-w, s)]
        rad = [max(rb - d, 0.0003)] * 2 + [0.0016, r_t, r_t, 0.0016]
        return [(x, y, zb + z) for y, z in fillet_poly(pts, rad, seg)]

    def end_r(x, want):
        return max(0.0004, min(want, (top(x) - 0.0012) / 2, hw(x) * 0.45))
    rr = end_r(x0 + 1e-6, ends[0]); rf = end_r(x1 - 1e-6, ends[1])
    K = 6
    stations = []
    for k in range(K):
        phi = k / K * math.pi / 2
        stations.append((x0 + rr * (1 - math.cos(phi)), rr * (1 - math.sin(phi))))
    for i in range(n + 1):
        stations.append((x0 + rr + (x1 - rf - x0 - rr) * i / n, 0.0))
    for k in range(K - 1, -1, -1):
        phi = k / K * math.pi / 2
        stations.append((x1 - rf * (1 - math.cos(phi)), rf * (1 - math.sin(phi))))
    verts, faces = [], []
    P = None
    for (x, d) in stations:
        s = sect(x, d)
        P = len(s)
        verts += s
    for i in range(len(stations) - 1):
        a, b = i * P, (i + 1) * P
        for k in range(P):
            k2 = (k + 1) % P
            faces.append((a + k, a + k2, b + k2, b + k))
    faces.append(tuple(range(P - 1, -1, -1)))
    last = (len(stations) - 1) * P
    faces.append(tuple(range(last, last + P)))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.shade_smooth()
    return me


def smooth_normals(ob):
    """Weighted normals: big flat faces stay flat, the rounded edges catch
    the light (the hard-surface trick)."""
    wn = ob.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"; wn.weight = 50; wn.keep_sharp = True
    return ob


def wheel_mesh(name, tire, hub, side=1):
    """An Awana-style moulded plastic wheel, lathed from its profile: a
    slightly crowned tread with chamfered rims, a plain inner face with a
    small hub boss, and on the outside a dished face with a raised hub ring,
    the axle boss and six thin moulded ribs (so a spinning wheel shows it).
    side +1: its outer face toward +y; -1: toward -y."""
    R, h, rh = WHEEL_R, WHEEL_W / 2, 0.0012
    prof = [  # (radius, y outward), around the section; material per segment start
        (rh, -h - 0.0004, 0), (0.0030, -h - 0.0004, 0), (0.0034, -h, 0), (R - 0.0012, -h, 0),
        (R - 0.0002, -h + 0.0006, 0), (R, -h + 0.0014, 0), (R + 0.00008, 0.0, 0), (R, h - 0.0014, 0),
        (R - 0.0002, h - 0.0006, 0), (R - 0.0010, h, 0), (R - 0.0016, h - 0.0002, 1),
        (R - 0.0026, h - 0.0013, 1), (0.0052, h - 0.0016, 1), (0.0043, h - 0.0013, 1),
        (0.0037, h - 0.0003, 1), (0.0027, h, 1), (rh + 0.0003, h, 1), (rh, h - 0.0005, 0),
    ]
    S = 64
    bm = bmesh.new()
    rings = []
    for j in range(S):
        a = 2 * math.pi * j / S
        rings.append([bm.verts.new((r * math.cos(a), side * y, r * math.sin(a))) for r, y, _ in prof])
    n = len(prof)
    for j in range(S):
        A, B = rings[j], rings[(j + 1) % S]
        for i in range(n):
            i2 = (i + 1) % n
            f = bm.faces.new((A[i], A[i2], B[i2], B[i]))
            f.material_index = prof[i][2]
            f.smooth = True
    # six moulded ribs across the dish
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.26
        rot = Matrix.Rotation(-a, 3, "Y")
        c = rot @ Vector(((0.0052 + R - 0.0026) / 2, side * (h - 0.0011), 0))
        bm_box(bm, c, (R - 0.0026 - 0.0052, 0.0007, 0.0007), 1, rot)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in (tire, hub):
        me.materials.append(m)
    return me


def nail_mesh(name, steel):
    """A 3/32 in polished nail: the shaft and a slightly domed head."""
    bm = bmesh.new()
    bm_cyl(bm, (0, 0.011, 0), 3 / 64 * IN, 0.022, "Y", 0, seg=12)
    bm_cyl(bm, (0, -0.0003, 0), 0.0025, 0.0006, "Y", 0, seg=24)
    bm_sphere(bm, (0, -0.0006, 0), 0.0024, 0, scale=(1, 0.25, 1))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    me.shade_smooth()
    me.materials.append(steel)
    return me


class Car:
    pass


def place(ob, root, coll, parts, loc=(0, 0, 0), mtx=None):
    ob.parent = root
    if mtx is not None:
        ob.matrix_basis = Matrix.Translation(Vector(loc)) @ mtx
    else:
        ob.location = loc
    parts.append(ob)
    return ob


def build_car(name, coll, M, top, hw, paint, extras=(), rnd=None, tuned=False, tw=None, hs=None,
              rt=None, ends=(0.0025, 0.003)):
    """One pinewood car: root empty at the track contact point, x forward.
    extras: 'dots' / 'squares' (side stickers), 'weights' (tungsten plugs on
    top), 'spoiler' (a little pine wing), 'driver' (a round wooden head)."""
    rnd = rnd or random.Random(hash(name) & 0xFFFF)
    c = Car(); c.name = name; c.parts = []; c.top = top; c.hw = hw
    root = link(bpy.data.objects.new(name, None), coll)
    root.empty_display_size = 0.05
    root.rotation_mode = "XYZ"
    c.root = root
    rt = rt if rt is not None else (0.0045 if tuned else 0.003)
    body = link(bpy.data.objects.new(name + " body", body_mesh(name + " body", top, hw, BODY_Z, tw, hs, rt,
                                                               ends=ends)), coll)
    place(body, root, coll, c.parts)
    body.data.materials.append(paint)
    smooth_normals(body)
    bm = bmesh.new()
    mats = [M["slot"]]
    for sx in (-1, 1):   # the axle slots' ends, where the nails go in
        x = sx * WHEELBASE / 2
        if hw(x) < CAR_W / 2 - 0.0005 or top(x) < 0.008:
            continue
        for sy in (-1, 1):
            bm_box(bm, (x, sy * (hw(x) + 0.00005), BODY_Z + 0.0022), (0.0024, 0.0002, 0.0040), 0)
    if "dots" in extras or "squares" in extras:
        cols = rnd.sample(M["sticker_cols"], 3)
        base = len(mats)
        mats += [M["sticker"][k] for k in cols]
        for i in range(rnd.randint(2, 4)):
            x = rnd.uniform(-0.06, 0.03)
            zmax = top(x) - 0.006
            if zmax < 0.008:
                continue
            for sy in (-1, 1):
                p = (x, sy * (hw(x) + 0.0002), BODY_Z + rnd.uniform(0.006, zmax))
                mi = base + i % 3
                if "dots" in extras:
                    bm_cyl(bm, p, rnd.uniform(0.0035, 0.006), 0.0003, "Y", mi, seg=20)
                else:
                    s = rnd.uniform(0.006, 0.01)
                    bm_box(bm, p, (s, 0.0003, s * 0.8), mi)
    if "weights" in extras:
        add_plugs(bm, mats, M, top, (-0.066, -0.054, -0.042))
    if "spoiler" in extras:
        mats.append(M["pine"]); wi = len(mats) - 1
        zt = BODY_Z + top(-CAR_L / 2 + 0.012)
        bm_box(bm, (-CAR_L / 2 + 0.012, 0.0, zt + 0.006), (0.006, 0.006, 0.012), wi)
        bm_box(bm, (-CAR_L / 2 + 0.012, 0.0, zt + 0.0125), (0.016, CAR_W * 0.95, 0.003), wi)
    if "driver" in extras:
        mats.append(M["pine"]); wi = len(mats) - 1
        x = -0.02
        bm_sphere(bm, (x, 0.0, BODY_Z + top(x) + 0.006), 0.0075, wi)
    det = bm_obj(name + " details", bm, coll, mats)
    place(det, root, coll, c.parts)
    c.wheels = []
    for sx in (1, -1):
        for sy in (-1, 1):
            x = sx * WHEELBASE / 2
            w = link(bpy.data.objects.new(f"{name} wheel", M["wheel"][sy]), coll)
            place(w, root, coll, c.parts, (x, sy * WHEEL_Y, AXLE_Z))
            smooth_normals(w)
            w.rotation_mode = "XYZ"
            c.wheels.append(w)
            a = link(bpy.data.objects.new(f"{name} axle", M["nail"]), coll)
            place(a, root, coll, c.parts, (x, sy * (WHEEL_Y + WHEEL_W / 2 + 0.0006), AXLE_Z))
            a.rotation_euler = (0, 0, 0 if sy < 0 else math.pi)
    return c


def add_plugs(bm, mats, M, top, xs, y=0.0):
    """Tungsten weight plugs (1/4 in cylinders) pressed into drilled holes,
    flush with the top: a dark ring of the hole shows round each one."""
    mats.append(M["tungsten"]); wi = len(mats) - 1
    mats.append(M["hole"]); hi = len(mats) - 1
    for x in xs:
        zt = BODY_Z + top(x)
        bm_cyl(bm, (x, y, zt - 0.0005), 0.0036, 0.0011, "Z", hi, seg=28)
        bm_cyl(bm, (x, y, zt - 0.0014), 1 / 8 * IN, 0.003, "Z", wi, seg=28)


def decal(c, coll, M, text, loc, mtx, r):
    """A round white number decal (a vinyl sticker) with its black number,
    lying on the surface at loc; mtx turns +z to the surface's normal."""
    bm = bmesh.new()
    bm_cyl(bm, (0, 0, 0.00006), r, 0.00012, "Z", 0, seg=40)
    bm_cyl(bm, (0, 0, 0.00004), r + 0.0005, 0.00008, "Z", 1, seg=40)
    d = bm_obj(f"{c.name} decal", bm, coll, [M["decal"], M["decal_rim"]])
    place(d, c.root, coll, c.parts, loc, mtx)
    t = text_obj(f"{c.name} number", text, load_font("PaytoneOne-Regular.ttf"), r * 2.3, coll, M["decal_ink"])
    place(t, c.root, coll, c.parts, Vector(loc) + mtx.to_3x3() @ Vector((-r * 0.03, -r * 0.10, 0.00014)), mtx)
    return d


def top_frame(c, x, y=0.0, side=None):
    """(point, matrix) for a decal on the top of car c at x (text reading
    from the nose), or on its side (side = +1 / -1, text along the car)."""
    if side:
        z = BODY_Z + c.top(x) * 0.48
        p = Vector((x, side * (c.hw(x) + 0.00002), z))
        m = Matrix.Rotation(math.pi / 2, 4, "X") if side < 0 else \
            Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
        return p, m
    e = 0.002
    slope = (c.top(x + e) - c.top(x - e)) / (2 * e)
    p = Vector((x, y, BODY_Z + c.top(x)))
    m = Matrix.Rotation(math.atan(-slope), 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "Z")
    return p, m


def car_assets():
    M = {}
    M["slot"] = mat("Axle slot", "#2a1a0e", 0.8)
    M["tire"] = plastic_mat("Wheel plastic", "#141416", 0.30)
    M["hub"] = plastic_mat("Wheel hub (moulded)", "#1B1B1E", 0.42)
    M["steel"] = mat("Nail steel", "#DADDE1", 0.10, metal=1.0)
    M["tungsten"] = tungsten_mat()
    M["hole"] = mat("Drilled hole", "#120c08", 0.9)
    M["pine"] = derby_paint("Raw pine", None, rough=0.62, coat=0.0)
    M["wheel"] = {1: wheel_mesh("Wheel R", M["tire"], M["hub"], 1), -1: wheel_mesh("Wheel L", M["tire"], M["hub"], -1)}
    M["nail"] = nail_mesh("Nail axle", M["steel"])
    M["decal"] = mat("Decal vinyl", "#F4F2EC", 0.32, coat=0.6)
    M["decal_rim"] = mat("Decal rim", "#141416", 0.4, coat=0.6)
    M["decal_ink"] = mat("Decal number", "#141416", 0.35, coat=0.6)
    M["helmet"] = mat("Driver helmet", "#F4F2EC", 0.2, coat=1.0)
    sc = {"white": "#F6F4EE", "yellow": "#F7C531", "red": "#D9352E", "blue": "#2F64C8",
          "green": "#3E9E4F", "black": "#1A1A1C", "orange": "#EE7A22", "pink": "#E86AA6"}
    M["sticker"] = {k: mat(f"Sticker {k}", v, 0.3, coat=0.4) for k, v in sc.items()}
    M["sticker_cols"] = list(sc)
    return M


# ================================================================ the room ===
def build_world(sc):
    w = bpy.data.worlds.new("Sanctuary"); sc.world = w
    if not w.node_tree:
        w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg is None:
        bg = w.node_tree.nodes.new("ShaderNodeBackground")
        out = w.node_tree.nodes.new("ShaderNodeOutputWorld")
        w.node_tree.links.new(bg.outputs[0], out.inputs[0])
    # the room is closed; this is the even, bright daylight bounce off the
    # white ceiling and the tan walls
    bg.inputs["Color"].default_value = lin("#F3EADC")
    bg.inputs["Strength"].default_value = float(arg("--ambient", 0.7))


def uv_quad(name, corners, coll, material, nu=1, nv=1):
    """A flat quad (corners in order bl, br, tr, tl) with 0..1 UVs."""
    bl, br, tr, tl = [Vector(c) for c in corners]
    verts, faces, uvs = [], [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, v = i / nu, j / nv
            verts.append(tuple(bl.lerp(br, u).lerp(tl.lerp(tr, u), v)))
            uvs.append((u, v))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    o = mesh_obj(name, verts, faces, coll, [material])
    uv = o.data.uv_layers.new()
    for poly in o.data.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = uvs[o.data.loops[li].vertex_index]
    return o


def screen_mat():
    """The projector's picture: plain and very light, with a simple red
    block of white stripes on its right. No words."""
    m = bpy.data.materials.new("Projected picture")
    if not m.node_tree:
        m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes, nt.links
    out = N.new("ShaderNodeOutputMaterial")
    em = N.new("ShaderNodeEmission")
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["UV"], sep.inputs[0])
    u, v = sep.outputs["X"], sep.outputs["Y"]

    def box(u0, u1, v0, v1):
        a = math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", u, u0), math_node(nt, "LESS_THAN", u, u1))
        b = math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", v, v0), math_node(nt, "LESS_THAN", v, v1))
        return math_node(nt, "MULTIPLY", a, b)
    col = mixc(nt, box(0.02, 0.98, 0.2, 0.78), lin("#E4E3DF"), lin("#FFFFFF"))
    red = box(0.70, 0.95, 0.30, 0.68)
    diag = math_node(nt, "LESS_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY",
                     math_node(nt, "ADD", math_node(nt, "MULTIPLY", u, 1.7), v), 9.0)), 0.62)
    col = mixc(nt, math_node(nt, "MULTIPLY", red, diag), col, lin("#D8262E"))
    L.new(col, em.inputs["Color"])
    em.inputs["Strength"].default_value = float(arg("--screen", 2.4))
    L.new(em.outputs[0], out.inputs["Surface"])
    return m


def build_room(coll):
    """The sanctuary, in room-local metres: stage, oak steps, tan walls, the
    peaked white ceiling with its rows of cans, the projector screen."""
    S = {}
    carpet = mat("Stage carpet", "#111011", 1.0)
    floor_carpet = mat("Sanctuary carpet", "#3B342D", 0.95)
    oak = wood_mat("Step oak", "#B86E1C", "#8A4A10", rough=0.4, coat=0.15, scale=3.0,
                   stretch=(6.0, 0.25, 6.0))
    oak_riser = wood_mat("Riser oak", "#C4823A", "#9C5E22", rough=0.45, coat=0.1, scale=3.0,
                         stretch=(6.0, 0.25, 6.0))
    wall = plaster_mat("Wall (cream)", SIDE_WALL_RGB, rough=0.9)
    slate = plaster_mat("Front wall (slate)", FRONT_WALL_RGB, rough=0.85)
    trim = mat("Trim", "#F1EEE7", 0.6)
    ceil = mat("Ceiling", "#EDEBE6", 0.9)
    HW = ROOM_HW
    # sanctuary floor, stage, the stage's oak front and the steps
    bm = bmesh.new()
    bm_box(bm, ((BACK_WALL + FRONT_WALL) / 2, 0, -0.05), (FRONT_WALL - BACK_WALL, 2 * HW, 0.1), 0)
    bm_obj("Sanctuary floor", bm, coll, [floor_carpet])
    bm = bmesh.new()
    bm_box(bm, ((BACK_WALL + STAGE_FRONT) / 2, 0, STAGE_H / 2), (STAGE_FRONT - BACK_WALL, 2 * HW, STAGE_H), 0)
    bm_obj("Stage", bm, coll, [carpet])
    bm = bmesh.new()
    bm_box(bm, (STAGE_FRONT + 0.012, 0, (STAGE_H - 0.03) / 2), (0.024, 2 * HW, STAGE_H - 0.03), 1)
    for k in range(1, N_STEPS + 1):
        x0 = STAGE_FRONT + 0.024 + (k - 1) * STEP_D
        z = STAGE_H - k * STEP_H
        bm_box(bm, (x0 + STEP_D / 2, 0, z / 2), (STEP_D, 2 * HW, z), 0)
        bm_box(bm, (x0 + STEP_D + 0.012, 0, (z - 0.02) / 2), (0.024, 2 * HW, z - 0.02), 1)
    bm_obj("Steps", bm, coll, [oak, oak_riser])
    # walls: the back wall is a gable (its peak under the ridge)
    def gable(x):
        return [(x, -HW, 0), (x, HW, 0), (x, HW, EAVE_Z), (x, 0, RIDGE_Z), (x, -HW, EAVE_Z)]
    bv = gable(BACK_WALL); fv = gable(FRONT_WALL)
    sv = [(BACK_WALL, -HW, 0), (FRONT_WALL, -HW, 0), (FRONT_WALL, -HW, EAVE_Z), (BACK_WALL, -HW, EAVE_Z),
          (BACK_WALL, HW, 0), (FRONT_WALL, HW, 0), (FRONT_WALL, HW, EAVE_Z), (BACK_WALL, HW, EAVE_Z)]
    mesh_obj("Front wall", bv, [(0, 1, 2, 3, 4)], coll, [slate])
    mesh_obj("Walls", fv + sv, [(4, 3, 2, 1, 0), (5, 6, 7, 8), (12, 11, 10, 9)], coll, [wall])
    mesh_obj("Ceiling", [(BACK_WALL, -HW, EAVE_Z), (FRONT_WALL, -HW, EAVE_Z), (FRONT_WALL, 0, RIDGE_Z),
                         (BACK_WALL, 0, RIDGE_Z), (FRONT_WALL, HW, EAVE_Z), (BACK_WALL, HW, EAVE_Z)],
             [(0, 1, 2, 3), (3, 2, 4, 5)], coll, [ceil])
    # white trim: baseboard on the stage, crown along the gable and the eaves
    bm = bmesh.new()
    bm_box(bm, (BACK_WALL + 0.012, 0, STAGE_H + 0.06), (0.024, 2 * HW, 0.12), 0)
    L_ = math.hypot(HW, RIDGE_Z - EAVE_Z)
    ang = math.atan2(RIDGE_Z - EAVE_Z, HW)
    for sy in (-1, 1):
        bm_box(bm, (BACK_WALL + 0.03, sy * HW / 2, (EAVE_Z + RIDGE_Z) / 2 - 0.07), (0.06, L_, 0.11), 0,
               Matrix.Rotation(-sy * ang, 3, "X"))
        bm_box(bm, ((BACK_WALL + FRONT_WALL) / 2, sy * (HW - 0.03), EAVE_Z - 0.06),
               (FRONT_WALL - BACK_WALL, 0.06, 0.1), 0)
    bm_obj("Trim", bm, coll, [trim])
    # the projector screen, hung high and centred under the ridge, lit
    xs_ = BACK_WALL + 0.16
    sw, sz0, sz1 = 2.5, 1.86, 3.50
    uv_quad("Projector picture", [(xs_ + 0.012, -sw / 2, sz0), (xs_ + 0.012, sw / 2, sz0),
                                  (xs_ + 0.012, sw / 2, sz1), (xs_ + 0.012, -sw / 2, sz1)], coll, screen_mat())
    bm = bmesh.new()
    bm_box(bm, (xs_, 0, (sz0 + sz1) / 2 + 0.03), (0.02, sw + 0.08, sz1 - sz0 + 0.14), 0)   # screen surround
    bm_box(bm, (xs_ + 0.006, 0, sz0 - 0.04), (0.02, sw + 0.08, 0.035), 1)                  # bottom bar
    bm_box(bm, (xs_ - 0.04, 0, sz1 + 0.12), (0.17, sw + 0.3, 0.12), 0)                     # roller case
    bm_box(bm, (xs_ + 0.01, 0.05, sz0 - 0.2), (0.01, 0.03, 0.22), 2)                        # pull tag
    bm_obj("Projector screen", bm, coll, [mat("Screen surround", "#E9E7E1", 0.6),
                                          mat("Screen bar", "#1A1A1C", 0.5), mat("Pull tag", "#E7C24A", 0.5)])
    # ceiling cans in rows down the slope: a lit disc and a soft spot each
    disc = emit_mat("Can light", "#FFF4E2", 60.0)
    ring = mat("Can trim", "#F6F4EF", 0.4)
    bm = bmesh.new(); bmr = bmesh.new()
    S["cans"] = []
    for x in (-0.35, 1.55, 3.45, 5.35, 7.25, 9.15, 11.05, 12.95):
        for y in (-4.8, -2.95, -1.1, 1.1, 2.95, 4.8):
            z = ceil_z(abs(y) + 0.11) - 0.003
            bm_cyl(bm, (x, y, z - 0.002), 0.095, 0.004, "Z", 0, seg=24)
            bm_cyl(bmr, (x, y, z), 0.125, 0.006, "Z", 0, seg=24)
            S["cans"].append(light(f"Can {x},{y}", "SPOT", Vector((x, y, z - 0.06)), Vector((x, y, 0)),
                                   float(arg("--can", 300)), "#FFF0DC", size=0.10, coll=coll, spot_deg=150,
                                   blend=0.5))
            S["cans"][-1].data.specular_factor = float(arg("--canspec", 3.0))
    bm_obj("Can light discs", bm, coll, [disc])
    bm_obj("Can trims", bmr, coll, [ring])
    # the daylight-bright house light: big soft panels under the ceiling
    for x, y in ((1.0, -2.6), (1.0, 2.6), (6.5, -2.6), (6.5, 2.6)):
        h = light(f"House {x},{y}", "AREA", Vector((x, y, ceil_z(abs(y)) - 0.15)), Vector((x, y, 0)),
                  float(arg("--fill", 500)), "#FFF1DE", size=4.5, size_y=4.0, coll=coll)
        h.data.specular_factor = 0.15      # soft fill: no big glare on the oak or the track
    return S


def build_props(coll):
    """The stage as the photo has it. Left: the US flag and the red Awana
    flag on chrome poles, the trophy table, the drum kit and music stands.
    Centre back: a small carpeted box, a black lectern. Right: the checkered
    cloth and the blue screen on its stand (the red table is build_board).
    Room-local; P() converts the world spots read off the photo."""
    def P(xw, yw):
        v = w2l(xw, yw); return v.x, v.y
    gold = mat("Trophy gold", "#C8901E", 0.32, metal=1.0)
    marble = mat("Trophy base", "#2A2522", 0.4)
    black = mat("Black", "#18181A", 0.5)
    chrome = mat("Chrome", "#E2E4E6", 0.08, metal=1.0)
    wood_tab = wood_mat("Table wood", "#7E5532", "#5E3C20", rough=0.5)
    Z0 = STAGE_H
    # trophy table, stage left: rows of small gold trophies, two big cups
    bm = bmesh.new()
    tx, ty = P(1.75, -1.75)
    TL, TD, TH = 1.7, 0.55, 0.74
    bm_box(bm, (tx, ty, Z0 + TH - 0.02), (TD, TL, 0.04), 2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bm_box(bm, (tx + sx * (TD / 2 - 0.04), ty + sy * (TL / 2 - 0.05), Z0 + (TH - 0.04) / 2),
                   (0.03, 0.03, TH - 0.04), 3)
    zb = Z0 + TH
    for row, dx in enumerate((0.12, -0.08)):
        for i in range(12):
            y = ty - TL / 2 + 0.12 + i * (TL - 0.24) / 11
            big = (row == 1 and i in (2, 8))
            h = 0.34 if big else (0.20 + 0.03 * (i % 2))
            x = tx + dx
            bm_box(bm, (x, y, zb + 0.025), (0.08, 0.08, 0.05), 1)
            bm_cyl(bm, (x, y, zb + 0.05 + h * 0.3), 0.009, h * 0.55, "Z", 0, seg=10)
            bm_cyl(bm, (x, y, zb + 0.05 + h * 0.75), 0.055 if big else 0.034, h * 0.38, "Z", 0, seg=16,
                   r2=0.02 if big else 0.016)
    bm_obj("Trophy table", bm, coll, [gold, marble, wood_tab, black])

    # flags: chrome poles on round chrome bases; the cloth hangs limp in folds
    def flag(name, xw, yw, colfn, H=1.80):
        x, y = P(xw, yw)
        bm = bmesh.new()
        bm_cyl(bm, (x, y, Z0 + H / 2), 0.014, H, "Z", 0, seg=12)
        bm_cyl(bm, (x, y, Z0 + 0.025), 0.17, 0.05, "Z", 0, seg=32, r2=0.12)
        bm_cyl(bm, (x, y, Z0 + 0.09), 0.03, 0.10, "Z", 0, seg=16, r2=0.015)
        bm_sphere(bm, (x, y, Z0 + H + 0.05), 0.04, 0, scale=(1, 1, 1.5))
        bm_obj(name + " pole", bm, coll, [chrome])
        nu, nv = 40, 30
        verts, faces = [], []
        Hh = 1.35
        top = Z0 + H - 0.04
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, v = i / nu, j / nv
                # hanging limp: the hoist along the pole, the rest gathered
                # into deep vertical folds a hand's width or two to its side
                # soft, rounded folds that open toward the fly and the foot,
                # the fly corner sagging: the canton stays in view at the top
                width = 0.46 + 0.10 * v
                amp = (0.018 + 0.05 * v) * smooth(min(1.0, u * 3.0))
                fold = (amp * math.sin(u * 2 * math.pi * 1.55 + 1.1 * v + 0.4)
                        + 0.35 * amp * math.sin(u * 2 * math.pi * 3.1 + 2.2 * v + 1.3))
                verts.append((x + 0.012 + fold + 0.06 * v * u,
                              y - 0.018 - u * width,
                              top - v * Hh - 0.22 * u * u * (1 - 0.5 * v)))
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                faces.append((a, a + 1, a + nu + 2, a + nu + 1))
        o = mesh_obj(name, verts, faces, coll, [colfn()])
        me = o.data
        uv = me.uv_layers.new()
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                uv.data[li].uv = ((vi % (nu + 1)) / nu, 1 - (vi // (nu + 1)) / nv)
        sub = o.modifiers.new("Smooth", "SUBSURF"); sub.levels = 2; sub.render_levels = 2
        o.data.shade_smooth()
        sol = o.modifiers.new("Thick", "SOLIDIFY"); sol.thickness = 0.003

    def us_flag():
        """The US flag in its true proportions: 13 stripes (red at top and
        bottom), the blue canton over the top seven at the hoist (0.76 of
        the hoist's 1.9 along the fly), its 50 white stars in nine rows."""
        m, nt, b = _bsdf_mat("US flag")
        N, L = nt.nodes, nt.links
        tc = N.new("ShaderNodeTexCoord")
        sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["UV"], sep.inputs[0])
        fx = sep.outputs["X"]                                # 0 at the hoist
        fy = math_node(nt, "SUBTRACT", 1.0, sep.outputs["Y"])  # 0 at the top
        k = math_node(nt, "FLOOR", math_node(nt, "MULTIPLY", fy, 13.0))
        red = math_node(nt, "LESS_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY", k, 0.5)), 0.25)
        col = mixc(nt, red, lin("#F4F2EE"), lin("#B22234"))
        canton = math_node(nt, "MULTIPLY", math_node(nt, "LESS_THAN", fx, 0.40),
                           math_node(nt, "LESS_THAN", fy, 7 / 13))
        col = mixc(nt, canton, col, lin("#3C3B6E"))
        gx = math_node(nt, "MULTIPLY", fx, 12 / 0.40)
        gy = math_node(nt, "MULTIPLY", fy, 10 / (7 / 13))
        rx, ry = math_node(nt, "ROUND", gx), math_node(nt, "ROUND", gy)
        even = math_node(nt, "LESS_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY",
                         math_node(nt, "ADD", rx, ry), 0.5)), 0.25)
        inb = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", rx, 0.5),
                                                  math_node(nt, "LESS_THAN", rx, 11.5)),
                        math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", ry, 0.5),
                                  math_node(nt, "LESS_THAN", ry, 9.5)))
        dx = math_node(nt, "SUBTRACT", gx, rx)
        dy = math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", gy, ry), 0.75)
        dot = math_node(nt, "LESS_THAN", math_node(nt, "ADD", math_node(nt, "MULTIPLY", dx, dx),
                                                   math_node(nt, "MULTIPLY", dy, dy)), 0.11)
        star = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", dot, even), math_node(nt, "MULTIPLY", inb, canton))
        col = mixc(nt, star, col, lin("#F4F2EE"))
        L.new(col, b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.75
        b.inputs["Sheen Weight"].default_value = 0.4
        return m

    def red_flag():
        m, nt, b = _bsdf_mat("Awana flag")
        N, L = nt.nodes, nt.links
        tc = N.new("ShaderNodeTexCoord")
        sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["UV"], sep.inputs[0])
        fringe = math_node(nt, "MAXIMUM", math_node(nt, "LESS_THAN", sep.outputs["Y"], 0.035),
                           math_node(nt, "GREATER_THAN", sep.outputs["X"], 0.94))
        L.new(mixc(nt, fringe, lin("#C8202A"), lin("#E9B730")), b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.6
        b.inputs["Sheen Weight"].default_value = 0.5
        return m
    flag("US flag", 2.35, -1.85, us_flag)
    flag("Awana flag", 2.45, -0.66, red_flag)

    # the drum kit and black music stands, back left
    drum_white = mat("Drum head", "#E9E6DE", 0.5)
    drum_shell = mat("Drum shell", "#3A3D44", 0.35, coat=0.6)
    cym = mat("Cymbal", "#C9A24A", 0.25, metal=1.0)
    bm = bmesh.new()
    dx, dy = P(0.35, -2.35)
    bm_cyl(bm, (dx, dy, Z0 + 0.29), 0.28, 0.40, "X", 1, seg=28)
    bm_cyl(bm, (dx + 0.205, dy, Z0 + 0.29), 0.27, 0.01, "X", 0, seg=28)
    for (ox, oy, r, z) in ((0.35, 0.35, 0.18, 0.62), (0.15, -0.30, 0.15, 0.78), (0.15, 0.05, 0.14, 0.80),
                           (-0.2, 0.55, 0.2, 0.5)):
        bm_cyl(bm, (dx + ox, dy + oy, Z0 + z), r, 0.16, "Z", 1, seg=24)
        bm_cyl(bm, (dx + ox, dy + oy, Z0 + z + 0.082), r, 0.006, "Z", 0, seg=24)
    for (ox, oy, z, r) in ((0.25, -0.65, 1.15, 0.22), (0.05, 0.75, 1.25, 0.24), (0.4, 0.62, 0.95, 0.18)):
        bm_cyl(bm, (dx + ox, dy + oy, Z0 + z / 2), 0.008, z, "Z", 3, seg=8)
        bm_cyl(bm, (dx + ox, dy + oy, Z0 + z), r, 0.01, "Z", 2, seg=28, r2=r * 0.15)
    for (wx, wy, h) in ((0.15, -2.65, 1.25), (1.25, -3.9, 1.2), (0.25, -5.4, 1.2), (0.9, -6.6, 1.2)):
        mx, my = P(wx, wy)
        bm_cyl(bm, (mx, my, Z0 + h / 2), 0.009, h, "Z", 3, seg=8)
        for k in range(3):
            a = k * 2 * math.pi / 3
            bm_box(bm, (mx + 0.12 * math.cos(a), my + 0.12 * math.sin(a), Z0 + 0.06), (0.24, 0.012, 0.012), 3,
                   Matrix.Rotation(a, 3, "Z") @ Matrix.Rotation(math.radians(25), 3, "Y"))
        bm_box(bm, (mx + 0.02, my, Z0 + h + 0.12), (0.03, 0.5, 0.34), 3, Matrix.Rotation(math.radians(-20), 3, "Y"))
    bm_obj("Drums and stands", bm, coll, [drum_white, drum_shell, cym, black])

    # the small carpeted box behind the gate, and the black lectern
    navy = mat("Box carpet", "#22293A", 0.95)
    bm = bmesh.new()
    bx, by = P(-0.70, 0.30)
    bm_box(bm, (bx, by, Z0 + 0.1), (0.6, 1.1, 0.2), 0)
    bm_box(bm, (bx - 0.15, by, Z0 + 0.3), (0.3, 1.1, 0.2), 0)
    bm_obj("Carpet box", bm, coll, [navy])
    bm = bmesh.new()
    lx, ly = P(-0.55, 2.5)
    bm_box(bm, (lx, ly, Z0 + 1.0), (0.42, 0.72, 0.03), 0, Matrix.Rotation(math.radians(-14), 3, "Y"))
    for sy in (-1, 1):
        bm_box(bm, (lx - 0.05, ly + sy * 0.22, Z0 + 0.5), (0.04, 0.04, 1.0), 0)
    bm_box(bm, (lx - 0.05, ly, Z0 + 0.03), (0.4, 0.6, 0.03), 0)
    bm_box(bm, (lx - 0.05, ly, Z0 + 0.5), (0.012, 0.6, 0.012), 0, Matrix.Rotation(math.radians(55), 3, "X"))
    bm_box(bm, (lx - 0.05, ly, Z0 + 0.5), (0.012, 0.6, 0.012), 0, Matrix.Rotation(math.radians(-55), 3, "X"))
    bm_obj("Lectern", bm, coll, [black])

    # stage right: the checkered cloth draped over a low box and hanging
    # behind it, and the big blue screen on its tripod
    def checker_mat():
        m, nt, b = _bsdf_mat("Checkered cloth")
        N, L = nt.nodes, nt.links
        ck = N.new("ShaderNodeTexChecker"); ck.inputs["Scale"].default_value = 1.0
        ck.inputs["Color1"].default_value = lin("#EFEFEC"); ck.inputs["Color2"].default_value = lin("#141416")
        tc = N.new("ShaderNodeTexCoord")
        mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (9.0, 9.0, 9.0)
        L.new(tc.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], ck.inputs["Vector"])
        L.new(ck.outputs["Color"], b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.7
        b.inputs["Sheen Weight"].default_value = 0.3
        return m
    chk = checker_mat()
    bm = bmesh.new()
    cx0, cx1 = 1.25, 1.85                 # room-local x (behind the red table)
    cy0, cy1 = 2.9, 5.0
    bm_box(bm, ((cx0 + cx1) / 2, (cy0 + cy1) / 2, Z0 + 0.32), (cx1 - cx0, cy1 - cy0, 0.64), 0)
    bm_box(bm, (cx0 - 0.05, (cy0 + cy1) / 2 + 0.2, Z0 + 0.45), (0.04, cy1 - cy0 + 0.4, 0.9), 0)
    o = bm_obj("Checkered cloth", bm, coll, [chk])
    o.modifiers.new("Sub", "SUBSURF").levels = 3
    o.modifiers["Sub"].subdivision_type = "SIMPLE"
    tex = bpy.data.textures.new("Cloth folds", "CLOUDS"); tex.noise_scale = 0.12
    d = o.modifiers.new("Folds", "DISPLACE"); d.texture = tex; d.strength = 0.03; d.mid_level = 0.5
    # the blue screen: a plain blue picture with a white foot, black frame, tripod
    blue = emit_mat("Blue picture", "#0A47E0", 1.0)
    bx, by = 0.75, 4.0
    sw, z0_, z1_ = 2.1, Z0 + 0.62, Z0 + 1.88
    o = uv_quad("Blue screen picture", [(0.012, -sw / 2, z0_ + 0.14), (0.012, sw / 2, z0_ + 0.14),
                                         (0.012, sw / 2, z1_ - 0.04), (0.012, -sw / 2, z1_ - 0.04)], coll, blue)
    o.location = (bx, by, 0); o.rotation_euler = (0, 0, math.radians(8))
    bm = bmesh.new()
    bm_box(bm, (0, 0, (z0_ + z1_) / 2), (0.02, sw + 0.06, z1_ - z0_ + 0.04), 0)
    bm_box(bm, (0.006, 0, z0_ + 0.07), (0.02, sw, 0.13), 1)
    bm_cyl(bm, (-0.05, 0, (Z0 + z1_) / 2), 0.015, z1_ - Z0, "Z", 0, seg=8)
    for k in range(3):
        a = k * 2 * math.pi / 3 + 0.5
        bm_box(bm, (-0.05 + 0.25 * math.cos(a), 0.25 * math.sin(a), Z0 + 0.22), (0.5, 0.015, 0.015), 0,
               Matrix.Rotation(a, 3, "Z") @ Matrix.Rotation(math.radians(55), 3, "Y"))
    o = bm_obj("Blue screen", bm, coll, [black, mat("Screen white", "#ECEEF2", 0.5, emit=0.4)])
    o.location = (bx, by, 0); o.rotation_euler = (0, 0, math.radians(8))
    # light probes, so the shiny track and the chrome mirror the room
    for name, (xw, yw, zw), rad in (("Room reflections", (2.0, 0.3, 1.6), 9.0),
                                    ("Run-out reflections", (8.5, 0.3, 1.0), 7.0)):
        pr = bpy.data.lightprobes.new(name, "SPHERE")
        pr.influence_distance = rad
        po = link(bpy.data.objects.new(name, pr), coll)
        po.location = w2l(xw, yw, zw)


def build_track(coll):
    S = {}
    alu = ribbed_alu("Ribbed aluminium")
    alu_edge = mat("Aluminium edge", "#E4E6E8", 0.1, metal=1.0)
    steel = mat("Stand", "#C4C8CC", 0.2, metal=1.0)
    foot = wood_mat("Stand foot", "#D9B98A", "#BF9862", rough=0.6)
    xs = [X_START + i * 0.02 for i in range(int((X_END - X_START) / 0.02) + 1)]

    def sweep(name, polys, material):
        verts, faces = [], []
        for poly in polys:
            n = len(poly); base = len(verts)
            for x in xs:
                nrm = Vector((-tslope(x), 0, 1)).normalized()
                p0 = Vector((x, 0, tz(x)))
                for (y, h) in poly:
                    verts.append(tuple(p0 + Vector((0, y, 0)) + nrm * h))
            for i in range(len(xs) - 1):
                a, b = base + i * n, base + (i + 1) * n
                for k in range(n):
                    k2 = (k + 1) % n
                    faces.append((a + k, b + k, b + k2, a + k2))
            faces.append(tuple(base + k for k in range(n)))
            last = base + (len(xs) - 1) * n
            faces.append(tuple(last + k for k in reversed(range(n))))
        o = mesh_obj(name, verts, faces, coll, [material])
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data); bm.free()
        for poly in o.data.polygons:
            poly.use_smooth = False
        return o

    def rect(y0, y1, h0, h1):
        return [(y0, h0), (y1, h0), (y1, h1), (y0, h1)]
    sweep("Track bed", [rect(-TRACK_HW, TRACK_HW, -0.012, 0.0)], alu)
    sweep("Lane guides", [rect(y - GUIDE_W / 2, y + GUIDE_W / 2, -0.001, GUIDE_H) for y in LANES_Y], alu)
    sweep("Side lips", [rect(-TRACK_HW - 0.004, -TRACK_HW, -0.012, 0.012),
                        rect(TRACK_HW, TRACK_HW + 0.004, -0.012, 0.012)], alu_edge)
    # stands: a slim metal post and a cross bar under the track, on a small
    # wooden foot, down to whatever is below (stage, floor)
    bm = bmesh.new(); bmf = bmesh.new()
    for x in (2.55, 3.85, 6.0, 7.9):
        z = tz(x) - 0.012
        g = ground(x, 0.1)
        bm_box(bm, (x, 0.1, (z + g) / 2), (0.022, 0.022, z - g), 0)
        bm_box(bm, (x, 0, z - 0.012), (0.03, 2 * TRACK_HW - 0.02, 0.02), 0)
        bm_box(bmf, (x, 0.1, g + 0.012), (0.16, 0.12, 0.024), 0)
    # the gate stand at the back of the stage: two posts with an easel brace
    # to the front, on a wooden base board
    xg0, xg1 = 0.18, 0.70
    zt = tz(xg0) - 0.014
    for sy in (-1, 1):
        bm_box(bm, (xg0, sy * (TRACK_HW - 0.03), (zt + STAGE_H) / 2), (0.025, 0.025, zt - STAGE_H), 0)
        p0 = Vector((xg0, sy * (TRACK_HW - 0.03), zt - 0.25)); p1 = Vector((xg1, sy * (TRACK_HW - 0.03), STAGE_H))
        mid, d = (p0 + p1) / 2, (p1 - p0)
        bm_box(bm, tuple(mid), (0.018, 0.018, d.length), 0, Matrix.Rotation(math.atan2(d.x, d.z), 3, "Y"))
    bm_box(bm, (xg0, 0, zt - 0.01), (0.03, 2 * TRACK_HW, 0.02), 0)
    bm_box(bm, (xg0, 0, STAGE_H + 0.45), (0.022, 2 * TRACK_HW - 0.04, 0.022), 0)
    bm_box(bmf, ((xg0 + xg1) / 2, 0, STAGE_H + 0.012), (xg1 - xg0 + 0.3, 2 * TRACK_HW + 0.1, 0.024), 0)
    # behind the cars: a short post holding the track's end
    zt = tz(X_START + 0.05) - 0.014
    bm_box(bm, (X_START + 0.06, 0, (zt + STAGE_H) / 2), (0.022, 0.022, zt - STAGE_H), 0)
    bm_obj("Track stands", bm, coll, [steel])
    bm_obj("Stand feet", bmf, coll, [foot])
    # the start gate: the release mechanism sits under the track; a pin
    # comes up through each lane in front of the car's nose
    gate_m = mat("Gate", "#B8BCC0", 0.25, metal=1.0)
    bm = bmesh.new()
    xg = 0.012
    zg = tz(xg)
    bm_box(bm, (xg - 0.03, 0, zg - 0.03), (0.07, 2 * TRACK_HW - 0.04, 0.03), 0)
    bm_obj("Start gate", bm, coll, [gate_m])
    pin_me = bpy.data.meshes.new("Pin")
    bm = bmesh.new(); bm_cyl(bm, (0, 0, 0), 0.003, 0.05, "Z", 0, seg=10); bm.to_mesh(pin_me); bm.free()
    pin_me.materials.append(mat("Pin", "#D9DBDE", 0.2, metal=1.0))
    S["pins"] = []
    for y in LANES_Y:
        p = link(bpy.data.objects.new("Start pin", pin_me), coll)
        p.location = (xg, y + 0.014, zg + 0.012)
        S["pins"].append(p)
    return S


# ============================================================ the car board ===
# room-local: the red table stands at the front of the stage, right of the track
BOARD = dict(x0=2.50, yc=1.95, slots=24, pitch=0.092)


def build_board(coll, M):
    """The red table and the black two-row numbered car board, cars parked."""
    red = mat("Red tablecloth", "#62000D", 0.7)
    red.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0.05
    black = mat("Board black", "#141416", 0.55)
    white = mat("Number white", "#F2F2EE", 0.5, emit=0.25)
    tx, ty, tz_ = BOARD["x0"] - 0.38, BOARD["yc"], STAGE_H + 0.74
    # tablecloth: a box with soft fold displacement down the sides
    bm = bmesh.new()
    bm_box(bm, (tx, ty, (STAGE_H + tz_) / 2 + 0.002), (0.80, 2.32, tz_ - STAGE_H), 0)
    o = bm_obj("Tablecloth", bm, coll, [red])
    o.modifiers.new("Sub", "SUBSURF").levels = 4
    o.modifiers["Sub"].subdivision_type = "SIMPLE"
    tex = bpy.data.textures.new("Folds", "CLOUDS"); tex.noise_scale = 0.18
    d = o.modifiers.new("Folds", "DISPLACE"); d.texture = tex; d.strength = 0.025; d.mid_level = 0.5
    # the board: front tier and raised back tier
    n, pitch = BOARD["slots"], BOARD["pitch"]
    L = n * pitch + 0.06
    zf, zb = tz_ + 0.03, tz_ + 0.075
    xf0, xf1 = BOARD["x0"] - 0.005, BOARD["x0"] - 0.225      # front row (x0 = its front edge)
    xb0, xb1 = xf1, xf1 - 0.23
    bm = bmesh.new()
    bm_box(bm, ((xf0 + xf1) / 2, ty, (tz_ + zf) / 2), (xf0 - xf1, L, zf - tz_), 0)
    bm_box(bm, ((xb0 + xb1) / 2, ty, (tz_ + zb) / 2), (xb0 - xb1, L, zb - tz_), 0)
    y0 = ty - n * pitch / 2
    for i in range(n + 1):
        y = y0 + i * pitch
        bm_box(bm, ((xf0 + xf1) / 2, y, zf + 0.004), (xf0 - xf1 - 0.01, 0.005, 0.008), 0)
        bm_box(bm, ((xb0 + xb1) / 2, y, zb + 0.004), (xb0 - xb1 - 0.01, 0.005, 0.008), 0)
    bm_obj("Car board", bm, coll, [black])
    font = load_font("PaytoneOne-Regular.ttf")
    for i in range(n):
        y = y0 + (i + 0.5) * pitch
        for row, (x, zc, num) in enumerate(((xf0 + 0.0006, (tz_ + zf) / 2, i + 1),
                                            (xb0 + 0.0006, zf + (zb - zf) / 2, n + i + 1))):
            t = text_obj(f"Slot {num}", str(num), font, 0.02, coll, white)
            t.location = (x, y, zc)
            t.rotation_euler = (math.pi / 2, 0, math.pi / 2)
    # parked cars: homemade, with a few grown-up builds among them
    rnd = random.Random(2026)
    kid_cols = ["#D9352E", "#2F64C8", "#F7C531", "#3E9E4F", "#EE7A22", "#7A4FB0", "#E86AA6", "#1DB6D9",
                "#F6F4EE", "#1A1A1C", "#8A5A2B", "#58BD79", "#C8202A", "#4C72B8"]
    grown = [("#0F2C55", None), ("#1A1A1C", "#C9CCD0"), ("#5B0F14", None), ("#E8E6E0", "#1A1A1C"),
             ("#2F5D3A", None), ("#B5121B", "#F6F4EE")]
    filled = 0
    cars = []
    gi = 0
    for row in range(2):
        for i in range(n):
            if rnd.random() > 0.74:
                continue
            y = y0 + (i + 0.5) * pitch
            xc = (xf0 + xf1) / 2 if row == 0 else (xb0 + xb1) / 2
            zc = zf if row == 0 else zb
            name = f"Board car {row}-{i}"
            if rnd.random() < 0.2 and gi < len(grown):
                col, st = grown[gi]; gi += 1
                paint = paint_mat(name + " paint", col, st, 0.0025, rough=0.12, coat=1.0)
                top = p_sleek(peak=rnd.uniform(0.018, 0.024), nose=0.005, tail=rnd.uniform(0.011, 0.016))
                c = build_car(name, coll, M, top, hw_taper, paint, ("weights",), rnd, tuned=True)
            else:
                kind = rnd.choice(["wedge", "wedge", "block", "bullet", "wood"])
                col = rnd.choice(kid_cols)
                stripe = rnd.choice([None, None, "#F6F4EE", "#1A1A1C", "#F7C531"])
                paint = (M["pine"] if kind == "wood" else
                         paint_mat(name + " paint", col, stripe, 0.004, rough=rnd.uniform(0.3, 0.6)))
                top = {"wedge": p_wedge(rnd.uniform(0.026, 0.032), rnd.uniform(0.006, 0.012)),
                       "block": p_block(rnd.uniform(0.02, 0.03)),
                       "bullet": p_bullet(rnd.uniform(0.022, 0.03)),
                       "wood": p_wedge(0.03, 0.01)}[kind]
                extras = rnd.choice([(), ("dots",), ("squares",), ("driver",), ("spoiler",), ("dots", "driver")])
                c = build_car(name, coll, M, top, hw_plain, paint, extras, rnd)
            c.root.location = (xc, y, zc)
            c.root.rotation_euler = (0, 0, rnd.uniform(-0.04, 0.04))
            cars.append(c)
            filled += 1
    print(f"{PRE} car board: {filled} cars parked", flush=True)
    return dict(y0=y0, y1=y0 + n * pitch, xf=(xf0 + xf1) / 2, zf=zf)


# =============================================================== the race ===
G = 9.81
SLOMO = 0.55          # the race plays at 55 % speed: a gentle slow motion
RACERS = [  # lane, colour, shape, extras, rolling resistance
    ("Blue wedge", "#1E55C0", "wedge", (), 0.020),
    ("Green stock car", "#2C8A46", "stock", (), 0.023),
    ("Natural classic", None, "classic", (), 0.021),
    ("Red Indy", "#BE111B", "indy", ("weights",), 0.017),
]
S_REST = -(CAR_L / 2 + 0.008)


def simulate(mu, drag=0.012):
    """s (arclength, m) of a car for every 30 fps frame: gravity along the
    slope, rolling resistance and a little air drag; brakes at the end."""
    out = {}
    s, v = S_REST, 0.0
    dt = 1.0 / FPS * SLOMO / 8
    for f in range(1, F_3D + 2):
        if f > T["pins"]:
            for _ in range(8):
                th = track_pitch(s)
                a = G * (math.sin(th) - mu * math.cos(th)) - drag * v * v
                if s2x(s) > X_END - 3.8:      # the run-out's brake (the soft stop at the end)
                    a -= 7.5
                v = max(0.0, v + a * dt)
                s += v * dt
        out[f] = s
    return out


def racer_shape(kind):
    """The four racers' bodies (see the cars' note): a wedge, a low stock
    car, a rounded classic and a tapered Indy car, each one Awana block."""
    W = CAR_W / 2
    if kind == "wedge":
        top = lambda x: 0.0062 + 0.0222 * (1 - u_of(x)) ** 1.12
        hw = lambda x: W - 0.0028 * sstep(0.84, 1.0, u_of(x))
        return dict(top=top, hw=hw, rt=0.0042, ends=(0.003, 0.0026))
    if kind == "stock":
        def base(x):
            u = u_of(x)
            return 0.0150 - 0.0010 * sstep(0.0, 0.12, 1 - u) - 0.0035 * sstep(0.80, 1.0, u)
        def cab(x):
            u = u_of(x)
            return sstep(0.25, 0.39, u) * (1 - sstep(0.58, 0.69, u))
        top = lambda x: base(x) + 0.0098 * cab(x)
        hs = lambda x: base(x) - 0.0004
        tw = lambda x: W - (W - 0.0152) * sstep(0.0, 0.12, cab(x))
        return dict(top=top, hw=hw_plain, tw=tw, hs=hs, rt=lambda x: 0.0028 + 0.0012 * cab(x), ends=(0.004, 0.004))
    if kind == "classic":
        def top(x):
            u = u_of(x)
            return 0.0205 + 0.0030 * math.sin(math.pi * clamp(u / 0.7)) - 0.0115 * sstep(0.62, 1.0, u) ** 1.6
        hw = lambda x: W - 0.0030 * sstep(0.80, 1.0, u_of(x)) ** 1.5
        return dict(top=top, hw=hw, rt=0.0062, ends=(0.0045, 0.0045))
    # the Indy car: sidepods and an engine cover at the back, a cockpit, a
    # long narrow nose; the front wing is its own piece (front axle in it)
    def top(x):
        u = u_of(x)
        cover = 0.0165 + 0.0075 * sstep(0.22, 0.36, u)
        nose = 0.0090 + (0.0225 - 0.0090) * math.cos(math.pi / 2 * clamp((u - 0.50) / 0.50)) ** 1.3
        return lerp(cover, nose, sstep(0.44, 0.56, u))
    hw = lambda x: lerp(W, lerp(0.0100, 0.0072, clamp((u_of(x) - 0.62) / 0.38)), sstep(0.38, 0.60, u_of(x)))
    tw = lambda x: lerp(0.0098, hw(x), sstep(0.40, 0.52, u_of(x)))
    hs = lambda x: lerp(0.0122, top(x) - 0.0004, sstep(0.40, 0.52, u_of(x)))
    return dict(top=top, hw=hw, tw=tw, hs=hs, rt=0.0032, ends=(0.003, 0.0032))


def racer_paint(name, col, kind):
    W = CAR_W / 2
    if kind == "wedge":     # twin white racing stripes
        return derby_paint(name, col, [(-0.0048, 0.0012, "#F4F2EC"), (0.0048, 0.0012, "#F4F2EC")])
    if kind == "stock":     # painted-on windows (gloss black), a white rocker stripe
        win = [(x_of(0.255), x_of(0.685), BODY_Z + 0.0158, BODY_Z + 0.0222, 1.0, "#0E0F12")]
        pillar = [(x_of(0.465), x_of(0.485), BODY_Z + 0.0150, BODY_Z + 0.0230, 1.0, col)]
        rocker = [(-1.0, 1.0, BODY_Z + 0.0016, BODY_Z + 0.0036, 1.0, "#F4F2EC")]
        return derby_paint(name, col, (), win + pillar + rocker)
    if kind == "classic":   # natural pine under varnish, a painted yellow stripe with black pinstripes
        return derby_paint(name, None, [(0.0, 0.0072, "#141416"), (0.0, 0.0060, "#F2B91D")], rough=0.36,
                           coat=1.0, coat_rough=0.05)
    cockpit = [(x_of(0.445), x_of(0.545), BODY_Z + 0.0170, 1.0, 0.0062, "#0E0F12")]
    return derby_paint(name, col, [(0.0, 0.0016, "#F4F2EC")], cockpit, rough=0.26, coat_rough=0.03)


def build_racers(coll, M):
    cars = []
    for i, (name, col, kind, extras, mu) in enumerate(RACERS):
        sh = racer_shape(kind)
        paint = racer_paint(name + " paint", col, kind)
        c = build_car(name, coll, M, sh["top"], sh["hw"], paint, (), random.Random(40 + i), tuned=True,
                      tw=sh.get("tw"), hs=sh.get("hs"), rt=sh["rt"], ends=sh["ends"])
        if kind == "wedge":
            p, m = top_frame(c, x_of(0.42)); decal(c, coll, M, "7", p, m, 0.0085)
            for sd in (-1, 1):
                p, m = top_frame(c, x_of(0.30), side=sd)
                p.z = BODY_Z + sh["top"](x_of(0.30)) * 0.5
                decal(c, coll, M, "7", p, m, 0.0068)
        elif kind == "stock":
            p, m = top_frame(c, x_of(0.475)); decal(c, coll, M, "12", p, m, 0.0080)
            for sd in (-1, 1):
                p, m = top_frame(c, x_of(0.47), side=sd)
                p.z = BODY_Z + 0.0080
                decal(c, coll, M, "12", p, m, 0.0058)
        elif kind == "indy":
            p, m = top_frame(c, x_of(0.68)); decal(c, coll, M, "3", p, m, 0.0056)
            for sd in (-1, 1):
                p, m = top_frame(c, x_of(0.24), side=sd)
                p.z = BODY_Z + 0.0062
                decal(c, coll, M, "3", p, m, 0.0052)
            parts_bm = bmesh.new(); mats = []
            add_plugs(parts_bm, mats, M, sh["top"], (x_of(0.11), x_of(0.165), x_of(0.22)))
            pb = bm_obj(name + " weights", parts_bm, coll, mats)
            place(pb, c.root, coll, c.parts)
            # the front wing (a thin plank the front axle goes through) and the rear wing
            fw = link(bpy.data.objects.new(name + " front wing", body_mesh(
                name + " front wing", lambda x: 0.0058, hw_plain, BODY_Z, rt=0.0016, ends=(0.002, 0.0026),
                x0=x_of(0.72), x1=x_of(0.975), n=16)), coll)
            fw.data.materials.append(paint); place(fw, c.root, coll, c.parts); smooth_normals(fw)
            zt = BODY_Z + sh["top"](x_of(0.05))
            rw = link(bpy.data.objects.new(name + " rear wing", body_mesh(
                name + " rear wing", lambda x: 0.0026, hw_plain, zt + 0.0075, rt=0.0009, ends=(0.0011, 0.0011),
                x0=-CAR_L / 2 + 0.0015, x1=-CAR_L / 2 + 0.0185, n=10)), coll)
            rw.data.materials.append(paint); place(rw, c.root, coll, c.parts); smooth_normals(rw)
            bm = bmesh.new()
            for sy in (-1, 1):
                bm_box(bm, (-CAR_L / 2 + 0.010, sy * 0.0085, zt + 0.004), (0.006, 0.0022, 0.0085), 0)
            bm_sphere(bm, (x_of(0.50), 0.0, BODY_Z + 0.0200), 0.0047, 1, scale=(1.0, 0.95, 1.0))
            posts = bm_obj(name + " wing posts", bm, coll, [paint, M["helmet"]])
            place(posts, c.root, coll, c.parts)
        c.lane = LANES_Y[i]
        c.s = simulate(mu)
        cars.append(c)
    return cars


def animate_race(S, cars):
    for f in range(1, F_3D + 1):
        for c in cars:
            s = c.s[f]
            K(c.root, "location", f, track_point(s, c.lane, 0.0))
            K(c.root, "rotation_euler", f, Euler((0.0, track_pitch(s), 0.0)))
            for w in c.wheels:
                K(w, "rotation_euler", f, Euler((0.0, (s - S_REST) / WHEEL_R, 0.0)))
        for p in S["pins"]:
            K(p, "location", f, (p.location.x, p.location.y,
                                 tz(p.location.x) + 0.012 - 0.04 * smooth(ramp(f, T["pins"] - 1, T["pins"] + 3))))


# =============================================================== the camera ===
def smax(a, b, k):
    """Smooth maximum of a and b (rounded over a width of about k)."""
    return (a + b + math.sqrt((a - b) ** 2 + k * k)) / 2


def smin(a, b, k):
    return -smax(-a, -b, k)


# the camera's tuning, by shot (world metres; lens in mm)
SHOT1 = dict(loc0=CAM0, tgt0=Vector((CAM0.x - 6.0, CAM0.y + 0.05, CAM0.z - 0.04)), lens0=17.0,
             loc1=Vector((1.85, 0.36, 1.80)), lens1=40.0)
SHOT2 = dict(side=0.32, up=(0.18, 0.22), s_min=0.95, ahead=(0.95, 1.05), lens=(28.0, 40.0), s_max=11.6)
SHOT3 = dict(back=0.95, up=0.26, look=(0.95, 0.70), lens=35.0)


def cam_state(f, cars, board):
    """(location, target, lens mm, f-stop) for frame f: three calm shots."""
    if f < T["race"]:
        # 1: from where the photo was taken (on the floor in front of the
        # steps, the whole room in view), a slow, gentle push up along the
        # track to the four cars waiting at the gate
        t = ease_io(ramp(f, 1, T["race"] + 12))
        car = track_point(S_REST, 0.0, 0.03)
        loc = SHOT1["loc0"].lerp(SHOT1["loc1"], t)
        tgt = SHOT1["tgt0"].lerp(car, ease_io(ramp(f, 1, T["race"] - 10)))
        return loc, tgt, lerp(SHOT1["lens0"], SHOT1["lens1"], t), lerp(8.0, 2.8, t)
    if f < T["board"]:
        # 2: down the track ahead of the cars, a little to their right,
        # looking back up the lanes at them: the gate, the screen, the
        # ceiling and the flags stay behind them. The camera keeps rolling
        # back as they come, closing in a little, so they grow, never shrink.
        lead = max(cars, key=lambda c: c.s[min(f, F_3D)])
        sl = lead.s[min(f, F_3D)]
        ahead = lerp(*SHOT2["ahead"], ease_io(ramp(f, T["pins"], T["board"])))
        sc = smin(smax(SHOT2["s_min"], sl + ahead, 0.5), SHOT2["s_max"], 0.8)
        k = ease_io(ramp(f, T["pins"] + 60, T["board"]))
        loc = track_point(sc, SHOT2["side"], lerp(*SHOT2["up"], k))
        mean = sum(c.s[min(f, F_3D)] for c in cars) / len(cars)
        # aim a little above the pack, more so late on, so the stage, the
        # flags and the screen stay in the picture behind them
        tgt = track_point(min(mean, sl) - 0.6 * k, -0.02, lerp(0.10, 0.14, k))
        return loc, tgt, lerp(*SHOT2["lens"], ease_io(ramp(f, T["race"], T["board"]))), 3.2
    # 3: a slow sideways dolly along the car board on the red table, looking
    # across it so the red cloth, the checkered cloth and the blue screen
    # stay behind
    t = ramp(f, T["board"], F_3D)
    y = lerp(board["y0"] + 0.15, board["y0"] + 1.25, t)
    loc = l2w(board["xf"] + SHOT3["back"], y, board["zf"] + SHOT3["up"])
    tgt = l2w(board["xf"] - 0.10, y + SHOT3["look"][1], board["zf"] + 0.02)
    return loc, tgt, SHOT3["lens"], 3.2


def build_camera(sc, coll, cars, board):
    cd = bpy.data.cameras.new("Camera")
    cd.sensor_fit = "HORIZONTAL"; cd.sensor_width = 36.0
    cd.clip_start = 0.005; cd.clip_end = 60.0
    cd.dof.use_dof = True; cd.dof.aperture_blades = 7
    cam = link(bpy.data.objects.new("Camera", cd), coll)
    cam.rotation_mode = "QUATERNION"
    sc.camera = cam
    prev = None
    for f in range(1, F_3D + 1):
        loc, tgt, lens, fs = cam_state(f, cars, board)
        q = look_quat(loc, tgt)
        if prev is not None and prev.dot(q) < 0:
            q = -q
        prev = q
        K(cam, "location", f, loc)
        K(cam, "rotation_quaternion", f, q)
        K(cd, "lens", f, lens)
        K(cd.dof, "aperture_fstop", f, fs)
        # focus on the subject: the waiting cars, the nearest racer, the front row
        if f < T["race"]:
            foc = (track_point(S_REST, 0, 0.02) - loc).length
        elif f < T["board"]:
            foc = min((track_point(c.s[f], c.lane, 0.02) - loc).length for c in cars)
            foc = max(foc, 0.15)
        else:
            foc = (l2w(board["xf"], w2l(loc.x, loc.y).y + 0.25, board["zf"] + 0.02) - loc).length
        K(cd.dof, "focus_distance", f, foc)
    return cam


# ================================================================= render ===
def setup_render(sc, mode):
    r = sc.render
    r.resolution_x, r.resolution_y = 1920, 1080
    r.resolution_percentage = 100 if mode == "final" else int(arg("--pct", 50))
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Base Contrast"
    sc.view_settings.exposure = float(arg("--exposure", -0.8))
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.5
    r.motion_blur_position = "START"
    cycles_stills = mode == "stills" and str(arg("--engine", "eevee")).lower() == "cycles"
    if mode == "final" or cycles_stills:
        r.engine = "CYCLES"
        cy = sc.cycles
        cy.samples = int(arg("--samples", 256)) if cycles_stills else 256
        cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.012
        cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"
        cy.max_bounces = 8; cy.glossy_bounces = 4
        cy.caustics_reflective = False; cy.caustics_refractive = False
        cy.sample_clamp_indirect = 8.0
        r.use_persistent_data = True
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            for dev_type in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
                try:
                    prefs.compute_device_type = dev_type
                    prefs.get_devices()
                    gpus = [d for d in prefs.devices if d.type == dev_type]
                    if gpus:
                        for d in prefs.devices:
                            d.use = d.type == dev_type
                        cy.device = "GPU"
                        print(f"{PRE} rendering on {dev_type}: {', '.join(d.name for d in gpus)}")
                        break
                except Exception:
                    continue
        except Exception as e:
            print(f"{PRE} GPU setup skipped: {e}")
        if cycles_stills:
            # a still to admire: the cars stay sharp. Motion blur only on the
            # racers (a short shutter: the wheels smear, the bodies barely),
            # none on the camera or the room
            r.motion_blur_shutter = float(arg("--shutter", 0.035))
            r.motion_blur_position = "CENTER"
            racer_parts = {o for c in CARS for o in c.parts}
            for o in sc.objects:
                o.cycles.use_motion_blur = o in racer_parts
    else:
        r.engine = "BLENDER_EEVEE"
        ee = sc.eevee
        ee.taa_render_samples = int(arg("--samples", 16))
        ee.use_raytracing = True
        try:
            ee.ray_tracing_method = str(arg("--rt", "SCREEN"))
            ee.gi_cubemap_resolution = "1024"
            ee.ray_tracing_options.resolution_scale = "1"
            ee.ray_tracing_options.screen_trace_quality = 1.0
            ee.ray_tracing_options.use_denoise = True
        except Exception:
            pass
        ee.motion_blur_steps = 1
        ee.shadow_resolution_scale = 0.5
        ee.use_shadows = True
    r.image_settings.media_type = "IMAGE"
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.compression = 15
    r.use_overwrite = False
    r.use_placeholder = True


# ============================================================ the cards ===
def make_cards(card_dir):
    """Run cards.mjs (Node + Playwright + Chrome) to lay out the flat cards."""
    node = shutil.which("node") or "node"
    print(f"{PRE} laying out the cards with Chrome", flush=True)
    subprocess.run([node, os.path.join(HERE, "cards.mjs"), card_dir], check=True, cwd=HERE)


def composite(frames_3d, card_dir, out_dir, res):
    """Blender's video editor lays the cards over the 3D frames and writes
    the finished frames as PNGs. Timings are the kit's: 'settle' to land,
    'exit' to leave, 'wipe' for the colour field."""
    k = KR
    enc = bpy.data.scenes.new("Composite")
    enc.render.fps = RATE
    enc.render.resolution_x, enc.render.resolution_y = res
    enc.render.resolution_percentage = 100
    enc.view_settings.view_transform = "Standard"
    enc.frame_start, enc.frame_end = 1, F_END * k
    ed = enc.sequence_editor_create()
    files = sorted(f for f in os.listdir(frames_3d) if f.endswith(".png") and
                   os.path.getsize(os.path.join(frames_3d, f)) > 0)
    st = ed.strips.new_image(name="3D", filepath=os.path.join(frames_3d, files[0]), channel=1, frame_start=1,
                             fit_method="FIT")
    for f in files[1:]:
        st.elements.append(f)
    px = res[0] / 1920.0

    def card(name, ch, f0, f1):
        s = ed.strips.new_image(name=name, filepath=os.path.join(card_dir, name + ".png"), channel=ch,
                                frame_start=f0 * k, fit_method="FIT")
        s.frame_final_duration = (f1 - f0) * k + 1
        s.blend_type = "ALPHA_OVER"
        return s

    def keys(s, f0, f1, fn):
        """fn(f30) -> (alpha, offset_y px at 1920) baked every frame f0..f1."""
        for f in range(f0 * k, f1 * k + 1):
            a, dy = fn(f / k)
            s.blend_alpha = a
            s.keyframe_insert("blend_alpha", frame=f)
            s.transform.offset_y = dy * px
            s.transform.keyframe_insert("offset_y", frame=f)

    settle, exit_ = CURVE["settle"], CURVE["exit"]

    def land_leave(f_in, f_out, rise=36, n_in=16, n_out=8):
        def fn(f):
            if f < f_in + n_in:
                t = settle(ramp(f, f_in, f_in + n_in))
                return min(1.0, ramp(f, f_in, f_in + 6)), -rise * (1 - t)
            if f >= f_out:
                t = exit_(ramp(f, f_out, f_out + n_out))
                return 1 - t, 0.0
            return 1.0, 0.0
        return fn
    c1 = card("card1", 2, T["card1"][0], T["card1"][1] + 8)
    keys(c1, T["card1"][0], T["card1"][1] + 8, land_leave(*T["card1"]))
    c2 = card("card2a", 3, T["card2"][0], T["card2"][1] + 8)
    keys(c2, T["card2"][0], T["card2"][1] + 8, land_leave(*T["card2"]))
    c3 = card("card2b", 4, T["card2b"], T["card2"][1] + 8)
    keys(c3, T["card2b"], T["card2"][1] + 8, land_leave(T["card2b"], T["card2"][1], rise=24))
    wipe = CURVE["wipe"]
    w0, w1 = T["wipe"]
    bg = card("end_bg", 5, w0, F_END)
    keys(bg, w0, w1 + 1, lambda f: (1.0, -1080 * (1 - wipe(ramp(f, w0, w1)))))
    e0, e1 = T["end_text"]
    tx = card("end_text", 6, e0, F_END)
    keys(tx, e0, e1 + 1, lambda f: (min(1.0, ramp(f, e0, e0 + 8)), -28 * (1 - settle(ramp(f, e0, e1)))))
    # strip keys need LINEAR (the per-frame values are already eased)
    ad = enc.animation_data
    if ad and ad.action:
        for fc in anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot).fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
    os.makedirs(out_dir, exist_ok=True)
    enc.render.image_settings.media_type = "IMAGE"
    enc.render.image_settings.file_format = "PNG"
    enc.render.image_settings.color_mode = "RGB"
    enc.render.filepath = os.path.join(out_dir, "frame_####")
    enc.render.use_overwrite = True
    with bpy.context.temp_override(scene=enc):
        bpy.ops.render.render(animation=True, scene=enc.name)
    bpy.data.scenes.remove(enc)
    print(f"{PRE} composited into {out_dir}", flush=True)


def encode_mp4(frames_dir, out_path, fps=RATE):
    """Glue the PNG frames into one H.264 .mp4 with Blender's own video
    editor (there is no ffmpeg on this PC). Silent: no audio track."""
    files = sorted(f for f in os.listdir(frames_dir) if f.endswith(".png"))
    files = [f for f in files if os.path.getsize(os.path.join(frames_dir, f)) > 0]
    enc = bpy.data.scenes.new("Encode")
    enc.render.fps = fps
    ed = enc.sequence_editor_create()
    st = ed.strips.new_image(name="frames", filepath=os.path.join(frames_dir, files[0]), channel=1, frame_start=1)
    for f in files[1:]:
        st.elements.append(f)
    enc.frame_start, enc.frame_end = 1, len(files)
    img = bpy.data.images.load(os.path.join(frames_dir, files[0]))
    enc.render.resolution_x, enc.render.resolution_y = img.size[0] // 2 * 2, img.size[1] // 2 * 2
    enc.render.resolution_percentage = 100
    bpy.data.images.remove(img)
    enc.view_settings.view_transform = "Standard"
    enc.render.image_settings.media_type = "VIDEO"
    enc.render.image_settings.file_format = "FFMPEG"
    ff = enc.render.ffmpeg
    ff.format = "MPEG4"; ff.codec = "H264"; ff.audio_codec = "NONE"
    ff.constant_rate_factor = "PERC_LOSSLESS"; ff.ffmpeg_preset = "BEST"
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    enc.render.filepath = out_path
    enc.render.use_overwrite = True
    with bpy.context.temp_override(scene=enc):
        bpy.ops.render.render(animation=True, scene=enc.name)
    bpy.data.scenes.remove(enc)
    print(f"{PRE} video saved: {out_path}", flush=True)


# ================================================================== main ===
CARS = []     # the four racers, once built


def hero_camera(sc, f):
    """A still-only camera (--still-cam hero): low on the track ahead of the
    pack, looking back up the lanes at the four cars, so they fill the
    lower half of a square picture with the room soft behind them. The
    f-stop is chosen so the depth of field covers the whole pack."""
    ss = [c.s[f] for c in CARS]
    lead, last = max(ss), min(ss)
    ahead = float(arg("--hero-ahead", 0.42))
    loc = track_point(lead + ahead, float(arg("--hero-side", 0.0)), float(arg("--hero-up", 0.15)))
    tgt = track_point((lead + last) / 2 - 0.02, 0.0, float(arg("--hero-aim", 0.0)))
    cd = bpy.data.cameras.new("Hero camera")
    cd.sensor_fit = "HORIZONTAL"; cd.sensor_width = 36.0
    cd.clip_start = 0.005; cd.clip_end = 60.0
    cd.lens = float(arg("--hero-lens", 40.0))
    cam = link(bpy.data.objects.new("Hero camera", cd), sc.collection)
    cam.rotation_mode = "QUATERNION"
    cam.rotation_quaternion = look_quat(loc, tgt)
    cam.location = loc
    # shift the frame up (a level lens, like a tilt-shift): the cars sit in
    # the lower middle, a short strip of track under them, the top calm
    cd.shift_y = float(arg("--hero-shift", 0.20))
    nose = [(track_point(c.s[f] + CAR_L / 2, c.lane, 0.012) - loc).length for c in CARS]
    near, far = min(nose), max(nose) + CAR_L * 0.6
    cd.dof.use_dof = True; cd.dof.aperture_blades = 7
    cd.dof.focus_distance = near + 0.35 * (far - near)
    # depth of field ~ 2 N c s^2 / f^2 (c: 0.02 mm on a 36 mm sensor)
    f_m, coc = cd.lens / 1000, 0.00002
    need = (far - near) * 1.15 + 0.03
    cd.dof.aperture_fstop = min(max(need * f_m ** 2 / (2 * coc * cd.dof.focus_distance ** 2), 2.8),
                                 float(arg("--hero-fmax", 14.0)))
    cam.cycles.use_motion_blur = False
    print(f"{PRE} hero camera: pack {near:.2f}-{far:.2f} m away, f/{cd.dof.aperture_fstop:.1f}, {cd.lens:.0f} mm",
          flush=True)
    sc.camera = cam
    return cam


def build():
    t0 = time.time()
    sc = reset_scene()
    build_world(sc)
    M = car_assets()
    c_room = new_coll("Room")
    c_track = new_coll("Track and racers")
    c_board = new_coll("Car board")
    c_cam = new_coll("Camera")
    build_room(c_room)
    build_props(c_room)
    S = build_track(c_track)
    cars = build_racers(c_track, M)
    CARS[:] = cars
    board = build_board(c_board, M)
    # the room and everything on the stage hang from one pivot: the room's
    # own frame, turned a little against the track (see ROOM_O, ROOM_YAW)
    pivot = link(bpy.data.objects.new("Room pivot", None), c_room)
    pivot.location = ROOM_O
    pivot.rotation_euler = (0.0, 0.0, ROOM_YAW)
    for c in (c_room, c_board):
        for o in c.objects:
            if o.parent is None and o is not pivot:
                o.parent = pivot
    print(f"{PRE} {time.time() - t0:6.1f}s built, animating", flush=True)
    animate_race(S, cars)
    build_camera(sc, c_cam, cars, board)
    flush()
    print(f"{PRE} {time.time() - t0:6.1f}s scene ready", flush=True)
    return sc


def keep_awake():
    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)
        except Exception:
            pass


def main():
    sc = build()
    mode = MODE if MODE in ("preview", "final", "stills") else "preview"
    setup_render(sc, mode)
    os.makedirs(OUT_DIR, exist_ok=True)
    blend = os.path.join(OUT_DIR, "Grand Prix.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend, relative_remap=False)
    print(f"{PRE} scene saved: {blend}")
    if MODE == "stills":
        # --tag v2: frame_0280_v2.png; --still-cam hero: the square hero
        # picture from hero_camera() (hero_v2.png), --hero-size its side
        frames = [int(f) for f in str(arg("--frames", "60,200,300,400")).split(",")]
        tag = f"_{arg('--tag')}" if arg("--tag") else ""
        hero = arg("--still-cam") == "hero"
        if hero:
            side = int(arg("--hero-size", 2160))
            sc.render.resolution_x = sc.render.resolution_y = side
            sc.render.resolution_percentage = 100
        sc.render.use_overwrite = True; sc.render.use_placeholder = False
        for f in frames:
            t1 = time.time()
            sc.frame_set(f * KR)
            if hero:
                hero_camera(sc, f)
                name = f"hero{tag}.png" if len(frames) == 1 else f"hero_{f:04d}{tag}.png"
            else:
                name = f"frame_{f:04d}{tag}.png"
            sc.render.filepath = os.path.join(OUT_DIR, "stills", name)
            bpy.ops.render.render(write_still=True)
            print(f"{PRE} still {name} done in {time.time() - t1:.1f}s", flush=True)
    elif MODE in ("preview", "final"):
        keep_awake()
        t_all = time.time()
        card_dir = os.path.join(OUT_DIR, "cards")
        make_cards(card_dir)
        d3 = os.path.join(OUT_DIR, f"frames_{MODE}_3d")
        os.makedirs(d3, exist_ok=True)
        for f in os.listdir(d3):
            fp = os.path.join(d3, f)
            if f.endswith(".png") and os.path.getsize(fp) == 0:
                os.remove(fp)
        sc.render.filepath = os.path.join(d3, "frame_####")
        t1 = time.time()
        bpy.ops.render.render(animation=True)
        print(f"{PRE} 3D frames rendered in {(time.time() - t1) / 60:.1f} min", flush=True)
        res = (sc.render.resolution_x * sc.render.resolution_percentage // 100,
               sc.render.resolution_y * sc.render.resolution_percentage // 100)
        dc = os.path.join(OUT_DIR, f"frames_{MODE}")
        composite(d3, card_dir, dc, res)
        name = "Grand Prix - PREVIEW.mp4" if MODE == "preview" else "Grand Prix.mp4"
        encode_mp4(dc, os.path.join(OUT_DIR, name), fps=RATE)
        if MODE == "preview":
            py = shutil.which("python") or shutil.which("py")
            if py:
                cmd = [py, os.path.join(HERE, "contact_sheet.py")]
                if arg("--ref"):
                    cmd += ["--ref", str(arg("--ref"))]
                subprocess.run(cmd, cwd=HERE)
        print(f"{PRE} all done in {(time.time() - t_all) / 60:.1f} min", flush=True)


def run_visible():
    """Blender opened with its window (no -b): wait for the window, then
    work, so the build and the render can be watched; --quit closes
    Blender when done."""
    try:
        main()
    finally:
        if arg("--quit"):
            bpy.app.timers.register(lambda: bpy.ops.wm.quit_blender() and None, first_interval=0.5)
    return None


if __name__ == "__main__":
    if bpy.app.background:
        main()
    else:
        bpy.app.timers.register(run_visible, first_interval=1.0)
