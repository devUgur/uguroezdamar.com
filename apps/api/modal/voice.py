"""The voices of the office on Modal (ADR 0060, voice-conversation-plan.md). Two services, each its own GPU:

  talk   lane A: Haru-4B behind voice_server.py. A speech model that chats; both sides speak at once.
  speak  lane B: the agent's own ears and voice behind speech_server.py. Whisper listens, Qwen3-TTS speaks the
         agent's sentences with the same reference voices.

One conversation at a time each, asleep when nobody talks. The office's browser connects directly, with a ticket
the agent API signs; the shared key is the Modal secret `uguroezdamar-voice` (key VOICE_TICKET_SECRET, the same value
as the GitHub secret of that name, which the API Worker gets at its deploy).

Set up once (workspace ugur44ist, never viralsync-io):
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/voice.py::download         # Haru's weights into the volume, ~10 GB
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/voice.py::make_voices      # reference voices, a few minutes of GPU
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/voice.py::download_speech  # Whisper and Qwen3-TTS, ~6 GB
  MODAL_PROFILE=ugur44ist modal run    apps/api/modal/voice.py::design_voices    # lane B's own reference voices, with their text
  MODAL_PROFILE=ugur44ist modal deploy apps/api/modal/voice.py
Switch off:  MODAL_PROFILE=ugur44ist modal app stop uguroezdamar-voice

URLs (apps/api/wrangler.jsonc):
  VOICE_URL         wss://ugur44ist--uguroezdamar-voice-talk.eu-west.modal.run/talk
  VOICE_SPEECH_URL  wss://ugur44ist--uguroezdamar-voice-speak.eu-west.modal.run/talk
"""

import subprocess
from pathlib import Path

import modal

HARU_COMMIT = "69442f20726c72d72c43e8ed09328dfe2aec1772"  # github.com/higurashi-ai/Haru, 2026-12-04
WEIGHTS_REPO = "higurashi-ai/Haru-4B"
WEIGHTS_REVISION = "8d6e83bcd3701a76fc27a764965665da1df7da78"  # huggingface.co, 2026-11-13, 10.5 GB
MODEL_DIR = "/models/haru-4b"
VOICE_DIR = "/models/voices"
USAGE_DICT = "uguroezdamar-voice-usage"


# Lane B. Measured 2026-12-05 on an A10 (agent-voice.md): Qwen3-TTS 1.7B gives its first audio after 0.18 s and makes
# speech twice as fast as it is spoken; Whisper turbo writes down eight seconds of German in 0.15 s. Both hold 6 GB.
TTS_REPO = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"  # Apache-2.0
TTS_REVISION = "fd4b254389122332181a7c3db7f27e918eec64e3"  # huggingface.co, 2026-01-23
TTS_DIR = "/models/qwen3-tts"
ASR_REPO = "openai/whisper-large-v3-turbo"  # MIT
ASR_REVISION = "41f01f3fe87f28c78e2fbf8b568835947dd65ed9"  # huggingface.co, 2024-10-04
ASR_DIR = "/models/whisper"
# Only to make the reference voices of lane B (`design`); the service itself never loads it.
DESIGN_REPO = "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign"  # Apache-2.0
DESIGN_REVISION = "5ecdb67327fd37bb2e042aab12ff7391903235d3"  # huggingface.co, 2026-01-29
DESIGN_DIR = "/models/qwen3-tts-design"
SPEECH_VOICE_DIR = f"{VOICE_DIR}/speech"

