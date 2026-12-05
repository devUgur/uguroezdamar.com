"""The voice service: spoken conversations with Haru over one WebSocket (ADR 0060, voice-conversation-plan.md, G2).

The browser of the office connects here directly, with a ticket the agent API signed (apps/api/src/voice/ticket.ts).
Nothing else opens a conversation: the ticket carries who talks, with which character card, voice and language, and
for how long. This process holds the model, checks the ticket, keeps the limits and counts the seconds.

    GET  /health                 {"ok": true, "ready": <model loaded>}
    GET  /talk  (WebSocket)
      client: {"type": "start", "ticket": "..."}        first message, within START_SECONDS
      server: {"type": "status", "state": "loading"}    while the model loads (cold start), every few seconds
              {"type": "status", "state": "preparing"}  the conversation's prompt runs
              {"type": "ready", "sampleRate": 24000, "frameSamples": 3200, "maxSeconds": n, "voice": "...", "language": "de"}
      both:   binary messages: mono PCM, 16 bit little endian, 24 kHz. The client sends its microphone without a
              pause; every 3200 samples of it are answered with 3200 samples of the model's voice (full duplex,
              133 ms a frame). The model hears the owner while it speaks and falls silent by itself.
      server: {"type": "text", "text": "..."}           what the model says, as it says it
              {"type": "end", "reason": "...", "seconds": n}   then the socket closes
      client: {"type": "stop"}                          hang up

Reasons of an end: stop, limit (longest conversation), daily (the day's minutes are used up), idle (nobody spoke),
gone (the client sent nothing), busy (somebody else is talking), unauthorized, failed.

Run without a GPU for the office's own tests:  python voice_server.py --fake --secret <any>  (echoes the microphone).
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np
from aiohttp import WSMsgType, web

logger = logging.getLogger("voice")

SAMPLE_RATE = 24_000
FRAME_SAMPLES = 3_200
FRAME_SECONDS = FRAME_SAMPLES / SAMPLE_RATE
TICKET_VERSION = "v1"
# The first message has to be the ticket; a socket that says nothing is closed.
START_SECONDS = 15
# The microphone never pauses: a client that sends nothing for this long is gone.
GONE_SECONDS = 15
# Nobody said anything for this long: the conversation hangs up by itself (plan, G-E5).
IDLE_SECONDS = 90
# Quieter than this (RMS of a frame) counts as silence: -40 dBFS.
SILENCE_RMS = 0.01
# Frames of the microphone waiting to be answered. More than this means the model is behind real time: the oldest are
# dropped, the conversation stays in the present.
MOST_WAITING = 4
KEPT_WAITING = 2
# Upper bounds whatever a ticket says.
MOST_SECONDS = 60 * 60
CARD_CHARS = 4_000
HINT_CHARS = 300
LANGUAGE = re.compile(r"^[a-z]{2}$")
VOICE = re.compile(r"^[a-z0-9-]{1,40}$")
CARD_FIELDS = ("persona", "name", "gender", "backchannel", "other_name", "relationship", "situation")


# ---------------------------------------------------------------------------------------------------------------------
# Ticket
# ---------------------------------------------------------------------------------------------------------------------


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign_ticket(payload: dict[str, Any], secret: str) -> str:
    """The same ticket the agent API makes; here for tests and for the clients in this folder."""
    body = _b64(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    signed = f"{TICKET_VERSION}.{body}"
    return f"{signed}.{_b64(hmac.new(secret.encode('utf-8'), signed.encode('ascii'), hashlib.sha256).digest())}"


@dataclass
class Ticket:
    session_id: str
    tenant: str
    language: str
    voice: str
    card: dict[str, str]
    speak_first: bool
    max_seconds: int
    daily_seconds: int
    # chat: Haru talks (this file). agent: the agent itself is given ears and a voice (speech_server.py).
    lane: str = "chat"
    # Names the conversation is likely to hold, for the speech recognition of the agent lane.
    hints: str = ""


def read_ticket(ticket: Any, secret: str, now: float) -> Ticket | None:
    """A ticket of ours that is still good, else None. Nothing of an unsigned ticket is believed."""
    if not secret or not isinstance(ticket, str) or len(ticket) > 16_000:
        return None
    parts = ticket.split(".")
    if len(parts) != 3 or parts[0] != TICKET_VERSION:
        return None
    try:
        expected = hmac.new(secret.encode("utf-8"), f"{parts[0]}.{parts[1]}".encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _unb64(parts[2])):
            return None
        payload = json.loads(_unb64(parts[1]).decode("utf-8"))
    except (ValueError, UnicodeError):
        return None
    if not isinstance(payload, dict):
        return None
    expires = payload.get("exp")
    if not isinstance(expires, (int, float)) or expires < now:
        return None
    session_id, tenant, language = payload.get("sid"), payload.get("tenant"), payload.get("language")
    if not isinstance(session_id, str) or not re.fullmatch(r"[0-9a-f-]{36}", session_id):
        return None
    if not isinstance(tenant, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", tenant):
        return None
    if not isinstance(language, str) or not LANGUAGE.fullmatch(language):
        return None
    voice = payload.get("voice")
    lane = payload.get("lane", "chat")
    if lane not in ("chat", "agent"):
        return None
    hints = payload.get("hints")
    raw_card = payload.get("card")
    card = {key: str(raw_card.get(key) or "")[:CARD_CHARS] for key in CARD_FIELDS} if isinstance(raw_card, dict) else {}
    return Ticket(
        session_id=session_id,
        tenant=tenant,
        language=language,
        voice=voice if isinstance(voice, str) and VOICE.fullmatch(voice) else "",
        card=card,
        speak_first=payload.get("speakFirst") is not False,
        max_seconds=_seconds(payload.get("maxSeconds"), 30 * 60),
        daily_seconds=_seconds(payload.get("dailySeconds"), 60 * 60),
        lane=lane,
        hints=" ".join(hints.split())[:HINT_CHARS] if isinstance(hints, str) else "",
    )


def _seconds(value: Any, fallback: int) -> int:
    return max(10, min(MOST_SECONDS, int(value))) if isinstance(value, (int, float)) else fallback


# ---------------------------------------------------------------------------------------------------------------------
# Usage: seconds talked per tenant and day
# ---------------------------------------------------------------------------------------------------------------------


class Usage(Protocol):
    def used(self, key: str) -> float: ...

    def add(self, key: str, seconds: float) -> None: ...


class MemoryUsage:
    def __init__(self) -> None:
        self._seconds: dict[str, float] = {}

    def used(self, key: str) -> float:
        return float(self._seconds.get(key, 0.0))

    def add(self, key: str, seconds: float) -> None:
        self._seconds[key] = self.used(key) + seconds


class DictUsage:
    """A `modal.Dict`: survives the container, so the day's limit holds across cold starts."""

    def __init__(self, store: Any) -> None:
        self._store = store

    def used(self, key: str) -> float:
        try:
            return float(self._store.get(key, 0.0))
        except Exception:  # noqa: BLE001 - a store that is away must not open the limit, nor end the service
            logger.exception("usage store unreadable")
            return 0.0

    def add(self, key: str, seconds: float) -> None:
        try:
            self._store[key] = self.used(key) + seconds
        except Exception:  # noqa: BLE001
            logger.exception("usage store not writable")


