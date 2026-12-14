import base64
import io
import json
import math
import re
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(r"C:\aspirohith\avatar3sep")
DIVIDER_GLB = Path(r"C:\Users\varsh\Downloads\concrete_road_divider__game-ready__pbr__4k.glb")
OUT_SCRATCH = Path(r"C:\Users\varsh\.gemini\antigravity\brain\cc594b11-554f-4ca4-84e0-cf237b6b702e\scratch")
LAYOUT_W, LAYOUT_H = 250.0, 140.6

TARGET_W, TARGET_H, TARGET_L = 0.24, 0.34, 1.05
PITCH = 1.70  # 1.05m divider + 0.65m uniform gap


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


def build_optimized_divider_glb():
    doc, binary = load_glb(DIVIDER_GLB)
    pos_list, nrm_list, uv_list, idx_list = [], [], [], []
    off = 0

    def walk(ni, M):
        nonlocal off
        nd = doc["nodes"][ni]; M2 = M @ node_mat(nd)
        if "mesh" in nd:
            R = M2[:3, :3]
            Nmat = np.linalg.inv(R).T if abs(np.linalg.det(R)) > 1e-12 else R
            for p in doc["meshes"][nd["mesh"]]["primitives"]:
                pts = acc_data(doc, binary, p["attributes"]["POSITION"]).astype(np.float64)
                pw = (R @ pts.T).T + M2[:3, 3]
                if "NORMAL" in p["attributes"]:
                    nw = (Nmat @ acc_data(doc, binary, p["attributes"]["NORMAL"]).astype(np.float64).T).T
                    nw /= np.maximum(np.linalg.norm(nw, axis=1, keepdims=True), 1e-8)
                else:
                    nw = np.tile([0.0, 1.0, 0.0], (len(pw), 1))
                uv = acc_data(doc, binary, p["attributes"]["TEXCOORD_0"]).astype(np.float32)
                ix = acc_data(doc, binary, p["indices"]).ravel().astype(np.uint16) if "indices" in p else np.arange(len(pw), dtype=np.uint16)
                pos_list.append(pw); nrm_list.append(nw); uv_list.append(uv); idx_list.append(ix + off)
                off += len(pw)
        for c in nd.get("children", []): walk(c, M2)

    for r in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        walk(r, np.eye(4))

    P = np.vstack(pos_list)
    N = np.vstack(nrm_list).astype(np.float32)
    U = np.vstack(uv_list).astype(np.float32)
    I = np.concatenate(idx_list).astype(np.uint16)

    # Center XZ at 0, ground Y at 0, scale cleanly to TARGET_W x TARGET_H x TARGET_L (length along Z)
    pmin, pmax = P.min(0), P.max(0)
    span = pmax - pmin
    P[:, 0] = (P[:, 0] - 0.5 * (pmin[0] + pmax[0])) * (TARGET_W / span[0])
    P[:, 1] = (P[:, 1] - pmin[1]) * (TARGET_H / span[1])
    P[:, 2] = (P[:, 2] - 0.5 * (pmin[2] + pmax[2])) * (TARGET_L / span[2])
    P = P.astype(np.float32)

    # Optimize baseColor texture -> 512x512 JPEG
    bv0 = doc["bufferViews"][doc["images"][0]["bufferView"]]
    raw_im = binary[bv0.get("byteOffset", 0):bv0.get("byteOffset", 0) + bv0["byteLength"]]
    pil = Image.open(io.BytesIO(raw_im)).convert("RGB").resize((512, 512), Image.LANCZOS)
    arr = np.clip(np.asarray(pil, dtype=np.float32) * 1.08 + 8.0, 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="JPEG", quality=84, optimize=True)
    img_bytes = buf.getvalue()

    bin_chunks = bytearray(); buffer_views = []; accessors = []
    def append_bytes(raw_b, tgt=None):
        pad = (-len(bin_chunks)) % 4
        if pad: bin_chunks.extend(b"\x00" * pad)
        bo = len(bin_chunks); bin_chunks.extend(raw_b)
        bv = {"buffer": 0, "byteOffset": bo, "byteLength": len(raw_b)}
        if tgt: bv["target"] = tgt
        idx = len(buffer_views); buffer_views.append(bv)
        return idx

    def add_acc(a, t, c, tgt, mm=False):
        bvi = append_bytes(a.tobytes(), tgt)
        acc = {"bufferView": bvi, "componentType": c, "count": int(len(a)), "type": t}
        if mm: acc["min"] = [float(x) for x in a.min(0)]; acc["max"] = [float(x) for x in a.max(0)]
        idx = len(accessors); accessors.append(acc); return idx

    img_bv = append_bytes(img_bytes)
    p_acc = add_acc(P, "VEC3", 5126, 34962, True)
    n_acc = add_acc(N, "VEC3", 5126, 34962)
    u_acc = add_acc(U, "VEC2", 5126, 34962)
    i_acc = add_acc(I, "SCALAR", 5123, 34963)
    if (-len(bin_chunks)) % 4: bin_chunks.extend(b"\x00" * ((-len(bin_chunks)) % 4))

    gltf = {
        "asset": {"version": "2.0", "generator": "Avatar3RoadDivider"},
        "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "ConcreteDivider", "mesh": 0}],
        "meshes": [{"name": "ConcreteDivider", "primitives": [{"attributes": {"POSITION": p_acc, "NORMAL": n_acc, "TEXCOORD_0": u_acc}, "indices": i_acc, "material": 0}]}],
        "materials": [{"name": "ConcreteDividerMat", "pbrMetallicRoughness": {"baseColorFactor": [0.96, 0.96, 0.96, 1.0], "baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 0.86}}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": img_bv, "mimeType": "image/jpeg"}],
        "textures": [{"sampler": 0, "source": 0}],
        "accessors": accessors, "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    if (-len(jb)) % 4: jb += b" " * ((-len(jb)) % 4)
    return struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunks)) + struct.pack("<II", len(jb), 0x4E4F534A) + jb + struct.pack("<II", len(bin_chunks), 0x004E4942) + bytes(bin_chunks)


