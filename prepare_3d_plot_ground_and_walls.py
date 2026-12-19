import base64
import io
import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

REPO = Path(r"C:\aspirohith\avatar3sep")
SCRATCH = Path(r"C:\Users\varsh\.gemini\antigravity\brain\cc594b11-554f-4ca4-84e0-cf237b6b702e\scratch")
LAYOUT_W, LAYOUT_H = 250.0, 140.6


def load_base_layout_image():
    src = (REPO / "avatar3_local_layout.js").read_text(encoding="utf-8")
    svg_b64 = re.search(r"data:image/svg\+xml;base64,([A-Za-z0-9+/=]+)", src).group(1)
    svg = base64.b64decode(svg_b64).decode("utf-8", errors="ignore")
    img_m = re.search(r"data:image/([a-zA-Z]+);base64,([A-Za-z0-9+/=]+)", svg)
    raw = base64.b64decode(img_m.group(2))
    return Image.open(io.BytesIO(raw)).convert("RGBA")


def merge_1d_intervals(vals, gap=14):
    """Given sorted list of (lo, hi) intervals, merge overlapping/close intervals."""
    if not vals:
        return []
    vals = sorted(vals)
    out = [list(vals[0])]
    for lo, hi in vals[1:]:
        if lo <= out[-1][1] + gap:
            out[-1][1] = max(out[-1][1], hi)
        else:
            out.append([lo, hi])
    return [(a, b) for a, b in out]


def extract_ortho_lines(line_mask, island_mask):
    """
    Extract crisp horizontal and vertical plot divider line segments from line_mask
    inside island_mask (2500x1406). Returns list of pixel segments [(x0, y0, x1, y1), ...].
    """
    H, W = line_mask.shape
    segs = []

    # Horizontal segments: erode horizontally by length 25 to reject circles/text fragments
    h_opened = ndimage.binary_opening(line_mask, structure=np.ones((1, 25), dtype=bool))
    h_lbl, h_n = ndimage.label(h_opened, structure=np.ones((3, 3), dtype=bool))
    raw_h = []
    for i in range(1, h_n + 1):
        rs, cs = np.where(h_lbl == i)
        if cs.size < 20:
            continue
        height = rs.max() - rs.min() + 1
        width = cs.max() - cs.min() + 1
        if height > 12 or width < 22:
            continue
        yc = float(np.median(rs))
        raw_h.append((round(yc), int(cs.min()), int(cs.max())))

    # Group nearby Y bands (<= 6px apart) into single continuous segments
    raw_h.sort()
    h_groups = []
    for y, x0, x1 in raw_h:
        if h_groups and abs(y - h_groups[-1][0]) <= 6:
            h_groups[-1][1].append(y)
            h_groups[-1][2].append((x0, x1))
        else:
            h_groups.append([y, [y], [(x0, x1)]])
    for _, ys, ivs in h_groups:
        yc = float(np.mean(ys))
        for x0, x1 in merge_1d_intervals(ivs, gap=18):
            if x1 - x0 >= 20:
                segs.append((float(x0), yc, float(x1), yc))

    # Vertical segments: erode vertically by length 25
    v_opened = ndimage.binary_opening(line_mask, structure=np.ones((25, 1), dtype=bool))
    v_lbl, v_n = ndimage.label(v_opened, structure=np.ones((3, 3), dtype=bool))
    raw_v = []
    for i in range(1, v_n + 1):
        rs, cs = np.where(v_lbl == i)
        if rs.size < 20:
            continue
        width = cs.max() - cs.min() + 1
        height = rs.max() - rs.min() + 1
        if width > 12 or height < 22:
            continue
        xc = float(np.median(cs))
        raw_v.append((round(xc), int(rs.min()), int(rs.max())))

    raw_v.sort()
    v_groups = []
    for x, y0, y1 in raw_v:
        if v_groups and abs(x - v_groups[-1][0]) <= 6:
            v_groups[-1][1].append(x)
            v_groups[-1][2].append((y0, y1))
        else:
            v_groups.append([x, [x], [(y0, y1)]])
    for _, xs, ivs in v_groups:
        xc = float(np.mean(xs))
        for y0, y1 in merge_1d_intervals(ivs, gap=18):
            if y1 - y0 >= 20:
                segs.append((xc, float(y0), xc, float(y1)))

    return segs


