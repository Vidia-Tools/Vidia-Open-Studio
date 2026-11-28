# SPDX-License-Identifier: AGPL-3.0-only
"""Select an SDXL training resolution from the input aspect ratio."""

# Dimensions from Appendix I of "SDXL: Improving Latent Diffusion Models for
# High-Resolution Image Synthesis" by Podell et al. (CC BY 4.0).
# https://arxiv.org/html/2307.01952#A9
# https://creativecommons.org/licenses/by/4.0/
# The landscape rows are written here as (width, height). Reflecting those
# rows covers every portrait from the paper plus the missing (704, 1344).
_LANDSCAPE_BUCKETS = (
    (2048, 512),
    (1984, 512),
    (1920, 512),
    (1856, 512),
    (1792, 576),
    (1728, 576),
    (1664, 576),
    (1600, 640),
    (1536, 640),
    (1472, 704),
    (1408, 704),
    (1344, 704),
    (1344, 768),
    (1280, 768),
    (1216, 832),
    (1152, 832),
    (1152, 896),
    (1088, 896),
    (1088, 960),
    (1024, 960),
)
_PORTRAIT_BUCKETS = tuple(
    (height, width) for width, height in reversed(_LANDSCAPE_BUCKETS)
)
_BUCKETS = tuple(
    (width, height, round(width / height, 9))
    for width, height in _LANDSCAPE_BUCKETS + _PORTRAIT_BUCKETS + ((1024, 1024),)
)


def select_sdxl_resolution(width: int, height: int) -> tuple[int, int]:
    if width < 1 or height < 1:
        raise ValueError("Width and height must both be positive.")

    input_ratio = width / height
    # min preserves bucket order when distances are equal.
    bucket_width, bucket_height, _ = min(
        _BUCKETS, key=lambda bucket: abs(input_ratio - bucket[2])
    )
    return bucket_width, bucket_height


class VidiaSDXLResolution:
    CATEGORY = "Vidia"
    FUNCTION = "select"
    RETURN_TYPES = ("INT", "INT")
    RETURN_NAMES = ("width", "height")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "width": ("INT", {"default": 1024, "min": 1}),
                "height": ("INT", {"default": 1024, "min": 1}),
            },
        }

    def select(self, width: int, height: int) -> tuple[int, int]:
        return select_sdxl_resolution(width, height)
