import { setTimeout as delay } from "node:timers/promises";

const normalized = value => String(value ?? "").normalize("NFKC").trim().toLowerCase();
export const identityKey = item => [item.title, item.type, item.year].map(normalized).join("|");
export const recordId = id => String(id || "").replace(/^notion:/, "");
const yearOf = date => String(date || "").slice(0, 4);
const httpsImage = value => typeof value === "string" && /^https:\/\//i.test(value);
const tmdbImage = path => /^\/[\w.-]+\.(jpg|jpeg|png|webp)$/i.test(path || "") ? "https://image.tmdb.org/t/p/w500" + path : null;

export function compatible(entry, candidate) {
  return normalized(entry.title) === normalized(candidate.title) &&
    (!entry.type || !candidate.type || normalized(entry.type) === normalized(candidate.type)) &&
    (!entry.year || !candidate.year || normalized(entry.year) === normalized(candidate.year));
}

// Imported records were created together on Nov 24; their Position records the
// original order. Every later addition is sorted by actual Notion creation time.
export function sortEntries(entries) {
  const imported = e => String(e.createdAt || e.addedAt || "").startsWith("2026-11-24") && Number.isFinite(e.position);
  return [...entries].sort((a,b) => {
    if (imported(a) && imported(b)) return a.position - b.position || String(a.id).localeCompare(String(b.id));
    const timestamp = e => imported(e) ? Date.parse("2026-11-24T03:51:04Z") : Date.parse(e.createdAt || e.addedAt) || 0;
    const delta = timestamp(b) - timestamp(a);
    return delta || (a.position ?? Infinity) - (b.position ?? Infinity) || String(a.id).localeCompare(String(b.id));
  });
}

export function buildArtIndex(catalog, previous, seeds) {
  const byId = new Map(), byName = new Map();
  for (const candidate of [...catalog, ...seeds, ...previous]) {
    if (!httpsImage(candidate.poster)) continue;
    if (candidate.id) byId.set(recordId(candidate.id), candidate);
    const k = identityKey(candidate);
    if (candidate.type && candidate.year) byName.set(k, candidate);
  }
  return {byId, byName};
}

function artworkFields(candidate) {
  return {poster: candidate.poster, posterSource: candidate.posterSource || "TMDB",
    posterSourceUrl: candidate.posterSourceUrl || "https://www.themoviedb.org/",
    posterStatus: candidate.posterStatus || "available",
    ...(candidate.overview ? {overview: candidate.overview} : {}),
    ...(Array.isArray(candidate.genres) && candidate.genres.length ? {genres:candidate.genres} : {})};
}

export function cachedArtwork(entry, index) {
  const byId = index.byId.get(recordId(entry.id));
  if (byId && compatible(entry, byId)) return artworkFields(byId);
  const byName = index.byName.get(identityKey(entry));
  return byName && compatible(entry, byName) ? artworkFields(byName) : null;
}

async function jsonRequest(url, headers, fetchImpl) {
  const response = await fetchImpl(url, {headers,signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error("Metadata service returned HTTP " + response.status);
  return response.json();
}

export async function findArtwork(entry, options = {}) {
  const {fetchImpl = fetch, tmdbToken = "", tmdbKey = ""} = options;
  if (!["Movie", "Series"].includes(entry.type) || (!entry.year && !entry.tmdbId)) return null;
  const type = entry.type === "Movie" ? "movie" : "tv";
  const exact = (candidateTitle, date) => normalized(candidateTitle) === normalized(entry.title) && (!entry.year || yearOf(date) === String(entry.year));
  if (tmdbToken || tmdbKey) {
    try {
      const headers = tmdbToken ? {Authorization: "Bearer " + tmdbToken} : {};
      const url = new URL("https://api.themoviedb.org/3/" + (/^\d+$/.test(entry.tmdbId || "") ? type + "/" + entry.tmdbId : "search/" + type));
      url.searchParams.set("language","en-US");
      if (!tmdbToken) url.searchParams.set("api_key",tmdbKey);
      if (url.pathname.includes("/search/")) {
        url.searchParams.set("query", entry.title);
        url.searchParams.set(type === "movie" ? "year" : "first_air_date_year", String(entry.year));
      }
      const data = await jsonRequest(url,headers,fetchImpl);
      const matches = (Array.isArray(data.results) ? data.results : [data]).filter(item =>
        exact(type === "movie" ? item.title : item.name,type === "movie" ? item.release_date : item.first_air_date));
      if (matches.length === 1 && tmdbImage(matches[0].poster_path)) {
        const match = matches[0];
        return artworkFields({poster:tmdbImage(match.poster_path),posterSource:"TMDB",posterSourceUrl:"https://www.themoviedb.org/" + type + "/" + match.id,overview:match.overview,genres:match.genres?.map(g=>g.name)});
      }
    } catch { /* continue to the public TV fallback; do not expose credentials */ }
  }
  if (entry.type === "Series" && entry.year) {
    try {
      const url = new URL("https://api.tvmaze.com/search/shows");
      url.searchParams.set("q",entry.title);
      const data = await jsonRequest(url,{},fetchImpl);
      const matches = data.map(result=>result.show).filter(show=>exact(show.name,show.premiered));
      if (matches.length === 1 && httpsImage(matches[0].image?.original || matches[0].image?.medium)) {
        const show = matches[0];
        return artworkFields({poster:show.image.original || show.image.medium,posterSource:"TVmaze",posterSourceUrl:show.url,genres:show.genres});
      }
    } catch { /* keep the review placeholder, retry periodically */ }
  }
  return null;
}

export async function enrichEntries(entries, {catalog=[],previous=[],seeds=[],tmdbToken="",tmdbKey="",fetchImpl=fetch,maxLookups=12,pauseMs=250}={}) {
  const index = buildArtIndex(catalog,previous,seeds);
  let lookups=0;
  const result=[];
  for (const entry of entries) {
    let art = cachedArtwork(entry,index);
    if (!art && lookups < maxLookups && (entry.type === "Series" && entry.year || (tmdbToken || tmdbKey) && ["Movie","Series"].includes(entry.type) && (entry.year || entry.tmdbId))) {
      lookups++;
      art = await findArtwork(entry,{tmdbToken,tmdbKey,fetchImpl});
      if (pauseMs) await delay(pauseMs);
    }
    result.push({...entry, ...(art || {poster:null,posterStatus:"needs_review"})});
  }
  return result;
}
