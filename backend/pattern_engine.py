"""Procedural 3D-to-Crochet & Knitting Pattern Engine.

Converts 3D geometric part specifications (sphere, ellipsoid, cylinder, cone,
frustum, dome, flat_disc, flat_rect, tube_handle, ear_triangle) into
mathematically valid, row-by-row stitch patterns scaled to real yarn gauge.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class YarnProfile:
    id: str
    name_vi: str
    hook_mm: float
    needle_mm: float
    sts_per_10cm: float
    rows_per_10cm: float
    meters_per_100g: float
    yarn_cm_per_sc: float
    yarn_cm_per_knit: float

    @property
    def stitch_width_cm(self) -> float:
        return 10.0 / self.sts_per_10cm

    @property
    def row_height_cm(self) -> float:
        return 10.0 / self.rows_per_10cm


YARN_PROFILES: dict[str, YarnProfile] = {
    "milk_cotton_50g": YarnProfile(
        id="milk_cotton_50g",
        name_vi="Len Milk Cotton 4 sợi (Phổ thông Amigurumi)",
        hook_mm=2.5,
        needle_mm=3.5,
        sts_per_10cm=24.0,
        rows_per_10cm=26.0,
        meters_per_100g=240.0,
        yarn_cm_per_sc=3.4,
        yarn_cm_per_knit=2.5,
    ),
    "cotton_vn_1mm": YarnProfile(
        id="cotton_vn_1mm",
        name_vi="Sợi Cotton Việt Nam / Jeans (Móc sắc nét)",
        hook_mm=2.0,
        needle_mm=3.0,
        sts_per_10cm=27.0,
        rows_per_10cm=29.0,
        meters_per_100g=320.0,
        yarn_cm_per_sc=2.9,
        yarn_cm_per_knit=2.1,
    ),
    "worsted_acrylic": YarnProfile(
        id="worsted_acrylic",
        name_vi="Len Acrylic / Len lông cừu cỡ trung (4-5mm)",
        hook_mm=4.0,
        needle_mm=4.5,
        sts_per_10cm=18.0,
        rows_per_10cm=21.0,
        meters_per_100g=190.0,
        yarn_cm_per_sc=4.6,
        yarn_cm_per_knit=3.4,
    ),
    "velvet_chenille": YarnProfile(
        id="velvet_chenille",
        name_vi="Len Nhung Đũa / Chenille (Thú bông to, mềm)",
        hook_mm=5.5,
        needle_mm=6.0,
        sts_per_10cm=12.0,
        rows_per_10cm=13.0,
        meters_per_100g=120.0,
        yarn_cm_per_sc=7.2,
        yarn_cm_per_knit=5.5,
    ),
}


def get_yarn_profile(yarn_id: str) -> YarnProfile:
    return YARN_PROFILES.get(yarn_id, YARN_PROFILES["milk_cotton_50g"])


def _format_crochet_token(token: str, notation: str) -> str:
    """Format crochet stitch token according to US, UK, or Vietnamese notation."""
    mapping = {
        "us": {
            "MR": "MR", "ch": "ch", "sc": "sc", "hdc": "hdc", "dc": "dc",
            "inc": "inc", "dec": "dec", "sl st": "sl st", "BLO": "BLO", "FLO": "FLO",
        },
        "uk": {
            "MR": "MR", "ch": "ch", "sc": "dc", "hdc": "htr", "dc": "tr",
            "inc": "inc", "dec": "dec", "sl st": "sl st", "BLO": "BLO", "FLO": "FLO",
        },
        "vi": {
            "MR": "VTMT", "ch": "bính", "sc": "X", "hdc": "T", "dc": "F",
            "inc": "V", "dec": "A", "sl st": "sl", "BLO": "BLO", "FLO": "FLO",
        },
    }
    return mapping.get(notation, mapping["us"]).get(token, token)


def _distribute_changes_crochet(
    curr_sts: int,
    target_sts: int,
    notation: str,
    blo: bool = False,
    stagger: bool = False,
) -> tuple[str, int, list[str], list[dict[str, Any]]]:
    """Build a human-readable crochet round transitioning from curr_sts to target_sts.

    Guarantees that the resulting stitch count matches the actual sum of operations
    and never consumes more stitches than curr_sts. Supports staggered even rounds
    so spheres and circles stay smoothly round without visible seam ridges.
    """
    sc_lbl = _format_crochet_token("sc", notation)
    inc_lbl = _format_crochet_token("inc", notation)
    dec_lbl = _format_crochet_token("dec", notation)
    blo_tag = f"[{_format_crochet_token('BLO', notation)}] " if blo else ""

    delta = target_sts - curr_sts
    if delta == 0:
        stitches_used = ["BLO", "sc"] if blo else ["sc"]
        vg = [{"seq": [{"op": "sc", "count": curr_sts}], "repeat": 1, "blo": blo}]
        return f"{blo_tag}{curr_sts} {sc_lbl}", curr_sts, stitches_used, vg

    if delta > 0:
        actual_inc = min(delta, curr_sts)
        plain_sc = curr_sts - actual_inc
        new_total = curr_sts + actual_inc
        stitches_used = ["sc", "inc"] + (["BLO"] if blo else [])

        if plain_sc == 0:
            vg = [{"seq": [{"op": "inc", "count": 1}], "repeat": actual_inc, "blo": blo}]
            return f"{blo_tag}{actual_inc} {inc_lbl}", new_total, stitches_used, vg

        gcd_val = math.gcd(actual_inc, plain_sc)
        if gcd_val > 1 and (actual_inc // gcd_val) == 1:
            n_between = plain_sc // gcd_val
            if stagger and not blo and n_between >= 2 and n_between % 2 == 0 and gcd_val >= 2:
                half = n_between // 2
                vg = [
                    {"seq": [{"op": "sc", "count": half}, {"op": "inc", "count": 1}], "repeat": 1, "blo": False},
                    {"seq": [{"op": "sc", "count": n_between}, {"op": "inc", "count": 1}], "repeat": gcd_val - 1, "blo": False},
                    {"seq": [{"op": "sc", "count": half}], "repeat": 1, "blo": False},
                ]
                return (
                    f"{half} {sc_lbl}, {inc_lbl}, ({n_between} {sc_lbl}, {inc_lbl}) × {gcd_val - 1}, {half} {sc_lbl}",
                    new_total,
                    stitches_used,
                    vg,
                )
            vg = [{"seq": [{"op": "sc", "count": n_between}, {"op": "inc", "count": 1}], "repeat": gcd_val, "blo": blo}]
            return (
                f"{blo_tag}({n_between} {sc_lbl}, {inc_lbl}) × {gcd_val}",
                new_total,
                stitches_used,
                vg,
            )

        base = plain_sc // actual_inc
        rem = plain_sc % actual_inc
        parts = []
        vg: list[dict[str, Any]] = []
        if rem > 0:
            parts.append(f"({base + 1} {sc_lbl}, {inc_lbl}) × {rem}")
            vg.append({"seq": [{"op": "sc", "count": base + 1}, {"op": "inc", "count": 1}], "repeat": rem, "blo": blo})
        if actual_inc - rem > 0:
            if base == 0:
                parts.append(f"{actual_inc - rem} {inc_lbl}")
                vg.append({"seq": [{"op": "inc", "count": 1}], "repeat": actual_inc - rem, "blo": blo})
            else:
                parts.append(f"({base} {sc_lbl}, {inc_lbl}) × {actual_inc - rem}")
                vg.append({"seq": [{"op": "sc", "count": base}, {"op": "inc", "count": 1}], "repeat": actual_inc - rem, "blo": blo})
        return f"{blo_tag}" + ", ".join(parts), new_total, stitches_used, vg

    max_dec = curr_sts // 2
    actual_dec = min(abs(delta), max_dec)
    if actual_dec == 0:
        vg = [{"seq": [{"op": "sc", "count": curr_sts}], "repeat": 1, "blo": blo}]
        return f"{blo_tag}{curr_sts} {sc_lbl}", curr_sts, ["sc"], vg

    plain_sc = curr_sts - (2 * actual_dec)
    new_total = curr_sts - actual_dec
    stitches_used = ["sc", "dec"] + (["BLO"] if blo else [])

    if plain_sc == 0:
        vg = [{"seq": [{"op": "dec", "count": 1}], "repeat": actual_dec, "blo": blo}]
        return f"{blo_tag}{actual_dec} {dec_lbl}", new_total, stitches_used, vg

    gcd_val = math.gcd(actual_dec, plain_sc)
    if gcd_val > 1 and (actual_dec // gcd_val) == 1:
        n_between = plain_sc // gcd_val
        if stagger and not blo and n_between >= 2 and n_between % 2 == 0 and gcd_val >= 2:
            half = n_between // 2
            vg = [
                {"seq": [{"op": "sc", "count": half}, {"op": "dec", "count": 1}], "repeat": 1, "blo": False},
                {"seq": [{"op": "sc", "count": n_between}, {"op": "dec", "count": 1}], "repeat": gcd_val - 1, "blo": False},
                {"seq": [{"op": "sc", "count": half}], "repeat": 1, "blo": False},
            ]
            return (
                f"{half} {sc_lbl}, {dec_lbl}, ({n_between} {sc_lbl}, {dec_lbl}) × {gcd_val - 1}, {half} {sc_lbl}",
                new_total,
                stitches_used,
                vg,
            )
        vg = [{"seq": [{"op": "sc", "count": n_between}, {"op": "dec", "count": 1}], "repeat": gcd_val, "blo": blo}]
        return (
            f"{blo_tag}({n_between} {sc_lbl}, {dec_lbl}) × {gcd_val}",
            new_total,
            stitches_used,
            vg,
        )

    base = plain_sc // actual_dec
    rem = plain_sc % actual_dec
    parts = []
    vg = []
    if rem > 0:
        parts.append(f"({base + 1} {sc_lbl}, {dec_lbl}) × {rem}")
        vg.append({"seq": [{"op": "sc", "count": base + 1}, {"op": "dec", "count": 1}], "repeat": rem, "blo": blo})
    if actual_dec - rem > 0:
        if base == 0:
            parts.append(f"{actual_dec - rem} {dec_lbl}")
            vg.append({"seq": [{"op": "dec", "count": 1}], "repeat": actual_dec - rem, "blo": blo})
        else:
            parts.append(f"({base} {sc_lbl}, {dec_lbl}) × {actual_dec - rem}")
            vg.append({"seq": [{"op": "sc", "count": base}, {"op": "dec", "count": 1}], "repeat": actual_dec - rem, "blo": blo})
    return f"{blo_tag}" + ", ".join(parts), new_total, stitches_used, vg


def _distribute_changes_knitting(
    curr_sts: int,
    target_sts: int,
    purl_ridge: bool = False,
) -> tuple[str, int, list[str], list[dict[str, Any]]]:
    """Build a knitting round transitioning from curr_sts to target_sts using K/P/kfb/k2tog."""
    if purl_ridge and curr_sts == target_sts:
        return f"{curr_sts} P (tạo đường gân gập góc)", curr_sts, ["P"], [{"seq": [{"op": "P", "count": curr_sts}], "repeat": 1}]

    delta = target_sts - curr_sts
    if delta == 0:
        return f"{curr_sts} K", curr_sts, ["K"], [{"seq": [{"op": "K", "count": curr_sts}], "repeat": 1}]

    if delta > 0:
        actual_inc = min(delta, curr_sts)
        plain_k = curr_sts - actual_inc
        new_total = curr_sts + actual_inc
        if plain_k == 0:
            return f"{actual_inc} kfb", new_total, ["kfb"], [{"seq": [{"op": "kfb", "count": 1}], "repeat": actual_inc}]
        gcd_val = math.gcd(actual_inc, plain_k)
        if gcd_val > 1 and (actual_inc // gcd_val) == 1:
            n_k = plain_k // gcd_val
            return f"({n_k} K, kfb) × {gcd_val}", new_total, ["K", "kfb"], [{"seq": [{"op": "K", "count": n_k}, {"op": "kfb", "count": 1}], "repeat": gcd_val}]
        base = plain_k // actual_inc
        rem = plain_k % actual_inc
        parts = []
        vg: list[dict[str, Any]] = []
        if rem > 0:
            parts.append(f"({base + 1} K, kfb) × {rem}")
            vg.append({"seq": [{"op": "K", "count": base + 1}, {"op": "kfb", "count": 1}], "repeat": rem})
        if actual_inc - rem > 0:
            if base > 0:
                parts.append(f"({base} K, kfb) × {actual_inc - rem}")
                vg.append({"seq": [{"op": "K", "count": base}, {"op": "kfb", "count": 1}], "repeat": actual_inc - rem})
            else:
                parts.append(f"{actual_inc - rem} kfb")
                vg.append({"seq": [{"op": "kfb", "count": 1}], "repeat": actual_inc - rem})
        return ", ".join(parts), new_total, ["K", "kfb"], vg

    actual_dec = min(abs(delta), curr_sts // 2)
    if actual_dec == 0:
        return f"{curr_sts} K", curr_sts, ["K"], [{"seq": [{"op": "K", "count": curr_sts}], "repeat": 1}]
    plain_k = curr_sts - (2 * actual_dec)
    new_total = curr_sts - actual_dec
    if plain_k == 0:
        return f"{actual_dec} k2tog", new_total, ["k2tog"], [{"seq": [{"op": "k2tog", "count": 1}], "repeat": actual_dec}]
    gcd_val = math.gcd(actual_dec, plain_k)
    if gcd_val > 1 and (actual_dec // gcd_val) == 1:
        n_k = plain_k // gcd_val
        return f"({n_k} K, k2tog) × {gcd_val}", new_total, ["K", "k2tog"], [{"seq": [{"op": "K", "count": n_k}, {"op": "k2tog", "count": 1}], "repeat": gcd_val}]
    base = plain_k // actual_dec
    rem = plain_k % actual_dec
    parts = []
    vg = []
    if rem > 0:
        parts.append(f"({base + 1} K, k2tog) × {rem}")
        vg.append({"seq": [{"op": "K", "count": base + 1}, {"op": "k2tog", "count": 1}], "repeat": rem})
    if actual_dec - rem > 0:
        if base > 0:
            parts.append(f"({base} K, k2tog) × {actual_dec - rem}")
            vg.append({"seq": [{"op": "K", "count": base}, {"op": "k2tog", "count": 1}], "repeat": actual_dec - rem})
        else:
            parts.append(f"{actual_dec - rem} k2tog")
            vg.append({"seq": [{"op": "k2tog", "count": 1}], "repeat": actual_dec - rem})
    return ", ".join(parts), new_total, ["K", "k2tog"], vg


def _radius_profile(
    shape: str,
    width_cm: float,
    height_cm: float,
    top_width_cm: float | None,
    n_rows: int,
    top_taper: float = 1.0,
) -> list[tuple[float, bool]]:
    """Compute (target_radius_cm, is_bend_row) for each row index 1..n_rows."""
    r_max = max(0.8, width_cm / 2.0)
    r_top = max(0.6, (top_width_cm if top_width_cm is not None else width_cm) / 2.0)
    profile: list[tuple[float, bool]] = []

    if shape == "sphere":
        for i in range(1, n_rows + 1):
            t = i / (n_rows + 1)
            r = r_max * math.sin(math.pi * t)
            profile.append((max(0.45, r), False))
        return profile

    if shape == "ellipsoid":
        # Supports pear/avocado taper when top_taper < 1.0 (narrower top)
        for i in range(1, n_rows + 1):
            t = i / (n_rows + 1)
            base_curve = math.sin(math.pi * t)
            taper_factor = 1.0 - (1.0 - top_taper) * (t ** 1.35)
            r = r_max * base_curve * taper_factor
            profile.append((max(0.45, r), False))
        return profile

    if shape == "dome":
        # Dome / hat: starts at crown MR, expands cleanly to r_max, then vertical brim
        expand_rows = max(3, int(round(n_rows * 0.45)))
        for i in range(1, n_rows + 1):
            if i <= expand_rows:
                t = i / expand_rows
                r = r_max * math.sin((math.pi / 2.0) * t)
            else:
                r = r_max
            profile.append((max(0.45, r), False))
        return profile

    if shape in ("cylinder", "frustum"):
        # Flat circular base -> BLO 90-degree turn-up -> vertical/tapered wall
        base_rows = max(2, int(round(r_max / max(0.35, width_cm / max(4, n_rows)))))
        base_rows = min(base_rows, max(2, n_rows // 3))
        wall_rows = max(3, n_rows - base_rows)
        for i in range(1, base_rows + 1):
            r = r_max * (i / base_rows)
            profile.append((max(0.45, r), False))
        for j in range(1, wall_rows + 1):
            frac = j / wall_rows
            if shape == "cylinder":
                r = r_max
            else:
                r = r_max + (r_top - r_max) * frac
            profile.append((max(0.5, r), j == 1))
        return profile

    if shape == "cone":
        # Starts narrow at tip (MR), grows linearly to r_max at bottom
        for i in range(1, n_rows + 1):
            t = i / n_rows
            r = 0.45 + (r_max - 0.45) * t
            profile.append((r, False))
        return profile

    if shape == "flat_disc":
        disc_rows = max(4, min(14, int(round(r_max / 0.28))))
        for i in range(1, disc_rows + 1):
            profile.append((max(0.45, r_max * (i / disc_rows)), False))
        return profile

    if shape == "tube_handle":
        for _ in range(n_rows):
            profile.append((max(0.42, r_max), False))
        return profile

    if shape == "ear_triangle":
        tri_rows = max(3, n_rows)
        for i in range(1, tri_rows + 1):
            t = i / tri_rows
            r = 0.42 + (r_max - 0.42) * t
            profile.append((r, False))
        return profile

    # Fallback ellipsoid
    for i in range(1, n_rows + 1):
        t = i / (n_rows + 1)
        profile.append((max(0.45, r_max * math.sin(math.pi * t)), False))
    return profile


def _snap_to_symmetry(sts: int, sym: int = 6, min_sts: int = 6) -> int:
    if sts <= min_sts:
        return min_sts
    return max(min_sts, int(round(sts / sym)) * sym)


def _apply_row_color_pattern(rows_out: list[dict[str, Any]], part: dict[str, Any], craft: str) -> None:
    """Attach explicit yarn color & beginner color-change guidance to striped / Pokeball rows."""
    detail_style = str(part.get("detail_style") or "none").lower()
    primary_name = part.get("color_name") or "Màu chính"
    primary_hex = part.get("color_hex") or "#E07A5F"
    cc_id = "knit_color_change" if craft == "knitting" else "color_change"

    # Single-color parts just tag row color cleanly without transitions
    if detail_style not in ("striped", "pokeball", "two_tone", "cow_spots") or len(rows_out) < 5:
        for r in rows_out:
            r["color_name"] = primary_name
            r["color_hex"] = primary_hex
            r["color_change"] = False
        return

    if detail_style == "two_tone":
        sec_name = part.get("secondary_color_name") or "Màu phối"
        sec_hex = part.get("secondary_color_hex") or "#23252C"
        work_indices = [i for i, r in enumerate(rows_out) if r.get("label") != "Hoàn tất"]
        tip_rows = min(3, max(2, len(work_indices) // 3))
        prev_hex = None
        for pos, i in enumerate(work_indices):
            cname, chex = (sec_name, sec_hex) if pos < tip_rows else (primary_name, primary_hex)
            rows_out[i]["color_name"] = cname
            rows_out[i]["color_hex"] = chex
            if prev_hex is not None and chex != prev_hex:
                rows_out[i]["color_change"] = True
                if cc_id not in rows_out[i]["stitches"]:
                    rows_out[i]["stitches"].append(cc_id)
                prefix = f"🎨 Đổi sang len màu {cname} sau phần chỏm/móng đầu (bấm '🎨 Đổi màu' để xem hướng dẫn)."
                rows_out[i]["note"] = f"{prefix} {rows_out[i]['note']}".strip()
            else:
                rows_out[i]["color_change"] = False
            prev_hex = chex
        if rows_out[-1].get("label") == "Hoàn tất":
            rows_out[-1]["color_name"] = primary_name
            rows_out[-1]["color_hex"] = primary_hex
            rows_out[-1]["color_change"] = False
        return

    if detail_style == "cow_spots":
        sec_name = part.get("secondary_color_name") or "Đen đốm bò"
        work_indices = [i for i, r in enumerate(rows_out) if r.get("label") != "Hoàn tất"]
        n = len(work_indices)
        mid_a = max(2, int(round(n * 0.30)))
        mid_b = min(n - 2, int(round(n * 0.68)))
        for pos, i in enumerate(work_indices):
            rows_out[i]["color_name"] = primary_name
            rows_out[i]["color_hex"] = primary_hex
            is_spot_band = pos in (mid_a, mid_a + 1, mid_b)
            rows_out[i]["color_change"] = is_spot_band
            if is_spot_band:
                if cc_id not in rows_out[i]["stitches"]:
                    rows_out[i]["stitches"].append(cc_id)
                rows_out[i]["note"] = (
                    f"🐄 Đổi màu Tapestry chèn 3–5 mũi {sec_name} tạo đốm bò sữa (hoặc dùng cọ 🎨 Tô màu mũi 3D để đánh dấu vị trí đốm). "
                    f"{rows_out[i].get('note', '')}"
                ).strip()
        if rows_out[-1].get("label") == "Hoàn tất":
            rows_out[-1]["color_name"] = primary_name
            rows_out[-1]["color_hex"] = primary_hex
            rows_out[-1]["color_change"] = False
        return

    if detail_style == "pokeball":
        work_indices = [i for i, r in enumerate(rows_out) if r.get("label") != "Hoàn tất"]
        n = len(work_indices)
        prev_hex = None
        for idx_pos, i in enumerate(work_indices):
            frac = idx_pos / max(1, n - 1)
            if frac < 0.42:
                cname, chex = "Đỏ", "#DC382C"
            elif frac <= 0.58:
                cname, chex = "Đen than", "#242327"
            else:
                cname, chex = "Trắng kem", "#F7F5F0"
            rows_out[i]["color_name"] = cname
            rows_out[i]["color_hex"] = chex
            if prev_hex is not None and chex != prev_hex:
                rows_out[i]["color_change"] = True
                if cc_id not in rows_out[i]["stitches"]:
                    rows_out[i]["stitches"].append(cc_id)
                prefix = f"🎨 Chuyển sang len màu {cname} ở nhịp rút sợi cuối của hàng trước."
                rows_out[i]["note"] = f"{prefix} {rows_out[i]['note']}".strip()
            else:
                rows_out[i]["color_change"] = False
            prev_hex = chex
        for r in rows_out:
            r.setdefault("color_name", prev_hex and "Trắng kem" or primary_name)
            r.setdefault("color_hex", prev_hex or primary_hex)
            r.setdefault("color_change", False)
        return

    # Striped pattern (e.g., Bee with brown/dark stripes on yellow, striped scarf/belly)
    sec_name = part.get("secondary_color_name") or ("Nâu socola" if primary_hex.upper() in ("#F4D35E", "#F5A623", "#EEC672") else "Trắng kem")
    sec_hex = part.get("secondary_color_hex") or ("#4A3322" if primary_hex.upper() in ("#F4D35E", "#F5A623", "#EEC672") else "#F5F0E6")

    work_indices = [i for i, r in enumerate(rows_out) if r.get("label") != "Hoàn tất"]
    n = len(work_indices)
    start_pad = 3 if n >= 10 else 2
    end_pad = n - 2 if n >= 8 else n - 1
    stripe_width = 2
    prev_hex = None

    for pos, i in enumerate(work_indices):
        if start_pad <= pos < end_pad and ((pos - start_pad) // stripe_width) % 2 == 0:
            cname, chex = sec_name, sec_hex
        else:
            cname, chex = primary_name, primary_hex
        rows_out[i]["color_name"] = cname
        rows_out[i]["color_hex"] = chex
        if prev_hex is not None and chex != prev_hex:
            rows_out[i]["color_change"] = True
            if cc_id not in rows_out[i]["stitches"]:
                rows_out[i]["stitches"].append(cc_id)
            prefix = f"🎨 Đổi sang len màu {cname} ở bước kéo len cuối hàng trước (bấm '🎨 Đổi màu' xem video hướng dẫn)."
            rows_out[i]["note"] = f"{prefix} {rows_out[i]['note']}".strip()
        else:
            rows_out[i]["color_change"] = False
        prev_hex = chex

    if rows_out[-1].get("label") == "Hoàn tất":
        rows_out[-1]["color_name"] = primary_name
        rows_out[-1]["color_hex"] = primary_hex
        rows_out[-1]["color_change"] = False


def generate_part_pattern(
    part: dict[str, Any],
    craft: str = "crochet",
    yarn_id: str = "milk_cotton_50g",
    notation: str = "us",
) -> dict[str, Any]:
    """Generate mathematically consistent row-by-row instructions for a single 3D part."""
    yarn = get_yarn_profile(yarn_id)
    shape = part.get("shape", "sphere")
    name = part.get("name", "Thân chính")
    color_name = part.get("color_name", "Màu chủ đạo")
    color_hex = part.get("color_hex", "#E07A5F")
    width_cm = max(1.5, float(part.get("width_cm", 8.0)))
    height_cm = max(1.5, float(part.get("height_cm", 8.0)))
    top_width_cm = part.get("top_width_cm")
    if top_width_cm is not None:
        top_width_cm = max(1.2, float(top_width_cm))
    top_taper = float(part.get("top_taper", 1.0))
    quantity = max(1, int(part.get("quantity", 1)))
    open_top = bool(part.get("open_top", shape in ("cylinder", "frustum", "dome", "tube_handle", "ear_triangle")))
    stuffing = bool(part.get("stuffing", shape in ("sphere", "ellipsoid", "cone", "ear_triangle")))

    rows_out: list[dict[str, Any]] = []
    total_stitches = 0

    # Handle flat rectangular panels separately (turning rows)
    if shape == "flat_rect":
        n_sts = max(4, int(round(width_cm / yarn.stitch_width_cm)))
        n_rows = max(3, int(round(height_cm / yarn.row_height_cm)))
        if craft == "crochet":
            ch_lbl = _format_crochet_token("ch", notation)
            sc_lbl = _format_crochet_token("sc", notation)
            rows_out.append({
                "row": 0,
                "label": "Bắt đầu",
                "instruction": f"{n_sts + 1} {ch_lbl} (bỏ 1 bính tính từ kim)",
                "stitch_count": n_sts,
                "stitches": ["ch"],
                "visual_groups": [{"seq": [{"op": "ch", "count": n_sts}], "repeat": 1}],
                "note": "Dây bính nền giữ đều tay.",
            })
            for r in range(1, n_rows + 1):
                rows_out.append({
                    "row": r,
                    "label": f"Hàng {r}",
                    "instruction": f"{n_sts} {sc_lbl}, 1 {ch_lbl} quay đầu",
                    "stitch_count": n_sts,
                    "stitches": ["sc", "ch"],
                    "visual_groups": [{"seq": [{"op": "sc", "count": n_sts}, {"op": "ch", "count": 1}], "repeat": 1}],
                    "note": "Lật mặt sau để móc tiếp." if r < n_rows else "Cắt sợi, chừa đuôi khâu.",
                })
                total_stitches += n_sts
        else:
            rows_out.append({
                "row": 0,
                "label": "Bắt mũi",
                "instruction": f"CO {n_sts} mũi lên que đan",
                "stitch_count": n_sts,
                "stitches": ["CO"],
                "visual_groups": [{"seq": [{"op": "CO", "count": n_sts}], "repeat": 1}],
                "note": "Bắt mũi kiểu đuôi dài.",
            })
            for r in range(1, n_rows + 1):
                is_odd = (r % 2 == 1)
                st = "K" if is_odd else "P"
                rows_out.append({
                    "row": r,
                    "label": f"Hàng {r}",
                    "instruction": f"{n_sts} {st} ({'mặt phải' if is_odd else 'mặt trái'})",
                    "stitch_count": n_sts,
                    "stitches": [st],
                    "visual_groups": [{"seq": [{"op": st, "count": n_sts}], "repeat": 1}],
                    "note": "Chiết mũi (BO) ở hàng cuối." if r == n_rows else "",
                })
                total_stitches += n_sts
    else:
        # 3D revolution / circular parts
        n_rows = max(4, int(round(height_cm / yarn.row_height_cm)))
        profile = _radius_profile(shape, width_cm, height_cm, top_width_cm, n_rows, top_taper)

        # Determine symmetry base (4 for tiny cones/ears, 6 for standard amigurumi, 8 for wide discs)
        max_r = max(r for r, _ in profile)
        max_sts = max(6, int(round((2 * math.pi * max_r) / yarn.stitch_width_cm)))
        if shape in ("ear_triangle",) or max_sts <= 14:
            sym = 4
            start_sts = 4
        elif shape == "tube_handle":
            sym = 6
            start_sts = max(6, min(12, _snap_to_symmetry(max_sts, 2, 6)))
        else:
            sym = 6
            start_sts = 6

        curr_sts = start_sts
        # Row 1: Magic Ring / Cast On
        if craft == "crochet":
            mr_lbl = _format_crochet_token("MR", notation)
            sc_lbl = _format_crochet_token("sc", notation)
            rows_out.append({
                "row": 1,
                "label": "R1",
                "instruction": f"{mr_lbl} {start_sts} {sc_lbl}",
                "stitch_count": start_sts,
                "stitches": ["MR", "sc"],
                "visual_groups": [{"seq": [{"op": "MR", "count": 1}, {"op": "sc", "count": start_sts}], "repeat": 1}],
                "note": "Siết khít tâm vòng tròn ma thuật và gắn kim đánh dấu đầu hàng.",
            })
        else:
            rows_out.append({
                "row": 1,
                "label": "R1",
                "instruction": f"CO {start_sts} mũi, chia đều lên 3-4 que 2 đầu (đan vòng)",
                "stitch_count": start_sts,
                "stitches": ["CO"],
                "visual_groups": [{"seq": [{"op": "CO", "count": start_sts}], "repeat": 1}],
                "note": "Nối vòng cẩn thận tránh xoắn mũi.",
            })
        total_stitches += start_sts

        # Subsequent rows
        row_idx = 2
        prev_r = profile[0][0]
        did_stagger_tip = False
        use_stagger_shape = craft == "crochet" and shape in ("sphere", "ellipsoid", "dome", "flat_disc")
        # Skip index 0 since R1 established the tip/center
        for idx in range(1, len(profile)):
            target_r, is_bend = profile[idx]
            raw_target = int(round((2 * math.pi * target_r) / yarn.stitch_width_cm))
            if shape == "tube_handle":
                target_sts = start_sts
            else:
                target_sts = _snap_to_symmetry(raw_target, sym=sym, min_sts=start_sts)

            # Enforce physical crochet/knitting per-row change limits
            # Standard amigurumi (<=13cm width) increases cleanly by +sym per round (6 -> 12 -> 18 -> 24...)
            if target_sts > curr_sts:
                target_sts = min(target_sts, curr_sts * 2)
                max_step = sym if (width_cm <= 13.0 or shape == "sphere") else sym * 2
                if shape in ("sphere", "ellipsoid", "dome") and (target_sts - curr_sts) > max_step and curr_sts >= sym * 2:
                    target_sts = curr_sts + sym
            elif target_sts < curr_sts:
                min_possible = curr_sts - (curr_sts // 2)
                target_sts = max(target_sts, min_possible, start_sts)
                if shape in ("sphere", "ellipsoid") and (curr_sts - target_sts) > sym and curr_sts > sym * 2:
                    target_sts = curr_sts - sym

            if is_bend:
                target_sts = curr_sts

            if craft == "crochet":
                instr, new_sts, used, v_groups = _distribute_changes_crochet(
                    curr_sts, target_sts, notation, blo=is_bend, stagger=use_stagger_shape
                )
            else:
                instr, new_sts, used, v_groups = _distribute_changes_knitting(curr_sts, target_sts, purl_ridge=is_bend)

            note = ""
            if is_bend:
                note = "Tạo đường gập góc 90° chuyển từ đáy lên thành."
            elif stuffing and idx == int(len(profile) * 0.72) and new_sts < curr_sts:
                note = "Bắt đầu nhồi bông gòn dần vào bên trong (nhồi chắc tay nhưng không hở mũi)."
            elif use_stagger_shape and not did_stagger_tip and len(v_groups) == 3:
                note = "Tản mũi lệch hàng (Staggered) giúp khối tròn mịn, không bị lộ gờ 6 cạnh."
                did_stagger_tip = True

            rows_out.append({
                "row": row_idx,
                "label": f"R{row_idx}",
                "instruction": instr,
                "stitch_count": new_sts,
                "stitches": used,
                "visual_groups": v_groups,
                "note": note,
            })
            curr_sts = new_sts
            total_stitches += new_sts
            prev_r = target_r
            row_idx += 1

        # Ensure clean closure for closed 3D shapes (sphere, ellipsoid)
        if not open_top and shape in ("sphere", "ellipsoid") and curr_sts > 6:
            while curr_sts > 6:
                next_target = max(6, curr_sts - min(sym, curr_sts // 2))
                if curr_sts <= 12:
                    next_target = 6
                if craft == "crochet":
                    instr, new_sts, used, v_groups = _distribute_changes_crochet(
                        curr_sts, next_target, notation, stagger=True
                    )
                else:
                    instr, new_sts, used, v_groups = _distribute_changes_knitting(curr_sts, next_target)
                note = "Nhồi thêm bông gòn đầy trước khi khâu đóng kín." if new_sts <= 12 else ""
                rows_out.append({
                    "row": row_idx,
                    "label": f"R{row_idx}",
                    "instruction": instr,
                    "stitch_count": new_sts,
                    "stitches": used,
                    "visual_groups": v_groups,
                    "note": note,
                })
                curr_sts = new_sts
                total_stitches += new_sts
                row_idx += 1

        # Finishing step
        if craft == "crochet":
            sl_lbl = _format_crochet_token("sl st", notation)
            if not open_top and shape in ("sphere", "ellipsoid"):
                finish_instr = f"{sl_lbl}, cắt sợi chừa 15cm, dùng kim khâu luồn qua cạnh trước 6 mũi cuối và rút khít"
            elif shape == "flat_disc":
                finish_instr = f"{sl_lbl} vào chân kế tiếp, cắt sợi và giấu đuôi len"
            else:
                finish_instr = f"{sl_lbl} kết vòng, cắt sợi chừa đuôi dài 20cm để khâu ráp"
            rows_out.append({
                "row": row_idx,
                "label": "Hoàn tất",
                "instruction": finish_instr,
                "stitch_count": curr_sts,
                "stitches": ["sl st"],
                "visual_groups": [{"seq": [{"op": "sl st", "count": 1}], "repeat": 1}],
                "note": "Gắn đánh dấu hoặc giấu sợi gọn gàng.",
            })
        else:
            finish_instr = (
                "Cắt len chừa 15cm, luồn kim qua tất cả mũi còn lại và rút khít"
                if not open_top and shape in ("sphere", "ellipsoid")
                else "BO (chiết hết mũi), chừa đuôi len 20cm để khâu ráp"
            )
            rows_out.append({
                "row": row_idx,
                "label": "Hoàn tất",
                "instruction": finish_instr,
                "stitch_count": curr_sts,
                "stitches": ["BO"],
                "visual_groups": [{"seq": [{"op": "BO", "count": 1}], "repeat": 1}],
                "note": "",
            })

    _apply_row_color_pattern(rows_out, part, craft)

    # Compact consecutive identical straight rows in display metadata while keeping full row list
    cm_per_st = yarn.yarn_cm_per_sc if craft == "crochet" else yarn.yarn_cm_per_knit
    yarn_meters = round((total_stitches * quantity * cm_per_st) / 100.0, 1)
    yarn_grams = round((yarn_meters / yarn.meters_per_100g) * 100.0, 1)

    depth_raw = part.get("depth_cm")
    depth_cm = max(0.5, float(depth_raw)) if depth_raw is not None else None
    dims_cm: dict[str, Any] = {
        "width": round(width_cm, 1),
        "height": round(height_cm, 1),
    }
    if depth_cm is not None:
        dims_cm["depth"] = round(depth_cm, 1)

    # Calculate per-color stitch fractions inside this part (supports striped & two-tone parts)
    color_shares: dict[tuple[str, str], int] = {}
    for r in rows_out:
        if r.get("label") == "Hoàn tất":
            continue
        ck = (r.get("color_name") or color_name, r.get("color_hex") or color_hex)
        color_shares[ck] = color_shares.get(ck, 0) + int(r.get("stitch_count", 0))
    if str(part.get("detail_style") or "").lower() == "cow_spots" and part.get("secondary_color_hex"):
        sec_key = (part.get("secondary_color_name") or "Đen đốm bò", str(part.get("secondary_color_hex")))
        pri_key = (color_name, color_hex)
        pri_cnt = color_shares.get(pri_key, 0)
        if pri_cnt >= 10:
            spot_cnt = max(4, int(round(pri_cnt * 0.22)))
            color_shares[pri_key] = pri_cnt - spot_cnt
            color_shares[sec_key] = color_shares.get(sec_key, 0) + spot_cnt
    share_sum = max(1, sum(color_shares.values()))
    color_breakdown = [
        {
            "color_name": cn,
            "color_hex": ch,
            "grams": round(max(0.5, float(yarn_grams) * (cnt / share_sum)), 1),
            "meters": round(max(0.5, float(yarn_meters) * (cnt / share_sum)), 1),
        }
        for (cn, ch), cnt in color_shares.items()
    ]

    return {
        "id": part.get("id", name.lower().replace(" ", "_")),
        "name": name,
        "role": part.get("role", ""),
        "attach_pos": part.get("attach_pos", ""),
        "shape": shape,
        "quantity": quantity,
        "color_name": color_name,
        "color_hex": color_hex,
        "secondary_color_name": part.get("secondary_color_name"),
        "secondary_color_hex": part.get("secondary_color_hex"),
        "color_breakdown": color_breakdown,
        "top_width_cm": round(top_width_cm, 1) if top_width_cm is not None else None,
        "top_taper": round(top_taper, 2),
        "open_top": open_top,
        "dimensions_cm": dims_cm,
        "stuffing": stuffing,
        "attach_to": part.get("attach_to"),
        "attach_note": part.get("attach_note", ""),
        "join_method": part.get("join_method", ""),
        "pos_3d": part.get("pos_3d"),
        "rot_deg": part.get("rot_deg"),
        "mirror_x": part.get("mirror_x"),
        "radial_radius": part.get("radial_radius"),
        "face_blush": bool(part.get("face_blush", False)),
        "curve": part.get("curve", "none"),
        "detail_style": part.get("detail_style", "none"),
        "rows": rows_out,
        "total_stitches_per_unit": total_stitches,
        "total_stitches": total_stitches * quantity,
        "yarn_meters": yarn_meters,
        "yarn_grams": max(1.0, yarn_grams),
    }


def _infer_part_role(part: dict[str, Any]) -> str:
    """Return normalized semantic role for universal No-Sew routing across scanned & catalog parts."""
    role = str(part.get("role") or "").strip().lower()
    if role in {
        "body", "head", "snout", "belly", "ear", "inner_ear", "horn", "wing", "fin",
        "eye", "trunk", "arm", "leg", "tail", "held_item", "bow", "crown", "cap",
        "stem", "leaf", "handle", "pot", "soil", "flesh", "pit", "accent", "tentacle", "petal",
    }:
        return role
    text = f"{part.get('id', '')} {part.get('name', '')}".lower()
    if "inner" in text or "lót tai" in text:
        return "inner_ear"
    if any(k in text for k in ("head", "đầu")):
        return "head"
    if any(k in text for k in ("body", "thân", "torso")):
        return "body"
    if any(k in text for k in ("wing", "cánh")):
        return "wing"
    if any(k in text for k in ("fin", "vây")):
        return "fin"
    if any(k in text for k in ("ear", "tai")):
        return "ear"
    if any(k in text for k in ("arm", "tay", "sleeve")):
        return "arm"
    if any(k in text for k in ("tentacle", "xúc tu")):
        return "tentacle"
    if any(k in text for k in ("leg", "chân", "foot")):
        return "leg"
    if any(k in text for k in ("tail", "đuôi")):
        return "tail"
    if any(k in text for k in ("horn", "sừng", "râu")):
        return "horn"
    if any(k in text for k in ("eye", "mắt")):
        return "eye"
    if any(k in text for k in ("snout", "muzzle", "mõm")):
        return "snout"
    if any(k in text for k in ("belly", "bụng")):
        return "belly"
    return role or "part"


def _recompute_part_stats(part: dict[str, Any], craft: str, yarn: YarnProfile) -> None:
    """Recompute total stitches, yarn grams/meters and color breakdown after structural edits."""
    work_rows = [r for r in part["rows"] if r.get("label") != "Hoàn tất"]
    unit_stitches = sum(int(r.get("stitch_count", 0)) for r in work_rows)
    qty = max(1, int(part.get("quantity", 1)))
    cm_per_st = yarn.yarn_cm_per_sc if craft == "crochet" else yarn.yarn_cm_per_knit
    yarn_meters = round((unit_stitches * qty * cm_per_st) / 100.0, 1)
    yarn_grams = max(1.0, round((yarn_meters / yarn.meters_per_100g) * 100.0, 1))

    color_shares: dict[tuple[str, str], int] = {}
    for r in work_rows:
        ck = (r.get("color_name") or part["color_name"], r.get("color_hex") or part["color_hex"])
        color_shares[ck] = color_shares.get(ck, 0) + int(r.get("stitch_count", 0))
    if str(part.get("detail_style") or "").lower() == "cow_spots" and part.get("secondary_color_hex"):
        sec_key = (part.get("secondary_color_name") or "Đen đốm bò", str(part.get("secondary_color_hex")))
        pri_key = (part["color_name"], part["color_hex"])
        pri_cnt = color_shares.get(pri_key, 0)
        if pri_cnt >= 10:
            spot_cnt = max(4, int(round(pri_cnt * 0.22)))
            color_shares[pri_key] = pri_cnt - spot_cnt
            color_shares[sec_key] = color_shares.get(sec_key, 0) + spot_cnt
    share_sum = max(1, sum(color_shares.values()))
    part["total_stitches_per_unit"] = unit_stitches
    part["total_stitches"] = unit_stitches * qty
    part["yarn_meters"] = yarn_meters
    part["yarn_grams"] = yarn_grams
    part["color_breakdown"] = [
        {
            "color_name": cn,
            "color_hex": ch,
            "grams": round(max(0.5, float(yarn_grams) * (cnt / share_sum)), 1),
            "meters": round(max(0.5, float(yarn_meters) * (cnt / share_sum)), 1),
        }
        for (cn, ch), cnt in color_shares.items()
    ]


def _make_crochet_in_row_partition(
    target_row: dict[str, Any],
    part_name: str,
    flat_k: int,
    quantity: int,
    notation: str,
) -> bool:
    """Rewrite a plain parent sc round to embed 1 or 2 flattened limb edges with exact stitch conservation."""
    if target_row.get("label") in ("R1", "Hoàn tất"):
        return False
    if target_row.get("stitches") != ["sc"]:
        return False
    total_sts = int(target_row.get("stitch_count", 0))
    needed = flat_k * quantity + 4
    if total_sts < needed or flat_k < 2:
        return False

    sc_lbl = _format_crochet_token("sc", notation)
    seq_items: list[dict[str, Any]] = []
    text_parts: list[str] = []

    if quantity == 2:
        free = total_sts - (2 * flat_k)
        front = free // 2
        if front % 2 == 1 and front > 2:
            front -= 1
        front = max(2, front)
        back_tot = free - front
        b1 = back_tot // 2
        b2 = back_tot - b1
        if b1 > 0:
            text_parts.append(f"{b1} {sc_lbl}")
            seq_items.append({"op": "sc", "count": b1})
        text_parts.append(f"[Móc kẹp {part_name} (Trái): {flat_k} {sc_lbl}]")
        seq_items.append({"op": "no_sew_join", "count": flat_k})
        if front > 0:
            text_parts.append(f"{front} {sc_lbl}")
            seq_items.append({"op": "sc", "count": front})
        text_parts.append(f"[Móc kẹp {part_name} (Phải): {flat_k} {sc_lbl}]")
        seq_items.append({"op": "no_sew_join", "count": flat_k})
        if b2 > 0:
            text_parts.append(f"{b2} {sc_lbl}")
            seq_items.append({"op": "sc", "count": b2})
    else:
        b1 = (total_sts - flat_k) // 2
        b2 = total_sts - flat_k - b1
        if b1 > 0:
            text_parts.append(f"{b1} {sc_lbl}")
            seq_items.append({"op": "sc", "count": b1})
        text_parts.append(f"[Móc kẹp {part_name}: {flat_k} {sc_lbl}]")
        seq_items.append({"op": "no_sew_join", "count": flat_k})
        if b2 > 0:
            text_parts.append(f"{b2} {sc_lbl}")
            seq_items.append({"op": "sc", "count": b2})

    target_row["instruction"] = ", ".join(text_parts)
    target_row["stitches"] = ["sc", "no_sew_join"]
    target_row["visual_groups"] = [{"seq": seq_items, "repeat": 1, "blo": False}]
    target_row["no_sew_join"] = True
    target_row["join_guide_id"] = "no_sew_join"
    extra_note = (
        f"🧶 Móc kẹp liền {part_name} KHÔNG KHÂU tại hàng này ({flat_k} mũi xuyên 2 lớp/bên; "
        f"tổng vòng vẫn giữ đúng {total_sts} mũi)."
    )
    target_row["note"] = f"{extra_note} {target_row.get('note', '')}".strip()
    return True


def _apply_craftsmanship_and_no_sew(
    generated_parts: list[dict[str, Any]],
    analysis: dict[str, Any],
    craft: str,
    yarn: YarnProfile,
    notation: str,
    assembly_mode: str,
) -> list[dict[str, Any]]:
    """Transform generated parts for No-Sew seamless construction, face embroidery, and universal finish quality."""
    extra_steps: list[dict[str, Any]] = []
    roles = [_infer_part_role(p) for p in generated_parts]
    part_by_id = {p["id"]: p for p in generated_parts}

    body_part = next((p for p, r in zip(generated_parts, roles) if r == "body"), None)
    head_part = next((p for p, r in zip(generated_parts, roles) if r == "head"), None)

    sc_lbl = _format_crochet_token("sc", notation)
    sl_lbl = _format_crochet_token("sl st", notation)

    # 1) NO-SEW CONTINUOUS NECK (Body -> Head without cutting yarn or neck sewing)
    if (
        assembly_mode == "no_sew"
        and body_part is not None
        and head_part is not None
        and body_part is not head_part
        and body_part["quantity"] == 1
        and head_part["quantity"] == 1
        and not body_part.get("open_top")
        and not head_part.get("open_top")
        and body_part["shape"] in ("sphere", "ellipsoid", "dome")
        and head_part["shape"] in ("sphere", "ellipsoid", "dome")
        and str(head_part.get("join_method") or "no_sew_neck") != "sew"
    ):
        body_work = [r for r in body_part["rows"] if r.get("label") != "Hoàn tất"]
        head_work = [r for r in head_part["rows"] if r.get("label") != "Hoàn tất"]
        if len(body_work) >= 5 and len(head_work) >= 5:
            body_max = max(r["stitch_count"] for r in body_work)
            head_max = max(r["stitch_count"] for r in head_work)
            preferred_neck = 18 if (body_max >= 36 and head_max >= 30) else 12
            if craft in ("crochet", "knitting"):
                peak_idx = max(range(len(body_work)), key=lambda i: body_work[i]["stitch_count"])
                stop_idx = None
                for i in range(peak_idx, len(body_work)):
                    if body_work[i]["stitch_count"] <= preferred_neck and body_work[i]["stitch_count"] >= 12:
                        stop_idx = i
                        break
                if stop_idx is None:
                    for i in range(len(body_work) - 1, peak_idx - 1, -1):
                        if body_work[i]["stitch_count"] >= 12:
                            stop_idx = i
                            break
                if stop_idx is not None:
                    neck_sts = int(body_work[stop_idx]["stitch_count"])
                    guide_id = "neck_continue" if craft == "crochet" else "knit_seamless"
                    body_end = dict(body_part["rows"][-1])
                    if craft == "crochet":
                        body_end["instruction"] = (
                            f"DỪNG ở vòng cổ {neck_sts} {sc_lbl}, KHÔNG giảm 6 mũi đóng chóp và KHÔNG cắt sợi — "
                            f"nhồi bông chắc phần Thân rồi móc tiếp thẳng lên Hàng R1 của {head_part['name']}"
                        )
                        body_end["stitches"] = ["sl st", guide_id]
                        body_end["visual_groups"] = [{"seq": [{"op": "neck_continue", "count": 1}], "repeat": 1}]
                        body_end["note"] = "🧶 Nối cổ liền mạch (Continuous Neck): giúp đầu thú đứng vững, không bị lắc cổ."
                    else:
                        body_end["instruction"] = (
                            f"GIỮ NGUYÊN {neck_sts} mũi cổ trên sợi len chờ / kim vòng (KHÔNG chiết hết), "
                            f"nhồi bông chắc phần Thân rồi đan nối thẳng lên Hàng R1 của {head_part['name']}"
                        )
                        body_end["stitches"] = [guide_id]
                        body_end["visual_groups"] = [{"seq": [{"op": "knit_seamless", "count": 1}], "repeat": 1}]
                        body_end["note"] = "🥢 Đan nối cổ liền mạch bằng kim vòng / DPN — không đường may cổ."
                    body_end["stitch_count"] = neck_sts
                    body_end["no_sew_join"] = True
                    body_end["join_guide_id"] = guide_id
                    body_part["rows"] = body_work[: stop_idx + 1] + [body_end]
                    body_part["no_sew_neck"] = True
                    _recompute_part_stats(body_part, craft, yarn)

                    # Rebuild Head R1 onward directly from neck_sts without Magic Ring / Cast On
                    head_peak_idx = max(range(len(head_work)), key=lambda i: head_work[i]["stitch_count"])
                    next_idx = None
                    for i in range(head_peak_idx + 1):
                        if head_work[i]["stitch_count"] > neck_sts:
                            next_idx = i
                            break
                    if next_idx is not None:
                        first_target = min(neck_sts * 2, int(head_work[next_idx]["stitch_count"]))
                        if craft == "crochet":
                            f_instr, f_new, f_used, f_vg = _distribute_changes_crochet(
                                neck_sts, first_target, notation, stagger=True
                            )
                            prefix = f"[Móc tiếp trực tiếp từ {neck_sts} mũi cổ Thân]"
                        else:
                            f_instr, f_new, f_used, f_vg = _distribute_changes_knitting(neck_sts, first_target)
                            prefix = f"[Đan nối trực tiếp từ {neck_sts} mũi chờ cổ Thân]"
                        head_finish = dict(head_part["rows"][-1])
                        base_r1_color = head_work[next_idx]
                        r1_head = {
                            "row": 1,
                            "label": "R1",
                            "instruction": f"{prefix} {f_instr}",
                            "stitch_count": f_new,
                            "stitches": list(dict.fromkeys([guide_id] + f_used)),
                            "visual_groups": f_vg,
                            "color_name": base_r1_color.get("color_name", head_part["color_name"]),
                            "color_hex": base_r1_color.get("color_hex", head_part["color_hex"]),
                            "color_change": False,
                            "no_sew_join": True,
                            "join_guide_id": guide_id,
                            "note": "🧶 Đánh dấu ghim ở mũi đầu tiên và nhồi thêm bông tại cổ trước khi lên phần đầu.",
                        }
                        tail_rows = [dict(r) for r in head_work[next_idx + 1 :]]
                        if tail_rows and f_new != int(head_work[next_idx]["stitch_count"]):
                            t0 = tail_rows[0]
                            if craft == "crochet":
                                ti, tn, tu, tvg = _distribute_changes_crochet(f_new, int(t0["stitch_count"]), notation, stagger=True)
                            else:
                                ti, tn, tu, tvg = _distribute_changes_knitting(f_new, int(t0["stitch_count"]))
                            t0["instruction"] = ti
                            t0["stitch_count"] = tn
                            t0["stitches"] = tu
                            t0["visual_groups"] = tvg
                        new_head_work = [r1_head] + tail_rows
                        for r_num, r_obj in enumerate(new_head_work, start=1):
                            r_obj["row"] = r_num
                            r_obj["label"] = f"R{r_num}"
                        head_finish["row"] = len(new_head_work) + 1
                        head_part["rows"] = new_head_work + [head_finish]
                        _recompute_part_stats(head_part, craft, yarn)
                        head_part["attach_note"] = (
                            (
                                f"🧶 MÓC NỐI CỔ LIỀN KHÔNG KHÂU: Không móc riêng MR! Giữ nguyên {neck_sts} mũi cổ của {body_part['name']} "
                                f"rồi tăng mũi nối tiếp thẳng lên Hàng R1 của {head_part['name']}."
                            )
                            if craft == "crochet"
                            else (
                                f"🥢 ĐAN NỐI CỔ KHÔNG ĐƯỜNG MAY (Magic Loop / DPN): Xỏ {neck_sts} mũi chờ ở cổ {body_part['name']} "
                                f"lên kim vòng/2 đầu và đan nối thẳng lên Hàng R1 của {head_part['name']}."
                            )
                        )
                        extra_steps.append({
                            "step": "Nối cổ liền mạch",
                            "title": f"Nối liền {body_part['name']} → {head_part['name']} ({'Không khâu' if craft == 'crochet' else 'Không đường may'})",
                            "detail": (
                                f"Giữ nguyên {neck_sts} mũi mở trên đỉnh {body_part['name']} (không khép chóp, không cắt len), "
                                f"nhồi bông chắc trụ cổ rồi {'móc' if craft == 'crochet' else 'đan'} nối thẳng lên {head_part['name']}."
                            ),
                            "tutorial_id": guide_id,
                        })

    # 2) NO-SEW RADIAL MULTI-LIMB JOIN (Octopus tentacles, flower petals, star legs >= 3)
    used_rows_by_parent: dict[str, set[int]] = {}
    if craft == "crochet" and assembly_mode == "no_sew":
        for p, role in zip(generated_parts, roles):
            qty = int(p.get("quantity", 1))
            if qty < 3:
                continue
            parent = part_by_id.get(p.get("attach_to") or "") or body_part or head_part
            if parent is None or parent is p:
                continue
            parent_work = [r for r in parent["rows"] if r.get("label") not in ("R1", "Hoàn tất")]
            if not parent_work:
                continue
            # Look from lower half / decreasing end (for top-down head like octopus) or plain/matching multiple
            cand = None
            for r in reversed(parent_work):
                rc = int(r["stitch_count"])
                if rc >= qty * 2 and rc % qty == 0 and rc // qty <= 4:
                    cand = r
                    break
            if cand is None:
                for r in parent_work:
                    rc = int(r["stitch_count"])
                    if rc >= qty * 2 and (rc % qty == 0 or r.get("stitches") == ["sc"]):
                        cand = r
                        break
            if cand is not None:
                rc = int(cand["stitch_count"])
                k_each = max(2, min(4, rc // qty))
                used_rows_by_parent.setdefault(parent["id"], set()).add(cand["row"])
                p_end = p["rows"][-1]
                p_end["instruction"] = (
                    f"Với {qty - 1} chiếc đầu: {sl_lbl}, cắt sợi giấu vào ruột. Ở chiếc thứ {qty}: KHÔNG cắt sợi — "
                    f"xếp đủ {qty} chiếc thành vòng nối đáy {parent['name']}"
                )
                p_end["stitches"] = ["sl st", "no_sew_join"]
                p_end["no_sew_join"] = True
                p_end["join_guide_id"] = "no_sew_join"

                qty_label = p["name"] if str(p["name"]).strip().startswith(f"{qty} ") else f"{qty} {p['name']}"
                if rc == qty * k_each:
                    cand["instruction"] = (
                        f"🧶 NỐI LIỀN {qty_label} (Không khâu): Đặt {qty} chiếc sát cạnh thành vòng, "
                        f"móc {k_each} {sc_lbl} xuyên mép từng chiếc × {qty} ({rc} mũi nối khít)"
                    )
                    cand["visual_groups"] = [{"seq": [{"op": "no_sew_join", "count": k_each}], "repeat": qty, "blo": False}]
                else:
                    rem_gap = rc - (qty * k_each)
                    gap_each = rem_gap // qty
                    leftover = rem_gap % qty
                    extra_s = f", +{leftover} {sc_lbl}" if leftover else ""
                    cand["instruction"] = (
                        f"🧶 NỐI LIỀN {qty_label} (Không khâu): ({k_each} {sc_lbl} xuyên mép {p['name']}, "
                        f"{gap_each} {sc_lbl}) × {qty}{extra_s} [{rc} mũi]"
                    )
                cand["stitches"] = list(dict.fromkeys(cand.get("stitches", []) + ["no_sew_join"]))
                cand["no_sew_join"] = True
                cand["join_guide_id"] = "no_sew_join"
                cand["note"] = f"🧶 Gắn trọn vẹn {qty_label} không cần khâu ráp. Nhét kín các kẽ hở nhẹ bằng đuôi sợi trước khi nhồi bông."
                p["attach_note"] = (
                    f"🧶 NỐI ĐÁY KHÔNG KHÂU: Xếp {qty_label} thành vòng tròn và móc kẹp trực tiếp vào {cand['label']} của {parent['name']}."
                )

    # 3) NO-SEW CROCHET-IN LIMBS & FEATURES (Arms, wings, fins, ears, tails, legs, trunk, 3D snout, horns)
    if craft == "crochet" and assembly_mode == "no_sew":
        # Handle Inner Ear + Outer Ear 2-layer join-as-you-go BEFORE folding ears for Crochet-In
        inner_ears = [p for p, r in zip(generated_parts, roles) if r == "inner_ear"]
        outer_ears = [p for p, r in zip(generated_parts, roles) if r == "ear"]
        if inner_ears and outer_ears:
            ie, oe = inner_ears[0], outer_ears[0]
            ie_end = ie["rows"][-1]
            ie_end["instruction"] = f"Kết vòng {sl_lbl}, cắt gọn đuôi sợi (KHÔNG để sợi khâu — đặt áp vào mặt trước {oe['name']} ở hàng cuối)"
            ie_end["stitches"] = ["sl st", "no_sew_join"]
            ie_end["no_sew_join"] = True
            ie_end["join_guide_id"] = "no_sew_join"
            ie["attach_note"] = f"🧶 MÓC GHÉP 2 LỚP KHÔNG KHÂU: Đặt áp vào mặt trước {oe['name']} ở hàng cuối của vành tai để móc viền khóa chặt."
            oe_work = [r for r in oe["rows"] if r.get("label") != "Hoàn tất"]
            if oe_work:
                last_oe = oe_work[-1]
                last_oe["instruction"] = f"[Đặt {ie['name']} lên mặt trong rồi móc viền xuyên CẢ 2 LỚP]: {last_oe['instruction']}"
                last_oe["stitches"] = list(dict.fromkeys(last_oe.get("stitches", []) + ["no_sew_join"]))
                last_oe["no_sew_join"] = True
                last_oe["join_guide_id"] = "no_sew_join"

        crochet_in_roles = {"arm", "wing", "fin", "ear", "tail", "leg", "horn", "trunk"}
        # Process biggest/lower parts first so parent rows fill naturally
        for p, role in zip(generated_parts, roles):
            qty = int(p.get("quantity", 1))
            if qty not in (1, 2):
                continue
            explicit_join = str(p.get("join_method") or "").lower()
            if explicit_join in ("sew", "no_sew_radial", "no_sew_surface", "no_sew_neck"):
                continue
            is_3d_snout = (role == "snout" and p["shape"] not in ("flat_disc", "flat_rect"))
            if role not in crochet_in_roles and not is_3d_snout and explicit_join != "no_sew_crochet_in":
                continue
            # Flat discs are allowed for ears/wings/fins (folded edge crochet-in), skipped for surface patches/rect panels
            if p["shape"] == "flat_rect" or (p["shape"] == "flat_disc" and role not in ("ear", "wing", "fin")):
                continue

            parent = part_by_id.get(p.get("attach_to") or "")
            if parent is None:
                if role in ("ear", "horn", "trunk", "snout") and head_part is not None:
                    parent = head_part
                else:
                    parent = body_part or head_part
            if parent is None or parent is p:
                continue

            parent_work = [r for r in parent["rows"] if r.get("label") not in ("R1", "Hoàn tất")]
            p_work = [r for r in p["rows"] if r.get("label") != "Hoàn tất"]
            if len(parent_work) < 4 or not p_work:
                continue

            last_limb_sts = int(p_work[-1]["stitch_count"])
            if p["shape"] == "flat_disc":
                flat_k = max(3, min(5, max(3, last_limb_sts // 5)))
            else:
                flat_k = max(2, min(5, last_limb_sts // 2))

            used_set = used_rows_by_parent.setdefault(parent["id"], set())
            target_frac = (
                0.68 if (role in ("ear", "horn") and parent is head_part)
                else (0.46 if role in ("trunk", "snout") else (0.30 if role in ("leg", "tail") else 0.62))
            )
            ideal_idx = int(round(target_frac * (len(parent_work) - 1)))

            plain_candidates = [
                (idx, r) for idx, r in enumerate(parent_work)
                if r.get("stitches") == ["sc"]
                and r["row"] not in used_set
                and r["stitch_count"] >= (qty * 2 + 4)
            ]

            target_row = None
            if plain_candidates:
                _, target_row = min(plain_candidates, key=lambda pair: abs(pair[0] - ideal_idx))
            else:
                # Auto-insert 1 plain round right at ideal height (preserving exact stitch count) if parent has wide enough rows
                wide_candidates = [
                    (idx, r) for idx, r in enumerate(parent_work)
                    if r["stitch_count"] >= (qty * 2 + 4)
                ]
                if wide_candidates:
                    w_idx, anchor_r = min(wide_candidates, key=lambda pair: abs(pair[0] - ideal_idx))
                    sts_count = int(anchor_r["stitch_count"])
                    inserted_row = {
                        "row": anchor_r["row"] + 1,
                        "label": "R?",
                        "instruction": f"{sts_count} {sc_lbl}",
                        "stitch_count": sts_count,
                        "stitches": ["sc"],
                        "visual_groups": [{"seq": [{"op": "sc", "count": sts_count}], "repeat": 1, "blo": False}],
                        "color_name": anchor_r.get("color_name", parent["color_name"]),
                        "color_hex": anchor_r.get("color_hex", parent["color_hex"]),
                        "color_change": False,
                        "note": "",
                    }
                    raw_pos = parent["rows"].index(anchor_r) + 1
                    parent["rows"].insert(raw_pos, inserted_row)
                    for r_num, r_obj in enumerate(parent["rows"][:-1], start=1):
                        r_obj["row"] = r_num
                        r_obj["label"] = f"R{r_num}"
                    parent["rows"][-1]["row"] = len(parent["rows"])
                    _recompute_part_stats(parent, craft, yarn)
                    target_row = inserted_row

            if target_row is None:
                continue

            max_k_for_row = max(2, (int(target_row["stitch_count"]) - 4) // qty)
            flat_k = min(flat_k, max_k_for_row)
            if flat_k < 2:
                continue

            if _make_crochet_in_row_partition(target_row, p["name"], flat_k, qty, notation):
                used_set.add(target_row["row"])
                p_end = p["rows"][-1]
                if p["shape"] == "flat_disc":
                    p_end["instruction"] = (
                        f"Gập 2 mép đáy thẳng hàng & móc {flat_k} {sc_lbl} khóa mép nối (chừa 8cm giấu sợi, KHÔNG cần khâu)"
                    )
                else:
                    p_end["instruction"] = (
                        f"Gập dẹt miệng thành 2 lớp, móc {flat_k} {sc_lbl} xuyên QUA CẢ 2 MÉP để khóa phẳng "
                        f"(chừa 8-10cm giấu sợi, KHÔNG cần khâu)"
                    )
                p_end["stitches"] = ["sl st", "no_sew_join"]
                p_end["no_sew_join"] = True
                p_end["join_guide_id"] = "no_sew_join"
                p_end["note"] = "🧶 Chỉ nhồi bông nhẹ ~2/3 dưới (bỏ rỗng 1/3 miệng) để chi tiết rủ tự nhiên khi móc kẹp vào thân/đầu."
                p["attach_note"] = (
                    f"🧶 ĐÃ MÓC KẸP TRỰC TIẾP TRONG CHART {parent['name']} ({target_row['label']}): Không khâu rời!"
                )
                p["no_sew_target"] = f"{parent['name']} · {target_row['label']}"

        # 3b) SURFACE PICKUP / CROCHET-ON FOR CROWN, LEAF, HANDLE, SOIL, STEM, BELLY/SNOUT PATCHES
        crown_parent = head_part or body_part or generated_parts[0]
        for p, role in zip(generated_parts, roles):
            if p.get("rows") and p["rows"][-1].get("no_sew_join"):
                continue
            if p is body_part or p is head_part:
                continue
            p_work = [r for r in p["rows"] if r.get("label") != "Hoàn tất"]
            if not p_work:
                continue
            parent = part_by_id.get(p.get("attach_to") or "") or crown_parent

            if role in ("crown", "leaf") and parent is not p:
                top_sts = int(parent["rows"][-2]["stitch_count"]) if len(parent["rows"]) >= 2 else 6
                if role == "crown" and parent in (head_part, body_part) and not parent.get("no_sew_neck"):
                    p_end_par = parent["rows"][-1]
                    p_end_par["instruction"] = (
                        f"DỪNG ở {top_sts} mũi chóp đỉnh (không giấu sợi vội) — đổi sang màu {p['color_name']} móc nối thẳng lên {p['name']}"
                    )
                    p_end_par["stitches"] = ["sl st", "no_sew_join"]
                    p_end_par["no_sew_join"] = True
                    p_end_par["join_guide_id"] = "no_sew_join"
                r1 = p_work[0]
                r1_cnt = int(r1.get("stitch_count", 6))
                r1["instruction"] = f"[Móc nối trực tiếp trên {top_sts} mũi chóp {parent['name']}] {r1_cnt} {sc_lbl}"
                r1["stitches"] = ["no_sew_join", "sc"]
                r1["visual_groups"] = [{"seq": [{"op": "no_sew_join", "count": r1_cnt}], "repeat": 1, "blo": False}]
                r1["no_sew_join"] = True
                r1["join_guide_id"] = "no_sew_join"
                p_end = p["rows"][-1]
                p_end["instruction"] = (
                    f"{sl_lbl} khóa lại vào gốc đỉnh {parent['name']}, cắt sợi & giấu đuôi vào trong (KHÔNG cần khâu)"
                )
                p_end["stitches"] = ["sl st", "no_sew_join"]
                p_end["no_sew_join"] = True
                p_end["join_guide_id"] = "no_sew_join"
                p["attach_note"] = f"🧶 MÓC NỐI TRỰC TIẾP TRÊN CHÓP {parent['name']}: Không khâu rời!"
                p["no_sew_target"] = f"Chóp {parent['name']}"

            elif role == "handle" and parent is not p:
                parent_work = [r for r in parent["rows"] if r.get("label") not in ("R1", "Hoàn tất")]
                r_top = parent_work[-2]["label"] if len(parent_work) >= 3 else "trên"
                r_bot = parent_work[min(len(parent_work) - 1, max(1, len(parent_work) // 3))]["label"] if parent_work else "dưới"
                ch_lbl = _format_crochet_token("ch", notation)
                r1 = p_work[0]
                r1_cnt = int(r1.get("stitch_count", 8))
                r1["instruction"] = f"[Nối len trực tiếp vào sườn {parent['name']} ({r_top})] {r1_cnt} {ch_lbl} / {sc_lbl} tạo quai"
                r1["stitches"] = ["no_sew_join", "ch", "sc"]
                r1["visual_groups"] = [{"seq": [{"op": "no_sew_join", "count": min(6, r1_cnt)}], "repeat": 1, "blo": False}]
                r1["no_sew_join"] = True
                r1["join_guide_id"] = "no_sew_join"
                p_end = p["rows"][-1]
                p_end["instruction"] = f"Móc 3 {sl_lbl}/{sc_lbl} khóa đầu quai vào sườn {parent['name']} ({r_bot}), giấu đuôi sợi (KHÔNG khâu rời)"
                p_end["stitches"] = ["sl st", "no_sew_join"]
                p_end["no_sew_join"] = True
                p_end["join_guide_id"] = "no_sew_join"
                p["attach_note"] = f"🧶 MÓC QUAI NỐI LIỀN 2 ĐẦU trực tiếp tại sườn {parent['name']} ({r_top} → {r_bot})."
                p["no_sew_target"] = f"Sườn {parent['name']} ({r_top}→{r_bot})"

            elif role in ("soil", "stem", "flesh", "belly", "snout", "accent", "bow") and parent is not p:
                r1 = p_work[0]
                r1_cnt = int(r1.get("stitch_count", 6))
                p_end = p["rows"][-1]
                if role in ("soil", "stem"):
                    spot = "vòng BLO miệng" if role == "soil" else "vòng tâm"
                    r1["instruction"] = f"[Bắt mũi trực tiếp từ {spot} {parent['name']}] {r1_cnt} {sc_lbl}"
                    r1["stitches"] = ["no_sew_join", "sc"]
                    r1["visual_groups"] = [{"seq": [{"op": "no_sew_join", "count": r1_cnt}], "repeat": 1, "blo": False}]
                    p_end["instruction"] = f"{sl_lbl} nối tiếp sang phần kế tiếp hoặc rút tâm giấu sợi (KHÔNG khâu rời)"
                    p["attach_note"] = f"🧶 MÓC LIỀN MẠCH TỪ {parent['name']}: Bắt trực tiếp từ {spot}, không may rời."
                elif role == "flesh":
                    p_end["instruction"] = (
                        f"Úp mặt trái áp vào {parent['name']}, móc 1 vòng {sc_lbl} viền mép xuyên QUA CẢ 2 MẶT (Join-As-You-Go) — KHÔNG khâu!"
                    )
                    p["attach_note"] = f"🧶 VIỀN GHÉP MẶT KHÔNG KHÂU (Join-As-You-Go) trực tiếp cùng {parent['name']}."
                else:
                    p_end["instruction"] = (
                        f"Áp mặt chính diện của {parent['name']}, dùng mũi trượt {sl_lbl} viền sát chân mép (Surface Crochet) cố định liền mặt — KHÔNG cần kim khâu"
                    )
                    p["attach_note"] = f"🧶 MÓC VIỀN CỐ ĐỊNH TRỰC TIẾP (Surface Slip-Stitch) lên mặt trước {parent['name']}."
                r1["no_sew_join"] = True
                r1["join_guide_id"] = "no_sew_join"
                r1["stitches"] = list(dict.fromkeys(["no_sew_join"] + [s for s in r1.get("stitches", []) if s != "MR"]))
                p_end["stitches"] = ["sl st", "no_sew_join"]
                p_end["no_sew_join"] = True
                p_end["join_guide_id"] = "no_sew_join"
                p["no_sew_target"] = parent["name"]

    elif craft == "knitting" and assembly_mode == "no_sew":
        for p, role in zip(generated_parts, roles):
            if role in ("arm", "leg", "ear", "handle", "sleeve") and p is not body_part:
                p["attach_note"] = (
                    f"🥢 ĐAN NỐI VÒNG KHÔNG MAY (Magic Loop / DPN): Dùng kim khều mũi quanh vị trí gắn {p['name']} trên thân "
                    f"hoặc đan nối vòng kín để hạn chế tối đa đường khâu."
                )
                if p.get("rows"):
                    p["rows"][-1]["join_guide_id"] = "knit_seamless"
                    p["rows"][-1]["no_sew_join"] = True

    # Assign chronological practical crocheting/knitting order (practice_stage 1..4)
    stage_sub = {
        "inner_ear": (1, 10, "Bước 1 · Móc trước để lót tai"),
        "leg": (1, 20, "Bước 1 · Móc trước để kẹp vào Thân"),
        "tentacle": (1, 22, "Bước 1 · Móc trước để nối vòng đáy"),
        "petal": (1, 24, "Bước 1 · Móc trước để nối vòng"),
        "tail": (1, 30, "Bước 1 · Móc trước để kẹp vào Thân"),
        "arm": (1, 40, "Bước 1 · Móc trước để kẹp vào Thân"),
        "wing": (1, 45, "Bước 1 · Móc trước để kẹp vào Thân"),
        "fin": (1, 48, "Bước 1 · Móc trước để kẹp vào Thân"),
        "ear": (1, 50, "Bước 1 · Móc trước để kẹp vào Đầu"),
        "horn": (1, 55, "Bước 1 · Móc trước để kẹp vào Đầu"),
        "trunk": (1, 60, "Bước 1 · Móc trước để kẹp mặt Đầu"),
        "body": (2, 10, "Bước 2 · Trục Thân chính (nối sẵn tay/chân)"),
        "pot": (2, 10, "Bước 2 · Trục chính"),
        "head": (3, 10, "Bước 3 · Nối cổ Thân → Đầu liền mạch"),
        "soil": (4, 15, "Bước 4 · Bắt trực tiếp vòng trong miệng Chậu"),
        "stem": (4, 18, "Bước 4 · Móc vươn thẳng từ tâm Đất"),
        "leaf": (4, 22, "Bước 4 · Móc nối trực tiếp trên đỉnh"),
        "crown": (4, 25, "Bước 4 · Móc nối tiếp ngay trên chóp"),
    }
    for orig_idx, (p, role) in enumerate(zip(generated_parts, roles)):
        target_lbl = str(p.get("no_sew_target") or "")
        is_crocheted_in = p.get("rows") and p["rows"][-1].get("join_guide_id") == "no_sew_join" and "· R" in target_lbl
        if p is body_part:
            st, sub, badge = 2, 10, "Bước 2 · Trục Thân (gắn sẵn chi tiết)"
        elif p is head_part and body_part is not None and head_part.get("attach_note", "").startswith(("🧶 MÓC NỐI CỔ", "🥢 ĐAN NỐI CỔ")):
            st, sub, badge = 3, 10, "Bước 3 · Đầu nối cổ liền Thân"
        elif p is head_part and body_part is None:
            st, sub, badge = 2, 10, "Bước 2 · Thân & Đầu liền khối"
        elif role == "cap" and not p.get("attach_to"):
            st, sub, badge = 2, 10, "Bước 2 · Trục chính"
        elif is_crocheted_in:
            st, sub, badge = 1, stage_sub.get(role, (1, 62, ""))[1], f"Bước 1 · Móc trước để kẹp ({target_lbl})"
        elif role in stage_sub:
            st, sub, badge = stage_sub[role]
        elif role in ("snout", "belly", "flesh", "handle", "accent", "bow", "pit", "cap"):
            st, sub, badge = 4, 28, "Bước 4 · Móc nối tiếp lên bề mặt / đỉnh"
        else:
            st, sub, badge = (1, 70, "Bước 1 · Chi tiết chờ nối") if target_lbl else (2 if orig_idx == 0 else 4, 30, "Bước hoàn thiện")

        p["practice_stage"] = st
        p["practice_badge"] = badge
        p["practice_sort_key"] = (st, sub, orig_idx)

    # 4) UNIVERSAL PRE-CLOSURE SAFETY EYES & FACE EMBROIDERY CUE
    has_character_face = (
        head_part is not None
        or any(r in ("eye", "snout") or p.get("face_blush") for p, r in zip(generated_parts, roles))
        or bool(analysis.get("face_details"))
    )
    if has_character_face:
        face_host = head_part or body_part or generated_parts[0]
        host_work = [r for r in face_host["rows"] if r.get("label") not in ("R1", "Hoàn tất")]
        if len(host_work) >= 4:
            # Find row right before closing decreases begin (~62-75% height)
            eye_row = host_work[min(len(host_work) - 1, max(1, int(len(host_work) * 0.68)))]
            if not eye_row.get("face_embroidery"):
                eye_row["face_embroidery"] = True
                eye_row["stitches"] = list(dict.fromkeys(eye_row.get("stitches", []) + ["face_embroidery"]))
                eye_note = "👁️ NHỚ GẮN MẮT AN TOÀN & THÊU MẶT ngay trước các hàng giảm đóng chóp đầu!"
                eye_row["note"] = f"{eye_note} {eye_row.get('note', '')}".strip()

        head_w = float(face_host["dimensions_cm"]["width"])
        eye_mm = 6 if head_w < 5.5 else (8 if head_w < 8.5 else (10 if head_w < 12.0 else 12))
        face_txt = str(analysis.get("face_details") or "").strip() or (
            f"Lắp cặp mắt chốt an toàn ~{eye_mm}mm ở khoảng 60-65% chiều cao {face_host['name']} trước khi đóng chóp "
            f"(cách nhau 5-6 mũi, ấn chốt mặt trong thật khít). Thêu viền mí trắng, mũi chữ Y/T và dặm 2 vệt má hồng."
        )
        extra_steps.append({
            "step": "Hoàn thiện khuôn mặt",
            "title": "Gắn mắt chốt & thêu biểu cảm có hồn",
            "detail": face_txt,
            "tutorial_id": "face_embroidery",
        })

    if assembly_mode == "no_sew":
        for p in generated_parts:
            if p.get("rows"):
                last_r = p["rows"][-1]
                if "chừa đuôi dài 20cm để khâu ráp" in last_r.get("instruction", ""):
                    last_r["instruction"] = last_r["instruction"].replace(
                        "cắt sợi chừa đuôi dài 20cm để khâu ráp",
                        "cắt sợi và giấu đuôi len gọn vào mặt trong (không cần khâu ráp)",
                    )

    return extra_steps


def generate_full_project(
    analysis: dict[str, Any],
    craft: str = "crochet",
    yarn_id: str = "milk_cotton_50g",
    notation: str = "us",
    scale_factor: float = 1.0,
    assembly_mode: str = "no_sew",
) -> dict[str, Any]:
    """Generate a complete step-by-step craft project from an object analysis dictionary."""
    assembly_mode = "separate" if str(assembly_mode or "no_sew").strip().lower() == "separate" else "no_sew"
    yarn = get_yarn_profile(yarn_id)
    raw_parts = analysis.get("parts", [])
    generated_parts: list[dict[str, Any]] = []

    for idx, raw_part in enumerate(raw_parts):
        scaled = dict(raw_part)
        scaled["id"] = raw_part.get("id") or f"part_{idx + 1}"
        scaled["width_cm"] = round(float(raw_part.get("width_cm", 8.0)) * scale_factor, 1)
        scaled["height_cm"] = round(float(raw_part.get("height_cm", 8.0)) * scale_factor, 1)
        if raw_part.get("top_width_cm") is not None:
            scaled["top_width_cm"] = round(float(raw_part["top_width_cm"]) * scale_factor, 1)
        if raw_part.get("depth_cm") is not None:
            scaled["depth_cm"] = round(float(raw_part["depth_cm"]) * scale_factor, 1)
        pos3d = raw_part.get("pos_3d")
        if isinstance(pos3d, (list, tuple)) and len(pos3d) == 3:
            scaled["pos_3d"] = [round(float(v) * scale_factor, 2) for v in pos3d]
        if raw_part.get("radial_radius") is not None:
            scaled["radial_radius"] = round(float(raw_part["radial_radius"]) * scale_factor, 2)
        generated_parts.append(generate_part_pattern(scaled, craft=craft, yarn_id=yarn_id, notation=notation))

    craft_extra_steps = _apply_craftsmanship_and_no_sew(
        generated_parts, analysis, craft=craft, yarn=yarn, notation=notation, assembly_mode=assembly_mode
    )

    # Aggregate yarn requirements by color
    color_totals: dict[str, dict[str, Any]] = {}
    total_stitches = 0
    total_grams = 0.0
    total_meters = 0.0
    unique_stitches: set[str] = set()

    for p in generated_parts:
        total_stitches += p["total_stitches"]
        total_grams += p["yarn_grams"]
        total_meters += p["yarn_meters"]
        breakdown = p.get("color_breakdown") or [
            {"color_name": p["color_name"], "color_hex": p["color_hex"], "grams": p["yarn_grams"], "meters": p["yarn_meters"]}
        ]
        for cb in breakdown:
            c_key = f"{cb['color_name']}|{cb['color_hex']}"
            if c_key not in color_totals:
                color_totals[c_key] = {
                    "color_name": cb["color_name"],
                    "color_hex": cb["color_hex"],
                    "grams": 0.0,
                    "meters": 0.0,
                }
            color_totals[c_key]["grams"] = round(color_totals[c_key]["grams"] + cb["grams"], 1)
            color_totals[c_key]["meters"] = round(color_totals[c_key]["meters"] + cb["meters"], 1)
        for r in p["rows"]:
            unique_stitches.update(r.get("stitches", []))

    for es in craft_extra_steps:
        if es.get("tutorial_id"):
            unique_stitches.add(es["tutorial_id"])

    # Chronological execution sequence of parts for the integrated No-Sew practice chart
    sorted_for_practice = sorted(generated_parts, key=lambda item: item.get("practice_sort_key", (2, 0, 0)))
    practice_sequence = [p["id"] for p in sorted_for_practice]
    for p in generated_parts:
        p.pop("practice_sort_key", None)

    # Build assembly steps — in no_sew mode, only summarize connections already embedded inline + facial embroidery
    assembly_steps: list[dict[str, str]] = []
    if assembly_mode == "no_sew":
        joined_names = [
            f"{p['name']} ({p.get('no_sew_target') or 'nối trực tiếp'})"
            for p in generated_parts
            if p.get("no_sew_target") or str(p.get("attach_note", "")).startswith(("🧶", "🥢"))
        ]
        if joined_names:
            assembly_steps.append({
                "step": "Tổng kết nối liền",
                "title": "✅ Toàn bộ các bộ phận chính đã gắn liền ngay trong Chart thực hành",
                "detail": "Không cần khâu ráp từng mảnh: " + " · ".join(joined_names) + ".",
                "tutorial_id": "no_sew_join" if craft == "crochet" else "knit_seamless",
            })
        for p in generated_parts:
            p_role = _infer_part_role(p)
            if p.get("attach_note") and not str(p.get("attach_note")).startswith(("🧶", "🥢")) and p_role not in ("body", "pot"):
                if "trung tâm" not in p["attach_note"] and "liền" not in p["attach_note"]:
                    assembly_steps.append({
                        "step": "Chi tiết hoàn thiện",
                        "title": f"Hoàn thiện {p['name']} ({p['quantity']}×)",
                        "detail": p["attach_note"],
                    })
    else:
        step_num = 1
        for p in generated_parts:
            if p.get("attach_note"):
                step_item: dict[str, str] = {
                    "step": f"Bước ráp {step_num}",
                    "title": f"Gắn {p['name']} ({p['quantity']}×)",
                    "detail": p["attach_note"],
                }
                if "MÓC KẸP" in p["attach_note"] or "NỐI ĐÁY" in p["attach_note"]:
                    step_item["tutorial_id"] = "no_sew_join"
                elif "NỐI CỔ LIỀN" in p["attach_note"]:
                    step_item["tutorial_id"] = "neck_continue"
                elif "Magic Loop" in p["attach_note"] or "khều mũi" in p["attach_note"]:
                    step_item["tutorial_id"] = "knit_seamless"
                assembly_steps.append(step_item)
                step_num += 1

    for es in craft_extra_steps:
        if assembly_mode == "no_sew" and es.get("tutorial_id") == "neck_continue":
            continue
        if es.get("tutorial_id") == "neck_continue" and any(a.get("tutorial_id") == "neck_continue" for a in assembly_steps):
            continue
        assembly_steps.append(es)

    if not assembly_steps:
        assembly_steps.append({
            "step": "Bước hoàn thiện",
            "title": "Giấu sợi & tạo dáng",
            "detail": "Dùng kim khâu len giấu toàn bộ đuôi sợi vào bên trong thân, nắn nhẹ để sản phẩm cân đối.",
        })

    # Estimated time (approx 22-28 stitches/minute for beginners-intermediate)
    est_minutes = max(15, int(round(total_stitches / 24.0)))
    needs_stuffing = any(p["stuffing"] for p in generated_parts)
    tool_label = (
        f"Kim móc {yarn.hook_mm} mm"
        if craft == "crochet"
        else f"Que đan vòng / 2 đầu {yarn.needle_mm} mm"
    )

    materials = [
        {"item": tool_label, "detail": f"Phù hợp {yarn.name_vi}"},
        {"item": "Kim đánh dấu mũi (Stitch marker)", "detail": "1–2 cái để đánh dấu đầu vòng"},
        {"item": "Kim khâu len đầu tù & kéo", "detail": "Để ráp các chi tiết trang trí và giấu sợi"},
    ]
    if needs_stuffing:
        materials.append({"item": "Bông gòn bi nhồi thú", "detail": f"Khoảng {max(15, int(total_grams * 0.8))}g"})
    for extra in analysis.get("extra_materials", []):
        materials.append({"item": extra, "detail": "Trang trí hoàn thiện"})

    return {
        "project_title": analysis.get("object_name", "Mẫu len tùy chỉnh"),
        "category": analysis.get("category", "Amigurumi / Đồ thủ công"),
        "confidence": analysis.get("confidence", 0.9),
        "analysis_mode": analysis.get("analysis_mode", "offline_cv"),
        "analysis_summary": analysis.get("summary_vi", ""),
        "craft": craft,
        "craft_vi": "Móc len (Crochet)" if craft == "crochet" else "Đan len (Knitting)",
        "assembly_mode": assembly_mode,
        "assembly_mode_vi": "Nối liền không khâu (No-Sew)" if assembly_mode == "no_sew" else "Móc/Đan rời & khâu ráp",
        "notation": notation,
        "yarn": {
            "id": yarn.id,
            "name_vi": yarn.name_vi,
            "hook_mm": yarn.hook_mm,
            "needle_mm": yarn.needle_mm,
            "gauge": f"{int(yarn.sts_per_10cm)} mũi × {int(yarn.rows_per_10cm)} hàng = 10×10 cm",
        },
        "scale_factor": scale_factor,
        "stats": {
            "total_parts": sum(p["quantity"] for p in generated_parts),
            "total_stitches": total_stitches,
            "total_grams": round(total_grams, 1),
            "total_meters": round(total_meters, 1),
            "estimated_minutes": est_minutes,
        },
        "color_palette": list(color_totals.values()),
        "materials": materials,
        "required_stitches": sorted(unique_stitches),
        "practice_sequence": practice_sequence,
        "parts": generated_parts,
        "assembly_steps": assembly_steps,
    }
