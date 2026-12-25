"""Object scanning & 3D decomposition analyzer.

Supports:
1. Curated demo presets for instant testing.
2. Offline Computer Vision analysis (OpenCV + NumPy + Pillow) that segments
   foreground objects, extracts dominant yarn colors, profiles silhouette geometry,
   and decomposes into craftable 3D primitives.
3. Gemini Vision API integration for semantic object recognition & multi-part breakdown.
"""

from __future__ import annotations

import base64
import concurrent.futures
import io
import json
import math
import os
import re
import time
import urllib.error
import urllib.request
from typing import Any

import cv2
import numpy as np
from PIL import Image

from backend.pattern_catalog import CURATED_PATTERNS, DEMO_PRESETS


VALID_SHAPES = {
    "sphere",
    "ellipsoid",
    "cylinder",
    "frustum",
    "cone",
    "dome",
    "flat_disc",
    "flat_rect",
    "tube_handle",
    "ear_triangle",
}

YARN_COLOR_NAMED_PALETTE: list[tuple[str, tuple[int, int, int]]] = [
    ("Trắng kem", (245, 240, 230)),
    ("Be sữa", (232, 213, 183)),
    ("Vàng chanh", (244, 211, 94)),
    ("Vàng bơ", (238, 198, 114)),
    ("Vàng nghệ", (224, 159, 44)),
    ("Cam san hô", (231, 111, 81)),
    ("Đỏ gạch", (196, 69, 54)),
    ("Hồng phấn", (242, 166, 179)),
    ("Hồng đất", (201, 115, 130)),
    ("Tím oải hương", (166, 145, 196)),
    ("Xanh bơ", (138, 177, 125)),
    ("Xanh lá mạ", (167, 201, 87)),
    ("Xanh rêu", (79, 119, 45)),
    ("Xanh ngọc", (102, 187, 178)),
    ("Xanh cổ vịt", (38, 98, 94)),
    ("Xanh dương pastel", (132, 178, 214)),
    ("Xanh navy", (43, 65, 98)),
    ("Nâu nhạt", (188, 138, 95)),
    ("Nâu socola", (111, 78, 55)),
    ("Xám khói", (152, 156, 163)),
    ("Đen than", (42, 44, 48)),
]


# DEMO_PRESETS imported from backend.pattern_catalog (20 curated knitting & crochet patterns)


def _nearest_yarn_color_name(rgb: tuple[int, int, int]) -> str:
    r, g, b = rgb
    best_name = "Màu tùy chỉnh"
    best_dist = float("inf")
    for name, (pr, pg, pb) in YARN_COLOR_NAMED_PALETTE:
        dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2
        if dist < best_dist:
            best_dist = dist
            best_name = name
    return best_name


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return "#{:02X}{:02X}{:02X}".format(
        max(0, min(255, int(rgb[0]))),
        max(0, min(255, int(rgb[1]))),
        max(0, min(255, int(rgb[2]))),
    )


def _decode_image(image_base64: str) -> Image.Image:
    if "," in image_base64 and image_base64.strip().startswith("data:"):
        image_base64 = image_base64.split(",", 1)[1]
    raw = base64.b64decode(image_base64)
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    return img