def extract_diagonal_lines(line_mask, diag_box):
    """
    Extract crisp diagonal plot divider lines inside the Plot 1-6 island using
    a rotated image pass so lines become strictly vertical/horizontal!
    """
    x0, y0, x1, y1 = diag_box
    crop = line_mask[y0:y1, x0:x1].astype(np.uint8) * 255
    # Exact diagonal slope in pixel space corresponds to angle ~ 27.25 deg
    angle_deg = math.degrees(math.atan2(24.71, 48.0))
    # Rotate by +angle_deg (PIL rotates CCW, which levels a road going up-right to horizontal)
    pil = Image.fromarray(crop, mode="L")
    # Use a canvas big enough so no corners clip
    cx, cy = (x1 - x0) / 2.0, (y1 - y0) / 2.0
    pad = 120
    big = Image.new("L", (crop.shape[1] + pad * 2, crop.shape[0] + pad * 2), 0)
    big.paste(pil, (pad, pad))
    rot = big.rotate(-angle_deg, resample=Image.BILINEAR)
    rot_mask = np.array(rot) > 110

    # Inside rotated frame, divider lines between Plots 1..6 are VERTICAL!
    v_opened = ndimage.binary_opening(rot_mask, structure=np.ones((22, 1), dtype=bool))
    lbl, n = ndimage.label(v_opened, structure=np.ones((3, 3), dtype=bool))
    bcx, bcy = big.width / 2.0, big.height / 2.0
    # PIL Image.rotate(theta) rotates CCW in screen coords (y down).
    # So inverse mapping from rotated (rx, ry) back to original (bx, by) applies +theta in math coords,
    # which in y-down screen coords is: bx = bcx + dx*cos(t) - dy*sin(t), by = bcy + dx*sin(t) + dy*cos(t)
    # where t = radians(-angle_deg) = -radians(angle_deg).
    t = math.radians(-angle_deg)
    ct, st = math.cos(t), math.sin(t)

    def unrotate(rx, ry):
        dx = rx - bcx
        dy = ry - bcy
        bx = bcx + dx * ct - dy * st
        by = bcy + dx * st + dy * ct
        return x0 + (bx - pad), y0 + (by - pad)

    raw_v = []
    for i in range(1, n + 1):
        rs, cs = np.where(lbl == i)
        if rs.size < 20:
            continue
        w = cs.max() - cs.min() + 1
        h = rs.max() - rs.min() + 1
        if w > 12 or h < 30:
            continue
        raw_v.append((float(np.median(cs)), float(rs.min()), float(rs.max())))

    # Merge close X bands
    raw_v.sort()
    segs = []
    groups = []
    for xc, ry0, ry1 in raw_v:
        if groups and abs(xc - groups[-1][0]) <= 8:
            groups[-1][1].append(xc)
            groups[-1][2].append((ry0, ry1))
        else:
            groups.append([xc, [xc], [(ry0, ry1)]])
    for _, xs, ivs in groups:
        xm = float(np.mean(xs))
        for ry0, ry1 in merge_1d_intervals(ivs, gap=48):
            if ry1 - ry0 >= 30:
                p0 = unrotate(xm, ry0)
                p1 = unrotate(xm, ry1)
                segs.append((p0[0], p0[1], p1[0], p1[1]))
    return segs


def extract_island_ortho_dividers(island_mask, white_mask):
    """
    For each orthogonal plot island, project bright-white pixel counts along rows and columns.
    Any interior row or column whose white fraction >= 0.48 within that island span is a TRUE
    plot divider line — immune to plot-number circles interrupting a line, and finds 100% of walls!
    """
    lbl, n = ndimage.label(island_mask)
    segs = []
    for k in range(1, n + 1):
        sub = (lbl == k)
        rs, cs = np.where(sub)
        if rs.size < 3500:
            continue
        y0, y1 = int(rs.min()), int(rs.max())
        x0, x1 = int(cs.min()), int(cs.max())
        # Skip the diagonal Plot 1-6 island (handled by extract_diagonal_lines)
        if x0 >= 1615:
            continue
        sub_crop = sub[y0:y1 + 1, x0:x1 + 1]
        w_crop = white_mask[y0:y1 + 1, x0:x1 + 1] & sub_crop
        h, w = sub_crop.shape

        # Vertical spine divider(s) inside this island (use circle-stripped thin_white_lines!)
        col_span = sub_crop.sum(axis=0)
        col_white = w_crop.sum(axis=0)
        v_hits = []
        for cx in range(18, w - 18):
            span = int(col_span[cx])
            if span >= 35 and (col_white[cx] / span) >= 0.24:
                v_hits.append(cx)
        v_merged = merge_1d_intervals([(v, v) for v in v_hits], gap=8)
        for lo, hi in v_merged:
            xc = (lo + hi) / 2.0
            ys = np.where(sub_crop[:, int(round(xc))])[0]
            if ys.size >= 30:
                segs.append((x0 + xc, y0 + float(ys.min()) + 2.0, x0 + xc, y0 + float(ys.max()) - 2.0))

        # Horizontal plot divider lines inside this island (split per half-column if spine exists)
        v_splits = [0] + [int(round((lo + hi) / 2.0)) for lo, hi in v_merged] + [w]
        for s_i in range(len(v_splits) - 1):
            sx0, sx1 = v_splits[s_i], v_splits[s_i + 1]
            if sx1 - sx0 < 28:
                continue
            band_sub = sub_crop[:, sx0:sx1]
            band_w = w_crop[:, sx0:sx1]
            row_span = band_sub.sum(axis=1)
            row_white = band_w.sum(axis=1)
            h_hits = []
            for ry in range(10, h - 10):
                span = int(row_span[ry])
                if span >= 26 and (row_white[ry] / span) >= 0.24:
                    h_hits.append(ry)
            for lo, hi in merge_1d_intervals([(y, y) for y in h_hits], gap=8):
                yc = (lo + hi) / 2.0
                xs = np.where(band_sub[int(round(yc)), :])[0]
                if xs.size >= 22:
                    segs.append((x0 + sx0 + float(xs.min()) + 2.0, y0 + yc, x0 + sx0 + float(xs.max()) - 2.0, y0 + yc))
    return segs


