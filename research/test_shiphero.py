"""Synthetic data only. Exercise both readers and the CLI output boundary."""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

if __package__:
    from . import shiphero
else:
    import shiphero


MASTER = """partner_order_id,partner_line_item_id,order,line
Sample #81,unit-x,A1,F1
Sample #81,unit-y,A1,F2
"""


def observation():
    # Synthetic projection of https://developer.shiphero.com/webhooks/return-update-webhook/
    # The outer wrapper is local. The day cannot be recovered from created_at.
    return {
        "webhook": {
            "test": "0", "webhook_type": "Return Update", "return_id": 701,
            "partner_order_id": "Sample #81", "created_at": "2025-01-01 00:00:00",
            "tracking_number": "synthetic-only",
            "items": [
                {"id": 802, "partner_line_item_id": "unit-y", "quantity": 1,
                 "quantity_received": 0, "sku": "same-sku"},
                {"id": 801, "partner_line_item_id": "unit-x", "quantity": 1,
                 "quantity_received": 1, "sku": "same-sku"},
            ],
        },
        "receipt_days": {"unit-x": 0, "unit-y": None},
    }


def run_cli(batch, master=MASTER):
    raw = batch if isinstance(batch, str) else json.dumps(batch)
    out, err = io.StringIO(), io.StringIO()
    with patch("builtins.open", side_effect=[io.StringIO(master), io.StringIO(raw)]):
        with redirect_stdout(out), redirect_stderr(err):
            code = shiphero.main(["synthetic-master", "synthetic-batch"])
    return code, out.getvalue(), err.getvalue()


class ShipHeroTest(unittest.TestCase):
    def reject(self, batch, master=MASTER, stage="observations and coverage"):
        self.assertEqual(run_cli(batch, master), (1, "", f"Cannot verify {stage}. No desk CSV produced.\n"))

    def test_mixed_order_in_master_order_and_no_source_values(self):
        self.assertEqual(run_cli([observation()]), (0, "order,line,receipt_day\nA1,F1,0\nA1,F2,\n", ""))

    def test_days_are_per_line_and_keys_are_per_order(self):
        other = observation()
        other["webhook"].update(partner_order_id="Sample #82", return_id=702)
        for item in other["webhook"]["items"]:
            item["id"] += 10
        other["webhook"]["items"][0]["quantity_received"] = 1
        other["receipt_days"] = {"unit-y": 4, "unit-x": 365}
        master = MASTER + "Sample #82,unit-x,B2,F1\nSample #82,unit-y,B2,F2\n"
        self.assertEqual(run_cli([other, observation()], master),
                         (0, "order,line,receipt_day\nA1,F1,0\nA1,F2,\nB2,F1,365\nB2,F2,4\n", ""))

    def test_alias_table_conflicts_and_unsafe_aliases(self):
        for master in ("", MASTER.splitlines()[0], MASTER + "Sample #81,unit-x,A1,F3\n",
                       MASTER.replace("F2", "F1"), MASTER.replace("A1,F2", "B1,F2"),
                       MASTER.replace("81,unit-y", "82,unit-y"), MASTER.replace("F1", "=1"),
                       MASTER.replace("F1", "name"), MASTER.replace("unit-y", "F1"),
                       MASTER.replace("unit-y", " "), MASTER.replace("order,line", "line,order")):
            self.reject([observation()], master, "alias table")

    def test_desk_row_limit(self):
        header = MASTER.splitlines()[0]
        rows = "".join(f"source-{i},item,A{i},F1\n" for i in range(10_000))
        master = f"{header}\n{rows}"
        self.assertEqual(len(shiphero.read_master(io.StringIO(master))), 10_000)
        self.reject([], master + "one-more,item,A10000,F1\n", "alias table")

    def test_incomplete_duplicate_or_foreign_snapshot(self):
        self.reject([])
        self.reject([observation(), observation()])
        self.reject([observation()], MASTER + "Sample #81,unit-z,A1,F3\n")
        for field, value in (("partner_order_id", "unknown"), ("webhook_type", "Shipment Update"),
                             ("items", []), ("items", None)):
            row = observation()
            row["webhook"][field] = value
            self.reject([row])
        for line in ("unit-y", "unknown", "", None):
            row = observation()
            row["webhook"]["items"][1]["partner_line_item_id"] = line
            self.reject([row])

    def test_missing_fields_and_bad_counts(self):
        for field in ("partner_line_item_id", "quantity", "quantity_received"):
            row = observation()
            del row["webhook"]["items"][0][field]
            self.reject([row])
        for field in ("quantity", "quantity_received"):
            for value in (False, True, 1.0, "1", None, -1, 2, 0):
                row = observation()
                row["webhook"]["items"][1][field] = value
                self.reject([row])

    def test_missing_extra_or_conflicting_days(self):
        for days in ({}, {"unit-x": 0}, {"unit-y": None}, {"unit-x": 0, "unit-y": 2},
                     {"unit-x": 0, "unknown": None}, {"unit-x": 0, "unit-y": None, "extra": 5}):
            self.reject([dict(observation(), receipt_days=days)])
        for day in (None, True, "3", 3.0, -1, 366):
            self.reject([dict(observation(), receipt_days={"unit-x": day, "unit-y": None})])

    def test_reject_ambiguous_or_invalid_json_without_echo(self):
        raw = json.dumps([observation()])
        self.reject(raw.replace('"quantity": 1', '"quantity": 2, "quantity": 1'))
        self.reject(raw.replace('"unit-x": 0', '"unit-x": 7, "unit-x": 0'))
        self.reject(raw.replace("701", "NaN"))
        self.reject(raw[:-1])

    def test_file_errors_keep_paths_private(self):
        out, err = io.StringIO(), io.StringIO()
        with patch("builtins.open", side_effect=OSError("synthetic-private-path")):
            with redirect_stdout(out), redirect_stderr(err):
                code = shiphero.main(["synthetic-private-path", "batch"])
        self.assertEqual((code, out.getvalue()), (1, ""))
        self.assertNotIn("synthetic-private-path", err.getvalue())


if __name__ == "__main__":
    unittest.main()