def analyze_image_offline(image_base64: str) -> dict[str, Any]:
    """Segment foreground object using multi-zone border suppression, GrabCut, yarn colors & multi-part anatomy."""
    pil_img = _decode_image(image_base64)
    orig_w, orig_h = pil_img.size
    max_side = 320
    scale = min(1.0, max_side / max(orig_w, orig_h))
    new_w = max(64, int(round(orig_w * scale)))
    new_h = max(64, int(round(orig_h * scale)))
    resized = pil_img.resize((new_w, new_h), Image.Resampling.LANCZOS)
    rgb_arr = np.array(resized, dtype=np.uint8)

    # Multi-zone border prototypes in LAB space handle busy skies, roofs, tables & corner foliage
    lab = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2LAB).astype(np.float32)
    bh_m = max(6, new_h // 14)
    bw_m = max(6, new_w // 14)
    mid_y0, mid_y1 = int(new_h * 0.28), int(new_h * 0.72)
    mid_x0, mid_x1 = int(new_w * 0.30), int(new_w * 0.70)
    border_zones = [
        lab[:bh_m, :mid_x0, :].reshape(-1, 3),
        lab[:bh_m, mid_x0:mid_x1, :].reshape(-1, 3),
        lab[:bh_m, mid_x1:, :].reshape(-1, 3),
        lab[mid_y0:mid_y1, :bw_m, :].reshape(-1, 3),
        lab[mid_y0:mid_y1, -bw_m:, :].reshape(-1, 3),
        np.concatenate([lab[-bh_m:, :bw_m * 2, :].reshape(-1, 3), lab[-bh_m:, -bw_m * 2:, :].reshape(-1, 3)], axis=0),
    ]
    zone_medians = np.array([np.median(z, axis=0) for z in border_zones if len(z) > 0], dtype=np.float32)

    min_bg_dist = np.min(
        np.stack([np.linalg.norm(lab - zm, axis=2) for zm in zone_medians], axis=0),
        axis=0,
    )

    # Center-prior weight (plush toys sit near image center; walls/sky/hands sit near perimeter)
    yy, xx = np.mgrid[0:new_h, 0:new_w].astype(np.float32)
    center_prior = np.exp(
        -(((xx - new_w * 0.50) / (new_w * 0.38)) ** 2)
        - (((yy - new_h * 0.46) / (new_h * 0.38)) ** 2)
    )
    hsv = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2HSV)
    sat_norm = hsv[:, :, 1].astype(np.float32) / 255.0
    saliency = min_bg_dist * (0.42 + 0.78 * center_prior) * (0.85 + 0.35 * sat_norm)

    sal_u8 = cv2.normalize(saliency, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    _, raw_mask = cv2.threshold(sal_u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    # Suppress human skin tones (hands holding toys) using YCrCb + HSV saturation check
    ycrcb = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2YCrCb)
    skin_mask = (
        (ycrcb[:, :, 0] > 60)
        & (ycrcb[:, :, 1] >= 134) & (ycrcb[:, :, 1] <= 176)
        & (ycrcb[:, :, 2] >= 78) & (ycrcb[:, :, 2] <= 128)
        & (hsv[:, :, 0] <= 22)
        & (hsv[:, :, 1] >= 28) & (hsv[:, :, 1] <= 165)
    ).astype(np.uint8) * 255

    raw_fg_pixels = int(np.count_nonzero(raw_mask))
    skin_overlap = int(np.count_nonzero((raw_mask > 0) & (skin_mask > 0)))
    skin_removed_ratio = float(skin_overlap) / max(1.0, float(raw_fg_pixels))

    mask = raw_mask.copy()
    if skin_removed_ratio > 0.05 and (raw_fg_pixels - skin_overlap) > (new_w * new_h * 0.04):
        mask[skin_mask > 0] = 0

    # Refine busy backgrounds with OpenCV GrabCut initialized from saliency trimap
    is_complex_bg = float(np.std(zone_medians, axis=0).mean()) > 16.0 or skin_removed_ratio > 0.06
    if is_complex_bg and int(np.count_nonzero(mask)) > 120:
        try:
            gc_mask = np.full((new_h, new_w), cv2.GC_PR_BGD, dtype=np.uint8)
            gc_mask[mask > 0] = cv2.GC_PR_FGD
            # Definite background frame on edges & skin regions
            gc_mask[:4, :] = cv2.GC_BGD
            gc_mask[-4:, :] = cv2.GC_BGD
            gc_mask[:, :4] = cv2.GC_BGD
            gc_mask[:, -4:] = cv2.GC_BGD
            if skin_removed_ratio > 0.05:
                gc_mask[skin_mask > 0] = cv2.GC_BGD
            # Strong foreground seed inside central high-saliency pixels
            strong_thresh = np.percentile(saliency[mask > 0], 55) if np.any(mask > 0) else 255
            gc_mask[(mask > 0) & (saliency >= strong_thresh) & (center_prior > 0.45)] = cv2.GC_FGD
            bgd_model = np.zeros((1, 65), dtype=np.float64)
            fgd_model = np.zeros((1, 65), dtype=np.float64)
            cv2.grabCut(rgb_arr, gc_mask, None, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_MASK)
            refined = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
            if skin_removed_ratio > 0.05:
                refined[skin_mask > 0] = 0
            if int(np.count_nonzero(refined)) > (new_w * new_h * 0.03):
                mask = refined
        except Exception:
            pass

    # Morphological cleanup & central component selection
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel, iterations=1)

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    min_area = new_w * new_h * 0.03
    significant_contours = [c for c in contours if cv2.contourArea(c) >= min_area]
    multi_object_detected = len(significant_contours) >= 2

    if not significant_contours:
        mask = np.zeros((new_h, new_w), dtype=np.uint8)
        cv2.ellipse(
            mask,
            (new_w // 2, int(new_h * 0.48)),
            (int(new_w * 0.30), int(new_h * 0.36)),
            0, 0, 360, 255, -1,
        )
        x, y, bw, bh = int(new_w * 0.20), int(new_h * 0.12), int(new_w * 0.60), int(new_h * 0.72)
        fill_ratio = 0.78
    else:
        def _contour_score(cnt: Any) -> float:
            area = float(cv2.contourArea(cnt))
            m = cv2.moments(cnt)
            if m["m00"] <= 1e-3:
                return area
            cx = m["m10"] / m["m00"]
            cy = m["m01"] / m["m00"]
            dist_c = math.hypot((cx - new_w * 0.5) / new_w, (cy - new_h * 0.46) / new_h)
            return area * max(0.2, 1.35 - dist_c * 1.4)

        largest = max(significant_contours, key=_contour_score)
        fg_mask = np.zeros((new_h, new_w), dtype=np.uint8)
        cv2.drawContours(fg_mask, [largest], -1, 255, -1)
        mask = fg_mask
        x, y, bw, bh = cv2.boundingRect(largest)
        fill_ratio = float(cv2.contourArea(largest)) / max(1.0, float(bw * bh))

    # Measure vertical width slice curve across 20 bands inside segmented bounding box
    roi_mask = mask[y:y + bh, x:x + bw]
    slice_widths: list[float] = []
    slice_centers: list[float] = []
    for k_sl in range(20):
        r0 = int(bh * (k_sl / 20.0))
        r1 = min(bh, max(r0 + 1, int(bh * ((k_sl + 1) / 20.0))))
        band = roi_mask[r0:r1, :]
        ws, cs = [], []
        for row in band:
            xs = np.where(row > 0)[0]
            if len(xs) > 0:
                ws.append(float(xs[-1] - xs[0] + 1) / max(1.0, float(bw)))
                cs.append(float(xs[0] + xs[-1]) * 0.5 / max(1.0, float(bw)))
        slice_widths.append(float(np.median(ws)) if ws else 0.0)
        slice_centers.append(float(np.median(cs)) if cs else 0.5)

    def _band_width_ratio(start_frac: float, end_frac: float) -> float:
        i0 = max(0, min(19, int(start_frac * 20)))
        i1 = max(i0 + 1, min(20, int(end_frac * 20)))
        vals = [slice_widths[i] for i in range(i0, i1) if slice_widths[i] > 0]
        return float(np.median(vals)) if vals else 0.5

    top_w_ratio = _band_width_ratio(0.08, 0.25)
    mid_w_ratio = _band_width_ratio(0.40, 0.60)
    bot_w_ratio = _band_width_ratio(0.75, 0.92)
    aspect = float(bh) / max(1.0, float(bw))

    # Extract dominant yarn colors from eroded interior (avoids border halo & dark outlines)
    erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    interior_mask = cv2.erode(mask, erode_k, iterations=1)
    sample_mask = interior_mask if int(np.count_nonzero(interior_mask)) > 120 else mask
    fg_pixels = rgb_arr[sample_mask > 0]
    if len(fg_pixels) < 30:
        fg_pixels = rgb_arr.reshape(-1, 3)

    sample_count = min(2200, len(fg_pixels))
    idx = np.linspace(0, len(fg_pixels) - 1, sample_count, dtype=int)
    samples = fg_pixels[idx].astype(np.float32)
    k = min(4, max(1, len(samples) // 60))
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 15, 1.0)
    _, labels, centers = cv2.kmeans(samples, k, None, criteria, 3, cv2.KMEANS_PP_CENTERS)

    counts = np.bincount(labels.flatten(), minlength=k)
    order = np.argsort(-counts)
    extracted_colors: list[dict[str, Any]] = []
    for c_idx in order:
        rgb = tuple(int(v) for v in centers[c_idx])
        ratio = float(counts[c_idx]) / float(len(labels))
        if ratio < 0.05 and len(extracted_colors) >= 1:
            continue
        # Merge near-identical yarn shades so secondary accent pops cleanly
        if extracted_colors and any(
            math.hypot(rgb[0] - hex_r, rgb[1] - hex_g, rgb[2] - hex_b) < 28.0
            for prev in extracted_colors
            for hex_r, hex_g, hex_b in [(
                int(prev["color_hex"][1:3], 16),
                int(prev["color_hex"][3:5], 16),
                int(prev["color_hex"][5:7], 16),
            )]
        ):
            continue
        extracted_colors.append({
            "color_name": _nearest_yarn_color_name(rgb),
            "color_hex": _rgb_to_hex(rgb),
            "ratio": round(ratio, 2),
        })
    if not extracted_colors:
        extracted_colors = [{"color_name": "Vàng bơ", "color_hex": "#EEC672", "ratio": 1.0}]

    primary = extracted_colors[0]
    secondary = extracted_colors[1] if len(extracted_colors) > 1 and extracted_colors[1]["ratio"] >= 0.08 else None
    tertiary = extracted_colors[2] if len(extracted_colors) > 2 and extracted_colors[2]["ratio"] >= 0.07 else None

    # Detect multi-part Amigurumi silhouette (neck pinch + upper head + chubby body + belly/wings/horns)
    upper_w = max([slice_widths[i] for i in range(2, 7)] or [0.4])
    neck_w = min([slice_widths[i] for i in range(6, 10) if slice_widths[i] > 0] or [upper_w])
    lower_w = max([slice_widths[i] for i in range(10, 17)] or [0.5])
    has_neck_pinch = neck_w < min(upper_w, lower_w) * 0.88 or (top_w_ratio < 0.72 * lower_w and bot_w_ratio > 0.55)
    is_amigurumi_doll = (0.98 <= aspect <= 2.15) and has_neck_pinch and (is_complex_bg or fill_ratio < 0.74)

    # Check bilateral top horn/ear fork anywhere in x=[0.26..0.72] inside top 18% of ROI
    top_band = roi_mask[:max(3, int(bh * 0.18)), :]
    c_start, c_end = int(bw * 0.26), max(int(bw * 0.26) + 2, int(bw * 0.72))
    col_cov = np.mean(top_band[:, c_start:c_end] > 0, axis=0) if c_end > c_start else np.array([1.0])
    min_mid_cov = float(np.min(col_cov)) if len(col_cov) else 1.0
    min_idx = c_start + int(np.argmin(col_cov)) if len(col_cov) else bw // 2
    left_peak = float(np.max(np.mean(top_band[:, :max(1, min_idx)] > 0, axis=0))) if min_idx > 1 else 0.0
    right_peak = float(np.max(np.mean(top_band[:, min(bw - 1, min_idx + 1):] > 0, axis=0))) if min_idx + 2 < bw else 0.0
    has_top_horns = is_amigurumi_doll and min(left_peak, right_peak) > 0.35 and min_mid_cov < min(left_peak, right_peak) * 0.45

    base_width_cm = 9.0
    est_height_cm = round(max(4.0, min(18.0, base_width_cm * aspect)), 1)

    parts: list[dict[str, Any]] = []
    shape_label_vi = ""

    if is_amigurumi_doll:
        shape_label_vi = "Thú bông Amigurumi nhiều khối"
        roi_rgb = rgb_arr[y:y + bh, x:x + bw]
        # Regional foreground color helpers inside creature bbox
        def _region_color(y0f: float, y1f: float, x0f: float, x1f: float) -> tuple[str, str] | None:
            ry0, ry1 = int(bh * y0f), max(int(bh * y0f) + 1, int(bh * y1f))
            rx0, rx1 = int(bw * x0f), max(int(bw * x0f) + 1, int(bw * x1f))
            rm = roi_mask[ry0:ry1, rx0:rx1] > 0
            if int(np.count_nonzero(rm)) < 12:
                return None
            med = np.median(roi_rgb[ry0:ry1, rx0:rx1][rm], axis=0)
            rgb_t = (int(med[0]), int(med[1]), int(med[2]))
            return _nearest_yarn_color_name(rgb_t), _rgb_to_hex(rgb_t)

        torso_c = _region_color(0.48, 0.84, 0.22, 0.40) or (primary["color_name"], primary["color_hex"])
        head_c = _region_color(0.16, 0.42, 0.30, 0.70) or torso_c
        belly_c = _region_color(0.55, 0.86, 0.40, 0.62)
        side_wing_c = _region_color(0.38, 0.68, 0.74, 0.98) or _region_color(0.38, 0.68, 0.02, 0.26)
        top_horn_c = _region_color(0.02, 0.16, 0.22, 0.78) or (secondary["color_name"] if secondary else torso_c[0], secondary["color_hex"] if secondary else torso_c[1])

        body_w = round(max(6.2, min(9.5, 8.2 * max(0.7, lower_w))), 1)
        body_h = round(max(6.0, est_height_cm * 0.52), 1)
        head_w = round(max(5.0, min(8.2, body_w * (upper_w / max(0.45, lower_w)) * 1.1)), 1)
        head_h = round(max(4.6, est_height_cm * 0.38), 1)
        body_y = round(-body_h * 0.34, 1)
        head_y = round(body_y + body_h * 0.45 + head_h * 0.40, 1)

        parts.append({
            "id": "main_body",
            "name": "Thân chính dáng quả lê",
            "role": "body",
            "shape": "ellipsoid",
            "width_cm": body_w,
            "height_cm": body_h,
            "top_taper": 0.74,
            "quantity": 1,
            "pos_3d": [0.0, body_y, 0.0],
            "rot_deg": [0, 0, 0],
            "color_name": torso_c[0],
            "color_hex": torso_c[1],
            "open_top": False,
            "stuffing": True,
            "attach_note": "Khối thân dưới phình tròn thuôn nhẹ lên cổ.",
        })
        parts.append({
            "id": "head_part",
            "name": "Đầu thú bông",
            "role": "head",
            "join_method": "no_sew_neck",
            "shape": "sphere",
            "width_cm": head_w,
            "height_cm": head_h,
            "quantity": 1,
            "pos_3d": [0.0, head_y, 0.2],
            "rot_deg": [0, 0, 0],
            "color_name": head_c[0],
            "color_hex": head_c[1],
            "open_top": False,
            "stuffing": True,
            "attach_to": "main_body",
            "attach_note": "Móc nối tiếp vòng cổ hoặc khâu liền chắc lên đỉnh thân.",
        })

        # Add contrasting front belly patch if center region or secondary color is noticeably brighter/distinct
        belly_rgb = None
        if belly_c:
            b_rgb = tuple(int(belly_c[1][k:k + 2], 16) for k in (1, 3, 5))
            t_rgb = tuple(int(torso_c[1][k:k + 2], 16) for k in (1, 3, 5))
            if math.hypot(b_rgb[0] - t_rgb[0], b_rgb[1] - t_rgb[1], b_rgb[2] - t_rgb[2]) > 28.0:
                belly_rgb = belly_c
        if belly_rgb is None and secondary is not None:
            s_rgb = tuple(int(secondary["color_hex"][k:k + 2], 16) for k in (1, 3, 5))
            t_rgb = tuple(int(torso_c[1][k:k + 2], 16) for k in (1, 3, 5))
            if (sum(s_rgb) - sum(t_rgb)) > 45 and math.hypot(s_rgb[0] - t_rgb[0], s_rgb[1] - t_rgb[1], s_rgb[2] - t_rgb[2]) > 42.0:
                belly_rgb = (secondary["color_name"], secondary["color_hex"])
        if belly_rgb:
            parts.append({
                "id": "belly_patch",
                "name": "Mảng bụng nổi trước",
                "role": "belly",
                "join_method": "sew",
                "shape": "flat_disc",
                "width_cm": round(body_w * 0.56, 1),
                "height_cm": round(body_h * 0.62, 1),
                "depth_cm": 1.2,
                "quantity": 1,
                "pos_3d": [0.0, round(body_y - 0.3, 1), round(body_w * 0.48, 1)],
                "rot_deg": [8, 0, 0],
                "detail_style": "striped",
                "color_name": belly_rgb[0],
                "color_hex": belly_rgb[1],
                "secondary_color_name": "Nâu đậm",
                "secondary_color_hex": "#4A3322",
                "open_top": False,
                "stuffing": False,
                "attach_to": "main_body",
                "attach_note": "Đặt chính diện trước bụng; thêu hoặc đổi màu sọc ngang nếu mẫu thật có sọc.",
            })

        if has_top_horns:
            parts.append({
                "id": "top_appendages",
                "name": "Cặp sừng / tai đỉnh đầu",
                "role": "horn",
                "join_method": "no_sew_crochet_in",
                "shape": "cone",
                "width_cm": 1.5,
                "height_cm": 2.8,
                "quantity": 2,
                "pos_3d": [round(head_w * 0.28, 1), round(head_y + head_h * 0.56, 1), 0.1],
                "rot_deg": [8, 0, -22],
                "mirror_x": True,
                "curve": "s_up",
                "color_name": top_horn_c[0],
                "color_hex": top_horn_c[1],
                "open_top": True,
                "stuffing": False,
                "attach_to": "head_part",
                "attach_note": "Móc thuôn nhọn đính đối xứng trên đỉnh đầu.",
            })

        # Add lateral wings if outer margin carries a strongly contrasting hue (e.g. Dragonite teal wings)
        if side_wing_c:
            w_rgb = tuple(int(side_wing_c[1][k:k + 2], 16) for k in (1, 3, 5))
            t_rgb = tuple(int(torso_c[1][k:k + 2], 16) for k in (1, 3, 5))
            if math.hypot(w_rgb[0] - t_rgb[0], w_rgb[1] - t_rgb[1], w_rgb[2] - t_rgb[2]) > 42.0:
                parts.append({
                    "id": "side_wings",
                    "name": "Đôi cánh sau lưng",
                    "role": "wing",
                    "join_method": "no_sew_crochet_in",
                    "shape": "ear_triangle",
                    "width_cm": round(body_w * 0.62, 1),
                    "height_cm": round(body_h * 0.72, 1),
                    "depth_cm": 1.0,
                    "quantity": 2,
                    "pos_3d": [round(body_w * 0.54, 1), round(body_y + body_h * 0.12, 1), round(-body_w * 0.42, 1)],
                    "rot_deg": [0, 22, 0],
                    "mirror_x": True,
                    "color_name": side_wing_c[0],
                    "color_hex": side_wing_c[1],
                    "open_top": False,
                    "stuffing": False,
                    "attach_to": "main_body",
                    "attach_note": "Khâu hoặc móc kẹp sau vai hướng chếch sang hai bên lưng.",
                })

        parts.append({
            "id": "side_arms",
            "name": "Hai tay ngắn trước",
            "role": "arm",
            "join_method": "no_sew_crochet_in",
            "shape": "tube_handle",
            "width_cm": 1.8,
            "height_cm": 2.8,
            "quantity": 2,
            "pos_3d": [round(body_w * 0.46, 1), round(body_y + body_h * 0.16, 1), round(body_w * 0.28, 1)],
            "rot_deg": [-25, 0, 40],
            "mirror_x": True,
            "color_name": torso_c[0],
            "color_hex": torso_c[1],
            "open_top": True,
            "stuffing": True,
            "attach_to": "main_body",
            "attach_note": "Móc kẹp hai bên vai.",
        })
        parts.append({
            "id": "bottom_legs",
            "name": "Hai chân ngồi dưới",
            "role": "leg",
            "join_method": "no_sew_crochet_in",
            "shape": "tube_handle",
            "width_cm": 2.3,
            "height_cm": 3.4,
            "quantity": 2,
            "pos_3d": [round(body_w * 0.34, 1), round(body_y - body_h * 0.40, 1), round(body_w * 0.32, 1)],
            "rot_deg": [-74, 0, 14],
            "mirror_x": True,
            "color_name": torso_c[0],
            "color_hex": torso_c[1],
            "open_top": True,
            "stuffing": True,
            "attach_to": "main_body",
            "attach_note": "Khâu dưới hông hướng ra trước giúp thú ngồi vững.",
        })
    elif aspect < 0.62:
        shape = "dome" if fill_ratio > 0.68 else "flat_disc"
        shape_label_vi = "Khối vòm / đĩa tròn dẹt"
        parts.append({
            "id": "main_body",
            "name": "Phần thân chính",
            "shape": shape,
            "width_cm": 11.0,
            "height_cm": max(3.5, round(11.0 * aspect, 1)),
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": shape == "dome",
            "stuffing": False,
            "attach_note": "Khối chính trích xuất từ đường bao vật thể thấp rộng.",
        })
    elif top_w_ratio < 0.45 * max(0.2, bot_w_ratio) and bot_w_ratio > 0.65:
        shape_label_vi = "Khối chóp nón thuôn đỉnh"
        parts.append({
            "id": "main_body",
            "name": "Thân hình nón",
            "shape": "cone",
            "width_cm": 9.5,
            "height_cm": est_height_cm,
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": True,
            "stuffing": True,
            "attach_note": "Móc từ đỉnh nhọn mở rộng dần xuống đáy.",
        })
    elif top_w_ratio > bot_w_ratio * 1.18 and mid_w_ratio > 0.65:
        shape_label_vi = "Khối chậu / ly loe miệng (Frustum)"
        parts.append({
            "id": "main_body",
            "name": "Thân hình thang mở miệng",
            "shape": "frustum",
            "width_cm": round(8.5 * (bot_w_ratio / max(0.3, top_w_ratio)), 1),
            "top_width_cm": 9.5,
            "height_cm": est_height_cm,
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": True,
            "stuffing": False,
            "attach_note": "Đáy phẳng chuyển góc BLO và tăng mũi nhẹ lên miệng.",
        })
    elif abs(top_w_ratio - bot_w_ratio) < 0.16 and fill_ratio > 0.78 and aspect >= 1.05:
        shape_label_vi = "Khối trụ đứng (Cylinder)"
        parts.append({
            "id": "main_body",
            "name": "Thân trụ đứng",
            "shape": "cylinder",
            "width_cm": 8.8,
            "height_cm": est_height_cm,
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": True,
            "stuffing": False,
            "attach_note": "Tạo đáy tròn, dùng hàng BLO dựng thành đứng.",
        })
    elif 0.80 <= aspect <= 1.25 and mid_w_ratio >= top_w_ratio and mid_w_ratio >= bot_w_ratio:
        shape_label_vi = "Khối cầu tròn (Sphere)"
        parts.append({
            "id": "main_body",
            "name": "Thân khối cầu",
            "shape": "sphere",
            "width_cm": 9.0,
            "height_cm": 8.8,
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": False,
            "stuffing": True,
            "attach_note": "Tăng giảm mũi đối xứng 6 múi để tạo hình cầu tròn đều.",
        })
    else:
        taper = round(max(0.55, min(1.0, top_w_ratio / max(0.35, bot_w_ratio))), 2)
        shape_label_vi = "Khối bầu dục / thuôn (Ellipsoid)"
        parts.append({
            "id": "main_body",
            "name": "Thân bầu dục chính",
            "shape": "ellipsoid",
            "width_cm": 8.5,
            "height_cm": est_height_cm,
            "top_taper": taper,
            "quantity": 1,
            "color_name": primary["color_name"],
            "color_hex": primary["color_hex"],
            "open_top": False,
            "stuffing": True,
            "attach_note": "Khối chính theo tỷ lệ chiều cao/rộng đo từ ảnh chụp.",
        })

    if not is_amigurumi_doll and secondary is not None:
        parts.append({
            "id": "accent_detail",
            "name": "Chi tiết phối màu phụ",
            "shape": "flat_disc",
            "width_cm": round(parts[0]["width_cm"] * 0.55, 1),
            "height_cm": 1.0,
            "quantity": 1,
            "color_name": secondary["color_name"],
            "color_hex": secondary["color_hex"],
            "open_top": False,
            "stuffing": False,
            "attach_to": "main_body",
            "attach_note": "Khâu đắp nổi lên mặt chính để tạo mảng màu thứ 2 như trong ảnh quét.",
        })

    if not is_amigurumi_doll and fill_ratio < 0.66 and aspect >= 0.75:
        is_vessel_body = parts[0]["shape"] in ("cylinder", "frustum")
        parts.append({
            "id": "side_handle",
            "name": "Quai cầm bên" if is_vessel_body else "Chi tiết nhô cạnh",
            "role": "handle" if is_vessel_body else "arm",
            "attach_pos": "side_right" if is_vessel_body else "left_right",
            "shape": "tube_handle",
            "width_cm": 2.2,
            "height_cm": round(est_height_cm * 0.55, 1),
            "quantity": 1 if is_vessel_body else 2,
            "color_name": (tertiary or secondary or primary)["color_name"],
            "color_hex": (tertiary or secondary or primary)["color_hex"],
            "open_top": True,
            "stuffing": True,
            "attach_to": "main_body",
            "attach_note": "Phát hiện phần nhô ở cạnh đường bao — khâu gắn vào bên hông thân chính.",
        })

    is_complex_scene = multi_object_detected or skin_removed_ratio > 0.08 or fill_ratio < 0.62
    confidence = 0.64 if is_amigurumi_doll else (0.52 if is_complex_scene else 0.80)
    complexity_note = (
        "⚠️ Lưu ý: Chế độ Offline CV đã tự lọc nền, tách khung thú bông & rút trích màu cốt lõi, nhưng không nhận diện ngữ nghĩa "
        "tinh xảo bằng AI (mõm, mắt biểu cảm, sọc chính xác hoặc đồ vật cầm tay). Hãy nhập Gemini API Key trong ⚙️ Cài đặt để "
        "Gemini Vision AI bóc tách từng bộ phận đạt độ chính xác cao nhất."
        if is_complex_scene
        else ""
    )

    return {
        "object_name": (
            "Thú bông ước lượng (Offline CV)" if is_amigurumi_doll
            else (f"Khối ước lượng sơ bộ ({shape_label_vi})" if is_complex_scene else f"Quét hình khối ({shape_label_vi})")
        ),
        "category": "Phân tích hình học từ ảnh (Offline CV)",
        "confidence": confidence,
        "analysis_mode": "offline_cv",
        "is_complex_scene": is_complex_scene,
        "gemini_warning": complexity_note,
        "summary_vi": (
            f"Hệ thống Offline CV tách vật thể chính (tỷ lệ cao/rộng = {aspect:.2f}, độ lấp đầy = {fill_ratio:.0%}"
            + (f", lọc bỏ vùng da tay nền" if skin_removed_ratio > 0.05 else "")
            + f"), rút trích {len(extracted_colors)} màu len chủ đạo và dựng {len(parts)} khối 3D."
        ),
        "vision_metrics": {
            "bbox": {"x": int(x), "y": int(y), "w": int(bw), "h": int(bh), "img_w": new_w, "img_h": new_h},
            "aspect_ratio": round(aspect, 2),
            "fill_ratio": round(fill_ratio, 2),
            "width_profile": {
                "top": round(top_w_ratio, 2),
                "middle": round(mid_w_ratio, 2),
                "bottom": round(bot_w_ratio, 2),
            },
            "extracted_colors": extracted_colors,
        },
        "extra_materials": [],
        "parts": parts,
    }


def _coerce_vec3(val: Any, min_v: float, max_v: float) -> list[float] | None:
    if not isinstance(val, (list, tuple)) or len(val) != 3:
        return None
    try:
        return [round(max(min_v, min(max_v, float(v))), 2) for v in val]
    except (TypeError, ValueError):
        return None


def _repair_gemini_layout(parts_clean: list[dict[str, Any]]) -> None:
    """Apply geometric sanity repairs to Gemini Vision 3D placements & parenting."""
    body = next((p for p in parts_clean if p.get("role") == "body"), parts_clean[0])
    head = next((p for p in parts_clean if p.get("role") == "head" and p is not body), None)
    body_id = body["id"]
    head_id = head["id"] if head else body_id

    for p in parts_clean:
        role = p.get("role") or "part"
        if p is not body and not p.get("attach_to"):
            if role in ("ear", "horn", "snout", "trunk", "crown", "eye"):
                p["attach_to"] = head_id
            elif role != "head":
                p["attach_to"] = body_id
            else:
                p["attach_to"] = body_id

        pos = p.get("pos_3d")
        rot = p.get("rot_deg")
        detail = (p.get("detail_style") or "none").lower()

        if role in ("wing", "fin") and pos is not None:
            if pos[2] >= 0:
                pos[2] = round(-max(2.2, body["width_cm"] * 0.42), 1)
            if rot is None or abs(rot[0]) > 35 or abs(rot[2]) > 45:
                p["rot_deg"] = [-5.0, 22.0, -8.0]

        if detail == "pokeball":
            if rot is not None and abs(rot[0]) > 25:
                rot[0] = max(-15.0, min(15.0, rot[0]))
            if pos is not None and pos[2] <= 0:
                pos[2] = round(body["width_cm"] * 0.56, 1)

        if role == "belly" and pos is not None:
            if pos[2] <= 0:
                pos[2] = round(body["width_cm"] * 0.48, 1)
            if rot is None:
                p["rot_deg"] = [8.0, 0.0, 0.0]


def _normalize_gemini_analysis(data: dict[str, Any]) -> dict[str, Any]:
    """Sanitize and validate Gemini Vision JSON output so the pattern engine never crashes."""
    parts_clean: list[dict[str, Any]] = []
    valid_curves = {"none", "s_up", "tail_up", "trunk", "hug"}
    valid_details = {"none", "pokeball", "striped", "two_tone", "cow_spots"}
    shape_aliases = {
        "wing": "ear_triangle",
        "fin": "ear_triangle",
        "triangle": "ear_triangle",
        "leaf": "ear_triangle",
        "horn": "cone",
        "tube": "tube_handle",
        "arm": "tube_handle",
        "disc": "flat_disc",
        "oval": "flat_disc",
        "patch": "flat_disc",
        "box": "flat_rect",
        "rect": "flat_rect",
    }

    for i, p in enumerate(data.get("parts", [])[:16]):
        raw_shape = str(p.get("shape", "sphere")).strip().lower()
        shape = shape_aliases.get(raw_shape, raw_shape)
        if shape not in VALID_SHAPES:
            shape = "ellipsoid"

        width_cm = max(1.0, min(35.0, float(p.get("width_cm", 7.0))))
        height_cm = max(1.0, min(40.0, float(p.get("height_cm", 7.0))))
        depth_raw = p.get("depth_cm")
        depth_cm = max(0.5, min(35.0, float(depth_raw))) if depth_raw is not None else None
        quantity = max(1, min(12, int(p.get("quantity", 1))))

        pos_3d = _coerce_vec3(p.get("pos_3d"), -40.0, 40.0)
        rot_deg = _coerce_vec3(p.get("rot_deg"), -180.0, 180.0)
        mirror_raw = p.get("mirror_x")
        mirror_x = bool(mirror_raw) if mirror_raw is not None else (quantity == 2 and pos_3d is not None)

        curve = str(p.get("curve") or "none").strip().lower()
        if curve not in valid_curves:
            curve = "none"
        detail_style = str(p.get("detail_style") or "none").strip().lower()
        if detail_style not in valid_details:
            detail_style = "none"

        role_val = str(p.get("role") or "part").strip().lower()
        valid_joins = {"no_sew_neck", "no_sew_crochet_in", "no_sew_radial", "no_sew_surface", "sew"}
        raw_join = str(p.get("join_method") or "").strip().lower()
        if raw_join not in valid_joins:
            if role_val == "head":
                raw_join = "no_sew_neck"
            elif p.get("radial_radius") is not None or (quantity >= 3 and role_val in ("leg", "arm", "tentacle", "petal", "fin")):
                raw_join = "no_sew_radial"
            elif role_val in ("arm", "wing", "fin", "ear", "tail", "leg", "horn", "trunk"):
                raw_join = "no_sew_crochet_in"
            elif role_val in ("crown", "leaf", "handle", "soil", "stem", "belly", "flesh", "snout", "inner_ear"):
                raw_join = "no_sew_surface"
            else:
                raw_join = "sew"

        radial_r_raw = p.get("radial_radius")
        radial_radius = round(max(0.2, min(15.0, float(radial_r_raw))), 2) if radial_r_raw is not None else None

        parts_clean.append({
            "id": str(p.get("id") or f"part_{i + 1}"),
            "name": str(p.get("name") or f"Bộ phận {i + 1}"),
            "role": role_val,
            "attach_pos": str(p.get("attach_pos") or ""),
            "join_method": raw_join,
            "shape": shape,
            "width_cm": width_cm,
            "height_cm": height_cm,
            "depth_cm": depth_cm,
            "top_width_cm": float(p["top_width_cm"]) if p.get("top_width_cm") else None,
            "top_taper": max(0.5, min(1.1, float(p.get("top_taper", 1.0)))),
            "quantity": quantity,
            "color_name": str(p.get("color_name") or "Màu len chính"),
            "color_hex": str(p.get("color_hex") or "#E07A5F"),
            "secondary_color_name": str(p["secondary_color_name"]) if p.get("secondary_color_name") else None,
            "secondary_color_hex": str(p["secondary_color_hex"]) if p.get("secondary_color_hex") else None,
            "open_top": bool(p.get("open_top", shape in ("cylinder", "frustum", "dome", "tube_handle", "cone"))),
            "stuffing": bool(p.get("stuffing", shape in ("sphere", "ellipsoid", "cone", "ear_triangle", "tube_handle"))),
            "attach_to": p.get("attach_to"),
            "attach_note": str(p.get("attach_note") or ""),
            "pos_3d": pos_3d,
            "rot_deg": rot_deg,
            "mirror_x": mirror_x,
            "radial_radius": radial_radius,
            "face_blush": bool(p.get("face_blush", False)),
            "curve": curve,
            "detail_style": detail_style,
        })

    if not parts_clean:
        raise ValueError("Gemini did not return any craftable parts.")

    _repair_gemini_layout(parts_clean)

    rec_assembly = str(data.get("recommended_assembly") or "no_sew").strip().lower()
    if rec_assembly not in ("no_sew", "separate"):
        rec_assembly = "no_sew"

    return {
        "object_name": str(data.get("object_name") or "Sản phẩm từ ảnh quét"),
        "category": str(data.get("category") or "Phân tích AI Vision"),
        "confidence": max(0.5, min(1.0, float(data.get("confidence", 0.94)))),
        "analysis_mode": "gemini_vision",
        "recommended_assembly": rec_assembly,
        "face_details": str(data.get("face_details") or ""),
        "summary_vi": str(data.get("summary_vi") or "Đã phân tích vật thể bằng Gemini Vision và rã thành các khối len."),
        "extra_materials": [str(m) for m in data.get("extra_materials", [])[:6]],
        "parts": parts_clean,
    }


DEFAULT_GEMINI_FALLBACKS = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
]
_MODEL_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_LAST_WORKING_MODEL: dict[str, str] = {}


def _model_major_minor(model_id: str) -> tuple[int, int]:
    m = re.search(r"gemini-(\d+)(?:\.(\d+))?", model_id.lower())
    if not m:
        return (0, 0)
    return (int(m.group(1)), int(m.group(2)) if m.group(2) else 0)


def _score_gemini_model(model_id: str) -> tuple[int, int, int, int, int, int]:
    """Rank Gemini models so active 3.x+ Flash / Flash-Lite / Pro models come first."""
    low = model_id.lower()
    major, minor = _model_major_minor(low)

    is_standard_family = 1 if ("flash" in low or "pro" in low) else 0
    is_stable = 0 if any(tag in low for tag in ("exp", "preview", "001", "002")) else 1
    if "-latest" in low:
        is_stable = 1

    if "flash" in low and "lite" not in low:
        tier = 3
    elif "flash-lite" in low or "lite" in low:
        tier = 2
    elif "pro" in low:
        tier = 1
    else:
        tier = 0

    is_clean_alias = 1 if re.fullmatch(r"gemini-\d+(?:\.\d+)?-(?:flash|pro|flash-lite)(?:-latest)?", low) else 0
    return (is_standard_family, major, minor, tier, is_stable, is_clean_alias)


def discover_gemini_models(api_key: str, force_refresh: bool = False) -> list[dict[str, Any]]:
    """Query Google's live /v1beta/models endpoint to discover active Gemini models."""
    clean_key = (api_key or "").strip()
    if not clean_key:
        return [{"id": m, "display_name": m} for m in DEFAULT_GEMINI_FALLBACKS]

    cache_key = clean_key[-12:]
    now = time.time()
    if not force_refresh and cache_key in _MODEL_CACHE:
        ts, cached = _MODEL_CACHE[cache_key]
        if now - ts < 900:
            return cached

    url = f"https://generativelanguage.googleapis.com/v1beta/models?key={clean_key}&pageSize=100"
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    blocked_tokens = (
        "embedding", "tts", "imagen", "veo", "aqa", "audio",
        "robotics", "computer-use", "gemma", "bisheng", "learnlm",
    )
    candidates: list[dict[str, Any]] = []
    for item in data.get("models", []):
        raw_name = str(item.get("name", ""))
        if not raw_name.startswith("models/gemini-"):
            continue
        model_id = raw_name.replace("models/", "", 1)
        low = model_id.lower()
        if any(tok in low for tok in blocked_tokens):
            continue
        methods = item.get("supportedGenerationMethods", [])
        if "generateContent" not in methods:
            continue
        candidates.append({
            "id": model_id,
            "display_name": str(item.get("displayName") or model_id),
            "version": str(item.get("version") or ""),
        })

    # If the account has modern 3.x+ models, drop retired 1.x/2.x entries that 404 for new users
    modern = [c for c in candidates if _model_major_minor(c["id"])[0] >= 3]
    if modern:
        candidates = modern

    candidates.sort(key=lambda c: _score_gemini_model(c["id"]), reverse=True)
    if not candidates:
        candidates = [{"id": m, "display_name": m} for m in DEFAULT_GEMINI_FALLBACKS]

    _MODEL_CACHE[cache_key] = (now, candidates)
    return candidates


def _pick_diverse_candidates(
    ordered: list[str],
    preferred_model: str = "auto",
    max_count: int = 6,
    prioritize_working: str | None = None,
) -> list[str]:
    """Select a diverse probe list mixing fast flash-lite, flagship flash, and pro models."""
    chosen: list[str] = []

    def _add(m: str | None) -> None:
        if m and m not in chosen and len(chosen) < max_count:
            chosen.append(m)

    pref = (preferred_model or "auto").strip()
    if pref and pref != "auto":
        _add(pref)
    elif prioritize_working:
        _add(prioritize_working)

    # Always include up to 2 fast flash-lite models (low latency, non-thinking)
    if "gemini-3.5-flash-lite" in ordered:
        _add("gemini-3.5-flash-lite")
    lite_added = 1 if "gemini-3.5-flash-lite" in chosen else 0
    for m in ordered:
        if "flash-lite" in m.lower() or "lite" in m.lower():
            if m not in chosen:
                _add(m)
                lite_added += 1
            if lite_added >= 2:
                break

    # Include top 2 flagship flash models (prioritizing gemini-3.8-flash if available)
    flash_added = 0
    for m in ordered:
        low = m.lower()
        if "flash" in low and "lite" not in low:
            if m not in chosen:
                _add(m)
                flash_added += 1
            if flash_added >= 2:
                break

    # Include top pro model
    for m in ordered:
        if "pro" in m.lower():
            _add(m)
            break

    # Fill remaining slots from ordered live models (never injecting retired 2.x models)
    for m in ordered:
        _add(m)
    return chosen


def resolve_gemini_candidates(api_key: str, preferred_model: str = "auto", force_refresh: bool = False) -> tuple[list[str], list[dict[str, Any]]]:
    """Return (ordered_model_ids_to_try, full_discovered_model_list)."""
    clean_key = (api_key or "").strip()
    cache_key = clean_key[-12:] if clean_key else ""
    discovered: list[dict[str, Any]] = []
    discovery_succeeded = False
    try:
        discovered = discover_gemini_models(clean_key, force_refresh=force_refresh)
        discovery_succeeded = True
    except Exception:
        discovered = [{"id": m, "display_name": m} for m in DEFAULT_GEMINI_FALLBACKS]

    ordered: list[str] = []
    pref = (preferred_model or "auto").strip()
    if pref and pref != "auto":
        ordered.append(pref)
    elif cache_key and cache_key in _LAST_WORKING_MODEL:
        ordered.append(_LAST_WORKING_MODEL[cache_key])

    for d in discovered:
        if d["id"] not in ordered:
            ordered.append(d["id"])
    if not discovery_succeeded:
        for fb in DEFAULT_GEMINI_FALLBACKS:
            if fb not in ordered:
                ordered.append(fb)
    return ordered, discovered


RETRYABLE_HTTP_CODES = {404, 429, 500, 502, 503, 504}


def _split_b64_image(image_base64: str) -> tuple[str, str]:
    if "," in image_base64 and image_base64.strip().startswith("data:"):
        header, b64_data = image_base64.split(",", 1)
        mime_type = header.split(";")[0].replace("data:", "") or "image/jpeg"
        return mime_type, b64_data
    return "image/jpeg", image_base64


def analyze_image_with_gemini(
    image_base64: str | list[str],
    api_key: str,
    craft: str = "crochet",
    preferred_model: str = "auto",
) -> dict[str, Any]:
    """Call Gemini Vision API (1 or multiple angles) with automatic fallback on 503/429/404."""
    images = image_base64 if isinstance(image_base64, list) else [image_base64]
    images = [im for im in images if im][:4]
    angle_names = ["Mặt trước", "Mặt bên", "Mặt sau", "Góc trên / chi tiết"]

    multi_hint = (
        f"- Người dùng cung cấp {len(images)} góc chụp khác nhau của CÙNG 1 vật thể ({', '.join(angle_names[:len(images)])}). "
        "Hãy đối chiếu tất cả các góc để xác định chính xác chiều sâu 3D, chi tiết phía sau (đuôi, cánh, quai, lưng) và kích thước.\n"
        if len(images) > 1
        else ""
    )

    prompt = (
        "Bạn là chuyên gia thiết kế chart móc len (Amigurumi) và dựng hình 3D từ ảnh thật. "
        "Hãy quan sát thật kỹ bức ảnh và rã vật thể thành mô hình 3D CHÍNH XÁC từng chi tiết:\n"
        f"{multi_hint}"
        "- Bỏ qua bàn tay người cầm, quần áo người cầm, mặt bàn và toàn bộ cảnh nền phía sau (chỉ trích xuất màu và khối của đúng vật thể bằng len).\n"
        "- Nếu có nhiều phiên bản màu giống nhau, chọn 1 mẫu hoàn chỉnh rõ nhất.\n"
        "- BẮT BUỘC nhận diện đầy đủ các đặc điểm nhận dạng cốt lõi của vật thể và giữ tỷ lệ chân thật như ảnh mẫu:\n"
        "  • Thân chính: nếu bụng phình hơn vai/cổ (dáng quả lê ngồi như rồng/gấu/chim cánh cụt) ĐẶT shape='ellipsoid', top_taper=0.65..0.78 và đặt quanh pos_3d [0, -2.5, 0].\n"
        "  • Đầu: đặt chồng khít lên cổ thân (`attach_to`: thân, `join_method`: 'no_sew_neck'); nếu mặt có MÕM nhô ra (rồng/gấu/bò/khủng long/vịt), TẠO RIÊNG 1 khối `role`: 'snout', shape 'sphere'/'ellipsoid'/'cone' nhô ở phía trước z > đầu_width*0.42.\n"
        "  • MẢNG BỤNG nổi khác màu / CÓ SỌC NGANG (như Dragonite, Totoro, chim cánh cụt): TẠO RIÊNG khối `role`: 'belly', shape 'flat_disc', `pos_3d` ở [0, thân_y - 0.3, thân_width*0.48], `rot_deg`: [8, 0, 0]. Nếu bụng có sọc ngang, đặt `detail_style`: 'striped' và điền rõ màu kem ở `color_hex` + màu sọc đậm ở `secondary_color_hex`.\n"
        "  • SỪNG / RÂU / TAI ĐỈNH ĐẦU: `quantity`: 2, `mirror_x`: true; nếu là râu/sừng cong trên đỉnh (Dragonite/ốc sên) ĐẶT shape='cone', `curve`: 's_up', `rot_deg`: [8, 0, -22].\n"
        "  • CÁNH / VÂY SAU LƯNG: ĐẶT ở sau lưng `z < -thân_width*0.35`, shape='ear_triangle', `rot_deg`: [0, 22, 0] (KHÔNG xoay dọc cạnh 90 độ).\n"
        "  • ĐUÔI: nếu có đuôi to thuôn (rồng/cá sấu/khủng long/mèo) ĐẶT ở sau đáy lưng `z < -thân_width*0.48`, `curve`: 'tail_up'.\n"
        "  • VẬT CẦM TRÊN TAY (Pokeball, trái tim, hoa...): `z > thân_width*0.48`, nếu là Pokeball giữ `rot_deg`: [0, 0, 0] và `detail_style`: 'pokeball', đồng thời hai tay ôm nhẹ `curve`: 'hug', `rot_deg`: [-32, 0, 35].\n"
        "- Các bộ phận đối xứng giống nhau (2 tai, 2 sừng/râu, 2 cánh, 2 tay, 2 chân, 2 vây...) hãy GỘP thành 1 mục với quantity: 2, mirror_x: true và pos_3d nằm ở bên PHẢI (+X).\n"
        "- Quy ước hệ tọa độ 3D (`pos_3d` tính bằng cm, tâm toàn mẫu là [0, 0, 0]):\n"
        "  +X = sang phải màn hình (-X sang trái), +Y = HƯỚNG LÊN TRÊN (-Y xuống dưới), +Z = HƯỚNG RA MẶT TRƯỚC về phía người xem (-Z là PHÍA SAU LƯNG).\n"
        "- Quy ước góc xoay `rot_deg` [rx, ry, rz] (độ, khối mặc định dựng thẳng đứng theo +Y): với tay/chân dáng ống `tube_handle` (đầu R1 ở phía dưới -Y), dùng rx âm (-25..-75) để hướng bàn chân/tay ra trước (+Z) và rz dương (+12..+45) để hướng tay chân xuôi xuống mở ra ngoài (+X); chỉ dùng rz âm (-20..-160) cho chóp nhọn `cone` hướng đỉnh +Y ra ngoài.\n"
        "- Chẩn đoán KỸ THUẬT MÓC/ĐAN NỐI LIỀN (No-Sew): Với từng bộ phận gắn lên thân/đầu, xác định `join_method`: `no_sew_neck` (đầu nối tiếp vòng cổ thân không cắt sợi), `no_sew_crochet_in` (tay/cánh/vây/tai gập dẹt móc kẹp 2 lớp trực tiếp vào hàng thân), `no_sew_radial` (từ 3 xúc tu/chân xếp tỏa tròn nối đáy), hoặc `sew` (mảng bụng, mõm, mắt, phụ kiện khâu đắp mặt).\n"
        "- Nếu bộ phận có sọc chuyển màu (vd thân ong vàng-nâu, bụng rồng kem sọc nâu), ĐẶT `detail_style`: `striped`; nếu có đốm bò/hươu ĐẶT `detail_style`: `cow_spots` và điền rõ `secondary_color_name` + `secondary_color_hex`.\n"
        "- Nếu là thú bông/nhân vật có mắt/biểu cảm, điền rõ `face_details` (cỡ mắt mm, khoảng cách giữa 2 mắt, chi tiết thêu mũi/má hồng).\n"
        f"Kỹ thuật người dùng chọn: {craft}.\n"
        "Trả về DUY NHẤT JSON hợp lệ (tối đa 16 bộ phận, không kèm markdown):\n"
        "{\n"
        '  "object_name": "Tên vật thể bằng tiếng Việt",\n'
        '  "category": "Nhóm sản phẩm",\n'
        '  "confidence": 0.95,\n'
        '  "recommended_assembly": "no_sew",\n'
        '  "face_details": "Mắt chốt an toàn 8mm đặt ở khoảng 60-65% đầu cách nhau 5-6 mũi; thêu mũi đen & má hồng",\n'
        '  "summary_vi": "Mô tả ngắn cấu trúc các bộ phận và màu sắc thật của vật thể (2 câu)",\n'
        '  "extra_materials": ["Mắt thú an toàn 8mm (1 cặp)", "Chỉ thêu đen"],\n'
        '  "parts": [\n'
        "    {\n"
        '      "id": "body",\n'
        '      "name": "Tên bộ phận tiếng Việt",\n'
        '      "role": "CHỌN 1 TRONG: body | head | snout | belly | ear | inner_ear | horn | wing | fin | eye | trunk | arm | leg | tail | held_item | bow | crown | cap | stem | leaf | handle | pot | soil | flesh | pit | accent",\n'
        '      "attach_pos": "CHỌN 1 TRONG: center | top | bottom | front | back | left_right | side_right | neck",\n'
        '      "join_method": "CHỌN 1 TRONG: no_sew_neck | no_sew_crochet_in | no_sew_radial | sew",\n'
        '      "shape": "CHỌN 1 TRONG: sphere | ellipsoid | cylinder | frustum | cone | dome | flat_disc | flat_rect | tube_handle | ear_triangle",\n'
        '      "width_cm": 7.5,\n'
        '      "height_cm": 8.5,\n'
        '      "depth_cm": 7.0,\n'
        '      "top_width_cm": null,\n'
        '      "top_taper": 0.75,\n'
        '      "quantity": 1,\n'
        '      "pos_3d": [0.0, -2.0, 0.0],\n'
        '      "rot_deg": [0, 0, 0],\n'
        '      "mirror_x": false,\n'
        '      "curve": "none | s_up | tail_up | trunk | hug",\n'
        '      "detail_style": "none | pokeball | striped | two_tone",\n'
        '      "color_name": "Tên màu tiếng Việt",\n'
        '      "color_hex": "#HEXCODE",\n'
        '      "secondary_color_name": null,\n'
        '      "secondary_color_hex": null,\n'
        '      "open_top": false,\n'
        '      "stuffing": true,\n'
        '      "attach_to": "id của bộ phận gốc (hoặc null nếu là thân chính)",\n'
        '      "attach_note": "Hướng dẫn vị trí nối/khâu ráp cụ thể"\n'
        "    }\n"
        "  ]\n"
        "}\n"
    )

    parts_payload: list[dict[str, Any]] = [{"text": prompt}]
    for idx, im in enumerate(images):
        mime_type, b64_data = _split_b64_image(im)
        if len(images) > 1:
            parts_payload.append({"text": f"Góc chụp {idx + 1} ({angle_names[idx]}):"})
        parts_payload.append({"inline_data": {"mime_type": mime_type, "data": b64_data}})

    payload = {
        "contents": [{"parts": parts_payload}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }

    clean_key = api_key.strip()
    cache_key = clean_key[-12:]
    candidates, discovered = resolve_gemini_candidates(clean_key, preferred_model=preferred_model)
    probe_list = _pick_diverse_candidates(
        candidates,
        preferred_model=preferred_model,
        max_count=5,
        prioritize_working=_LAST_WORKING_MODEL.get(cache_key),
    )
    last_error: Exception | None = None

    for model_id in probe_list:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_id}:generateContent?key={clean_key}"
        )
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        t0 = time.perf_counter()
        try:
            # 90s timeout gives Gemini 3.x thinking models plenty of room for multi-image JSON
            with urllib.request.urlopen(req, timeout=90) as resp:
                raw_resp = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            err_msg = err_body[:240]
            try:
                err_msg = json.loads(err_body).get("error", {}).get("message", err_msg)
            except Exception:
                pass
            last_error = RuntimeError(f"Gemini API ({model_id}) HTTP {exc.code}: {err_msg}")
            if exc.code in RETRYABLE_HTTP_CODES:
                continue  # Automatically switch to next available model on 503/429/404/500
            raise last_error from exc
        except urllib.error.URLError as exc:
            last_error = RuntimeError(f"Lỗi mạng ({model_id}): {exc.reason}")
            continue
        except (TimeoutError, OSError) as exc:
            last_error = RuntimeError(f"Hết thời gian chờ ({model_id}): {exc}")
            continue

        latency_ms = int(round((time.perf_counter() - t0) * 1000))
        try:
            text_out = raw_resp["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(text_out)
        except (KeyError, IndexError, json.JSONDecodeError):
            last_error = RuntimeError(f"Phản hồi từ {model_id} không đúng định dạng JSON.")
            continue

        _LAST_WORKING_MODEL[cache_key] = model_id
        normalized = _normalize_gemini_analysis(parsed)
        normalized["ai_model"] = model_id
        normalized["ai_latency_ms"] = latency_ms
        normalized["ai_auto_selected"] = (preferred_model or "auto") == "auto"
        normalized["available_models_count"] = len(discovered)
        normalized["angles_count"] = len(images)
        return normalized

    raise last_error or RuntimeError("Không có model Gemini nào phản hồi thành công.")


def _probe_single_gemini_model(clean_key: str, model_id: str, timeout_s: int = 35) -> dict[str, Any]:
    """Send a lightweight generateContent ping to one Gemini model."""
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model_id}:generateContent?key={clean_key}"
    )
    payload = {
        "contents": [{"parts": [{"text": "OK"}]}],
        "generationConfig": {"temperature": 0},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            _ = json.loads(resp.read().decode("utf-8"))
        latency_ms = int(round((time.perf_counter() - t0) * 1000))
        return {"model": model_id, "ok": True, "latency_ms": latency_ms, "status": 200, "error": ""}
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        err_msg = err_body[:200]
        try:
            err_msg = json.loads(err_body).get("error", {}).get("message", err_msg)
        except Exception:
            pass
        return {
            "model": model_id,
            "ok": False,
            "latency_ms": int(round((time.perf_counter() - t0) * 1000)),
            "status": exc.code,
            "error": f"HTTP {exc.code}: {err_msg}",
        }
    except urllib.error.URLError as exc:
        return {
            "model": model_id,
            "ok": False,
            "latency_ms": int(round((time.perf_counter() - t0) * 1000)),
            "status": 0,
            "error": f"Lỗi mạng: {exc.reason}",
        }
    except (TimeoutError, OSError, Exception) as exc:
        return {
            "model": model_id,
            "ok": False,
            "latency_ms": int(round((time.perf_counter() - t0) * 1000)),
            "status": 0,
            "error": f"Timeout/Lỗi: {exc}",
        }


def test_gemini_key(api_key: str, preferred_model: str = "auto") -> dict[str, Any]:
    """Verify key quickly, discover live models, and probe top diverse models in parallel."""
    clean_key = (api_key or "").strip()
    if not clean_key:
        return {"ok": False, "error": "Chưa nhập Gemini API Key."}

    cache_key = clean_key[-12:]
    # Step 1: Fast key validation + live model discovery via /v1beta/models
    try:
        discovered = discover_gemini_models(clean_key, force_refresh=True)
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        err_msg = err_body[:240]
        try:
            err_msg = json.loads(err_body).get("error", {}).get("message", err_msg)
        except Exception:
            pass
        return {"ok": False, "error": f"HTTP {exc.code}: {err_msg}", "available_models": [], "attempts": []}
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        discovered = [{"id": m, "display_name": m} for m in DEFAULT_GEMINI_FALLBACKS]

    ordered, _ = resolve_gemini_candidates(clean_key, preferred_model=preferred_model, force_refresh=False)
    pref_clean = (preferred_model or "auto").strip()
    if pref_clean and pref_clean != "auto":
        probe_list = [pref_clean]
    else:
        probe_list = _pick_diverse_candidates(
            ordered,
            preferred_model="auto",
            max_count=6,
            prioritize_working=_LAST_WORKING_MODEL.get(cache_key),
        )

    attempts: list[dict[str, Any]] = []
    # Step 2: Probe diverse candidates in parallel so a single slow/503 model never blocks working ones
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=max(1, len(probe_list)))
    try:
        future_map = {pool.submit(_probe_single_gemini_model, clean_key, m, 35): m for m in probe_list}
        for fut in concurrent.futures.as_completed(future_map, timeout=38):
            res = fut.result()
            attempts.append(res)
            if res["ok"]:
                _LAST_WORKING_MODEL[cache_key] = res["model"]
                return {
                    "ok": True,
                    "model": res["model"],
                    "latency_ms": res["latency_ms"],
                    "available_models": discovered[:20],
                    "attempts": attempts,
                }
            # Fail fast if Google explicitly reports invalid API key (400/403)
            if res.get("status") in (400, 403) and "api key" in res.get("error", "").lower():
                return {
                    "ok": False,
                    "error": f"{res['model']}: {res['error']}",
                    "available_models": discovered[:20],
                    "attempts": attempts,
                }
    except concurrent.futures.TimeoutError:
        pass
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    if attempts:
        summary = " | ".join(f"{a['model']}: {a['error']}" for a in attempts[:4])
        err_out = f"Không model nào phản hồi OK ({summary})"
    else:
        err_out = "Tất cả model thử nghiệm đều hết thời gian chờ (38s)."
    return {"ok": False, "error": err_out, "available_models": discovered[:20], "attempts": attempts}


