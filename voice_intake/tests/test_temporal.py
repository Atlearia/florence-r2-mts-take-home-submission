"""Synthetic utterances only. Run from the root with unittest discovery."""

import json
import unittest

from voice_intake.temporal import temporal_mentions


class Mentions(unittest.TestCase):
    def single(self, phrase):
        result = temporal_mentions(phrase)
        self.assertEqual(len(result), 1, (phrase, result))
        self.assertEqual((result[0]["start"], result[0]["end"]), (0, len(phrase)))
        self.assertEqual(result[0]["text"], phrase)
        json.dumps(result, allow_nan=False)
        return result[0]

    def test_offsets_and_run_on_input(self):
        raw = "🌱 thsi mornng she waited a couple minutes then played at 3 PM for two hours"
        spans = temporal_mentions(raw)
        self.assertEqual([x["text"] for x in spans], [
            "thsi mornng", "a couple minutes", "at 3 PM", "two hours",
        ])
        self.assertEqual([x["kind"] for x in spans], ["relative", "duration", "time", "duration"])
        self.assertEqual([x["value"] for x in spans], [None, None, "15", {"amount": 2, "unit": "hour"}])
        last = 0
        for item in spans:
            self.assertGreaterEqual(item["start"], last)
            self.assertEqual(item["text"], raw[item["start"]:item["end"]])
            last = item["end"]

    def test_approximate_or_ambiguous_is_not_exact(self):
        for precision, cases in {
            "vague": ["this morning", "a couple minutes", "a couple of minutes", "a few mins",
                      "few mins", "couple a mins", "a minute", "a cpl of secs", "last night", "yesterday afternoon"],
            "approximate": ["about 20 mins", "3pm-ish", "3ish PM", "at fourish", "5 minutes ish",
                            "12 min or so", "around noon",
                            "roughly thirty minutes", "maybe at 4 pm", "abt 4 hrs"],
            "bounded": ["up to 15 minutes", "less than five minutes", "by 6 AM", "at least 1 hour", "over 2 mins"],
            "relative": ["yesterday", "tomorrow", "5 minutes ago", "two hours later", "next week",
                         "in 5 days", "last Sunday", "after lunch", "right now", "a couple minutes ago"],
            "uncertain": ["5 minuites", "3 mintues", "1 1/2 hours", "one hundred and two minutes",
                          "fourty minutes", "5-ish minutes", "a couple minues",
                          "not at 4 pm", "12:5"],
            "range": ["two to five minutes", "3–5 min", "3 pm to 4 pm", "from 4 to 5",
                      "between two and four hours", "1:30-2:30pm"],
            "ambiguous": ["pickup 3", "pickup is three", "at 7", "at seven", "1:30", "2pm or 3pm", "four or five days",
                          "at three thirty", "11/01/2026", "11 May", "1,500 seconds"],
        }.items():
            for s in cases:
                with self.subTest(s=s):
                    item = self.single(s)
                    self.assertEqual(item["precision"], precision)
                    self.assertIsNone(item["value"])
                    self.assertTrue(item["needs_clarification"])

    def test_invalid_values_always_need_review(self):
        for s in ["25:00", "22:60", "22:00:63", "13pm", "00:30 AM", "-3 minutes",
                  "2026-02-29", "February 30", "June 31st, 2026", "2026-13-01", "13/15/2026"]:
            with self.subTest(s=s):
                item = self.single(s)
                self.assertEqual(item["precision"], "invalid")
                self.assertTrue(item["needs_clarification"])
                self.assertIsNone(item["value"])

    def test_clock_granularity_no_default_date(self):
        for s, value in {
            "12am": "00", "noon": "12", "midnight": "00", "at 3 PM": "15",
            "three thirty pm": "15:30", "at six oh five a.m.": "06:05",
            "00:10": "00:10", "12:30 pm": "12:30", "18:20:02": "18:20:02",
        }.items():
            with self.subTest(s=s):
                item = self.single(s)
                self.assertEqual((item["kind"], item["precision"], item["value"]), ("time", "exact", value))
                self.assertFalse(item["needs_clarification"])

    def test_explicit_day_only(self):
        for s in ("2024-02-29", "29th of February 2024", "Feb. 29, 2024"):
            with self.subTest(s=s):
                item = self.single(s)
                self.assertEqual((item["kind"], item["value"]), ("date", "2024-02-29"))

    def test_explicit_quantity_and_unit(self):
        for s, amount, unit in [
            ("two minutes", 2, "minute"), ("2.5 hrs", 2.5, "hour"), ("1/2 hour", 0.5, "hour"),
            ("half an hour", 0.5, "hour"), ("a quarter of an hour", 0.25, "hour"),
            ("one and a half hours", 1.5, "hour"), ("an hour and a half", 1.5, "hour"),
            ("twenty-five mins", 25, "minute"), ("45sec", 45, "second"), ("3 weeks", 3, "week"),
        ]:
            with self.subTest(s=s):
                item = self.single(s)
                self.assertEqual(item["kind"], "duration")
                self.assertEqual(item["value"], {"amount": amount, "unit": unit})
                self.assertFalse(item["needs_clarification"])

    def test_non_temporal_numbers_and_missing_units(self):
        for s in ["", "just a couple", "three cards", "1/2 cup", "two 5 mg tablets", "2 mL",
                  "pickup 3 cards", "pickup 3ml", "up to 15 apples", "pickup 3.5 kg",
                  "maybe 5 apples", "in 5 classes", "between 3 and 5 cups", "4m of tape", "14"]:
            with self.subTest(s=s):
                self.assertEqual(temporal_mentions(s), [])

    def test_equivalent_whitespace_preserves_scope_and_offsets(self):
        for separator in [" ", "\t", "  ", "\n", "\r\n", "\u00a0", "\t \t"]:
            with self.subTest(separator=separator):
                bound = separator.join("up to 15 minutes".split())
                amount = separator.join("1 and a half hours".split())
                raw = f"she waited {bound}, slept {amount} then pickup 3"
                results = temporal_mentions(raw)
                self.assertEqual([m["text"] for m in results], [bound, amount, "pickup 3"])
                self.assertEqual([m["precision"] for m in results], ["bounded", "exact", "ambiguous"])
                self.assertEqual([m["value"] for m in results], [None, {"amount": 1.5, "unit": "hour"}, None])
                self.assertTrue(all(raw[m["start"]:m["end"]] == m["text"] for m in results))
                self.assertEqual(self.single(separator.join("twenty five mins".split()))["value"]["amount"], 25)
        self.assertEqual(self.single("1\tand\ta half hours")["value"]["amount"], 1.5)
        self.assertEqual([x["text"] for x in temporal_mentions("pickup 3 PM")], ["3 PM"])

    def test_correction_keeps_both_mentions(self):
        raw = "for 20 mins no sorry 25 mins"
        self.assertEqual([s["text"] for s in temporal_mentions(raw)], ["20 mins", "25 mins"])


if __name__ == "__main__":
    unittest.main()
