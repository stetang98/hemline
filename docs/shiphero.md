# Turn a synthetic ShipHero update into desk CSV

An agency can rehearse the [payout review](market.md) offline with Python 3.9+ and two local UTF-8 files. Use invented data only. This example makes no API calls and cannot authenticate a webhook, verify physical receipt or approve a payout.

**1. Prepare `aliases.csv` before reviewing returns.** List every expected unit for one shop, using the same random aliases as the shop CSV. Each partner order maps to one distinct order alias. Line IDs and line aliases are unique within an order. Use one uppercase ASCII letter followed by 1–8 digits per alias. Never encode names or source IDs in aliases.

```csv
partner_order_id,partner_line_item_id,order,line
Sample #81,unit-x,A1,F1
Sample #81,unit-y,A1,F2
```

**2. Prepare `observations.json` for one export cutoff.** ShipHero’s [Return Update example](https://developer.shiphero.com/webhooks/return-update-webhook/) places the partner order on the body and the partner line and both counts on each item. The example shows no per-line receipt timestamp. The array, `webhook` wrapper and `receipt_days` map below are local additions. Inside `webhook` only the required fields are shown.

```json
[
  {
    "webhook": {
      "webhook_type": "Return Update",
      "partner_order_id": "Sample #81",
      "items": [
        {"partner_line_item_id": "unit-y", "quantity": 1, "quantity_received": 0},
        {"partner_line_item_id": "unit-x", "quantity": 1, "quantity_received": 1}
      ]
    },
    "receipt_days": {"unit-x": 4, "unit-y": null}
  }
]
```

Each item needs integer `quantity` of 1 and `quantity_received` of 0 or 1. Key each observation’s days by its partner line IDs. For each received unit, supply the independently verified whole day since funding (0–365). Day zero is funding. Never infer a day from creation time or delivery of the webhook. For an explicit received count of zero, supply `null` to leave the CSV cell blank. This means no receipt recorded as of export.

**3. Run from the repository root.** The adapter prints the complete [desk CSV](../src/reconcile.ts) to standard output in master order.

```sh
python3 -B research/shiphero.py aliases.csv observations.json
```

```csv
order,line,receipt_day
A1,F1,4
A1,F2,
```

Use a reviewed snapshot of 1–10,000 units. Repeated events, missing or extra pairs, conflicting mappings, unsupported counts and inconsistent days stop the run with a generic error and no CSV. If a line never appeared in an update, resolve the gap separately. Do not fabricate a zero. Run the [synthetic tests](../research/test_shiphero.py) with `python3 -B -m unittest research.test_shiphero`.
