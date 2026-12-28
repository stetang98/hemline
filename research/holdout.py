"""Replay fixed item deadlines on a chronological UCI Online Retail holdout."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

if __package__:
    from . import retail
else:
    import retail


SPLIT = datetime(2011, 9, 1)
WINDOW = timedelta(days=retail.FOLLOW_UP)
MIN_INVOICES = 30
ITEM_DAYS = (7, 14, 21)


def split(records):
    before, after = [], []
    last = datetime.min
    for invoice, sku, _, qty, date, price, customer, _ in records:
        when = retail.timestamp(date)
        last = max(last, when)
        if not customer or not retail.PRODUCT.fullmatch(sku):
            continue
        qty, price = int(qty), Decimal(price)
        sale = invoice.isdigit() and qty > 0
        credit = invoice.startswith("C") and qty < 0
        if price > 0 and (sale or credit):
            period = before if when < SPLIT else after
            period.append(((customer, sku, price, abs(qty)), invoice, when))
    if not before or not after:
        raise ValueError("Expected qualifying rows on both sides of the split")
    if {inv for _, inv, _ in before}.intersection(inv for _, inv, _ in after):
        raise ValueError("An invoice spans the split")
    return before, after, last


def cohort(entries, through, sales):
    """Add this period's sales to the candidate pool and score only full baskets."""
    products = defaultdict(set)
    latest = {}
    occurrences = Counter()
    credits = []
    for key, invoice, when in entries:
        sku = key[1]
        occurrences[invoice, sku] += 1
        if invoice.startswith("C"):
            credits.append((key, invoice, when))
        else:
            sales[key].append((invoice, when))
            products[invoice].add(sku)
            latest[invoice] = max(latest.get(invoice, when), when)

    cutoff = through - WINDOW
    multi = {inv for inv, skus in products.items() if len(skus) >= 2}
    eligible = {inv for inv in multi if latest[inv] <= cutoff}

    # Keep retail.outcomes' two-way uniqueness rule, retaining each SKU's exact lag.
    # Filter to reporting invoices only after counting all competing sales.
    matched = defaultdict(dict)
    ambiguous = set()
    for key, credit, when in credits:
        sku = key[1]
        candidates = [
            (inv, when - sold)
            for inv, sold in sales.get(key, ())
            if sold < when <= sold + WINDOW
        ]
        for inv, lag in candidates:
            if inv not in eligible:
                continue
            if (
                len(candidates) != 1
                or occurrences[credit, sku] != 1
                or occurrences[inv, sku] != 1
                or sku in matched[inv]
            ):
                ambiguous.add(inv)
            else:
                matched[inv][sku] = lag

    counts = {
        "saleCutoffInclusive": cutoff.isoformat(timespec="minutes"),
        "saleInvoices": len(products),
        "multiSkuInvoices": len(multi),
        "rightCensored": len(multi) - len(eligible),
        "eligibleBaskets": len(eligible),
        "eligibleLines": sum(len(products[i]) for i in eligible),
        "ambiguousBaskets": len(ambiguous),
        "ambiguousLines": sum(len(products[i]) for i in ambiguous),
    }
    return counts, [(products[i], matched[i]) for i in eligible - ambiguous]


def analyze(records):
    before, after, last = split(records)
    sales = defaultdict(list)
    # UCI timestamps have minute precision. Even day-30 links must precede SPLIT.
    train, baskets = cohort(before, SPLIT - timedelta(minutes=1), sales)
    support = Counter()
    cancelled = set()
    for skus, matches in baskets:
        support.update(skus)
        cancelled.update(matches)
    frequent = {sku for sku, n in support.items() if n >= MIN_INVOICES}
    short = frequent - cancelled
    train.update(
        observedSkus=len(support), frequentSkus=len(frequent), qualifyingSkus=len(short)
    )

    # Freeze terms before adding holdout sales. Recent pre-split sales still compete.
    test, baskets = cohort(after, last, sales)
    all_long = all_short = mixed = 0
    mixed_lines = short_lines = mixed_matches = 0
    lags = []
    for skus, matches in baskets:
        items = skus & short
        if not items:
            all_long += 1
        elif items == skus:
            all_short += 1
        else:
            mixed += 1
            mixed_lines += len(skus)
            mixed_matches += len(matches)
            short_lines += len(items)
            lags.extend(matches[sku] for sku in items & matches.keys())
    test.update(
        allLongBaskets=all_long,
        allShortBaskets=all_short,
        mixedBaskets=mixed,
        mixedLines=mixed_lines,
        mixedMatches=mixed_matches,
        shortLines=short_lines,
        shortMatches=len(lags),
        atCartCutoff=lags.count(WINDOW),
    )
    scenarios = []
    for days in ITEM_DAYS:
        deadline = timedelta(days=days)
        scenarios.append(
            {
                "itemDays": days,
                "daysEarlier": WINDOW.days - days,
                "earlierLines": short_lines - len(lags),
                "newlyMissed": sum(deadline <= lag < WINDOW for lag in lags),
                "stillInTime": sum(lag < deadline for lag in lags),
            }
        )
    return {
        "policy": {
            "holdoutStart": SPLIT.date().isoformat(),
            "cartDays": WINDOW.days,
            "minTrainingInvoices": MIN_INVOICES,
            "unit": "One distinct SKU per sales invoice.",
            "rule": "Zero matches on qualifying training invoices. Exclude ambiguous baskets in both periods.",
            "comparison": "Only mixed terms. Count unmatched short lines and matches at or after the short deadline but before the cart deadline.",
            "limits": "Illustrative timing only. Inferred cancellations at one retailer, no observed payouts or physical return labels.",
            "details": "docs/holdout.md",
        },
        "train": train,
        "test": test,
        "scenarios": scenarios,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path, help="Local UCI Online Retail.xlsx")
    args = parser.parse_args()
    records = retail.rows(args.workbook)
    if next(records, None) != retail.HEADER.split():
        parser.error("Expected the UCI Online Retail workbook header")
    source = {
        "citation": "Chen, D. (2015). Online Retail. UCI Machine Learning Repository.",
        "url": "https://archive.ics.uci.edu/dataset/352/online+retail",
        "doi": "https://doi.org/10.24432/C5BW33",
        "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "workbookSha256": hashlib.sha256(args.workbook.read_bytes()).hexdigest(),
    }
    print(json.dumps({"source": source, **analyze(records)}, indent=2))


if __name__ == "__main__":
    main()
