"""The agent's ears and voice: a spoken conversation with the agent itself (ADR 0060, voice-conversation-plan.md, lane B).

The office already holds the conversation: what the owner says goes to the agent as a typed message would, and what
the agent writes comes back over the office's live connection. This service is only the two ends of it that need a
GPU. It listens to the microphone and writes down what is said (voice activity detection, then speech recognition),
and it says the sentences the office hands it, in a human voice (speech synthesis with the voice of that person of
the office). Both run at once, so the owner can speak into the agent's words.

Ticket, limits and the day's seconds are those of voice_server.py; a ticket opens the lane it was signed for.

    GET  /health
    GET  /talk  (WebSocket)
      client: {"type": "start", "ticket": "..."}          first message
      server: {"type": "status", "state": "loading" | "preparing"}
              {"type": "ready", "sampleRate": 24000, "frameSamples": 3200, "maxSeconds": n, "voice": "...", "language": "de", "lane": "agent"}
      client: binary: the microphone, mono PCM, 16 bit little endian, 24 kHz, without a pause
              {"type": "say", "id": n, "text": "..."}     a sentence to say, after those already waiting
              {"type": "cancel"}                           silence at once: nothing waiting is said
              {"type": "prepare", "texts": ["..."]}       short remarks that may be said soon: made while nothing else is
              {"type": "stop"}                             hang up
      server: {"type": "speech", "on": true | false}      somebody begins or stops speaking at the microphone
              {"type": "heard", "id": u, "text": "..."}   what is understood of utterance u so far
              {"type": "turn", "id": u, "text": "..."}    utterance u is over (a pause followed): all of it
              {"type": "saying", "id": n}                 the audio of sentence n begins
              binary: that audio, same format, sent as fast as it is to be played and a little ahead
              {"type": "said", "id": n}                   all of sentence n is sent
              {"type": "cancelled"}                       the answer to cancel: audio after this is new
              {"type": "end", "reason": "...", "seconds": n}

Whose words an utterance holds is not decided here. With a loudspeaker the microphone may hear the agent's own voice;
the office knows what the agent is saying and compares (apps/office/.../talk/echo.ts).

Run without a GPU for the office's own tests:  python speech_server.py --fake --secret <any>
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import logging
import os
import re
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Iterator, Protocol

import numpy as np
from aiohttp import WSMsgType, web

from voice_server import (
    FRAME_SAMPLES,
    GONE_SECONDS,
    SAMPLE_RATE,
    DictUsage,
    MemoryUsage,
    Ticket,
    Usage,
    VoiceServer,
    from_pcm,
    to_pcm,
)

logger = logging.getLogger("speech")

# What the ears work with: speech recognition and voice activity detection both take 16 kHz.
EAR_RATE = 16_000
# One step of the voice activity detection: 32 ms.
EAR_CHUNK = 512
CHUNK_SECONDS = EAR_CHUNK / EAR_RATE
# Speech begins above this, and goes on above that: a voice that trails off is not cut in the middle of a word.
SPEECH_BEGINS = 0.5
SPEECH_GOES_ON = 0.35
# This much speech in a row opens an utterance; what came just before it belongs to it.
OPEN_SECONDS = 0.16
BEFORE_SECONDS = 0.4
# A pause this long ends the utterance: the owner has finished his turn. After the shorter one, what he said is
# read: where it is a finished sentence, the turn ends after the middle one; a sentence left hanging ("und dann",
# "weil ...") gets the long one, because he is thinking and not done.
PAUSE_SECONDS = 1.1
PAUSE_DONE_SECONDS = 0.55
CHECK_SECONDS = 0.3
# While somebody speaks, what is understood so far is written down this often; the first time sooner, because the
# first words are what tells the office that the owner speaks into the agent's answer.
PARTIAL_SECONDS = 0.5
FIRST_PARTIAL_SECONDS = 0.25
# Speech recognition reads at most thirty seconds at once.
MOST_UTTERANCE_SECONDS = 28.0
# Less speech than this is a cough or a click, not a turn.
LEAST_SPEECH_SECONDS = 0.25
# Microphone frames waiting for the ears. Behind by more than this, the running text is skipped; the turn never is.
BEHIND_FRAMES = 4
MOST_WAITING_FRAMES = 150
# Nobody spoke and nothing was said for this long: hang up. Longer than in the chat lane, because an agent at work
# may be silent for minutes.
IDLE_SECONDS = 5 * 60
# Remarks this short are kept as audio once they were made ("Okay.", "Einen Moment."): said again, they begin at
# once. So many of them, and so many may be asked for ahead in one conversation.
KEEP_CHARS = 48
MOST_KEPT = 256
MOST_PREPARED = 48
# One sentence, and how many may wait: an answer is cut by the office long before this.
SAY_CHARS = 600
MOST_SAYS = 60
# Audio goes out at the speed it is played, this far ahead, so that silence after "cancel" is at once.
LEAD_SECONDS = 0.45
SEND_SAMPLES = 2_400
# So many pieces of synthesised audio may wait to be sent; the synthesis pauses when they do.
MOST_PIECES = 4
# After a sentence, before the next: the breath between two sentences, and enough for a one-word answer to play.
BREATH_SECONDS = 0.28
# Speech recognition makes these up from noise and silence; an utterance that is nothing else was not said.
NOT_SAID = re.compile(
    r"^\W*(untertitel(ung)?\b.*|.*amara\.org.*|vielen dank( f(ü|ue)rs zuschauen)?\W*|thanks? for watching\W*|thank you\W*|copyright\b.*|"
    r"bis zum n(ä|ae)chsten mal\W*|you\W*|\.+|sous-titres\b.*|subt(í|i)tulos\b.*|продолжение следует\W*|ご視聴ありがとうございました\W*)$",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------------------------------------------------
# Ears: from microphone frames to utterances
# ---------------------------------------------------------------------------------------------------------------------


class Downsampler:
    """24 kHz to 16 kHz, a frame at a time, without a seam between frames."""

    TAPS = 48

    def __init__(self) -> None:
        position = np.arange(self.TAPS) - (self.TAPS - 1) / 2
        # Low-pass at 7.2 kHz of the signal brought up to 48 kHz; every third sample of that is 16 kHz.
        cutoff = 7_200 / 48_000
        taps = 2 * cutoff * np.sinc(2 * cutoff * position) * np.hamming(self.TAPS)
        self._taps = (taps / taps.sum() * 2).astype(np.float32)
        self._tail = np.zeros(self.TAPS - 1, dtype=np.float32)
        self._phase = 0

    def feed(self, audio: np.ndarray) -> np.ndarray:
        if not len(audio):
            return np.zeros(0, dtype=np.float32)
        doubled = np.zeros(len(audio) * 2, dtype=np.float32)
        doubled[::2] = audio
        padded = np.concatenate([self._tail, doubled])
        filtered = np.convolve(padded, self._taps, mode="valid")
        self._tail = padded[-(self.TAPS - 1) :]
        out = filtered[self._phase :: 3]
        self._phase = (self._phase - len(filtered)) % 3
        return out.astype(np.float32)


# ("on", id) | ("partial", id, audio) | ("final", id, audio, seconds of speech in it) | ("off", id)
Event = tuple[Any, ...]


# A sentence that ends on one of these goes on: the pause after it is a thought, not the end of the turn.
HANGING = frozenset(
    "und oder aber weil dass denn also wenn ob als wie bis mit für fuer von zu zum zur in im auf an bei nach aus um über ueber "
    "der die das den dem des ein eine einen einem einer mein meine dein deine ich du wir ihr sie er es äh ähm aeh ehm hm "
    "sondern damit obwohl während sodass falls sehr noch auch nicht kein keine "
    "and or but because that so if when to the a an of for with in on at by from my your i we you he she it um uh er like "
    "although while than is are was not".split()
)


def finished(text: str) -> bool:
    """Whether what was understood is a finished sentence, as far as its end tells."""
    said = text.strip()
    if not said or said.endswith(("...", "\u2026", ",", "-", "\u2013", ":")) or said[-1] not in ".!?":
        return False
    words = re.findall(r"[^\W\d_]+", said.lower())
    return bool(words) and words[-1] not in HANGING


class Utterances:
    """Cuts the microphone into utterances by how likely each 32 ms of it is speech. Knows no model: testable as it is."""

    def __init__(self, pause_seconds: float = PAUSE_SECONDS) -> None:
        self.id = 0
        self.open = False
        self._before: deque[np.ndarray] = deque(maxlen=round(BEFORE_SECONDS / CHUNK_SECONDS))
        self._audio: list[np.ndarray] = []
        self._run = 0
        self._quiet = 0
        self._speech = 0
        self._since_partial = 0
        self._open_chunks = round(OPEN_SECONDS / CHUNK_SECONDS)
        self._pause_chunks = round(pause_seconds / CHUNK_SECONDS)
        self._done_chunks = min(self._pause_chunks, round(PAUSE_DONE_SECONDS / CHUNK_SECONDS))
        self._check_chunks = min(self._done_chunks, round(CHECK_SECONDS / CHUNK_SECONDS))
        self._ends_after = self._pause_chunks
        self._partial_chunks = round(PARTIAL_SECONDS / CHUNK_SECONDS)
        self._most_chunks = round(MOST_UTTERANCE_SECONDS / CHUNK_SECONDS)

    def feed(self, chunk: np.ndarray, probability: float) -> list[Event]:
        if not self.open:
            self._before.append(chunk)
            self._run = self._run + 1 if probability >= SPEECH_BEGINS else 0
            if self._run < self._open_chunks:
                return []
            self.id += 1
            self.open = True
            self._audio = list(self._before)
            self._before.clear()
            self._speech = self._run
            self._run = self._quiet = 0
            self._ends_after = self._pause_chunks
            self._since_partial = self._partial_chunks - round(FIRST_PARTIAL_SECONDS / CHUNK_SECONDS)
            return [("on", self.id)]
        self._audio.append(chunk)
        self._since_partial += 1
        if probability >= SPEECH_GOES_ON:
            self._quiet = 0
            self._speech += 1
            self._ends_after = self._pause_chunks
        else:
            self._quiet += 1
        if self._quiet >= self._ends_after or len(self._audio) >= self._most_chunks:
            # The pause itself is not part of what was said, but a breath of it is.
            keep = len(self._audio) - max(0, self._quiet - 6)
            audio = np.concatenate(self._audio[:keep])
            event: Event = ("final", self.id, audio, self._speech * CHUNK_SECONDS)
            self.open = False
            self._audio = []
            self._run = 0
            return [event, ("off", self.id)]
        if self._quiet == self._check_chunks and self._check_chunks < self._pause_chunks:
            # He paused: what he said so far is read, and `settle` says whether that was all of it.
            return [("check", self.id, np.concatenate(self._audio[: len(self._audio) - max(0, self._quiet - 6)]), self._speech * CHUNK_SECONDS)]
        if self._since_partial >= self._partial_chunks and self._quiet < 6:
            self._since_partial = 0
            return [("partial", self.id, np.concatenate(self._audio))]
        return []


    def settle(self, done: bool) -> None:
        """After a check: what was said is a finished sentence, or it is not. He speaks on: the long pause again."""
        if self.open and self._quiet >= self._check_chunks:
            self._ends_after = self._done_chunks if done else self._pause_chunks


def said_nothing(text: str) -> bool:
    return not text.strip() or NOT_SAID.fullmatch(text.strip()) is not None


# ---------------------------------------------------------------------------------------------------------------------
# Engines
# ---------------------------------------------------------------------------------------------------------------------


class SpeechEngine(Protocol):
    def load(self) -> None: ...

    def voice(self, ticket: Ticket) -> str:
        """Makes the voice of this conversation ready and names it ("" for the model's own)."""
        ...

    def listener(self) -> Callable[[np.ndarray], float]:
        """A fresh detector: how likely the next 512 samples at 16 kHz are speech."""
        ...

    def hear(self, audio: np.ndarray, language: str, hints: str) -> str:
        """What is said in `audio` (16 kHz)."""
        ...

    def speak(self, text: str, language: str, voice: str) -> Iterator[np.ndarray]:
        """`text` in the voice, piece by piece as it is made (24 kHz)."""
        ...


class FakeSpeech:
    """No models: loud is speech, every utterance says the same, and the voice is a hum as long as its text."""

    def __init__(self, load_seconds: float = 0.0) -> None:
        self._load_seconds = load_seconds

    def load(self) -> None:
        time.sleep(self._load_seconds)

    def voice(self, ticket: Ticket) -> str:
        return ticket.voice

    def listener(self) -> Callable[[np.ndarray], float]:
        return lambda chunk: 1.0 if float(np.sqrt(np.mean(np.square(chunk)) + 1e-12)) > 0.02 else 0.0

    def hear(self, audio: np.ndarray, language: str, hints: str) -> str:
        return f"Das waren {len(audio) / EAR_RATE:.1f} Sekunden."

    def speak(self, text: str, language: str, voice: str) -> Iterator[np.ndarray]:
        total = round(max(0.3, 0.06 * len(text)) * SAMPLE_RATE)
        piece = SAMPLE_RATE // 3
        position = 0
        while position < total:
            count = min(piece, total - position)
            moment = (position + np.arange(count)) / SAMPLE_RATE
            yield (0.2 * np.sin(2 * np.pi * 220.0 * moment)).astype(np.float32)
            position += count
            # A third of real time, like the model on its GPU.
            time.sleep(count / SAMPLE_RATE / 3)


QWEN_LANGUAGE = {
    "de": "German", "en": "English", "es": "Spanish", "fr": "French", "pt": "Portuguese",
    "ru": "Russian", "ja": "Japanese", "ko": "Korean", "zh": "Chinese",
}


class QwenSpeech:
    """Whisper listens, Silero tells speech from silence, Qwen3-TTS speaks in the office's voices."""

    def __init__(self, tts_dir: str, asr_dir: str, voice_dir: str, chunk_size: int = 4) -> None:
        self._tts_dir = tts_dir
        self._asr_dir = asr_dir
        self._voice_dir = Path(voice_dir)
        self._chunk_size = chunk_size
        self._tts: Any = None
        self._asr: Any = None
        self._processor: Any = None
        self._vad: Any = None
        self._torch: Any = None
        self._voices: dict[str, Any] = {}
        self._hints: dict[str, Any] = {}

    def load(self) -> None:
        import torch
        from faster_qwen3_tts import FasterQwen3TTS
        from silero_vad import load_silero_vad
        from transformers import AutoProcessor, WhisperForConditionalGeneration

        self._torch = torch
        started = time.perf_counter()
        self._processor = AutoProcessor.from_pretrained(self._asr_dir)
        self._asr = WhisperForConditionalGeneration.from_pretrained(self._asr_dir, dtype=torch.float16).to("cuda").eval()
        self.hear(np.zeros(EAR_RATE, dtype=np.float32), "de", "")
        logger.info("ears loaded in %.1f s", time.perf_counter() - started)

        self._vad = load_silero_vad()
        # The detector is tiny and runs beside the event loop: one thread is all it needs.
        torch.set_num_threads(1)

        started = time.perf_counter()
        self._tts = FasterQwen3TTS.from_pretrained(self._tts_dir)
        # Captures the CUDA graphs the synthesis is replayed from: the first sentence would pay for them otherwise.
        self._tts.warmup(prefill_len=100)
        logger.info("voice loaded in %.1f s", time.perf_counter() - started)

    def _reference(self, name: str) -> dict[str, Any] | None:
        """How the synthesis is told whose voice it is, or None where there is no such voice."""
        if name not in self._voices:
            own = self._voice_dir / "speech" / f"{name}.flac"
            script = own.with_suffix(".txt")
            borrowed = self._voice_dir / f"{name}.flac"
            if name and own.is_file() and script.is_file():
                # The clip and its exact words in the prompt: the voice takes over how the clip speaks, its melody and
                # its pace, and not only its timbre. The clip is of the language it is used for (voice.py, design).
                told: dict[str, Any] | None = {"ref_audio": str(own), "ref_text": script.read_text(encoding="utf-8").strip(), "xvec_only": False}
            elif name and borrowed.is_file():
                # A clip without its words: the speaker alone. The timbre is kept, the melody is the model's own.
                told = {"voice_clone_prompt": self._tts.model.create_voice_clone_prompt(ref_audio=str(borrowed), ref_text="", x_vector_only_mode=True)}
            else:
                told = None
            self._voices[name] = told
            if told is not None:
                # Reads the clip once, so that the first sentence of a conversation does not pay for it.
                stream = self._tts.generate_voice_clone_streaming(text="Hm.", language="German", chunk_size=self._chunk_size, **told)
                next(stream, None)
                stream.close()
        return self._voices[name]

    def voice(self, ticket: Ticket) -> str:
        voice = next((name for name in (ticket.voice, ticket.language) if self._reference(name) is not None), "")
        if not voice:
            raise RuntimeError(f"no reference voice for {ticket.voice or ticket.language}")
        return voice

    def listener(self) -> Callable[[np.ndarray], float]:
        torch, vad = self._torch, self._vad
        vad.reset_states()

        def probability(chunk: np.ndarray) -> float:
            with torch.no_grad():
                return float(vad(torch.from_numpy(chunk), EAR_RATE).item())

        return probability

    def hear(self, audio: np.ndarray, language: str, hints: str) -> str:
        torch = self._torch
        features = self._processor(audio, sampling_rate=EAR_RATE, return_tensors="pt").input_features.to("cuda", torch.float16)
        options: dict[str, Any] = {"language": language, "task": "transcribe", "max_new_tokens": 200}
        if hints:
            if hints not in self._hints:
                # Names the recognition would otherwise spell as it pleases ("Ugur" becomes "Hugo").
                self._hints = {hints: self._processor.get_prompt_ids(hints, return_tensors="pt").to("cuda")}
            options["prompt_ids"] = self._hints[hints]
        with torch.no_grad():
            ids = self._asr.generate(features, **options)
        text = self._processor.batch_decode(ids, skip_special_tokens=True)[0].strip()
        # Some versions give the prompt back in front of what was said.
        return text[len(hints) :].strip() if hints and text.startswith(hints) else text

    def speak(self, text: str, language: str, voice: str) -> Iterator[np.ndarray]:
        stream = self._tts.generate_voice_clone_streaming(
            text=text,
            language=QWEN_LANGUAGE.get(language, "German"),
            chunk_size=self._chunk_size,
            **(self._reference(voice) or {}),
        )
        for audio, rate, _timing in stream:
            piece = np.asarray(audio, dtype=np.float32).reshape(-1)
            if rate != SAMPLE_RATE:
                raise RuntimeError(f"the voice speaks at {rate} Hz, the conversation at {SAMPLE_RATE}")
            yield piece


# ---------------------------------------------------------------------------------------------------------------------
# Server
# ---------------------------------------------------------------------------------------------------------------------


class _Conversation:
    """One admitted conversation: the microphone in, what was understood and the voice out."""

    def __init__(self, server: "SpeechServer", socket: web.WebSocketResponse, ticket: Ticket, voice: str) -> None:
        self._server = server
        self._engine: SpeechEngine = server.engine
        self._socket = socket
        self._ticket = ticket
        self._voice = voice
        self._frames: asyncio.Queue[np.ndarray] = asyncio.Queue()
        self._says: asyncio.Queue[tuple[int, int, str]] = asyncio.Queue()
        self._pieces: asyncio.Queue[tuple[int, str, Any]] = asyncio.Queue(maxsize=MOST_PIECES)
        # Counts the cancellations: what was asked for before the last one is neither made nor sent.
        self._epoch = 0
        self._active = time.monotonic()
        self._down = Downsampler()
        self._rest = np.zeros(0, dtype=np.float32)
        self._utterances = Utterances()
        self._probability = self._engine.listener()
        self._last_heard = ""
        # What was read at the last pause, and how much speech that was: no more since then, and it is the turn.
        self._checked: tuple[int, float, str] | None = None
        self._prepare: deque[str] = deque()

    async def _tell(self, message: dict[str, Any]) -> None:
        if not self._socket.closed:
            await self._socket.send_str(json.dumps(message, ensure_ascii=False))

    # -- ears ----------------------------------------------------------------------------------------------------------

    def _listen(self, frame: np.ndarray, behind: bool) -> list[dict[str, Any]]:
        """On the ears' thread: one microphone frame, and what follows from it."""
        audio = np.concatenate([self._rest, self._down.feed(frame)])
        told: list[dict[str, Any]] = []
        position = 0
        while len(audio) - position >= EAR_CHUNK:
            chunk = audio[position : position + EAR_CHUNK]
            position += EAR_CHUNK
            for event in self._utterances.feed(chunk, self._probability(chunk)):
                kind, utterance = event[0], event[1]
                if kind == "on":
                    self._last_heard = ""
                    told.append({"type": "speech", "on": True})
                elif kind == "off":
                    told.append({"type": "speech", "on": False})
                elif kind == "check":
                    text = self._engine.hear(event[2], self._ticket.language, self._ticket.hints)
                    self._checked = (utterance, event[3], text)
                    self._utterances.settle(not said_nothing(text) and finished(text))
                    if not said_nothing(text) and text != self._last_heard:
                        self._last_heard = text
                        told.append({"type": "heard", "id": utterance, "text": text})
                elif kind == "partial" and not behind:
                    text = self._engine.hear(event[2], self._ticket.language, self._ticket.hints)
                    if not said_nothing(text) and text != self._last_heard:
                        self._last_heard = text
                        told.append({"type": "heard", "id": utterance, "text": text})
                elif kind == "final" and event[3] >= LEAST_SPEECH_SECONDS:
                    checked = self._checked
                    same = checked is not None and checked[0] == utterance and checked[1] == event[3]
                    text = checked[2] if same and checked else self._engine.hear(event[2], self._ticket.language, self._ticket.hints)
                    if not said_nothing(text):
                        told.append({"type": "turn", "id": utterance, "text": text})
        self._rest = audio[position:]
        return told

    async def _ears(self) -> None:
        loop = asyncio.get_running_loop()
        while True:
            frame = await self._frames.get()
            behind = self._frames.qsize() > BEHIND_FRAMES
            for message in await loop.run_in_executor(self._server.ears, self._listen, frame, behind):
                self._active = time.monotonic()
                await self._tell(message)

    # -- mouth ---------------------------------------------------------------------------------------------------------

    async def _make(self) -> None:
        """Turns the sentences waiting into audio, never far ahead of what is being sent."""
        loop = asyncio.get_running_loop()
        worker = self._server.mouth
        kept = self._server.kept
        while True:
            if self._says.empty() and self._prepare:
                await self._ahead(self._prepare.popleft())
                continue
            try:
                epoch, number, text = await asyncio.wait_for(self._says.get(), timeout=0.5)
            except asyncio.TimeoutError:
                continue
            if epoch != self._epoch:
                continue
            await self._pieces.put((epoch, "saying", number))
            key = (self._voice, self._ticket.language, text)
            ready = kept.get(key)
            if ready is not None:
                await self._pieces.put((epoch, "audio", ready))
            else:
                made: list[np.ndarray] = []
                whole = False
                stream = self._engine.speak(text, self._ticket.language, self._voice)
                try:
                    while epoch == self._epoch:
                        piece = await loop.run_in_executor(worker, next, stream, None)
                        if piece is None:
                            whole = True
                            break
                        made.append(piece)
                        await self._pieces.put((epoch, "audio", piece))
                finally:
                    # A generator is closed on the thread that runs it.
                    await loop.run_in_executor(worker, getattr(stream, "close", lambda: None))
                if whole and made and len(text) <= KEEP_CHARS:
                    kept.put(key, np.concatenate(made))
            if epoch == self._epoch:
                await self._pieces.put((epoch, "audio", np.zeros(round(BREATH_SECONDS * SAMPLE_RATE), dtype=np.float32)))
                await self._pieces.put((epoch, "said", number))

    async def _ahead(self, text: str) -> None:
        """Makes a short remark before it is asked for; gives way the moment a sentence is."""
        key = (self._voice, self._ticket.language, text)
        if self._server.kept.get(key) is not None:
            return
        loop = asyncio.get_running_loop()
        worker = self._server.mouth
        made: list[np.ndarray] = []
        whole = False
        stream = self._engine.speak(text, self._ticket.language, self._voice)
        try:
            while self._says.empty():
                piece = await loop.run_in_executor(worker, next, stream, None)
                if piece is None:
                    whole = True
                    break
                made.append(piece)
        finally:
            await loop.run_in_executor(worker, getattr(stream, "close", lambda: None))
        if whole and made:
            self._server.kept.put(key, np.concatenate(made))
        elif not whole:
            self._prepare.appendleft(text)

    async def _send(self) -> None:
        """Sends the audio as fast as it is played, a little ahead."""
        sent_until = 0.0
        while True:
            epoch, kind, payload = await self._pieces.get()
            if epoch != self._epoch:
                continue
            if kind != "audio":
                await self._tell({"type": kind, "id": payload})
                continue
            pcm = to_pcm(payload)
            for start in range(0, len(pcm), SEND_SAMPLES * 2):
                now = time.monotonic()
                sent_until = max(sent_until, now)
                if sent_until - now > LEAD_SECONDS:
                    await asyncio.sleep(sent_until - now - LEAD_SECONDS)
                if epoch != self._epoch or self._socket.closed:
                    break
                part = pcm[start : start + SEND_SAMPLES * 2]
                await self._socket.send_bytes(part)
                sent_until += len(part) / 2 / SAMPLE_RATE
                self._active = time.monotonic()

    async def _cancel(self) -> None:
        self._epoch += 1
        for queue in (self._says, self._pieces):
            while not queue.empty():
                queue.get_nowait()
        await self._tell({"type": "cancelled"})

    # -- the conversation ----------------------------------------------------------------------------------------------

    def _told(self, data: str) -> str | None:
        """A message of the client; the reason of the end where it is one."""
        try:
            message = json.loads(data)
        except ValueError:
            return None
        if not isinstance(message, dict):
            return None
        kind = message.get("type")
        if kind == "stop":
            return "stop"
        if kind == "prepare":
            texts = message.get("texts")
            for text in texts if isinstance(texts, list) else []:
                if isinstance(text, str) and text.strip() and len(self._prepare) < MOST_PREPARED:
                    plain = " ".join(text.split())
                    if len(plain) <= KEEP_CHARS and plain not in self._prepare:
                        self._prepare.append(plain)
        if kind == "say":
            number, text = message.get("id"), message.get("text")
            if isinstance(number, int) and isinstance(text, str) and text.strip() and self._says.qsize() < MOST_SAYS:
                self._says.put_nowait((self._epoch, number, " ".join(text.split())[:SAY_CHARS]))
        return None

    async def run(self, allowed: float, started: float) -> str:
        tasks = [asyncio.create_task(job()) for job in (self._ears, self._make, self._send)]
        try:
            while True:
                now = time.monotonic()
                if now - started >= allowed:
                    return "limit"
                if now - self._active >= IDLE_SECONDS:
                    return "idle"
                failed = next((task for task in tasks if task.done()), None)
                if failed:
                    logger.error("a part of the conversation ended", exc_info=failed.exception())
                    return "failed"
                try:
                    message = await self._socket.receive(timeout=GONE_SECONDS)
                except asyncio.TimeoutError:
                    return "gone"
                if message.type == WSMsgType.BINARY:
                    if self._frames.qsize() < MOST_WAITING_FRAMES:
                        self._frames.put_nowait(from_pcm(message.data))
                elif message.type == WSMsgType.TEXT:
                    if '"cancel"' in message.data and json.loads(message.data).get("type") == "cancel":
                        await self._cancel()
                        continue
                    reason = self._told(message.data)
                    if reason:
                        return reason
                else:
                    return "gone"
        finally:
            self._epoch += 1
            for task in tasks:
                task.cancel()
            for task in tasks:
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task


class Kept:
    """Audio of short remarks by voice, language and text; the ones not said for longest make room."""

    def __init__(self, most: int = MOST_KEPT) -> None:
        self._most = most
        self._audio: dict[tuple[str, str, str], np.ndarray] = {}

    def get(self, key: tuple[str, str, str]) -> np.ndarray | None:
        audio = self._audio.pop(key, None)
        if audio is not None:
            self._audio[key] = audio
        return audio

    def put(self, key: tuple[str, str, str], audio: np.ndarray) -> None:
        self._audio.pop(key, None)
        self._audio[key] = audio
        while len(self._audio) > self._most:
            self._audio.pop(next(iter(self._audio)))


class SpeechServer(VoiceServer):
    LANE = "agent"

    def __init__(self, engine: SpeechEngine, secret: str, usage: Usage | None = None) -> None:
        super().__init__(engine, secret, usage)
        self.engine = engine
        # Listening and speaking each have a thread: the owner is heard while the voice is being made.
        self.mouth = self._worker
        self.ears = ThreadPoolExecutor(max_workers=1, thread_name_prefix="speech-ears")
        self.kept = Kept()

    async def _serve(self, socket: web.WebSocketResponse, ticket: Ticket, allowed: float, started: float) -> str:
        voice = await self._run(self.engine.voice, ticket)
        conversation = _Conversation(self, socket, ticket, voice)
        await self._say(socket, {
            "type": "ready", "sampleRate": SAMPLE_RATE, "frameSamples": FRAME_SAMPLES,
            "maxSeconds": int(allowed), "voice": voice, "language": ticket.language, "lane": self.LANE,
        })
        return await conversation.run(allowed, started)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8997)
    parser.add_argument("--tts", default="/models/qwen3-tts")
    parser.add_argument("--asr", default="/models/whisper")
    parser.add_argument("--voices", default="/models/voices")
    parser.add_argument("--fake", action="store_true", help="no models: loud is speech, the voice is a hum")
    parser.add_argument("--fake-load-seconds", type=float, default=0.0)
    parser.add_argument("--secret", default="", help="for local runs; the service reads VOICE_TICKET_SECRET")
    parser.add_argument("--usage-dict", default="", help="name of the modal.Dict that keeps the day's seconds")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")

    secret = args.secret or os.environ.get("VOICE_TICKET_SECRET", "")
    if not secret:
        raise SystemExit("VOICE_TICKET_SECRET is not set: without it no ticket can be checked.")
    engine: SpeechEngine = FakeSpeech(args.fake_load_seconds) if args.fake else QwenSpeech(args.tts, args.asr, args.voices)
    usage: Usage = MemoryUsage()
    if args.usage_dict:
        import modal

        usage = DictUsage(modal.Dict.from_name(args.usage_dict, create_if_missing=True))
    web.run_app(SpeechServer(engine, secret, usage).app(), host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