MINUTES = 60
PORT = 8998
SPEECH_PORT = 8997
# Measured 2026-12-05 (voice-conversation-plan.md, section 10): an A10 computes a 133 ms frame in 51 to 66 ms. An L4
# only keeps up with the Triton codec, and not on every host.
GPU = "A10"
# Triton kernels where they can be used, PyTorch otherwise. They compile while the model loads.
CODEC = "auto"
# A frame is 133 ms; a round trip across the Atlantic would eat most of one.
REGION = "eu"
# Billing stops this long after the last conversation. Short: a cold start is announced on the screen ("wacht auf"),
# an idle GPU is only paid for.
SCALEDOWN = 3 * MINUTES
# Longest life of one connection; voice_server.py ends a conversation earlier, as its ticket says.
TALK_LIMIT = 60 * MINUTES

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "ffmpeg")
    .uv_pip_install(f"haru-speech @ git+https://github.com/higurashi-ai/Haru@{HARU_COMMIT}#subdirectory=haru")
    .env({"HF_XET_HIGH_PERFORMANCE": "1"})
    .add_local_file(Path(__file__).parent / "voice_server.py", "/root/voice_server.py")
)

# Its own image: Haru and Qwen3-TTS each pin their own version of transformers.
speech_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "libsndfile1", "sox")
    # faster-qwen3-tts replays the synthesis from CUDA graphs. transformers 5.15.1 is the version its Qwen3-TTS build
    # was made for; 5.24 no longer loads it.
    .uv_pip_install("faster-qwen3-tts==0.5.4", "transformers==5.15.1", "silero-vad==6.3", "aiohttp", "soundfile", "numpy")
    .env({"HF_XET_HIGH_PERFORMANCE": "1"})
    .add_local_file(Path(__file__).parent / "voice_server.py", "/root/voice_server.py")
    .add_local_file(Path(__file__).parent / "speech_server.py", "/root/speech_server.py")
)

models = modal.Volume.from_name("uguroezdamar-voice", create_if_missing=True)

app = modal.App("uguroezdamar-voice")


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


@app.function(
    image=image,
    gpu=GPU,
    region=REGION,
    # Where requests enter Modal. The default is us-east, which would send every frame across the Atlantic twice.
    # Fixed at the first deploy of a function: to change it, rename the function.
    routing_region="eu-west",
    volumes={"/models": models},
    secrets=[modal.Secret.from_name("uguroezdamar-voice")],
    scaledown_window=SCALEDOWN,
    # One conversation at a time on one GPU: a second container would only double the bill.
    max_containers=1,
    timeout=TALK_LIMIT,
)
@modal.concurrent(max_inputs=16)
@modal.web_server(port=PORT, startup_timeout=5 * MINUTES)
def talk() -> None:
    # The server listens at once and loads the model behind it: the browser's socket opens within seconds and is told
    # "loading" until the model is there.
    subprocess.Popen([
        "python", "/root/voice_server.py",
        "--host", "0.0.0.0", "--port", str(PORT),
        "--model", MODEL_DIR, "--voices", VOICE_DIR,
        "--codec", CODEC,
        "--usage-dict", USAGE_DICT,
    ])


@app.function(image=speech_image, volumes={"/models": models}, timeout=30 * MINUTES)
def download_speech() -> str:
    from huggingface_hub import snapshot_download

    snapshot_download(TTS_REPO, revision=TTS_REVISION, local_dir=TTS_DIR)
    snapshot_download(ASR_REPO, revision=ASR_REVISION, local_dir=ASR_DIR, ignore_patterns=["*.md", ".gitattributes"])
    models.commit()
    return ", ".join(
        f"{folder}: {sum(entry.stat().st_size for entry in Path(folder).rglob('*') if entry.is_file()) / 1e9:.2f} GB" for folder in (TTS_DIR, ASR_DIR)
    )


@app.function(
    image=speech_image,
    gpu=GPU,
    region=REGION,
    routing_region="eu-west",
    volumes={"/models": models},
    secrets=[modal.Secret.from_name("uguroezdamar-voice")],
    scaledown_window=SCALEDOWN,
    max_containers=1,
    timeout=TALK_LIMIT,
)
@modal.concurrent(max_inputs=16)
@modal.web_server(port=SPEECH_PORT, startup_timeout=5 * MINUTES)
def speak() -> None:
    subprocess.Popen([
        "python", "/root/speech_server.py",
        "--host", "0.0.0.0", "--port", str(SPEECH_PORT),
        "--tts", TTS_DIR, "--asr", ASR_DIR, "--voices", VOICE_DIR,
        "--usage-dict", USAGE_DICT,
    ])


