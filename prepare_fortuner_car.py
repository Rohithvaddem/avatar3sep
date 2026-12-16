import base64
import io
import json
import math
import struct
from collections import defaultdict
from pathlib import Path
import numpy as np
from PIL import Image

REPO = Path(r"C:\aspirohith\avatar3sep")
SRC_GLB = Path(r"C:\Users\varsh\Downloads\2025_toyota_fortuner_sigma_4_neo_drive.glb")
OUT_GLB = REPO / "assets" / "car" / "toyota-fortuner-2025.glb"
OUT_JS = REPO / "downloaded_car_data.js"

# Exterior materials to retain cleanly (skip all cabin interior In_*/Seat_*/TOYOTA_FORTUNER_IN_* hidden behind tinted glass)
KEEP_MATS = {
    "Ext_CarPaint", "Ext_Plastic_S", "Ext_Plast_R", "Ext_plast_G", "Ext_Chrome",
    "Ext_MetG", "Ext_Rubber", "Ext_Red", "Ext_Silver", "Ext_light", "Chassis",
    "Light_Glass", "Red_Glass", "Windows", "Mirror", "TOYOTA_FORTUNER_EX_TAILLIGHTBULB_MAT",
    "TOYOTA_FORTUNER_EX_DEFOGGER_MAT", "Decals", "Glow",
    "Disk", "Tire_Side", "Tire_thread",
}
WHEEL_MATS = {"Disk", "Tire_Side", "Tire_thread"}

# Target real-world SUV proportions in local GLB (meters, bottom at Y=0, centered XZ, +Z forward)
TARGET_SIZE = np.array([1.88, 1.78, 4.78], dtype=np.float64)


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


