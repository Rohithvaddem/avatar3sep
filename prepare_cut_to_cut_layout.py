import base64
import io
import json
import math
import re
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, spatial

REPO = Path(r"C:\aspirohith\avatar3sep")
ROADS_PACK = Path(r"C:\Users\varsh\Downloads\large_modular_pack_of_russian_roads.glb")
OUT_CHECK = Path(r"C:\Users\varsh\.gemini\antigravity\brain\cc594b11-554f-4ca4-84e0-cf237b6b702e\scratch")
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


def get_road_textures():
    """Extract crisp asphalt (material_8 / img 13) and curb (bord / img 2) textures from the road pack GLB."""
    doc, binary = load_glb(ROADS_PACK)
    # mat[8] material_8 -> img[13] (1024x1024 clean dark textured asphalt)
    # mat[1] bord -> img[2] (256x64 concrete curb)
    def extract_img(img_idx, max_dim=512, quality=85):
        im_def = doc["images"][img_idx]
        bv = doc["bufferViews"][im_def["bufferView"]]
        raw = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        pil = Image.open(io.BytesIO(raw)).convert("RGB")
        if max(pil.size) > max_dim:
            sc = max_dim / max(pil.size)
            pil = pil.resize((max(4, int(round(pil.width * sc))), max(4, int(round(pil.height * sc)))), Image.LANCZOS)
        # Slightly darken asphalt slightly so contrast vs white lane lines & curbs is crisp without glare
        if img_idx == 13:
            a = np.array(pil, dtype=np.float32) * 0.62
            pil = Image.fromarray(a.clip(0, 255).astype(np.uint8), "RGB")
        buf = io.BytesIO()
        pil.save(buf, format="JPEG", quality=quality, optimize=True)
        return buf.getvalue(), "image/jpeg"

    asphalt_jpg = extract_img(13, max_dim=512, quality=85)
    curb_jpg = extract_img(2, max_dim=256, quality=85)
    return asphalt_jpg, curb_jpg


def marching_squares_contours(mask_bool):
    """Extract ordered closed contour loops from binary mask (2D numpy bool HxW) at resolution pixels."""
    H, W = mask_bool.shape
    # Pad by 1 pixel of False so all loops close cleanly inside grid
    M = np.pad(mask_bool.astype(np.uint8), 1, mode="constant", constant_values=0)
    # Collect boundary directed edges on pixel corners (y in 0..H+1, x in 0..W+1)
    # A pixel (r, c) spans [c, c+1] x [r, r+1]. If M[r,c]==1:
    # trace boundary keeping M==1 on the RIGHT (or LEFT):
    # Top edge (M[r-1,c]==0): (c, r) -> (c+1, r)
    # Right edge (M[r,c+1]==0): (c+1, r) -> (c+1, r+1)
    # Bottom edge (M[r+1,c]==0): (c+1, r+1) -> (c, r+1)
    # Left edge (M[r,c-1]==0): (c, r+1) -> (c, r)
    inside = M > 0
    edge_map = {}  # start_pt -> list of end_pts
    def add_edge(a, b):
        edge_map.setdefault(a, []).append(b)

    top = inside & (~np.roll(inside, 1, axis=0))
    right = inside & (~np.roll(inside, -1, axis=1))
    bot = inside & (~np.roll(inside, -1, axis=0))
    left = inside & (~np.roll(inside, 1, axis=1))

    rs, cs = np.where(top)
    for r, c in zip(rs.tolist(), cs.tolist()): add_edge((c, r), (c + 1, r))
    rs, cs = np.where(right)
    for r, c in zip(rs.tolist(), cs.tolist()): add_edge((c + 1, r), (c + 1, r + 1))
    rs, cs = np.where(bot)
    for r, c in zip(rs.tolist(), cs.tolist()): add_edge((c + 1, r + 1), (c, r + 1))
    rs, cs = np.where(left)
    for r, c in zip(rs.tolist(), cs.tolist()): add_edge((c, r + 1), (c, r))

    loops = []
    for start in list(edge_map.keys()):
        while edge_map.get(start):
            loop = [start]
            curr = edge_map[start].pop()
            prev_dir = (curr[0] - start[0], curr[1] - start[1])
            while curr != start:
                loop.append(curr)
                nxts = edge_map.get(curr)
                if not nxts:
                    break
                if len(nxts) == 1:
                    nxt = nxts.pop()
                else:
                    # Right-turn preference keeps regions separated without self-crossing
                    best_i = 0
                    best_score = -9
                    for k, cand in enumerate(nxts):
                        d = (cand[0] - curr[0], cand[1] - curr[1])
                        # cross < 0 is right turn on image coords (y down)
                        cross = prev_dir[0] * d[1] - prev_dir[1] * d[0]
                        dot = prev_dir[0] * d[0] + prev_dir[1] * d[1]
                        score = 3 if cross > 0 else (2 if dot > 0 else 1)
                        if score > best_score:
                            best_score = score; best_i = k
                    nxt = nxts.pop(best_i)
                prev_dir = (nxt[0] - curr[0], nxt[1] - curr[1])
                curr = nxt
            if len(loop) >= 8:
                loops.append(np.array(loop, dtype=np.float64) - 1.0)
    return loops


