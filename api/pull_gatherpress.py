#!/usr/bin/env python3
"""
Pull WordPress community groups hosted on GatherPress (events.wordpress.org/group/<slug>/)
and write ../gatherpress_groups.json, shaped like the Meetup rows in dashboard_data.json
(meetups.allGroups) so the same reports can read both sources.

Usage:
  python3 pull_gatherpress.py              # writes ../gatherpress_groups.json
  python3 pull_gatherpress.py OUT.json     # writes elsewhere

Public data only, no credentials. What the public site exposes, checked 2026-12-18:
  - the group directory at /group/ (name, URL, location text), paginated with ?paged=N
  - each group's published events at /wp-json/wp/v2/gatherpress_events (start time,
    status, and the venue class, which is `_gatherpress_venue-online-event` for online)
Not public (HTTP 401 without a login): members, organizer roles, venues, group-info,
export. Those fields are null here, never zero or an empty list, so a report can tell
"no organizer" apart from "organizers not published".
"""
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import datetime, html, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "gatherpress_groups.json")
DIRECTORY = "https://events.wordpress.org/group/"
UA = "wp-events-dashboard/gatherpress-pull (+https://github.com/WordPress/wp-events-dashboard)"
EVENT_FIELDS = "id,title.rendered,link,status,gatherpress_status,class_list,meta.gatherpress_datetime_start,meta.gatherpress_datetime_start_gmt,meta.gatherpress_timezone,meta.online_event_link,meta.gatherpress_online_event_link,meta.geo_address,meta._gpre_rrule"
# Groups the directory lists that are not community groups.
SKIP = {"internal-testing-group"}
COUNTRY_ALIASES = {"United States": "USA", "United States of America": "USA"}
UNAVAILABLE = {
    "members": "Member lists need a WordPress.org login (wporg-groups/v1/members returns 401).",
    "leaders": "Organizer roles need a WordPress.org login (members and group-info return 401).",
}


