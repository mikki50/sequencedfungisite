"""Publish catalog-linked names for offline filter suggestions."""

import gzip
import json
import sys
import urllib.error
import urllib.request

if __package__:
    from .build_search_index import write_gzip
    from .build_country_map import COUNTRY_PLACES_PATH
else:
    from build_search_index import write_gzip
    from build_country_map import COUNTRY_PLACES_PATH


def build_autocomplete(connection, output_dir, request_json, previous_url=None):
    previous = {"places": [], "projects": []}
    if previous_url:
        with urllib.request.urlopen(previous_url, timeout=180) as response:
            with gzip.GzipFile(fileobj=response) as compressed:
                previous = json.load(compressed)
        if (previous.get("schema") != 1 or not isinstance(previous.get("places"), list)
                or not isinstance(previous.get("projects"), list)):
            raise ValueError("The previous autocomplete catalog is invalid.")

    needed = {"places": set(), "projects": set()}
    for (payload,) in connection.execute("SELECT payload FROM observations"):
        record = json.loads(payload)
        needed["places"].update(record.get("place_ids") or [])
        needed["projects"].update(record.get("project_ids") or [])

    results = {}
    for kind, field in (("places", "display_name"), ("projects", "title")):
        cached = {int(item["id"]): item for item in previous[kind]}
        missing = sorted(needed[kind] - cached.keys())
        batch_size = 200 if kind == "places" else 10
        for offset in range(0, len(missing), batch_size):
            batch = missing[offset:offset + batch_size]
            url = "https://api.inaturalist.org/v1/" + kind + "/" + ",".join(map(str, batch))
            try:
                response = request_json(url, api_request=True)
            except urllib.error.HTTPError as error:
                if error.code != 404:
                    raise
                print(f"Warning: {kind} lookup returned 404 for {len(batch)} IDs.", file=sys.stderr)
                continue
            if not isinstance(response.get("results"), list):
                raise ValueError(f"Invalid {kind} autocomplete response.")
            for item in response["results"]:
                item_id = int(item["id"])
                name = item.get(field) or (item.get("name") if kind == "places" else None)
                if item_id not in batch or item_id in cached:
                    raise ValueError(f"Unexpected or duplicate {kind} ID {item_id}.")
                if name:
                    cached[item_id] = {"id": item_id, field: name}
        unresolved = needed[kind] - cached.keys()
        if unresolved:
            print(f"Warning: {len(unresolved)} {kind} names are unavailable; they will be retried.",
                  file=sys.stderr)
        results[kind] = [cached[item_id] for item_id in sorted(needed[kind] & cached.keys())]
        results["missing_" + kind] = len(unresolved)

    with gzip.open(output_dir / "taxonomy.json.gz", "rt", encoding="utf-8") as source:
        taxonomy = json.load(source)
    with COUNTRY_PLACES_PATH.open(encoding="utf-8") as source:
        countries = [{"id": item["id"], "display_name": item["name"]}
                     for item in json.load(source)]
    taxa = [
        {"id": item["id"], "name": item["name"], "rank": item["rank"]}
        for item in taxonomy["taxa"] if item.get("rank") in ("genus", "species", "subspecies")
    ]
    write_gzip(output_dir / "autocomplete.json.gz", {
        "schema": 1, "taxa": taxa, "countries": countries, **results,
        "missing_taxa": taxonomy["missing_taxa"],
    })
