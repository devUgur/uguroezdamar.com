"""G0 listening probe: Haru-4B with its own demo server on Modal (docs/product/voice-conversation-plan.md).

Not part of the platform: nothing in apps/api talks to this app. It answers the questions of G0
(German by ear, real time on an L4, cold start, session start, echo on the iPhone) and is stopped
afterwards. Code and weights are pinned to a commit; the server sits behind haru_gate.py.

Workspace ugur44ist, never viralsync-io:
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/haru_probe.py::download   # weights into the volume, once, CPU only
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/haru_probe.py::measure    # load time, ms per frame, a German sample
  MODAL_PROFILE=ugur44ist modal deploy apps/api/modal/haru_probe.py             # the demo behind the key
  MODAL_PROFILE=ugur44ist modal app stop uguroezdamar-voice-probe               # when the probe is over

HARU_GPU=L4 before `run` or `deploy` picks another GPU (default A10).
URL: https://ugur44ist--uguroezdamar-voice-probe-talk.modal.run
"""

import os
import subprocess
from pathlib import Path

import modal

HARU_COMMIT = "69442f20726c72d72c43e8ed09328dfe2aec1772"  # github.com/higurashi-ai/Haru, 2026-12-04
WEIGHTS_REPO = "higurashi-ai/Haru-4B"
WEIGHTS_REVISION = "8d6e83bcd3701a76fc27a764965665da1df7da78"  # huggingface.co, 2026-11-13, 10.5 GB
MODEL_DIR = "/models/haru-4b"
# Default voices of the demo, one `<language>.flac` each; haru_gate.py hands them to the server.
VOICE_DIR = "/models/voices"

MINUTES = 60
PORT = 8998
# Measured 2026-12-05, 30 s against silence, ms per 133 ms frame (median / worst):
#   L4  torch codec   77 / 97 on one host, 115 / 123 on another: no reserve to rely on
#   L4  triton codec  62 / 70
#   A10 torch codec   66 / 73
GPU = os.environ.get("HARU_GPU", "A10")
# Triton kernels where they can be used, PyTorch otherwise. They compile while the model loads.
CODEC = "auto"
# Audio frames are 133 ms; a transatlantic round trip would eat most of one.
REGION = "eu"
# Billing stops this long after the last request.
SCALEDOWN = 5 * MINUTES
# Longest conversation the demo server allows.
TALK_LIMIT = 30 * MINUTES

image = (
    modal.Image.debian_slim(python_version="3.12")
    # ffmpeg: voice clips recorded in the browser arrive as WebM or MP4.
    .apt_install("git", "ffmpeg")
    .uv_pip_install(f"haru-speech @ git+https://github.com/higurashi-ai/Haru@{HARU_COMMIT}#subdirectory=haru")
    .env({"HF_XET_HIGH_PERFORMANCE": "1"})
    .add_local_file(Path(__file__).parent / "haru_gate.py", "/root/haru_gate.py")
)

# Its own volume: code this young does not get to write into the cache the other models load from.
models = modal.Volume.from_name("haru-probe-models", create_if_missing=True)

app = modal.App("uguroezdamar-voice-probe")


@app.function(image=image, volumes={"/models": models}, timeout=30 * MINUTES)
def download() -> str:
    from huggingface_hub import snapshot_download

    snapshot_download(
        WEIGHTS_REPO,
        revision=WEIGHTS_REVISION,
        local_dir=MODEL_DIR,
        allow_patterns=["config.json", "model.safetensors", "model.safetensors.index.json", "model-*.safetensors", "tokenizer.json"],
    )
    models.commit()
    return ", ".join(sorted(f"{entry.name} {entry.stat().st_size / 1e9:.2f} GB" for entry in Path(MODEL_DIR).iterdir() if entry.is_file()))