def fetch(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/html"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, dict(r.headers), r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code < 500 or i == tries - 1:
                return e.code, dict(e.headers), e.read().decode("utf-8", "replace")
        except urllib.error.URLError:
            if i == tries - 1:
                raise
        time.sleep(2 ** i)


DIR_ROW = re.compile(
    r'wporg-groups-directory__name" href="(?P<url>[^"]+)">(?P<name>[^<]+)</a>\s*'
    r'(?:<span class="wporg-groups-directory__location">.*?</svg>(?P<loc>[^<]*)</span>)?',
    re.S,
)


def parse_directory(page_html):
    rows = []
    for m in DIR_ROW.finditer(page_html):
        url = m.group("url")
        slug = url.rstrip("/").rsplit("/", 1)[-1]
        rows.append({"slug": slug, "url": url, "name": html.unescape(m.group("name")).strip(),
                     "location": html.unescape(m.group("loc") or "").strip()})
    return rows


def list_groups(get=fetch, max_pages=50):
    seen, out = set(), []
    for page in range(1, max_pages + 1):
        status, _, body = get(DIRECTORY + (f"?paged={page}" if page > 1 else ""))
        if status != 200:
            raise RuntimeError(f"group directory page {page}: HTTP {status}")
        fresh = [r for r in parse_directory(body) if r["slug"] not in seen]
        if not fresh:  # WordPress serves the last page again past the end
            break
        for r in fresh:
            seen.add(r["slug"])
            out.append(r)
    return out


def group_events(slug, get=fetch):
    events, seen, page = [], set(), 1
    base = f"{DIRECTORY}{slug}/wp-json/wp/v2/gatherpress_events"
    while True:
        q = urllib.parse.urlencode({"per_page": 100, "page": page, "gatherpress_event_query": "all", "_fields": EVENT_FIELDS})
        status, headers, body = get(f"{base}?{q}")
        if status != 200:
            raise RuntimeError(f"{slug} events page {page}: HTTP {status}")
        for ev in json.loads(body):
            # The route repeats a recurring series once per occurrence, same post id.
            key = ev.get("id", object())
            if key not in seen:
                seen.add(key)
                events.append(ev)
        pages = int({k.lower(): v for k, v in headers.items()}.get("x-wp-totalpages", "1") or 1)
        if page >= pages:
            return events
        page += 1


def occurrences(slug, post_id, get=fetch):
    """Upcoming occurrences of a recurring series. The public route lists future dates only."""
    status, _, body = get(f"{DIRECTORY}{slug}/wp-json/gpre/v1/occurrences/{post_id}")
    if status != 200:
        raise RuntimeError(f"{slug} occurrences {post_id}: HTTP {status}")
    return json.loads(body)


def event_format(ev):
    """'online', 'in-person', 'hybrid', or 'unknown'. Never guess: no venue and no address is unknown."""
    meta = ev.get("meta") or {}
    venues = [c for c in ev.get("class_list") or [] if c.startswith("_gatherpress_venue-")]
    online = "_gatherpress_venue-online-event" in venues or meta.get("online_event_link") or meta.get("gatherpress_online_event_link")
    physical = any(v != "_gatherpress_venue-online-event" for v in venues) or (meta.get("geo_address") or "").strip()
    if online:
        return "hybrid" if physical else "online"
    if physical:
        return "in-person"
    return "unknown"


def event_day(ev):
    s = ((ev.get("meta") or {}).get("gatherpress_datetime_start") or "")[:10]
    try:
        datetime.date.fromisoformat(s)
        return s
    except ValueError:
        return None


def category(last, today):
    if not last:
        return "Never"
    days = (today - datetime.date.fromisoformat(last)).days
    return "Active" if days <= 90 else "Fading" if days <= 365 else "Inactive"


def country_of(location):
    part = location.rsplit(",", 1)[-1].strip() if location else ""
    return COUNTRY_ALIASES.get(part, part)


def scheduled_event(ev, occurrence=None):
    meta = ev["meta"]
    local = occurrence["start"] if occurrence else meta["gatherpress_datetime_start"]
    day = datetime.datetime.fromisoformat(local)
    utc = None if occurrence else meta.get("gatherpress_datetime_start_gmt")
    if utc:
        start = datetime.datetime.fromisoformat(utc).replace(tzinfo=datetime.timezone.utc)
    else:
        start = day
        if not start.tzinfo:
            zone = (occurrence or {}).get("timezone") or meta.get("gatherpress_timezone") or "UTC"
            try:
                if re.fullmatch(r"[+-]\d{2}:\d{2}", zone):
                    start = datetime.datetime.fromisoformat(local + zone)
                else:
                    start = start.replace(tzinfo=ZoneInfo(zone))
            except ZoneInfoNotFoundError as error:
                raise ValueError("Unknown event timezone") from error
    title = (ev.get("title") or {}).get("rendered") or ""
    return {"date": day.date().isoformat(), "start": int(start.timestamp()),
            "title": html.unescape(re.sub("<[^>]*>", "", title)), "url": (occurrence or {}).get("url") or ev.get("link"),
            "format": event_format(ev)}


def summarize(group, events, today, series=None):
    """One row in the meetups.allGroups shape, plus source and next-event fields.

    series maps a recurring post id to its upcoming occurrences. Past occurrences of a
    series are not public, so a series adds only its first date to the past counts and
    the row says so in recurringSeries (the counts are a floor, not a total)."""
    series = series or {}
    past = {"online": [], "in-person": [], "unknown": []}
    upcoming, recurring = [], 0
    # The refresh runs just after midnight UTC, while it is still yesterday in the Americas.
    midnight = datetime.datetime.combine(today, datetime.time.min, datetime.timezone.utc).timestamp()
    yesterday = (today - datetime.timedelta(days=1)).isoformat()
    year_ago = (today - datetime.timedelta(days=365)).isoformat()
    for ev in events:
        if ev.get("status") != "publish" or ev.get("gatherpress_status") in ("canceled", "cancelled"):
            continue
        day = event_day(ev)
        if not day:
            raise ValueError("Missing published event date")
        repeating = (ev.get("meta") or {}).get("_gpre_rrule")
        if repeating:
            recurring += 1
            for occurrence in series.get(ev["id"], []):
                if occurrence.get("status") == "scheduled":
                    item = scheduled_event(ev, occurrence)
                    if item["start"] >= midnight:
                        upcoming.append(item)
        if day >= yesterday:
            item = scheduled_event(ev)
            if item["start"] >= midnight:
                if not repeating:
                    upcoming.append(item)
                continue
        kind = event_format(ev)
        past["in-person" if kind == "hybrid" else kind].append(day)
    every = past["online"] + past["in-person"] + past["unknown"]
    last = max(every, default="")
    loc = group["location"]
    return {
        "id": "gp:" + group["slug"],
        "source": "gatherpress",
        "group": group["name"],
        "city": loc.split(",", 1)[0].strip() if loc else "",
        "location": loc,
        "country": country_of(loc),
        "url": group["url"],
        "members": None,
        "leaders": None,
        "last": last,
        "lastInPerson": max(past["in-person"], default=""),
        "lastOnline": max(past["online"], default=""),
        "inPerson365": sum(d >= year_ago for d in past["in-person"]),
        "online365": sum(d >= year_ago for d in past["online"]),
        "unknownFormat365": sum(d >= year_ago for d in past["unknown"]),
        "next": min((e["date"] for e in upcoming), default=""),
        "schedule": upcoming,
        "upcoming": len(upcoming),
        # Past occurrences of these series are not public; past counts are a floor.
        "recurringSeries": recurring,
        "cat": category(last, today),
    }


def pull(get=fetch, today=None, pause=0.3):
    today = today or datetime.date.today()
    rows, errors = [], []
    for g in list_groups(get):
        if g["slug"] in SKIP:
            continue
        try:
            events = group_events(g["slug"], get)
            series = {e["id"]: occurrences(g["slug"], e["id"], get) for e in events
                      if (e.get("meta") or {}).get("_gpre_rrule") and e.get("status") == "publish"}
            rows.append(summarize(g, events, today, series))
        except (RuntimeError, ValueError) as e:
            errors.append({"slug": g["slug"], "error": str(e)})
        time.sleep(pause)
    rows.sort(key=lambda r: r["group"].lower())
    return {
        "asOf": today.isoformat(),
        "source": DIRECTORY,
        "groups": rows,
        "errors": errors,
        "unavailable": UNAVAILABLE,
        "notes": [
            "Events come from each group's public gatherpress_events REST route; canceled and unpublished events are left out.",
            "A recurring series counts once in the past figures: its later past dates are not public. recurringSeries flags those rows.",
            "A group may also appear in the Meetup data while it moves; the two lists are not merged.",
        ],
    }


def main(argv):
    out = argv[1] if len(argv) > 1 else OUT
    data = pull()
    if not data["groups"] or data["errors"]:
        print(f"GatherPress incomplete ({len(data['groups'])} groups, {len(data['errors'])} errors). Keeping the previous snapshot.", file=sys.stderr)
        return 1
    with open(out, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    n = len(data["groups"])
    print(f"{n} GatherPress groups, {sum(1 for g in data['groups'] if g['last'])} with a past event, "
          f"{len(data['errors'])} errors -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
