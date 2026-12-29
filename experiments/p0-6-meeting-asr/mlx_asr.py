"""Offline MLX entry point. Only called under the benchmark's network sandbox."""
import contextlib
import json
import os
from pathlib import Path
import sys

engine, directory, wav = sys.argv[1:]
if os.getenv("HF_HUB_OFFLINE") != "1" or os.getenv("TRANSFORMERS_OFFLINE") != "1":
    raise RuntimeError("Offline settings required")
model_path = Path(directory).resolve(strict=True)
if not model_path.is_dir() or not Path(wav).is_file():
    raise ValueError("Local inputs required")

with contextlib.redirect_stdout(sys.stderr):
    from mlx_audio.stt import load
    from mlx_audio.stt.models import qwen3_asr, sensevoice

    expected, language = {
        "qwen3_asr": (qwen3_asr.Model, "Chinese"),
        "sensevoice": (sensevoice.Model, "zh"),
    }[engine]
    model = load(str(model_path))
    if not isinstance(model, expected):
        raise ValueError("Unexpected ASR model type")
    result = model.generate(wav, language=language, verbose=False)
print(json.dumps({"text": result.text}, ensure_ascii=False))
