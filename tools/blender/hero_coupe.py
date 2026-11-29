"""Deterministic Blender 5.3 generator for an original Mediterranean GT sports coupé.

Outputs a plain glTF Binary (.glb) designed for three.js r128 under strict CSP
(no Draco/meshopt/WASM) and mobile GPU budgets:
  - File size:     < 200 KB
  - Triangles:     <= 5,000
  - Draw calls:    3 meshes (BodyPaint, TrimDetails, Glass)
  - Coordinate:    metres, glTF Y-up, nose toward +Z, port +X, road at y = 0
  - Footprint:     matches PROF.gt (wheelbase 2.80 m, half-width 0.95 m, wheel radius 0.36 m)

Run from repository root:
  blender --background --factory-startup --python tools/blender/hero_coupe.py -- \
      --out assets/models/hero-coupe-1.glb --stats tools/blender/hero-coupe-1.stats.json
"""

import argparse
import hashlib
import json
import math
import os
import struct
import sys
import zlib

import bpy
import bmesh
from mathutils import Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True, help="Output .glb path")
    p.add_argument("--stats", required=True, help="Output .stats.json path")
    return p.parse_args(argv)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba_linear(hex_val, ao=1.0):
    r = srgb_to_linear(((hex_val >> 16) & 0xFF) / 255.0) * ao
    g = srgb_to_linear(((hex_val >> 8) & 0xFF) / 255.0) * ao
    b = srgb_to_linear((hex_val & 0xFF) / 255.0) * ao
    return (r, g, b, 1.0)


def make_png_16x1(pixels_rgba):
    """Create a tiny deterministic 16x1 RGBA PNG in memory (no external deps)."""
    w, h = 16, 1
    assert len(pixels_rgba) == w
    raw = bytearray([0])  # filter byte 0
    for r, g, b, a in pixels_rgba:
        raw.extend((r, g, b, a))

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def load_packed_image(name, png_bytes, non_color=False):
    tmp_path = os.path.join(bpy.app.tempdir, f"{name}.png")
    with open(tmp_path, "wb") as f:
        f.write(png_bytes)
    img = bpy.data.images.load(tmp_path)
    img.name = name
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    img.pack()
    try:
        os.remove(tmp_path)
    except OSError:
        pass
    return img


def slot_u(slot_index):
    return (slot_index + 0.5) / 16.0


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def wheel_arch_cut(z):
    """Height of wheel arch cutout along z (wheel centres at z = +-1.40, wr = 0.36)."""
    ra = 0.425
    best = 0.0
    for wz in (-1.40, 1.40):
        dz = abs(z - wz)
        if dz < ra:
            best = max(best, 0.36 + math.sqrt(max(0.0, ra * ra - dz * dz)) * 0.88)
    return best


def gt_body_section(z):
    """Sculpted GT lower body cross-section (14 points from bottom centre around +X to top centre)."""
    # Length: z in [-2.18, +2.22] (matches PROF.gt)
    # Bottom height & top deck height along z
    if z > 1.80:
        t = smoothstep(1.80, 2.22, z)
        bot = 0.21 + 0.14 * t * t
        top = 0.72 - 0.17 * t * t
        hw = 0.91 - 0.24 * t * t
    elif z > 0.72:
        t = (z - 0.72) / (1.80 - 0.72)
        bot = 0.20 + 0.01 * t
        top = 0.86 - 0.14 * t
        hw = 0.94 - 0.03 * t
    elif z > -1.05:
        bot = 0.20
        # Slight muscular rise over rear haunches
        haunch = smoothstep(-0.20, -1.05, z)
        top = 0.86 + 0.06 * haunch
        hw = 0.94 + 0.025 * haunch
    else:
        t = smoothstep(-1.05, -2.18, z)
        bot = 0.20 + 0.16 * (t ** 1.7)
        # Subtle integrated ducktail lift near z = -2.05
        duck = 0.045 * math.exp(-((z + 2.02) / 0.18) ** 2)
        top = 0.92 - 0.06 * t + duck
        hw = 0.965 - 0.16 * t * t

    arch = wheel_arch_cut(z)
    if arch > 0.0:
        sill_y = max(bot, min(top - 0.12, arch))
    else:
        sill_y = bot

    # Slight hood power dome & shoulder crease
    dome = 0.024 * smoothstep(0.65, 1.35, z) * (1.0 - smoothstep(1.65, 2.15, z))
    mid_y = sill_y + (top - sill_y) * 0.52
    sh_y = sill_y + (top - sill_y) * 0.84

    # 8 profile stations per side from bottom centerline -> sill -> mid flank -> shoulder -> deck -> top centerline
    pts = [
        (0.0, bot),
        (hw * 0.76, bot + 0.01),
        (hw * 0.94, sill_y + 0.03),
        (hw * 1.00, mid_y),
        (hw * 0.97, sh_y),
        (hw * 0.82, top - 0.015),
        (hw * 0.42, top + 0.01 + dome * 0.6),
        (0.0, top + 0.018 + dome),
    ]
    return pts


