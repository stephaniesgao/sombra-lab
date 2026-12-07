"""Download registry resources into data/raw/<id>/ with caching and a manifest.

Usage:
  .venv/bin/python -I scripts/ingestion/ingest.py            # incremental (HEAD check)
  .venv/bin/python -I scripts/ingestion/ingest.py --force    # re-download everything
  .venv/bin/python -I scripts/ingestion/ingest.py --only tejido nht2017
  .venv/bin/python -I scripts/ingestion/ingest.py --discover # also refresh CKAN metadata

Behaviour
- Raw files are never modified. ZIPs are extracted next to the archive in <id>/unzipped/.
- A resource is re-downloaded only when the server's Last-Modified / Content-Length
  differ from the manifest (incremental update), or with --force.
- Each file gets a SHA-256, byte size, server Last-Modified and download timestamp.
- Failures are recorded in the manifest with the error and do not stop other downloads.
- --discover calls CKAN package_show for each dataset with a 'ckan' id and stores the
  live resource list, so new or renamed resources are visible in the data catalogue.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
MANIFESTS = ROOT / "data" / "manifests"
REGISTRY = MANIFESTS / "registry.json"
MANIFEST = MANIFESTS / "manifest.json"
UA = {"User-Agent": "sombra-lab-ingest/0.1 (research; low rate)"}
CKAN = "https://data.buenosaires.gob.ar/api/3/action/package_show?id="


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def head(url: str) -> dict:
    req = urllib.request.Request(url, method="HEAD", headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return {"last_modified": r.headers.get("Last-Modified"), "content_length": r.headers.get("Content-Length")}


def download(url: str, dest: Path, retries: int = 3) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=600) as r, tmp.open("wb") as f:
                expected = r.headers.get("Content-Length")
                n = 0
                for chunk in iter(lambda: r.read(1 << 20), b""):
                    f.write(chunk)
                    n += len(chunk)
            if expected and int(expected) != n:
                raise IOError(f"incomplete download: {n} of {expected} bytes")
            tmp.replace(dest)
            return
        except Exception:
            if attempt == retries - 1:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(2 ** (attempt + 2))


def discover(ckan_id: str) -> dict:
    req = urllib.request.Request(CKAN + ckan_id, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        res = json.load(r)["result"]
    return {
        "checked": now(),
        "title": res.get("title"),
        "license": res.get("license_id"),
        "metadata_modified": res.get("metadata_modified"),
        "update_frequency": next((e["value"] for e in res.get("extras", []) if e["key"] == "updateFrequency"), None),
        "resources": [
            {"name": x.get("name"), "format": x.get("format"), "url": x.get("url"),
             "last_modified": x.get("last_modified") or x.get("metadata_modified")}
            for x in res.get("resources", [])
        ],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--discover", action="store_true")
    ap.add_argument("--only", nargs="*")
    args = ap.parse_args()

    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))["datasets"]
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {"files": {}, "discovery": {}}
    failures = 0
    for d in registry:
        if args.only and d["id"] not in args.only:
            continue
        if args.discover and d.get("ckan"):
            try:
                manifest["discovery"][d["id"]] = discover(d["ckan"])
            except Exception as e:  # noqa: BLE001 - recorded, not fatal
                manifest["discovery"][d["id"]] = {"checked": now(), "error": str(e)}
        url = d.get("resource_url") or ""
        if not url.startswith("https://cdn.buenosaires.gob.ar/"):
            continue  # local, API-templated or unavailable resources are handled elsewhere
        dest_dir = RAW / d["id"]
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / os.path.basename(url)
        prev = manifest["files"].get(d["id"], {})
        try:
            remote = head(url)
            unchanged = (dest.exists() and not args.force and prev.get("sha256")
                         and prev.get("server_last_modified") == remote["last_modified"]
                         and str(prev.get("bytes")) == str(remote["content_length"]))
            if dest.exists() and not prev.get("sha256") and not args.force \
                    and str(dest.stat().st_size) == str(remote["content_length"]):
                unchanged = True  # adopt a previously downloaded file of identical size
            if not unchanged:
                print(f"downloading {d['id']} …", flush=True)
                download(url, dest)
            entry = {
                "path": str(dest.relative_to(ROOT)), "url": url, "bytes": dest.stat().st_size,
                "sha256": prev.get("sha256") if unchanged and prev.get("sha256") else sha256(dest),
                "server_last_modified": remote["last_modified"],
                "downloaded": prev.get("downloaded") if unchanged and prev.get("downloaded") else now(),
                "checked": now(), "status": "cached" if unchanged else "downloaded",
            }
            if dest.suffix.lower() == ".zip":
                out = dest_dir / "unzipped"
                if not out.exists() or not unchanged:
                    with zipfile.ZipFile(dest) as z:
                        z.extractall(out)
                entry["extracted_to"] = str(out.relative_to(ROOT))
            manifest["files"][d["id"]] = entry
            print(f"{d['id']}: {entry['status']} ({entry['bytes']:,} bytes)")
        except Exception as e:  # noqa: BLE001 - recorded, not fatal
            failures += 1
            manifest["files"][d["id"]] = {**prev, "checked": now(), "status": "failed", "error": str(e)}
            print(f"{d['id']}: FAILED {e}", file=sys.stderr)
    manifest["updated"] = now()
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"manifest written: {MANIFEST.relative_to(ROOT)}; failures: {failures}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
