"""Keep the most recent verified Meetup return for a rolling 90-day report."""
from datetime import date, timedelta

WINDOW = timedelta(days=90)


def day(value):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def record_return(row, previous, as_of, event_dates=()):
    """A change of one in totalPastEvents proves the two dates are consecutive.
    For a larger jump require a matching list of all intervening event dates.
    Keep a return through subsequent meetings, but never infer one from silence.
    """
    last, old = day(row.get("lastEvent")), day(previous.get("lastEvent"))
    if not last or not old or not old <= last <= as_of or last <= as_of - WINDOW:
        return
    count, before = row.get("pastEvents"), previous.get("pastEvents")
    if not isinstance(count, int) or not isinstance(before, int) or before < 1 or count < before:
        return
    prior = previous.get("recentReturn") or {}
    prior_date = day(prior.get("met"))
    if prior_date and as_of - WINDOW < prior_date <= old:
        row["recentReturn"] = prior
    if last - old <= WINDOW:
        return
    new = count - before
    dates = sorted(d for d in map(day, event_dates) if d and old < d <= last)
    if new == 1 and not dates:
        dates = [last]
    if not dates or len(dates) != new or dates[-1] != last:
        return
    for meeting in dates:
        if meeting - old > WINDOW and meeting > as_of - WINDOW:
            row["recentReturn"] = {"previous": old.isoformat(), "met": meeting.isoformat()}
        old = meeting


def scoreboard(groups, as_of):
    start = as_of - WINDOW
    returned, quiet = [], []
    for group in groups:
        last = day(group.get("lastEvent"))
        if not last or not group.get("url") or last > as_of:
            continue
        entry = {k: group.get(k, "") for k in ("url", "group", "country")}
        entry["members"] = int(group.get("members") or 0)
        record = group.get("recentReturn") or {}
        met, previous = day(record.get("met")), day(record.get("previous"))
        if met and previous and start < met <= last and met - previous > WINDOW:
            returned.append(dict(entry, met=met.isoformat(), previous=previous.isoformat(),
                                 gapDays=(met - previous).days))
        elif WINDOW < as_of - last <= 2 * WINDOW:
            quiet.append(dict(entry, last=last.isoformat(), cat="Fading",
                              since=(last + WINDOW + timedelta(days=1)).isoformat()))
    for rows in (returned, quiet):
        rows.sort(key=lambda r: r["members"], reverse=True)
    return {"method": "consecutive-v1", "from": (start + timedelta(days=1)).isoformat(),
            "to": as_of.isoformat(), "reactivated": returned, "newlyQuiet": quiet,
            "membersBack": sum(r["members"] for r in returned)}
