# Store reports of commission after a partial return

Checked on 28 December 2026. These historical reports supplement the [two 2026 Collabs accounts](market.md). We did not test any of these plugins in a live store.

## Corroborated merchant reports

**Affiliates Manager (WooCommerce).** Two threads and the author describe the same gap. Dates are RSS `pubDate` values.

On 30 October 2018 an operator wrote that a partial refund left the commission until the order hit zero, including when only shipping remained. The author replied on 31 October 2018 that a refund reverses the sale-amount commission, excluding shipping, tax, and discount, and did not describe a proportional change. <https://wordpress.org/support/topic/partial-refunds-not-recorded-by-the-plugin-why/>

On 17 September 2021, in a thread opened 13 September 2021, a second operator reported a test: a full refund reversed the commission and a 40 percent item return did not. A 27 September note says no fix followed. On 7 October 2021 the author told the same operator, in a thread opened 6 October, that partial refunds are unsupported. <https://wordpress.org/support/topic/order-with-refund/> and <https://wordpress.org/support/topic/orders-in-woocommerce-partially-refunded/>

Two accounts, three years apart, plus that vendor statement. Current behavior remains untested.

**Affiliates (itthinx), 25 October 2021.** One operator reported a €25 test order, a €10 manual partial refund, and an unchanged commission. A full refund then removed it. The vendor replied the same day that this is expected, and that a partial refund must be edited by hand under Affiliates, then Referrals. <https://www.itthinx.com/topic/refund-an-order-and-adjust-the-commission/> A second merchant is not on the thread.

## Product pages, separate from those reports

Shopify Help, undated, auto-cancels Collabs commission on canceled and fully refunded orders in the hold, and a dispute can pay some orders and cancel others: <https://help.shopify.com/en/manual/promoting-marketing/collabs/merchants/payments>. AffiliateWP, updated 11 October 2026, rejects an unpaid referral on refund and leaves a paid one paid, with no partial-refund rule: <https://affiliatewp.com/docs/woocommerce/>. Ultimate Affiliate Pro’s undated guide keeps a WooCommerce partial refund at the full amount for a manual edit; a later full refund rejects it, and a paid referral stays paid: <https://ultimateaffiliate.pro/affiliate-commission-refunds-chargebacks/>. Coupon Affiliates, updated 6 October 2026, removes commission on a line-item partial refund; an amount with no line items waits for a Pro deduct control. “7,000+ businesses since 2015” is the vendor’s claim: <https://couponaffiliates.com/docs/order-refunded/>.

## Avoid counting duplicates

An [October discussion](https://community.shopify.com/t/how-do-you-handle-collabs-commissions-after-partial-returns/699359) asks how the integration handles partial returns. The question came from a potential tool builder. Comments cite another discussion. We excluded it from the two firsthand Collabs reports.
