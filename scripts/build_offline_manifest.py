"""Describe deployable files for opt-in offline downloads."""

import hashlib
import gzip
import json
import math
import sys
from pathlib import Path


APP_FILES = (
    "index.html", "review.html", "taxonomy.html", "sequence-timeline.html",
    "country-map.html", "about.html", "catalog-search.js", "offline.js", "sw.js",
    "site.css", "world-map.svg", "state-borders.svg", "manifest.webmanifest",
    "icon-192.png", "icon-512.png", "apple-touch-icon.png",
)


def build_offline_manifest(site_dir: Path):
    catalog_path = site_dir / "data" / "manifest.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    index_dir = (site_dir / "data" / catalog["search_index"]).parent
    with gzip.open(site_dir / "data" / catalog["search_index"], "rt", encoding="utf-8") as source:
        index = json.load(source)
    detail_count = math.ceil(len(index["rows"]) / index["detailSize"])
    required = (
        [index_dir / f"details/{number}.json.gz" for number in range(detail_count)]
        + [index_dir / f"hashes/{number:02x}.json.gz" for number in range(256)]
        + [site_dir / "data" / catalog[name] for name in
           ("sequence_timeline", "country_map", "taxonomy", "autocomplete")]
    )
    for path in required:
        if not path.is_file():
            raise FileNotFoundError(f"Required offline catalog file is missing: {path}")
    files = []
    for path, kind in (
        [(site_dir / name, "app") for name in APP_FILES]
        + [(catalog_path, "data")]
        + [(path, "data") for path in sorted(index_dir.rglob("*")) if path.is_file()]
    ):
        content = path.read_bytes()
        files.append({
            "path": path.relative_to(site_dir).as_posix(),
            "sha256": hashlib.sha256(content).hexdigest(),
            "bytes": len(content),
            "kind": kind,
        })
    result = {
        "schema": 1, "catalogVersion": catalog["catalog_version"],
        "searchIndex": "data/" + catalog["search_index"], "detailCount": detail_count,
        "files": files,
    }
    (site_dir / "data" / "offline-manifest.json").write_text(
        json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    return result


if __name__ == "__main__":
    build_offline_manifest(Path(sys.argv[1]))
