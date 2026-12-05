#!/usr/bin/env python3
"""
PocketSketch DAW Local Server (127.0.0.1:8081)
- Serves built SPA/PWA assets from ./dist
- Persists song projects as JSON in ./saved_projects/
- Automatically syncs saved_projects/ to Google Drive via rclone (debounced)
"""

import json
import os
import re
import subprocess
import threading
import time
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = BASE_DIR / "dist"
SAVED_DIR = BASE_DIR / "saved_projects"
RCLONE_TARGET = os.environ.get("POCKETSKETCH_GDRIVE_SONGS", "gdrive:pocketsketch-daw-backup/songs")
HOST = os.environ.get("POCKETSKETCH_HOST", "127.0.0.1")
PORT = int(os.environ.get("POCKETSKETCH_PORT", "8081"))

SAVED_DIR.mkdir(parents=True, exist_ok=True)

ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,120}$")


class DriveSyncManager:
    def __init__(self, delay_sec: float = 8.0) -> None:
        self.delay_sec = delay_sec
        self._lock = threading.Lock()
        self._timer: threading.Timer | None = None
        self._syncing = False
        self._pending = False
        self.last_sync_at: str | None = None
        self.last_error: str | None = None

    def schedule(self) -> None:
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
            self._timer = threading.Timer(self.delay_sec, self._run_sync)
            self._timer.daemon = True
            self._timer.start()

    def trigger_now(self) -> tuple[bool, str | None]:
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None
        return self._run_sync()

    def _run_sync(self) -> tuple[bool, str | None]:
        with self._lock:
            if self._syncing:
                self._pending = True
                return True, None
            self._syncing = True
            self._pending = False

        ok = False
        err_msg: str | None = None
        try:
            res = subprocess.run(
                [
                    "rclone",
                    "sync",
                    str(SAVED_DIR),
                    RCLONE_TARGET,
                    "--transfers",
                    "4",
                ],
                capture_output=True,
                text=True,
                timeout=90,
            )
            if res.returncode == 0:
                ok = True
                self.last_sync_at = datetime.now(timezone.utc).isoformat()
                self.last_error = None
            else:
                err_msg = (res.stderr or res.stdout or f"rclone exit {res.returncode}").strip()[:300]
                self.last_error = err_msg
        except Exception as exc:
            err_msg = str(exc)[:300]
            self.last_error = err_msg
        finally:
            run_again = False
            with self._lock:
                self._syncing = False
                if self._pending:
                    self._pending = False
                    run_again = True
            if run_again:
                threading.Thread(target=self._run_sync, daemon=True).start()

        return ok, err_msg

    def status(self) -> dict:
        with self._lock:
            return {
                "syncing": self._syncing or (self._timer is not None),
                "lastDriveSyncAt": self.last_sync_at,
                "lastDriveError": self.last_error,
                "driveTarget": RCLONE_TARGET,
            }


drive_sync = DriveSyncManager(delay_sec=8.0)


def project_path(project_id: str) -> Path | None:
    if not ID_PATTERN.match(project_id):
        return None
    return SAVED_DIR / f"{project_id}.json"


def list_saved_projects() -> list[dict]:
    items: list[dict] = []
    for p in sorted(SAVED_DIR.glob("*.json")):
        try:
            with p.open("r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get("id"), str):
                items.append(data)
        except Exception:
            continue
    items.sort(key=lambda x: str(x.get("updatedAt", "")), reverse=True)
    return items


class PocketSketchHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST_DIR), **kwargs)

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 10 * 1024 * 1024:
                return None
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/projects":
            self._send_json(
                200,
                {
                    "projects": list_saved_projects(),
                    "drive": drive_sync.status(),
                },
            )
            return
        if parsed.path == "/api/sync-status":
            self._send_json(200, drive_sync.status())
            return
        super().do_GET()

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/projects/"):
            proj_id = parsed.path[len("/api/projects/") :].strip("/")
            target = project_path(proj_id)
            if target is None:
                self._send_json(400, {"error": "Invalid project ID"})
                return
            data = self._read_json_body()
            if data is None or data.get("id") != proj_id:
                self._send_json(400, {"error": "Invalid project payload"})
                return

            tmp_path = target.with_suffix(".json.tmp")
            with tmp_path.open("w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            tmp_path.replace(target)
            drive_sync.schedule()
            self._send_json(200, {"ok": True, "id": proj_id, "drive": drive_sync.status()})
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/sync-now":
            ok, err = drive_sync.trigger_now()
            self._send_json(200 if ok else 500, {"ok": ok, "error": err, "drive": drive_sync.status()})
            return
        self._send_json(404, {"error": "Not found"})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/projects/"):
            proj_id = parsed.path[len("/api/projects/") :].strip("/")
            target = project_path(proj_id)
            if target is None:
                self._send_json(400, {"error": "Invalid project ID"})
                return
            if target.exists():
                target.unlink()
                drive_sync.schedule()
            self._send_json(200, {"ok": True, "id": proj_id, "drive": drive_sync.status()})
            return
        self._send_json(404, {"error": "Not found"})

    def log_message(self, format: str, *args) -> None:
        ts = time.strftime("%H:%M:%S")
        print(f"[{ts}] {self.address_string()} - {format % args}", flush=True)


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), PocketSketchHandler)
    print(f"PocketSketch DAW Server listening on http://{HOST}:{PORT} (dist={DIST_DIR}, saved={SAVED_DIR})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