def build_loft_symmetric(bm, zs, section_fn, uv_layer, col_layer, u_slot, base_hex=0xFFFFFF, cap_ends=True):
    """Build a closed, symmetric, smooth lofted shell with deterministic topology (Blender Z-up -> glTF Y-up)."""
    # Note: Blender glTF exporter converts Blender (X, Y, Z) -> glTF (X, Z, -Y) when export_yup=True.
    # Therefore to emit glTF (gx, gy, gz) we place vertices in Blender at (gx, -gz, gy)!
    def to_bl(gx, gy, gz):
        return Vector((gx, -gz, gy))

    rings = []
    for zi, z in enumerate(zs):
        half = section_fn(z)
        # Mirror cleanly around x = 0: bottom(0) -> +X side -> top(0) -> -X side
        full = list(half)
        for x, y in reversed(half[1:-1]):
            full.append((-x, y))
        ring_verts = []
        for x, y in full:
            v = bm.verts.new(to_bl(x, y, z))
            ring_verts.append((v, x, y, z))
        rings.append(ring_verts)

    n = len(rings[0])
    u_val = slot_u(u_slot)
    for r in range(len(rings) - 1):
        ra = rings[r]
        rb = rings[r + 1]
        for i in range(n):
            ni = (i + 1) % n
            v0, x0, y0, z0 = ra[i]
            v1, x1, y1, z1 = ra[ni]
            v2, x2, y2, z2 = rb[ni]
            v3, x3, y3, z3 = rb[i]
            try:
                f = bm.faces.new((v0, v1, v2, v3))
                f.smooth = True
                for lp in f.loops:
                    vy = lp.vert.co.z  # glTF Y height
                    ao = clamp(0.68 + 0.32 * smoothstep(0.18, 0.95, vy), 0.68, 1.0)
                    lp[col_layer] = hex_rgba_linear(base_hex, ao)
                    lp[uv_layer].uv = (u_val, 0.5)
            except ValueError:
                pass

    if cap_ends:
        for end_idx, rev in ((0, True), (-1, False)):
            ring = rings[end_idx]
            z_end = ring[0][3]
            cx = 0.0
            cy = sum(p[2] for p in ring) / len(ring)
            vc = bm.verts.new(to_bl(cx, cy, z_end))
            for i in range(n):
                ni = (i + 1) % n
                v0 = ring[i][0]
                v1 = ring[ni][0]
                verts = (vc, v1, v0) if rev else (vc, v0, v1)
                try:
                    f = bm.faces.new(verts)
                    f.smooth = True
                    for lp in f.loops:
                        lp[col_layer] = hex_rgba_linear(base_hex, 0.88)
                        lp[uv_layer].uv = (u_val, 0.5)
                except ValueError:
                    pass


