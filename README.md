# Bid Explainer

**Demo page:** https://pranavgudise.dev/bid-explainer/

Pick one of six real Amazon products and a search term, change the numbers a brand actually knows (margin, repeat orders, days of stock, or a target cost per new customer), and see what a click is worth in each ad placement, the bid that follows, and why in plain words. A chart replays the same bid over two years of the product's real reviews.

## What it found

With the same assumptions for every product:

- The electric foot file's recent reviews fell from 4.75 to 3.58 stars between July 2021 and June 2023, and its top-of-search bid falls with them, from $0.34 to $0.21. Nothing in the account changed; the reviews did.
- The $7.19 panty liners keep $0.44 per order after Amazon's 8% referral fee and an estimated $3.30 fulfillment fee, so a top-of-search click is worth $0.06. Their recent reviews average 3.55 stars against 4.6 lifetime.
- Counting repeat orders moves the fish oil's top-of-search bid from $0.89 to $1.61 (+81%).

## How it works

1. `scripts/prep.py` reads the public Amazon Reviews 2023 files (Health and Personal Care) and keeps, for the six listings in `data/products.json`, the price, lifetime rating and the average rating of each month's trailing six months of reviews (widened until it holds 15 reviews).
2. `docs/engine.js` is the bid math, shared by the page, the scripts and the tests: profit per order, value of a new customer, value of a click per placement, and a stock cut.
3. `scripts/report.js` writes the findings above to `docs/summary.json`.
4. `scripts/context.js` and `scripts/ask.py` write the page's "Ask why" answers with Claude (Message Batches API) for each product's default settings. Code checks every number in an answer against the bid math and the house style, retries once, and leaves out anything that still fails. The workflow `Write Ask why answers` runs them.

## Run it yourself

```
python3 scripts/prep.py meta_Health_and_Personal_Care.jsonl.gz Health_and_Personal_Care.jsonl.gz docs/data.json
node scripts/report.js
node --test tests/*.test.js && python3 -m pytest -q tests/
node scripts/context.js && ANTHROPIC_API_KEY=... python3 scripts/ask.py data/ask_context.json docs/answers.json
```

The raw files are not in this repo; download them from the Amazon Reviews 2023 dataset (McAuley Lab, UC San Diego).

## Assumptions

Conversion rates by term type and placement, the rating effect, fulfillment fees, margins, repeat rates and stock are assumptions, the same for every product, and the page lets you change the ones a brand would know. Referral fees follow Amazon's public fee table for the category. The products are real listings, shown by type only.
