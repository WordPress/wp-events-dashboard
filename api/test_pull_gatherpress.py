"""Run: python3 -m unittest api/test_pull_gatherpress.py (from repo/)."""
import datetime, json, os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pull_gatherpress as gp

PIN = '<svg class="wporg-groups-directory__location-icon"><path d="x"/></svg>'


def row(slug, name, loc):
    return (f'<li class="wporg-groups-directory__group"><a class="wporg-groups-directory__name" '
            f'href="https://events.wordpress.org/group/{slug}/">{name}</a> '
            f'<span class="wporg-groups-directory__location"> {PIN} {loc} </span></li>')


_ids = iter(range(1, 10**6))


def ev(day, venue=None, status="publish", gp_status="scheduled", address="", rrule="", id=None):
    return {"id": id or next(_ids), "status": status, "gatherpress_status": gp_status,
            "class_list": [f"_gatherpress_venue-{venue}"] if venue else [],
            "meta": {"gatherpress_datetime_start": f"{day} 18:00:00", "geo_address": address,
                     "online_event_link": "", "_gpre_rrule": rrule}}


TODAY = datetime.date(2026, 12, 18)
PAGE1 = row("west", "West &amp; Co", "Pioneer Valley, Massachusetts, United States") + row("internal-testing-group", "Test", "")
PAGE2 = row("tokyo", "Tokyo", "Tokyo, Japan") + row("huddle", "Huddle", "Online")
EVENTS = {
    "west": [ev("2026-11-01", "library", address="1 Main St"), ev("2026-10-01", "online-event"),
             ev("2025-01-01", "library"), ev("2027-01-13", "library"),
             ev("2026-12-01", "online-event", gp_status="canceled")],
    "tokyo": [],
    # A weekly series the route repeats once per occurrence, all with the same post id.
    "huddle": [ev("2026-09-04", "online-event", rrule="FREQ=WEEKLY", id=9)] * 3,
}
OCCURRENCES = [{"start": "2026-12-25T15:00:00", "status": "cancelled"},
               {"start": "2027-01-08T15:00:00", "status": "scheduled"},
               {"start": "2027-01-15T15:00:00", "status": "scheduled"}]


def fake_get(url):
    if url == gp.DIRECTORY:
        return 200, {}, PAGE1
    if url.startswith(gp.DIRECTORY + "?paged="):
        return 200, {}, PAGE2  # WordPress repeats the last page past the end
    slug = url[len(gp.DIRECTORY):].split("/", 1)[0]
    if "/gpre/v1/occurrences/9" in url:
        return 200, {}, json.dumps(OCCURRENCES)
    if "gatherpress_event_query=all" not in url:
        return 200, {}, "[]"  # The REST default only includes upcoming events.
    return 200, {"X-WP-TotalPages": "1"}, json.dumps(EVENTS[slug])


class Pull(unittest.TestCase):
    def setUp(self):
        self.data = gp.pull(fake_get, TODAY, pause=0)
        self.by = {g["id"]: g for g in self.data["groups"]}

    def test_directory_pages_stop_on_repeat_and_skip_test_group(self):
        self.assertEqual(sorted(self.by), ["gp:huddle", "gp:tokyo", "gp:west"])
        self.assertEqual(self.by["gp:west"]["group"], "West & Co")
        self.assertEqual(self.by["gp:west"]["country"], "USA")
        self.assertEqual(self.by["gp:west"]["city"], "Pioneer Valley")

    def test_split_in_person_and_online_without_canceled_or_future(self):
        w = self.by["gp:west"]
        self.assertEqual((w["last"], w["lastInPerson"], w["lastOnline"]), ("2026-11-01", "2026-11-01", "2026-10-01"))
        self.assertEqual((w["inPerson365"], w["online365"]), (1, 1))
        self.assertEqual((w["next"], w["upcoming"], w["cat"]), ("2027-01-13", 1, "Active"))

    def test_private_fields_are_null_not_empty(self):
        t = self.by["gp:tokyo"]
        self.assertIsNone(t["members"])
        self.assertIsNone(t["leaders"])
        self.assertEqual((t["last"], t["cat"]), ("", "Never"))
        self.assertIn("leaders", self.data["unavailable"])

    def test_recurring_series_counts_once_and_flags_the_floor(self):
        h = self.by["gp:huddle"]
        self.assertEqual((h["online365"], h["last"], h["recurringSeries"]), (1, "2026-09-04", 1))
        self.assertEqual((h["next"], h["upcoming"]), ("2027-01-08", 2))  # cancelled skipped

    def test_format_needs_evidence(self):
        self.assertEqual(gp.event_format(ev("2026-01-01")), "unknown")
        self.assertEqual(gp.event_format(ev("2026-01-01", address="1 Main St")), "in-person")

    def test_failed_group_is_reported_not_counted(self):
        def broken(url):
            if "wp-json" in url and "/west/" in url:
                return 500, {}, ""
            return fake_get(url)
        data = gp.pull(broken, TODAY, pause=0)
        self.assertEqual([g["id"] for g in data["groups"]], ["gp:huddle", "gp:tokyo"])
        self.assertEqual(data["errors"][0]["slug"], "west")

    def test_categories_match_meetup_thresholds(self):
        self.assertEqual(gp.category("2026-09-19", TODAY), "Active")
        self.assertEqual(gp.category("2026-09-18", TODAY), "Fading")
        self.assertEqual(gp.category("2025-12-18", TODAY), "Fading")
        self.assertEqual(gp.category("2025-12-17", TODAY), "Inactive")


if __name__ == "__main__":
    unittest.main()
