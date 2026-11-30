"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const handlers = {};
const scope = "https://example.test/site/";
const saved = new Map([
  [scope + "index.html", new Response("saved page")],
  [scope + "catalog-search.js", new Response("saved script")]
]);
const control = new Map([
  [scope + "__offline__/current", new Response(JSON.stringify({ cacheName: "snapshot" }))]
]);
const caches = {
  async keys() { return ["sequenced-fungi-offline-control-v1", "snapshot"]; },
  async open(name) {
    const entries = name === "snapshot" ? saved : control;
    return {
      async match(request, options) {
        const url = new URL(request instanceof URL ? request.href :
          typeof request === "string" ? request : request.url);
        if (options?.ignoreSearch) url.search = "";
        return entries.get(url.href)?.clone();
      }
    };
  }
};
let network;
const self = {
  registration: { scope },
  location: new URL(scope),
  caches,
  addEventListener(name, callback) { handlers[name] = callback; }
};
vm.runInNewContext(fs.readFileSync("sw.js", "utf8"), {
  self, caches, URL, Response, fetch: request => network(request)
});

async function dispatch(request) {
  let result;
  handlers.fetch({ request, respondWith(promise) { result = promise; } });
  return result;
}

(async () => {
  network = async () => { throw new Error("offline"); };
  const offlineScript = await dispatch(new Request(scope + "catalog-search.js?v=2"));
  assert.equal(await offlineScript.text(), "saved script");
  const rootRequest = { method: "GET", url: scope, mode: "navigate", headers: new Headers() };
  assert.equal(await (await dispatch(rootRequest)).text(), "saved page");
  assert.equal((await dispatch(new Request(scope + "missing"))).status, 503);

  network = async () => new Response("online");
  assert.equal(await (await dispatch(new Request(scope + "index.html"))).text(), "online");
  network = async () => new Response("missing", { status: 404 });
  assert.equal(await (await dispatch(new Request(scope + "index.html"))).text(), "saved page");
  assert.equal(await dispatch(new Request(scope + "index.html", {
    headers: { "X-Offline-Update": "1" }
  })), undefined);
  console.log("Offline service worker tests passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
