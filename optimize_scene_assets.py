import base64
import io
import json
import struct
from pathlib import Path
import numpy as np
from PIL import Image

REPO = Path(r"C:\aspirohith\avatar3sep")
VILLA_SRC = Path(r"C:\Users\varsh\Downloads\modern_luxury_villa_house_building_design.glb")


def load_glb(path):
    raw = Path(path).read_bytes()
    pos = 12
    doc = None
    binary = b""
    while pos < len(raw):
        clen, ctype = struct.unpack("<II", raw[pos:pos + 8])
        chunk = raw[pos + 8:pos + 8 + clen]
        if ctype == 0x4E4F534A:
            doc = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            binary = chunk
        pos += 8 + clen
    return doc, binary


def read_accessor(doc, binary, idx):
    acc = doc["accessors"][idx]
    bv = doc["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    dt_map = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    dt = np.dtype(dt_map[acc["componentType"]])
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    cnt = acc["count"]
    stride = bv.get("byteStride")
    sz = nc * dt.itemsize
    if stride and stride != sz:
        arr = np.zeros((cnt, nc), dtype=dt)
        for i in range(cnt):
            arr[i] = np.frombuffer(binary[off + i * stride:off + i * stride + sz], dtype=dt)
    else:
        arr = np.frombuffer(binary[off:off + cnt * sz], dtype=dt).copy()
        if nc > 1:
            arr = arr.reshape((cnt, nc))
    return arr


def pack_glb(doc, binary_bytes):
    pad_b = (-len(binary_bytes)) % 4
    if pad_b:
        binary_bytes = binary_bytes + (b"\x00" * pad_b)
    doc["buffers"][0]["byteLength"] = len(binary_bytes)
    jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    pad_j = (-len(jb)) % 4
    if pad_j:
        jb = jb + (b" " * pad_j)
    total = 12 + 8 + len(jb) + 8 + len(binary_bytes)
    return (
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(jb), 0x4E4F534A) + jb
        + struct.pack("<II", len(binary_bytes), 0x004E4942) + binary_bytes
    )


def write_glb_and_js(glb_bytes, glb_path, js_path, var_name, comment):
    Path(glb_path).write_bytes(glb_bytes)
    b64 = base64.b64encode(glb_bytes).decode("ascii")
    Path(js_path).write_text(f"// {comment}\nwindow.{var_name} = '{b64}';\n", encoding="utf-8")


def fix_house_glb(glb_path, js_path, var_name, comment):
    """Eliminate coplanar Z-fighting on swimming pool water, pool floor, patio ceramic & lawn patch."""
    doc, binary = load_glb(glb_path)
    bin_arr = bytearray(binary)

    mat_offsets = {
        "06_-_Default": 0.11,   # Swimming pool water lifted cleanly above pool bottom & patio deck
        "Solid_Glass": 0.025,   # Pool bottom/liner separated cleanly above patio ceramic (0.00)
        "11_-_Default": 0.025,  # Lawn grass patch separated cleanly above Ceramic (0.08)
    }
    thin_double_sided = {"20_-_Polished_Aluminum", "23_-_Default", "19_-_Glass_Thin_wall", "06_-_Default"}

    adjusted = []
    for mesh in doc.get("meshes", []):
        for pr in mesh["primitives"]:
            mi = pr.get("material")
            if mi is None:
                continue
            mat = doc["materials"][mi]
            mname = mat.get("name", "")
            # Remove doubleSided on thick opaque walls/floors to cut fragment work in half
            if mname not in thin_double_sided:
                mat["doubleSided"] = False
            if mname == "06_-_Default":
                pbr = mat.setdefault("pbrMetallicRoughness", {})
                # Rich crisp pool water with solid opacity so it never flickers or disappears at distance
                pbr["baseColorFactor"] = [0.10, 0.62, 0.78, 0.94]
                pbr["roughnessFactor"] = 0.18
                pbr["metallicFactor"] = 0.05
            if mname in mat_offsets:
                dy = mat_offsets[mname]
                acc_i = pr["attributes"]["POSITION"]
                acc = doc["accessors"][acc_i]
                bv = doc["bufferViews"][acc["bufferView"]]
                off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                cnt = acc["count"]
                pos = np.frombuffer(bin_arr[off:off + cnt * 12], dtype=np.float32).copy().reshape(-1, 3)
                pos[:, 1] += dy
                bin_arr[off:off + cnt * 12] = pos.tobytes()
                acc["min"] = [float(x) for x in pos.min(0)]
                acc["max"] = [float(x) for x in pos.max(0)]
                adjusted.append(f"{mname}(+{dy})")

    glb = pack_glb(doc, bytes(bin_arr))
    write_glb_and_js(glb, glb_path, js_path, var_name, comment)
    print(f"Fixed {glb_path.name}: {len(glb)/1024:.1f} KB, adjusted={sorted(set(adjusted))}")