def add_box(bm, cx, cy, cz, sx, sy, sz, uv_layer, col_layer, u_slot, color_hex, rot_x=0.0, rot_y=0.0, ao=1.0):
    """Add an oriented box in glTF coordinates (gx, gy, gz) mapped to Blender (gx, -gz, gy)."""
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    corners_local = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    cxr, sxr = math.cos(rot_x), math.sin(rot_x)
    cyr, syr = math.cos(rot_y), math.sin(rot_y)
    verts = []
    for lx, ly, lz in corners_local:
        # rotate X then Y in glTF space
        y1 = ly * cxr - lz * sxr
        z1 = ly * sxr + lz * cxr
        x2 = lx * cyr + z1 * syr
        z2 = -lx * syr + z1 * cyr
        gx, gy, gz = cx + x2, cy + y1, cz + z2
        verts.append(bm.verts.new(Vector((gx, -gz, gy))))
    quads = [
        (0, 3, 2, 1), (4, 5, 6, 7),
        (0, 1, 5, 4), (2, 3, 7, 6),
        (0, 4, 7, 3), (1, 2, 6, 5),
    ]
    u_val = slot_u(u_slot)
    col = hex_rgba_linear(color_hex, ao)
    for q in quads:
        f = bm.faces.new([verts[idx] for idx in q])
        f.smooth = False
        for lp in f.loops:
            lp[col_layer] = col
            lp[uv_layer].uv = (u_val, 0.5)


def add_cyl_z(bm, cx, cy, cz, r, length, segs, uv_layer, col_layer, u_slot, color_hex):
    """Add a cylinder aligned with glTF Z (e.g. exhaust pipes)."""
    r0, r1 = [], []
    for i in range(segs):
        a = (i / segs) * math.tau
        gx = cx + math.cos(a) * r
        gy = cy + math.sin(a) * r
        r0.append(bm.verts.new(Vector((gx, -(cz - length * 0.5), gy))))
        r1.append(bm.verts.new(Vector((gx, -(cz + length * 0.5), gy))))
    u_val = slot_u(u_slot)
    col = hex_rgba_linear(color_hex, 0.95)
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        f.smooth = True
        for lp in f.loops:
            lp[col_layer] = col
            lp[uv_layer].uv = (u_val, 0.5)


