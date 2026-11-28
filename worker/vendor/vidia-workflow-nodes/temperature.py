# SPDX-License-Identifier: AGPL-3.0-only
"""Attention temperature for Vidia's SDXL video workflows."""

from functools import partial
from math import log, sqrt

from torch.nn.functional import scaled_dot_product_attention


_SDXL_MODEL_BYTES = 5_134_967_368
# ComfyUI v0.25.1 UNet block number -> (native spatial sequence length, depth).
_SDXL_ATTENTION_BLOCKS = {
    ("input", 4): (4096, 2),
    ("input", 5): (4096, 2),
    ("input", 7): (1024, 10),
    ("input", 8): (1024, 10),
    ("middle", 0): (1024, 10),
    ("output", 0): (1024, 10),
    ("output", 1): (1024, 10),
    ("output", 2): (1024, 10),
    ("output", 3): (4096, 2),
    ("output", 4): (4096, 2),
    ("output", 5): (4096, 2),
}


def _has_sdxl_attention_layout(model):
    try:
        config = model.get_model_object("model_config").unet_config
    except AttributeError:
        return False
    return (
        config.get("context_dim") == 2048
        and config.get("num_res_blocks") == [2, 2, 2]
        and config.get("transformer_depth") == [0, 0, 2, 2, 10, 10]
        and config.get("transformer_depth_middle") == 10
        and config.get("transformer_depth_output") == [0, 0, 0, 2, 2, 2, 10, 10, 10]
    )


def _attention(native_length, q, k, v, extra_options, mask=None):
    heads = extra_options["n_heads"]
    q_heads = q.unflatten(-1, (heads, -1)).transpose(1, 2)
    k_heads = k.unflatten(-1, (heads, -1)).transpose(1, 2)
    v_heads = v.unflatten(-1, (heads, -1)).transpose(1, 2)
    scale = None
    if native_length is not None and q.shape[1] > 0:
        scale = log(q.shape[1]) / (log(native_length) * sqrt(q_heads.shape[-1]))
    if mask is None:
        mask = extra_options.get("mask")
    attended = scaled_dot_product_attention(
        q_heads, k_heads, v_heads, attn_mask=mask, is_causal=False, scale=scale
    )
    return attended.transpose(1, 2).reshape_as(q).to(q)


class VidiaSDXLAttentionTemperature:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"model": ("MODEL",)}}

    RETURN_TYPES = ("MODEL",)
    FUNCTION = "patch"
    CATEGORY = "Vidia/model"

    def patch(self, model):
        patched = model.clone()
        use_dynamic_scale = model.model_size() == _SDXL_MODEL_BYTES
        if not use_dynamic_scale and not _has_sdxl_attention_layout(model):
            return (patched,)
        for (section, number), (native_length, depth) in _SDXL_ATTENTION_BLOCKS.items():
            attention = partial(_attention, native_length if use_dynamic_scale else None)
            for index in range(depth):
                patched.set_model_attn1_replace(attention, section, number, index)
                patched.set_model_attn2_replace(attention, section, number, index)
        return (patched,)
