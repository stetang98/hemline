"""Convert a synthetic ShipHero snapshot and local aliases to desk CSV offline."""

import csv
import json
import re
import sys


HEADER = ["partner_order_id", "partner_line_item_id", "order", "line"]
ALIAS = re.compile(r"[A-Z][0-9]{1,8}")


def read_master(source):
    rows = csv.reader(source, strict=True)
    if next(rows, None) != HEADER:
        raise ValueError
    master, orders, reverse = {}, {}, {}
    aliases, source_ids = set(), set()
    for partner, item, order, line in rows:
        if not all(key and key.isprintable() and key == key.strip() for key in (partner, item)):
            raise ValueError
        if not ALIAS.fullmatch(order) or not ALIAS.fullmatch(line):
            raise ValueError
        # Do not split one order or merge distinct orders in the desk's totals.
        if orders.setdefault(partner, order) != order:
            raise ValueError
        if reverse.setdefault(order, partner) != partner:
            raise ValueError
        if (partner, item) in master or (order, line) in aliases or len(master) >= 10_000:
            raise ValueError
        master[partner, item] = order, line
        aliases.add((order, line))
        source_ids.update((partner.upper(), item.upper()))
    if not master or any(alias in source_ids for pair in aliases for alias in pair):
        raise ValueError
    return master


def unique_object(pairs):
    # The default JSON decoder silently keeps the last occurrence of a key.
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError
    return obj


def reject_constant(_):
    raise ValueError


def desk_csv(master, observations):
    if not isinstance(observations, list):
        raise ValueError
    receipts = {}
    for observation in observations:
        if not isinstance(observation, dict) or observation.keys() != {"webhook", "receipt_days"}:
            raise ValueError
        body, days = observation["webhook"], observation["receipt_days"]
        if body["webhook_type"] != "Return Update" or not isinstance(days, dict):
            raise ValueError
        items = body["items"]
        if not isinstance(items, list) or not items or len(items) != len(days):
            raise ValueError
        for item in items:
            line = item["partner_line_item_id"]
            key = body["partner_order_id"], line
            if key not in master or key in receipts or line not in days:
                raise ValueError
            units, received = item["quantity"], item["quantity_received"]
            if type(units) is not int or units != 1:
                raise ValueError
            if type(received) is not int or received not in (0, 1):
                raise ValueError
            day = days[line]
            if received:
                if type(day) is not int or not 0 <= day <= 365:
                    raise ValueError
            elif day is not None:
                raise ValueError
            receipts[key] = "" if day is None else str(day)

    # A missing line cannot establish absence of a receipt. Emit only a complete batch.
    if receipts.keys() != master.keys():
        raise ValueError
    return "order,line,receipt_day\n" + "".join(
        f"{order},{line},{receipts[key]}\n" for key, (order, line) in master.items()
    )


def main(args):
    if len(args) != 2:
        print("Usage: python3 research/shiphero.py aliases.csv observations.json", file=sys.stderr)
        return 2
    stage = "alias table"
    try:
        with open(args[0], encoding="utf-8-sig", newline="") as source:
            master = read_master(source)
        stage = "observations and coverage"
        with open(args[1], encoding="utf-8-sig") as source:
            batch = json.load(source, object_pairs_hook=unique_object, parse_constant=reject_constant)
        output = desk_csv(master, batch)
    except (OSError, csv.Error, ValueError, KeyError, TypeError, RecursionError):
        # File, parser and lookup errors can contain paths or source values.
        print(f"Cannot verify {stage}. No desk CSV produced.", file=sys.stderr)
        return 1
    sys.stdout.write(output)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
