"""Recount public term labels, or extract them from locally saved English catalog HTML."""
import argparse
import json
import re
from pathlib import Path
from statistics import median

BASE = "https://www.admitad.com/store/online-stores/clothing-footwear-accessories/"
OFFERS = "https://www.admitad.com/store/offers/"
SNAPSHOT = Path(__file__).resolve().parents[1] / "evidence" / "terms.json"


def days(value):
    if value == "—":
        return None
    if not re.fullmatch(r"\d+ days?", value):
        raise ValueError("Unknown duration format")
    return int(value.split()[0])


def extract(folder):
    rows = []
    for page in range(1, 9):
        body = (folder / "catalog" / f"{page}.html").read_text(encoding="utf-8")
        cards = body.split('<h2 class="offer-card__title">')[1:]
        if not cards:
            raise ValueError(f"No offers on page {page}")
        for card in cards:
            url = re.search(r'class="offer-card__link" href="([^"]+)"', card)[1]
            if not re.fullmatch(re.escape(OFFERS) + r"[\w-]+/", url):
                raise ValueError("Unexpected offer URL")
            slug = url.split("/")[-2]
            term = re.search(r'Payment term:</dt>\s*<dd class="offer-card__param-value">([^<]+)', card)[1]
            item = dict(page=page, offer=slug, paymentDays=days(term))
            if page == 1:
                profile = (folder / "profiles" / f"{slug}.html").read_text(encoding="utf-8")
                if f'rel="canonical" href="{url}"' not in profile:
                    item["profileSkipped"] = "canonical URL differs"
                    rows.append(item)
                    continue
                hold = re.search(r'Avg\. hold time</p>[^<]*<div[^>]+>\s*<p class="glance__fact-value">([^<]+)', profile)[1]
                item["holdDays"] = days(hold)
            rows.append(item)
    return rows


def summarize(rows):
    if len({row["offer"] for row in rows}) != len(rows):
        raise ValueError("Duplicate offer URL")
    terms = [row["paymentDays"] for row in rows if row["paymentDays"] is not None]
    holds = [row["holdDays"] for row in rows if row.get("holdDays") is not None]
    if any(type(d) is not int or d < 0 for d in terms + holds):
        raise ValueError("Bad day count")
    return dict(offers=len(rows), missing=len(rows) - len(terms), reported=len(terms),
                medianDays=median(terms), over60=sum(d > 60 for d in terms),
                over90=sum(d > 90 for d in terms), profileCount=len(holds),
                medianHold=median(holds), minHold=min(holds), maxHold=max(holds))


if __name__ == "__main__":
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--as-of", help="ISO date for a new extraction")
    arg.add_argument("--pages", type=Path, help="folder containing catalog/ and profiles/")
    args = arg.parse_args()
    if args.pages:
        if not args.as_of:
            arg.error("--pages needs --as-of")
        offers = extract(args.pages)
        print(json.dumps(dict(catalog=BASE, asOf=args.as_of, stats=summarize(offers),
                              offers=offers), indent=2))
    else:
        saved = json.loads(SNAPSHOT.read_text())
        stats = summarize(saved["offers"])
        if saved["catalog"] != BASE or stats != saved["stats"]:
            raise SystemExit("Snapshot totals changed")
        print(json.dumps(stats))
