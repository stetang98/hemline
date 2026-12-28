"""Count inferred SKU cancellations in UCI Online Retail. Python 3.9+, stdlib only."""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from statistics import median
from xml.etree import ElementTree as ET
from zipfile import ZipFile

HEADER = (
    "InvoiceNo StockCode Description Quantity InvoiceDate UnitPrice CustomerID Country"
)
PRODUCT = re.compile(r"[0-9]{5}[A-Za-z]*")
FOLLOW_UP = 30


def rows(path):
    """Stream UCI's fixed-layout worksheet, preserving gaps in sparse rows."""
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(path) as book:
        with book.open("xl/sharedStrings.xml") as table:
            strings = ["".join(s.itertext()) for s in ET.parse(table).getroot()]
        with book.open("xl/worksheets/sheet1.xml") as sheet:
            for _, row in ET.iterparse(sheet):
                if row.tag != ns + "row":
                    continue
                values = [""] * 8
                for cell in row:
                    raw = cell.findtext(ns + "v", "")
                    values[ord(cell.get("r")[0]) - ord("A")] = (
                        strings[int(raw)] if cell.get("t") == "s" else raw
                    )
                row.clear()
                yield values


@lru_cache(maxsize=32768)
def timestamp(serial):
    # Excel stores fractional days. The source records times to the minute.
    return datetime(1899, 12, 30) + timedelta(minutes=round(Decimal(serial) * 1440))


def outcomes(days, cohort, sales, cancellations, occurrences, groups):
    # Search every sale, including invoices outside the reporting cohort.
    # An ambiguous cancellation can also invalidate an otherwise unique match.
    links = defaultdict(list)
    limit = timedelta(days=days)
    for key, credit, when in cancellations:
        sku = key[1]
        candidates = [
            (invoice, when - sold)
            for invoice, sold in sales.get(key, ())
            if sold < when <= sold + limit
        ]
        for invoice, lag in candidates:
            unique = (
                len(candidates) == 1
                and occurrences[credit, sku] == 1
                and occurrences[invoice, sku] == 1
            )
            links[invoice, sku].append(lag if unique else None)

    matched = defaultdict(list)
    ambiguous = set()
    for (invoice, _), lags in links.items():
        if len(lags) == 1 and lags[0] is not None:
            matched[invoice].append(lags[0].total_seconds() / 86400)
        else:
            ambiguous.add(invoice)

    counts = Counter()
    one_lags = {}
    for invoice, size in cohort.items():
        lags = matched.get(invoice, ())
        if invoice in ambiguous:
            counts["ambiguous"] += 1
        elif not lags:
            counts["none"] += 1
        elif len(lags) == size:
            counts["all"] += 1
        elif len(lags) == 1:
            counts["exactlyOne"] += 1
            one_lags[invoice] = lags[0]
        else:
            counts["severalButNotAll"] += 1

    mixed = counts["exactlyOne"] + counts["severalButNotAll"]
    return {
        "windowDays": days,
        "baskets": {
            k: counts[k]
            for k in ("none", "exactlyOne", "severalButNotAll", "all", "ambiguous")
        },
        "mixedBaskets": mixed,
        "mixedPercent": round(100 * mixed / len(cohort), 2),
        "exactlyOnePercent": round(100 * len(one_lags) / len(cohort), 2),
        "exactlyOneMedianLagDays": round(median(one_lags.values()), 2)
        if one_lags
        else None,
        "subgroups": {
            name: {
                "eligibleBaskets": len(group),
                "exactlyOne": len(group & one_lags.keys()),
            }
            for name, group in groups.items()
        },
    }


def analyze(records):
    sales = defaultdict(list)
    cancellations = []
    occurrences = Counter()
    products = defaultdict(set)
    first_sale = {}
    last_sale = {}
    first, last = datetime.max, datetime.min
    missing = sale_rows = total = 0
    for invoice, sku, _, quantity, date, price, customer, _ in records:
        total += 1
        when = timestamp(date)
        first, last = min(first, when), max(last, when)
        if not customer:
            missing += 1
            continue
        price, quantity = Decimal(price), int(quantity)
        if price <= 0 or not PRODUCT.fullmatch(sku):
            continue
        key = (customer, sku, price, abs(quantity))
        if invoice.isdigit() and quantity > 0:
            sales[key].append((invoice, when))
            products[invoice].add(sku)
            first_sale[invoice] = min(first_sale.get(invoice, when), when)
            last_sale[invoice] = max(last_sale.get(invoice, when), when)
            sale_rows += 1
        elif invoice.startswith("C") and quantity < 0:
            cancellations.append((key, invoice, when))
        else:
            continue
        occurrences[invoice, sku] += 1

    cutoff = last - timedelta(days=FOLLOW_UP)
    multi = {inv: len(skus) for inv, skus in products.items() if len(skus) >= 2}
    cohort = {inv: size for inv, size in multi.items() if last_sale[inv] <= cutoff}
    if not cohort:
        raise ValueError("No eligible multi-product invoices with complete follow-up")
    # Keep the candidate pool fixed even when describing narrower subgroups.
    history_start = first + timedelta(days=FOLLOW_UP)
    groups = {
        "twoSkus": {inv for inv, size in cohort.items() if size == 2},
        "prior30DaysObserved": {
            inv for inv in cohort if first_sale[inv] >= history_start
        },
    }
    return {
        "cohort": {
            "firstTimestamp": first.isoformat(timespec="minutes"),
            "lastTimestamp": last.isoformat(timespec="minutes"),
            "saleCutoffInclusive": cutoff.isoformat(timespec="minutes"),
            "rows": total,
            "missingCustomerRows": missing,
            "saleRows": sale_rows,
            "cancellationRows": len(cancellations),
            "repeatedInvoiceSkuPairs": sum(n > 1 for n in occurrences.values()),
            "saleInvoices": len(products),
            "multiSkuInvoices": len(multi),
            "rightCensored": len(multi) - len(cohort),
            "eligibleBaskets": len(cohort),
        },
        "primary": outcomes(
            FOLLOW_UP, cohort, sales, cancellations, occurrences, groups
        ),
        "sensitivity": outcomes(7, cohort, sales, cancellations, occurrences, groups),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path, help="Local UCI Online Retail.xlsx")
    args = parser.parse_args()
    records = rows(args.workbook)
    if next(records) != HEADER.split():
        parser.error("Expected the UCI Online Retail workbook header")
    report = {
        "source": {
            "citation": "Chen, D. (2015). Online Retail. UCI Machine Learning Repository.",
            "url": "https://archive.ics.uci.edu/dataset/352/online+retail",
            "doi": "https://doi.org/10.24432/C5BW33",
            "license": "CC BY 4.0",
            "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
            "workbookSha256": hashlib.sha256(args.workbook.read_bytes()).hexdigest(),
        },
        "methodology": {
            "unit": "One identified sales invoice with 2+ distinct product codes and 30 days of follow-up.",
            "product": "Positive unit price and five digits with optional letter suffix. Count each code once per basket.",
            "match": "Negative C line linked to exactly one strictly earlier sale within the window by customer, SKU, exact price and absolute quantity.",
            "ambiguity": "Competing links or repeated invoice-SKU rows on a possible link make the whole basket ambiguous. It stays in the denominator.",
            "mixed": "At least one SKU matched and at least one unmatched, with no ambiguity. Percentages use all eligible baskets.",
            "sensitivity": "Recompute links over 7 days on the same cohort.",
            "limits": "Inferred cancellations at one historical retailer. Physical returns, retention, commissions, adoption and current prevalence are unknown.",
            "details": "docs/retail-study.md",
        },
        **analyze(records),
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