def chaikin_smooth(pts, passes=2):
    out = pts.copy()
    for _ in range(passes):
        p0 = out
        p1 = np.roll(out, -1, axis=0)
        q = 0.75 * p0 + 0.25 * p1
        r = 0.25 * p0 + 0.75 * p1
        merged = np.empty((len(out) * 2, 2), dtype=np.float64)
        merged[0::2] = q
        merged[1::2] = r
        out = merged
    return out


def rdp_closed(pts, eps=0.6):
    """Simplify closed polyline while keeping curvature accuracy."""
    # Iterative perpendicular-distance decimation keeping max error < eps
    keep = [pts[0]]
    for i in range(1, len(pts)):
        # always check chord from keep[-1] to pts[i+1]
        if i == len(pts) - 1:
            keep.append(pts[i])
            continue
        a = keep[-1]; b = pts[i + 1]; p = pts[i]
        ab = b - a
        l2 = ab[0]*ab[0] + ab[1]*ab[1]
        if l2 < 1e-8:
            continue
        dist = abs(ab[0]*(a[1]-p[1]) - ab[1]*(a[0]-p[0])) / math.sqrt(l2)
        seg_len = math.hypot(p[0]-a[0], p[1]-a[1])
        if dist > eps or seg_len > 6.0:
            keep.append(p)
    return np.array(keep, dtype=np.float64)


def resample_loop(pts, max_step=3.2):
    """Ensure no edge exceeds max_step px so constrained Delaunay follows every boundary exactly."""
    out = []
    n = len(pts)
    for i in range(n):
        a = pts[i]; b = pts[(i + 1) % n]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, int(math.ceil(L / max_step)))
        for s in range(k):
            t = s / k
            out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    return np.array(out, dtype=np.float64)


