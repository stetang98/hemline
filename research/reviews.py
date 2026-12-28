"""Screen a fixed ten-page sample of public Shopify Collabs app ratings.
Only read saved public pages. No request, reviewer identity or review text in output.
"""
import argparse
import datetime
import html
import json
from pathlib import Path
import re

PATTERNS = {
    "commission": r"\bcommissions?\b",
    "partialRefund": r"\bpartial(?:ly)?\s+refund(?:s|ed)?\b",
}


def extract(raw):
    cards = raw.split('data-review-content-id="')[1:]
    if len(cards) != 10:
        raise ValueError("Expected ten public rating cards per page")
    for card in cards:
        code = card.split('"')[0]
        body = re.search(r'data-truncate-review[^>]*>\s*<div[^>]*data-truncate-content-copy[^>]*>(.*?)</div>', card, re.S)
        date = re.search(r'>(?:\s*Edited)?\s*([A-Z][a-z]+ \d{1,2}, 20\d\d)\s*</div>', card)
        if not (re.fullmatch("[0-9]+", code) and body and date):
            raise ValueError("Check review layout and date locale")
        text = " ".join(html.unescape(re.sub("<[^>]+>", " ", body[1])).split())
        yield {
            "id": code, "date": datetime.datetime.strptime(date[1], "%B %d, %Y").date().isoformat(),
            "written": bool(text),
            **{key: bool(re.search(pattern, text, re.I)) for key, pattern in PATTERNS.items()},
        }


def count(records):
    ids = set()
    for row in records:
        if not re.fullmatch(r"\d+", row["id"]) or row["id"] in ids:
            raise ValueError("Invalid or repeated public review ID")
        ids.add(row["id"])
        datetime.date.fromisoformat(row["date"])
        if any(type(row[f]) is not bool for f in ("written", *PATTERNS)):
            raise ValueError("Expected boolean flags")
        if not row["written"] and any(row[f] for f in PATTERNS):
            raise ValueError("A rating without text cannot match")
    if len(ids) != 100:
        raise ValueError("Expected 100 distinct public ratings")
    return {
        "ratings": len(records),
        **{k: sum(r[k] for r in records) for k in ("written", *PATTERNS)},
        "both": [r["id"] for r in records if all(r[k] for k in PATTERNS)],
        "firstDate": min(r["date"] for r in records),
        "lastDate": max(r["date"] for r in records),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", type=Path, help="Saved English pages 1.html through 10.html")
    args = parser.parse_args()
    if args.pages:
        cards = [row for i in range(1, 11) for row in extract((args.pages / f"{i}.html").read_text(encoding="utf-8"))]
        print(json.dumps({"counts": count(cards), "ratings": cards}, indent=2))
    else:
        source = Path(__file__).resolve().parents[1] / "evidence" / "reviews.json"
        snapshot = json.loads(source.read_text(encoding="utf-8"))
        result = count(snapshot["ratings"])
        if result != snapshot["counts"]:
            raise ValueError("Totals differ from the published coding")
        print(json.dumps(result))
