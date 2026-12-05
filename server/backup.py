#!/usr/bin/env python3
"""Nightly backup of the FreeFinance data: a consistent database copy plus receipt photos.

Keeps the last 14 daily backups and the last 8 Sunday backups. Fails loudly (non-zero exit, visible in
`systemctl status freefinance-backup`) if the copy does not pass SQLite's integrity check.

Env: FF_DATA_DIR (default ~/freefinance-data), FF_BACKUP_DIR (default ~/freefinance-backups)
"""
import datetime
import os
import sqlite3
import tarfile
import tempfile

DATA = os.path.expanduser(os.environ.get("FF_DATA_DIR", "~/freefinance-data"))
OUT = os.path.expanduser(os.environ.get("FF_BACKUP_DIR", "~/freefinance-backups"))
KEEP_DAILY, KEEP_WEEKLY = 14, 8


def rotate():
    found = []
    for name in os.listdir(OUT):
        if name.startswith("freefinance-") and name.endswith(".tar.gz"):
            try:
                found.append((datetime.datetime.strptime(name[12:-7], "%Y%m%d").date(), name))
            except ValueError:
                pass  # not one of ours: leave it alone
    found.sort(reverse=True)
    keep = {n for _, n in found[:KEEP_DAILY]}
    keep |= {n for _, n in [f for f in found if f[0].weekday() == 6][:KEEP_WEEKLY]}
    for _, name in found:
        if name not in keep:
            os.remove(os.path.join(OUT, name))


def main():
    os.makedirs(OUT, mode=0o700, exist_ok=True)
    os.chmod(OUT, 0o700)
    os.umask(0o077)
    target = os.path.join(OUT, f"freefinance-{datetime.date.today():%Y%m%d}.tar.gz")
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        copy = os.path.join(tmp, "freefinance.db")
        src = sqlite3.connect(f"file:{os.path.join(DATA, 'freefinance.db')}?mode=ro", uri=True)
        dst = sqlite3.connect(copy)
        with dst:
            src.backup(dst)
        result = dst.execute("PRAGMA integrity_check").fetchone()[0]
        count = dst.execute("SELECT COUNT(*) FROM records").fetchone()[0]
        dst.close()
        src.close()
        if result != "ok":
            raise SystemExit(f"Backup failed integrity check: {result}")
        partial = os.path.join(tmp, "backup.tar.gz")
        with tarfile.open(partial, "w:gz") as tar:
            tar.add(copy, arcname="freefinance.db")
            files = os.path.join(DATA, "files")
            if os.path.isdir(files):
                tar.add(files, arcname="files")
        os.replace(partial, target)
    rotate()
    print(f"Backup OK: {target} ({os.path.getsize(target)} bytes, {count} records)")


if __name__ == "__main__":
    main()
