"""Nightly Not Enough Time backup on homelab01 (systemd user service)."""
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen

HOME = Path.home()
DATA = HOME / ".local/share/not-enough-time"
LOCAL = DATA / "daily-backups"
REMOTE = "cloudflare-r2:not-enough-time-backup/snapshots"
RCLONE = HOME / ".local/bin/rclone"
SNAPSHOT = Path(__file__).with_name("personal-backup.mjs")
PUSH = HOME / ".config/not-enough-time/backup-kuma-token"
NAME = re.compile(r"personal-(\d{4}-\d\d-\d\d)T\d\d-\d\d-\d\d\.\d{3}Z\.sqlite3")


def rclone(*args, capture=False):
    return subprocess.run([RCLONE, *args, "--s3-no-check-bucket"], check=True,
                          text=True, stdout=subprocess.PIPE if capture else None).stdout


def expired(name, oldest_day):
    match = NAME.fullmatch(name)
    return match is not None and dt.date.fromisoformat(match[1]) < oldest_day


def run():
    # Keep today and the previous six UTC calendar dates, including on retries.
    oldest = dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=6)
    for entry in LOCAL.iterdir():
        if expired(entry.name, oldest) and entry.is_file():
            entry.unlink()
        elif re.fullmatch(r"\.net-backup-[\w-]+", entry.name) and entry.is_dir() and not entry.is_symlink():
            # A killed VACUUM may leave its private staging file behind.
            for filename in ("copy.sqlite3", "copy.sqlite3-journal", "copy.sqlite3-wal", "copy.sqlite3-shm"):
                (entry / filename).unlink(missing_ok=True)
            entry.rmdir()
    names = rclone("lsf", REMOTE, "--files-only", "--max-depth", "1", capture=True)
    for name in names.splitlines():
        if expired(name, oldest):
            rclone("deletefile", REMOTE + "/" + name)

    result = subprocess.run(["/usr/bin/node", SNAPSHOT, "snapshot", DATA / "personal.sqlite3", LOCAL],
                            check=True, capture_output=False, stdout=subprocess.PIPE, text=True)
    name = result.stdout.strip()
    if not NAME.fullmatch(name):
        raise ValueError("Nombre de copia inesperado")
    rclone("copyto", str(LOCAL / name), REMOTE + "/" + name)
    rclone("check", str(LOCAL), REMOTE, "--include", name, "--one-way", "--download")
    print("Copia verificada:", name, flush=True)

    token = PUSH.read_text().strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", token):
        raise ValueError("Token de Uptime Kuma incorrecto")
    with urlopen("http://127.0.0.1:3002/api/push/" + token + "?status=up&msg=OK", timeout=15) as response:
        if json.load(response).get("ok") is not True:
            raise RuntimeError("Uptime Kuma no confirmó el resultado")


if __name__ == "__main__":
    os.umask(0o077)
    LOCAL.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (LOCAL / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        run()