def analyze_object(
    image_base64: str | None = None,
    images_base64: list[str] | None = None,
    preset_id: str | None = None,
    api_key: str | None = None,
    craft: str = "crochet",
    prefer_gemini: bool = True,
    preferred_model: str = "auto",
) -> dict[str, Any]:
    """Unified entry point: preset -> Gemini Vision (1-4 angles) -> Offline CV fallback."""
    if preset_id:
        if preset_id not in DEMO_PRESETS:
            raise ValueError(f"Unknown preset_id: {preset_id}")
        return json.loads(json.dumps(DEMO_PRESETS[preset_id]))

    images = [im for im in (images_base64 or []) if im]
    if not images and image_base64:
        images = [image_base64]
    if not images:
        raise ValueError("Cần cung cấp ảnh (image_base64 / images_base64) hoặc chọn mẫu demo (preset_id).")

    effective_key = (api_key or os.environ.get("GEMINI_API_KEY") or "").strip()
    if prefer_gemini and effective_key:
        try:
            gemini_result = analyze_image_with_gemini(
                images,
                effective_key,
                craft=craft,
                preferred_model=preferred_model,
            )
            try:
                cv_res = analyze_image_offline(images[0])
                gemini_result["vision_metrics"] = cv_res.get("vision_metrics")
            except Exception:
                pass
            return gemini_result
        except Exception as exc:
            offline = analyze_image_offline(images[0])
            offline["gemini_warning"] = str(exc)
            offline["angles_count"] = len(images)
            return offline

    offline = analyze_image_offline(images[0])
    if len(images) > 1:
        # Cross-check depth/flatness from side angle if provided
        try:
            side_cv = analyze_image_offline(images[1])
            side_aspect = side_cv["vision_metrics"]["aspect_ratio"]
            if side_aspect > 2.2 and offline["parts"]:
                offline["parts"][0]["shape"] = "flat_disc" if offline["parts"][0]["shape"] == "sphere" else "flat_rect"
                offline["summary_vi"] += f" Đã đối chiếu thêm {len(images)} góc chụp (góc bên mỏng dẹt: H/W={side_aspect})."
        except Exception:
            pass
    offline["angles_count"] = len(images)
    return offline
