"""Synthetic invoices only. Run with python3 -B -m unittest research.test_holdout."""

import unittest
from datetime import datetime

if __package__:
    from . import holdout
else:
    import holdout


DAY_ZERO = (datetime(2011, 9, 1) - datetime(1899, 12, 30)).days
MINUTE = 1 / 1440


def line(n, item, day, *, credit=False, buyer=None, price="1"):
    invoice = ("C" if credit else "") + str(n)
    customer = str(n if buyer is None else buyer)
    return (
        invoice,
        f"{item:05}",
        "",
        "-1" if credit else "1",
        str(DAY_ZERO + day),
        price,
        customer,
        "",
    )


def basket(n, day, items=(1, 2)):
    return [line(n, item, day) for item in items]


def training(count=30):
    return [row for n in range(count) for row in basket(n, -60)]


class HoldoutTest(unittest.TestCase):
    def test_deadlines_do_not_change_links_or_training(self):
        # Item 2 loses eligibility on a training match exactly 30 days later.
        rows = training() + [line(0, 2, -30, credit=True)]
        for n, lag in enumerate([0, 7 - MINUTE, 7, 14, 21, 30, 30 + MINUTE], 100):
            rows.extend(basket(n, 0))
            rows.append(line(n, 1, lag, credit=True))
        report = holdout.analyze(reversed(rows))
        self.assertEqual(report["train"]["qualifyingSkus"], 1)
        test = report["test"]
        self.assertEqual(test["mixedBaskets"], 7)
        self.assertEqual(test["shortMatches"], 5)
        self.assertEqual(test["atCartCutoff"], 1)
        self.assertEqual(
            [
                (s["itemDays"], s["earlierLines"], s["newlyMissed"], s["stillInTime"])
                for s in report["scenarios"]
            ],
            [(7, 2, 3, 1), (14, 2, 2, 2), (21, 2, 1, 3)],
        )

    def test_complete_distinct_invoices_and_mixed_terms_only(self):
        rows = training(29) + [line(0, 1, -60)] + basket(29, -30)
        rows += basket(100, 0) + basket(101, 0, (3, 4)) + basket(102, 0, (1, 3))
        rows += [line(103, 1, 0), line(103, 3, MINUTE), line(104, 4, 30)]
        self.assertEqual(holdout.analyze(rows)["train"]["qualifyingSkus"], 0)
        report = holdout.analyze(rows + basket(30, -30 - MINUTE))
        self.assertEqual(report["train"]["qualifyingSkus"], 2)
        test = report["test"]
        self.assertEqual(test["rightCensored"], 1)
        self.assertEqual(test["eligibleBaskets"], 3)
        self.assertEqual(test["allLongBaskets"], 1)
        self.assertEqual(test["allShortBaskets"], 1)
        self.assertEqual(test["mixedBaskets"], 1)
        self.assertEqual(test["shortLines"], 1)

    def test_ambiguous_training_basket_gives_no_support(self):
        rows = training() + [
            line(0, 2, -59, credit=True),
            line(31, 2, -58, credit=True, buyer=0),
        ]
        report = holdout.analyze(rows + basket(100, 0) + [line(101, 1, 30)])
        self.assertEqual(report["train"]["ambiguousBaskets"], 1)
        self.assertEqual(report["train"]["qualifyingSkus"], 0)

    def test_competing_sale_or_repeated_product_excludes_entire_basket(self):
        rows = training()
        for n in range(100, 103):
            rows += basket(n, 0, (1, 2, 3))
            rows += [line(n, 1, 1, credit=True), line(n, 2, 2, credit=True)]
        # A pre-split single-item sale competes. A repeated code on either
        # invoice invalidates even a link with only one exact price match.
        rows += [
            line(99, 2, -1, buyer=100),
            line(101, 2, 0, price="2"),
            line(102, 2, 2, credit=True, price="2"),
            line(103, 1, 30),
        ]
        test = holdout.analyze(rows)["test"]
        self.assertEqual(test["eligibleBaskets"], 3)
        self.assertEqual(test["ambiguousBaskets"], 3)
        self.assertEqual(test["mixedBaskets"], 0)
        self.assertEqual(test["shortMatches"], 0)