def usage_key(tenant: str, now: float) -> str:
    return f"{tenant}:{time.strftime('%Y-%m-%d', time.gmtime(now))}"


# ---------------------------------------------------------------------------------------------------------------------
# Engines
# ---------------------------------------------------------------------------------------------------------------------


@dataclass
class Spoken:
    """One frame of the model: its audio and what it said in it."""

    audio: np.ndarray  # float32[FRAME_SAMPLES]
    text: str = ""
    done: bool = False


class Dialogue(Protocol):
    def start(self) -> Spoken: ...

    def step(self, heard: np.ndarray) -> Spoken: ...


class Engine(Protocol):
    def load(self) -> None: ...

    def open(self, ticket: Ticket) -> tuple[Dialogue, str]:
        """A conversation and the name of the voice it speaks with ("" for the model's own)."""
        ...


class EchoDialogue:
    """Says back what it heard, a second late. For tests of everything around the model."""

    DELAY_FRAMES = 8

    def __init__(self) -> None:
        self._heard: list[np.ndarray] = []
        self._index = 0

    def start(self) -> Spoken:
        return Spoken(np.zeros(FRAME_SAMPLES, dtype=np.float32), "Echo. ")

    def step(self, heard: np.ndarray) -> Spoken:
        self._heard.append(heard)
        self._index += 1
        back = self._heard.pop(0) if len(self._heard) > self.DELAY_FRAMES else np.zeros(FRAME_SAMPLES, dtype=np.float32)
        return Spoken(back, f"{self._index} " if self._index % 8 == 0 else "")


