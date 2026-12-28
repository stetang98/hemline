import json
import unittest
from research.terms import SNAPSHOT, days, summarize


class Catalog(unittest.TestCase):
    def test_missing(self):
        self.assertIsNone(days("—"))
        self.assertEqual(1, days("1 day"))
        with self.assertRaises(ValueError):
            days("n/a")

    def test_overlap(self):
        row = dict(offer="x", paymentDays=60, holdDays=9)
        with self.assertRaises(ValueError):
            summarize([row, row])
        result = summarize([row, dict(offer="y", paymentDays=90), dict(offer="z", paymentDays=None)])
        self.assertEqual((1, 0, 75, 1), (result["over60"], result["over90"], result["medianDays"], result["missing"]))

    def test_snapshot(self):
        snapshot = json.loads(SNAPSHOT.read_text())
        records = snapshot["offers"]
        self.assertEqual([21] * 7 + [1], [sum(r["page"] == i for r in records) for i in range(1, 9)])
        self.assertEqual(snapshot["stats"], summarize(records))
        self.assertEqual(126, snapshot["stats"]["reported"])
        self.assertEqual(73.5, snapshot["stats"]["medianDays"])
        self.assertEqual(20, snapshot["stats"]["profileCount"])
