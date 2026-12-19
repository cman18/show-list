(() => {
  "use strict";

  const CACHE_KEY = "showlist.lastKnownGood.v3";
  // GitHub Pages does not rebuild when the Actions GITHUB_TOKEN pushes its branch.
  // The public branch is authoritative; the deployed Pages copy is an offline fallback.
  const FEED_URL = "https://raw.githubusercontent.com/cman18/show-list/gh-pages/watchlist.json";
  const PAGES_FEED_URL = new URL("/show-list/watchlist.json", window.location.origin);
  const FORCE_SYNC_URL = "https://github.com/cman18/show-list/actions/workflows/notion-watchlist-sync.yml";

  function getSnapshot() {
    return Array.isArray(window.__showlistInitial) ? window.__showlistInitial : [];
  }

  function cachedState() {
    try {
      const value = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (Array.isArray(value)) return { titles: value, syncedAt: "" };
      if (value && Array.isArray(value.titles)) return value;
    } catch {
      // Ignore malformed browser storage and use the embedded catalog.
    }
    return null;
  }

  const canonicalId = id => String(id || "").replace(/^notion:/, "");

  function stableKey(title) {
    return [title.title, title.type, title.year]
      .map(value => String(value || "").trim().toLowerCase())
      .join("|");
  }

  function normalizeTitles(titles) {
    const snapshot = getSnapshot();
    const byId = new Map(snapshot.map(title => [canonicalId(title.id), title]));
    const byName = new Map(snapshot.map(title => [stableKey(title), title]));
    const seen = new Set();

    return titles
      .filter(item => item && typeof item.title === "string" && item.title.trim())
      .map(item => {
        const id = String(item.id || "legacy:" + stableKey(item));
        const old = byId.get(canonicalId(id));
        const compatible = old && String(old.title).trim().toLowerCase() === item.title.trim().toLowerCase() && (!item.type || !old.type || item.type === old.type) && (!item.year || !old.year || String(item.year) === String(old.year));
        const existing = (compatible ? old : null) || byName.get(stableKey(item)) || {};
        const merged = {
          ...existing,
          ...item,
          id,
          title: item.title.trim(),
          poster: Object.hasOwn(item, "poster") ? item.poster : (existing.poster || null),
          overview: item.overview || existing.overview || "",
          genres: Array.isArray(item.genres) && item.genres.length
            ? item.genres
            : (existing.genres || []),
          providers: Array.isArray(item.providers)
            ? item.providers
            : (existing.providers || []),
        };
        const key = merged.id || stableKey(merged);
        if (seen.has(key)) return null;
        seen.add(key);
        return merged;
      })
      .filter(Boolean);
  }

  function formatTime(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function announce(status, isLive) {
    window.__showlistSyncStatus = { text: status, live: isLive };
    const statusEl = document.getElementById("notion-sync-status");
    if (statusEl) {
      statusEl.textContent = status;
      statusEl.dataset.live = isLive ? "true" : "false";
    }
  }

  async function loadFeed(base) {
    const url = new URL(base);
    url.searchParams.set("_", String(Date.now()));
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Snapshot fetch failed.");
    const payload = await response.json();
    if (!payload || payload.ok !== true || !Array.isArray(payload.titles) || !payload.titles.length) throw new Error("Invalid or empty Notion snapshot.");
    return payload;
  }

  async function syncNow() {
    try {
      let payload;
      try { payload = await loadFeed(FEED_URL); }
      catch {
        payload = await loadFeed(PAGES_FEED_URL);
        const cached = cachedState();
        if (cached && Date.parse(cached.lastCheckedAt || cached.syncedAt || "") > Date.parse(payload.lastCheckedAt || payload.syncedAt || "")) {
          throw new Error("Deployed snapshot is older than saved branch data.");
        }
      }

      const titles = normalizeTitles(payload.titles);
      const state = { titles, syncedAt: payload.syncedAt || "", lastCheckedAt: payload.lastCheckedAt || "" };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(state)); } catch { /* storage may be blocked */ }
      const lastCheck = state.lastCheckedAt || state.syncedAt;
      const formatted = formatTime(lastCheck);
      const fresh = Date.now() - new Date(lastCheck).getTime() < 2 * 60 * 60 * 1000;
      announce(formatted ? (fresh ? "Notion checked · " : "Notion sync delayed · ") + formatted : "Notion snapshot loaded", fresh);
      return titles;
    } catch {
      const lastGood = cachedState();
      const titles = lastGood?.titles || getSnapshot();
      const formatted = formatTime(lastGood?.lastCheckedAt || lastGood?.syncedAt);
      announce(
        formatted ? "Saved copy · last sync " + formatted : "Saved copy · sync unavailable",
        false,
      );
      return titles;
    }
  }

  function forceSync() {
    return syncNow().then(titles => {
      if (Array.isArray(titles) && typeof window.__showlistApply === "function") {
        window.__showlistApply(titles);
      }
      return titles;
    });
  }

  function styleAndMountControls() {
    if (!document.getElementById("notion-sync-style")) {
      const style = document.createElement("style");
      style.id = "notion-sync-style";
      style.textContent = `
        .poster-button[data-poster-unavailable="true"]::after { content:"Poster unavailable"; position:absolute; inset:0; display:grid; place-items:center; color:#a9b3b5; font-size:13px; background:#1c2421; pointer-events:none; }
        .notion-sync-controls { display:inline-flex; align-items:center; gap:10px; flex-wrap:wrap; }
        #notion-sync-status[data-live="true"] { color:#c4ed9e; }
        #notion-sync-status[data-live="false"] { color:#a9b3b5; }
        #notion-sync-refresh, #notion-sync-force {
          border:0; background:transparent; color:#d9dfdd; cursor:pointer;
          font:inherit; text-decoration:underline; text-underline-offset:3px; padding:0;
        }
        #notion-sync-refresh:hover, #notion-sync-force:hover { color:#c4ed9e; }
        #notion-sync-refresh:disabled { opacity:.6; cursor:wait; }
      `;
      document.head.appendChild(style);
    }

    const main = document.querySelector("main");
    if (main && !document.getElementById("poster-credits")) {
      const credits = document.createElement("p");
      credits.id = "poster-credits";
      credits.className = "fine-print";
      credits.innerHTML = 'Additional TV artwork and metadata: <a href="https://www.tvmaze.com/" target="_blank" rel="noopener">TVmaze</a>.';
      main.appendChild(credits);
    }
    const results = document.querySelector(".results-line");
    const oldIndicator = results && results.querySelector(".refresh-list");
    if (!results || !oldIndicator || oldIndicator.classList.contains("notion-sync-controls")) return;

    const controls = document.createElement("span");
    controls.className = "refresh-list notion-sync-controls";
    controls.innerHTML =
      '<span id="notion-sync-status" role="status" aria-live="polite">Saved copy</span>' +
      '<button id="notion-sync-refresh" type="button">Refresh</button>' +
      '<a id="notion-sync-force" href="' + FORCE_SYNC_URL + '" target="_blank" rel="noopener noreferrer">Force sync</a>';

    oldIndicator.replaceWith(controls);
    document.getElementById("notion-sync-refresh").addEventListener("click", event => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Refreshing…";
      forceSync().finally(() => {
        button.disabled = false;
        button.textContent = "Refresh";
      });
    });
    if (window.__showlistSyncStatus) {
      announce(window.__showlistSyncStatus.text, window.__showlistSyncStatus.live);
    }
  }

  // An unavailable image must never leave a broken-image icon on a card.
  document.addEventListener("error", event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.closest(".poster-button, .detail-top")) return;
    img.style.visibility = "hidden";
    if (img.closest(".poster-button")) {
      const button = img.closest(".poster-button");
      button.dataset.posterUnavailable = "true";
    }
  }, true);

  document.addEventListener("load", event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.closest(".poster-button, .detail-top")) return;
    img.style.visibility = "";
    const button = img.closest(".poster-button");
    if (button) delete button.dataset.posterUnavailable;
  }, true);

  window.__showlistSync = syncNow;
  window.__showlistForceSync = forceSync;
  const observer = new MutationObserver(styleAndMountControls);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  styleAndMountControls();

  if (document.readyState === "complete") forceSync();
  else window.addEventListener("load", forceSync, { once: true });

  window.setInterval(() => {
    forceSync();
  }, 60000);
})();