def compute_normals(pos, indices):
    normals = np.zeros_like(pos, dtype=np.float32)
    tri = indices.reshape(-1, 3)
    v0, v1, v2 = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    np.add.at(normals, tri[:, 0], fn)
    np.add.at(normals, tri[:, 1], fn)
    np.add.at(normals, tri[:, 2], fn)
    lens = np.linalg.norm(normals, axis=1, keepdims=True)
    return np.where(lens > 1e-8, normals / np.maximum(lens, 1e-8), np.array([0.0, 1.0, 0.0], dtype=np.float32)).astype(np.float32)


def decimate_glb(glb_path, js_path, var_name, comment, target_tris_per_prim):
    """Decimate GLB primitives to target triangle count while preserving textures, materials & bounds."""
    doc, binary = load_glb(glb_path)
    out_bin = bytearray()
    out_bvs = []
    out_accs = []

    def append_bytes(raw_b, tgt=None):
        pad = (-len(out_bin)) % 4
        if pad:
            out_bin.extend(b"\x00" * pad)
        bo = len(out_bin)
        out_bin.extend(raw_b)
        bv = {"buffer": 0, "byteOffset": bo, "byteLength": len(raw_b)}
        if tgt is not None:
            bv["target"] = tgt
        idx = len(out_bvs)
        out_bvs.append(bv)
        return idx

    def add_acc(arr, atype, ctype, tgt, mm=False):
        bvi = append_bytes(arr.tobytes(), tgt)
        a = {"bufferView": bvi, "componentType": ctype, "count": int(len(arr)), "type": atype}
        if mm:
            a["min"] = [float(x) for x in arr.min(0)]
            a["max"] = [float(x) for x in arr.max(0)]
        idx = len(out_accs)
        out_accs.append(a)
        return idx

    # Copy all images verbatim
    for im in doc.get("images", []):
        if "bufferView" in im:
            bv = doc["bufferViews"][im["bufferView"]]
            raw_im = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
            im["bufferView"] = append_bytes(raw_im)

    tot_before = 0
    tot_after = 0
    for mesh in doc.get("meshes", []):
        for pr in mesh["primitives"]:
            pos = read_accessor(doc, binary, pr["attributes"]["POSITION"]).astype(np.float32)
            nrm = read_accessor(doc, binary, pr["attributes"]["NORMAL"]).astype(np.float32) if "NORMAL" in pr["attributes"] else None
            uv = read_accessor(doc, binary, pr["attributes"]["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in pr["attributes"] else None
            idx = read_accessor(doc, binary, pr["indices"]).ravel().astype(np.uint32) if "indices" in pr else np.arange(len(pos), dtype=np.uint32)
            tris_in = len(idx) // 3
            tot_before += tris_in

            mn = doc["materials"][pr["material"]].get("name", "") if "material" in pr else ""
            target = target_tris_per_prim.get(mn, target_tris_per_prim.get("*", 2000))

            if tris_in > target:
                span = float(np.max(pos.max(0) - pos.min(0)))
                # Binary search cell size so vertex-grid clustering hits ~target triangles cleanly
                # For leafy alpha-card foliage (where triangles are disconnected quads), stride-sample whole triangles!
                if "leav" in mn.lower() or "foliage" in mn.lower() or "leaf" in mn.lower():
                    tris = idx.reshape(-1, 3)
                    step = max(1, int(round(len(tris) / target)))
                    # Uniformly sample triangles (preserving full crown coverage)
                    pick = np.linspace(0, len(tris) - 1, target, dtype=np.int64)
                    sub_t = tris[pick]
                    used, remap = np.unique(sub_t.ravel(), return_inverse=True)
                    pos = pos[used]
                    if nrm is not None:
                        nrm = nrm[used]
                    if uv is not None:
                        uv = uv[used]
                    idx = remap.astype(np.uint32)
                else:
                    lo, hi = span / 180.0, span / 4.0
                    best = None
                    for _ in range(10):
                        cs = 0.5 * (lo + hi)
                        q = np.floor(pos / cs).astype(np.int64)
                        q -= q.min(axis=0)
                        keys = (q[:, 0] << 40) | (q[:, 1] << 20) | q[:, 2]
                        _, inv = np.unique(keys, return_inverse=True)
                        nt = inv[idx.reshape(-1, 3)]
                        keep = (nt[:, 0] != nt[:, 1]) & (nt[:, 1] != nt[:, 2]) & (nt[:, 2] != nt[:, 0])
                        nt = nt[keep]
                        if len(nt) > target:
                            lo = cs
                        else:
                            hi = cs
                            if len(nt) >= 3:
                                best = (inv, nt)
                    if best is None:
                        cs = hi
                        q = np.floor(pos / cs).astype(np.int64)
                        q -= q.min(axis=0)
                        keys = (q[:, 0] << 40) | (q[:, 1] << 20) | q[:, 2]
                        _, inv = np.unique(keys, return_inverse=True)
                        nt = inv[idx.reshape(-1, 3)]
                        keep = (nt[:, 0] != nt[:, 1]) & (nt[:, 1] != nt[:, 2]) & (nt[:, 2] != nt[:, 0])
                        best = (inv, nt[keep])
                    inv, nt = best
                    # Deduplicate folded triangles
                    _, uk = np.unique(np.sort(nt, axis=1), axis=0, return_index=True)
                    nt = nt[np.sort(uk)]
                    n_out = int(inv.max()) + 1
                    cnt = np.bincount(inv, minlength=n_out).astype(np.float32)[:, None]
                    op = np.zeros((n_out, 3), dtype=np.float32)
                    for c in range(3):
                        op[:, c] = np.bincount(inv, weights=pos[:, c], minlength=n_out) / np.maximum(cnt[:, 0], 1.0)
                    ou = None
                    if uv is not None:
                        ou = np.zeros((n_out, 2), dtype=np.float32)
                        for c in range(2):
                            ou[:, c] = np.bincount(inv, weights=uv[:, c], minlength=n_out) / np.maximum(cnt[:, 0], 1.0)
                    used, remap = np.unique(nt.ravel(), return_inverse=True)
                    pos = op[used]
                    uv = ou[used] if ou is not None else None
                    idx = remap.astype(np.uint32)
                    nrm = compute_normals(pos, idx)

            tot_after += len(idx) // 3
            new_attrs = {"POSITION": add_acc(pos.astype(np.float32), "VEC3", 5126, 34962, True)}
            if nrm is not None:
                new_attrs["NORMAL"] = add_acc(nrm.astype(np.float32), "VEC3", 5126, 34962)
            if uv is not None:
                new_attrs["TEXCOORD_0"] = add_acc(uv.astype(np.float32), "VEC2", 5126, 34962)
            pr["attributes"] = new_attrs
            use_u32 = len(pos) >= 65535
            pr["indices"] = add_acc(idx.astype(np.uint32 if use_u32 else np.uint16), "SCALAR", 5125 if use_u32 else 5123, 34963)

    doc["bufferViews"] = out_bvs
    doc["accessors"] = out_accs
    glb = pack_glb(doc, bytes(out_bin))
    write_glb_and_js(glb, glb_path, js_path, var_name, comment)
    print(f"Decimated {glb_path.name}: {tot_before:,} -> {tot_after:,} tris, size={len(glb)/1024:.1f} KB")


def upgrade_house_textures_512(opt_glb_path, js_path, var_name, comment, max_dim=512, quality=86):
    """Upgrade embedded images in downloaded_house_optimized.glb to crisp 512x512 from source GLB,
    preserving exact geometry, accessors, triangle count, and Z-fighting-free pool offsets verbatim."""
    if not VILLA_SRC.exists():
        print(f"Skipping 512px texture upgrade: missing {VILLA_SRC}")
        return
    opt_doc, opt_bin = load_glb(opt_glb_path)
    src_doc, src_bin = load_glb(VILLA_SRC)
    src_by_name = {m.get("name", ""): m for m in src_doc.get("materials", [])}

    # Map each opt image index -> source image index by matching material name
    opt_to_src_img = {}
    for mat in opt_doc.get("materials", []):
        mn = mat.get("name", "")
        opt_ti = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture", {}).get("index")
        sm = src_by_name.get(mn)
        src_ti = sm.get("pbrMetallicRoughness", {}).get("baseColorTexture", {}).get("index") if sm else None
        if opt_ti is None or src_ti is None:
            continue
        opt_si = opt_doc["textures"][opt_ti]["source"]
        src_si = src_doc["textures"][src_ti]["source"]
        opt_to_src_img[opt_si] = src_si

    # Re-encode each image buffer from the 1024px source while rebuilding bufferViews cleanly
    out_bin = bytearray()
    def append_chunk(raw_b):
        pad = (-len(out_bin)) % 4
        if pad:
            out_bin.extend(b"\x00" * pad)
        off = len(out_bin)
        out_bin.extend(raw_b)
        return off, len(raw_b)

    img_bv_indices = set(im["bufferView"] for im in opt_doc.get("images", []) if "bufferView" in im)
    # Copy all non-image bufferViews verbatim so geometry/accessors stay bit-exact!
    for bv_idx, bv in enumerate(opt_doc.get("bufferViews", [])):
        if bv_idx in img_bv_indices:
            continue
        s_off = bv.get("byteOffset", 0)
        raw_chunk = opt_bin[s_off:s_off + bv["byteLength"]]
        new_off, new_len = append_chunk(raw_chunk)
        bv["byteOffset"] = new_off
        bv["byteLength"] = new_len

    upgraded = 0
    for img_idx, im in enumerate(opt_doc.get("images", [])):
        bv_idx = im["bufferView"]
        bv = opt_doc["bufferViews"][bv_idx]
        if img_idx in opt_to_src_img:
            src_im = src_doc["images"][opt_to_src_img[img_idx]]
            src_bv = src_doc["bufferViews"][src_im["bufferView"]]
            src_raw = src_bin[src_bv.get("byteOffset", 0):src_bv.get("byteOffset", 0) + src_bv["byteLength"]]
            pil = Image.open(io.BytesIO(src_raw))
            keep_png = False
            if pil.mode in ("RGBA", "LA") or ("transparency" in pil.info):
                pil = pil.convert("RGBA")
                if int(np.array(pil)[..., 3].min()) < 250:
                    keep_png = True
                else:
                    pil = pil.convert("RGB")
            else:
                pil = pil.convert("RGB")
            w, h = pil.size
            if max(w, h) > max_dim:
                sc = max_dim / max(w, h)
                pil = pil.resize((max(4, int(round(w * sc))), max(4, int(round(h * sc)))), Image.LANCZOS)
            buf = io.BytesIO()
            if keep_png:
                pil.save(buf, format="PNG", optimize=True)
                im["mimeType"] = "image/png"
            else:
                pil.save(buf, format="JPEG", quality=quality, optimize=True)
                im["mimeType"] = "image/jpeg"
            raw_img = buf.getvalue()
            upgraded += 1
        else:
            s_off = bv.get("byteOffset", 0)
            raw_img = opt_bin[s_off:s_off + bv["byteLength"]]
        new_off, new_len = append_chunk(raw_img)
        bv["byteOffset"] = new_off
        bv["byteLength"] = new_len

    glb = pack_glb(opt_doc, bytes(out_bin))
    write_glb_and_js(glb, opt_glb_path, js_path, var_name, comment)
    print(f"Upgraded {opt_glb_path.name}: {upgraded} images -> {max_dim}px (q={quality}), size={len(glb)/1024:.1f} KB")


def main():
    import sys
    if "--textures-only" in sys.argv:
        upgrade_house_textures_512(
            REPO / "downloaded_house_optimized.glb",
            REPO / "downloaded_house_data.js",
            "AVATAR3_DOWNLOADED_HOUSE_B64",
            "Optimized luxury villa GLB (1024px textures, Z-fighting-free pool & patio)",
            max_dim=1024,
            quality=85,
        )
        return
    fix_house_glb(
        REPO / "downloaded_house_optimized.glb",
        REPO / "downloaded_house_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_B64",
        "Optimized luxury villa GLB with Z-fighting-free pool & patio",
    )
    upgrade_house_textures_512(
        REPO / "downloaded_house_optimized.glb",
        REPO / "downloaded_house_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_B64",
        "Optimized luxury villa GLB (512px textures, Z-fighting-free pool & patio)",
        max_dim=512,
        quality=86,
    )
    fix_house_glb(
        REPO / "downloaded_house_far.glb",
        REPO / "downloaded_house_far_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_FAR_B64",
        "Far-LOD luxury villa GLB with Z-fighting-free pool & patio",
    )
    decimate_glb(
        REPO / "downloaded_trees.glb",
        REPO / "downloaded_trees_data.js",
        "AVATAR3_TREES_B64",
        "60fps-optimized realistic trees GLB",
        {"*": 2200, "Leaves": 2400, "leaves": 2400},
    )
    decimate_glb(
        REPO / "downloaded_bench.glb",
        REPO / "downloaded_bench_data.js",
        "AVATAR3_BENCH_B64",
        "60fps-optimized park bench GLB",
        {"*": 1600},
    )


if __name__ == "__main__":
    main()
