# Sequenced Fungi Site

## Static catalog

The site publishes a compact iNaturalist ITS catalog to GitHub Pages. The
`Update fungal ITS catalog` GitHub Actions workflow runs on pushes to `main`,
hourly, and performs a full reconciliation weekly.
The first run seeds the catalog; it may take around an hour because it
retrieves the existing ITS records in rate-limited pages.

To enable deployment, open the repository's **Settings → Pages** and set the
build and deployment source to **GitHub Actions**. The workflow needs no
repository secrets. It publishes only the current snapshot and does not commit
hourly data files to the source branch. The workflow removes its temporary
deployment artifact after each run so hourly snapshots do not accumulate in
Actions artifact storage.

The homepage offers the explorer, review categories, taxonomy tree, sequence
timeline, country map, and project information without navigating to separate pages. The
review categories use the same filters and results as the explorer. Existing
standalone page links remain available.
On wider screens, the explorer's filters sit beside the results; on smaller
screens, filters and site navigation can be expanded as needed. Sorting and
page-size controls are above the results, alongside the review categories.
Active filters appear as removable chips above the observation cards.

## Install and save offline

Use **More → Save locally / update** (or **Menu → Save locally / update** on
mobile) to save the full catalog. Nothing is downloaded to the site's offline
storage until you choose to save; normal browser HTTP caching and service-worker
registration still apply. The dialog shows the approximate saved size. Filter
suggestions use catalog-linked names and work offline. Photos require internet:
the collection would take several gigabytes and some photo hosts prevent
browser-side compression.

First install the app: on Android, use Chrome's **Install app** or **Add to
Home screen** menu; on iPhone or iPad, use Safari's **Share → Add to Home
Screen**. Open the installed app from the home screen and save or update the
catalog there; its storage may be separate from the browser's.
Offline saving requires HTTPS and browser support for service workers, Cache
Storage, Web Locks and Web Crypto.

Updates are manual: return to the same dialog and save again. Unchanged files
are reused by content hash, but changed files are downloaded in full. An update
temporarily needs room for both snapshots. The previous snapshot remains in
place if downloading the new one fails. Reload after saving to use the new
copy consistently. Browsers can evict stored data, and storage persistence is
not guaranteed. Use **Remove saved data** to remove the offline copies.

## Catalog data

The explorer loads observations on arrival, with filters collapsed by default.
The workflow precomputes sequence match counts and review flags and publishes
a compact search index and observation detail shards. The browser downloads the
index and the shards needed for the current results; it does not build a
persistent full-catalog cache. The prototype index was about 6.2 MB compressed,
with a typical 30-result search downloading about 7 MB total before photos.
Actual transfer and memory use vary by search and browser. Observation photos
remain hosted by iNaturalist and are referenced by URL. The legacy compressed
catalog remains available to the workflow for
incremental updates and to older site versions.
Each observation card can share its iNaturalist link; photo previews depend on
iNaturalist and the app where the link is shared.
Cards show a MycoMap BLAST Job link when an observation has a MycoMap BLAST
Results field. The catalog sync stores this field in SQLite and publishes it
with the observation details; cards do not make separate requests to look it up.
When the catalog data version changes, the next sync performs a full rebuild
before publishing, so existing observations receive the new fields. Increment
`CATALOG_DATA_VERSION` when adding fields that require a full backfill.
Country codes in match lists are inferred from the observation's location text
and may be unavailable.

Autocomplete covers catalog-linked taxa, places, observers and projects, plus
the country list, rather than all of iNaturalist. Exact country names also
filter by country ID when typed without choosing a suggestion. Place and project
names are collected in batches during sync and cached between incremental updates. Missing names
are reported in the sync log and retried on later runs.

The country map counts observations with valid ITS sequences using their
iNaturalist country place IDs, not unique DNA sequences or species. Observations
without a recognised country place are reported separately. An observation can
count in more than one country where iNaturalist's country places overlap.
Selecting a country marker zooms to its states or provinces; the list below the
map links to country-filtered observations or observations without a recognised
country. Selecting a regional marker opens observations with both that region
and its country place IDs. Regional counts require both the
country and first-level place IDs on the observation and may also overlap.
Observations without a recognised first-level place are reported in the zoomed
view. Approximate place centres, not observation locations, are displayed.
Country IDs and names use a checked-in snapshot of iNaturalist's country-level
places, including Puerto Rico as its own entry. The snapshot may need updating
if those places change. The sync retrieves and caches iNaturalist place metadata
in batches; missing IDs are reported and
retried on subsequent syncs. Map outlines and most country marker positions use
[Natural Earth](https://www.naturalearthdata.com/), a public-domain dataset.
Regional positions and country zoom bounds use iNaturalist place metadata.
State and province borders use the public-domain Natural Earth 1:10m admin-1
boundary dataset, simplified to suit the map; borders are approximate and may
not match iNaturalist places exactly. To regenerate `state-borders.svg`, download
`ne_10m_admin_1_states_provinces_lines.geojson` from the
[Natural Earth vector repository](https://github.com/nvkelso/natural-earth-vector)
and run `python scripts/build_admin_boundaries.py INPUT.geojson state-borders.svg`.

Sequence Uploaded is the date the ITS observation field was created, not
necessarily when the DNA was sequenced. iNaturalist's bulk API does not expose
that date, so the sync retrieves up to 200 individual observations per run
(maximum 4,800 per UTC day), newest IDs first. Existing records will be
backfilled gradually; dates may initially be unavailable. Stored dates survive
incremental syncs and full reconciliations when the field value is unchanged.

Run the catalog unit tests with:

```text
python -m unittest discover -s tests
node tests/test_catalog_search.js
node tests/test_offline.js
```