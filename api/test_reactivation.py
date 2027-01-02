import unittest
from datetime import date, timedelta
from unittest.mock import patch

from api import pull_meetup
from api.reactivation import record_return, scoreboard

END = date(2027, 1, 1)


def ago(days):
    return (END - timedelta(days=days)).isoformat()


def group(days, count=10):
    return {"url": "https://www.meetup.com/example/", "pastEvents": count,
            "members": 45, "lastEvent": ago(days)}


class ReactivationTests(unittest.TestCase):
    def test_threshold_and_evidence(self):
        for previous, current in [(group(90), group(0, 11)), (group(100), group(0, 12)),
                                  (group(100), group(0, 10)), (group(100), group(-1, 11)),
                                  ({}, group(0, 1)), (group(100, 0), group(0, 1)),
                                  (group(100), dict(group(0, 11), lastEvent="invalid"))]:
            record_return(current, previous, END)
            self.assertNotIn("recentReturn", current)
        row = group(0, 11)
        record_return(row, group(91), END)
        self.assertEqual(scoreboard([row], END)["reactivated"][0]["gapDays"], 91)

    def test_regular_meetings_do_not_look_like_a_return(self):
        a, b, c = group(138), group(63, 11), group(0, 12)
        record_return(b, a, END)
        record_return(c, b, END)
        self.assertNotIn("recentReturn", c)
        record_return(c, a, END, [ago(0), ago(63)])
        self.assertNotIn("recentReturn", c)

    def test_two_events_between_pulls_require_both_dates(self):
        row = group(0, 12)
        record_return(row, group(150), END, [ago(0)])
        self.assertNotIn("recentReturn", row)
        record_return(row, group(150), END, [ago(0), ago(3)])
        self.assertEqual(row["recentReturn"], {"met": ago(3), "previous": ago(150)})

    def test_later_meetings_keep_the_original_return_until_it_expires(self):
        back = group(89, 11)
        record_return(back, group(400), END)
        row = group(0, 12)
        record_return(row, back, END)
        report = scoreboard([row], END)
        self.assertEqual(report["from"], ago(89))
        self.assertEqual(report["membersBack"], 45)
        self.assertEqual(report["reactivated"][0]["met"], ago(89))
        self.assertEqual(scoreboard([row], END + timedelta(days=1))["reactivated"], [])

    def test_newly_quiet_requires_a_known_date_and_crossing_inside_window(self):
        for days in [0, 90, 91, 180, 181]:
            report = scoreboard([group(days)], END)
            self.assertEqual(len(report["newlyQuiet"]), int(days in (91, 180)))
        self.assertEqual(scoreboard([dict(group(100), lastEvent="")], END)["newlyQuiet"], [])
        self.assertEqual(scoreboard([group(91)], END)["newlyQuiet"][0]["since"], ago(0))

    def test_refresh_checks_intervening_events_without_publishing_the_event_list(self):
        with patch.object(pull_meetup, "TODAY", END), patch.object(
                pull_meetup, "existing_groups", return_value=[group(130)]):
            for dates, expected in [([ago(50), ago(0)], False), ([ago(1), ago(0)], True)]:
                row = group(0, 12)
                pull_meetup.merge_event_formats([row], {"example": {"eventDates": dates}})
                self.assertEqual("recentReturn" in row, expected)
                self.assertNotIn("eventDates", row)
