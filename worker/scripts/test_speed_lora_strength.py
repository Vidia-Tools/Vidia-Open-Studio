#!/usr/bin/env python3
"""Check Evolve and Trace speed preset bindings with the real workflow loader.

Run: python3 worker/scripts/test_speed_lora_strength.py
No GPU, no ComfyUI, no network required.
"""

import json
import os
import sys

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(SCRIPTS_DIR, "..", "src"))

from pipeline import loader  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPTS_DIR, "..", ".."))
WORKFLOWS = os.path.join(REPO_ROOT, "workflows")
CONTROLS = os.path.join(REPO_ROOT, "frontend", "public", "controls", "generate.json")
SPEED_WORKFLOWS = ("generate_animatediff", "generate_reversenoise")

PARAMS = {
    "prompt": "a cinematic scene",
    "negative_prompt": "ugly, blurry",
    "seed": 12345,
    "cfg": 6.0,
    "denoise": 0.7,
    "frame_divider": 2,
    "style_lora": "style.safetensors",
    "ipadapter_style_weight": 1.2,
}

FILES = {
    "in_video": "/tmp/dummy/in_video.mp4",
    "in_style_ref": "/tmp/dummy/in_style_ref.png",
}


def _speed_presets():
    with open(CONTROLS) as source:
        controls = json.load(source)["controls"]
    control, = (control for control in controls if control.get("param") == "speed")
    return control["optionParams"]


def _speed_lora_inputs(workflow, overrides):
    path = os.path.join(WORKFLOWS, workflow + ".json")
    graph, _ = loader.load_stage(
        path, workflow, "genID", {**PARAMS, **overrides}, FILES,
        prev_output="/tmp/dummy/prev.mp4", text_output_dir="/tmp/dummy/text",
        final=False)

    lora_node, = (node for node in graph.values()
                  if node["class_type"] == "LoraLoader"
                  and "{speed_lora}" in node.get("_meta", {}).get("title", ""))
    return lora_node["inputs"]


def test_frontend_speed_presets_bind_the_lora_and_both_strengths():
    presets = _speed_presets()
    for workflow in SPEED_WORKFLOWS:
        for preset, options in presets.items():
            inputs = _speed_lora_inputs(workflow, options)
            assert inputs["lora_name"] == options["speed_lora"], (workflow, preset)
            assert inputs["strength_model"] == options["speed_lora_strength"], (workflow, preset)
            assert inputs["strength_clip"] == options["speed_lora_strength"], (workflow, preset)


def test_numeric_zero_overrides_a_speed_preset_on_both_strengths():
    options = _speed_presets()["Speed"]
    for workflow in SPEED_WORKFLOWS:
        inputs = _speed_lora_inputs(workflow, {**options, "speed_lora_strength": 0})
        assert inputs["lora_name"] == options["speed_lora"], workflow
        assert inputs["strength_model"] == inputs["strength_clip"] == 0, workflow


if __name__ == "__main__":
    test_frontend_speed_presets_bind_the_lora_and_both_strengths()
    test_numeric_zero_overrides_a_speed_preset_on_both_strengths()
    print("OK: Evolve and Trace speed presets bind LoRA names and both strengths, including numeric zero")
