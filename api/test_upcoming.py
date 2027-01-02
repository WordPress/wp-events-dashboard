import datetime
import unittest
from unittest.mock import patch
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pull_meetup as meetup
import pull_gatherpress as gp


def page(events, more=False, total=2, cursor=None):
    return {"proNetwork": {"eventsSearch": {
        "totalCount": total, "edges": [{"node": e} for e in events],
        "pageInfo": {"hasNextPage": more, "endCursor": cursor},
    }}}


class Upcoming(unittest.TestCase):
    groups = [{"url": f"https://www.meetup.com/{slug}/"} for slug in ("North", "south")]

    def event(self, key, kind="HYBRID"):
        return {"id": key, "title": "Community day", "group": {"urlname": "north"},
                "dateTime": "2030-04-01T01:30:00+05:30", "eventType": kind,
                "eventUrl": "https://www.meetup.com/north/events/123/", "onlineLink": "private"}

    def test_pages_keep_local_date_and_exclude_private_fields(self):
        pages = [page([self.event("a")], True, cursor="second"), page([self.event("b", "PHYSICAL")])]
        with patch.object(meetup, "gql", side_effect=pages) as query:
            groups = meetup.fetch_schedule("test", "network", self.groups)["groups"]
        self.assertEqual(query.call_args.args[1]["cursor"], "second")
        self.assertIn('status: "UPCOMING"', query.call_args.args[2])
        self.assertEqual(groups["south"], [])
        self.assertEqual([e["format"] for e in groups["north"]], ["hybrid", "in-person"])
        event = groups["north"][0]
        self.assertNotIn("onlineLink", event)
        self.assertEqual(event["date"], "2030-04-01")
        self.assertEqual(event["start"], datetime.datetime.fromisoformat("2030-03-31T20:00:00+00:00").timestamp())

    def test_incomplete_pages_never_verify_an_empty_schedule(self):
        for response in [page([], True), page([self.event("a")]), page([self.event("a")] * 2)]:
            with self.subTest(response=response), patch.object(meetup, "gql", return_value=response):
                with self.assertRaises(ValueError):
                    meetup.fetch_schedule("test", "network", self.groups)

    def test_occurrence_has_its_own_public_url_and_offset(self):
        ev = {"title": {"rendered": "News &amp; Q&amp;A"}, "meta": {"gatherpress_timezone": "+00:00",
              "online_event_link": "private", "geo_address": "private"}, "link": "series"}
        occurrence = {"start": "2030-04-01T01:30:00", "timezone": "+05:30", "url": "instance"}
        item = gp.scheduled_event(ev, occurrence)
        self.assertEqual(item["format"], "hybrid")
        self.assertEqual(item["url"], "instance")
        self.assertEqual(item["title"], "News & Q&A")
        self.assertNotIn("private", str(item))
        self.assertEqual(item["start"], datetime.datetime.fromisoformat("2030-03-31T20:00:00+00:00").timestamp())

    def test_evening_event_is_still_upcoming_at_utc_midnight(self):
        event = {"status": "publish", "meta": {"gatherpress_datetime_start": "2030-03-31 20:00:00",
                 "gatherpress_timezone": "America/Los_Angeles"}}
        group = {"name": "Test", "slug": "test", "location": "", "url": "test"}
        row = gp.summarize(group, [event], datetime.date(2030, 4, 1))
        self.assertEqual(row["next"], "2030-03-31")
        self.assertEqual(row["last"], "")
