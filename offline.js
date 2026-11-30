"use strict";

(() => {
  const base = new URL(".", location.href);
  const controlName = "sequenced-fungi-offline-control-v1";
  const cachePrefix = "sequenced-fungi-offline-snapshot-v1-";
  const currentUrl = new URL("__offline__/current", base).href;
  const appFiles = [
    "index.html", "review.html", "taxonomy.html", "sequence-timeline.html",
    "country-map.html", "about.html", "catalog-search.js", "offline.js", "sw.js",
    "site.css", "world-map.svg", "state-borders.svg", "manifest.webmanifest",
    "icon-192.png", "icon-512.png", "apple-touch-icon.png"
  ];
  const dialog = document.getElementById("offlineDialog");
  const status = document.getElementById("offlineStatus");
  const estimate = document.getElementById("offlineEstimate");
  const progress = document.getElementById("offlineProgress");
  const saveCatalog = document.getElementById("saveCatalog");
  const remove = document.getElementById("removeOffline");
  let availableManifest = null;
  let saved = null;
  let hasStoredData = false;
  let busy = false;
  const serviceWorkerReady = "serviceWorker" in navigator && window.isSecureContext
    ? navigator.serviceWorker.register(urlForWorker())
    : Promise.reject(new Error("Service workers require a secure connection."));
  serviceWorkerReady.catch(error => console.error("Could not register the offline service worker.", error));

  function urlForWorker() {
    return new URL("sw.js", base).href;
  }

  const formatBytes = bytes => (bytes / 1000000).toFixed(1) + " MB";
  const urlFor = path => new URL(path, base).href;

  async function currentSnapshot() {
    if (!(await caches.keys()).includes(controlName)) return null;
    const control = await caches.open(controlName);
    const response = await control.match(currentUrl);
    if (!response) return null;
    const result = await response.json();
    if (!result.cacheName?.startsWith(cachePrefix) || !Array.isArray(result.files) ||
        !(await caches.keys()).includes(result.cacheName)) {
      throw new Error("Saved data is incomplete. Remove it and save again.");
    }
    return result;
  }

  function validateManifest(manifest) {
    if (manifest.schema !== 1 || typeof manifest.catalogVersion !== "string" ||
        !Array.isArray(manifest.files) || !manifest.files.length ||
        typeof manifest.searchIndex !== "string" ||
        !/^data\/search-[^/]+\/index\.json\.gz$/.test(manifest.searchIndex) ||
        !Number.isSafeInteger(manifest.detailCount) || manifest.detailCount < 0 ||
        manifest.detailCount > manifest.files.length) {
      throw new Error("The offline file list is invalid.");
    }
    const paths = new Map();
    for (const file of manifest.files) {
      if (typeof file.path !== "string" || !file.path ||
          file.path.startsWith("/") || file.path.includes("\\") ||
          file.path.split("/").some(part => !part || part === "." || part === "..") ||
          !urlFor(file.path).startsWith(base.href) || paths.has(file.path) ||
          !/^[a-f0-9]{64}$/.test(file.sha256) ||
          !Number.isSafeInteger(file.bytes) || file.bytes < 0 ||
          !["app", "data"].includes(file.kind)) {
        throw new Error("The offline file list contains an invalid entry.");
      }
      paths.set(file.path, file.kind);
    }
    const directory = manifest.searchIndex.slice(0, -"index.json.gz".length);
    const requiredData = ["data/manifest.json", manifest.searchIndex,
      ...["sequence-timeline", "country-map", "taxonomy", "autocomplete"].map(name => directory + name + ".json.gz"),
      ...Array.from({ length: 256 }, (_, i) => directory + "hashes/" + i.toString(16).padStart(2, "0") + ".json.gz"),
      ...Array.from({ length: manifest.detailCount }, (_, i) => directory + "details/" + i + ".json.gz")
    ];
    if (appFiles.some(path => paths.get(path) !== "app") ||
        requiredData.some(path => paths.get(path) !== "data")) {
      throw new Error("The offline file list is incomplete.");
    }
    return manifest;
  }

  function showEstimate() {
    const total = availableManifest.files.reduce((sum, file) => sum + file.bytes, 0);
    estimate.textContent = "Full catalog: about " + formatBytes(total) + ".";
  }

  function setBusy(value) {
    busy = value;
    saveCatalog.disabled = value || !availableManifest;
    remove.disabled = value || !hasStoredData;
    document.getElementById("closeOffline").disabled = value;
  }

  async function refreshPanel() {
    status.textContent = "Checking saved data and available files...";
    try {
      if (!("serviceWorker" in navigator) || !("caches" in window) ||
          !navigator.locks || !crypto.subtle) {
        throw new Error("This browser does not support safe offline saving.");
      }
      await serviceWorkerReady;
      await navigator.serviceWorker.ready;
      hasStoredData = (await caches.keys()).some(name => name === controlName || name.startsWith(cachePrefix));
      saved = await currentSnapshot();
      let response;
      try {
        response = await fetch(urlFor("data/offline-manifest.json"), {
          cache: "no-store", headers: { "X-Offline-Update": "1" }
        });
      } catch (error) {
        throw new Error("Connect to the internet to check for updates." +
          (saved ? " Your saved " + (saved.mode === "catalog" ? "catalog" : "app") + " is still available." : ""));
      }
      if (!response.ok) throw new Error("Could not check the offline file list (HTTP " + response.status + ").");
      availableManifest = validateManifest(await response.json());
      showEstimate();
      status.textContent = saved
        ? "Saved: " + (saved.mode === "catalog" ? "full catalog." : "app only. Save the full catalog for offline search.")
        : "Nothing has been saved for offline use on this browser.";
    } catch (error) {
      availableManifest = null;
      estimate.textContent = saved?.mode === "catalog"
        ? "Saved catalog: about " + formatBytes(saved.files.reduce((sum, file) => sum + file.bytes, 0)) + "."
        : "";
      status.textContent = error.message;
      console.error("Could not check offline data.", error);
    } finally {
      setBusy(false);
    }
  }

  async function withLock(action) {
    return navigator.locks.request("sequenced-fungi-offline-update", { ifAvailable: true }, lock => {
      if (!lock) throw new Error("Another tab is saving or removing offline data.");
      return action();
    });
  }

  async function fetchFile(file) {
    let response;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await fetch(urlFor(file.path), {
          cache: "no-store", headers: { "X-Offline-Update": "1" }
        });
        if (response.ok || (response.status !== 429 && response.status < 500) || attempt === 2) break;
      } catch (error) {
        if (attempt === 2) throw error;
      }
      const retryAfter = response && Number(response.headers.get("Retry-After"));
      await new Promise(resolve => setTimeout(resolve, retryAfter > 0
        ? Math.min(retryAfter * 1000, 30000) : 1000 * (attempt + 1)));
    }
    if (!response.ok) throw new Error("Could not download " + file.path + " (HTTP " + response.status + ").");
    const bytes = await response.arrayBuffer();
    if (!await matchesFile(bytes, file)) {
      throw new Error("Downloaded data changed or was corrupted. Please retry the update.");
    }
    const headers = new Headers();
    const type = response.headers.get("Content-Type");
    if (type) headers.set("Content-Type", type);
    return new Response(bytes, { headers });
  }

  async function matchesFile(bytes, file) {
    if (bytes.byteLength !== file.bytes) return false;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map(byte => byte.toString(16).padStart(2, "0")).join("");
    return digest === file.sha256;
  }

  async function save() {
    if (busy || !availableManifest) return;
    setBusy(true);
    progress.hidden = false;
    progress.value = 0;
    let stagingName = null;
    let committed = false;
    try {
      if (navigator.storage?.persist) await navigator.storage.persist();
      await withLock(async () => {
        saved = await currentSnapshot();
        const files = availableManifest.files;
        const oldCache = saved ? await caches.open(saved.cacheName) : null;
        const oldByHash = new Map((saved?.files || []).map(file => [file.sha256, file.path]));
        const nonce = new Uint8Array(16);
        crypto.getRandomValues(nonce);
        stagingName = cachePrefix + [...nonce].map(byte => byte.toString(16).padStart(2, "0")).join("");
        const staging = await caches.open(stagingName);
        let completed = 0;
        let next = 0;
        let failure = null;
        progress.max = files.length;
        async function worker() {
          while (!failure && next < files.length) {
            const file = files[next++];
            try {
              const oldPath = oldByHash.get(file.sha256);
              let response = oldPath && oldCache ? await oldCache.match(urlFor(oldPath)) : null;
              if (response && !await matchesFile(await response.clone().arrayBuffer(), file)) {
                console.warn("Saved file is corrupt; downloading it again:", oldPath);
                response = null;
              }
              if (!response) response = await fetchFile(file);
              await staging.put(urlFor(file.path), response);
              progress.value = ++completed;
              status.textContent = "Saving " + completed.toLocaleString() + " of " +
                files.length.toLocaleString() + " files...";
            } catch (error) {
              failure = error;
            }
          }
        }
        await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
        if (failure) throw failure;
        const snapshot = {
          cacheName: stagingName, mode: "catalog", files,
          catalogVersion: availableManifest.catalogVersion,
          savedAt: new Date().toISOString()
        };
        const control = await caches.open(controlName);
        await control.put(currentUrl, new Response(JSON.stringify(snapshot), {
          headers: { "Content-Type": "application/json" }
        }));
        committed = true;
        const previous = saved;
        saved = snapshot;
        hasStoredData = true;
        if (previous && previous.cacheName !== stagingName) {
          try {
            await caches.delete(previous.cacheName);
          } catch (error) {
            console.error("Could not remove the previous offline snapshot.", error);
            throw new Error("The new data was saved, but the previous copy could not be removed: " + error.message);
          }
        }
      });
      showEstimate();
      status.textContent = "Saved successfully. Reload the app to use the saved version offline; " +
        "return here when you want to update it.";
    } catch (error) {
      if (stagingName && !committed) {
        try {
          await caches.delete(stagingName);
        } catch (cleanupError) {
          console.error("Could not remove the incomplete offline snapshot.", cleanupError);
          hasStoredData = true;
          error = new Error(error.message + " The incomplete download could not be removed.");
        }
      }
      status.textContent = (committed ? "" : "Could not save offline data: ") + error.message;
      console.error("Offline save failed.", error);
    } finally {
      progress.hidden = true;
      setBusy(false);
    }
  }

  async function removeSaved() {
    if (busy || !hasStoredData) return;
    setBusy(true);
    try {
      await withLock(async () => {
        const names = await caches.keys();
        for (const name of names.filter(name => name === controlName || name.startsWith(cachePrefix))) {
          await caches.delete(name);
        }
        saved = null;
        hasStoredData = false;
      });
      if (availableManifest) showEstimate();
      status.textContent = "Saved offline data removed from this browser.";
    } catch (error) {
      status.textContent = "Could not remove offline data: " + error.message;
      console.error("Offline removal failed.", error);
    } finally {
      setBusy(false);
    }
  }

  document.getElementById("openOffline").addEventListener("click", () => {
    if (window.matchMedia("(min-width: 801px)").matches) {
      document.getElementById("offlineMenu").open = false;
    } else {
      document.getElementById("navMenu").open = false;
    }
    dialog.showModal();
    setBusy(true);
    refreshPanel();
  });
  document.getElementById("closeOffline").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  saveCatalog.addEventListener("click", save);
  remove.addEventListener("click", removeSaved);

})();