def sample_quad_bezier(p0, p1, p2, steps=64):
    ts = np.linspace(0.0, 1.0, steps + 1)
    return [[(1 - t)**2 * p0[0] + 2*(1 - t)*t * p1[0] + t**2 * p2[0],
             (1 - t)**2 * p0[1] + 2*(1 - t)*t * p1[1] + t**2 * p2[1]] for t in ts]


def place_evenly_on_polyline(pts, clear0, clear1):
    """Return list of [x, z, yaw] evenly centered along polyline arc length with exact uniform spacing PITCH."""
    P = np.asarray(pts, dtype=np.float64)
    seg = np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1]))
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    total = cum[-1]
    usable = total - clear0 - clear1
    if usable < TARGET_L + 0.15:
        return []
    n = int(math.floor((usable - TARGET_L) / PITCH)) + 1
    if n <= 0:
        return []
    mid = 0.5 * (clear0 + (total - clear1))
    span = (n - 1) * PITCH
    s_vals = [mid - 0.5 * span + k * PITCH for k in range(n)]
    out = []
    eps = 0.08
    for s in s_vals:
        x = float(np.interp(s, cum, P[:, 0]))
        z = float(np.interp(s, cum, P[:, 1]))
        sA = max(0.0, s - eps); sB = min(total, s + eps)
        dx = float(np.interp(sB, cum, P[:, 0]) - np.interp(sA, cum, P[:, 0]))
        dz = float(np.interp(sB, cum, P[:, 1]) - np.interp(sA, cum, P[:, 1]))
        yaw = math.atan2(dx, dz)  # Local +Z points along (dx, dz)
        out.append([round(x, 3), round(z, 3), round(yaw, 4)])
    return out


