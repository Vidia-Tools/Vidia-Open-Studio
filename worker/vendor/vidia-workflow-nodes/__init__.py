# SPDX-License-Identifier: AGPL-3.0-only

from .resolution import VidiaSDXLResolution
from .temperature import VidiaSDXLAttentionTemperature

NODE_CLASS_MAPPINGS = {
    "VidiaSDXLResolution": VidiaSDXLResolution,
    "VidiaSDXLAttentionTemperature": VidiaSDXLAttentionTemperature,
}
