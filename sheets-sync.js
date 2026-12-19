(() => {
  "use strict";

  const CACHE_KEY = "showlist.lastKnownGood.v3";
  // GitHub Pages does not rebuild when the Actions GITHUB_TOKEN pushes its branch.
  // Either public copy can be temporarily stale; use the newest valid snapshot.
  const FEED_URL = "https://raw.githubusercontent.com/cman18/show-list/gh-pages/watchlist.json";
  const PAGES_FEED_URL = new URL("/show-list/watchlist.json", window.location.origin);
  const FORCE_SYNC_URL = "https://github.com/cman18/show-list/actions/workflows/notion-watchlist-sync.yml";
  // Existing private Notion Quick add view; authentication and permissions stay in Notion.
  const NOTION_ADD_URL = "https://app.notion.com/p/42262c75e5b2812e95b8e6c688125734?v=42262c75e5b2818e816c000cff30ac47";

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

  function compareFreshness(a, b) {
    const time = value => Date.parse(value || "") || 0;
    return time(a.lastCheckedAt || a.syncedAt) - time(b.lastCheckedAt || b.syncedAt)
      || time(a.syncedAt) - time(b.syncedAt);
  }

  async function syncNow() {
    try {
      const results = await Promise.allSettled([loadFeed(FEED_URL), loadFeed(PAGES_FEED_URL)]);
      const available = results.filter(result => result.status === "fulfilled").map(result => result.value);
      if (!available.length) throw new Error("No valid Notion snapshot.");
      const payload = available.reduce((newest, candidate) =>
        compareFreshness(candidate, newest) > 0 ? candidate : newest);
      const cached = cachedState();
      if (cached && compareFreshness(cached, payload) > 0) {
        throw new Error("Published snapshots are older than the saved copy.");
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

  function mountMobileFilters() {
    const filters = document.querySelector(".filters");
    const search = filters?.querySelector(".search");
    const input = search?.querySelector("input");
    const selectors = filters ? [...filters.querySelectorAll(".filter-select")] : [];
    if (!input || !selectors.length) return;

    let toggle = filters.querySelector(".mobile-filter-toggle");
    if (!toggle) {
      toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mobile-filter-toggle";
      const ids = selectors.map((selector, index) => {
        if (!selector.id) selector.id = "mobile-filter-option-" + index;
        return selector.id;
      });
      toggle.setAttribute("aria-controls", ids.join(" "));
      const setExpanded = expanded => {
        filters.dataset.filtersExpanded = String(expanded);
        toggle.setAttribute("aria-expanded", String(expanded));
      };
      setExpanded(false);
      toggle.addEventListener("click", () => setExpanded(filters.dataset.filtersExpanded !== "true"));
      const openOnMobile = () => {
        if (window.matchMedia("(max-width: 650px)").matches) setExpanded(true);
      };
      input.addEventListener("focus", openOnMobile);
      input.addEventListener("click", openOnMobile);
      filters.addEventListener("keydown", event => {
        if (event.key === "Escape" && filters.dataset.filtersExpanded === "true" &&
            window.matchMedia("(max-width: 650px)").matches &&
            !selectors.some(selector => selector.getAttribute("aria-expanded") === "true")) {
          event.preventDefault();
          setExpanded(false);
          toggle.focus();
        }
      });
      search.after(toggle);
    }
    // Selections remain active even when hidden. Make that visible to the user.
    const defaults = ["Movies & shows", "All services", "Any availability"];
    const active = selectors.filter((selector, index) => selector.textContent.trim() !== defaults[index]).length;
    const label = active ? "Filters (" + active + ")" : "Filters";
    if (toggle.textContent !== label) toggle.textContent = label;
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
        #notion-add-title {
          display:inline-flex; align-items:center; justify-content:center;
          margin-left:auto; padding:8px 14px; border:1px solid #c4ed9e;
          border-radius:8px; background:#c4ed9e; color:#18241a;
          font:inherit; font-size:13px; font-weight:700; line-height:1.25;
          text-decoration:none; white-space:nowrap;
        }
        #notion-add-title:hover { background:#d6f5bb; }
        #notion-add-title:focus-visible { outline:2px solid #fff; outline-offset:3px; }
        .topbar:has(#notion-add-title) .version-tracker { margin-left:0; }
        .mobile-filter-toggle { display:none; }
        @media (max-width:650px) {
          #notion-add-title { padding:7px 9px; font-size:12px; }
          .topbar:has(#notion-add-title) { flex-wrap:wrap; height:auto; min-height:68px; padding-block:10px; gap:8px 12px; }
          .filters:has(.mobile-filter-toggle) { gap:8px; }
          .filters:has(.mobile-filter-toggle) > .search { flex:1 1 0; min-width:0; padding:0 10px; gap:8px; }
          .filters:has(.mobile-filter-toggle) > .search svg { flex-shrink:0; }
          .mobile-filter-toggle {
            display:inline-flex; align-items:center; justify-content:center; gap:5px;
            min-height:46px; flex:0 0 auto; padding:0 11px;
            background:#1a2023; border:1px solid #3b4447; border-radius:7px;
            color:#d9dfdd; font:inherit; font-size:13px; white-space:nowrap; cursor:pointer;
          }
          .mobile-filter-toggle::after { content:""; width:6px; height:6px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; transform:rotate(45deg) translateY(-2px); }
          .mobile-filter-toggle[aria-expanded="true"]::after { transform:rotate(225deg) translateY(-2px); }
          .mobile-filter-toggle[aria-expanded="true"] { border-color:#c4ed9e; color:#c4ed9e; }
          .mobile-filter-toggle:focus-visible { outline:2px solid #c4ed9e; outline-offset:2px; }
          .filters[data-filters-expanded="false"] > .filter-select { display:none !important; }
        }
      `;
      document.head.appendChild(style);
    }

    mountMobileFilters();

    const header = document.querySelector(".topbar");
    if (header && !header.querySelector("#notion-add-title")) {
      const add = document.createElement("a");
      add.id = "notion-add-title";
      add.href = NOTION_ADD_URL;
      add.target = "_blank";
      add.rel = "noopener noreferrer";
      add.title = "Open your private Notion Quick add view (Notion sign-in required)";
      add.setAttribute("aria-label", "Add title in Notion (opens in a new tab)");
      add.textContent = "+ Add title";
      const version = header.querySelector("#version-tracker");
      header.insertBefore(add, version);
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