def weld_decimate(P, N, I, cell_size):
    """Smooth normal-weighted grid clustering decimation reducing triangles while preserving sharp silhouette."""
    if cell_size <= 0 or len(I) // 3 < 600:
        return P.astype(np.float32), N.astype(np.float32), I.astype(np.uint32)
    q = np.floor(P / cell_size).astype(np.int64)
    # Offset to positive integers for fast 64-bit Morton-like hashing
    q -= q.min(axis=0)
    keys = (q[:, 0] << 40) | (q[:, 1] << 20) | q[:, 2]
    uniq, inv = np.unique(keys, return_inverse=True)
    m = len(uniq)
    outP = np.zeros((m, 3), dtype=np.float64)
    outN = np.zeros((m, 3), dtype=np.float64)
    cnt = np.bincount(inv, minlength=m).astype(np.float64)[:, None]
    for c in range(3):
        outP[:, c] = np.bincount(inv, weights=P[:, c], minlength=m)
        outN[:, c] = np.bincount(inv, weights=N[:, c], minlength=m)
    outP /= np.maximum(cnt, 1.0)
    nlen = np.linalg.norm(outN, axis=1, keepdims=True)
    bad = (nlen[:, 0] < 1e-6)
    outN = outN / np.maximum(nlen, 1e-8)
    if np.any(bad):
        outN[bad] = [0.0, 1.0, 0.0]

    tris = inv[I.reshape(-1, 3)]
    valid = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 2] != tris[:, 0])
    tris = tris[valid]
    if len(tris) == 0:
        return P.astype(np.float32), N.astype(np.float32), I.astype(np.uint32)
    # Remove duplicate folded triangles sharing the same sorted vertex triple
    sorted_t = np.sort(tris, axis=1)
    _, keep_idx = np.unique(sorted_t, axis=0, return_index=True)
    tris = tris[np.sort(keep_idx)]
    # Compact only referenced vertices
    used, new_idx = np.unique(tris.ravel(), return_inverse=True)
    fP = outP[used].astype(np.float64)
    fN = outN[used].astype(np.float64)
    fT = new_idx.reshape(-1, 3)
    # Recompute area-weighted smooth vertex normals cleanly from post-decimation geometry
    v0, v1, v2 = fP[fT[:, 0]], fP[fT[:, 1]], fP[fT[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    smoothN = np.zeros_like(fP)
    for k in range(3):
        np.add.at(smoothN, fT[:, k], fn)
    slen = np.linalg.norm(smoothN, axis=1, keepdims=True)
    # Keep original normal where degenerate
    fN = np.where(slen > 1e-8, smoothN / np.maximum(slen, 1e-8), fN)
    return fP.astype(np.float32), fN.astype(np.float32), new_idx.astype(np.uint32)


def main():
    doc, binary = load_glb(SRC_GLB)

    # First pass: collect exterior primitives with world transforms
    raw_prims = []  # (node_name, mat_name, P, N, I)
    def walk(ni, M):
        nd = doc["nodes"][ni]; M2 = M @ node_mat(nd)
        nname = nd.get("name", "")
        if "mesh" in nd:
            R = M2[:3, :3]
            Nmat = np.linalg.inv(R).T if abs(np.linalg.det(R)) > 1e-12 else R
            for p in doc["meshes"][nd["mesh"]]["primitives"]:
                mn = doc["materials"][p["material"]].get("name", "")
                # Skip interior node subtrees / materials cleanly
                if mn not in KEEP_MATS and "ALLOY_WHEELS" not in nname.upper():
                    continue
                if "TOYOTA_FORTUNER_IN_" in nname.upper() and "ALLOY" not in nname.upper():
                    continue
                if mn in ("In_Rubber", "Chrome", "In_Chrome", "In_Decals", "In_white", "Seat_Leather_B"):
                    continue
                pts = acc_data(doc, binary, p["attributes"]["POSITION"]).astype(np.float64)
                pw = (R @ pts.T).T + M2[:3, 3]
                if "NORMAL" in p["attributes"]:
                    nw = (Nmat @ acc_data(doc, binary, p["attributes"]["NORMAL"]).astype(np.float64).T).T
                    nw /= np.maximum(np.linalg.norm(nw, axis=1, keepdims=True), 1e-8)
                else:
                    nw = np.tile([0.0, 1.0, 0.0], (len(pw), 1))
                ix = acc_data(doc, binary, p["indices"]).ravel().astype(np.uint32) if "indices" in p else np.arange(len(pw), dtype=np.uint32)
                raw_prims.append((nname, mn, pw, nw, ix))
        for c in nd.get("children", []):
            walk(c, M2)

    for r in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        walk(r, np.eye(4))

    allP = np.vstack([x[2] for x in raw_prims])
    bmin, bmax = allP.min(0), allP.max(0)
    span = bmax - bmin
    ctr_xz = np.array([0.5 * (bmin[0] + bmax[0]), bmin[1], 0.5 * (bmin[2] + bmax[2])])
    scale_vec = TARGET_SIZE / span

    # Bucket triangles cleanly into Body (merged by mat) vs 4 spinning wheels (WheelFrontL/R, WheelRearL/R)
    body_buckets = defaultdict(lambda: {"P": [], "N": [], "I": [], "off": 0})
    wheel_buckets = defaultdict(lambda: defaultdict(lambda: {"P": [], "N": [], "I": [], "off": 0}))

    for nname, mn, pw, nw, ix in raw_prims:
        P_s = (pw - ctr_xz) * scale_vec
        is_wheel_part = (mn in WHEEL_MATS) or ("ALLOY_WHEELS" in nname.upper()) or (mn in ("Ext_Rubber", "Ext_Silver", "Ext_MetG") and False)
        # Check triangle centroids when primitive spans multiple wheel quadrants (e.g. merged alloy wheels/tires)
        if mn in WHEEL_MATS or "ALLOY_WHEELS" in nname.upper():
            tris = ix.reshape(-1, 3)
            c = P_s[tris].mean(axis=1)
            # Only wheels if clearly near outer X corners and wheel Y height (< 0.85m)
            masks = {
                "WheelFrontL": (c[:, 0] > 0.35) & (c[:, 2] > 0.25) & (c[:, 1] < 0.90),
                "WheelFrontR": (c[:, 0] < -0.35) & (c[:, 2] > 0.25) & (c[:, 1] < 0.90),
                "WheelRearL":  (c[:, 0] > 0.35) & (c[:, 2] < -0.25) & (c[:, 1] < 0.90),
                "WheelRearR":  (c[:, 0] < -0.35) & (c[:, 2] < -0.25) & (c[:, 1] < 0.90),
            }
            used_mask = np.zeros(len(tris), dtype=bool)
            for wname, msk in masks.items():
                if not np.any(msk):
                    continue
                used_mask |= msk
                sub_t = tris[msk]
                u_v, new_t = np.unique(sub_t.ravel(), return_inverse=True)
                wb = wheel_buckets[wname][mn]
                wb["P"].append(P_s[u_v])
                wb["N"].append(nw[u_v])
                wb["I"].append(new_t.astype(np.uint32) + wb["off"])
                wb["off"] += len(u_v)
            if np.any(~used_mask):
                sub_t = tris[~used_mask]
                u_v, new_t = np.unique(sub_t.ravel(), return_inverse=True)
                bb = body_buckets[mn]
                bb["P"].append(P_s[u_v]); bb["N"].append(nw[u_v]); bb["I"].append(new_t.astype(np.uint32) + bb["off"])
                bb["off"] += len(u_v)
        else:
            bb = body_buckets[mn]
            bb["P"].append(P_s); bb["N"].append(nw); bb["I"].append(ix + bb["off"])
            bb["off"] += len(P_s)

    # Material visual specs (Classic Pearl White Fortuner Sigma 4 with Chrome Grille, Tinted Glass, Bright Lights)
    mat_specs = {
        "Ext_CarPaint":   {"c": [0.87, 0.89, 0.92, 1.0], "m": 0.28, "r": 0.26, "name": "FortunerPearlBody"},
        "Ext_Chrome":     {"c": [0.90, 0.92, 0.95, 1.0], "m": 0.92, "r": 0.16, "name": "Chrome"},
        "Ext_MetG":       {"c": [0.46, 0.48, 0.52, 1.0], "m": 0.78, "r": 0.28, "name": "AlloyRim"},
        "Ext_Silver":     {"c": [0.76, 0.78, 0.82, 1.0], "m": 0.85, "r": 0.22, "name": "AlloySilver"},
        "Disk":           {"c": [0.58, 0.60, 0.64, 1.0], "m": 0.80, "r": 0.26, "name": "BrakeDisk"},
        "Ext_Plastic_S":  {"c": [0.06, 0.06, 0.07, 1.0], "m": 0.05, "r": 0.62, "name": "GlossTrim"},
        "Ext_Plast_R":    {"c": [0.09, 0.09, 0.10, 1.0], "m": 0.02, "r": 0.76, "name": "Cladding"},
        "Ext_plast_G":    {"c": [0.16, 0.17, 0.18, 1.0], "m": 0.05, "r": 0.68, "name": "Grille"},
        "Ext_Rubber":     {"c": [0.05, 0.05, 0.05, 1.0], "m": 0.00, "r": 0.84, "name": "RubberTrim"},
        "Chassis":        {"c": [0.04, 0.04, 0.04, 1.0], "m": 0.10, "r": 0.85, "name": "Chassis"},
        "Tire_Side":      {"c": [0.07, 0.07, 0.08, 1.0], "m": 0.00, "r": 0.85, "name": "TireSide"},
        "Tire_thread":    {"c": [0.05, 0.05, 0.06, 1.0], "m": 0.00, "r": 0.88, "name": "TireTread"},
        "Windows":        {"c": [0.08, 0.12, 0.16, 0.62], "m": 0.15, "r": 0.08, "alpha": "BLEND", "name": "TintedGlass"},
        "Mirror":         {"c": [0.85, 0.88, 0.92, 1.0], "m": 0.95, "r": 0.06, "name": "Mirror"},
        "Light_Glass":    {"c": [0.96, 0.98, 1.00, 0.85], "m": 0.10, "r": 0.12, "e": [0.95, 0.97, 1.00], "name": "Headlight"},
        "Ext_light":      {"c": [0.96, 0.97, 0.99, 1.0], "m": 0.10, "r": 0.18, "e": [0.85, 0.90, 0.98], "name": "HeadlightLED"},
        "Red_Glass":      {"c": [0.88, 0.05, 0.05, 0.90], "m": 0.05, "r": 0.20, "e": [0.75, 0.04, 0.04], "name": "Brakelight"},
        "Ext_Red":        {"c": [0.84, 0.06, 0.06, 1.0], "m": 0.05, "r": 0.28, "e": [0.55, 0.03, 0.03], "name": "BrakelightLens"},
        "TOYOTA_FORTUNER_EX_TAILLIGHTBULB_MAT": {"c": [0.95, 0.15, 0.08, 1.0], "m": 0.05, "r": 0.25, "e": [0.80, 0.08, 0.04], "name": "BrakelightBulb"},
        "TOYOTA_FORTUNER_EX_DEFOGGER_MAT":      {"c": [0.55, 0.20, 0.10, 1.0], "m": 0.20, "r": 0.50, "name": "Defogger"},
        "Decals":         {"c": [0.82, 0.84, 0.88, 1.0], "m": 0.65, "r": 0.25, "name": "Emblem"},
        "Glow":           {"c": [1.00, 0.92, 0.72, 1.0], "m": 0.00, "r": 0.20, "e": [0.90, 0.82, 0.55], "name": "HeadlightGlow"},
    }

    bin_chunks = bytearray(); buffer_views = []; accessors = []
    materials = []; mat_index = {}
    def get_mat(mn):
        if mn in mat_index: return mat_index[mn]
        sp = mat_specs.get(mn, {"c": [0.35, 0.36, 0.38, 1.0], "m": 0.3, "r": 0.5, "name": mn})
        mdef = {
            "name": sp["name"],
            "pbrMetallicRoughness": {
                "baseColorFactor": sp["c"],
                "metallicFactor": sp["m"],
                "roughnessFactor": sp["r"],
            },
        }
        if sp.get("alpha") == "BLEND": mdef["alphaMode"] = "BLEND"
        if "e" in sp: mdef["emissiveFactor"] = sp["e"]
        idx = len(materials); materials.append(mdef); mat_index[mn] = idx
        return idx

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

    meshes = []; nodes = []; child_nodes = []
    total_out_tris = 0

    def add_mesh_prims(node_name, bucket_dict, cell_fn, pivot=None):
        nonlocal total_out_tris
        prims = []
        for mn, b in bucket_dict.items():
            if not b["P"]: continue
            P = np.vstack(b["P"]); N = np.vstack(b["N"]); I = np.concatenate(b["I"])
            if pivot is not None: P = P - pivot
            cs = cell_fn(mn)
            P, N, I = weld_decimate(P, N, I, cs)
            if len(I) < 3: continue
            use_u32 = len(P) >= 65535
            I_arr = I.astype(np.uint32 if use_u32 else np.uint16)
            prims.append({
                "attributes": {
                    "POSITION": add_acc(P, "VEC3", 5126, 34962, True),
                    "NORMAL": add_acc(N, "VEC3", 5126, 34962),
                },
                "indices": add_acc(I_arr, "SCALAR", 5125 if use_u32 else 5123, 34963),
                "material": get_mat(mn),
            })
            total_out_tris += len(I) // 3
        if prims:
            mi = len(meshes); meshes.append({"name": node_name, "primitives": prims})
            nd = {"name": node_name, "mesh": mi}
            if pivot is not None: nd["translation"] = [float(x) for x in pivot]
            ni = len(nodes); nodes.append(nd); child_nodes.append(ni)

    # Cell sizes tuned for smooth SUV body paint & crisp trim in compact <900 KB GLB
    add_mesh_prims("FortunerBody", body_buckets, lambda mn: 0.032 if mn == "Ext_CarPaint" else (0.044 if mn in ("Ext_Plastic_S", "Ext_Plast_R", "Ext_MetG") else 0.052))
    for wname in ("WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"):
        wb = wheel_buckets[wname]
        wp = np.vstack([v for b in wb.values() for v in b["P"]])
        pivot = np.array([wp[:, 0].mean(), 0.5 * (wp[:, 1].min() + wp[:, 1].max()), 0.5 * (wp[:, 2].min() + wp[:, 2].max())])
        add_mesh_prims(wname, wb, lambda mn: 0.036, pivot=pivot)

    root_idx = len(nodes)
    nodes.append({"name": "ToyotaFortuner2025", "children": child_nodes})

    if (-len(bin_chunks)) % 4: bin_chunks.extend(b"\x00" * ((-len(bin_chunks)) % 4))
    gltf = {
        "asset": {"version": "2.0", "generator": "Avatar3ToyotaFortunerOptimizer"},
        "scene": 0, "scenes": [{"nodes": [root_idx]}],
        "nodes": nodes, "meshes": meshes, "materials": materials,
        "accessors": accessors, "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    if (-len(jb)) % 4: jb += b" " * ((-len(jb)) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunks)) + struct.pack("<II", len(jb), 0x4E4F534A) + jb + struct.pack("<II", len(bin_chunks), 0x004E4942) + bytes(bin_chunks)

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    OUT_GLB.write_bytes(glb)
    b64 = base64.b64encode(glb).decode("ascii")
    OUT_JS.write_text(
        "// Self-contained 2025 Toyota Fortuner Sigma 4 Neo Drive GLB payload for 3D layout roaming vehicle\n"
        f'window.AVATAR3_CAR_B64 = "{b64}";\n',
        encoding="utf-8",
    )
    print(f"Optimized Fortuner GLB: {len(glb)/1024:.1f} KB, tris={total_out_tris}, mats={len(materials)}, nodes={len(nodes)}")


if __name__ == "__main__":
    main()