def compute_placements():
    VX = {"V0": -73.60, "V1": -57.65, "V2": -41.95, "V3": -25.95, "V4": -10.00, "V5": 5.90, "V6": 23.10, "V7": 41.10}
    HZ = {"H1": -36.25, "H2": 18.45}
    JARM = 4.30 * (4.40 / 4.60)
    diag_yaw = math.atan2(24.71, 48.0)
    DIAG_W = 5.15
    DIAG_CX, DIAG_CZ = 72.10, 3.54
    DIAG_JARM = 4.30 * (DIAG_W / 4.60)
    ux_d, uz_d = math.cos(diag_yaw), -math.sin(diag_yaw)
    sx_d, sz_d = math.sin(diag_yaw), math.cos(diag_yaw)

    CJ = 0.58   # Clear margin outside 4-way/T junction crosswalk
    CC = 0.72   # Clear margin before dead-end rounded cap

    all_p = []
    # 1. N-S avenues V0..V7
    segments = [
        ([(VX["V0"], -56.6), (VX["V0"], HZ["H1"] - JARM)], CC, CJ),
        ([(VX["V1"], -56.6), (VX["V1"], HZ["H1"] - JARM)], CC, CJ),
        ([(VX["V1"], HZ["H1"] + JARM), (VX["V1"], HZ["H2"] - JARM)], CJ, CJ),
        ([(VX["V2"], -56.6), (VX["V2"], HZ["H1"] - JARM)], CC, CJ),
        ([(VX["V2"], HZ["H1"] + JARM), (VX["V2"], HZ["H2"] - JARM)], CJ, CJ),
        ([(VX["V2"], HZ["H2"] + JARM), (VX["V2"], 44.8)], CJ, CC),
        ([(VX["V3"], -31.8), (VX["V3"], HZ["H2"] - JARM)], 0.0, CJ),  # Curve A joins seamlessly at -31.8 below
        ([(VX["V3"], HZ["H2"] + JARM), (VX["V3"], 53.0)], CJ, CC),
        ([(VX["V4"], -29.8), (VX["V4"], HZ["H2"] - JARM)], CC, CJ),
        ([(VX["V4"], HZ["H2"] + JARM), (VX["V4"], 56.2)], CJ, CC),
        ([(VX["V5"], -29.8), (VX["V5"], HZ["H2"] - JARM)], CC, CJ),
        ([(VX["V5"], HZ["H2"] + JARM), (VX["V5"], 54.6)], CJ, CC),
        ([(VX["V6"], -29.8), (VX["V6"], HZ["H2"] - JARM)], CC, CJ),
        ([(VX["V6"], HZ["H2"] + JARM), (VX["V6"], 50.0)], CJ, CC),
        ([(VX["V7"], -30.0), (VX["V7"], HZ["H2"] - JARM)], CC, CJ),
        ([(VX["V7"], HZ["H2"] + JARM), (VX["V7"], 45.2)], CJ, CC),
        # 2. H1 segments (V0..V1, V1..V2; V2 -> Curve A -> V3 handled smoothly below!)
        ([(VX["V0"] + JARM, HZ["H1"]), (VX["V1"] - JARM, HZ["H1"])], CJ, CJ),
        ([(VX["V1"] + JARM, HZ["H1"]), (VX["V2"] - JARM, HZ["H1"])], CJ, CJ),
        # 3. H2 E-W Spine (V1..V7)
        ([(VX["V1"] + JARM, HZ["H2"]), (VX["V2"] - JARM, HZ["H2"])], CJ, CJ),
        ([(VX["V2"] + JARM, HZ["H2"]), (VX["V3"] - JARM, HZ["H2"])], CJ, CJ),
        ([(VX["V3"] + JARM, HZ["H2"]), (VX["V4"] - JARM, HZ["H2"])], CJ, CJ),
        ([(VX["V4"] + JARM, HZ["H2"]), (VX["V5"] - JARM, HZ["H2"])], CJ, CJ),
        ([(VX["V5"] + JARM, HZ["H2"]), (VX["V6"] - JARM, HZ["H2"])], CJ, CJ),
        ([(VX["V6"] + JARM, HZ["H2"]), (VX["V7"] - JARM, HZ["H2"])], CJ, CJ),
        # 4. Diagonal Entrance Avenue (West of Plot 1 T-junction & East of T-junction)
        ([(45.5, 18.01 - 0.5148 * (45.5 - 44.0)), (DIAG_CX - ux_d * DIAG_JARM, DIAG_CZ - uz_d * DIAG_JARM)], 0.55, CJ),
        ([(DIAG_CX + ux_d * DIAG_JARM, DIAG_CZ + uz_d * DIAG_JARM), (92.0, 18.01 - 0.5148 * (92.0 - 44.0))], CJ, CC),
        # 5. Plot 1 / Park-1 Divider Road
        ([(DIAG_CX + sx_d * 4.95, DIAG_CZ + sz_d * 4.95), (DIAG_CX + sx_d * 11.4, DIAG_CZ + sz_d * 11.4)], 0.35, CC),
    ]
    for pts, c0, c1 in segments:
        all_p.extend(place_evenly_on_polyline(pts, c0, c1))

    # V3 North + Curve A + H1 East of V2 as one continuous polyline so dividers curve smoothly around Plot 156/137!
    # Wait: remove duplicate V3 (-31.8 -> H2-JARM) above and sweep entire V2+JARM -> curve -> V3(H2-JARM) together!
    all_p_clean = []
    for idx_s, (pts, c0, c1) in enumerate(segments):
        if idx_s == 6:  # skip separate V3 North segment so it integrates seamlessly with Curve A!
            continue
        all_p_clean.extend(place_evenly_on_polyline(pts, c0, c1))

    curve_chain = [(VX["V2"] + JARM, HZ["H1"]), (-30.4, HZ["H1"])] + sample_quad_bezier((-30.4, HZ["H1"]), (VX["V3"], HZ["H1"]), (VX["V3"], -31.8), steps=48)[1:] + [(VX["V3"], HZ["H2"] - JARM)]
    all_p_clean.extend(place_evenly_on_polyline(curve_chain, CJ, CJ))
    return all_p_clean