@app.function(image=image, gpu=GPU, region=REGION, volumes={"/models": models}, timeout=20 * MINUTES)
def bench(seconds: int = 30, codec: str = "torch", keep_voice: bool = False) -> dict:
    """Haru opens a German conversation against silence: timings, its text and its audio.

    `keep_voice` stores the audio as the demo's default German voice. Haru ships none, and a voice
    it made up itself belongs to nobody.
    """
    import io
    import json
    import time
    from importlib import resources

    import numpy as np
    import soundfile
    import torch
    from haru.audio import SAMPLE_RATE
    from haru.models import load_model
    from haru.prompt import card_templates, render_card
    from haru.session import DuplexConfig, DuplexSession

    started = time.perf_counter()
    model = load_model(MODEL_DIR)
    load_seconds = time.perf_counter() - started

    cards = json.loads((resources.files("haru") / "assets" / "cards" / "de.json").read_text(encoding="utf-8"))
    card = render_card(cards["chat"], card_templates()["templates"]["de"])
    frame_samples = model.config.frame_samples
    count = seconds * SAMPLE_RATE // frame_samples
    config = DuplexConfig(speak_first=True, max_frames=count + 1, seed=1, codec_backend=codec)
    session = DuplexSession(model, card, None, config)
    silence = np.zeros(frame_samples, dtype=np.float32)
    frames = [session.start()]
    for _ in range(count - 1):
        frames.append(session.step(silence))

    steps = np.array([1000 * frame.seconds for frame in frames[1:]])
    # The first steps pay for CUDA warm-up; a conversation is judged by the rest.
    steady = steps[8:]
    spoken = np.concatenate([frame.audio for frame in frames])
    audio = io.BytesIO()
    soundfile.write(audio, spoken, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    if keep_voice:
        Path(VOICE_DIR).mkdir(parents=True, exist_ok=True)
        soundfile.write(f"{VOICE_DIR}/de.flac", spoken, SAMPLE_RATE)
        models.commit()
    return {
        "gpu": torch.cuda.get_device_name(0),
        "codec": codec,
        "load_seconds": round(load_seconds, 1),
        "prompt_seconds": round(frames[0].seconds, 2),
        "frame_ms": round(1000 * frame_samples / SAMPLE_RATE, 1),
        "step_ms_p50": round(float(np.percentile(steady, 50)), 1),
        "step_ms_p95": round(float(np.percentile(steady, 95)), 1),
        "step_ms_max": round(float(steady.max()), 1),
        "steps_over_frame": int((steady > 1000 * frame_samples / SAMPLE_RATE).sum()),
        "steps": int(len(steady)),
        "vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 1),
        "card_chars": len(card),
        "text": "".join(frame.text for frame in frames).strip(),
        "wav": audio.getvalue(),
    }


@app.function(
    image=image,
    gpu=GPU,
    region=REGION,
    # Where requests enter Modal. The default is us-east, which would send every frame across the
    # Atlantic twice. Fixed at the first deploy of a function: to change it, rename the function.
    routing_region="eu-west",
    volumes={"/models": models},
    secrets=[modal.Secret.from_name("uguroezdamar-voice-probe")],
    scaledown_window=SCALEDOWN,
    # One conversation at a time on one GPU: a second container would only double the bill.
    max_containers=1,
    timeout=TALK_LIMIT + 10 * MINUTES,
)
@modal.concurrent(max_inputs=32)
@modal.web_server(port=PORT, startup_timeout=10 * MINUTES)
def talk() -> None:
    subprocess.Popen([
        "python", "/root/haru_gate.py", VOICE_DIR,
        "--model", MODEL_DIR,
        "--host", "0.0.0.0", "--port", str(PORT),
        "--language", "de",
        "--max-sessions", "1",
        "--time-limit", str(TALK_LIMIT),
        # WebRTC needs a TURN relay; the WebSocket is what the platform would use anyway.
        "--webrtc", "off",
        "--codec-backend", CODEC,
    ])


@app.local_entrypoint()
def measure(out: str = "haru-sample.wav", seconds: int = 30, codec: str = "torch", keep_voice: bool = False) -> None:
    result = bench.remote(seconds, codec, keep_voice)
    Path(out).write_bytes(result.pop("wav"))
    for key, value in result.items():
        print(f"{key}: {value}")
    print(f"sample: {out}")
