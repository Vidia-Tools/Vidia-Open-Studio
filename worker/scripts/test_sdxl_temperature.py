#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Exercise the Vidia SDXL temperature node with CPU PyTorch."""

import importlib.util
import math
from pathlib import Path
from types import SimpleNamespace
import unittest

import torch


NODE = Path(__file__).resolve().parents[1] / "vendor/vidia-workflow-nodes/temperature.py"
SPEC = importlib.util.spec_from_file_location("vidia_temperature", NODE)
TEMPERATURE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(TEMPERATURE)


class Patcher:
    def __init__(self, size=5_134_967_368, config=None):
        self.size = size
        self.config = config
        self.self_attention = {}
        self.cross_attention = {}

    def clone(self):
        copy = Patcher(self.size, self.config)
        copy.self_attention = self.self_attention.copy()
        copy.cross_attention = self.cross_attention.copy()
        return copy

    def model_size(self):
        return self.size

    def get_model_object(self, name):
        if name != "model_config" or self.config is None:
            raise AttributeError(name)
        return SimpleNamespace(unet_config=self.config)

    def set_model_attn1_replace(self, patch, section, block, index):
        self.self_attention[(section, block, index)] = patch

    def set_model_attn2_replace(self, patch, section, block, index):
        self.cross_attention[(section, block, index)] = patch


def reference(q, k, v, scale, mask=None):
    def split(tensor):
        return tensor.reshape(tensor.shape[0], tensor.shape[1], 2, 3)

    logits = torch.einsum("bqhd,bkhd->bhqk", split(q), split(k)) * scale
    if mask is not None:
        logits = logits.masked_fill(~mask, float("-inf"))
    return torch.einsum("bhqk,bkhd->bqhd", logits.softmax(-1), split(v)).reshape_as(q)


class TemperatureTests(unittest.TestCase):
    def setUp(self):
        self.node = TEMPERATURE.VidiaSDXLAttentionTemperature()
        rng = torch.Generator().manual_seed(31)
        self.q = torch.randn(2, 7, 6, generator=rng)
        self.k = torch.randn(2, 5, 6, generator=rng)
        self.v = torch.randn(2, 5, 6, generator=rng)

    def test_installs_all_actual_sdxl_transformer_indices_on_the_clone(self):
        source = Patcher()
        old_patch = object()
        source.self_attention[("output", 6, 0)] = old_patch
        patched, = self.node.patch(source)
        shallow = [("input", 4), ("input", 5), ("output", 3), ("output", 4), ("output", 5)]
        deep = [("input", 7), ("input", 8), ("middle", 0), ("output", 0), ("output", 1), ("output", 2)]
        expected = {(section, block, index) for section, block in shallow for index in range(2)}
        expected.update((section, block, index) for section, block in deep for index in range(10))
        self.assertEqual(len(expected), 70)
        self.assertEqual(set(patched.cross_attention), expected)
        self.assertEqual(set(patched.self_attention), expected | {("output", 6, 0)})
        self.assertIs(patched.self_attention[("output", 6, 0)], old_patch)
        self.assertEqual(source.self_attention, {("output", 6, 0): old_patch})
        self.assertFalse(source.cross_attention)

    def test_scales_with_query_length_for_self_and_masked_cross_attention(self):
        patched, = self.node.patch(Patcher())
        self_attention = patched.self_attention[("input", 5, 1)]
        cross_attention = patched.cross_attention[("middle", 0, 9)]
        mask = torch.ones(7, 5, dtype=torch.bool)
        mask[:, -1] = False
        logits_scale = math.log(7) / (math.log(4096) * math.sqrt(3))
        torch.testing.assert_close(self_attention(self.q, self.q, self.q, {"n_heads": 2}),
                                   reference(self.q, self.q, self.q, logits_scale))
        logits_scale = math.log(7) / (math.log(1024) * math.sqrt(3))
        result = cross_attention(self.q, self.k, self.v, {"n_heads": 2, "mask": mask})
        torch.testing.assert_close(result, reference(self.q, self.k, self.v, logits_scale, mask))
        self.assertEqual((result.shape, result.dtype, result.device), (self.q.shape, self.q.dtype, self.q.device))

    def test_standard_scale_for_sdxl_weight_size_mismatch(self):
        config = {
            "context_dim": 2048,
            "num_res_blocks": [2, 2, 2],
            "transformer_depth": [0, 0, 2, 2, 10, 10],
            "transformer_depth_middle": 10,
            "transformer_depth_output": [0, 0, 0, 2, 2, 2, 10, 10, 10],
        }
        patched, = self.node.patch(Patcher(17, config))
        cross_attention = patched.cross_attention[("output", 0, 0)]
        mask = torch.ones(7, 5, dtype=torch.bool)
        mask[0, :-1] = False
        result = cross_attention(self.q, self.k, self.v, {"n_heads": 2}, mask=mask)
        torch.testing.assert_close(result, reference(self.q, self.k, self.v, 1 / math.sqrt(3), mask))

    def test_non_sdxl_models_keep_their_existing_backend(self):
        for config in (None, {"context_dim": 768}):
            with self.subTest(config=config):
                source = Patcher(17, config)
                patched, = self.node.patch(source)
                self.assertIsNot(patched, source)
                self.assertFalse(patched.self_attention or patched.cross_attention)


if __name__ == "__main__":
    unittest.main()
