"""Seed recent returns from a full checkout before the first nightly refresh."""
import json
import subprocess
from pathlib import Path

from reactivation import WINDOW, day, record_return

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True)


def read(text, key):
    return json.JSONDecoder().raw_decode(text.split("  " + key + ": ", 1)[1])[0]


def main():
    path = ROOT / "data.js"
    original = path.read_text()
    end = day(read(original, "universe")["asOf"])
    revisions = git("rev-list", "--first-parent", "HEAD", "--", "data.js").splitlines()
    snapshots = []
    for revision in revisions:
        text = git("show", revision + ":data.js")
        as_of = day(read(text, "universe")["asOf"])
        if as_of < end:
            snapshots.append((as_of, read(text, "groups")))
        if as_of <= end - WINDOW:
            break
    if not snapshots or snapshots[-1][0] > end - WINDOW:
        raise SystemExit("Need at least 90 days of data.js history")
    rows = read(original, "groups")
    previous = {}
    for as_of, groups in [*reversed(snapshots), (end, rows)]:
        for row in groups:
            record_return(row, previous.get(row["url"], {}), as_of)
        previous = {r["url"]: r for r in groups if r.get("url")}
    start = original.index("  groups: ") + len("  groups: ")
    stop = original.index(",\n  dataSources:", start)
    path.write_text(original[:start] + json.dumps(rows) + original[stop:])


if __name__ == "__main__":
    main()