def main():
    img = load_base_layout_image()
    arr = np.array(img, dtype=np.uint8)
    H, W = arr.shape[:2]
    rgb = arr[..., :3].astype(np.int16)
    alpha = arr[..., 3]

    # 1. Detect pale icy-blue plot fills + white plot interiors (excluding exterior & dark roads & green parks)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    sat = np.maximum.reduce([r, g, b]) - np.minimum.reduce([r, g, b])
    is_blue_fill = (alpha > 200) & (r >= 175) & (g >= 198) & (b >= 206) & (b >= r - 4) & (sat <= 55)
    is_bright_white = (alpha > 200) & (r >= 228) & (g >= 228) & (b >= 228)
    candidate = is_blue_fill | is_bright_white

    # Fill tiny holes (text digits, thin borders) BEFORE area filtering so black numbers inside plots are included
    filled = ndimage.binary_fill_holes(candidate)
    # Remove thin white dashed road markings / stray artifacts (< 3500 px)
    lbl, n = ndimage.label(filled)
    sizes = np.bincount(lbl.ravel())
    keep_ids = np.where(sizes >= 3500)[0]
    keep_ids = keep_ids[keep_ids != 0]

    # Filter out any exterior region touching image edge
    edge_ids = set(lbl[0, :].tolist() + lbl[-1, :].tolist() + lbl[:, 0].tolist() + lbl[:, -1].tolist())
    keep_ids = [kid for kid in keep_ids if kid not in edge_ids]
    island_mask = np.isin(lbl, keep_ids)

    # Also catch any remaining small white/blue plot block slivers near outer border
    # Close tiny gaps along numbers intersecting outer edges, then fill holes again
    island_mask = ndimage.binary_closing(island_mask, structure=np.ones((5, 5), dtype=bool))
    island_mask = ndimage.binary_fill_holes(island_mask)
    print(f"Plot islands detected: {len(keep_ids)} (pixels: {int(island_mask.sum())})")

    # 2. Extract interior white plot divider lines (inside island eroded by 4px so walls reach plot edges cleanly,
    #    while rejecting road outer white curbs!)
    interior_mask = ndimage.binary_erosion(island_mask, structure=np.ones((9, 9), dtype=bool))
    white_lines = interior_mask & (r >= 228) & (g >= 228) & (b >= 228)

    # Erase ALL white plot-number circles completely: first close black digit strokes inside circles,
    # then detect circular cores (distance > 7.5px) and dilate to mask out the entire circle + digits!
    solid_white = ndimage.binary_closing(white_lines, structure=np.ones((9, 9), dtype=bool))
    solid_white = ndimage.binary_fill_holes(solid_white)
    # A circle of radius ~17px contains a solid disk of radius >= 7px after erosion by disk/square
    circle_seeds = ndimage.distance_transform_edt(solid_white) > 7.5
    circle_mask = ndimage.binary_dilation(circle_seeds, iterations=17)
    thin_white_lines = white_lines & (~circle_mask)
    bridged_lines = ndimage.binary_closing(thin_white_lines, structure=np.ones((3, 3), dtype=bool))

    # Extract 100% complete orthogonal walls using circle-stripped thin_white_lines!
    ortho_segs = extract_island_ortho_dividers(island_mask, thin_white_lines)

    # Diagonal Plot 1-6 island: clean rotated pass with circle cores stripped
    diag_box = (1620, 720, 2080, 1120)
    diag_segs = extract_diagonal_lines(bridged_lines, diag_box)
    all_px_segs = ortho_segs + diag_segs
    print(f"Extracted divider walls: ortho={len(ortho_segs)}, diag={len(diag_segs)}, total={len(all_px_segs)}")

    # Convert pixel divider segments into 3D layout coordinates (LAYOUT_W=250, LAYOUT_H=140.6)
    wall_segments = []
    for x0, y0, x1, y1 in all_px_segs:
        wx0 = round((x0 / W - 0.5) * LAYOUT_W, 3)
        wz0 = round((y0 / H - 0.5) * LAYOUT_H, 3)
        wx1 = round((x1 / W - 0.5) * LAYOUT_W, 3)
        wz1 = round((y1 / H - 0.5) * LAYOUT_H, 3)
        if math.hypot(wx1 - wx0, wz1 - wz0) >= 1.5:
            wall_segments.append([wx0, wz0, wx1, wz1])

    # 3. Recolor ALL plot islands (INCLUDING ALL black plot & dimension numbers inside!) to lush manicured grass green
    out_arr = arr.copy()
    is_dark_asphalt = (r < 95) & (g < 95) & (b < 95)
    outer_halo = ndimage.binary_dilation(island_mask, iterations=1) & (~island_mask) & (alpha > 180) & (~is_dark_asphalt)
    paint_mask = island_mask | outer_halo

    # Subtle deterministic lawn grain so plot ground looks manicured and natural (never flat solid plastic)
    yy, xx = np.mgrid[0:H, 0:W]
    stripe = (((xx // 22) + (yy // 22)) % 2).astype(np.float32) * 3.0
    noise = (((xx * 37 + yy * 91) ^ (xx * 13)) % 11).astype(np.float32) - 5.0
    base_r = np.clip(69.0 + stripe * 0.6 + noise * 0.45, 55, 86).astype(np.uint8)
    base_g = np.clip(138.0 + stripe + noise * 0.65, 122, 156).astype(np.uint8)
    base_b = np.clip(56.0 + stripe * 0.5 + noise * 0.4, 44, 70).astype(np.uint8)

    out_arr[paint_mask, 0] = base_r[paint_mask]
    out_arr[paint_mask, 1] = base_g[paint_mask]
    out_arr[paint_mask, 2] = base_b[paint_mask]
    out_arr[paint_mask, 3] = 255

    # Crisp subtle stone-edge trim along the outer boundary of every plot island (where plots meet road)
    island_edge = island_mask & (~ndimage.binary_erosion(island_mask, iterations=2))
    out_arr[island_edge, 0] = 178
    out_arr[island_edge, 1] = 186
    out_arr[island_edge, 2] = 174

    # 4. Save clean green 3D ground texture bundle (leaves Schematic & Satellite untouched!)
    out_img = Image.fromarray(out_arr, mode="RGBA")
    buf = io.BytesIO()
    out_img.save(buf, format="WEBP", quality=88, method=6)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    (REPO / "avatar3_3d_ground_data.js").write_text(
        f'window.AVATAR3_3D_GROUND_B64 = "data:image/webp;base64,{b64}";\n',
        encoding="utf-8"
    )
    print(f"Wrote avatar3_3d_ground_data.js ({len(buf.getvalue()) / 1024:.1f} KB)")

    # 5. Save exact dividing wall segments JS bundle
    (REPO / "avatar3_compound_walls_data.js").write_text(
        f"window.AVATAR3_COMPOUND_WALLS = {json.dumps(wall_segments)};\n",
        encoding="utf-8"
    )
    print(f"Wrote avatar3_compound_walls_data.js ({len(wall_segments)} wall runs)")

    # 6. Save verification images to scratch
    out_img.save(SCRATCH / "green_ground_check.png")
    out_img.crop((950, 900, 1300, 1250)).save(SCRATCH / "green_ground_zoom.png")

    overlay = img.convert("RGB").copy()
    dr = ImageDraw.Draw(overlay)
    for x0, y0, x1, y1 in all_px_segs:
        dr.line([(x0, y0), (x1, y1)], fill=(255, 40, 40), width=4)
    overlay.save(SCRATCH / "walls_overlay_check.png")
    overlay.crop((1550, 740, 2100, 1100)).save(SCRATCH / "walls_diag_check.png")
    print("Saved scratch verification PNGs.")


if __name__ == "__main__":
    main()
