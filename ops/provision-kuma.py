"""Provision the two Not Enough Time monitors as the local Kuma service owner."""
import fcntl
import os
from pathlib import Path
import re
import secrets
import sqlite3

HOME = Path.home()
DB = HOME / ".local/share/uptime-kuma/kuma.db"
TOKEN = HOME / ".config/not-enough-time/backup-kuma-token"
URL = "http://127.0.0.1:3070/manifest.webmanifest"
APP = "Not Enough Time"
BACKUP = "Backup Not Enough Time"


def push_token():
    with TOKEN.open("a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        value = f.read().strip()
        if not value:
            value = secrets.token_hex(16)
            f.write(value + "\n")
            f.flush()
            os.fsync(f.fileno())
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,32}", value):
        raise ValueError("Token push local inválido")
    return value


def ensure_monitor(db, owner, name, settings):
    row = db.execute("SELECT * FROM monitor WHERE name=? AND user_id=?", (name, owner)).fetchall()
    if row:
        if len(row) != 1 or any(row[0][field] != value for field, value in settings.items()):
            raise ValueError("Existe un monitor con una configuración diferente: " + name)
        return row[0]["id"], False

    fields = ["name", "user_id", *settings]
    placeholders = ", ".join("?" for _ in fields)
    result = db.execute(f"INSERT INTO monitor ({', '.join(fields)}) VALUES ({placeholders})",
                        (name, owner, *settings.values()))
    db.execute("""INSERT INTO monitor_notification (monitor_id, notification_id)
                  SELECT ?, id FROM notification WHERE user_id=? AND active=1 AND is_default=1""",
               (result.lastrowid, owner))
    return result.lastrowid, True


def main():
    os.umask(0o077)
    token = push_token()
    with sqlite3.connect(DB.as_uri() + "?mode=rw", uri=True, timeout=15) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        owners = db.execute("SELECT DISTINCT user_id FROM monitor WHERE name=? AND type='push'",
                            ("Backup MisHistorias",)).fetchall()
        if len(owners) != 1 or owners[0][0] is None:
            raise ValueError("No se pudo identificar al propietario del monitor de referencia")
        common = dict(active=1, retry_interval=60, timeout=15, expiry_notification=0,
                      domain_expiry_notification=0)
        app = dict(common, type="keyword", url=URL, keyword=APP, method="GET", interval=60,
                   maxretries=2, maxredirects=0, accepted_statuscodes_json='["200"]')
        backup = dict(common, type="push", url="", push_token=token, interval=93600, maxretries=0)
        results = [(name, *ensure_monitor(db, owners[0][0], name, settings))
                   for name, settings in [(APP, app), (BACKUP, backup)]]
    for name, monitor_id, created in results:
        print(f"{name} (id {monitor_id}): {'creado' if created else 'existente'}")


if __name__ == "__main__":
    main()
