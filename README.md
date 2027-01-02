# WordPress Community Events Dashboard

Explore Meetup activity, GatherPress groups, WordCamps, and application totals. Choose a metric to see its trend or open a group activity band to see the groups behind it.

The overview uses Meetup records for group and membership trends. The Groups directory includes GatherPress alongside Meetup. Groups migrating between platforms may appear twice. The organizer report excludes groups without public organizer data. The quiet report requires a known last event more than 183 days ago and excludes incomplete recurring histories.

> 🌐 **Published publicly** via GitHub Pages at **https://wordpress.github.io/wp-events-dashboard/**. The dashboard data in this repo has been cleared for public release. Note that live API credentials (`api/meetup_secrets.json`, `api/wccentral_secrets.json`) remain git-ignored and must never be committed.

---

## Ask your AI agent instead

The [`skill/`](skill/) folder holds a skill that lets any AI agent answer questions from this data, like which groups met in person lately or which communities held WordCamps in a given range. Start with [`skill/README.md`](skill/README.md).

## How it stays up to date

A GitHub Action (`.github/workflows/refresh.yml`) runs **every night at 03:13 UTC**, and can also be run by hand from the Actions tab. It:

1. Pulls the Meetup network (`api/pull_meetup.py`).
2. Pulls the WordCamp application **counts** per stage from Central (`api/pull_pipeline.py --funnel`).
3. Reads Central's public **WordCamp Status report** for this year's monthly flow (`api/pull_status_report.py`). No credential needed.
4. Merges everything into `dashboard_data.json` (`assemble.py`), including a live read of Central's public events feed.
5. Pulls public GatherPress groups, including past events. A failed or partial pull keeps the last complete GatherPress snapshot and date.
6. Generates `dashboard-report.json` with `node _dashboard/report.mjs` and updates the standalone legacy files. The main page reads that report and `history.json` at load and rechecks every 30 minutes while visible. It does not download individual application records.

Credentials live only in the repo's **Settings → Secrets and variables → Actions**. Each pull step is skipped if its secret is missing, and the dashboard keeps the last data.

**What still needs a person:** the previous dashboard’s event-by-event pipeline list. The nightly job's Application Password can count applications in each stage but can't read them, so that list comes from a manual pull in a logged-in Central session (step 5 below). The monthly momentum chart used to come from the same pull; it now updates nightly from the public status report. Until someone runs it, `assemble.py` carries the last pull forward. The page footer shows the date of each source, and marks the pipeline detail "(manual)" when it's older than the counts.

The bench-renewal numbers on the Events & WordCamps tab come from Central's Counts report, which no script reads yet, so they stay at their last manual value.

---

## Upcoming community events

On Overview, select **Groups with events**, **Active, no event listed**, or **Possible returns** to see matching groups. Select an event title for details and RSVPs. Format totals count dates, including recurring occurrences. The directory lists each group once per platform and expands to show additional dates. Groups in transition may appear on both platforms.

A possible return requires a past meeting more than 90 days ago and an upcoming event. Incomplete recurring histories are excluded. A booking alone never changes the reactivation scoreboard.

The nightly pull writes Meetup schedules to the temporary, ignored `meetup_schedule.json`. GatherPress schedules come from public event and occurrence lists. In `dashboard-report.json`, each group with a verified schedule has `next` (local date or empty string) and `schedule` (dates, Unix start times in seconds, formats, titles, and public event links). An empty array means no events were listed. An absent array means coverage is unknown. Reports ignore starts that have passed and schedules older than the previous UTC day.

### After the Meetup transition

Leave the Actions variable `GROUP_SOURCE` unset while both platforms are in use. Once the directory has migrated, set it to `gatherpress` and run Refresh dashboard. This skips Meetup authentication, freezes the legacy Meetup data and HTML, and switches the current directory and activity counts to GatherPress. The public feed lacks member counts, organizer lists, map coordinates, and complete recurring history, so the dashboard hides reports that require them. Unset the variable to resume both feeds. A failed pull never changes the configured mode.

## Reactivation scoreboard

Both dashboards use the same rolling 90-day report, ending on the Meetup report date. Select **Reactivated** or **Newly quiet** on Overview to see the groups and dates. The chart’s 30/90-day control only changes the chart.

