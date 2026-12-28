"""Synthetic ZIP/XML workbooks only. No external data or dependencies."""

import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from xml.sax.saxutils import escape

if __package__:
    from . import merchant
else:
    import merchant


HEADERS = (
    "Type", "Order/adjustment ID", "SKU ID", "Affiliate Commission",
    "Affiliate partner commission", "Affiliate Shop Ads commission",
    "Affiliate commission deposit", "Affiliate commission refund",
    "Refund subtotal after seller discounts",
)
COLS = ("C", "A", "E", "J", "AA", "B", "AD", "F", "BA")
NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
LINK = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
PRIVATE = "private-example"
ZERO = dict(orders=0, singleSkuOrders=0, multiSkuOrders=0, affiliateOrders=0,
            refundOrders=0, mixedRefundOrders=0, mixedWithAffiliate=0)


def order(key="100", sku="1", refund="0", fees=("0",) * 5):
    return ("Order", key, sku, *fees, refund)


def workbook(path, records, *, headers=HEADERS, shared=False, absolute=False,
             name="Order details", rewrite=lambda xml: xml):
    """Produce sparse, out-of-order columns and an intentionally false dimension."""
    strings = []
    rows = []
    for n, record in enumerate([headers, *records], 1):
        cells = []
        for i, (col, raw) in enumerate(zip(COLS, record)):
            if raw is None:
                continue
            ref = f"{col}{n}"
            raw = escape(raw)
            if n == 1 or i == 0 or (i in (1, 2) and shared):
                rich = f"<r><t>{raw[:2]}</t></r><r><t>{raw[2:]}</t></r>"
                if shared:
                    cells.append(f'<c r="{ref}" t="s"><v>{len(strings)}</v></c>')
                    strings.append(f"<si>{rich}</si>")
                else:
                    cells.append(f'<c r="{ref}" t="inlineStr"><is>{rich}</is></c>')
            else:
                cells.append(f'<c r="{ref}"><v>{raw}</v></c>')
        rows.append(f'<row r="{n}">{"".join(cells)}</row>')
    sheet = (f'<worksheet xmlns="{NS}"><dimension ref="A1:A1"/><sheetData>'
             f'{"".join(rows)}</sheetData></worksheet>')
    target = ("/xl/" if absolute else "") + "worksheets/sheet7.xml"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml",
                   f'<workbook xmlns="{NS}" xmlns:r="{LINK}"><sheets>'
                   f'<sheet name="Summary" r:id="r1"/><sheet name="{name}" r:id="r7"/>'
                   '</sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels",
                   f'<Relationships xmlns="{RELS}"><Relationship Id="r7" '
                   f'Type="{LINK}/worksheet" Target="{target}"/></Relationships>')
        z.writestr("xl/worksheets/sheet7.xml", rewrite(sheet))
        if shared:
            z.writestr("xl/sharedStrings.xml", f'<sst xmlns="{NS}">{"".join(strings)}</sst>')
    return path


