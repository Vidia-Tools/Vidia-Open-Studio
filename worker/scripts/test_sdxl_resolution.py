# SPDX-License-Identifier: AGPL-3.0-only
import importlib.util
import unittest
from pathlib import Path

NODE_PATH = (
    Path(__file__).resolve().parents[1]
    / "vendor" / "vidia-workflow-nodes" / "resolution.py"
)
spec = importlib.util.spec_from_file_location("vidia_sdxl_resolution", NODE_PATH)
resolution = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resolution)
select_sdxl_resolution = resolution.select_sdxl_resolution


class SDXLResolutionTests(unittest.TestCase):
    def test_every_bucket_selects_its_own_dimensions(self):
        self.assertEqual(len(resolution._BUCKETS), 41)
        for width, height, _ in resolution._BUCKETS:
            with self.subTest(width=width, height=height):
                self.assertEqual(select_sdxl_resolution(width, height), (width, height))

    def test_selects_standard_input_shapes(self):
        self.assertEqual(select_sdxl_resolution(1920, 1080), (1344, 768))
        self.assertEqual(select_sdxl_resolution(1080, 1920), (768, 1344))
        self.assertEqual(select_sdxl_resolution(512, 512), (1024, 1024))
        self.assertEqual(select_sdxl_resolution(21, 11), (1344, 704))
        self.assertEqual(select_sdxl_resolution(11, 21), (704, 1344))

    def test_equal_distances_keep_the_first_bucket(self):
        self.assertEqual(select_sdxl_resolution(63, 16), (2048, 512))
        self.assertEqual(select_sdxl_resolution(31, 32), (960, 1024))

    def test_compares_the_raw_input_ratio_to_rounded_bucket_ratios(self):
        self.assertEqual(
            select_sdxl_resolution(8_541_666_667, 5_000_000_000),
            (1280, 768),
        )

    def test_rejects_nonpositive_dimensions(self):
        for width, height in ((0, 1), (1, 0), (-1, 1), (1, -1)):
            with self.subTest(width=width, height=height):
                with self.assertRaises(ValueError):
                    select_sdxl_resolution(width, height)

    def test_comfy_node_exposes_width_then_height(self):
        node = resolution.VidiaSDXLResolution()
        self.assertEqual(tuple(node.INPUT_TYPES()["required"]), ("width", "height"))
        self.assertEqual(node.RETURN_NAMES, ("width", "height"))
        self.assertEqual(node.RETURN_TYPES, ("INT", "INT"))
        self.assertEqual(getattr(node, node.FUNCTION)(1920, 1080), (1344, 768))


if __name__ == "__main__":
    unittest.main()
