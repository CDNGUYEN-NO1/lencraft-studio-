"""Automated unit and API integration tests for LenCraft Studio."""

from __future__ import annotations

import base64
import io
import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

from PIL import Image, ImageDraw

from backend.object_analyzer import DEMO_PRESETS, VALID_SHAPES, _normalize_gemini_analysis, _score_gemini_model, analyze_object, test_gemini_key
from backend.pattern_engine import generate_full_project, generate_part_pattern
from backend.server import create_server
from backend.stitch_library import list_stitches
from build_standalone import build_standalone


def _make_synthetic_image_b64(kind: str = "sphere") -> str:
    img = Image.new("RGB", (240, 240), (245, 242, 236))
    draw = ImageDraw.Draw(img)
    if kind == "sphere":
        draw.ellipse([55, 55, 185, 185], fill=(138, 177, 125))
    elif kind == "cylinder":
        draw.rectangle([75, 35, 165, 205], fill=(95, 145, 195))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


class PatternEngineTests(unittest.TestCase):
    def test_all_shapes_crochet_and_knitting(self) -> None:
        for shape in VALID_SHAPES:
            for craft in ("crochet", "knitting"):
                part = {
                    "id": f"test_{shape}",
                    "name": f"Test {shape}",
                    "shape": shape,
                    "width_cm": 8.0,
                    "height_cm": 9.0,
                    "top_width_cm": 10.0 if shape == "frustum" else None,
                    "quantity": 1,
                }
                res = generate_part_pattern(part, craft=craft, yarn_id="milk_cotton_50g", notation="us")
                self.assertGreaterEqual(len(res["rows"]), 4, msg=f"{shape}/{craft}")
                prev = None
                for row in res["rows"]:
                    cnt = row["stitch_count"]
                    self.assertGreater(cnt, 0)
                    self.assertIn("visual_groups", row)
                    self.assertTrue(len(row["visual_groups"]) >= 1)
                    if prev is not None and row["label"] not in ("Hoàn tất",):
                        # Cannot more than double or halve more than half in one round
                        self.assertLessEqual(cnt, prev * 2, msg=f"{shape}/{craft} {row}")
                        self.assertGreaterEqual(cnt, prev - (prev // 2), msg=f"{shape}/{craft} {row}")
                    prev = cnt

    def test_cylinder_uses_bend_stitch(self) -> None:
        part = {"name": "Cốc", "shape": "cylinder", "width_cm": 9.0, "height_cm": 10.0}
        crochet = generate_part_pattern(part, craft="crochet", notation="us")
        self.assertTrue(any("BLO" in r["stitches"] for r in crochet["rows"]))
        knit = generate_part_pattern(part, craft="knitting")
        self.assertTrue(any("P" in r["stitches"] for r in knit["rows"]))

    def test_amigurumi_sphere_smooth_6_progression_and_octopus_radial(self) -> None:
        analysis = analyze_object(preset_id="kawaii_octopus")
        self.assertEqual(
            analysis["source_url"],
            "https://www.hookedbyrobin.com/blog/amigurumi-crochet-octopus-pattern",
        )
        proj = generate_full_project(analysis, craft="crochet", yarn_id="worsted_acrylic")
        legs = proj["parts"][0]
        self.assertEqual(legs["quantity"], 8)
        self.assertEqual(legs["radial_radius"], 2.9)
        head = proj["parts"][1]
        counts = [r["stitch_count"] for r in head["rows"] if r["label"] != "Hoàn tất"]
        self.assertEqual(counts[:4], [6, 12, 18, 24])

    def test_all_presets_generate_complete_projects(self) -> None:
        self.assertGreaterEqual(len(DEMO_PRESETS), 34)
        knitting_count = 0
        for preset_id in DEMO_PRESETS:
            analysis = analyze_object(preset_id=preset_id)
            self.assertTrue(analysis.get("source_name"))
            self.assertTrue(str(analysis.get("source_url", "")).startswith("https://"))
            default_craft = analysis.get("default_craft", "crochet")
            if default_craft == "knitting":
                knitting_count += 1
            for craft in (default_craft, "crochet"):
                for notation in ("us", "uk", "vi"):
                    proj = generate_full_project(
                        analysis,
                        craft=craft,
                        yarn_id=analysis.get("default_yarn", "milk_cotton_50g"),
                        notation=notation,
                    )
                    self.assertGreater(proj["stats"]["total_stitches"], 50, msg=f"{preset_id}/{craft}")
                    self.assertGreater(proj["stats"]["total_grams"], 1.0, msg=f"{preset_id}/{craft}")
                    self.assertTrue(len(proj["assembly_steps"]) >= 1)
        self.assertGreaterEqual(knitting_count, 8)


class OfflineVisionTests(unittest.TestCase):
    def test_offline_cv_sphere_and_cylinder(self) -> None:
        sphere_b64 = _make_synthetic_image_b64("sphere")
        res_sphere = analyze_object(image_base64=sphere_b64, prefer_gemini=False)
        self.assertEqual(res_sphere["analysis_mode"], "offline_cv")
        self.assertIn("vision_metrics", res_sphere)
        self.assertTrue(len(res_sphere["parts"]) >= 1)
        proj = generate_full_project(res_sphere, craft="crochet")
        self.assertGreater(proj["stats"]["total_stitches"], 40)

        cyl_b64 = _make_synthetic_image_b64("cylinder")
        res_cyl = analyze_object(image_base64=cyl_b64, prefer_gemini=False)
        self.assertIn(res_cyl["parts"][0]["shape"], ("cylinder", "ellipsoid"))

    def test_stitch_library_filters(self) -> None:
        all_st = list_stitches()
        self.assertGreaterEqual(len(all_st), 15)
        crochet_basic = list_stitches(craft="crochet", level="basic")
        self.assertTrue(all(s["craft"] == "crochet" and s["level"] == "basic" for s in crochet_basic))
        knit_adv = list_stitches(craft="knitting", level="advanced")
        self.assertTrue(len(knit_adv) >= 1)
        crochet_cc = [s for s in list_stitches(craft="crochet") if s["id"] == "color_change"]
        knit_cc = [s for s in list_stitches(craft="knitting") if s["id"] == "knit_color_change"]
        self.assertEqual(len(crochet_cc), 1)
        self.assertEqual(len(knit_cc), 1)
        self.assertGreaterEqual(len(crochet_cc[0]["steps_vi"]), 4)

    def test_striped_bee_generates_color_change_rows_and_palette(self) -> None:
        analysis = analyze_object(preset_id="chonky_bee")
        proj = generate_full_project(analysis, craft="crochet", yarn_id="velvet_chenille")
        self.assertIn("color_change", proj["required_stitches"])
        body = proj["parts"][0]
        switch_rows = [r for r in body["rows"] if r.get("color_change")]
        self.assertGreaterEqual(len(switch_rows), 2)
        palette_names = [c["color_name"] for c in proj["color_palette"]]
        self.assertIn("Vàng chanh", palette_names)
        self.assertIn("Nâu socola", palette_names)


class ServerApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        os.environ["LENCRAFT_QUIET"] = "1"
        cls.server = create_server("127.0.0.1", 0)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def _url(self, path: str) -> str:
        return f"http://127.0.0.1:{self.port}{path}"

    def test_static_and_get_endpoints(self) -> None:
        with urllib.request.urlopen(self._url("/")) as resp:
            self.assertEqual(resp.status, 200)
            html = resp.read().decode("utf-8")
            self.assertIn("LenCraft Studio", html)

        with urllib.request.urlopen(self._url("/js/app.js")) as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn("javascript", resp.headers.get("Content-Type", ""))

        with urllib.request.urlopen(self._url("/api/options")) as resp:
            opts = json.loads(resp.read().decode("utf-8"))
            self.assertGreaterEqual(len(opts["presets"]), 4)
            self.assertGreaterEqual(len(opts["yarn_profiles"]), 4)

    def test_analyze_and_regenerate_endpoints(self) -> None:
        b64 = _make_synthetic_image_b64("sphere")
        req = urllib.request.Request(
            self._url("/api/analyze"),
            data=json.dumps({"image_base64": b64, "craft": "crochet", "prefer_gemini": False}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIn("analysis", data)
            self.assertIn("project", data)

        regen_req = urllib.request.Request(
            self._url("/api/regenerate"),
            data=json.dumps({
                "analysis": data["analysis"],
                "craft": "knitting",
                "yarn_id": "worsted_acrylic",
                "scale_factor": 1.2,
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(regen_req) as resp:
            regen = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(regen["project"]["craft"], "knitting")
            self.assertEqual(regen["project"]["scale_factor"], 1.2)

    def test_gemini_key_check_empty_returns_400(self) -> None:
        req = urllib.request.Request(
            self._url("/api/test-gemini"),
            data=json.dumps({"api_key": ""}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req)
        self.assertEqual(ctx.exception.code, 400)
        body = json.loads(ctx.exception.read().decode("utf-8"))
        self.assertFalse(body["ok"])
        self.assertIn("Chưa nhập", body["error"])


class StandaloneBuildTests(unittest.TestCase):
    def test_build_standalone_html(self) -> None:
        out_path = build_standalone()
        self.assertTrue(out_path.is_file())
        content = out_path.read_text(encoding="utf-8")
        self.assertIn("window.__LENCRAFT_DATA__", content)
        self.assertIn("installStandaloneApi()", content)
        self.assertIn("mountViewer3D", content)
        self.assertIn("InstancedMesh", content)
        self.assertIn("saveCurrentProject", content)
        self.assertNotIn('href="/css/styles.css"', content)
        self.assertNotIn('src="/js/app.js"', content)
        self.assertNotIn('src="/js/vendor/three.min.js"', content)

    def test_gemini_model_auto_ranking(self) -> None:
        models = [
            "gemini-3.5-pro",
            "gemini-4-hydrogen",
            "gemini-3.5-flash-lite",
            "gemini-3.5-flash",
            "gemini-3.8-flash",
        ]
        ranked = sorted(models, key=_score_gemini_model, reverse=True)
        self.assertEqual(ranked[0], "gemini-3.8-flash")
        self.assertEqual(ranked[1], "gemini-3.5-flash")
        self.assertEqual(ranked[2], "gemini-3.5-flash-lite")
        self.assertEqual(ranked[3], "gemini-3.5-pro")
        self.assertEqual(ranked[-1], "gemini-4-hydrogen")

    def test_gemini_503_auto_fallback(self) -> None:
        class _FakeOkResp:
            def __init__(self, data: dict) -> None:
                self._raw = json.dumps(data).encode("utf-8")
            def read(self) -> bytes:
                return self._raw
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        calls: list[str] = []

        def fake_urlopen(req, timeout=35):
            url = req.full_url
            calls.append(url)
            if "/models?" in url:
                return _FakeOkResp({
                    "models": [
                        {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                    ]
                })
            if "gemini-3.8-flash" in url:
                raise urllib.error.HTTPError(
                    url, 503, "Service Unavailable", {},
                    io.BytesIO(b'{"error":{"message":"high demand"}}'),
                )
            return _FakeOkResp({"candidates": [{"content": {"parts": [{"text": "OK"}]}}]})

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = test_gemini_key("AIzaTestKey123", preferred_model="auto")
            self.assertTrue(res["ok"])
            self.assertEqual(res["model"], "gemini-3.5-flash-lite")
            self.assertTrue(any("gemini-3.8-flash" in u for u in calls) or any("gemini-3.5-flash-lite" in u for u in calls))

    def test_gemini_timeout_falls_back_cleanly(self) -> None:
        class _FakeOkResp:
            def __init__(self, data: dict) -> None:
                self._raw = json.dumps(data).encode("utf-8")
            def read(self) -> bytes:
                return self._raw
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=35):
            url = req.full_url
            if "/models?" in url:
                return _FakeOkResp({
                    "models": [
                        {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                    ]
                })
            if "gemini-3.8-flash" in url:
                raise TimeoutError("The read operation timed out")
            return _FakeOkResp({"candidates": [{"content": {"parts": [{"text": "OK"}]}}]})

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = test_gemini_key("AIzaTestKey456", preferred_model="auto")
            self.assertTrue(res["ok"])
            self.assertEqual(res["model"], "gemini-3.5-flash-lite")

    def test_gemini_parallel_probe_filters_retired_2x_and_picks_35_flash_lite(self) -> None:
        class _FakeOkResp:
            def __init__(self, data: dict) -> None:
                self._raw = json.dumps(data).encode("utf-8")
            def read(self) -> bytes:
                return self._raw
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        probed_urls: list[str] = []

        def fake_urlopen(req, timeout=35):
            url = req.full_url
            probed_urls.append(url)
            if "/models?" in url:
                return _FakeOkResp({
                    "models": [
                        {"name": "models/gemini-4-hydrogen", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.7-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
                    ]
                })
            if "gemini-3.5-flash-lite" in url:
                return _FakeOkResp({"candidates": [{"content": {"parts": [{"text": "OK"}]}}]})
            raise TimeoutError("The read operation timed out")

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = test_gemini_key("AIzaParallelTestKey999", preferred_model="auto")
            self.assertTrue(res["ok"])
            self.assertEqual(res["model"], "gemini-3.5-flash-lite")
            # Retired 2.x models must be filtered out completely when 3.x models exist
            avail_ids = [m["id"] for m in res["available_models"]]
            self.assertNotIn("gemini-2.5-flash", avail_ids)
            self.assertNotIn("gemini-2.5-flash-lite", avail_ids)
            self.assertNotIn("gemini-2.0-flash", avail_ids)
            self.assertFalse(any("gemini-2." in u for u in probed_urls))
            self.assertTrue(any(a["model"] == "gemini-3.5-flash-lite" and a["ok"] for a in res["attempts"]))

    def test_multi_angle_analysis(self) -> None:
        front = _make_synthetic_image_b64("sphere")
        side = _make_synthetic_image_b64("cylinder")
        res = analyze_object(images_base64=[front, side], prefer_gemini=False)
        self.assertEqual(res["angles_count"], 2)

    def test_custom_object_preserves_role_and_attach_pos(self) -> None:
        custom_analysis = {
            "object_name": "Rồng len cầm Pokeball",
            "parts": [
                {
                    "id": "body",
                    "name": "Thân rồng",
                    "role": "body",
                    "attach_pos": "center",
                    "shape": "ellipsoid",
                    "width_cm": 8.0,
                    "height_cm": 9.0,
                    "depth_cm": 7.5,
                    "top_taper": 0.72,
                    "pos_3d": [0.0, -2.0, 0.0],
                },
                {
                    "id": "wings",
                    "name": "Cánh rồng",
                    "role": "wing",
                    "attach_pos": "back",
                    "shape": "ear_triangle",
                    "width_cm": 5.0,
                    "height_cm": 5.5,
                    "depth_cm": 0.8,
                    "quantity": 2,
                    "pos_3d": [4.5, 0.5, -3.0],
                    "rot_deg": [-10, 25, 15],
                    "mirror_x": True,
                },
                {
                    "id": "pokeball",
                    "name": "Quả cầu Pokeball",
                    "role": "held_item",
                    "attach_pos": "front",
                    "shape": "sphere",
                    "width_cm": 3.0,
                    "height_cm": 3.0,
                    "detail_style": "pokeball",
                    "pos_3d": [0.0, -1.0, 4.5],
                },
            ],
        }
        proj = generate_full_project(custom_analysis, craft="crochet", scale_factor=1.5)
        self.assertEqual(proj["parts"][0]["role"], "body")
        self.assertEqual(proj["parts"][0]["top_taper"], 0.72)
        self.assertEqual(proj["parts"][0]["dimensions_cm"]["depth"], 11.2)
        self.assertEqual(proj["parts"][0]["pos_3d"], [0.0, -3.0, 0.0])
        self.assertEqual(proj["parts"][1]["role"], "wing")
        self.assertTrue(proj["parts"][1]["mirror_x"])
        self.assertEqual(proj["parts"][2]["detail_style"], "pokeball")

    def test_normalize_gemini_preserves_3d_fields_and_aliases(self) -> None:
        raw = {
            "object_name": "Rồng con",
            "parts": [
                {
                    "id": "w",
                    "name": "Cánh ×2",
                    "role": "wing",
                    "shape": "wing",
                    "width_cm": 5.0,
                    "height_cm": 6.0,
                    "depth_cm": 0.7,
                    "quantity": 2,
                    "pos_3d": [4.2, 0.5, -2.5],
                    "rot_deg": [-10, 25, 15],
                    "curve": "tail_up",
                    "detail_style": "striped",
                }
            ],
        }
        norm = _normalize_gemini_analysis(raw)
        p = norm["parts"][0]
        self.assertEqual(p["shape"], "ear_triangle")
        self.assertEqual(p["depth_cm"], 0.7)
        self.assertEqual(p["pos_3d"], [4.2, 0.5, -2.5])
        self.assertEqual(p["rot_deg"], [-10.0, 25.0, 15.0])
        self.assertTrue(p["mirror_x"])
        self.assertEqual(p["curve"], "tail_up")
        self.assertEqual(p["detail_style"], "striped")

    def test_no_sew_and_face_tutorials_present(self) -> None:
        by_id = {s["id"]: s for s in list_stitches()}
        for required in ("no_sew_join", "neck_continue", "face_embroidery", "knit_seamless"):
            self.assertIn(required, by_id)
            for field in ("level_vi", "vi_short", "name_en", "name_vi", "summary_vi", "tips_vi", "diagram_type"):
                self.assertTrue(by_id[required].get(field), msg=f"Missing {field} on {required}")

    def test_staggered_amigurumi_rounds_even_symmetry(self) -> None:
        part = {"id": "ball", "name": "Bóng tròn", "shape": "sphere", "width_cm": 10.0, "height_cm": 10.0}
        res = generate_part_pattern(part, craft="crochet", yarn_id="milk_cotton_50g", notation="us")
        # Staggered (2 sc, inc, (4 sc, inc) x 5, 2 sc) when reaching 36 sts
        staggered_rows = [r for r in res["rows"] if len(r["visual_groups"]) == 3 and r["stitch_count"] >= 24]
        self.assertTrue(len(staggered_rows) >= 1)
        for r in staggered_rows:
            self.assertIn(", (", r["instruction"])

    def test_universal_no_sew_scan_character_vs_separate(self) -> None:
        scanned_animal = {
            "object_name": "Gấu bông cầm tim (từ ảnh quét)",
            "parts": [
                {"id": "torso", "name": "Thân gấu", "role": "body", "shape": "ellipsoid", "width_cm": 8.0, "height_cm": 9.0, "stuffing": True, "open_top": False},
                {"id": "head", "name": "Đầu gấu", "role": "head", "shape": "sphere", "width_cm": 8.5, "height_cm": 8.2, "stuffing": True, "open_top": False},
                {"id": "arms", "name": "Tay gấu", "role": "arm", "shape": "tube_handle", "width_cm": 2.4, "height_cm": 5.0, "quantity": 2, "attach_to": "torso"},
                {"id": "ears", "name": "Tai gấu", "role": "ear", "shape": "sphere", "width_cm": 3.0, "height_cm": 3.0, "quantity": 2, "attach_to": "head"},
                {"id": "muzzle", "name": "Mõm tròn", "role": "snout", "shape": "flat_disc", "width_cm": 3.2, "height_cm": 1.2, "attach_to": "head"},
            ],
        }
        no_sew = generate_full_project(scanned_animal, craft="crochet", notation="us", assembly_mode="no_sew")
        self.assertEqual(no_sew["assembly_mode"], "no_sew")
        torso, head, arms, ears, _ = no_sew["parts"]
        # Continuous neck join: body ends open >= 12 sts & head starts with neck_continue (not MR)
        self.assertTrue(torso.get("no_sew_neck"))
        self.assertGreaterEqual(torso["rows"][-1]["stitch_count"], 12)
        self.assertIn("neck_continue", torso["rows"][-1]["stitches"])
        self.assertIn("neck_continue", head["rows"][0]["stitches"])
        self.assertNotIn("MR", head["rows"][0]["stitches"])
        # Crochet-in limbs embedded with exact stitch conservation
        join_rows = [r for p in (torso, head) for r in p["rows"] if r.get("no_sew_join") and "no_sew_join" in r["stitches"]]
        self.assertGreaterEqual(len(join_rows), 2)
        for jr in join_rows:
            vg_sum = sum(
                sum(it["count"] for it in g["seq"]) * g.get("repeat", 1)
                for g in jr["visual_groups"]
            )
            self.assertEqual(vg_sum, jr["stitch_count"])
        self.assertIn("no_sew_join", arms["rows"][-1]["stitches"])
        self.assertIn("no_sew_join", ears["rows"][-1]["stitches"])
        self.assertTrue(any(st.get("tutorial_id") == "face_embroidery" for st in no_sew["assembly_steps"]))

        # Separate sewing mode keeps torso closed at 6 and head starting from MR
        sep = generate_full_project(scanned_animal, craft="crochet", notation="us", assembly_mode="separate")
        self.assertEqual(sep["assembly_mode"], "separate")
        sep_torso, sep_head = sep["parts"][0], sep["parts"][1]
        self.assertFalse(sep_torso.get("no_sew_neck"))
        self.assertEqual(sep_torso["rows"][-1]["stitch_count"], 6)
        self.assertIn("MR", sep_head["rows"][0]["stitches"])
        self.assertFalse(any(r.get("no_sew_join") for p in sep["parts"] for r in p["rows"]))

        # Knitting No-Sew keeps neck stitches live and continues head directly without CO 6
        knit_ns = generate_full_project(scanned_animal, craft="knitting", assembly_mode="no_sew")
        self.assertTrue(knit_ns["parts"][0].get("no_sew_neck"))
        self.assertIn("knit_seamless", knit_ns["parts"][0]["rows"][-1]["stitches"])
        self.assertIn("knit_seamless", knit_ns["parts"][1]["rows"][0]["stitches"])
        self.assertNotIn("CO", knit_ns["parts"][1]["rows"][0]["stitches"])

    def test_zero_leftover_sew_tails_across_all_20_presets_and_practice_sequence(self) -> None:
        for pid in DEMO_PRESETS:
            a = analyze_object(preset_id=pid)
            p = generate_full_project(a, craft=a.get("default_craft", "crochet"), assembly_mode="no_sew")
            sew_left = [
                pt["name"]
                for pt in p["parts"]
                if "cắt sợi chừa đuôi dài 20cm để khâu ráp" in pt["rows"][-1]["instruction"]
            ]
            self.assertEqual(sew_left, [], msg=f"{pid} still has separate-sew tails: {sew_left}")

        el = generate_full_project(analyze_object(preset_id="elephant_crown"), craft="crochet", assembly_mode="no_sew")
        seq = el["practice_sequence"]
        # Stage 1 parts (legs, arms, ears, trunk) must appear BEFORE body, which precedes head, which precedes crown
        self.assertLess(seq.index("elephant_legs"), seq.index("elephant_body"))
        self.assertLess(seq.index("elephant_ears"), seq.index("elephant_body"))
        self.assertLess(seq.index("elephant_body"), seq.index("elephant_head"))
        self.assertLess(seq.index("elephant_head"), seq.index("elephant_crown"))
        crown_part = next(pt for pt in el["parts"] if pt["id"] == "elephant_crown")
        self.assertNotIn("MR", crown_part["rows"][0]["stitches"])
        self.assertTrue(crown_part["rows"][0].get("no_sew_join"))

    def test_spotted_cow_and_two_tone_palette(self) -> None:
        cow = generate_full_project(analyze_object(preset_id="spotted_cow"), craft="crochet", assembly_mode="no_sew")
        self.assertEqual(len(cow["parts"]), 9)
        pal_names = [c["color_name"] for c in cow["color_palette"]]
        self.assertIn("Trắng kem", pal_names)
        self.assertIn("Đen đốm bò", pal_names)
        self.assertIn("Hồng phấn", pal_names)
        self.assertIn("Đỏ đô", pal_names)
        legs = next(pt for pt in cow["parts"] if pt["id"] == "cow_legs")
        self.assertTrue(any(r.get("color_change") for r in legs["rows"]))

    def test_flat_disc_density_and_gemini_layout_repair(self) -> None:
        # Flat discs like beards and snouts need dense concentric rounds (no sparse wheel gaps)
        disc_part = generate_part_pattern(
            {"id": "beard", "name": "Râu", "shape": "flat_disc", "width_cm": 4.8, "height_cm": 4.4},
            craft="crochet",
        )
        work_rows = [r for r in disc_part["rows"] if r["label"] != "Hoàn tất"]
        self.assertGreaterEqual(len(work_rows), 8)

        # Gemini normalization preserves cow_spots & fixes edge-on wings / backward belly / rotated pokeball
        raw_gemini = {
            "object_name": "Rồng Dragonite",
            "parts": [
                {"id": "b", "name": "Thân", "role": "body", "shape": "ellipsoid", "width_cm": 8.0, "height_cm": 9.0, "pos_3d": [0, -2, 0]},
                {"id": "h", "name": "Đầu", "role": "head", "shape": "sphere", "width_cm": 6.6, "height_cm": 6.4, "pos_3d": [0, 5, 0]},
                {"id": "w", "name": "Cánh", "role": "wing", "shape": "ear_triangle", "width_cm": 4.2, "height_cm": 5.5, "quantity": 2, "pos_3d": [4.5, 0.5, 1.2], "rot_deg": [85, 0, 75]},
                {"id": "bl", "name": "Bụng sọc", "role": "belly", "shape": "flat_disc", "width_cm": 4.4, "height_cm": 5.0, "detail_style": "striped", "pos_3d": [0, -2.5, -1.0]},
                {"id": "pk", "name": "Poke ball", "role": "held_item", "shape": "sphere", "width_cm": 2.4, "height_cm": 2.4, "detail_style": "pokeball", "pos_3d": [0, -1.2, 4.2], "rot_deg": [88, 0, 0]},
                {"id": "sp", "name": "Mảng đốm", "role": "part", "shape": "ellipsoid", "detail_style": "cow_spots"},
            ],
        }
        norm = _normalize_gemini_analysis(raw_gemini)
        by_id = {p["id"]: p for p in norm["parts"]}
        self.assertLess(by_id["w"]["pos_3d"][2], 0)
        self.assertLessEqual(abs(by_id["w"]["rot_deg"][0]), 35)
        self.assertGreater(by_id["bl"]["pos_3d"][2], 0)
        self.assertLessEqual(abs(by_id["pk"]["rot_deg"][0]), 25)
        self.assertEqual(by_id["sp"]["detail_style"], "cow_spots")

    def test_offline_cv_outdoor_dragonite_style_creature(self) -> None:
        # Synthetic creature in busy outdoor scene (sky top, grey roof sides, green leaves & beige sleeve corners,
        # golden yellow plush body/head + cream inner belly + teal lateral wings + dual horns)
        img = Image.new("RGB", (260, 320), (168, 212, 232))  # pale blue sky
        draw = ImageDraw.Draw(img)
        draw.rectangle([0, 110, 260, 320], fill=(158, 162, 166))  # grey corrugated roof
        draw.rectangle([165, 220, 260, 320], fill=(56, 98, 42))  # green leaves bottom-right
        draw.rectangle([0, 235, 95, 320], fill=(195, 175, 162))  # sleeve bottom-left
        # Creature silhouette centered: wings, pear torso, head, belly, horns
        draw.polygon([(148, 150), (218, 118), (206, 198), (150, 190)], fill=(28, 118, 108))  # right teal wing
        draw.ellipse([78, 130, 178, 245], fill=(242, 178, 28))  # pear body golden amber
        draw.ellipse([96, 60, 162, 132], fill=(242, 178, 28))  # smaller round head
        draw.polygon([(108, 68), (94, 24), (104, 26), (118, 66)], fill=(246, 226, 148))  # left horn
        draw.polygon([(148, 68), (164, 24), (154, 26), (138, 66)], fill=(246, 226, 148))  # right horn
        draw.ellipse([104, 152, 154, 230], fill=(248, 228, 142))  # cream belly
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64 = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

        res = analyze_object(image_base64=b64)
        pal_names = [c["color_name"] for c in res["vision_metrics"]["extracted_colors"]]
        self.assertFalse(any("Xanh rêu" == pal_names[0] or "Xám khói" == pal_names[0] for _ in [0]), msg=f"Bad primary palette: {pal_names}")
        roles = [p.get("role") for p in res["parts"]]
        self.assertIn("body", roles)
        self.assertIn("head", roles)
        self.assertGreaterEqual(len(res["parts"]), 4)


if __name__ == "__main__":
    unittest.main()