class MerchantCheck(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(tmp.cleanup)
        self.a = Path(tmp.name) / (PRIVATE + ".xlsx")
        self.b = Path(tmp.name) / "more.xlsx"

    def cli(self, *paths):
        return subprocess.run([sys.executable, "-B", merchant.__file__, *paths],
                              capture_output=True, text=True, check=False)

    def rejected(self, *paths):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = merchant.main(list(paths))
        self.assertNotEqual(code, 0)
        self.assertEqual(out.getvalue(), "")
        self.assertEqual(err.getvalue(),
                         "Cannot verify statements. Check format, limits and overlaps.\n")

    def test_cli_distinct_skus_and_orders_across_overlapping_exports(self):
        # Consecutive identifiers above binary64 precision. Fee on other SKU.
        x, y = "9007199254740992", "9007199254740993"
        workbook(self.a, [
            order(x, x, "-2"), order(x, x, "-2.00"),
            order(y, x), order("01", "2", "-3"), order("01", "3", "-4"),
            ("Adjustment", x, x), ("order",), ("Order ",),
        ])
        workbook(self.b, [
            order(x, x, "-2.0"), order(x, y, fees=("0", "0", "0", "0", "1")),
            order("1", "001", "1"), order("1", "1", "-0.00"),
        ], shared=True, absolute=True)
        original = self.a.read_bytes()
        expected = dict(orders=4, singleSkuOrders=1, multiSkuOrders=3, affiliateOrders=1,
                        refundOrders=3, mixedRefundOrders=2, mixedWithAffiliate=1)
        for paths in ((self.a, self.b, self.a), (self.b, self.a)):
            result = self.cli(*paths)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stderr, "")
            self.assertEqual(json.loads(result.stdout), expected)
        self.assertEqual(original, self.a.read_bytes())

    def test_all_fee_columns_and_offsetting_charges(self):
        records = []
        for i in range(5):
            fees = ["0"] * 5
            fees[i] = "-0.001"
            records.append(order(str(i), fees=fees))
        records.append(order("5", fees=("1", "-1", "0", "0", "0")))
        workbook(self.a, records, shared=True)
        self.assertEqual(merchant.count(merchant.statements([self.a])),
                         dict(ZERO, orders=6, singleSkuOrders=6, affiliateOrders=6))

    def test_headers_only_and_adjustments(self):
        workbook(self.a, [])
        workbook(self.b, [("Adjustment",), ("Other",)])
        self.assertEqual(merchant.count(merchant.statements([self.a, self.b])), ZERO)

    def test_plain_inline_strings_and_extra_columns(self):
        def inline(xml):
            return (xml.replace('<c r="BA2"><v>0</v></c>',
                                '<c r="BA2" t="inlineStr"><is><t>-.50</t></is></c>')
                       .replace('</row>', '<c r="Z1" t="inlineStr"><is><t>Other</t></is></c></row>', 1))

        workbook(self.a, [order()], rewrite=inline)
        self.assertEqual(merchant.count(merchant.statements([self.a])),
                         dict(ZERO, orders=1, singleSkuOrders=1, refundOrders=1))

    def test_duplicate_header_is_ambiguous(self):
        def extra_header(xml):
            duplicate = '<c r="Z1" t="inlineStr"><is><t>SKU ID</t></is></c>'
            return xml.replace('</row>', duplicate + '</row>', 1)

        self.rejected(workbook(self.a, [order()], rewrite=extra_header))

    def test_conflicting_duplicates_fail_without_partial_results(self):
        workbook(self.a, [order(), order("2")])
        workbook(self.b, [order(refund="-1")])
        self.rejected(self.a, self.b)
        self.rejected(self.b, self.a)
        for i in range(3, 9):
            one = list(order())
            one[i] = "1.000000000000000000000000000000001"
            two = one.copy()
            two[i] = "1"
            self.rejected(workbook(self.b, [one, two]))

    def test_missing_or_invalid_values_are_never_zero(self):
        for i in range(1, 9):
            for raw in (None, "", " ") if i < 3 else (None, "", "NaN", "Inf", "0_0", "$1", PRIVATE):
                with self.subTest(column=i, value=raw):
                    record = list(order())
                    record[i] = raw
                    self.rejected(workbook(self.a, [record]))

    def test_invalid_workbooks(self):
        self.rejected(workbook(self.a, [], name="Order Details"))
        self.rejected(workbook(self.a, [], headers=HEADERS[:-1]))
        self.rejected(workbook(self.a, [], headers=(*HEADERS[:-1], HEADERS[-1] + " ")))
        for rewrite in (
            lambda s: s.replace('r="BA2"', 'r="AA2"'),
            lambda s: s.replace('r="BA2"', 'r="BA3"'),
            lambda s: s.replace('r="BA2">', 'r="BA2"><f>1</f>'),
            lambda s: s.replace('r="BA2">', 'r="BA2"><v>-1</v>'),
            lambda s: s.replace('r="BA2">', 'r="BA2" t="e">'),
            lambda s: s.replace('<v>0</v>', '<v>-1</v>'),
            lambda s: '<!DOCTYPE worksheet>' + s,
            lambda s: s[:-10],
        ):
            self.rejected(workbook(self.a, [order()], shared=True, rewrite=rewrite))

    def test_zip_limits_and_cumulative_budget(self):
        workbook(self.a, [order()])
        for limit in ("MAX_ARCHIVE", "MAX_PART", "MAX_TOTAL", "MAX_ENTRIES"):
            with self.subTest(limit=limit), patch.object(merchant, limit, 2):
                self.rejected(self.a)
        with zipfile.ZipFile(self.a) as z:
            size = sum(info.file_size for info in z.infolist())
        with patch.object(merchant, "MAX_TOTAL", size):
            self.rejected(self.a, self.a)

    def test_cli_does_not_echo_errors_or_private_data(self):
        for case in ("missing", "bad zip", "bad value"):
            if case == "bad zip":
                self.a.write_text(PRIVATE)
            elif case == "bad value":
                workbook(self.a, [order(PRIVATE, PRIVATE, PRIVATE)], shared=True)
            result = self.cli(self.a)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertNotIn(PRIVATE, result.stderr)
            self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.cli().returncode, 2)

    def test_fictional_demo(self):
        result = self.cli("--demo")
        self.assertEqual(json.loads(result.stdout),
                         dict(ZERO, orders=2, singleSkuOrders=1, multiSkuOrders=1,
                              affiliateOrders=1, refundOrders=1, mixedRefundOrders=1,
                              mixedWithAffiliate=1))


if __name__ == "__main__":
    unittest.main()
