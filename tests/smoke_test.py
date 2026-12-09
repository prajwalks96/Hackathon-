"""Smoke tests for PulseLab routes, DOM bindings, and privacy guarantees."""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import app  # noqa: E402


def test_routes():
    client = app.test_client()
    for path in ["/", "/static/style.css", "/static/sensors.js", "/static/visuals.js", "/static/script.js"]:
        resp = client.get(path)
        assert resp.status_code == 200, f"{path} returned {resp.status_code}"


def test_dom_ids():
    html = (ROOT / "templates" / "index.html").read_text(encoding="utf-8")
    ids_in_html = set(re.findall(r'id="([^"]+)"', html))
    script = (ROOT / "static" / "script.js").read_text(encoding="utf-8")
    ids_used = set(re.findall(r'\$\("([^"]+)"\)', script))
    missing = ids_used - ids_in_html
    assert not missing, f"Missing DOM IDs: {missing}"


def test_privacy_no_storage_or_uploads():
    forbidden = [
        "fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon",
        "localStorage", "sessionStorage", "indexedDB", "document.cookie", "MediaRecorder",
    ]
    for js_file in (ROOT / "static").glob("*.js"):
        for idx, line in enumerate(js_file.read_text(encoding="utf-8").splitlines(), start=1):
            stripped = line.strip()
            if stripped.startswith("*") or stripped.startswith("//"):
                continue
            for token in forbidden:
                assert token not in line, f"Forbidden privacy API {token!r} in {js_file.name}:{idx}"


if __name__ == "__main__":
    test_routes()
    test_dom_ids()
    test_privacy_no_storage_or_uploads()
    print("All PulseLab smoke tests passed.")
