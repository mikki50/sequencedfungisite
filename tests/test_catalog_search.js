"use strict";

async function runCatalogSearchTests(Search) {
  const data = {
    schema: 1, detailSize: 128, groupCounts: [4],
    rows: [
      [1, 0, 0, 0, 0, 0, "", "", "", 0, 1],
      [2, 0, 1, 0, 0, 0, "", "", "", 0, 1],
      [3, 0, 2, 0, 0, 0, "", "", "", 0, 1],
      [4, 0, 3, 0, 0, 0, "", "", "", 0, 1]
    ],
    taxa: [[1, "Example", [], null]], places: [[1, 10], [10], [2, 10], []],
    locations: [""], users: [[1, "observer"]], projects: [[]]
  };
  const index = new Search(data, "https://example.org/");
  index.getDetails = async () => [];
  const options = {
    globalGroup: null, sequence: "", ids: [], taxon: "", taxonId: null,
    placeId: null, countryPlaceId: null, countryIds: null, location: "",
    observer: "", observerId: null, project: "", projectId: null, after: "",
    before: "", threshold: 0, review: "", sort: "name", page: 1, perPage: 0
  };
  const cases = [
    [{ placeId: 10, countryPlaceId: 1 }, 1],
    [{ countryIds: new Set([1, 2]) }, 2],
    [{ placeId: 10 }, 3],
    [{ placeId: 1 }, 1]
  ];
  for (const [filters, expected] of cases) {
    const result = await index.search({ ...options, ...filters });
    if (result.count !== expected) {
      throw new Error(`Expected ${expected} matching observations; got ${result.count}.`);
    }
  }
  index.autocompleteUrl = "https://example.org/autocomplete.json.gz";
  const originalGetGzip = Search.getGzip;
  let requests = 0;
  Search.getGzip = async () => {
    requests++;
    return {
      schema: 1,
      taxa: [{ id: 2, name: "Amanita", rank: "genus" }],
      countries: [{ id: 1, display_name: "India" }, { id: 2, display_name: "Australia" }],
      places: [
        { id: 2, display_name: "Australia" },
        { id: 3, display_name: "Victoria, Australia" },
        ...Array.from({ length: 10 }, (_, n) => ({
          id: n + 10, display_name: `India district ${n}`
        }))
      ],
      projects: [{ id: 4, title: "Fungi project" }]
    };
  };
  try {
    for (const [kind, query, expected] of [
      ["taxa", "MAN", 2], ["places", "victoria", 3],
      ["users", "SERVER", 1], ["projects", "fungi", 4]
    ]) {
      const suggestions = await index.suggest(kind, query);
      if (suggestions.length !== 1 || suggestions[0].id !== expected) {
        throw new Error(`Unexpected ${kind} suggestions for ${query}.`);
      }
    }
    if (requests !== 1) throw new Error("Autocomplete data should be loaded once.");
    if ((await index.suggest("projects", "nonexistent")).length) {
      throw new Error("Unexpected unmatched project suggestion.");
    }
    const countries = await index.suggest("places", "ind");
    if (countries[0].id !== 1 || countries.length !== 8) {
      throw new Error("Country suggestions must appear before matching local places.");
    }
    const australia = await index.suggest("places", "australia");
    if (australia[0].id !== 2 || australia.filter(item => item.id === 2).length !== 1) {
      throw new Error("Country suggestions must not duplicate place entries.");
    }
    const placeId = await index.countryForName("INDIA");
    const result = await index.search({ ...options, location: "india", placeId });
    if (result.count !== 1) {
      throw new Error("Typing an exact country should filter by its place ID, not location text.");
    }
    if (await index.countryForName("Victoria") !== null) {
      throw new Error("Non-country locations must keep text matching.");
    }
  } finally {
    Search.getGzip = originalGetGzip;
  }
}

if (typeof module !== "undefined" && require.main === module) {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const source = fs.readFileSync(path.join(__dirname, "..", "catalog-search.js"), "utf8");
  const Search = vm.runInThisContext(source + "\nCatalogSearch;");
  runCatalogSearchTests(Search).then(
    () => console.log("Catalog search tests passed."),
    error => { console.error(error); process.exitCode = 1; }
  );
}
