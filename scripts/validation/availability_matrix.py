"""Render docs/datasets/data-availability-matrix.md from data/manifests/registry.json (+ manifest.json).

  .venv/bin/python -I scripts/validation/availability_matrix.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
reg = json.loads((ROOT / "data/manifests/registry.json").read_text())
man_p = ROOT / "data/manifests/manifest.json"
man = json.loads(man_p.read_text()) if man_p.exists() else {}
files = man.get("files", {})

KIND = {"observed": "Observed", "historical": "Observed (historical)", "remote_sensing": "Remote-sensed",
        "modelled": "Modelled", "missing": "**MISSING**", "excluded": "Excluded"}
esc = lambda s: str(s if s not in (None, "") else "—").replace("|", "\\|").replace("\n", " ")

out = ["# Data availability matrix", "",
       "Generated from `data/manifests/registry.json` by `scripts/validation/availability_matrix.py`. "
       "Do not edit by hand. *Status* says whether the dataset was downloaded in this build.", "",
       "| Dataset | Kind | Organisation | Licence | Collected / updated | Coverage | Missing fields | Status |",
       "|---|---|---|---|---|---|---|---|"]
for d in reg["datasets"]:
    st = "downloaded" if d["id"] in files or (d["id"] == "osm_pilot" and (ROOT / "data/raw/osm_pilot").exists()) or (d["id"] == "smn_hourly" and (ROOT / "data/processed/climate/smn_hourly_caba.json").exists()) or d["id"] == "sombra_refuges" else ("not available" if d["layer_kind"] in ("missing", "excluded") else "on demand / script")
    out.append("| " + " | ".join(esc(x) for x in [
        f"{d['name']} (`{d['id']}`)", KIND.get(d["layer_kind"], d["layer_kind"]), d.get("organization"), d.get("license"),
        f"{d.get('collection_year') or '—'}; {d.get('last_update') or '—'}", d.get("coverage"),
        "; ".join(d.get("missing_fields") or []) or "—", st]) + " |")
out += ["", "## Limitations by dataset", ""]
for d in reg["datasets"]:
    out.append(f"- **{d['name']}**: {d.get('limitations') or '—'}")
p = ROOT / "docs/datasets/data-availability-matrix.md"
p.write_text("\n".join(out) + "\n")
print(f"wrote {p.relative_to(ROOT)} ({len(reg['datasets'])} datasets)")
