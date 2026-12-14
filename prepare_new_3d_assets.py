import base64
import io
import json
import struct
from pathlib import Path
import numpy as np
from PIL import Image

REPO = Path(r"C:\aspirohith\avatar3sep")
VILLA_SRC = Path(r"C:\Users\varsh\Downloads\modern_luxury_villa_house_building_design.glb")
TREE_SRC = Path(r"C:\Users\varsh\Downloads\realistic_high_poly_tree.glb")
ROADS_SRC = Path(r"C:\Users\varsh\Downloads\large_modular_pack_of_russian_roads.glb")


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
    dtype_map = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    dt = np.dtype(dtype_map[acc["componentType"]])
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    cnt = acc["count"]
    stride = bv.get("byteStride")
    item_sz = ncomp * dt.itemsize
    if stride and stride != item_sz:
        arr = np.zeros((cnt, ncomp), dtype=dt)
        for i in range(cnt):
            s = off + i * stride
            arr[i] = np.frombuffer(binary[s:s + item_sz], dtype=dt)
    else:
        arr = np.frombuffer(binary[off:off + cnt * item_sz], dtype=dt).copy()
        if ncomp > 1:
            arr = arr.reshape((cnt, ncomp))
    if acc.get("normalized") and dt != np.float32:
        max_v = float(np.iinfo(dt).max)
        arr = (arr.astype(np.float32) / max_v).clip(-1.0, 1.0)
    else:
        arr = arr.astype(np.float32) if dt == np.float32 else arr
    return arr


def node_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape((4, 4)).T
    M = np.eye(4, dtype=np.float64)
    if "translation" in node:
        M[:3, 3] = node["translation"]
    if "rotation" in node:
        x, y, z, w = node["rotation"]
        M[:3, :3] = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ], dtype=np.float64)
    if "scale" in node:
        M[:3, :3] = M[:3, :3] @ np.diag(node["scale"])
    return M


