"""Key gate in front of Haru's demo server, for the G0 listening probe.

Runs inside the Modal container (see haru_probe.py). Haru's demo server has no access control, so
this wraps its aiohttp app: without a valid cookie every route answers 401, and `/` leads to a
login form. The key and the cookie signing secret come from the Modal secret
`uguroezdamar-voice-probe` (PROBE_KEY, PROBE_COOKIE_SECRET). Nothing here logs either value.
"""

import hashlib
import hmac
import os
import shutil
import sys
import time
from importlib import resources
from pathlib import Path

from aiohttp import web
from haru import server as haru_server

COOKIE = "haru_probe"
LOGIN_PATH = "/probe/login"
SESSION_SECONDS = 12 * 3600
# Wrong keys from anyone count together: ten within ten minutes lock the form for everyone.
MAX_FAILURES = 10
FAILURE_WINDOW_SECONDS = 600

_failures: list[float] = []

LOGIN_PAGE = """<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Haru-Hörprobe</title>
<style>
  body { font: 17px/1.4 system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111; color: #eee; }
  form { width: min(22rem, 86vw); display: grid; gap: 0.8rem; }
  input, button { font: inherit; padding: 0.7rem 0.8rem; border-radius: 0.5rem; border: 1px solid #555; background: #1c1c1c; color: inherit; }
  button { background: #eee; color: #111; border-color: #eee; }
  p { margin: 0; color: #aaa; font-size: 0.9rem; }
  .error { color: #f88; }
</style>
</head>
<body>
<form method="post" action="/probe/login">
  <strong>Haru-Hörprobe</strong>
  <p>Zugang nur mit dem Schlüssel der Probe.</p>
  <input name="key" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Schlüssel" required autofocus>
  <button type="submit">Öffnen</button>
  __MESSAGE__
</form>
</body>
</html>
"""


def _secret(name: str) -> str:
    value = os.environ.get(name, "")
    if len(value) < 16:
        raise SystemExit(f"{name} is missing or too short; create the Modal secret uguroezdamar-voice-probe first")
    return value


def _normalize(key: str) -> str:
    return "".join(ch for ch in key.lower() if ch.isalnum())


def _sign(expires: int) -> str:
    return hmac.new(_secret("PROBE_COOKIE_SECRET").encode(), str(expires).encode(), hashlib.sha256).hexdigest()


def _token() -> str:
    expires = int(time.time()) + SESSION_SECONDS
    return f"{expires}.{_sign(expires)}"


def _valid(token: str | None) -> bool:
    if not token or "." not in token:
        return False
    expires, signature = token.split(".", 1)
    if not expires.isdigit() or int(expires) < time.time():
        return False
    return hmac.compare_digest(signature, _sign(int(expires)))


def _locked() -> bool:
    cutoff = time.time() - FAILURE_WINDOW_SECONDS
    _failures[:] = [moment for moment in _failures if moment > cutoff]
    return len(_failures) >= MAX_FAILURES


def _page(message: str = "", status: int = 200) -> web.Response:
    html = LOGIN_PAGE.replace("__MESSAGE__", f'<p class="error">{message}</p>' if message else "")
    return web.Response(text=html, content_type="text/html", status=status, headers={"Cache-Control": "no-store"})


async def login_page(_request: web.Request) -> web.Response:
    return _page()


async def login(request: web.Request) -> web.Response:
    if _locked():
        return _page("Zu viele Versuche. In zehn Minuten wieder.", status=429)
    form = await request.post()
    given = _normalize(str(form.get("key") or ""))
    if not hmac.compare_digest(given.encode(), _normalize(_secret("PROBE_KEY")).encode()):
        _failures.append(time.time())
        return _page("Der Schlüssel stimmt nicht.", status=401)
    response = web.HTTPSeeOther("/")
    response.set_cookie(COOKIE, _token(), max_age=SESSION_SECONDS, httponly=True, secure=True, samesite="Strict", path="/")
    return response


@web.middleware
async def gate(request: web.Request, handler):
    if request.path == LOGIN_PATH or _valid(request.cookies.get(COOKIE)):
        return await handler(request)
    if request.method == "GET" and request.path == "/":
        raise web.HTTPSeeOther(LOGIN_PATH)
    return web.json_response({"error": "locked"}, status=401, headers={"Cache-Control": "no-store"})


_build_app = haru_server.DemoServer.build_app


def build_app(self) -> web.Application:
    app = _build_app(self)
    app.middlewares.append(gate)
    app.router.add_get(LOGIN_PATH, login_page)
    app.router.add_post(LOGIN_PATH, login)
    return app


haru_server.DemoServer.build_app = build_app


def install_voices(source: Path) -> None:
    """Offer every `<language>.flac` in `source` as that language's default voice; Haru ships none."""
    target = Path(str(resources.files("haru") / "assets" / "voices"))
    target.mkdir(parents=True, exist_ok=True)
    for clip in source.glob("*.flac"):
        shutil.copyfile(clip, target / clip.name)


if __name__ == "__main__":
    _secret("PROBE_KEY")
    _secret("PROBE_COOKIE_SECRET")
    # Usage: haru_gate.py <voice directory> <haru-server arguments>
    install_voices(Path(sys.argv[1]))
    haru_server.main(sys.argv[2:])
