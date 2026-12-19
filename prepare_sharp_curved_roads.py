import base64
import io
import json
import math
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(r"C:\aspirohith\avatar3sep")
ROADS_PACK = Path(r"C:\Users\varsh\Downloads\large_modular_pack_of_russian_roads.glb")
OUT_SCRATCH = Path(r"C:\Users\varsh\.gemini\antigravity\brain\cc594b11-554f-4ca4-84e0-cf237b6b702e\scratch")
LAYOUT_W, LAYOUT_H = 250.0, 140.6


def load_glb(path):
    raw = Path(path).read_bytes()
    pos = 12; doc = None; binary = b""
    while pos < len(raw):
        clen, ctype = struct.unpack("<II", raw[pos:pos + 8])
        chunk = raw[pos + 8:pos + 8 + clen]
        if ctype == 0x4E4F534A: doc = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942: binary = chunk
        pos += 8 + clen
    return doc, binary


def acc_data(doc, binary, i):
    a = doc["accessors"][i]; bv = doc["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    dt = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a["componentType"]]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    cnt = a["count"]; stride = bv.get("byteStride")
    sz = nc * np.dtype(dt).itemsize
    if stride and stride != sz:
        arr = np.zeros((cnt, nc), dtype=dt)
        for k in range(cnt): arr[k] = np.frombuffer(binary[off + k * stride:off + k * stride + sz], dtype=dt)
        return arr
    arr = np.frombuffer(binary[off:off + cnt * sz], dtype=dt).copy()
    return arr.reshape(-1, nc) if nc > 1 else arr


def node_mat(node):
    if "matrix" in node: return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    M = np.eye(4, dtype=np.float64)
    if "translation" in node: M[:3, 3] = node["translation"]
    if "rotation" in node:
        x, y, z, w = node["rotation"]
        M[:3, :3] = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ])
    if "scale" in node: M[:3, :3] = M[:3, :3] @ np.diag(node["scale"])
    return M