- **Reactivated** means a Meetup group met during the window after more than 90 days between consecutive events. It only counts once, even if it met again. We compare the last meeting date and total past event count on consecutive pulls. If the count rose by more than one, the past-events feed must account for all intervening dates. Unverified gaps and first events are excluded.
- **Newly quiet** means the group last met 91 to 180 days ago. It crossed the 90-day threshold during the window and has not met since.
- Only current Meetup groups are included. Missing history can undercount returns. GatherPress does not expose full recurring histories. The difference between the two counts is not the overall change in active groups. The legacy field `membersBack` adds current group memberships, not people who attended.

The pull saves only the previous and returning meeting dates for each verified return in `data.js`. The nightly job uses that file from the previous run. The initial backfill used `python3 api/backfill_returns.py` in a full checkout to replay dated snapshots with the same rules. The old July baseline is no longer used.

## Setup

### 0. Just want to look at it?

Open [the current dashboard](https://wordpress.github.io/wp-events-dashboard/). The [reactivation scoreboard](https://wordpress.github.io/wp-events-dashboard/#/pulse) links to the matching groups. The previous dashboard is also available as a self-contained file:

```
open events-dashboard.html
```

It opens in any browser, works offline, and already contains a data snapshot. The nightly job keeps the published copy fresh, so everything below is only for **running a refresh yourself**: testing a change locally, or doing the one manual step.

### 1. Prerequisites

- **Python 3.9+** (the pull scripts and `build_dashboard.py` use only the standard library, nothing to `pip install`).
- To refresh the meetup feed: a **Meetup Pro API credential** (JWT) for the official WordPress chapter.
- To refresh the events/pipeline feed: a **WordCamp Central account** with (a) an Application Password and (b) the ability to log in to central.wordcamp.org in a browser.

### 2. Clone

```
git clone git@github.com:WordPress/wp-events-dashboard.git
cd wp-events-dashboard
```

### 3. Add your credentials (git-ignored, never committed)

```
cp api/meetup_secrets.example.json      api/meetup_secrets.json
cp api/wccentral_secrets.example.json   api/wccentral_secrets.json
```

Then edit each:

- `api/meetup_secrets.json` — fill in the Meetup JWT fields (see `api/API_SETUP.md`).
- `api/wccentral_secrets.json` — your central.wordcamp.org username and an **Application Password** (generate at central.wordcamp.org → your Profile → Application Passwords).

### 4. Pull the feeds

```
python3 api/pull_meetup.py     # -> data.js + history.json   (needs meetup_secrets.json)
python3 api/pull_events.py     # -> event counts             (no auth)
python3 api/pull_pipeline.py --funnel   # -> funnel counts into history.json (needs wccentral_secrets.json)
python3 api/pull_status_report.py       # -> status_report.json, this year's momentum (no auth)
```

The nightly job runs `pull_meetup.py` and `pull_pipeline.py --funnel`. `pull_events.py` isn't needed for the dashboard itself, since `assemble.py` reads Central's public events feed directly.

### 5. The one manual step: pipeline detail + momentum

The active-funnel **record detail** (which specific ~100 events are in flight) can't be read with the Application Password, so it comes from a **logged-in Central browser session**, using an account that can edit WordCamp posts:

1. Log in to https://central.wordcamp.org and open any wp-admin page.
2. Open the browser console, paste the whole of `api/pull_funnel_detail.js`, and press Enter. It downloads `funnel_detail.json`.
3. Move that file into the repo root and run `python3 api/merge_funnel_detail.py funnel_detail.json`.
4. Commit `dashboard_data.json` and push. The next nightly run (or a manual run of the Action) rebuilds the page.

`merge_funnel_detail.py` keeps only fields that are safe to publish, so no organizer names end up in the public data. The snippet also produces momentum counts, but the next nightly run replaces them with the status report's. Weekly at most is plenty.

### 6. Assemble and build

```
python3 assemble.py            # merges the feeds into dashboard_data.json
python3 build_dashboard.py     # previous standalone dashboard
python3 api/pull_gatherpress.py gatherpress_groups.json
node _dashboard/report.mjs gatherpress_groups.json  # current dashboard data
```

`build_dashboard.py` reads `dashboard_data.json` and writes:
- `events-dashboard.html` — standalone, double-click to open
- `events-dashboard.artifact.html` — body-only variant, originally made for publishing as a Claude Artifact

### 7. Publish (GitHub Pages)

GitHub Pages serves the committed `index.html` and `dashboard/` assets. The nightly job updates the reports separately. UI changes live in `_dashboard/`. Use Node 22 or newer from the repository root.

```sh
npm ci --prefix _dashboard
npm run build --prefix _dashboard
npm test --prefix _dashboard
python3 -m unittest discover -s api -p 'test_*.py'
npm --prefix _dashboard exec -- playwright install chromium
AXE=1 npm run browser --prefix _dashboard
```

Commit the rebuilt page and assets with the source changes. For local use, serve the checkout root and open `/`. Opening `index.html` directly uses the published feeds. The build reuses the [Events archive](https://events.wordpress.org/upcoming-events/) and [homepage](https://events.wordpress.org/) block markup, styles, fonts, and navigation. The pinned WordPress.org sources and licenses are in [`_dashboard/src/wporg/`](_dashboard/src/wporg/sources.json). To refresh them, run `WC=/path/to/wordcamp.org/public_html/wp-content node sync-wporg.mjs` from `_dashboard/` with the parent theme and MU plugins installed. Review the changes before rebuilding.

The Groups map loads its [Natural Earth state and province boundaries](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/) only when opened. Country outlines and internal lines come from the same simplified polygons. To regenerate the checked-in TopoJSON, run `sh _dashboard/update-boundaries.sh` and rebuild. This optional step downloads the pinned source and runs Mapshaper through `npx`. Normal builds use the local data.

In the repo, **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root** enables hosting.

---

## How the data is wired

`dashboard_data.json` is the single input `build_dashboard.py` renders. `assemble.py` builds it every night from the Meetup pull (`data.js`), the pipeline counts (`history.json`), the momentum from the status report (`status_report.json`) and a live read of Central's public events feed. A few pieces it can't recompute are carried over from the previous `dashboard_data.json`: the SVG map land outline, the bench-renewal numbers, and the manually pulled pipeline detail. The top-level `dates` object records when each source was last refreshed, and the page footer shows it.

**In person vs online.** Each group in `meetups.allGroups` carries `lastInPerson` and `lastOnline` (dates), plus `inPerson365` and `online365` (event counts over the last 365 days). They come from a second Meetup query over the network's past events (`eventType`: online, in person, or hybrid; hybrid counts as in person). `last` stays the date of the most recent meeting of any kind. If that query fails, the pull carries the previous values forward and the rest of the refresh still runs. Check the query's shape with `python3 api/pull_meetup.py --raw-events`.

## The four tabs

- **Overview** — definitions + headline numbers across all three domains.
- **Pipeline** — the WordCamp application funnel (~100 events in flight), where each is stuck, monthly momentum, and the outreach list. The unique value.
- **Meetups** — 704 groups on a world map by activity, the recency curve, and the biggest groups that went quiet (reactivation targets).
- **Events & WordCamps** — bench renewal, the events map, by-year / by-country / by-format. Delegates "what's on" to events.wordpress.org.

## Design notes

- Palette follows [wordpress.org](https://wordpress.org/): WordPress blue `#3858E9` on a light white-gray ground (`#F6F7F7`), white cards, near-black ink (`#1E1E1E`), hairline borders (`#DCDCDE`), serif display.
- Maps are **self-contained inline SVG** (equirectangular projection, land outline baked in), not Leaflet — a published Claude Artifact blocks external tiles, CDN scripts, and web fonts.
- Light theme is forced via CSS custom-property tokens (`data-theme="light"` on `<html>`); the dashboard does not follow system dark mode.

## Lesson worth keeping

For a point-in-time report (like a midpoint post), **freeze a dated snapshot** and build charts + prose from it. WordCamp Central is live, so small day-to-day changes (105 → 107 events) otherwise read as false "drift."

## Open tasks for whoever adopts this

1. Remove the manual browser pull (step 5) so the event-by-event pipeline list refreshes nightly too. The public status report can't carry it: not every status change is logged there, so about a quarter of the list would show the wrong stage.
2. Read the bench-renewal numbers from a source a script can reach, or label them as a dated snapshot on the page.
3. Check group coverage on events.wordpress.org before retiring the Meetup feed.