def build_hero_coupe():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Palette textures (16x1):
    # glTF metallicRoughness: G = roughness (0..255), B = metalness (0..255)
    # Slots:
    #   0: Gloss body paint (r=0.20, m=0.55)
    #   1: Matte carbon / trim (r=0.52, m=0.08)
    #   2: Brushed chrome / exhaust (r=0.14, m=0.95)
    #   3: Smoked lamp glass / DRL (r=0.12, m=0.25) -> emissive white-gold
    #   4: Ruby LED taillight bar (r=0.12, m=0.15) -> emissive ruby red
    #   5: Interior leather / dash (r=0.78, m=0.02)
    mr_pixels = [(255, 128, 128, 255)] * 16
    em_pixels = [(0, 0, 0, 255)] * 16

    mr_pixels[0] = (255, int(0.20 * 255), int(0.55 * 255), 255)
    mr_pixels[1] = (255, int(0.52 * 255), int(0.08 * 255), 255)
    mr_pixels[2] = (255, int(0.14 * 255), int(0.95 * 255), 255)
    mr_pixels[3] = (255, int(0.12 * 255), int(0.25 * 255), 255)
    mr_pixels[4] = (255, int(0.12 * 255), int(0.15 * 255), 255)
    mr_pixels[5] = (255, int(0.78 * 255), int(0.02 * 255), 255)

    em_pixels[3] = (255, 244, 224, 255)  # LED DRL / headlight glow
    em_pixels[4] = (230, 24, 16, 255)    # Ruby LED taillight bar

    mr_img = load_packed_image("hero_coupe_mr", make_png_16x1(mr_pixels), non_color=True)
    em_img = load_packed_image("hero_coupe_em", make_png_16x1(em_pixels), non_color=False)

    def make_pbr_mat(name, use_vcol=True, use_emissive=False, base_color=(1, 1, 1, 1), alpha=1.0, rough=0.2, metal=0.5):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        if use_vcol:
            vc = nt.nodes.new("ShaderNodeVertexColor")
            vc.layer_name = "Col"
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = base_color

        if alpha < 1.0:
            bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Metallic"].default_value = metal
            bsdf.inputs["Alpha"].default_value = alpha
            m.blend_method = "BLEND"
        else:
            tex_mr = nt.nodes.new("ShaderNodeTexImage")
            tex_mr.image = mr_img
            tex_mr.interpolation = "Closest"
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            nt.links.new(tex_mr.outputs["Color"], sep.inputs["Color"])
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

            if use_emissive:
                tex_em = nt.nodes.new("ShaderNodeTexImage")
                tex_em.image = em_img
                tex_em.interpolation = "Closest"
                nt.links.new(tex_em.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = 1.0
        return m

    mat_paint = make_pbr_mat("CoupeBodyPaint", use_vcol=True, use_emissive=False)
    mat_trim = make_pbr_mat("CoupeTrimDetails", use_vcol=True, use_emissive=True)
    mat_glass = make_pbr_mat(
        "CoupeGlass",
        use_vcol=False,
        base_color=(0.06, 0.09, 0.12, 1.0),
        alpha=0.52,
        rough=0.06,
        metal=0.2,
    )

    # 1. BodyPaint mesh: sculpted lower body + painted roof arch + mirror caps
    bm_body = bmesh.new()
    uv_b = bm_body.loops.layers.uv.new("UVMap")
    col_b = bm_body.loops.layers.color.new("Col")

    body_zs = [
        -2.18, -2.10, -1.96, -1.80, -1.62, -1.40, -1.16, -0.96, -0.60,
        -0.10, 0.45, 0.85, 1.14, 1.40, 1.66, 1.88, 2.06, 2.17, 2.22,
    ]
    build_loft_symmetric(bm_body, body_zs, gt_body_section, uv_b, col_b, u_slot=0, base_hex=0xFFFFFF, cap_ends=True)

    # Painted roof canopy & C-pillar arch (sits smoothly above glasshouse)
    def roof_section(z):
        t = smoothstep(-1.55, 0.45, z)
        hw = 0.62 + 0.06 * math.sin(t * math.pi)
        y_top = 1.245 - 0.14 * max(0.0, (-0.55 - z) / 1.0) ** 1.3 - 0.08 * max(0.0, (z - 0.15) / 0.45) ** 1.4
        return [
            (0.0, y_top - 0.035),
            (hw * 0.96, y_top - 0.045),
            (hw, y_top - 0.015),
            (hw * 0.65, y_top + 0.008),
            (0.0, y_top + 0.016),
        ]

    roof_zs = [-1.42, -1.12, -0.78, -0.45, -0.10, 0.22, 0.42]
    build_loft_symmetric(bm_body, roof_zs, roof_section, uv_b, col_b, u_slot=0, base_hex=0xFFFFFF, cap_ends=True)

    # Painted aerodynamic mirror caps
    for s in (-1.0, 1.0):
        add_box(bm_body, s * 0.96, 0.98, 0.56, 0.16, 0.095, 0.18, uv_b, col_b, 0, 0xFFFFFF, rot_y=s * -0.18, ao=0.96)

    bmesh.ops.triangulate(bm_body, faces=bm_body.faces[:])
    mesh_body = bpy.data.meshes.new("BodyPaint")
    bm_body.to_mesh(mesh_body)
    bm_body.free()
    obj_body = bpy.data.objects.new("BodyPaint", mesh_body)
    obj_body.data.materials.append(mat_paint)
    bpy.context.collection.objects.link(obj_body)

    # 2. TrimDetails mesh: carbon aero, grille, LED headlamps/taillamps, exhausts, mirror stalks, pillars & seats
    bm_trim = bmesh.new()
    uv_t = bm_trim.loops.layers.uv.new("UVMap")
    col_t = bm_trim.loops.layers.color.new("Col")

    # Carbon front splitter, side skirts & rear diffuser with 4 vertical aero strakes
    add_box(bm_trim, 0.0, 0.19, 2.08, 1.72, 0.04, 0.34, uv_t, col_t, 1, 0x16181B)
    for s in (-1.0, 1.0):
        add_box(bm_trim, s * 0.91, 0.21, 0.0, 0.09, 0.06, 1.98, uv_t, col_t, 1, 0x16181B)
        add_box(bm_trim, s * 0.87, 0.94, 0.58, 0.14, 0.04, 0.08, uv_t, col_t, 1, 0x181B20)
    add_box(bm_trim, 0.0, 0.26, -2.06, 1.56, 0.16, 0.26, uv_t, col_t, 1, 0x15171A)
    for fx in (-0.42, -0.14, 0.14, 0.42):
        add_box(bm_trim, fx, 0.25, -2.14, 0.025, 0.14, 0.18, uv_t, col_t, 1, 0x262A30)

    # Framed front grille + bright chrome surround
    add_box(bm_trim, 0.0, 0.42, 2.215, 0.98, 0.24, 0.04, uv_t, col_t, 2, 0xCFD4DA)
    add_box(bm_trim, 0.0, 0.42, 2.222, 0.90, 0.19, 0.03, uv_t, col_t, 1, 0x111316)

    # Sculpted smoked headlight housings + bright LED DRL light blades
    for s in (-1.0, 1.0):
        add_box(bm_trim, s * 0.64, 0.60, 2.09, 0.34, 0.11, 0.18, uv_t, col_t, 1, 0x181D24, rot_x=0.22, rot_y=s * -0.28)
        add_box(bm_trim, s * 0.64, 0.61, 2.14, 0.30, 0.035, 0.05, uv_t, col_t, 3, 0xFFF4E0, rot_y=s * -0.28)
        add_box(bm_trim, s * 0.56, 0.58, 2.13, 0.08, 0.05, 0.05, uv_t, col_t, 3, 0xE8F2FF, rot_y=s * -0.28)

    # Full-width ruby LED taillight bar + recessed dark panel
    add_box(bm_trim, 0.0, 0.78, -2.165, 1.56, 0.12, 0.06, uv_t, col_t, 1, 0x121418)
    add_box(bm_trim, 0.0, 0.79, -2.185, 1.50, 0.042, 0.04, uv_t, col_t, 4, 0xE01A14)
    for s in (-1.0, 1.0):
        add_box(bm_trim, s * 0.64, 0.75, -2.185, 0.26, 0.022, 0.04, uv_t, col_t, 4, 0xC8140E)

    # Quad brushed chrome exhaust tips
    for sx in (-0.64, -0.52, 0.52, 0.64):
        add_cyl_z(bm_trim, sx, 0.27, -2.18, 0.042, 0.16, 10, uv_t, col_t, 2, 0xE2E6EA)

    # A-pillars & B-pillars + dark cockpit tub + twin bucket seats + dashboard
    for s in (-1.0, 1.0):
        add_box(bm_trim, s * 0.68, 1.04, 0.62, 0.055, 0.42, 0.07, uv_t, col_t, 1, 0x15181C, rot_x=-0.65)
        add_box(bm_trim, s * 0.70, 1.05, -0.42, 0.05, 0.36, 0.08, uv_t, col_t, 1, 0x15181C)
        # Sculpted sport bucket seat visible through tinted glass
        add_box(bm_trim, s * 0.36, 0.72, -0.26, 0.44, 0.52, 0.14, uv_t, col_t, 5, 0x2A2624, rot_x=-0.22)
        add_box(bm_trim, s * 0.36, 1.01, -0.33, 0.24, 0.16, 0.11, uv_t, col_t, 5, 0x2A2624)
    add_box(bm_trim, 0.0, 0.80, 0.46, 1.24, 0.22, 0.38, uv_t, col_t, 5, 0x1C1E22)

    bmesh.ops.triangulate(bm_trim, faces=bm_trim.faces[:])
    mesh_trim = bpy.data.meshes.new("TrimDetails")
    bm_trim.to_mesh(mesh_trim)
    bm_trim.free()
    obj_trim = bpy.data.objects.new("TrimDetails", mesh_trim)
    obj_trim.data.materials.append(mat_trim)
    bpy.context.collection.objects.link(obj_trim)

    # 3. Glass mesh: smooth wrap-around raked windscreen, side windows & fastback rear glass
    bm_glass = bmesh.new()
    uv_g = bm_glass.loops.layers.uv.new("UVMap")
    col_g = bm_glass.loops.layers.color.new("Col")

    def glass_section(z):
        # Smooth greenhouse silhouette matching PROF.gt cabin
        if z > 0.35:
            t = smoothstep(0.35, 0.92, z)
            hw_b = 0.76 - 0.08 * t
            hw_t = 0.62 - 0.07 * t
            y_b = 0.84
            y_t = 1.21 - 0.33 * t
        elif z > -0.58:
            hw_b = 0.77
            hw_t = 0.63
            y_b = 0.84
            y_t = 1.215
        else:
            t = smoothstep(-0.58, -1.62, z)
            hw_b = 0.77 - 0.16 * t * t
            hw_t = 0.63 - 0.16 * t * t
            y_b = 0.86 + 0.04 * t
            y_t = 1.215 - 0.30 * t
        return [
            (0.0, y_b),
            (hw_b, y_b),
            ((hw_b + hw_t) * 0.52, (y_b + y_t) * 0.52),
            (hw_t, y_t),
            (0.0, y_t + 0.01),
        ]

    glass_zs = [-1.60, -1.32, -0.96, -0.58, -0.15, 0.35, 0.65, 0.90]
    build_loft_symmetric(bm_glass, glass_zs, glass_section, uv_g, col_g, u_slot=0, base_hex=0xFFFFFF, cap_ends=True)

    bmesh.ops.triangulate(bm_glass, faces=bm_glass.faces[:])
    mesh_glass = bpy.data.meshes.new("Glass")
    bm_glass.to_mesh(mesh_glass)
    bm_glass.free()
    obj_glass = bpy.data.objects.new("Glass", mesh_glass)
    obj_glass.data.materials.append(mat_glass)
    bpy.context.collection.objects.link(obj_glass)

    return [obj_body, obj_trim, obj_glass]


def main():
    args = parse_args()
    objs = build_hero_coupe()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.stats)), exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(args.out),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="MATERIAL",
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )

    total_tris = sum(len(o.data.polygons) for o in objs)
    total_verts = sum(len(o.data.vertices) for o in objs)
    with open(args.out, "rb") as f:
        raw = f.read()
    sha256 = hashlib.sha256(raw).hexdigest()

    # Compute glTF-space bounds (gx=x, gy=z, gz=-y)
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    for o in objs:
        for v in o.data.vertices:
            gx, gy, gz = v.co.x, v.co.z, -v.co.y
            mn[0] = min(mn[0], gx); mx[0] = max(mx[0], gx)
            mn[1] = min(mn[1], gy); mx[1] = max(mx[1], gy)
            mn[2] = min(mn[2], gz); mx[2] = max(mx[2], gz)

    stats = {
        "asset": os.path.basename(args.out),
        "blender_version": bpy.app.version_string,
        "bytes": len(raw),
        "sha256": sha256,
        "meshes": len(objs),
        "triangles": total_tris,
        "vertices": total_verts,
        "bounds_gltf_m": {
            "x": [round(mn[0], 3), round(mx[0], 3)],
            "y": [round(mn[1], 3), round(mx[1], 3)],
            "z": [round(mn[2], 3), round(mx[2], 3)],
        },
        "budgets": {
            "max_bytes": 200000,
            "max_triangles": 5000,
            "max_meshes": 3,
        },
    }
    with open(args.stats, "w", encoding="utf-8", newline="\n") as f:
        json.dump(stats, f, indent=2)
        f.write("\n")

    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