class EchoEngine:
    def __init__(self, load_seconds: float = 0.0) -> None:
        self._load_seconds = load_seconds

    def load(self) -> None:
        time.sleep(self._load_seconds)

    def open(self, ticket: Ticket) -> tuple[Dialogue, str]:
        return EchoDialogue(), ticket.voice


class HaruDialogue:
    def __init__(self, session: Any) -> None:
        self._session = session

    def start(self) -> Spoken:
        return self._spoken(self._session.start())

    def step(self, heard: np.ndarray) -> Spoken:
        return self._spoken(self._session.step(heard))

    @staticmethod
    def _spoken(frame: Any) -> Spoken:
        return Spoken(np.asarray(frame.audio, dtype=np.float32), frame.text or "", bool(frame.done))


class HaruEngine:
    """Haru in this process (github.com/higurashi-ai/Haru, Apache-2.0): one model, one conversation at a time."""

    def __init__(self, model_dir: str, voice_dir: str, codec: str = "auto") -> None:
        self._model_dir = model_dir
        self._voice_dir = Path(voice_dir)
        self._codec = codec
        self._model: Any = None
        self._templates: dict[str, Any] = {}
        self._voices: dict[str, np.ndarray] = {}

    def load(self) -> None:
        from haru.models import load_model
        from haru.prompt import card_templates

        started = time.perf_counter()
        self._model = load_model(self._model_dir)
        self._templates = card_templates()["templates"]
        logger.info("model loaded in %.1f s", time.perf_counter() - started)
        self._warm_up()

    def _warm_up(self) -> None:
        """A throwaway conversation as long as a real prompt: the first call of every code path and shape is slow."""
        from haru.session import DuplexConfig, DuplexSession

        rng = np.random.default_rng(0)
        reference = (0.01 * rng.standard_normal(20 * SAMPLE_RATE)).astype(np.float32)
        config = DuplexConfig(speak_first=True, max_frames=64, seed=0, codec_backend=self._codec)
        session = DuplexSession(self._model, "This conversation only warms up the model. " * 30, reference, config)
        started = time.perf_counter()
        session.start()
        silence = np.zeros(FRAME_SAMPLES, dtype=np.float32)
        times = [session.step(silence).seconds for _ in range(16)]
        logger.info("warm-up: prompt %.1f s, then %.0f ms a frame", time.perf_counter() - started, 1000 * float(np.median(times)))

    def _voice(self, name: str) -> np.ndarray | None:
        if not name:
            return None
        if name not in self._voices:
            from haru.audio import load_audio, prepare_reference

            path = self._voice_dir / f"{name}.flac"
            if not path.is_file():
                return None
            self._voices[name] = prepare_reference(load_audio(path))
        return self._voices[name]

    def open(self, ticket: Ticket) -> tuple[Dialogue, str]:
        from haru.prompt import render_card
        from haru.session import DuplexConfig, DuplexSession

        template = self._templates.get(ticket.language) or self._templates["en"]
        card = render_card(ticket.card, template)[:CARD_CHARS]
        # The voice asked for, else the language's own, else whatever the model makes up.
        voice = next((name for name in (ticket.voice, ticket.language) if self._voice(name) is not None), "")
        config = DuplexConfig(
            speak_first=ticket.speak_first,
            max_frames=int(MOST_SECONDS / FRAME_SECONDS) + 1,
            codec_backend=self._codec,
        )
        return HaruDialogue(DuplexSession(self._model, card, self._voice(voice), config)), voice


# ---------------------------------------------------------------------------------------------------------------------
# Server
# ---------------------------------------------------------------------------------------------------------------------


def rms(audio: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(audio)) + 1e-12))