def main():
    # 1. Decode clean original ground image (Note: prefer avatar3_satellite_overlay-park1.svg original base image so we start from pristine crisp source!)
    svg_txt = (REPO / "avatar3_satellite_overlay-park1.svg").read_text(encoding="utf-8")
    # The first <image> in SVG is the clean base layout! Wait: the second <image clip-path="url(#park)"> pasted Park-1 grass patch!
    # Wait: let's rasterize both or check avatar3_texture_data.js (which has the exact 2500x1406 composite already!)
    tex_js = (REPO / "avatar3_texture_data.js").read_text(encoding="utf-8")
    raw_webp = base64.b64decode(re.search(r"base64,([A-Za-z0-9+/=]+)", tex_js).group(1))
    pil_base = Image.open(io.BytesIO(raw_webp)).convert("RGBA")
    arr = np.array(pil_base)
    H, W = arr.shape[:2]
    alpha = arr[:, :, 3] > 180

    # 2. Extract Pixel-Exact Road Asphalt Mask & Smooth It
    R, G, B = arr[:, :, 0].astype(np.int16), arr[:, :, 1].astype(np.int16), arr[:, :, 2].astype(np.int16)
    is_dark = alpha & (R < 65) & (G < 65) & (B < 65) & (np.abs(R - B) < 18)

    yy, xx = np.ogrid[-6:7, -6:7]
    disk6 = (xx*xx + yy*yy) <= 36
    road_clean = ndimage.binary_opening(is_dark, structure=disk6)

    yy2, xx2 = np.ogrid[-4:5, -4:5]
    disk4 = (xx2*xx2 + yy2*yy2) <= 18
    road_clean = ndimage.binary_closing(road_clean, structure=disk4)

    # Smooth edges against tiny tree leaves sticking into road edges
    yy5, xx5 = np.ogrid[-5:6, -5:6]
    disk5 = (xx5*xx5 + yy5*yy5) <= 25
    road_clean = ndimage.binary_closing(road_clean, structure=disk5)
    road_clean = ndimage.binary_opening(road_clean, structure=disk4)

    lbl, ncomp = ndimage.label(road_clean)
    main_lbl = lbl[int(890), int(1250)]
    if main_lbl == 0:
        sizes = np.bincount(lbl.ravel()); sizes[0] = 0
        main_lbl = int(np.argmax(sizes))
    road_mask = (lbl == main_lbl)
    # Dilate 1.5px to sit right up against plot borders seamlessly
    yy1, xx1 = np.ogrid[-1:2, -1:2]
    road_mask = ndimage.binary_dilation(road_mask, structure=(xx1*xx1 + yy1*yy1 <= 2))
    print(f"Smoothed road_mask: {road_mask.sum()} px")

    # 3. Extract Pixel-Exact Cut-to-Cut Park Grass Masks & Replace ONLY Park Graphics/Text on Layout Texture
    def w2px(pts):
        return [(int(round((x/LAYOUT_W + 0.5)*(W-1))), int(round((z/LAYOUT_H + 0.5)*(H-1)))) for x, z in pts]

    # Keep road curb crisp along property edges and refine Park-1..4 boundaries smoothly right up to the property edge
    park_Polys = {
        "Park-1": [(75.0, 2.0), (92.0, -5.0), (92.0, 10.5), (79.5, 14.5)],
        "Park-2": [(-64.0, 20.5), (-43.5, 22.0), (-43.5, 47.2), (-50.5, 45.2), (-56.0, 40.2), (-60.2, 33.2)],
        "Park-3": [(-78.5, -34.5), (-59.0, -34.5), (-59.0, 16.5), (-65.4, 16.2), (-71.2, -1.5), (-76.5, -20.5)],
        "Park-4": [(-94.8, -59.5), (-74.5, -59.5), (-74.5, -37.5), (-81.5, -37.5), (-88.8, -49.5)],
    }

    # Build smooth natural high-res park grass canvas (2500 x 1406) without harsh blocky stripes
    rng = np.random.default_rng(42)
    low_noise = ndimage.gaussian_filter(rng.normal(0.0, 1.0, (H // 8 + 1, W // 8 + 1)), sigma=3.5)
    fine_noise = ndimage.gaussian_filter(rng.normal(0.0, 1.0, (H, W)), sigma=1.8)
    up_low = np.array(Image.fromarray(((low_noise - low_noise.min()) / np.ptp(low_noise) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), dtype=np.float32) / 255.0 - 0.5
    grass_r = np.clip(58.0 + up_low * 16.0 + fine_noise * 4.5, 36, 90)
    grass_g = np.clip(124.0 + up_low * 24.0 + fine_noise * 6.5, 92, 160)
    grass_b = np.clip(48.0 + up_low * 12.0 + fine_noise * 3.5, 32, 74)
    grass_rgb = np.stack([grass_r, grass_g, grass_b], axis=2)

    # Clear stray exterior black bar if present outside East entrance gate (c > 2360)
    if (arr[:, 2360:, 3] > 200).any():
        black_ext = (arr[:, :, 3] > 200) & (arr[:, :, 0] < 35) & (arr[:, :, 1] < 35) & (arr[:, :, 2] < 35)
        black_ext[:, :2355] = False
        arr[black_ext, 3] = 0
        alpha = arr[:, :, 3] > 180

    dist_outside_alpha = ndimage.distance_transform_edt(alpha)
    road_plus_curb = ndimage.binary_dilation(road_mask, structure=(xx2*xx2 + yy2*yy2 <= 6))

    total_park_mask = np.zeros((H, W), dtype=np.float32)
    for name, pts in park_Polys.items():
        m_im = Image.new("L", (W, H), 0)
        ImageDraw.Draw(m_im).polygon(w2px(pts), fill=255)
        pm = (np.array(m_im) > 128) & alpha & (~road_plus_curb) & (dist_outside_alpha > 1.5)
        pm = ndimage.binary_fill_holes(pm)
        # Morphological closing smooths out any jagged palm leaf bites along the west border!
        pm = ndimage.binary_closing(pm, structure=disk6) & alpha & (~road_plus_curb)
        feather = ndimage.gaussian_filter(pm.astype(np.float32), sigma=1.0)
        feather *= (~road_mask) * alpha
        total_park_mask = np.maximum(total_park_mask, feather)

    # Also add subtle ambient edge darkening along park perimeter for depth
    out_arr = arr.copy().astype(np.float32)
    out_arr[:, :, :3] = out_arr[:, :, :3] * (1.0 - total_park_mask[:, :, None]) + grass_rgb * total_park_mask[:, :, None]
    clean_pil = Image.fromarray(np.clip(out_arr, 0, 255).astype(np.uint8), "RGBA")

    # 4. Write clean WebP layout texture back to avatar3_texture_data.js AND avatar3_local_layout.js
    buf_webp = io.BytesIO()
    clean_pil.save(buf_webp, format="WEBP", quality=88, method=6)
    b64_webp = base64.b64encode(buf_webp.getvalue()).decode("ascii")
    (REPO / "avatar3_texture_data.js").write_text(
        f'const AVATAR3_LAYOUT_TEXTURE_B64 = "data:image/webp;base64,{b64_webp}";\n',
        encoding="utf-8"
    )
    svg_clean = f'<svg xmlns="http://www.w3.org/2000/svg" width="2500" height="1406" viewBox="0 0 2500 1406"><image width="2500" height="1406" href="data:image/webp;base64,{b64_webp}"/></svg>'
    svg_b64 = base64.b64encode(svg_clean.encode("utf-8")).decode("ascii")
    (REPO / "avatar3_local_layout.js").write_text(
        f'// Embedded SVG layout with clean cut-to-cut green park lawns.\nwindow.AVATAR3_LAYOUT_SVG_DATA = "data:image/svg+xml;base64,{svg_b64}";\n',
        encoding="utf-8"
    )
    print(f"Updated avatar3_texture_data.js ({len(b64_webp)/1024:.1f} KB b64) & avatar3_local_layout.js")

    # 5. Build Cut-to-Cut 3D Road + Curb + Centerline GLB (`downloaded_roads.glb`)!
    # Downsample road_mask 2x -> 1250 x 703 (0.20m per px); DO NOT binary_fill_holes because plot blocks 186-167 and 166-147 are enclosed holes!
    small_mask = np.array(Image.fromarray(road_mask.astype(np.uint8) * 255).resize((W // 2, H // 2), Image.BILINEAR)) > 127
    loops = marching_squares_contours(small_mask)
    print(f"Extracted {len(loops)} road contour loops")

    def px2world(pt):
        # small_mask grid (0..W/2, 0..H/2) -> world (X, Z)
        return np.stack([(pt[:, 0] / (W / 2.0) - 0.5) * LAYOUT_W, (pt[:, 1] / (H / 2.0) - 0.5) * LAYOUT_H], axis=1)

    smooth_loops_w = []
    boundary_pts_w = []
    curb_positions = []
    curb_normals = []
    curb_uvs = []
    curb_indices = []
    curb_voff = 0

    for loop in loops:
        # Reverse Chaikin bug prevented: use chaikin_smooth -> rdp_closed -> resample_loop
        sm = chaikin_smooth(loop, passes=2)
        simp = rdp_closed(sm, eps=0.35)
        if len(simp) < 6:
            continue
        res = resample_loop(simp, max_step=2.5)  # ~0.50m spacing along boundary in 2x downsampled px (2.5px = 0.5m)
        wpts = px2world(res)
        smooth_loops_w.append(wpts)
        boundary_pts_w.append(wpts)

        # Build continuous 0.22m-wide beveled concrete curb ribbon (inside+outside along every road edge!)
        n = len(wpts)
        cum_d = 0.0
        curb_half = 0.14
        for i in range(n):
            p = wpts[i]
            p_prev = wpts[(i - 1) % n]
            p_next = wpts[(i + 1) % n]
            t_dir = p_next - p_prev
            tl = math.hypot(t_dir[0], t_dir[1]) or 1.0
            tx, tz = t_dir[0] / tl, t_dir[1] / tl
            # Outward/inward normal in XZ
            nx, nz = tz, -tx
            # Lower outer, raised flat top, inner edge sitting flush on asphalt y=0.002..0.024
            # Check small 0.2m offset inside/outside so curb sits cleanly on road boundary
            v0 = [p[0] - nx * curb_half, 0.000, p[1] - nz * curb_half]
            v1 = [p[0] - nx * (curb_half * 0.45), 0.022, p[1] - nz * (curb_half * 0.45)]
            v2 = [p[0] + nx * (curb_half * 0.45), 0.022, p[1] + nz * (curb_half * 0.45)]
            v3 = [p[0] + nx * curb_half, 0.000, p[1] + nz * curb_half]
            curb_positions.extend([v0, v1, v2, v3])
            curb_normals.extend([[-nx*0.6, 0.8, -nz*0.6], [0, 1, 0], [0, 1, 0], [nx*0.6, 0.8, nz*0.6]])
            curb_uvs.extend([[cum_d * 0.5, 0.0], [cum_d * 0.5, 0.35], [cum_d * 0.5, 0.65], [cum_d * 0.5, 1.0]])
            cum_d += math.hypot(p_next[0] - p[0], p_next[1] - p[1])

        for i in range(n):
            a = curb_voff + i * 4
            b = curb_voff + ((i + 1) % n) * 4
            for k in range(3):
                curb_indices.extend([a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1])
        curb_voff += n * 4

    # Interior Delaunay points strictly inside small_mask and >= 3.2px (0.64m) away from edges
    dist_in = ndimage.distance_transform_edt(small_mask)
    int_pts = []
    step_g = 8  # ~1.6m grid inside wide avenues
    for r in range(0, small_mask.shape[0], step_g):
        for c in range(0, small_mask.shape[1], step_g):
            if dist_in[r, c] > 3.2:
                int_pts.append([(c / (W / 2.0) - 0.5) * LAYOUT_W, (r / (H / 2.0) - 0.5) * LAYOUT_H])

    all_b = np.vstack(boundary_pts_w)
    all_pts = np.vstack([all_b, np.array(int_pts, dtype=np.float64)]) if int_pts else all_b
    tri = spatial.Delaunay(all_pts)

    # Filter triangles: check centroid AND 3 edge midpoints lie inside slightly dilated small_mask
    sm_dil = ndimage.binary_dilation(small_mask, iterations=1)
    simplices = tri.simplices
    tpts = all_pts[simplices]  # (N, 3, 2)
    centroids = tpts.mean(axis=1)
    m01 = (tpts[:, 0] + tpts[:, 1]) * 0.5
    m12 = (tpts[:, 1] + tpts[:, 2]) * 0.5
    m20 = (tpts[:, 2] + tpts[:, 0]) * 0.5

    def inside_mask(xy):
        cx = np.clip(np.round((xy[:, 0] / LAYOUT_W + 0.5) * (W / 2.0)).astype(int), 0, W // 2 - 1)
        rz = np.clip(np.round((xy[:, 1] / LAYOUT_H + 0.5) * (H / 2.0)).astype(int), 0, H // 2 - 1)
        return sm_dil[rz, cx]

    keep_t = inside_mask(centroids) & inside_mask(m01) & inside_mask(m12) & inside_mask(m20)
    asphalt_tris = simplices[keep_t].astype(np.uint32)
    used_v, remap = np.unique(asphalt_tris.ravel(), return_inverse=True)
    asph_xy = all_pts[used_v]
    asph_pos = np.column_stack([asph_xy[:, 0], np.zeros(len(asph_xy)), asph_xy[:, 1]]).astype(np.float32)
    asph_nrm = np.tile([0.0, 1.0, 0.0], (len(asph_xy), 1)).astype(np.float32)
    asph_uv = (asph_xy / 3.8).astype(np.float32)
    # Fix triangle winding in Three.js so normal points +Y UP (cross of (v1-v0) x (v2-v0) has y > 0):
    at = remap.reshape(-1, 3)
    p0, p1, p2 = asph_pos[at[:, 0]], asph_pos[at[:, 1]], asph_pos[at[:, 2]]
    ny = (p1[:, 2] - p0[:, 2]) * (p2[:, 0] - p0[:, 0]) - (p1[:, 0] - p0[:, 0]) * (p2[:, 2] - p0[:, 2])
    flip = ny < 0
    at[flip] = at[flip][:, [0, 2, 1]]
    asph_idx = at.ravel().astype(np.uint32)

    print(f"Asphalt mesh: {len(asph_pos)} verts, {len(asph_idx)//3} tris; Curbs: {len(curb_positions)} verts, {len(curb_indices)//3} tris")

    # 6. Build crisp White Dashed Centerlines & Zebra Crosswalks cleanly inside road_mask!
    lane_pos, lane_nrm, lane_uv, lane_idx = [], [], [], []
    lv = 0
    def add_quad_xz(cx, cz, ux, uz, half_len, half_w, y=0.004):
        nonlocal lv
        vx, vz = -uz, ux
        pts = [
            [cx - ux * half_len - vx * half_w, y, cz - uz * half_len - vz * half_w],
            [cx + ux * half_len - vx * half_w, y, cz + uz * half_len - vz * half_w],
            [cx + ux * half_len + vx * half_w, y, cz + uz * half_len + vz * half_w],
            [cx - ux * half_len + vx * half_w, y, cz - uz * half_len + vz * half_w],
        ]
        lane_pos.extend(pts)
        lane_nrm.extend([[0, 1, 0]] * 4)
        lane_uv.extend([[0, 0], [1, 0], [1, 1], [0, 1]])
        # Counter-clockwise viewed from +Y
        lane_idx.extend([lv, lv + 3, lv + 2, lv, lv + 2, lv + 1])
        lv += 4

    # Dash segments along all road centerlines (strictly inside eroded road_mask so stripes stop cleanly at ends/intersections!)
    eroded_center = ndimage.binary_erosion(small_mask, structure=np.ones((9, 9)))
    def is_safe_center(wx, wz):
        c = int(np.clip(round((wx / LAYOUT_W + 0.5) * (W / 2.0)), 0, W // 2 - 1))
        r = int(np.clip(round((wz / LAYOUT_H + 0.5) * (H / 2.0)), 0, H // 2 - 1))
        return bool(eroded_center[r, c])

    VX = {"V0": -73.60, "V1": -57.65, "V2": -41.95, "V3": -25.95, "V4": -10.00, "V5": 5.90, "V6": 23.10, "V7": 41.10}
    HZ = {"H1": -36.25, "H2": 18.45}
    junctions = [
        (VX["V1"], HZ["H1"]), (VX["V2"], HZ["H1"]), (VX["V3"], HZ["H1"]),
        (VX["V1"], HZ["H2"]), (VX["V2"], HZ["H2"]), (VX["V3"], HZ["H2"]),
        (VX["V4"], HZ["H2"]), (VX["V5"], HZ["H2"]), (VX["V6"], HZ["H2"]), (VX["V7"], HZ["H2"])
    ]
    def near_junc(wx, wz):
        return any(math.hypot(wx - jx, wz - jz) < 3.6 for jx, jz in junctions)

    stripe_lines = [
        (VX["V0"], -57.5, VX["V0"], HZ["H1"] - 3.6),
        (VX["V1"], -57.5, VX["V1"], 17.5),
        (VX["V2"], -57.5, VX["V2"], 45.2),
        (VX["V3"], -35.5, VX["V3"], 53.8),
        (VX["V4"], -30.5, VX["V4"], 56.8),
        (VX["V5"], -30.5, VX["V5"], 55.2),
        (VX["V6"], -30.5, VX["V6"], 50.6),
        (VX["V7"], -31.0, VX["V7"], 45.8),
        (-77.5, HZ["H1"], VX["V3"], HZ["H1"]),
        (VX["V1"], HZ["H2"], VX["V7"], HZ["H2"]),
        (VX["V7"] + 1.5, 18.2, 91.5, -6.2),
        (73.4, 5.8, 76.6, 11.8),
    ]
    for x0, z0, x1, z1 in stripe_lines:
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        ux, uz = dx / L, dz / L
        d = 1.2
        while d < L - 1.2:
            wx, wz = x0 + ux * d, z0 + uz * d
            if is_safe_center(wx, wz) and not near_junc(wx, wz):
                add_quad_xz(wx, wz, ux, uz, 0.72, 0.085, y=0.004)
            d += 2.6

    # Zebra crosswalk bars at 4-way & T intersections
    for jx, jz in junctions:
        for dx, dz in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
            bx, bz = jx + dx * 3.1, jz + dz * 3.1
            if is_safe_center(bx, bz):
                # Crosswalk bars parallel to arm direction dx, dz spaced perpendicular across road width
                px, pz = -dz, dx
                for off in (-1.05, -0.63, -0.21, 0.21, 0.63, 1.05):
                    add_quad_xz(bx + px * off, bz + pz * off, dx, dz, 0.55, 0.12, y=0.005)

    # 7. Write downloaded_roads.glb & downloaded_roads_data.js
    asphalt_jpg, curb_jpg = get_road_textures()
    materials = [
        {
            "name": "RoadAsphalt",
            "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 0.90},
        },
        {
            "name": "RoadCurb",
            "pbrMetallicRoughness": {"baseColorFactor": [0.92, 0.92, 0.90, 1.0], "baseColorTexture": {"index": 1}, "metallicFactor": 0.0, "roughnessFactor": 0.85},
        },
        {
            "name": "RoadPaint",
            "pbrMetallicRoughness": {"baseColorFactor": [0.90, 0.90, 0.88, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.78},
        },
    ]
    bin_chunks = bytearray(); buffer_views = []; accessors = []; images = []; textures = []
    def append_bytes(raw_b, target=None):
        pad = (-len(bin_chunks)) % 4
        if pad: bin_chunks.extend(b"\x00" * pad)
        off = len(bin_chunks); bin_chunks.extend(raw_b)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw_b)}
        if target: bv["target"] = target
        idx = len(buffer_views); buffer_views.append(bv)
        return idx
    for img_bytes, mime in (asphalt_jpg, curb_jpg):
        bv_i = append_bytes(img_bytes)
        textures.append({"sampler": 0, "source": len(images)})
        images.append({"bufferView": bv_i, "mimeType": mime})

    def add_acc(a, t, c, tgt, mm=False):
        bvi = append_bytes(a.tobytes(), tgt)
        acc = {"bufferView": bvi, "componentType": c, "count": int(len(a)), "type": t}
        if mm: acc["min"] = [float(x) for x in a.min(0)]; acc["max"] = [float(x) for x in a.max(0)]
        idx = len(accessors); accessors.append(acc); return idx

    prims = [
        {"attributes": {
            "POSITION": add_acc(asph_pos, "VEC3", 5126, 34962, True),
            "NORMAL": add_acc(asph_nrm, "VEC3", 5126, 34962),
            "TEXCOORD_0": add_acc(asph_uv, "VEC2", 5126, 34962),
        }, "indices": add_acc(asph_idx.astype(np.uint32), "SCALAR", 5125, 34963), "material": 0},
        {"attributes": {
            "POSITION": add_acc(np.array(curb_positions, dtype=np.float32), "VEC3", 5126, 34962, True),
            "NORMAL": add_acc(np.array(curb_normals, dtype=np.float32), "VEC3", 5126, 34962),
            "TEXCOORD_0": add_acc(np.array(curb_uvs, dtype=np.float32), "VEC2", 5126, 34962),
        }, "indices": add_acc(np.array(curb_indices, dtype=np.uint32), "SCALAR", 5125, 34963), "material": 1},
        {"attributes": {
            "POSITION": add_acc(np.array(lane_pos, dtype=np.float32), "VEC3", 5126, 34962, True),
            "NORMAL": add_acc(np.array(lane_nrm, dtype=np.float32), "VEC3", 5126, 34962),
            "TEXCOORD_0": add_acc(np.array(lane_uv, dtype=np.float32), "VEC2", 5126, 34962),
        }, "indices": add_acc(np.array(lane_idx, dtype=np.uint16), "SCALAR", 5123, 34963), "material": 2},
    ]
    if (-len(bin_chunks)) % 4: bin_chunks.extend(b"\x00" * ((-len(bin_chunks)) % 4))
    gltf = {
        "asset": {"version": "2.0", "generator": "Avatar3CutToCutRoads"},
        "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "CutToCutRoads", "mesh": 0}],
        "meshes": [{"name": "CutToCutRoads", "primitives": prims}],
        "materials": materials,
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": images, "textures": textures,
        "accessors": accessors, "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    if (-len(jb)) % 4: jb += b" " * ((-len(jb)) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunks)) + struct.pack("<II", len(jb), 0x4E4F534A) + jb + struct.pack("<II", len(bin_chunks), 0x004E4942) + bytes(bin_chunks)
    (REPO / "downloaded_roads.glb").write_bytes(glb)
    (REPO / "downloaded_roads_data.js").write_text(f"// Pixel-exact Cut-to-Cut Roads & Curbs from Russian Roads Pack\nwindow.AVATAR3_ROADS_B64 = '{base64.b64encode(glb).decode('ascii')}';\n", encoding="utf-8")
    print(f"Wrote downloaded_roads.glb ({len(glb)/1024:.1f} KB) & downloaded_roads_data.js")

    # 8. Visual inspection composite: clean texture with cut-to-cut parks + rasterized road triangles + curbs + stripes!
    vis_pil = clean_pil.convert("RGB")
    vdraw = ImageDraw.Draw(vis_pil, "RGBA")
    def w2f(x, z): return ((x / LAYOUT_W + 0.5) * (W - 1), (z / LAYOUT_H + 0.5) * (H - 1))
    # Draw sampled road triangles semi-transparent dark charcoal + crisp light curbs + white stripes
    for a, b, c in at[::3]:
        pA, pB, pC = w2f(asph_pos[a, 0], asph_pos[a, 2]), w2f(asph_pos[b, 0], asph_pos[b, 2]), w2f(asph_pos[c, 0], asph_pos[c, 2])
        vdraw.polygon([pA, pB, pC], fill=(45, 48, 52, 165))
    for wpts in smooth_loops_w:
        pts_px = [w2f(p[0], p[1]) for p in wpts]
        vdraw.line(pts_px + [pts_px[0]], fill=(215, 215, 210, 230), width=3)
    for k in range(0, len(lane_idx), 6):
        q = lane_pos[lane_idx[k]]
        r_p = lane_pos[lane_idx[k + 2]]
        # rough center dot
    vis_pil.resize((1500, 844), Image.LANCZOS).save(OUT_CHECK / "cut_to_cut_final_overview.png")
    grid = Image.new("RGB", (1400, 900))
    for i, box in enumerate([(200, 40, 800, 500), (360, 350, 960, 920), (520, 820, 1080, 1320), (1750, 560, 2350, 1060)]):
        grid.paste(vis_pil.crop(box).resize((680, 430), Image.LANCZOS), ((i % 2) * 700 + 10, (i // 2) * 450 + 10))
    grid.save(OUT_CHECK / "cut_to_cut_final_zooms.png")
    print("Saved visual previews to scratch/")


if __name__ == "__main__":
    main()
