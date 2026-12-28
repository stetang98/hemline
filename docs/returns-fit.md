# Matching a store refund to a warehouse line

A shop that already uses a returns warehouse can read its refund lines and the warehouse receipt. These APIs publish no shared line id and no two-party approval of that line. Pages were read on 28 December 2026. No live shop was queried.

## Store refund

A Shopify [Return](https://shopify.dev/docs/api/admin-graphql/latest/objects/Return) is the buyer’s intent to send items back. It exposes `refunds`, `returnLineItems`, and `reverseFulfillmentOrders`. A [ReturnLineItem](https://shopify.dev/docs/api/admin-graphql/latest/objects/ReturnLineItem) has `quantity`, `processableQuantity`, `processedQuantity`, `refundableQuantity`, `refundedQuantity`, and `fulfillmentLineItem`. A [RefundLineItem](https://shopify.dev/docs/api/admin-graphql/latest/objects/RefundLineItem) has `lineItem`, `quantity`, `location`, `restocked`, and `restockType`. The caller sets `CANCEL`, `NO_RESTOCK`, or `RETURN`. `LEGACY_RESTOCK` is rejected on create. The [REST refund resource](https://shopify.dev/docs/api/admin-rest/latest/resources/refund) says restock type `return` adds that quantity to available inventory when the refund is created.

From API `2025-07`, [`returnProcess`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/returnProcess) takes return-line dispositions and an optional `financialTransfer.issueRefund` in one mutation. The [changelog](https://shopify.dev/changelog/posts/returns-processing-api) calls that one step for disposition and money. The app needs `write_returns`. [`reverseFulfillmentOrderDispose`](https://shopify.dev/docs/apps/build/orders-fulfillment/returns-apps/manage-reverse-fulfillment-orders) runs with no `reverseDelivery` attached. Each unit is disposed once, and the app cannot edit it. Types are `MISSING`, `NOT_RESTOCKED`, `PROCESSING_REQUIRED`, and `RESTOCKED`. That guide says `RESTOCKED` increments available inventory.

## Warehouse receipt

[ShipBob’s returns guide](https://developer.shipbob.com/guides/returns) says ShipBob moves the goods and the merchant’s system handles the refund. The join is a merchant-chosen `reference_id`, one immutable string per return. Create sends `inventory.id`, `quantity`, and one `requested_action`. The [2.0 create page](https://developer.shipbob.com/api/2.0/returns/create-return-order) rejects a repeated `inventory_id`, allows one requested action per inventory item, and requires that action for every unit of the item in the box. One box is one return. A return in `Processing` or `Completed` cannot be changed. The guide maps a Shopify variant id to `inventory.id` with `GET /1.0/product?referenceids={shopify-variantId}`. A later read can include `action_taken[].action`, `action_reason`, and `quantity_processed` ([get returns](https://developer.shipbob.com/api/2025-07/returns/get-return-orders), [2026-07 schema](https://developer.shipbob.com/api/returns/create-return-order.md)). That schema allows `Default`, `Restock`, `Quarantine`, `Dispose`, and `Donation`. The guide FAQ omits `Donation`. Named statuses are `AwaitingArrival`, `Arrived`, `Processing`, `Completed`, and `Cancelled`.

[ShipHero’s returns flow](https://developer.shiphero.com/flows/returns/) says `partner_order_id` should match the Shopify order id when the order came from Shopify. A [ReturnLineItem](https://developer.shiphero.com/schema/types/return-line-item.html) has `quantity`, `quantity_received`, `restock`, `condition`, and ShipHero’s `line_item_id`. The published [Return Update](https://developer.shiphero.com/webhooks/return-update-webhook/) body includes those quantities plus `partner_line_item_id` and `partner_order_id`. The sample line id is a free string. [`display_issue_refund`](https://developer.shiphero.com/schema/types/return.html) only controls the refund form. Type-page examples are placeholders, so only field names are used.

## A practical map

| Store field | Warehouse field | Documented key | Where the match stops |
| --- | --- | --- | --- |
| `RefundLineItem.lineItem`, `quantity` | ShipHero `quantity`, `quantity_received` | `partner_order_id` should equal the Shopify order id | No refund id on the receipt. `display_issue_refund` is a form flag. `quantity_received` may stay 0. |
| `ReturnLineItem.refundedQuantity` | ShipBob `inventory.quantity`, `action_taken.quantity_processed` | Merchant `reference_id`; variant id to `inventory.id` | Refunds stay outside ShipBob. One inventory id and one requested action per box. `reference_id` is per return. |
| `returnProcess` disposition `quantity`, `dispositionType` | Optional `financialTransfer.issueRefund` on that call | `returnId`, `ReturnLineItem.id` | One `write_returns` app writes both. A disposition needs no delivery and cannot be edited. `RESTOCKED` and restock type `return` can each add available inventory. |

## Strongest counterexample

A store already on ShipBob and Shopify `returnProcess` has no warehouse receipt that second-approves a refund line. ShipBob leaves the refund to the merchant. Create rejects a second row for the same `inventory_id`, so two refund lines for one variant stay one warehouse row. Shopify lets one app set the disposition and the refund together. Neither API publishes a line id a separate returns desk must sign before a cutoff. Comparing `quantity_processed` or `quantity_received` with `RefundLineItem.quantity` is new work.

## This demo

The [joint flow](../joint/src/lib.rs) separates the store claim from the warehouse decision. The [local importer](../src/joint/returns.ts) projects selected fields from a ShipHero [Return Update](https://developer.shiphero.com/webhooks/return-update-webhook/). It assumes someone already mapped the partner order and each partner line to one fee. The sample reverses row order. A line with quantity one and received count one is proposed for confirmation. Foreign or duplicate IDs and unsupported quantities reject the file. Only the desk operator’s signed approval reaches Stellar. A matching store vote is necessary to recover a fee before its deadline.

The sample IDs are synthetic. The importer cannot authenticate a webhook, resolve multi-unit returns or infer the mapping from Shopify. Both keys could still have the same owner. There is no warehouse integration or merchant pilot. The [earlier store-only flow](../offers/src/lib.rs) uses a separate contract where the store can void a fee alone.
