"""Local-only speech recognition. Only the result is written to stdout."""
import contextlib
import json
import os
from pathlib import Path
import sys

engine, directory, wav = sys.argv[1:]
flags = ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY")
if any(os.getenv(key) != "1" for key in flags):
    raise RuntimeError("Offline settings required")
if not Path(directory).is_absolute() or not Path(wav).is_absolute():
    raise ValueError("Local inputs required")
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