def to_pcm(audio: np.ndarray) -> bytes:
    return (np.clip(audio, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()


def from_pcm(data: bytes) -> np.ndarray:
    return np.frombuffer(data[: len(data) - len(data) % 2], dtype="<i2").astype(np.float32) / 32768.0


class VoiceServer:
    # A ticket opens the lane it was signed for and no other.
    LANE = "chat"

    def __init__(self, engine: Any, secret: str, usage: Usage | None = None) -> None:
        self._engine = engine
        self._secret = secret
        self._usage: Usage = usage or MemoryUsage()
        # All model work on one thread: the event loop keeps serving sockets while a frame is computed.
        self._worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voice-model")
        self._ready = asyncio.Event()
        self._failed = False
        self._talking = asyncio.Lock()
        # Tickets that opened a conversation: each one does so once.
        self._seen: dict[str, float] = {}

    def app(self) -> web.Application:
        app = web.Application()
        app.router.add_get("/health", self._health)
        app.router.add_get("/talk", self._talk)
        app.on_startup.append(self._start_loading)
        return app

    async def _run(self, fn: Any, *args: Any) -> Any:
        return await asyncio.get_running_loop().run_in_executor(self._worker, fn, *args)

    async def _start_loading(self, _app: web.Application) -> None:
        # The server answers at once and says "loading": a browser gives up on a socket that takes a minute to open.
        asyncio.get_running_loop().create_task(self._load())

    async def _load(self) -> None:
        try:
            await self._run(self._engine.load)
        except Exception:  # noqa: BLE001
            logger.exception("the model did not load")
            self._failed = True
        self._ready.set()

    async def _health(self, _request: web.Request) -> web.Response:
        return web.json_response({"ok": not self._failed, "ready": self._ready.is_set() and not self._failed})

    async def _talk(self, request: web.Request) -> web.WebSocketResponse:
        # No compression: audio does not shrink, and a frame must not wait for a deflate window.
        socket = web.WebSocketResponse(max_msg_size=1 << 20, heartbeat=20, compress=False)
        await socket.prepare(request)
        try:
            await self._conversation(socket)
        except ConnectionError:
            logger.info("the client went away")
        except asyncio.CancelledError:
            logger.info("the connection was cancelled")
            raise
        except Exception:  # noqa: BLE001
            logger.exception("conversation failed")
            await self._end(socket, "failed", 0.0)
        return socket

    @staticmethod
    async def _say(socket: web.WebSocketResponse, message: dict[str, Any]) -> None:
        if not socket.closed:
            await socket.send_str(json.dumps(message, ensure_ascii=False))

    async def _end(self, socket: web.WebSocketResponse, reason: str, seconds: float) -> None:
        try:
            await self._say(socket, {"type": "end", "reason": reason, "seconds": round(seconds)})
            await socket.close()
        except ConnectionError:
            pass

    async def _ticket(self, socket: web.WebSocketResponse) -> Ticket | None:
        try:
            first = await socket.receive(timeout=START_SECONDS)
        except asyncio.TimeoutError:
            return None
        if first.type != WSMsgType.TEXT:
            return None
        try:
            message = json.loads(first.data)
        except ValueError:
            return None
        if not isinstance(message, dict) or message.get("type") != "start":
            return None
        now = time.time()
        ticket = read_ticket(message.get("ticket"), self._secret, now)
        if not ticket or ticket.lane != self.LANE or ticket.session_id in self._seen:
            return None
        self._seen = {sid: until for sid, until in self._seen.items() if until > now}
        # Kept longer than any ticket lives.
        self._seen[ticket.session_id] = now + 15 * 60
        return ticket

    async def _conversation(self, socket: web.WebSocketResponse) -> None:
        ticket = await self._ticket(socket)
        if not ticket:
            return await self._end(socket, "unauthorized", 0.0)
        key = usage_key(ticket.tenant, time.time())
        # The store is a network call: never on the event loop.
        allowed = min(ticket.max_seconds, ticket.daily_seconds - await asyncio.to_thread(self._usage.used, key))
        if allowed < 10:
            return await self._end(socket, "daily", 0.0)
        if self._talking.locked():
            return await self._end(socket, "busy", 0.0)
        async with self._talking:
            while not self._ready.is_set():
                await self._say(socket, {"type": "status", "state": "loading"})
                try:
                    await asyncio.wait_for(self._ready.wait(), timeout=3)
                except asyncio.TimeoutError:
                    pass
                if socket.closed:
                    return
            if self._failed:
                return await self._end(socket, "failed", 0.0)
            await self._say(socket, {"type": "status", "state": "preparing"})
            started = time.monotonic()
            reason = "failed"
            try:
                reason = await self._serve(socket, ticket, allowed, started)
            finally:
                seconds = time.monotonic() - started
                await asyncio.shield(asyncio.to_thread(self._usage.add, key, seconds))
                logger.info("conversation %s ended: %s after %.0f s", ticket.session_id, reason, seconds)
            await self._end(socket, reason, seconds)

    async def _serve(self, socket: web.WebSocketResponse, ticket: Ticket, allowed: float, started: float) -> str:
        """One admitted conversation, from "ready" to the reason it ended."""
        dialogue, voice = await self._run(self._engine.open, ticket)
        first = await self._run(dialogue.start)
        await self._say(socket, {
            "type": "ready", "sampleRate": SAMPLE_RATE, "frameSamples": FRAME_SAMPLES,
            "maxSeconds": int(allowed), "voice": voice, "language": ticket.language,
        })
        await self._speak(socket, first)
        return await self._exchange(socket, dialogue, allowed, started)

    async def _speak(self, socket: web.WebSocketResponse, spoken: Spoken) -> None:
        await socket.send_bytes(to_pcm(spoken.audio))
        if spoken.text:
            await self._say(socket, {"type": "text", "text": spoken.text})

    async def _exchange(self, socket: web.WebSocketResponse, dialogue: Dialogue, allowed: float, started: float) -> str:
        waiting = np.zeros(0, dtype=np.float32)
        quiet_since = time.monotonic()
        while True:
            now = time.monotonic()
            if now - started >= allowed:
                return "limit"
            if now - quiet_since >= IDLE_SECONDS:
                return "idle"
            try:
                message = await socket.receive(timeout=GONE_SECONDS)
            except asyncio.TimeoutError:
                return "gone"
            if message.type == WSMsgType.TEXT:
                try:
                    if json.loads(message.data).get("type") == "stop":
                        return "stop"
                except (ValueError, AttributeError):
                    pass
                continue
            if message.type != WSMsgType.BINARY:
                return "gone"
            waiting = np.concatenate([waiting, from_pcm(message.data)])
            if len(waiting) > MOST_WAITING * FRAME_SAMPLES:
                waiting = waiting[-(KEPT_WAITING * FRAME_SAMPLES + len(waiting) % FRAME_SAMPLES):]
            while len(waiting) >= FRAME_SAMPLES:
                heard, waiting = waiting[:FRAME_SAMPLES], waiting[FRAME_SAMPLES:]
                spoken = await self._run(dialogue.step, heard)
                await self._speak(socket, spoken)
                if rms(heard) > SILENCE_RMS or rms(spoken.audio) > SILENCE_RMS:
                    quiet_since = time.monotonic()
                if spoken.done:
                    return "limit"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8998)
    parser.add_argument("--model", default="/models/haru-4b")
    parser.add_argument("--voices", default="/models/voices")
    parser.add_argument("--codec", default="auto")
    parser.add_argument("--fake", action="store_true", help="no model: the microphone comes back as an echo")
    parser.add_argument("--fake-load-seconds", type=float, default=0.0)
    parser.add_argument("--secret", default="", help="for local runs; the service reads VOICE_TICKET_SECRET")
    parser.add_argument("--usage-dict", default="", help="name of the modal.Dict that keeps the day's seconds")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")

    secret = args.secret or os.environ.get("VOICE_TICKET_SECRET", "")
    if not secret:
        raise SystemExit("VOICE_TICKET_SECRET is not set: without it no ticket can be checked.")
    engine: Engine = EchoEngine(args.fake_load_seconds) if args.fake else HaruEngine(args.model, args.voices, args.codec)
    usage: Usage = MemoryUsage()
    if args.usage_dict:
        import modal

        usage = DictUsage(modal.Dict.from_name(args.usage_dict, create_if_missing=True))
    web.run_app(VoiceServer(engine, secret, usage).app(), host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