def _tileable_fbm(h, w, seed=42, octaves=(4, 8, 16, 32, 64), weights=(0.38, 0.26, 0.18, 0.11, 0.07)):
    """Generate smooth seamless tileable multi-octave value noise in [-1, 1]."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    for freq, wt in zip(octaves, weights):
        gy = max(2, freq if h >= w else max(2, round(freq * h / w)))
        gx = max(2, freq if w >= h else max(2, round(freq * w / h)))
        grid = rng.uniform(-1.0, 1.0, (gy, gx)).astype(np.float32)
        pad = np.pad(grid, 1, mode="wrap")
        pil = Image.fromarray(((pad + 1.0) * 127.5).clip(0, 255).astype(np.uint8), mode="L")
        pw = max(1, w // gx)
        ph = max(1, h // gy)
        up = pil.resize((w + 2 * pw, h + 2 * ph), Image.BICUBIC)
        crop = up.crop((pw, ph, pw + w, ph + h))
        arr = (np.asarray(crop, dtype=np.float32) / 127.5) - 1.0
        acc += arr * wt
    mx = float(np.max(np.abs(acc))) or 1.0
    return acc / mx


def _png_or_jpeg(pil_img, is_png=False, quality=88):
    buf = io.BytesIO()
    if is_png:
        pil_img.save(buf, format="PNG", optimize=True)
        return buf.getvalue(), "image/png"
    pil_img.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue(), "image/jpeg"


def synthesize_road_texture(mname):
    """Synthesize max-detail 1024px photorealistic PBR textures for all 6 road materials."""
    if mname in ("Road", "RoadClear"):
        H, W = 1024, 1024
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        u = xx / W
        rng = np.random.default_rng(101 if mname == "Road" else 102)
        macro = _tileable_fbm(H, W, seed=11, octaves=(4, 8, 16), weights=(0.48, 0.32, 0.20))
        mid = _tileable_fbm(H, W, seed=17, octaves=(24, 48, 96), weights=(0.42, 0.35, 0.23))
        fine = _tileable_fbm(H, W, seed=23, octaves=(64, 128, 256), weights=(0.42, 0.34, 0.24))
        grit = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
        speck_bright = (rng.random((H, W)) > 0.956).astype(np.float32) * rng.uniform(14.0, 32.0, (H, W))
        speck_dark = (rng.random((H, W)) > 0.948).astype(np.float32) * rng.uniform(-18.0, -7.0, (H, W))

        # Deep charcoal-slate fine-aggregate macadam asphalt (base ~62,65,70)
        base_r = 62.0 + macro * 6.5 + mid * 4.2 + fine * 5.2 + grit * 4.8 + speck_bright + speck_dark
        base_g = 65.0 + macro * 6.5 + mid * 4.2 + fine * 5.2 + grit * 4.8 + speck_bright + speck_dark
        base_b = 70.0 + macro * 6.8 + mid * 4.4 + fine * 5.4 + grit * 5.0 + speck_bright + speck_dark

        if mname == "Road":
            # Realistic dual wheel-track wear sheen along each lane
            wear = (
                np.exp(-((u - 0.24) / 0.075) ** 2) +
                np.exp(-((u - 0.36) / 0.065) ** 2) * 0.65 +
                np.exp(-((u - 0.64) / 0.065) ** 2) * 0.65 +
                np.exp(-((u - 0.76) / 0.075) ** 2)
            )
            base_r -= wear * 5.8
            base_g -= wear * 5.8
            base_b -= wear * 5.2

            # Subtle darkened gutter shadow along both curb edges
            gutter = np.clip((0.065 - u) / 0.065, 0.0, 1.0) + np.clip((u - 0.935) / 0.065, 0.0, 1.0)
            base_r -= gutter * 11.5
            base_g -= gutter * 11.5
            base_b -= gutter * 10.5

            # Crisp white edge-guide lines along curb shoulders
            edge_line = ((u >= 0.048) & (u <= 0.064)) | ((u >= 0.936) & (u <= 0.952))
            edge_paint = edge_line.astype(np.float32) * (0.80 + fine * 0.05).clip(0.66, 0.90)
            base_r = base_r * (1.0 - edge_paint) + 218.0 * edge_paint
            base_g = base_g * (1.0 - edge_paint) + 216.0 * edge_paint
            base_b = base_b * (1.0 - edge_paint) + 210.0 * edge_paint

            # Crisp warm-white thermoplastic dashed center line (runs along V: matches pack UV!)
            v = yy / H
            dash = (np.abs(u - 0.500) <= 0.015) & (v >= 0.22) & (v <= 0.78)
            paint = dash.astype(np.float32) * (0.95 + grit * 0.025).clip(0.84, 1.0)
            base_r = base_r * (1.0 - paint) + 238.0 * paint
            base_g = base_g * (1.0 - paint) + 236.0 * paint
            base_b = base_b * (1.0 - paint) + 228.0 * paint

        rgb = np.stack([base_r, base_g, base_b], axis=-1).clip(0, 255).astype(np.uint8)
        pil_out = Image.fromarray(rgb, mode="RGB")
        pil_out.save(OUT_SCRATCH / f"swatch_{mname}.png")
        return _png_or_jpeg(pil_out, is_png=False, quality=86)

    if mname == "material":
        # Brushed warm architectural concrete paving slabs (4x4 chamfered 60x60cm tiles at 1024px)
        H, W = 1024, 1024
        rng = np.random.default_rng(204)
        grain = _tileable_fbm(H, W, seed=41, octaves=(8, 16, 32, 64, 128), weights=(0.28, 0.24, 0.20, 0.16, 0.12))
        sand = rng.normal(0.0, 3.0, (H, W)).astype(np.float32)
        specks = (rng.random((H, W)) > 0.965).astype(np.float32) * rng.uniform(-10.0, 12.0, (H, W))
        grid_n = 4
        ts = H // grid_n
        yy, xx = np.mgrid[0:H, 0:W]
        ty = (yy // ts) % grid_n
        tx = (xx // ts) % grid_n
        ly = yy % ts
        lx = xx % ts
        slab_shift = np.array([
            [ 3.5, -2.5,  1.5, -4.0],
            [-3.0,  4.0, -1.5,  2.0],
            [ 1.0, -3.5,  4.5, -2.0],
            [-1.5,  2.5, -3.0,  3.5],
        ], dtype=np.float32)[ty, tx]
        r = 178.0 + slab_shift + grain * 8.5 + sand + specks
        g = 174.0 + slab_shift + grain * 8.2 + sand + specks
        b = 166.0 + slab_shift * 0.9 + grain * 7.8 + sand + specks
        hi = ((lx >= 3) & (lx <= 7)) | ((ly >= 3) & (ly <= 7))
        sh = ((lx >= ts - 8) & (lx <= ts - 4)) | ((ly >= ts - 8) & (ly <= ts - 4))
        grout = (lx < 3) | (lx >= ts - 3) | (ly < 3) | (ly >= ts - 3)
        r = np.where(hi, r + 11.0, np.where(sh, r - 12.0, r))
        g = np.where(hi, g + 11.0, np.where(sh, g - 12.0, g))
        b = np.where(hi, b + 10.0, np.where(sh, b - 11.0, b))
        r = np.where(grout, 114.0 + sand * 0.6, r)
        g = np.where(grout, 111.0 + sand * 0.6, g)
        b = np.where(grout, 105.0 + sand * 0.6, b)
        rgb = np.stack([r, g, b], axis=-1).clip(0, 255).astype(np.uint8)
        pil_out = Image.fromarray(rgb, mode="RGB")
        pil_out.save(OUT_SCRATCH / f"swatch_{mname}.png")
        return _png_or_jpeg(pil_out, is_png=False, quality=86)

    if mname == "bord":
        # Crisp precast granite-concrete kerbstones (256x1024 jointed every 256px along U)
        H, W = 256, 1024
        rng = np.random.default_rng(305)
        grain = _tileable_fbm(H, W, seed=53, octaves=(6, 12, 24, 48), weights=(0.38, 0.30, 0.20, 0.12))
        sand = rng.normal(0.0, 3.4, (H, W)).astype(np.float32)
        yy, xx = np.mgrid[0:H, 0:W]
        v = yy / H
        blk = (xx // 256) % 4
        bshift = np.array([-3.0, 2.5, -1.0, 3.5], dtype=np.float32)[blk]
        profile = 11.0 * np.exp(-((v - 0.14) / 0.12) ** 2) - 26.0 * np.clip((v - 0.68) / 0.32, 0.0, 1.0)
        r = 160.0 + bshift + profile + grain * 8.5 + sand
        g = 157.0 + bshift + profile + grain * 8.2 + sand
        b = 150.0 + bshift + profile + grain * 7.6 + sand
        joint = (xx % 256) < 5
        r = np.where(joint, 92.0 + sand * 0.5, r)
        g = np.where(joint, 90.0 + sand * 0.5, g)
        b = np.where(joint, 85.0 + sand * 0.5, b)
        rgb = np.stack([r, g, b], axis=-1).clip(0, 255).astype(np.uint8)
        pil_out = Image.fromarray(rgb, mode="RGB")
        pil_out.save(OUT_SCRATCH / f"swatch_{mname}.png")
        return _png_or_jpeg(pil_out, is_png=False, quality=86)

    if mname == "grass":
        # Natural olive-emerald grass-blade turf at 1024px calibrated to avatar3_3d_ground_data.js (~66,120,52)
        H, W = 1024, 1024
        rng = np.random.default_rng(409)
        macro = _tileable_fbm(H, W, seed=61, octaves=(4, 8, 16), weights=(0.48, 0.32, 0.20))
        blades = _tileable_fbm(H, W, seed=79, octaves=(32, 64, 128, 256), weights=(0.30, 0.28, 0.24, 0.18))
        micro = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
        dry = np.clip(macro * 0.7 + blades * 0.5 - 0.35, 0.0, 1.0)
        r = 66.0 + macro * 9.0 + blades * 12.0 + micro * 5.2 + dry * 22.0
        g = 120.0 + macro * 13.0 + blades * 15.0 + micro * 6.8 + dry * 6.0
        b = 52.0 + macro * 6.0 + blades * 7.5 + micro * 3.6 + dry * 2.0
        rgb = np.stack([r, g, b], axis=-1).clip(0, 255).astype(np.uint8)
        pil_out = Image.fromarray(rgb, mode="RGB")
        pil_out.save(OUT_SCRATCH / f"swatch_{mname}.png")
        return _png_or_jpeg(pil_out, is_png=False, quality=85)

    if mname == "decal1":
        # Crisp 1024px architectural warm-white thermoplastic crosswalk bars with transparent gaps
        H, W = 1024, 1024
        rng = np.random.default_rng(512)
        wear = _tileable_fbm(H, W, seed=91, octaves=(8, 16, 32, 64), weights=(0.40, 0.30, 0.18, 0.12))
        grit = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        u = xx / W
        v = yy / H
        in_bar = np.zeros((H, W), dtype=bool)
        for bx0 in (0.008, 0.174, 0.340, 0.506, 0.672, 0.838):
            in_bar |= (u >= bx0) & (u <= bx0 + 0.114)
        in_bar &= (v >= 0.02) & (v <= 0.98)
        alpha = np.where(in_bar, np.clip(238.0 + wear * 18.0 + grit * 9.0, 198.0, 255.0), 0.0).astype(np.uint8)
        r = np.clip(238.0 + wear * 6.0 + grit * 3.0, 214, 249).astype(np.uint8)
        g = np.clip(236.0 + wear * 6.0 + grit * 3.0, 212, 247).astype(np.uint8)
        b = np.clip(230.0 + wear * 6.0 + grit * 3.0, 204, 244).astype(np.uint8)
        rgba = np.stack([r, g, b, alpha], axis=-1)
        pil_out = Image.fromarray(rgba, mode="RGBA")
        pil_out.save(OUT_SCRATCH / f"swatch_{mname}.png")
        return _png_or_jpeg(pil_out, is_png=True)

    return None


def encode_pack_img(doc, binary, img_idx, max_dim=512, force_png=False, quality=84):
    im_def = doc["images"][img_idx]
    bv = doc["bufferViews"][im_def["bufferView"]]
    raw = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
    pil = Image.open(io.BytesIO(raw))
    has_alpha = pil.mode in ("RGBA", "LA")
    pil = pil.convert("RGBA" if (force_png or has_alpha) else "RGB")
    if max(pil.size) > max_dim:
        sc = max_dim / max(pil.size)
        pil = pil.resize((max(4, int(round(pil.width * sc))), max(4, int(round(pil.height * sc)))), Image.LANCZOS)
    if img_idx == 4:
        # Brighten & enrich road grass verge green to match vibrant park lawns seamlessly
        arr = np.asarray(pil, dtype=np.float32)
        arr[..., 0] = np.clip(arr[..., 0] * 0.86, 0, 255)
        arr[..., 1] = np.clip(arr[..., 1] * 1.24 + 8.0, 0, 255)
        arr[..., 2] = np.clip(arr[..., 2] * 0.72, 0, 255)
        pil = Image.fromarray(arr.astype(np.uint8), pil.mode)
    buf = io.BytesIO()
    if force_png or has_alpha:
        pil.save(buf, format="PNG", optimize=True)
        return buf.getvalue(), "image/png"
    pil.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue(), "image/jpeg"


class MeshBuilder:
    def __init__(self):
        # material_name -> {pos:[], nrm:[], uv:[], idx:[]}
        self.buckets = {}

    def add_mesh(self, mat_name, pos, nrm, uv, idx):
        b = self.buckets.setdefault(mat_name, {"pos": [], "nrm": [], "uv": [], "idx": [], "off": 0})
        off = b["off"]
        b["pos"].append(np.asarray(pos, dtype=np.float32))
        b["nrm"].append(np.asarray(nrm, dtype=np.float32))
        b["uv"].append(np.asarray(uv, dtype=np.float32))
        b["idx"].append(np.asarray(idx, dtype=np.uint32) + off)
        b["off"] += len(pos)

    def add_quad_xz(self, mat_name, pts4, uv4, y=0.0):
        pos = [[p[0], y, p[1]] for p in pts4]
        nrm = [[0.0, 1.0, 0.0]] * 4
        # Determine winding so normal points +Y
        p0, p1, p2 = pos[0], pos[1], pos[2]
        ny = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
        idx = [0, 1, 2, 0, 2, 3] if ny >= 0 else [0, 2, 1, 0, 3, 2]
        self.add_mesh(mat_name, pos, nrm, uv4, idx)


def sweep_polyline_road(mb: MeshBuilder, pts_xz, total_width=4.4, with_dashed=True, cap_start=False, cap_end=False):
    """
    Sweep a continuous sharp or smoothly curved road with the Russian Road Pack's exact profile:
    - Center asphalt roadway (`Road` if with_dashed else `RoadClear`) with dashed white center line
    - Green grass verge tracks on BOTH sides (`grass`)
    - Beveled concrete curbs (`bord`) + flat concrete footpaths (`material`) on BOTH outer sides!
    Notice Y hierarchy ensures ZERO Z-fighting when zoomed out:
      - Road asphalt: y = 0.000 (placed at ROAD_Y = 0.048 in world!)
      - Green grass & sidewalk top: y = 0.036 (8.8cm total, crisp raised curb step!)
    """
    pts = np.asarray(pts_xz, dtype=np.float64)
    n = len(pts)
    if n < 2:
        return

    # Ratios derived cleanly from Russian road pack (total 4.6m -> asphalt 2.0m, grass 0.70m/side, sidewalk 0.60m/side)
    # Slightly refine for 4.4m residential roads: asphalt 52%, grass 22% (11%/side), sidewalk+curb 26% (13%/side)
    # Compute smooth vertex width (either constant scalar or smooth tuple (w0, w1) taper!)
    w_start, w_end = (total_width[0], total_width[1]) if isinstance(total_width, (tuple, list)) else (total_width, total_width)
    # Compute smooth vertex tangents & mitered normals
    tangents = np.zeros((n, 2), dtype=np.float64)
    normals = np.zeros((n, 2), dtype=np.float64)
    cum_len = np.zeros(n, dtype=np.float64)
    for i in range(n):
        if i > 0:
            cum_len[i] = cum_len[i - 1] + math.hypot(pts[i, 0] - pts[i - 1, 0], pts[i, 1] - pts[i - 1, 1])
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t0 = pts[i] - pts[i - 1]; l0 = math.hypot(t0[0], t0[1]) or 1.0
            t1 = pts[i + 1] - pts[i]; l1 = math.hypot(t1[0], t1[1]) or 1.0
            t = t0 / l0 + t1 / l1
        tl = math.hypot(t[0], t[1]) or 1.0
        tx, tz = t[0] / tl, t[1] / tl
        tangents[i] = [tx, tz]
        # Right normal in XZ
        normals[i] = [-tz, tx]

    total_len = cum_len[-1] or 1.0
    def band_offs(wi):
        hw_i = wi * 0.5
        w_asph_i = wi * 0.255
        w_curb_i = w_asph_i + wi * 0.025
        w_go_i = w_asph_i + wi * 0.150
        return w_asph_i, w_curb_i, w_go_i, hw_i

    # Helper to extrude a strip between lateral offset slots at height y0..y1
    # Note: Pack Road/grass/material textures orient along V (vertical axis), whereas bord (256x64) runs along U!
    def add_band(mat_name, slot0, sign0, slot1, sign1, y0, y1, u_scale=0.35, v0=0.0, v1=1.0, along_v=True):
        pos, nrm, uv, idx = [], [], [], []
        for i in range(n):
            p = pts[i]
            nx, nz = normals[i]
            frac = cum_len[i] / total_len
            wi = w_start * (1.0 - frac) + w_end * frac
            offs = band_offs(wi)
            o0 = sign0 * offs[slot0]
            o1 = sign1 * offs[slot1]
            u = cum_len[i] * u_scale
            pos.append([p[0] + nx * o0, y0, p[1] + nz * o0])
            pos.append([p[0] + nx * o1, y1, p[1] + nz * o1])
            nrm.extend([[0.0, 1.0, 0.0], [0.0, 1.0, 0.0]])
            if along_v:
                uv.extend([[v0, u], [v1, u]])
            else:
                uv.extend([[u, v0], [u, v1]])
        for i in range(n - 1):
            a = i * 2; b = (i + 1) * 2
            pA, pB, pC = pos[a], pos[b], pos[b + 1]
            ny = (pB[2] - pA[2]) * (pC[0] - pA[0]) - (pB[0] - pA[0]) * (pC[2] - pA[2])
            if ny >= 0:
                idx.extend([a, b, b + 1, a, b + 1, a + 1])
            else:
                idx.extend([a, b + 1, b, a, a + 1, b + 1])
        mb.add_mesh(mat_name, pos, nrm, uv, idx)

    # slots: 0=w_asph, 1=w_curb_in/w_grass_in, 2=w_grass_out, 3=w_walk_out
    asph_mat = "Road" if with_dashed else "RoadClear"
    add_band(asph_mat, 0, -1, 0, +1, 0.000, 0.000, u_scale=0.35, v0=0.0, v1=1.0, along_v=True)
    add_band("bord", 1, -1, 0, -1, 0.036, 0.000, u_scale=0.5, v0=0.0, v1=1.0, along_v=False)
    add_band("bord", 0, +1, 1, +1, 0.000, 0.036, u_scale=0.5, v0=0.0, v1=1.0, along_v=False)
    add_band("grass", 2, -1, 1, -1, 0.036, 0.036, u_scale=0.45, v0=0.0, v1=0.30, along_v=True)
    add_band("grass", 1, +1, 2, +1, 0.036, 0.036, u_scale=0.45, v0=0.0, v1=0.30, along_v=True)
    add_band("material", 3, -1, 2, -1, 0.037, 0.037, u_scale=0.45, v0=0.0, v1=0.25, along_v=True)
    add_band("material", 2, +1, 3, +1, 0.037, 0.037, u_scale=0.45, v0=0.0, v1=0.25, along_v=True)

    # Optional clean rounded semicircular end-cap (asphalt -> curb -> grass -> footpath)
    def add_end_cap(center_pt, out_tx, out_tz, wi):
        w_asph, w_curb_in, w_grass_out, w_walk_out = band_offs(wi)
        w_grass_in = w_curb_in
        steps = 12
        # Fan from start angle to end angle covering semicircle pointing in (out_tx, out_tz)
        ang_mid = math.atan2(out_tz, out_tx)
        angs = np.linspace(ang_mid - math.pi / 2, ang_mid + math.pi / 2, steps + 1)
        def add_fan(mat_n, r_in, r_out, y_in, y_out, uv_sc=0.4):
            pos, nrm, uv, idx = [], [], [], []
            for k, a in enumerate(angs):
                ca, sa = math.cos(a), math.sin(a)
                if r_in <= 1e-6:
                    pos.append([center_pt[0], y_in, center_pt[1]])
                    nrm.append([0, 1, 0]); uv.append([0.5, 0.5])
                else:
                    pos.append([center_pt[0] + ca * r_in, y_in, center_pt[1] + sa * r_in])
                    nrm.append([0, 1, 0]); uv.append([(k / steps) * uv_sc * math.pi * r_in, 0.0])
                pos.append([center_pt[0] + ca * r_out, y_out, center_pt[1] + sa * r_out])
                nrm.append([0, 1, 0]); uv.append([(k / steps) * uv_sc * math.pi * r_out, 1.0])
            for k in range(steps):
                a = k * 2; b = (k + 1) * 2
                pA, pB, pC = pos[a], pos[b], pos[b + 1]
                ny = (pB[2] - pA[2]) * (pC[0] - pA[0]) - (pB[0] - pA[0]) * (pC[2] - pA[2])
                if ny >= 0: idx.extend([a, b, b + 1, a, b + 1, a + 1])
                else: idx.extend([a, b + 1, b, a, a + 1, b + 1])
            mb.add_mesh(mat_n, pos, nrm, uv, idx)

        add_fan("RoadClear", 0.0, w_asph, 0.000, 0.000)
        add_fan("bord", w_asph, w_curb_in, 0.000, 0.036)
        add_fan("grass", w_grass_in, w_grass_out, 0.036, 0.036)
        add_fan("material", w_grass_out, w_walk_out, 0.037, 0.037)

    if cap_start:
        add_end_cap(pts[0], -tangents[0, 0], -tangents[0, 1], w_start)
    if cap_end:
        add_end_cap(pts[-1], tangents[-1, 0], tangents[-1, 1], w_end)


def sample_quad_bezier(p0, p1, p2, steps=14):
    ts = np.linspace(0.0, 1.0, steps + 1)
    pts = []
    for t in ts:
        mt = 1.0 - t
        pts.append([
            mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
            mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
        ])
    return pts


def sample_cubic_bezier(p0, p1, p2, p3, steps=18):
    ts = np.linspace(0.0, 1.0, steps + 1)
    pts = []
    for t in ts:
        mt = 1.0 - t
        pts.append([
            (mt**3)*p0[0] + 3*(mt**2)*t*p1[0] + 3*mt*(t**2)*p2[0] + (t**3)*p3[0],
            (mt**3)*p0[1] + 3*(mt**2)*t*p1[1] + 3*mt*(t**2)*p2[1] + (t**3)*p3[1],
        ])
    return pts


def extract_pack_junction(doc, binary, node_idx, target_width=4.4, cx=0.0, cz=0.0, yaw=0.0, z_shift=0.0):
    """Extract an original 4-way or T-junction mesh normalized so arm total width == target_width, with crisp height layering."""
    prims_out = {}  # mat_name -> (pos, nrm, uv, idx)
    by_mat = {}

    def walk(ni, M):
        nd = doc["nodes"][ni]; M2 = M @ node_mat(nd)
        if "mesh" in nd:
            R = M2[:3, :3]
            Nmat = np.linalg.inv(R).T if abs(np.linalg.det(R)) > 1e-12 else R
            for p in doc["meshes"][nd["mesh"]]["primitives"]:
                pts = acc_data(doc, binary, p["attributes"]["POSITION"]).astype(np.float64)
                pw = ((R @ pts.T).T + M2[:3, 3]).astype(np.float32)
                if "NORMAL" in p["attributes"]:
                    nrm = acc_data(doc, binary, p["attributes"]["NORMAL"]).astype(np.float64)
                    nw = (Nmat @ nrm.T).T; nw /= np.maximum(np.linalg.norm(nw, axis=1, keepdims=True), 1e-8)
                else:
                    nw = np.tile([0.0, 1.0, 0.0], (len(pw), 1))
                uv = acc_data(doc, binary, p["attributes"]["TEXCOORD_0"]).astype(np.float32)
                idx = acc_data(doc, binary, p["indices"]).ravel().astype(np.uint32) if "indices" in p else np.arange(len(pw), dtype=np.uint32)
                mname = doc["materials"][p["material"]].get("name", "Road1")
                by_mat.setdefault(mname, []).append((pw, nw.astype(np.float32), uv, idx))
        for c in nd.get("children", []):
            walk(c, M2)

    walk(node_idx, np.eye(4))
    allp = np.vstack([p[0] for pl in by_mat.values() for p in pl])
    mcx = float((allp[:, 0].min() + allp[:, 0].max()) / 2.0)
    mcz = float((allp[:, 2].min() + allp[:, 2].max()) / 2.0)
    min_y = float(allp[:, 1].min())
    span_x = float(np.ptp(allp[:, 0]))
    base_sc = 0.01 if span_x > 50.0 else 1.0
    fit_sc = target_width / 4.6  # scale junction proportionally so 4.6m arms match our 4.4m roads seamlessly!

    cy, sy = math.cos(yaw), math.sin(yaw)
    rotY = np.array([[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]], dtype=np.float64)

    for mname, plist in by_mat.items():
        ps, ns, us, ixs = [], [], [], []; off = 0
        for P, N, U, I in plist:
            P_loc = (P - np.array([mcx, min_y, mcz], dtype=np.float32)) * base_sc
            if z_shift != 0.0:
                P_loc[:, 2] += z_shift
            # Apply uniform XZ fit scale and map Y cleanly to match our swept roads (asphalt 0.000, sidewalk/grass 0.036, decal 0.005)!
            P_loc[:, 0] *= fit_sc
            P_loc[:, 2] *= fit_sc
            if mname in ("Road", "Road1"):
                P_loc[:, 1] = 0.000
            elif mname == "material_8":
                P_loc[:, 1] = 0.002
            elif mname == "decal1":
                P_loc[:, 1] = 0.012
            elif mname == "grass":
                P_loc[:, 1] = 0.036
            elif mname == "material":
                P_loc[:, 1] = 0.037
            elif mname == "bord":
                P_loc[:, 1] = np.clip(P_loc[:, 1] * 0.95, 0.0, 0.038)
            P_w = (rotY @ P_loc.T).T + np.array([cx, 0.0, cz], dtype=np.float64)
            N_w = (rotY @ N.T).T
            ps.append(P_w.astype(np.float32))
            ns.append(N_w.astype(np.float32))
            us.append(U)
            ixs.append(I + off)
            off += len(P)
        out_name = "RoadClear" if mname == "material_8" else ("Road" if mname == "Road1" else mname)
        prims_out[out_name] = (np.concatenate(ps), np.concatenate(ns), np.concatenate(us), np.concatenate(ixs))
    return prims_out


def upgrade_road_textures_only():
    """Replace the 6 embedded road material textures in-place at 1024px while keeping geometry bit-exact."""
    road_glb = REPO / "downloaded_roads.glb"
    doc, binary = load_glb(road_glb)
    img_bvs = {im["bufferView"] for im in doc.get("images", []) if "bufferView" in im}
    out_bin = bytearray()

    def append_chunk(raw_b):
        pad = (-len(out_bin)) % 4
        if pad:
            out_bin.extend(b"\x00" * pad)
        off = len(out_bin)
        out_bin.extend(raw_b)
        return off, len(raw_b)

    for bv_idx, bv in enumerate(doc.get("bufferViews", [])):
        if bv_idx in img_bvs:
            continue
        s_off = bv.get("byteOffset", 0)
        new_off, new_len = append_chunk(binary[s_off:s_off + bv["byteLength"]])
        bv["byteOffset"] = new_off
        bv["byteLength"] = new_len

    img_to_mat = {}
    for mat in doc.get("materials", []):
        ti = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture", {}).get("index")
        if ti is not None:
            si = doc["textures"][ti]["source"]
            img_to_mat[si] = mat.get("name", "")

    upgraded = 0
    for img_idx, im in enumerate(doc.get("images", [])):
        bv = doc["bufferViews"][im["bufferView"]]
        mname = img_to_mat.get(img_idx, "")
        synth = synthesize_road_texture(mname)
        if synth is not None:
            raw_img, mime = synth
            im["mimeType"] = mime
            upgraded += 1
        else:
            s_off = bv.get("byteOffset", 0)
            raw_img = binary[s_off:s_off + bv["byteLength"]]
        new_off, new_len = append_chunk(raw_img)
        bv["byteOffset"] = new_off
        bv["byteLength"] = new_len

    if (-len(out_bin)) % 4:
        out_bin.extend(b"\x00" * ((-len(out_bin)) % 4))
    doc["buffers"][0]["byteLength"] = len(out_bin)
    jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    if (-len(jb)) % 4:
        jb += b" " * ((-len(jb)) % 4)
    glb = (
        struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(out_bin))
        + struct.pack("<II", len(jb), 0x4E4F534A)
        + jb
        + struct.pack("<II", len(out_bin), 0x004E4942)
        + bytes(out_bin)
    )
    road_glb.write_bytes(glb)
    (REPO / "downloaded_roads_data.js").write_text(
        f"// Sharp straight avenues, smooth curved turnings, footpaths & grass verges (1024px PBR)\nwindow.AVATAR3_ROADS_B64 = '{base64.b64encode(glb).decode('ascii')}';\n",
        encoding="utf-8",
    )
    print(f"Upgraded {road_glb.name}: {upgraded} materials -> 1024px PBR, size={len(glb)/1024:.1f} KB")


def main():
    import sys
    if "--textures-only" in sys.argv:
        upgrade_road_textures_only()
        return
    doc, binary = load_glb(ROADS_PACK)
    mb = MeshBuilder()

    VX = {"V0": -73.60, "V1": -57.65, "V2": -41.95, "V3": -25.95, "V4": -10.00, "V5": 5.90, "V6": 23.10, "V7": 41.10}
    HZ = {"H1": -36.25, "H2": 18.45}
    ROAD_W = 4.40
    JSCALE = ROAD_W / 4.60
    JARM = 4.30 * JSCALE  # exact arm reach of scaled Road4Way/RoadTJunction = 4.113m

    # 1. Place crisp 4-Way & T-Junction modules (with sidewalks, grass verges, rounded curbs & crosswalks!)
    # Note: Pack nodes -> 31: 'Plane.006' (Road4Way 8.6x8.6), 92: 'Plane.015' (RoadTJunction 8.6x6.6, bar at -1.0m)
    # Use native target_width=5.1 on Diag T-junction so arm matches the 5.1m Diagonal Entrance Avenue!
    def band_widths(w):
        hw = w * 0.5
        wa = w * 0.255
        wc = wa + w * 0.025
        wg = wa + w * 0.150
        return wa, wc, wg, hw

    def add_corner_trim(mb, edge_pts, out_normals, w0, w1):
        """Extrude curb + grass + concrete sidewalk cleanly along ONE side of a junction corner."""
        m_pts = len(edge_pts)
        cl = [0.0] * m_pts
        for i in range(1, m_pts):
            cl[i] = cl[i - 1] + math.hypot(edge_pts[i][0] - edge_pts[i - 1][0], edge_pts[i][1] - edge_pts[i - 1][1])
        tot = cl[-1] or 1.0
        def strip(mat_name, slot0, slot1, y0, y1, u_sc, v0, v1, along_v):
            pos, nrm, uv, idx = [], [], [], []
            for i in range(m_pts):
                px, pz = edge_pts[i]
                nx, nz = out_normals[i]
                fr = cl[i] / tot
                wi = w0 * (1.0 - fr) + w1 * fr
                offs = band_widths(wi)
                d0, d1 = offs[slot0] - offs[0], offs[slot1] - offs[0]
                u = cl[i] * u_sc
                pos.append([px + nx * d0, y0, pz + nz * d0])
                pos.append([px + nx * d1, y1, pz + nz * d1])
                nrm.extend([[0.0, 1.0, 0.0], [0.0, 1.0, 0.0]])
                uv.extend([[v0, u], [v1, u]] if along_v else [[u, v0], [u, v1]])
            for i in range(m_pts - 1):
                a = i * 2; b = (i + 1) * 2
                pA, pB, pC = pos[a], pos[b], pos[b + 1]
                ny = (pB[2] - pA[2]) * (pC[0] - pA[0]) - (pB[0] - pA[0]) * (pC[2] - pA[2])
                if ny >= 0: idx.extend([a, b, b + 1, a, b + 1, a + 1])
                else: idx.extend([a, b + 1, b, a, a + 1, b + 1])
            mb.add_mesh(mat_name, pos, nrm, uv, idx)
        strip("bord", 0, 1, 0.000, 0.036, 0.5, 0.0, 1.0, False)
        strip("grass", 1, 2, 0.036, 0.036, 0.45, 0.0, 0.30, True)
        strip("material", 2, 3, 0.037, 0.037, 0.45, 0.0, 0.25, True)

    diag_yaw = math.atan2(24.71, 48.0)  # Exact diagonal road slope z = 18.01 - 0.5148*(x - 44.0)
    DIAG_W = 5.15
    STUB_W = 4.05                       # Exact perpendicular road gap width between Plot 1 and Park-1
    DIAG_CX, DIAG_CZ = 72.10, 3.54      # Exact T-junction center aligned to Plot 1 / Park-1 divider centerline!
    junction_specs = [
        (31, VX["V1"], HZ["H1"], 0.0, 0.0, ROAD_W),
        (31, VX["V2"], HZ["H1"], 0.0, 0.0, ROAD_W),
        (31, VX["V2"], HZ["H2"], 0.0, 0.0, ROAD_W),
        (31, VX["V3"], HZ["H2"], 0.0, 0.0, ROAD_W),
        (31, VX["V4"], HZ["H2"], 0.0, 0.0, ROAD_W),
        (31, VX["V5"], HZ["H2"], 0.0, 0.0, ROAD_W),
        (31, VX["V6"], HZ["H2"], 0.0, 0.0, ROAD_W),
        # V7 x H2 and Diag T-junction (Plot 1 / Park-1) use exact custom openings below!
        # T-junctions (z_shift=+1.0 aligns horizontal bar to z=0, stem points +Z):
        (92, VX["V0"], HZ["H1"], math.pi, 1.0, ROAD_W),       # bar E-W on H1, stem North V0 (Park-4)
        (92, VX["V1"], HZ["H2"], math.pi / 2, 1.0, ROAD_W),   # bar N-S on V1, stem East H2
    ]
    for node_idx, cx, cz, yaw, zsh, jw in junction_specs:
        prims = extract_pack_junction(doc, binary, node_idx, target_width=jw, cx=cx, cz=cz, yaw=yaw, z_shift=zsh)
        for mn, (P, N, U, I) in prims.items():
            mb.add_mesh(mn, P, N, U, I)

    DIAG_JARM = 4.30 * (DIAG_W / 4.60)
    ux_d, uz_d = math.cos(diag_yaw), -math.sin(diag_yaw)
    sx_d, sz_d = math.sin(diag_yaw), math.cos(diag_yaw)

    # Custom Diagonal T-junction at (72.10, 3.54): keep W + E diagonal bar from Node 92 intact (clipping stem > 2.3m),
    # then connect seamlessly to the exact 4.05m-wide divider stem straight between Plot 1 and Park-1!
    prims_dt = extract_pack_junction(doc, binary, 92, target_width=DIAG_W, cx=DIAG_CX, cz=DIAG_CZ, yaw=diag_yaw, z_shift=1.0)
    for mn, (P, N, U, I) in prims_dt.items():
        tris = I.reshape(-1, 3)
        cent_x = P[tris, 0].mean(axis=1) - DIAG_CX
        cent_z = P[tris, 2].mean(axis=1) - DIAG_CZ
        along_stem = cent_x * sx_d + cent_z * sz_d
        # Keep the diagonal bar & crosswalks; drop ONLY the wide 5.15m outer stem (> 2.25m SE from diag centerline)
        keep = along_stem <= (2.35 if mn in ("bord", "grass", "material", "Road", "decal1") else 2.55)
        kept_tris = tris[keep].ravel()
        if len(kept_tris):
            mb.add_mesh(mn, P, N, U, kept_tris)

    # Custom SE transition from wide Diagonal south mouth (DIAG_W=5.15) into 4.05m divider stem (Plot 1 / Park-1)
    _, _, _, hw_dg = band_widths(DIAG_W)
    wa_dg_s, _, _, _ = band_widths(DIAG_W)
    wa_st, _, _, _ = band_widths(STUB_W)
    mouth_d0 = 2.45
    stem_d1 = 4.95
    m_ctr = (DIAG_CX + sx_d * mouth_d0, DIAG_CZ + sz_d * mouth_d0)
    s_ctr = (DIAG_CX + sx_d * stem_d1, DIAG_CZ + sz_d * stem_d1)
    mb.add_quad_xz(
        "RoadClear",
        [
            (m_ctr[0] - ux_d * (wa_dg_s + 0.15), m_ctr[1] - uz_d * (wa_dg_s + 0.15)),
            (m_ctr[0] + ux_d * (wa_dg_s + 0.15), m_ctr[1] + uz_d * (wa_dg_s + 0.15)),
            (s_ctr[0] + ux_d * wa_st, s_ctr[1] + uz_d * wa_st),
            (s_ctr[0] - ux_d * wa_st, s_ctr[1] - uz_d * wa_st),
        ],
        [(0,0),(1,0),(1,1),(0,1)], y=0.002,
    )
    # West corner trim (Plot 1 north-east edge): Diagonal South curb -> Plot 1 divider west curb
    dg_w_pts = sample_quad_bezier(
        (DIAG_CX - ux_d * DIAG_JARM * 0.72 + sx_d * wa_dg_s, DIAG_CZ - uz_d * DIAG_JARM * 0.72 + sz_d * wa_dg_s),
        (DIAG_CX - ux_d * wa_st * 1.15 + sx_d * wa_dg_s, DIAG_CZ - uz_d * wa_st * 1.15 + sz_d * wa_dg_s),
        (s_ctr[0] - ux_d * wa_st, s_ctr[1] - uz_d * wa_st),
        steps=8,
    )
    dg_w_nrms = []
    for i in range(len(dg_w_pts)):
        t = i / (len(dg_w_pts) - 1)
        nx = (1.0 - t) * sx_d + t * (-ux_d)
        nz = (1.0 - t) * sz_d + t * (-uz_d)
        nl = math.hypot(nx, nz) or 1.0
        dg_w_nrms.append((nx / nl, nz / nl))
    add_corner_trim(mb, dg_w_pts, dg_w_nrms, DIAG_W, STUB_W)

    # East corner trim (Park-1 north-west edge): Plot 1 divider east curb -> Diagonal South curb
    dg_e_pts = sample_quad_bezier(
        (s_ctr[0] + ux_d * wa_st, s_ctr[1] + uz_d * wa_st),
        (DIAG_CX + ux_d * wa_st * 1.15 + sx_d * wa_dg_s, DIAG_CZ + uz_d * wa_st * 1.15 + sz_d * wa_dg_s),
        (DIAG_CX + ux_d * DIAG_JARM * 0.72 + sx_d * wa_dg_s, DIAG_CZ + uz_d * DIAG_JARM * 0.72 + sz_d * wa_dg_s),
        steps=8,
    )
    dg_e_nrms = []
    for i in range(len(dg_e_pts)):
        t = i / (len(dg_e_pts) - 1)
        nx = (1.0 - t) * ux_d + t * sx_d
        nz = (1.0 - t) * uz_d + t * sz_d
        nl = math.hypot(nx, nz) or 1.0
        dg_e_nrms.append((nx / nl, nz / nl))
    add_corner_trim(mb, dg_e_pts, dg_e_nrms, STUB_W, DIAG_W)

    # Custom V7 x H2 x Straight-Diagonal 4-way junction at (41.10, 18.45):
    # - Keep West, North, and South arms from Road4Way (Node 31) intact (clipping only its horizontal East stub x > 41.35)
    # - Connect seamlessly to the 100% RAZOR-STRAIGHT Diagonal Avenue from x=45.6..74.0+ past Plot 6..1!
    v7_cx, h2_cz = VX["V7"], HZ["H2"]
    prims_v7 = extract_pack_junction(doc, binary, 31, target_width=ROAD_W, cx=v7_cx, cz=h2_cz, yaw=0.0, z_shift=0.0)
    for mn, (P, N, U, I) in prims_v7.items():
        tris = I.reshape(-1, 3)
        cent_x = P[tris, 0].mean(axis=1)
        cent_z = P[tris, 2].mean(axis=1)
        # Keep everything on West/North/South side (`x <= v7_cx + 1.05`) PLUS far-corner West curbs; drop ONLY East arm!
        keep = cent_x <= (v7_cx + (1.05 if mn in ("bord", "grass", "material", "Road", "decal1") else 1.25))
        # Also keep N & S vertical RoadClear/Road arms cleanly up to x = v7_cx + w_asph
        kept_tris = tris[keep].ravel()
        if len(kept_tris):
            mb.add_mesh(mn, P, N, U, kept_tris)

    wa_v7, _, _, _ = band_widths(ROAD_W)
    wa_dg, _, _, _ = band_widths(DIAG_W)
    def diag_pt(x_val): return (x_val, 18.01 - 0.5148 * (x_val - 44.0))
    dg_entry = diag_pt(45.5)  # start of straight Diagonal swept road right outside junction mouth

    # Fill junction center asphalt cleanly up to straight Diagonal mouth!
    p_nw = (v7_cx + wa_v7, h2_cz - JARM)
    p_ne = (dg_entry[0] - sx_d * wa_dg, dg_entry[1] - sz_d * wa_dg)
    p_se = (dg_entry[0] + sx_d * wa_dg, dg_entry[1] + sz_d * wa_dg)
    p_sw = (v7_cx + wa_v7, h2_cz + JARM)
    p_cw_n = (v7_cx, h2_cz - JARM)
    p_cw_s = (v7_cx, h2_cz + JARM)
    mb.add_quad_xz("RoadClear", [p_cw_n, p_nw, p_ne, (v7_cx + 0.5, h2_cz)], [(0,0),(1,0),(1,1),(0,1)], y=0.002)
    mb.add_quad_xz("RoadClear", [(v7_cx + 0.5, h2_cz), p_ne, p_se, p_sw], [(0,0),(1,0),(1,1),(0,1)], y=0.002)
    mb.add_quad_xz("RoadClear", [p_cw_n, (v7_cx + 0.5, h2_cz), p_sw, p_cw_s], [(0,0),(1,0),(1,1),(0,1)], y=0.002)

    # Smooth inner corner trims (curb + grass + footpath) connecting V7 East edge seamlessly onto straight Diagonal curbs!
    # NE corner (Plot 67 SE): V7 North arm east curb -> Diagonal north curb
    ne_pts = sample_quad_bezier(p_nw, (v7_cx + wa_v7, h2_cz - 1.9), p_ne, steps=8)
    ne_nrms = []
    for i in range(len(ne_pts)):
        t = i / (len(ne_pts) - 1)
        nx = (1.0 - t) * 1.0 + t * (-sx_d)
        nz = (1.0 - t) * 0.0 + t * (-sz_d)
        nl = math.hypot(nx, nz) or 1.0
        ne_nrms.append((nx / nl, nz / nl))
    add_corner_trim(mb, ne_pts, ne_nrms, ROAD_W, DIAG_W)

    # SE corner (Plot 6 NW): Diagonal south curb -> V7 South arm east curb
    se_pts = sample_quad_bezier(p_se, (v7_cx + wa_v7, h2_cz + 2.4), p_sw, steps=8)
    se_nrms = []
    for i in range(len(se_pts)):
        t = i / (len(se_pts) - 1)
        nx = (1.0 - t) * sx_d + t * 1.0
        nz = (1.0 - t) * sz_d + t * 0.0
        nl = math.hypot(nx, nz) or 1.0
        se_nrms.append((nx / nl, nz / nl))
    add_corner_trim(mb, se_pts, se_nrms, DIAG_W, ROAD_W)

    # 2. Sweep continuous RAZOR-SHARP Straight Avenues (1 piece each -> ZERO tile seams or zoom-out cracks!)
    straights = [
        # V0 (Park-4 corridor): capped north -> T-junction H1
        ([(VX["V0"], -56.6), (VX["V0"], HZ["H1"] - JARM)], True, False),
        # V1: North cap to H1, H1 to H2, short capped Park-2 end south of H2
        ([(VX["V1"], -56.6), (VX["V1"], HZ["H1"] - JARM)], True, False),
        ([(VX["V1"], HZ["H1"] + JARM), (VX["V1"], HZ["H2"] - JARM)], False, False),
        ([(VX["V1"], HZ["H2"] + JARM), (VX["V1"] + 0.3, 23.0)], False, True),
        # V2: North cap to H1, H1 to H2, H2 to South cap
        ([(VX["V2"], -56.6), (VX["V2"], HZ["H1"] - JARM)], True, False),
        ([(VX["V2"], HZ["H1"] + JARM), (VX["V2"], HZ["H2"] - JARM)], False, False),
        ([(VX["V2"], HZ["H2"] + JARM), (VX["V2"], 44.8)], False, True),
        # V3: H1 curve end -> H2 -> South cap
        ([(VX["V3"], -31.8), (VX["V3"], HZ["H2"] - JARM)], False, False),
        ([(VX["V3"], HZ["H2"] + JARM), (VX["V3"], 53.0)], False, True),
        # V4..V7 N-S avenues cleanly capped inside borders
        ([(VX["V4"], -29.8), (VX["V4"], HZ["H2"] - JARM)], True, False),
        ([(VX["V4"], HZ["H2"] + JARM), (VX["V4"], 56.2)], False, True),
        ([(VX["V5"], -29.8), (VX["V5"], HZ["H2"] - JARM)], True, False),
        ([(VX["V5"], HZ["H2"] + JARM), (VX["V5"], 54.6)], False, True),
        ([(VX["V6"], -29.8), (VX["V6"], HZ["H2"] - JARM)], True, False),
        ([(VX["V6"], HZ["H2"] + JARM), (VX["V6"], 50.0)], False, True),
        ([(VX["V7"], -30.0), (VX["V7"], HZ["H2"] - JARM)], True, False),
        ([(VX["V7"], HZ["H2"] + JARM), (VX["V7"], 45.2)], False, True),
        # H1 segments: West Park-3/4 gate cap -> V0 -> V1 -> V2 -> H1->V3 curve-start
        ([(-79.2, HZ["H1"]), (VX["V0"] - JARM, HZ["H1"])], True, False),
        ([(VX["V0"] + JARM, HZ["H1"]), (VX["V1"] - JARM, HZ["H1"])], False, False),
        ([(VX["V1"] + JARM, HZ["H1"]), (VX["V2"] - JARM, HZ["H1"])], False, False),
        ([(VX["V2"] + JARM, HZ["H1"]), (-30.4, HZ["H1"])], False, False),
        # H2 East-West Spine connecting V1..V2..V3..V4..V5..V6..V7
        ([(VX["V1"] + JARM, HZ["H2"]), (VX["V2"] - JARM, HZ["H2"])], False, False),
        ([(VX["V2"] + JARM, HZ["H2"]), (VX["V3"] - JARM, HZ["H2"])], False, False),
        ([(VX["V3"] + JARM, HZ["H2"]), (VX["V4"] - JARM, HZ["H2"])], False, False),
        ([(VX["V4"] + JARM, HZ["H2"]), (VX["V5"] - JARM, HZ["H2"])], False, False),
        ([(VX["V5"] + JARM, HZ["H2"]), (VX["V6"] - JARM, HZ["H2"])], False, False),
        ([(VX["V6"] + JARM, HZ["H2"]), (VX["V7"] - JARM, HZ["H2"])], False, False),
    ]
    for pts, cs, ce in straights:
        sweep_polyline_road(mb, pts, total_width=ROAD_W, with_dashed=True, cap_start=cs, cap_end=ce)

    # 3. SMOOTH CURVED TURNINGS (zero overlapping grass/footpath across intersections!)
    # Curve A: Upper-mid H1 smoothly curving South into V3 (-25.95, -31.8) beside Plot 156/137!
    curve_h1_v3 = sample_quad_bezier((-30.4, HZ["H1"]), (VX["V3"], HZ["H1"]), (VX["V3"], -31.8), steps=14)
    sweep_polyline_road(mb, curve_h1_v3, total_width=ROAD_W, with_dashed=True, cap_start=False, cap_end=False)

    # Straight Diagonal Entrance Avenue: RAZOR-STRAIGHT past Plot 6, 5, 4, 3, 2, 1 cleanly into Diag T-junction!
    diag_t_west = (DIAG_CX - ux_d * DIAG_JARM, DIAG_CZ - uz_d * DIAG_JARM)
    sweep_polyline_road(mb, [dg_entry, diag_t_west], total_width=DIAG_W, with_dashed=True, cap_start=False, cap_end=False)

    # Diagonal Entrance Avenue East of T-junction up to East Entrance Gate!
    diag_t_east = (DIAG_CX + ux_d * DIAG_JARM, DIAG_CZ + uz_d * DIAG_JARM)
    sweep_polyline_road(mb, [diag_t_east, (92.0, 18.01 - 0.5148 * (92.0 - 44.0))], total_width=DIAG_W, with_dashed=True, cap_start=False, cap_end=True)

    # Plot 1 / Park-1 divider stem extending straight SE right down the 4.05m gap between Plot 1 and Park-1!
    stub_start = s_ctr
    stub_end = (DIAG_CX + sx_d * 11.4, DIAG_CZ + sz_d * 11.4)  # ~(77.32, 13.68) just above outer boundary hedge
    sweep_polyline_road(mb, [stub_start, stub_end], total_width=STUB_W, with_dashed=False, cap_start=False, cap_end=True)

    # 4. Build downloaded_roads.glb & downloaded_roads_data.js
    # Note pack image indices -> Road: 0, bord: 2, grass: 4, material: 6, decal1: 12, RoadClear (material_8): 13
    img_map_spec = {
        "Road": (0, False),
        "RoadClear": (13, False),
        "bord": (2, False),
        "grass": (4, False),
        "material": (6, False),
        "decal1": (12, True),
    }

    bin_chunks = bytearray(); buffer_views = []; accessors = []
    images = []; textures = []; materials = []; prims = []

    def append_bytes(raw_b, tgt=None):
        pad = (-len(bin_chunks)) % 4
        if pad: bin_chunks.extend(b"\x00" * pad)
        off = len(bin_chunks); bin_chunks.extend(raw_b)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw_b)}
        if tgt: bv["target"] = tgt
        idx = len(buffer_views); buffer_views.append(bv)
        return idx

    def add_acc(a, t, c, tgt, mm=False):
        bvi = append_bytes(a.tobytes(), tgt)
        acc = {"bufferView": bvi, "componentType": c, "count": int(len(a)), "type": t}
        if mm: acc["min"] = [float(x) for x in a.min(0)]; acc["max"] = [float(x) for x in a.max(0)]
        idx = len(accessors); accessors.append(acc); return idx

    rough_spec = {
        "Road": 0.74,
        "RoadClear": 0.74,
        "material": 0.86,
        "bord": 0.86,
        "grass": 0.95,
        "decal1": 0.80,
    }
    for mname, b in mb.buckets.items():
        if not b["pos"]:
            continue
        synth = synthesize_road_texture(mname)
        if synth is not None:
            img_bytes, mime = synth
        else:
            pack_idx, is_png = img_map_spec.get(mname, (13, False))
            img_bytes, mime = encode_pack_img(doc, binary, pack_idx, max_dim=512, force_png=is_png, quality=85)
        tex_i = len(textures)
        textures.append({"sampler": 0, "source": len(images)})
        images.append({"bufferView": append_bytes(img_bytes), "mimeType": mime})

        mat_i = len(materials)
        mat_def = {
            "name": mname,
            "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                "baseColorTexture": {"index": tex_i},
                "metallicFactor": 0.0,
                "roughnessFactor": rough_spec.get(mname, 0.86),
            },
        }
        if mname == "decal1":
            mat_def["alphaMode"] = "MASK"
            mat_def["alphaCutoff"] = 0.25
        materials.append(mat_def)

        P = np.concatenate(b["pos"], axis=0).astype(np.float32)
        N = np.concatenate(b["nrm"], axis=0).astype(np.float32)
        U = np.concatenate(b["uv"], axis=0).astype(np.float32)
        use_u32 = len(P) >= 65535
        I = np.concatenate(b["idx"], axis=0).astype(np.uint32 if use_u32 else np.uint16)
        prims.append({
            "attributes": {
                "POSITION": add_acc(P, "VEC3", 5126, 34962, True),
                "NORMAL": add_acc(N, "VEC3", 5126, 34962),
                "TEXCOORD_0": add_acc(U, "VEC2", 5126, 34962),
            },
            "indices": add_acc(I, "SCALAR", 5125 if use_u32 else 5123, 34963),
            "material": mat_i,
        })
        print(f"  Primitive {mname:10s}: verts={len(P):5d}, tris={len(I)//3:5d}")

    if (-len(bin_chunks)) % 4:
        bin_chunks.extend(b"\x00" * ((-len(bin_chunks)) % 4))
    gltf = {
        "asset": {"version": "2.0", "generator": "Avatar3SharpCurvedRoads"},
        "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "Avatar3Roads", "mesh": 0}],
        "meshes": [{"name": "Avatar3Roads", "primitives": prims}],
        "materials": materials,
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": images, "textures": textures,
        "accessors": accessors, "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    if (-len(jb)) % 4:
        jb += b" " * ((-len(jb)) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunks)) + struct.pack("<II", len(jb), 0x4E4F534A) + jb + struct.pack("<II", len(bin_chunks), 0x004E4942) + bytes(bin_chunks)
    (REPO / "downloaded_roads.glb").write_bytes(glb)
    (REPO / "downloaded_roads_data.js").write_text(
        f"// Sharp straight avenues, smooth curved turnings, footpaths & grass verges\nwindow.AVATAR3_ROADS_B64 = '{base64.b64encode(glb).decode('ascii')}';\n",
        encoding="utf-8",
    )
    print(f"Wrote downloaded_roads.glb ({len(glb)/1024:.1f} KB) & downloaded_roads_data.js")

    # 5. Raster top-down verification preview directly over avatar3_texture_data.js!
    import re
    tex_js = (REPO / "avatar3_texture_data.js").read_text(encoding="utf-8")
    raw_webp = base64.b64decode(re.search(r"base64,([A-Za-z0-9+/=]+)", tex_js).group(1))
    pil_bg = Image.open(io.BytesIO(raw_webp)).convert("RGB")
    W, H = pil_bg.size
    draw = ImageDraw.Draw(pil_bg, "RGBA")
    def w2p(x, z): return ((x / LAYOUT_W + 0.5) * (W - 1), (z / LAYOUT_H + 0.5) * (H - 1))

    mat_preview_cols = {
        "material": (205, 203, 198, 225),
        "grass": (82, 138, 52, 230),
        "bord": (165, 165, 160, 235),
        "RoadClear": (62, 64, 68, 235),
        "Road": (52, 54, 58, 235),
        "decal1": (240, 220, 90, 220),
    }
    for mname in ("material", "grass", "bord", "RoadClear", "Road", "decal1"):
        if mname not in mb.buckets: continue
        b = mb.buckets[mname]
        P = np.concatenate(b["pos"], axis=0)
        I = np.concatenate(b["idx"], axis=0).reshape(-1, 3)
        col = mat_preview_cols[mname]
        for tri in I:
            pts_tri = [w2p(P[k, 0], P[k, 2]) for k in tri]
            draw.polygon(pts_tri, fill=col)

    pil_bg.resize((1500, 844), Image.LANCZOS).save(OUT_SCRATCH / "sharp_roads_overview.png")
    grid = Image.new("RGB", (1400, 900))
    for i, box in enumerate([(200, 40, 820, 520), (360, 350, 960, 920), (520, 820, 1120, 1340), (1680, 540, 2320, 1080)]):
        grid.paste(pil_bg.crop(box).resize((680, 430), Image.LANCZOS), ((i % 2) * 700 + 10, (i // 2) * 450 + 10))
    grid.save(OUT_SCRATCH / "sharp_roads_zooms.png")
    print("Saved sharp_roads_overview.png & sharp_roads_zooms.png")


if __name__ == "__main__":
    main()
