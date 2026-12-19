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


def to_px(wx, wz, W=2500, H=1406):
    return (wx / LAYOUT_W + 0.5) * W, (wz / LAYOUT_H + 0.5) * H


def to_world(px, py, W=2500, H=1406):
    return (px / W - 0.5) * LAYOUT_W, (py / H - 0.5) * LAYOUT_H


def load_original_layout_rgba():
    src = (REPO / "avatar3_local_layout.js").read_text(encoding="utf-8")
    svg_b64 = re.search(r"data:image/svg\+xml;base64,([A-Za-z0-9+/=]+)", src).group(1)
    svg = base64.b64decode(svg_b64).decode("utf-8", errors="ignore")
    img_m = re.search(r"data:image/([a-zA-Z]+);base64,([A-Za-z0-9+/=]+)", svg)
    return Image.open(io.BytesIO(base64.b64decode(img_m.group(2)))).convert("RGBA")


def main():
    base_img = load_original_layout_rgba()
    arr = np.array(base_img, dtype=np.uint8)
    H, W = arr.shape[:2]
    r0 = arr[..., 0].astype(np.int16)
    g0 = arr[..., 1].astype(np.int16)
    b0 = arr[..., 2].astype(np.int16)
    a0 = arr[..., 3]

    # Step 1: Recolor ALL pale-blue plot islands (and interior text/circles) to crisp manicured green turf
    sat = np.maximum.reduce([r0, g0, b0]) - np.minimum.reduce([r0, g0, b0])
    is_blue_fill = (a0 > 200) & (r0 >= 175) & (g0 >= 198) & (b0 >= 206) & (b0 >= r0 - 4) & (sat <= 55)
    is_bright_white = (a0 > 200) & (r0 >= 228) & (g0 >= 228) & (b0 >= 228)
    filled = ndimage.binary_fill_holes(is_blue_fill | is_bright_white)
    lbl, _ = ndimage.label(filled)
    sizes = np.bincount(lbl.ravel())
    keep_ids = [kid for kid in np.where(sizes >= 3500)[0] if kid != 0]
    edge_ids = set(lbl[0, :].tolist() + lbl[-1, :].tolist() + lbl[:, 0].tolist() + lbl[:, -1].tolist())
    keep_ids = [kid for kid in keep_ids if kid not in edge_ids]
    island_mask = ndimage.binary_fill_holes(
        ndimage.binary_closing(np.isin(lbl, keep_ids), structure=np.ones((5, 5), dtype=bool))
    )

    out = arr.copy()
    is_dark_asphalt = (r0 < 95) & (g0 < 95) & (b0 < 95)
    outer_halo = ndimage.binary_dilation(island_mask, iterations=1) & (~island_mask) & (a0 > 180) & (~is_dark_asphalt)
    paint_mask = island_mask | outer_halo

    yy, xx = np.mgrid[0:H, 0:W]
    stripe = (((xx // 22) + (yy // 22)) % 2).astype(np.float32) * 3.0
    noise = (((xx * 37 + yy * 91) ^ (xx * 13)) % 11).astype(np.float32) - 5.0
    out[paint_mask, 0] = np.clip(69.0 + stripe * 0.6 + noise * 0.45, 55, 86).astype(np.uint8)[paint_mask]
    out[paint_mask, 1] = np.clip(138.0 + stripe + noise * 0.65, 122, 156).astype(np.uint8)[paint_mask]
    out[paint_mask, 2] = np.clip(56.0 + stripe * 0.5 + noise * 0.4, 44, 70).astype(np.uint8)[paint_mask]
    out[paint_mask, 3] = 255

    # Subtle stone rim around plot islands where plots meet asphalt
    island_edge = island_mask & (~ndimage.binary_erosion(island_mask, iterations=2))
    out[island_edge, 0] = 178
    out[island_edge, 1] = 186
    out[island_edge, 2] = 174

    # Step 2: EXACT straight surveyor boundary polygon (zero wavy 2D tree blobs!)
    # Open strictly across the East Entrance Arch at px (2126, 626) <-> (2160, 682)!
    perim_before_gate = [
        (300, 110),    # Park-4 NW corner (flush top & west)
        (520, 112),    # Plot 206 top
        (912, 122),    # Plot 190 NE corner
        (912, 300),    # Plot 187 SE corner — clears H1 / Curve A outer curb cleanly!
        (986, 312),    # Sweeps cleanly north of Curve A asphalt & Fortuner route beside Plot 156!
        (1022, 336),   # Smooth outer corner framing Plot 137 / V3 curve
        (1084, 362),   # Above Plot 137
        (1255, 381),   # Above Plot 117
        (1455, 384),   # Above Plot 97
        (1692, 378),   # NE corner above Plot 76 road (generous shoulder for V7_N!)
        (1692, 852),   # East V7 road edge meeting diagonal avenue NORTH asphalt edge!
        (2126, 626),   # Diagonal avenue north edge meeting Entrance Arch guard cabin
    ]
    perim_after_gate = [
        (2158, 678),   # Diagonal avenue south edge meeting Entrance Arch left leg
        (2166, 796),   # Park-1 SE corner (clean crisp cut!)
        (1690, 1044),  # South edge of diagonal plots 1..6 meeting south east road
        (1690, 1172),  # SE corner east of Plot 7 (generous shoulder for V7_S!)
        (1560, 1205),  # Below Plot 7/16
        (1380, 1254),  # Below Plot 17/28
        (1222, 1296),  # Southmost corner below Plot 42/29 (generous shoulder for V4_S!)
        (1062, 1272),  # Below Plot 55/43
        (918, 1244),   # Below Plot 62/56
        (815, 1202),   # Park-2 SE corner
        (748, 1118),   # Park-2 SW clean straight facet
        (676, 1030),   # Park-2 W clean straight facet
        (634, 940),    # Park-2 NW clean edge
        (634, 868),    # H2 west road end
        (590, 740),    # Park-3 SW straight edge
        (524, 560),    # Park-3 mid-west straight edge
        (468, 396),    # Park-3 NW straight edge near H1 west gate
        (414, 300),    # Below Park-4 south edge (clear of H1_W road!)
        (300, 110),    # Close straight back to Park-4 NW corner
    ]

    # Mask polygon closes across the diagonal entrance road end
    mask_poly = perim_before_gate + [(2150, 614), (2178, 668)] + perim_after_gate[:-1]
    mask_hi = Image.new("L", (W * 2, H * 2), 0)
    ImageDraw.Draw(mask_hi).polygon([(x * 2, y * 2) for x, y in mask_poly], fill=255)
    mask_a = np.array(mask_hi.resize((W, H), Image.LANCZOS), dtype=np.float32) / 255.0

    # Clip strictly outside the clean polygon -> 100% transparent AND zero RGB to prevent mipmap bleed!
    new_alpha = np.round(out[..., 3].astype(np.float32) * mask_a).astype(np.uint8)
    out[..., 3] = new_alpha
    out[new_alpha == 0, :3] = 0

    # Step 3: Clean any remaining stray 2D painted tree/yellow/dimension pixels strictly inside the border band
    r, g, b = out[..., 0].astype(np.int16), out[..., 1].astype(np.int16), out[..., 2].astype(np.int16)
    inside = new_alpha > 128
    is_clean_green = (r >= 50) & (r <= 88) & (g >= 118) & (g <= 160) & (b >= 40) & (b <= 72)
    is_dark_road = (r < 62) & (g < 62) & (b < 62)
    is_road_dash = (r > 210) & (g > 210) & (b > 210)
    is_white_rim = (r > 168) & (g > 175) & (b > 162) & (np.abs(r - g) < 16) & (np.abs(g - b) < 18)

    inner_core = ndimage.binary_erosion(inside, structure=np.ones((5, 5)), iterations=10)
    border_band = inside & (~inner_core)
    park_seam = np.zeros((H, W), dtype=bool)
    park_seam[840:922, 625:820] = True   # 2D palms between Park-2 & H2 road
    park_seam[310:345, 415:465] = True   # 2D trees between Park-4 & H1
    park_seam[108:155, 680:770] = True   # stray "40" at top of Plot 198
    park_seam[900:1060, 1680:2020] = True  # faint inner rim line along diag south hedge

    cleanup = (border_band | park_seam) & inside
    is_junk = cleanup & (~is_clean_green) & (~is_dark_road) & (~is_road_dash) & (~is_white_rim)
    out[is_junk, 0] = 58
    out[is_junk, 1] = 125
    out[is_junk, 2] = 47
    out[is_junk, 3] = 255

    # Ensure crisp emerald edge inside polygon where transparent pinholes remained (zero white fringe)
    fill_holes = ndimage.binary_fill_holes(new_alpha > 128) & (new_alpha < 245)
    out[fill_holes, 0] = 58
    out[fill_holes, 1] = 125
    out[fill_holes, 2] = 47
    out[fill_holes, 3] = 255

    # Save crisp clean treeless 3D ground texture bundle
    out_img = Image.fromarray(out, mode="RGBA")
    buf = io.BytesIO()
    out_img.save(buf, format="WEBP", quality=88, method=6)
    out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    (REPO / "avatar3_3d_ground_data.js").write_text(
        f'window.AVATAR3_3D_GROUND_B64 = "data:image/webp;base64,{out_b64}";\n',
        encoding="utf-8"
    )
    print(f"Updated avatar3_3d_ground_data.js ({len(buf.getvalue()) / 1024:.1f} KB)")

    # Export exact perimeter wall runs in 3D world coords
    wall_runs = []
    for chain in (perim_before_gate, perim_after_gate):
        for i in range(len(chain) - 1):
            x0, y0 = chain[i]
            x1, y1 = chain[i + 1]
            wx0, wz0 = to_world(x0, y0, W, H)
            wx1, wz1 = to_world(x1, y1, W, H)
            wall_runs.append([round(wx0, 3), round(wz0, 3), round(wx1, 3), round(wz1, 3)])
    (REPO / "avatar3_perimeter_wall_data.js").write_text(
        f"window.AVATAR3_PERIMETER_WALL = {json.dumps(wall_runs)};\n",
        encoding="utf-8"
    )
    print(f"Wrote avatar3_perimeter_wall_data.js ({len(wall_runs)} wall runs)")

    # Composite cleanly over white background for visual verification!
    white_bg = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    comp = Image.alpha_composite(white_bg, out_img).convert("RGB")
    dr = ImageDraw.Draw(comp)
    for chain in (perim_before_gate, perim_after_gate):
        dr.line(chain, fill=(235, 35, 35), width=4)
        for pt in chain:
            dr.ellipse([pt[0] - 5, pt[1] - 5, pt[0] + 5, pt[1] + 5], fill=(255, 210, 0))

    # Plot FINAL tucked-in park positions to verify 100% are comfortably inside the perimeter wall!
    final_park_features = [
        # Park-1 (Welcome Garden)
        ("P1-gaz", 84.0, 5.8, 2.5),
        ("P1-T1", 79.8, 10.6, 0.8), ("P1-T2", 87.8, 7.2, 0.8), ("P1-T3", 87.2, 1.8, 0.8), ("P1-T4", 80.2, 3.6, 0.8),
        # Park-2 (Pond Garden - pond shifted comfortably east inside straight wall!)
        ("P2-pond", -50.6, 38.4, 2.5), ("P2-gaz", -53.2, 30.2, 2.3), ("P2-ss", -48.6, 26.8, 1.9),
        ("P2-T1", -57.8, 25.0, 0.8), ("P2-T2", -47.2, 24.4, 0.8), ("P2-T3", -56.2, 32.8, 0.8),
        ("P2-T4", -47.0, 44.0, 0.8), ("P2-T5", -50.2, 43.4, 0.8),
        # Park-3 (Main Family Playground - all stations pulled comfortably east inside straight west wall!)
        ("P3-sw", -67.6, -25.8, 2.3), ("P3-sl", -66.0, -16.8, 2.4),
        ("P3-sb", -66.4, -9.8, 1.5), ("P3-ss", -65.0, -3.5, 1.8), ("P3-mgr", -63.8, 4.2, 1.7),
        # Park-4 (NW Pocket Playground)
        ("P4-sw", -83.4, -52.5, 2.1), ("P4-ss", -80.2, -44.8, 1.9), ("P4-T1", -89.0, -56.0, 0.8),
    ]
    for label, wx, wz, rad in final_park_features:
        px, py = to_px(wx, wz, W, H)
        rpx = rad * (W / LAYOUT_W)
        dr.ellipse([px - rpx, py - rpx, px + rpx, py + rpx], outline=(0, 220, 255), width=2)
        dr.text((px + 6, py - 6), label, fill=(255, 255, 255))

    comp.save(SCRATCH / "perimeter_clean_check.png")
    comp.crop((240, 60, 1020, 1300)).save(SCRATCH / "perimeter_west_check.png")
    comp.crop((1600, 520, 2260, 1100)).save(SCRATCH / "perimeter_east_check.png")
    print("Saved composited perimeter verification PNGs.")


if __name__ == "__main__":
    main()