def _pitch(audio, sample_rate: int) -> tuple[float, float]:
    """Median pitch in Hz of the voiced parts and how much of the clip is voiced, by autocorrelation."""
    import numpy as np

    window = sample_rate // 25  # 40 ms
    low, high = sample_rate // 400, sample_rate // 70  # lags of 400 Hz down to 70 Hz
    pitches, loud = [], 0
    count = len(audio) // window
    for index in range(count):
        part = audio[index * window : (index + 1) * window]
        if float(np.sqrt(np.mean(part**2))) < 0.02:
            continue
        loud += 1
        part = part - part.mean()
        correlation = np.correlate(part, part, mode="full")[window - 1 :]
        if correlation[0] <= 0:
            continue
        lag = low + int(np.argmax(correlation[low:high]))
        if correlation[lag] / correlation[0] > 0.45:
            pitches.append(sample_rate / lag)
    return (float(np.median(pitches)) if pitches else 0.0), (loud / count if count else 0.0)


@app.function(image=image, gpu=GPU, region=REGION, volumes={"/models": models}, timeout=60 * MINUTES)
def voices(languages: list[str], candidates: int = 8, keep: int = 4, seconds: int = 22) -> dict:
    """Reference voices nobody owns: Haru speaks without a reference, each seed in another voice it makes up.

    Per language the clips with enough speech are sorted by pitch and `keep` of them, spread from low to high, become
    `<language>-1.flac` (lowest) to `<language>-<keep>.flac`; the middle one is also `<language>.flac`, the default.
    A real person's voice never gets here this way (plan, G-E7).
    """
    import json
    from importlib import resources

    import numpy as np
    import soundfile
    from haru.audio import SAMPLE_RATE, trim_silence
    from haru.models import load_model
    from haru.prompt import card_templates, render_card
    from haru.session import DuplexConfig, DuplexSession

    model = load_model(MODEL_DIR)
    templates = card_templates()["templates"]
    frame_samples = model.config.frame_samples
    count = seconds * SAMPLE_RATE // frame_samples
    silence = np.zeros(frame_samples, dtype=np.float32)
    Path(VOICE_DIR).mkdir(parents=True, exist_ok=True)
    listing = Path(f"{VOICE_DIR}/voices.json")
    # A run for some languages keeps what earlier runs wrote for the others.
    report: dict[str, list[dict]] = json.loads(listing.read_text(encoding="utf-8")) if listing.exists() else {}
    for language in languages:
        cards = json.loads((resources.files("haru") / "assets" / "cards" / f"{language}.json").read_text(encoding="utf-8"))
        clips = []
        for seed in range(1, candidates + 1):
            card = dict(cards["chat"], gender="female" if seed % 2 else "male")
            config = DuplexConfig(speak_first=True, max_frames=count + 1, seed=seed, codec_backend="torch")
            session = DuplexSession(model, render_card(card, templates[language]), None, config)
            frames = [session.start()] + [session.step(silence) for _ in range(count - 1)]
            audio = trim_silence(np.concatenate([frame.audio for frame in frames]))
            pitch, voiced = _pitch(audio, SAMPLE_RATE)
            clips.append({"seed": seed, "audio": audio, "pitch": pitch, "voiced": voiced, "seconds": len(audio) / SAMPLE_RATE, "text": "".join(frame.text for frame in frames).strip()})
        # Speech has pauses: a third of the clip above the noise floor is a clip that talks. Measured 2026-12-05: Haru's
        # clips against silence lie between 0.3 and 0.6.
        good = sorted((clip for clip in clips if clip["voiced"] >= 0.3 and clip["seconds"] >= 8 and clip["pitch"] > 0), key=lambda clip: clip["pitch"])
        if not good:
            # Nothing usable this time: the language keeps the voices it has.
            continue
        for stale in Path(VOICE_DIR).glob(f"{language}-*.flac"):
            stale.unlink()
        picks = [good[round(index * (len(good) - 1) / max(1, keep - 1))] for index in range(min(keep, len(good)))]
        chosen = list({clip["seed"]: clip for clip in picks}.values())
        entries = []
        for number, clip in enumerate(chosen, start=1):
            soundfile.write(f"{VOICE_DIR}/{language}-{number}.flac", clip["audio"], SAMPLE_RATE)
            entries.append({"voice": f"{language}-{number}", "seed": clip["seed"], "pitch_hz": round(clip["pitch"]), "voiced": round(clip["voiced"], 2), "seconds": round(clip["seconds"], 1), "text": clip["text"][:160]})
        soundfile.write(f"{VOICE_DIR}/{language}.flac", chosen[len(chosen) // 2]["audio"], SAMPLE_RATE)
        report[language] = entries
    listing.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    models.commit()
    return report


@app.local_entrypoint()
def make_voices(languages: str = "de,en,es,fr,pt,ru,ja,ko,zh", candidates: int = 8) -> None:
    """`--languages de --candidates 24` tries again for one language where too few clips were good enough."""
    import json

    print(json.dumps(voices.remote(languages.split(","), candidates=candidates), ensure_ascii=False, indent=1))

# What each of the four voices of a language is like, lowest first, as the voice design model is told (it reads
# English and Chinese). All of them talk, none of them reads aloud: the clone takes its melody from the clip.
PERSONAS = [
    "A man in his forties with a deep, warm, calm voice. He talks casually to a colleague he likes, at an easy pace, with lively, natural intonation and small pauses. Close microphone, quiet room.",
    "A man around thirty with a clear, friendly, mid-pitched voice. Relaxed and natural, like chatting with a colleague over coffee; lively intonation, a smile in the voice, never like reading aloud. Close microphone, quiet room.",
    "A woman in her thirties with a warm, slightly low, confident voice. She talks naturally and attentively to a colleague, with lively intonation and an easy pace. Close microphone, quiet room.",
    "A young woman with a bright, friendly, energetic voice. She talks casually and naturally to a colleague, with expressive intonation and a smile in the voice. Close microphone, quiet room.",
]
# What the clip says: a few sentences as they fall in a conversation, with a reaction, a statement and a question,
# so that the speaker is taken from a voice that talks. The text is kept beside the clip.
SCRIPTS = {
    "de": "Ah, gute Frage! Ich hab mir das gerade angesehen. Im Grunde läuft alles, nur an einer Stelle hakt es noch ein bisschen. Soll ich dir kurz erzählen, woran das liegt, oder willst du erst das Ergebnis sehen?",
    "en": "Oh, good question! I just had a look at that. Basically everything works, there's just one spot that's still a little rough. Do you want me to explain what's going on, or would you rather see the result first?",
    "es": "¡Ah, buena pregunta! Acabo de mirarlo. En principio todo funciona, solo hay un punto que todavía falla un poco. ¿Quieres que te cuente a qué se debe, o prefieres ver primero el resultado?",
    "fr": "Ah, bonne question ! Je viens de regarder ça. En gros tout fonctionne, il y a juste un endroit qui coince encore un peu. Tu veux que je t'explique d'où ça vient, ou tu préfères voir d'abord le résultat ?",
    "pt": "Ah, boa pergunta! Acabei de dar uma olhada nisso. No geral está tudo funcionando, só tem um ponto que ainda trava um pouco. Quer que eu explique o motivo, ou prefere ver o resultado primeiro?",
    "ru": "О, хороший вопрос! Я как раз это посмотрел. В целом всё работает, только в одном месте пока немного не ладится. Рассказать коротко, в чём дело, или сначала хочешь увидеть результат?",
    "ja": "あ、いい質問ですね。ちょうど今それを見ていたところです。基本的には全部動いていて、一か所だけまだ少し引っかかっています。原因を簡単に説明しましょうか、それとも先に結果を見ますか?",
    "ko": "아, 좋은 질문이에요! 방금 그걸 살펴봤어요. 전체적으로는 다 잘 돌아가는데, 한 군데만 아직 조금 걸려요. 이유를 간단히 설명해 드릴까요, 아니면 결과부터 보실래요?",
    "zh": "啊,好问题!我刚刚看了一下。基本上都没问题,只有一个地方还有点卡。要我简单说一下原因,还是你想先看结果?",
}


@app.function(image=speech_image, gpu=GPU, region=REGION, volumes={"/models": models}, timeout=60 * MINUTES)
def design(languages: list[str], candidates: int = 3) -> dict:
    """The voices the agent speaks with: made up from a description, so nobody's, and saying a known text.

    The service takes the speaker from the clip, not the clip itself (speech_server.py, _reference: with the clip in
    the prompt the voice changed from sentence to sentence). Haru's clips (`voices`) are what that model happened to
    make up; these are described, two men and two women, clean and close. For every language and persona the design
    model speaks the script a few times; the take that speech recognition reads back most exactly is kept as
    `speech/<language>-<n>.flac`, the third also as `speech/<language>`. The `.txt` beside it is what the clip says.
    """
    import difflib
    import json
    import re

    import numpy as np
    import soundfile
    import torch
    from faster_qwen3_tts import FasterQwen3TTS
    from huggingface_hub import snapshot_download
    from transformers import AutoProcessor, WhisperForConditionalGeneration

    from speech_server import QWEN_LANGUAGE

    snapshot_download(DESIGN_REPO, revision=DESIGN_REVISION, local_dir=DESIGN_DIR)
    tts = FasterQwen3TTS.from_pretrained(DESIGN_DIR)
    processor = AutoProcessor.from_pretrained(ASR_DIR)
    asr = WhisperForConditionalGeneration.from_pretrained(ASR_DIR, dtype=torch.float16).to("cuda").eval()

    def plain(text: str) -> str:
        return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())

    def read_back(audio: np.ndarray, rate: int, language: str) -> str:
        # Speech recognition takes 16 kHz; the clip has 24.
        position = np.arange(0, len(audio), rate / 16_000)
        heard = np.interp(position, np.arange(len(audio)), audio).astype(np.float32)
        features = processor(heard, sampling_rate=16_000, return_tensors="pt").input_features.to("cuda", torch.float16)
        with torch.no_grad():
            ids = asr.generate(features, language=language, task="transcribe", max_new_tokens=200)
        return processor.batch_decode(ids, skip_special_tokens=True)[0].strip()

    folder = Path(SPEECH_VOICE_DIR)
    folder.mkdir(parents=True, exist_ok=True)
    report: dict = {}
    for language in languages:
        script = SCRIPTS[language]
        report[language] = []
        for number, persona in enumerate(PERSONAS, start=1):
            takes = []
            for _ in range(candidates):
                wavs, rate = tts.generate_voice_design(text=script, instruct=persona, language=QWEN_LANGUAGE[language])
                audio = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
                seconds = len(audio) / rate
                exact = difflib.SequenceMatcher(None, plain(script), plain(read_back(audio, rate, language))).ratio()
                # A take that is far too short or too long lost or made up words.
                takes.append({"audio": audio, "rate": rate, "seconds": round(seconds, 1), "exact": round(exact if 6 <= seconds <= 30 else 0.0, 3)})
            best = max(takes, key=lambda take: take["exact"])
            report[language].append({"voice": f"{language}-{number}", "seconds": best["seconds"], "exact": best["exact"], "takes": [take["exact"] for take in takes]})
            if best["exact"] < 0.85:
                # Not what the script says: the voice keeps what it had.
                continue
            names = [f"{language}-{number}"] + ([language] if number == 3 else [])
            for name in names:
                soundfile.write(folder / f"{name}.flac", best["audio"], best["rate"])
                (folder / f"{name}.txt").write_text(script, encoding="utf-8")
    (folder / "voices.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    models.commit()
    return report


@app.local_entrypoint()
def design_voices(languages: str = "de,en,es,fr,pt,ru,ja,ko,zh", candidates: int = 3) -> None:
    import json

    print(json.dumps(design.remote(languages.split(","), candidates=candidates), ensure_ascii=False, indent=1))