def compute_normals(pos, indices):
    normals = np.zeros_like(pos, dtype=np.float32)
    tri = indices.reshape(-1, 3)
    v0 = pos[tri[:, 0]]
    v1 = pos[tri[:, 1]]
    v2 = pos[tri[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    np.add.at(normals, tri[:, 0], fn)
    np.add.at(normals, tri[:, 1], fn)
    np.add.at(normals, tri[:, 2], fn)
    lens = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.where(lens > 1e-8, normals / np.maximum(lens, 1e-8), np.array([0.0, 1.0, 0.0], dtype=np.float32))
    return normals.astype(np.float32)


def cluster_primitive(pos, nrm, uv, idx, cell_size, uv_buckets=16):
    tri = idx.reshape(-1, 3)
    px = np.floor(pos[:, 0] / cell_size).astype(np.int64)
    py = np.floor(pos[:, 1] / cell_size).astype(np.int64)
    pz = np.floor(pos[:, 2] / cell_size).astype(np.int64)
    if uv is not None and uv_buckets > 0:
        pu = np.floor(uv[:, 0] * uv_buckets).astype(np.int64)
        pv = np.floor(uv[:, 1] * uv_buckets).astype(np.int64)
        keys = np.stack([px, py, pz, pu, pv], axis=1)
    else:
        keys = np.stack([px, py, pz], axis=1)
    uniq, inv = np.unique(keys, axis=0, return_inverse=True)
    n_out = len(uniq)
    out_pos = np.zeros((n_out, 3), dtype=np.float32)
    counts = np.bincount(inv, minlength=n_out).astype(np.float32)[:, None]
    for c in range(3):
        out_pos[:, c] = np.bincount(inv, weights=pos[:, c], minlength=n_out) / counts[:, 0]
    out_uv = None
    if uv is not None:
        out_uv = np.zeros((n_out, 2), dtype=np.float32)
        for c in range(2):
            out_uv[:, c] = np.bincount(inv, weights=uv[:, c], minlength=n_out) / counts[:, 0]
    new_tri = inv[tri]
    keep = (new_tri[:, 0] != new_tri[:, 1]) & (new_tri[:, 1] != new_tri[:, 2]) & (new_tri[:, 2] != new_tri[:, 0])
    new_tri = new_tri[keep]
    if len(new_tri) == 0:
        return None
    used, remap = np.unique(new_tri.ravel(), return_inverse=True)
    out_pos = out_pos[used].astype(np.float32)
    out_uv = out_uv[used].astype(np.float32) if out_uv is not None else None
    out_idx = remap.astype(np.uint32)
    out_nrm = compute_normals(out_pos, out_idx)
    return out_pos, out_nrm, out_uv, out_idx


def encode_image_resized(doc, binary, img_idx, max_dim=512, force_png=False, quality=80):
    im_def = doc["images"][img_idx]
    bv = doc["bufferViews"][im_def["bufferView"]]
    raw = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
    pil = Image.open(io.BytesIO(raw))
    has_alpha = pil.mode in ("RGBA", "LA") or ("transparency" in pil.info)
    if has_alpha:
        pil = pil.convert("RGBA")
        # Check if alpha actually has meaningful transparency (<250)
        alpha_min = int(np.array(pil)[:, :, 3].min())
        if alpha_min >= 250:
            has_alpha = False
            pil = pil.convert("RGB")
    else:
        pil = pil.convert("RGB")
    w, h = pil.size
    if max(w, h) > max_dim:
        sc = max_dim / max(w, h)
        pil = pil.resize((max(4, int(round(w * sc))), max(4, int(round(h * sc)))), Image.LANCZOS)
    buf = io.BytesIO()
    if force_png or has_alpha:
        pil.save(buf, format="PNG", optimize=True)
        return buf.getvalue(), "image/png"
    pil.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue(), "image/jpeg"


def collect_primitives_by_material(doc, binary, roots, skip_node_fn=None, flatten_min_y=None):
    groups = {}  # mat_idx -> list of (pos, nrm, uv, idx)

    def walk(ni, M):
        nd = doc["nodes"][ni]
        name = nd.get("name", "")
        if skip_node_fn and skip_node_fn(name, ni, nd):
            return
        M2 = M @ node_matrix(nd)
        if "mesh" in nd:
            R = M2[:3, :3]
            try:
                Nmat = np.linalg.inv(R).T
            except np.linalg.LinAlgError:
                Nmat = R
            neg_det = np.linalg.det(R) < 0
            for pr in doc["meshes"][nd["mesh"]]["primitives"]:
                attrs = pr["attributes"]
                pos = read_accessor(doc, binary, attrs["POSITION"]).astype(np.float64)
                pos_w = ((R @ pos.T).T + M2[:3, 3]).astype(np.float32)
                if flatten_min_y is not None:
                    pos_w[:, 1] = np.maximum(pos_w[:, 1], flatten_min_y)
                if "NORMAL" in attrs:
                    nrm = read_accessor(doc, binary, attrs["NORMAL"]).astype(np.float64)
                    nrm_w = (Nmat @ nrm.T).T
                    lens = np.linalg.norm(nrm_w, axis=1, keepdims=True)
                    nrm_w = np.where(lens > 1e-8, nrm_w / np.maximum(lens, 1e-8), [0, 1, 0]).astype(np.float32)
                else:
                    nrm_w = None
                uv = read_accessor(doc, binary, attrs["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in attrs else None
                if "indices" in pr:
                    idx = read_accessor(doc, binary, pr["indices"]).ravel().astype(np.uint32)
                else:
                    idx = np.arange(len(pos_w), dtype=np.uint32)
                if neg_det:
                    tri = idx.reshape(-1, 3)[:, ::-1].ravel()
                    idx = tri.astype(np.uint32)
                if nrm_w is None:
                    nrm_w = compute_normals(pos_w, idx)
                mi = pr.get("material", 0)
                groups.setdefault(mi, []).append((pos_w, nrm_w, uv, idx))
        for c in nd.get("children", []):
            walk(c, M2)

    for r in roots:
        walk(r, np.eye(4, dtype=np.float64))
    return groups


def merge_group(prim_list, keep_uv=True):
    ps, ns, us, ix = [], [], [], []
    off = 0
    has_uv = keep_uv and any(p[2] is not None for p in prim_list)
    for pos, nrm, uv, idx in prim_list:
        ps.append(pos)
        ns.append(nrm)
        if has_uv:
            us.append(uv if uv is not None else np.zeros((len(pos), 2), dtype=np.float32))
        ix.append(idx + off)
        off += len(pos)
    P = np.concatenate(ps, axis=0).astype(np.float32)
    N = np.concatenate(ns, axis=0).astype(np.float32)
    U = np.concatenate(us, axis=0).astype(np.float32) if has_uv else None
    I = np.concatenate(ix, axis=0).astype(np.uint32)
    return P, N, U, I


def write_glb_and_js(out_glb, out_js, global_var, nodes_spec, materials_spec, images_spec, textures_spec, credit_comment=None):
    """
    nodes_spec: list of { 'name': str, 'primitives': [(mat_idx, P, N, U, I), ...] }
    Every primitive becomes a mesh primitive under the named node.
    """
    bin_chunks = bytearray()
    buffer_views = []
    accessors = []

    def append_bytes(raw_bytes, target=None):
        pad = (-len(bin_chunks)) % 4
        if pad:
            bin_chunks.extend(b"\x00" * pad)
        offset = len(bin_chunks)
        bin_chunks.extend(raw_bytes)
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw_bytes)}
        if target is not None:
            bv["target"] = target
        bv_idx = len(buffer_views)
        buffer_views.append(bv)
        return bv_idx

    # Images
    out_images = []
    for raw_bytes, mime in images_spec:
        bv_idx = append_bytes(raw_bytes)
        out_images.append({"bufferView": bv_idx, "mimeType": mime})

    def add_accessor(arr, acc_type, comp_type, target, with_minmax=False):
        bv_idx = append_bytes(arr.tobytes(), target=target)
        acc = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": int(len(arr)),
            "type": acc_type,
        }
        if with_minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        idx = len(accessors)
        accessors.append(acc)
        return idx

    meshes = []
    nodes = []
    root_indices = []
    for nspec in nodes_spec:
        prims = []
        for mat_idx, P, N, U, I in nspec["primitives"]:
            pos_acc = add_accessor(P.astype(np.float32), "VEC3", 5126, 34962, with_minmax=True)
            nrm_acc = add_accessor(N.astype(np.float32), "VEC3", 5126, 34962)
            attrs = {"POSITION": pos_acc, "NORMAL": nrm_acc}
            if U is not None:
                attrs["TEXCOORD_0"] = add_accessor(U.astype(np.float32), "VEC2", 5126, 34962)
            if len(P) < 65535:
                idx_acc = add_accessor(I.astype(np.uint16), "SCALAR", 5123, 34963)
            else:
                idx_acc = add_accessor(I.astype(np.uint32), "SCALAR", 5125, 34963)
            prims.append({"attributes": attrs, "indices": idx_acc, "material": int(mat_idx)})
        mesh_idx = len(meshes)
        meshes.append({"name": nspec["name"], "primitives": prims})
        node_idx = len(nodes)
        nodes.append({"name": nspec["name"], "mesh": mesh_idx})
        root_indices.append(node_idx)

    pad_bin = (-len(bin_chunks)) % 4
    if pad_bin:
        bin_chunks.extend(b"\x00" * pad_bin)

    gltf = {
        "asset": {"version": "2.0", "generator": "Avatar3AssetPipeline"},
        "scene": 0,
        "scenes": [{"nodes": root_indices}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials_spec,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    if out_images:
        gltf["images"] = out_images
    if textures_spec:
        gltf["textures"] = textures_spec

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    pad_j = (-len(json_bytes)) % 4
    if pad_j:
        json_bytes += b" " * pad_j

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
    glb_bytes = (
        struct.pack("<III", 0x46546C67, 2, total_len)
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
        + struct.pack("<II", len(bin_chunks), 0x004E4942)
        + bytes(bin_chunks)
    )
    out_glb.write_bytes(glb_bytes)
    b64 = base64.b64encode(glb_bytes).decode("ascii")
    header = f"// {credit_comment}\n" if credit_comment else ""
    out_js.write_text(f"{header}window.{global_var} = '{b64}';\n", encoding="utf-8")
    print(f"Wrote {out_glb.name} ({len(glb_bytes)/1024:.1f} KB) & {out_js.name} ({len(out_js.read_bytes())/1024:.1f} KB)")


def remap_materials(doc, binary, used_mat_indices, max_img_dim=512, tex_mode="full", quality=80):
    """Build compacted materials, textures, and resized images for the used material indices."""
    mat_map = {}
    materials = []
    img_map = {}
    images = []
    tex_map = {}
    textures = []

    def copy_tex(old_tex_idx, force_png=False):
        if old_tex_idx in tex_map:
            return tex_map[old_tex_idx]
        old_tex = doc["textures"][old_tex_idx]
        src_img = old_tex["source"]
        key = (src_img, force_png)
        if key not in img_map:
            raw_bytes, mime = encode_image_resized(doc, binary, src_img, max_dim=max_img_dim, force_png=force_png, quality=quality)
            img_map[key] = len(images)
            images.append((raw_bytes, mime))
        new_t = {"source": img_map[key]}
        if "sampler" in old_tex:
            pass
        idx = len(textures)
        textures.append(new_t)
        tex_map[old_tex_idx] = idx
        return idx

    for old_mi in used_mat_indices:
        orig = doc["materials"][old_mi] if old_mi < len(doc.get("materials", [])) else {}
        pbr = dict(orig.get("pbrMetallicRoughness", {}))
        new_pbr = {
            "baseColorFactor": pbr.get("baseColorFactor", [0.85, 0.85, 0.85, 1.0]),
            "metallicFactor": float(pbr.get("metallicFactor", 0.0)),
            "roughnessFactor": float(pbr.get("roughnessFactor", 0.75)),
        }
        new_mat = {"name": orig.get("name", f"mat_{old_mi}"), "pbrMetallicRoughness": new_pbr}
        for key in ("doubleSided", "alphaMode", "alphaCutoff"):
            if key in orig:
                new_mat[key] = orig[key]
        if orig.get("name") == "Solid_Glass" or orig.get("name") == "19_-_Glass_Thin_wall":
            new_mat["pbrMetallicRoughness"]["roughnessFactor"] = 0.15
        if tex_mode != "none" and "baseColorTexture" in pbr:
            force_png = orig.get("alphaMode") == "MASK" or orig.get("alphaMode") == "BLEND"
            new_pbr["baseColorTexture"] = {"index": copy_tex(pbr["baseColorTexture"]["index"], force_png=force_png)}
        elif tex_mode == "none" and "baseColorTexture" in pbr:
            # Bake true linear RGB from the source texture so far LOD retains rich wood/charcoal/glass tones instead of white!
            src_img = doc["textures"][pbr["baseColorTexture"]["index"]]["source"]
            bv_im = doc["bufferViews"][doc["images"][src_img]["bufferView"]]
            raw_im = binary[bv_im.get("byteOffset", 0):bv_im.get("byteOffset", 0) + bv_im["byteLength"]]
            mean_srgb = np.array(Image.open(io.BytesIO(raw_im)).convert("RGB"), dtype=np.float64).mean(axis=(0, 1)) / 255.0
            lin_rgb = np.power(np.clip(mean_srgb, 0.0, 1.0), 2.2)
            base_f = new_pbr["baseColorFactor"] if "baseColorFactor" in pbr else [1.0, 1.0, 1.0, 1.0]
            new_pbr["baseColorFactor"] = [
                float(min(0.62, lin_rgb[0] * base_f[0])),
                float(min(0.60, lin_rgb[1] * base_f[1])),
                float(min(0.58, lin_rgb[2] * base_f[2])),
                float(base_f[3] if len(base_f) > 3 else 1.0),
            ]
        elif tex_mode == "none":
            # Clamp untextured bright white trims (e.g. 02_-_Default roof) to warm limestone so zenith sun doesn't clip to #ffffff
            bf = list(new_pbr["baseColorFactor"])
            new_pbr["baseColorFactor"] = [min(0.64, bf[0]), min(0.62, bf[1]), min(0.60, bf[2]), bf[3] if len(bf) > 3 else 1.0]
        if tex_mode == "full":
            for tex_field in ("normalTexture", "metallicRoughnessTexture", "occlusionTexture", "emissiveTexture"):
                if tex_field in orig and "index" in orig[tex_field]:
                    new_mat[tex_field] = {"index": copy_tex(orig[tex_field]["index"], force_png=False)}
            if "emissiveFactor" in orig:
                new_mat["emissiveFactor"] = orig["emissiveFactor"]
        mat_map[old_mi] = len(materials)
        materials.append(new_mat)

    return mat_map, materials, images, textures


def build_villa():
    print("\n=== Building Luxury Villa GLBs ===")
    doc, binary = load_glb(VILLA_SRC)
    roots = doc["scenes"][doc.get("scene", 0)]["nodes"]

    # Skip Rectangle001 & Rectangle002 giant dark slabs outside the villa
    def skip_slab(name, ni, nd):
        return name.startswith("Rectangle001") or name.startswith("Rectangle002")

    # Clamp pool depth >= -0.08 so the villa patio sits flat at y~0 on plinths without poking underground
    groups = collect_primitives_by_material(doc, binary, roots, skip_node_fn=skip_slab, flatten_min_y=-0.08)

    # Center XZ across all geometry
    all_pts = np.vstack([p[0] for plist in groups.values() for p in plist])
    cx = float((all_pts[:, 0].min() + all_pts[:, 0].max()) / 2.0)
    cz = float((all_pts[:, 2].min() + all_pts[:, 2].max()) / 2.0)
    min_y = float(all_pts[:, 1].min())
    offset = np.array([cx, min_y, cz], dtype=np.float32)

    merged_by_mat = {}
    total_tris = 0
    for mi, plist in groups.items():
        P, N, U, I = merge_group(plist, keep_uv=True)
        P = (P - offset).astype(np.float32)
        total_tris += len(I) // 3
        merged_by_mat[mi] = (P, N, U, I)

    print(f"Villa clean merged: {len(merged_by_mat)} materials, {total_tris} tris, bounds max={np.vstack([v[0] for v in merged_by_mat.values()]).max(0).round(2)}")
    used_mats = sorted(merged_by_mat.keys())

    # 1. FULL LOD (zoomed-in): 512px textures + full normals/roughness
    mat_map, mats, imgs, texs = remap_materials(doc, binary, used_mats, max_img_dim=512, tex_mode="full", quality=82)
    prims_full = [(mat_map[mi], *merged_by_mat[mi]) for mi in used_mats]
    write_glb_and_js(
        REPO / "downloaded_house_full.glb", REPO / "downloaded_house_full_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_FULL_B64",
        [{"name": "LuxuryVilla", "primitives": prims_full}],
        mats, imgs, texs,
        credit_comment="Modern Luxury Villa (Full LOD)"
    )

    # 2. MEDIUM LOD (default orbit): lightly clustered + 256px baseColor textures
    mat_map_m, mats_m, imgs_m, texs_m = remap_materials(doc, binary, used_mats, max_img_dim=256, tex_mode="base", quality=72)
    prims_med = []
    med_tris = 0
    for mi in used_mats:
        P, N, U, I = merged_by_mat[mi]
        if len(I) // 3 > 1200:
            res = cluster_primitive(P, N, U, I, cell_size=0.14, uv_buckets=12)
            if res:
                P, N, U, I = res
        med_tris += len(I) // 3
        prims_med.append((mat_map_m[mi], P, N, U, I))
    print(f"Villa medium LOD tris={med_tris}")
    write_glb_and_js(
        REPO / "downloaded_house_optimized.glb", REPO / "downloaded_house_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_B64",
        [{"name": "LuxuryVilla", "primitives": prims_med}],
        mats_m, imgs_m, texs_m,
        credit_comment="Modern Luxury Villa (Optimized LOD)"
    )

    # 3. FAR LOD: coarse clustered silhouette with material colors only
    mat_map_f, mats_f, imgs_f, texs_f = remap_materials(doc, binary, used_mats, tex_mode="none")
    prims_far = []
    far_tris = 0
    for mi in used_mats:
        P, N, U, I = merged_by_mat[mi]
        res = cluster_primitive(P, N, None, I, cell_size=0.65, uv_buckets=0)
        if res:
            Pf, Nf, _, If = res
            far_tris += len(If) // 3
            prims_far.append((mat_map_f[mi], Pf, Nf, None, If))
    print(f"Villa far LOD tris={far_tris}")
    write_glb_and_js(
        REPO / "downloaded_house_far.glb", REPO / "downloaded_house_far_data.js",
        "AVATAR3_DOWNLOADED_HOUSE_FAR_B64",
        [{"name": "LuxuryVillaFar", "primitives": prims_far}],
        mats_f, imgs_f, texs_f,
        credit_comment="Modern Luxury Villa (Far LOD)"
    )

    (REPO / "downloaded_house_credit.json").write_text(json.dumps({
        "title": "Modern Luxury Villa House",
        "source": "modern_luxury_villa_house_building_design.glb",
        "originalTriangles": 58164,
        "optimizedTriangles": med_tris,
        "farTriangles": far_tris,
        "optimization": "Removed oversized ground slab, merged 211 meshes by material, resized textures, generated 3 LODs"
    }, indent=2) + "\n", encoding="utf-8")


def build_tree():
    print("\n=== Building Realistic High-Poly Tree GLB ===")
    doc, binary = load_glb(TREE_SRC)
    roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
    groups = collect_primitives_by_material(doc, binary, roots)

    all_pts = np.vstack([p[0] for plist in groups.values() for p in plist])
    cx = float((all_pts[:, 0].min() + all_pts[:, 0].max()) / 2.0)
    cz = float((all_pts[:, 2].min() + all_pts[:, 2].max()) / 2.0)
    min_y = float(all_pts[:, 1].min())
    offset = np.array([cx, min_y, cz], dtype=np.float32)

    # Optimize Tree bark via UV-preserving vertex clustering (~175k -> ~10k tris)
    # Optimize Leaves by striding whole leaf cards if quad-structured (every 2nd quad)
    used_mats = sorted(groups.keys())
    mat_map, mats, imgs, texs = remap_materials(doc, binary, used_mats, max_img_dim=384, tex_mode="base", quality=78)

    tree_prims = []
    for mi in used_mats:
        mname = doc["materials"][mi].get("name", "")
        P, N, U, I = merge_group(groups[mi], keep_uv=True)
        P = (P - offset).astype(np.float32)
        orig_tris = len(I) // 3
        if "Leaves" in mname:
            # Deepen & saturate pale eucalyptus foliage into natural lush green so lighting doesn't wash it white
            l_tex_idx = mats[mat_map[mi]]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
            l_img_idx = texs[l_tex_idx]["source"]
            l_bytes, _ = imgs[l_img_idx]
            pil_leaf = Image.open(io.BytesIO(l_bytes)).convert("RGBA")
            arr_leaf = np.array(pil_leaf, dtype=np.float32)
            rgb = arr_leaf[:, :, :3]
            luma = rgb.mean(axis=2, keepdims=True)
            sat = np.clip(luma + (rgb - luma) * 1.75, 0, 255)
            sat[:, :, 0] *= 0.36
            sat[:, :, 1] *= 0.72
            sat[:, :, 2] *= 0.30
            alpha_ch = arr_leaf[:, :, 3]
            # Fill transparent padding with matching dark forest green to prevent white/black bilinear mipmap halos at distance
            transparent_mask = alpha_ch < 24
            sat[transparent_mask] = [32.0, 74.0, 28.0]
            arr_leaf[:, :, :3] = np.clip(sat, 0, 255)
            buf_leaf = io.BytesIO()
            Image.fromarray(arr_leaf.astype(np.uint8), "RGBA").save(buf_leaf, format="PNG", optimize=True)
            imgs[l_img_idx] = (buf_leaf.getvalue(), "image/png")

            mats[mat_map[mi]]["pbrMetallicRoughness"]["baseColorFactor"] = [0.46, 0.70, 0.36, 1.0]
            mats[mat_map[mi]]["pbrMetallicRoughness"]["roughnessFactor"] = 0.96
            mats[mat_map[mi]]["doubleSided"] = True
            mats[mat_map[mi]]["alphaMode"] = "MASK"
            mats[mat_map[mi]]["alphaCutoff"] = 0.28
            tri = I.reshape(-1, 3)
            if len(tri) >= 12000:
                n_quads = len(tri) // 2
                quads = tri[:n_quads * 2].reshape(n_quads, 2, 3)
                keep_q = np.arange(n_quads) % 3 != 2
                tri = quads[keep_q].reshape(-1, 3)
                used, remap = np.unique(tri.ravel(), return_inverse=True)
                P = P[used]; N = N[used]; U = U[used]; I = remap.astype(np.uint32)
            print(f"  Leaves: {orig_tris} -> {len(I)//3} tris")
            tree_prims.append((mat_map[mi], P, N, U, I))
        else:
            res = cluster_primitive(P, N, U, I, cell_size=0.32, uv_buckets=1)
            Pt, Nt, Ut, It = res
            print(f"  Trunk/Bark '{mname}': {orig_tris} -> {len(It)//3} tris")
            tree_prims.append((mat_map[mi], Pt, Nt, Ut, It))

    write_glb_and_js(
        REPO / "downloaded_trees.glb", REPO / "downloaded_trees_data.js",
        "AVATAR3_TREES_B64",
        [{"name": "RealisticTree", "primitives": tree_prims}],
        mats, imgs, texs,
        credit_comment="Realistic High-Poly Eucalyptus Tree (Optimized)"
    )
    (REPO / "downloaded_trees_credit.json").write_text(json.dumps({
        "title": "Realistic High-Poly Tree",
        "source": "realistic_high_poly_tree.glb",
        "originalTriangles": 199814,
        "optimization": "UV-preserving bark simplification, leaf-card preserving subsample, 512px textures"
    }, indent=2) + "\n", encoding="utf-8")


def build_roads():
    print("\n=== Building Modular Road Pack GLB ===")
    doc, binary = load_glb(ROADS_SRC)
    # Extract clean modules by exact node index found in inspection:
    # 3: 'Plane' (2.0 x 4.6 dashed 2-lane straight)
    # 14: 'Plane.001' (2.0 x 4.6 solid line 2-lane straight)
    # 31: 'Plane.006' (8.6 x 8.6 4-way intersection w/ crosswalks)
    # 92: 'Plane.015' (8.6 x 6.6 T-junction w/ crosswalks)
    # 67: 'Plane.010' (2.0 x 6.6 4-lane straight for spine/entrance)
    module_specs = [
        ("RoadStraight", 3),
        ("RoadStraightSolid", 14),
        ("Road4Way", 31),
        ("RoadTJunction", 92),
        ("RoadWide", 67),
    ]

    extracted = []
    used_mats = set()
    for alias, ni in module_specs:
        groups = collect_primitives_by_material(doc, binary, [ni])
        all_pts = np.vstack([p[0] for plist in groups.values() for p in plist])
        cx = float((all_pts[:, 0].min() + all_pts[:, 0].max()) / 2.0)
        cz = float((all_pts[:, 2].min() + all_pts[:, 2].max()) / 2.0)
        min_y = float(all_pts[:, 1].min())
        # Note: RootNode had scale 0.01 in GLB? Wait: when walking subtree [ni], let's check world scale vs node[ni]!
        # Check span: if span is > 100 (e.g. 200x460), scale by 0.01 to match meters (2.0x4.6)!
        span_x = float(np.ptp(all_pts[:, 0]))
        sc = 0.01 if span_x > 50.0 else 1.0
        offset = np.array([cx, min_y, cz], dtype=np.float32)
        mod_prims = []
        for mi, plist in groups.items():
            P, N, U, I = merge_group(plist, keep_uv=True)
            P = ((P - offset) * sc).astype(np.float32)
            # Align T-junction bar centerline (z = -1.00 before shift) to (x=0, z=0)
            if alias == "RoadTJunction":
                P[:, 2] += 1.00
            # Lift decal1 slightly above asphalt (e.g. +0.004m) to eliminate any z-fighting in Three.js
            mname = doc["materials"][mi].get("name", "")
            if mname == "decal1":
                P[:, 1] += 0.004
            elif mname == "material_8":
                P[:, 1] += 0.001
            mod_prims.append((mi, P, N, U, I))
            used_mats.add(mi)
        all_p2 = np.vstack([p[1] for p in mod_prims])
        print(f"  {alias}: size={np.ptp(all_p2, axis=0).round(2)}, prims={len(mod_prims)}")
        extracted.append((alias, mod_prims))

    used_list = sorted(used_mats)
    mat_map, mats, imgs, texs = remap_materials(doc, binary, used_list, max_img_dim=512, tex_mode="base", quality=82)
    nodes_spec = []
    for alias, mod_prims in extracted:
        remapped = [(mat_map[mi], P, N, U, I) for mi, P, N, U, I in mod_prims]
        nodes_spec.append({"name": alias, "primitives": remapped})

    write_glb_and_js(
        REPO / "downloaded_roads.glb", REPO / "downloaded_roads_data.js",
        "AVATAR3_ROADS_B64",
        nodes_spec,
        mats, imgs, texs,
        credit_comment="Modular Road Pack (Straight, T-Junction, 4-Way, Wide)"
    )
    (REPO / "downloaded_roads_credit.json").write_text(json.dumps({
        "title": "Large Modular Pack of Roads",
        "source": "large_modular_pack_of_russian_roads.glb",
        "modules": [s[0] for s in module_specs],
        "optimization": "Extracted 5 clean road/intersection modules, normalized meters scale, raised decals 4mm to prevent Z-fighting"
    }, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build_villa()
    build_tree()
    build_roads()
