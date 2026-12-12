"""Run a preinstalled Faster Whisper model against a content-addressed recording."""
import json
import sys

try:
    import av
    import numpy as np
    from faster_whisper import WhisperModel
except (ImportError, OSError):
    sys.exit(2)

def decode_audio(path):
    # Passing samples lets PyAV open the original without Whisper's decoder options.
    frame_limit = 16000 * 3600
    samples = []
    count = 0
    with av.open(path, mode="r") as container:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for frame in container.decode(audio=0):
            for output in resampler.resample(frame):
                count += output.samples
                if count > frame_limit:
                    sys.exit(3)
                samples.append(output.to_ndarray().reshape(-1))
        for output in resampler.resample(None):
            count += output.samples
            if count > frame_limit:
                sys.exit(3)
            samples.append(output.to_ndarray().reshape(-1))
    return np.concatenate(samples) if samples else np.empty(0, dtype=np.float32)


model_path, audio_path, language = sys.argv[1:]
model = WhisperModel(model_path, device="cpu", compute_type="int8",
                     cpu_threads=4, local_files_only=True)
if audio_path == "--check":
    print(json.dumps({"ready": True}))
    sys.exit(0)
audio = decode_audio(audio_path)
if audio.size == 0:
    sys.exit(4)
segments, _ = model.transcribe(audio, language=None if language == "auto" else language,
                               beam_size=5, condition_on_previous_text=False)
print(json.dumps([{"start": part.start, "end": part.end, "text": part.text}
                  for part in segments if part.text.strip()], ensure_ascii=False))