def main():
    glb = build_optimized_divider_glb()
    placements = compute_placements()
    (REPO / "downloaded_divider.glb").write_bytes(glb)
    (REPO / "downloaded_divider_data.js").write_text(
        "// Optimized concrete road divider model & uniform center-lane placements\n"
        f"window.AVATAR3_DIVIDER_B64 = '{base64.b64encode(glb).decode('ascii')}';\n"
        f"window.AVATAR3_DIVIDER_PLACEMENTS = {json.dumps(placements, separators=(',', ':'))};\n",
        encoding="utf-8",
    )
    print(f"Wrote downloaded_divider.glb ({len(glb)/1024:.1f} KB), downloaded_divider_data.js ({len(placements)} dividers)")

    # Quick 2D verification raster showing dividers over the road network
    tex_js = (REPO / "avatar3_texture_data.js").read_text(encoding="utf-8")
    raw_webp = base64.b64decode(re.search(r"base64,([A-Za-z0-9+/=]+)", tex_js).group(1))
    bg = Image.open(io.BytesIO(raw_webp)).convert("RGB")
    W, H = bg.size
    dr = ImageDraw.Draw(bg)
    def w2p(x, z): return ((x / LAYOUT_W + 0.5) * (W - 1), (z / LAYOUT_H + 0.5) * (H - 1))
    for x, z, yaw in placements:
        sx, sz = math.sin(yaw), math.cos(yaw)
        nx, nz = math.cos(yaw), -math.sin(yaw)
        hl, hw = TARGET_L * 0.5, TARGET_W * 0.55
        poly = [
            w2p(x - sx * hl - nx * hw, z - sz * hl - nz * hw),
            w2p(x + sx * hl - nx * hw, z + sz * hl - nz * hw),
            w2p(x + sx * hl + nx * hw, z + sz * hl + nz * hw),
            w2p(x - sx * hl + nx * hw, z - sz * hl + nz * hw),
        ]
        dr.polygon(poly, fill=(255, 220, 60), outline=(40, 40, 40))
    bg.resize((1600, 900), Image.LANCZOS).save(OUT_SCRATCH / "dividers_preview.png")
    print("Saved dividers_preview.png")


if __name__ == "__main__":
    main()
