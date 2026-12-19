# Show List data synchronization

Notion is the official source of truth for the Show List. The private Notion database is queried by a scheduled GitHub Actions workflow, which publishes a small public JSON snapshot to the GitHub Pages branch. The website checks both the public gh-pages branch (GitHub raw content) and deployed Pages snapshot, uses the newest valid copy, refreshes every 60 seconds while open, and keeps the last known good copy in browser storage if the snapshots are unavailable or older.

## Data flow

1. Add, edit, or archive a title in the private Notion **Show List** database.
2. GitHub Actions runs `.github/workflows/notion-watchlist-sync.yml` every five minutes and queries the Notion data source.
3. The workflow writes only the fields used by the public site to `gh-pages/watchlist.json`. It commits when content changes or a periodic successful-check heartbeat is due.
4. The site fetches both public `watchlist.json` copies without browser caching, compares successful-check and sync timestamps, and never replaces the last-known-good browser cache with an older snapshot. The feed contains matched artwork, with the embedded catalog as a fallback.

The feed contains website-facing title, type, year, status, service, notes, release dates, availability, and provider fields. It does not expose the Notion API token or provide write access. The Notion database itself stays private.

## One-time setup

The Notion data source ID is already configured in the workflow. To allow GitHub Actions to read the private database:

1. In Notion, create an internal integration with **read content** capability only.
2. Share the **Show List** database with that integration using the database's connections menu.
3. In GitHub, open **cman18/show-list → Settings → Secrets and variables → Actions**.
4. Select **New repository secret**. Name it `NOTION_API_TOKEN`, paste the integration secret as its value, and save it. Do not put the secret in source files or chat.
5. Open **Actions → Sync Notion Show List → Run workflow** to perform the first sync.

If the Notion integration is not shared with the database, the workflow will fail with an access error. If the GitHub secret is missing, it will fail before publishing. The existing published snapshot stays in place.

## Updating the list

Use **+ Add title** in the website header to open the private Notion **Add a movie or show** submission form directly in a new tab. Sign in to Notion if prompted, enter a title, and submit. No form editing or preview is needed. The existing form asks only for the title; complete Type and Year in the Notion database so artwork matching can work. The website does not accept Notion credentials or change Notion sharing permissions. You can also add, change, or remove titles directly in the Notion database, or ask ChatGPT to make the change through its connected Notion integration. New rows appear first by their Notion creation timestamp; legacy imported rows retain their original Position ordering. Duplicate title/type/year entries are ignored. Blank statuses are shown as **Want to Watch** on the website.

The workflow is scheduled every five minutes, but GitHub may run it much later, plus Pages processing time. An open page checks for a newly published snapshot once a minute. Click the version badge in the header to reveal the most recent Notion check, **Refresh** (checks both public snapshots and uses the newest), **Force sync** (opens the GitHub Actions workflow page), and **Release history**. In GitHub, an authorized repository user can select **Run workflow**. This trigger is authenticated by GitHub and does not expose any credential on the public site.

## Failure recovery and troubleshooting

- The browser uses the last known good snapshot from local storage when a fetch fails. If none is cached, it falls back to the embedded catalog and labels the status **Saved copy**.
- A failed Notion query or empty database never replaces the published snapshot.
- If the version menu shows **Saved copy**, check the latest run under **GitHub → Actions → Sync Notion Show List**. Common causes are a missing `NOTION_API_TOKEN`, an integration not connected to the database, or missing read-content access.
- The version badge at the top right opens the sync menu, which includes a link to Pages deployment history. Routine Notion edits do not require source commits or manual website builds. The client reads the public branch directly because GitHub does not rebuild branch-based Pages for commits made with its workflow token. Changes to the browser client itself require a Pages release.
- Google Sheets remains an optional backup during the transition. It is no longer read by the website sync.

## Manual synchronization

1. Open the repository's **Actions** tab.
2. Choose **Sync Notion Show List**.
3. Select **Run workflow**, then run it on `main`.
4. Wait for the run to complete and for GitHub Pages to publish. Refresh the website after it finishes.


## Ordering, artwork, and sync health

The published feed now sorts additions by Notion's immutable page creation timestamp, newest first. Rows imported on November 24, 2026 retain their original Position order within that import. The browser keeps the feed's order even when filtering. Editing a title does not move it to the top.

Artwork now travels with the feed. Existing catalog and prior feed artwork are matched by stable record ID and compatible title/type/year, rather than requiring a new website build. A small seed file restores previously deployed posters and provides verified images for the most recent titles. For new eligible titles, the sync can use TMDB's official API by configuring a repository Actions secret named `TMDB_READ_ACCESS_TOKEN` (or `TMDB_API_KEY` / `TMDB_API_TOKEN`). TV shows can also use the public TVmaze API without a key. Matching requires a unique title/type/year match; ambiguous or incomplete entries are flagged for review instead of selecting an arbitrary poster. Set the correct Type and Year in Notion to make them eligible for automatic lookup. Successful results persist in the public feed. Existing source links, watch status, and availability are not modified by artwork lookup.

The job has bounded network timeouts, retries for Notion throttling/server errors, a lookup budget, and automated ordering/artwork tests. The schedule runs at an offset from the hour, although GitHub's hosted cron is best-effort and can be delayed. The version menu shows the timestamp of the last published successful poll (updated at least hourly or when data changes), and warns when it is stale. Use **Force sync** to open the workflow and run it manually. **Refresh** checks the published snapshots only, using the newest valid copy.

When posters cannot be matched or a remote image fails, a placeholder remains. The workflow reports poster coverage in its logs. To resolve an ambiguous legacy record, update its Type/Year or verified TMDB ID in Notion; do not edit the public feed by hand.

## Mobile search

At phone widths (650px and below), the search field remains visible and the three filters start collapsed. Tapping the search field or **Filters** reveals them; tapping **Filters** again hides them without changing any selections. The button counts active filters, and desktop retains the original expanded controls.

The compact mobile layout hides the promotional heading, reduces vertical spacing, and leaves more room for posters. The redundant results-count/sort line, tab counts, and pagination counts are hidden on all screen sizes; newest-first ordering is unchanged. Sync controls and deployment history remain accessible in the version badge menu.
