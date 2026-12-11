# Bid Explainer

**Demo page:** https://pranavgudise.dev/bid-explainer/

Pick one of six real Amazon products and a search term, change the numbers a brand actually knows (margin, repeat orders, days of stock, or a target cost per new customer), and see what a click is worth in each ad placement, the bid that follows, and why in plain words. A chart replays the same bid over two years of the product's real reviews.

## What it found

Prices and written reviews are real; margins, repeat rates and conversion rates are assumptions, the same for every product. Price and costs are held at the 2023 listing price in every month, so only the reviews move the bid.

- The electric foot file's recent written reviews fell from 4.71 to 3.58 stars between June 2022 and June 2023, and its top-of-search bid falls with them, from $0.34 to $0.21.
- Two of the six products lost about a third of their bid in a year from recent reviews alone (the foot file and the electrolyte drops). For both, Claude grouped the year's written 1 and 2 star reviews into themes, each with a quote code checks word for word, and drafted the note a strategist would send the brand (`docs/themes.json`).
- The $7.19 panty liners keep $0.44 per order after Amazon's 8% referral fee and an estimated $3.30 fulfillment fee at the assumed 60% margin, so a top-of-search click is worth $0.06.

## How it works

1. `scripts/prep.py` reads the public Amazon Reviews 2023 files (Health and Personal Care) and keeps, for the six listings in `data/products.json`, the price, lifetime rating and the average rating of each month's trailing six months of reviews (widened until it holds 15 reviews).
2. `docs/engine.js` is the bid math, shared by the page, the scripts and the tests: profit per order, value of a new customer, value of a click per placement, and a stock cut.
3. `scripts/report.js` writes the findings above to `docs/summary.json`.
4. `scripts/low_reviews.py` and `scripts/themes.py` pull the low-star reviews behind the two biggest drops and group them with Claude.
5. `scripts/context.js` and `scripts/ask.py` write the page's "Ask why" answers with Claude (Message Batches API) for each product's default settings. Code checks every number in an answer against the bid math and the house style, retries once, and leaves out anything that still fails. The check covers numbers and style, not reasoning. The workflow `Write Ask why answers and review themes` runs both.

## Run it yourself

```
python3 scripts/prep.py meta_Health_and_Personal_Care.jsonl.gz Health_and_Personal_Care.jsonl.gz docs/data.json
node scripts/report.js
node --test tests/*.test.js && python3 -m pytest -q tests/
python3 scripts/low_reviews.py Health_and_Personal_Care.jsonl.gz data/low_reviews.json foot-file:2022-07:2023-06 electrolyte-drops:2022-07:2023-06
ANTHROPIC_API_KEY=... python3 scripts/themes.py data/low_reviews.json docs/summary.json docs/themes.json
node scripts/context.js && ANTHROPIC_API_KEY=... python3 scripts/ask.py data/ask_context.json docs/answers.json
```

The raw files are not in this repo; download them from the Amazon Reviews 2023 dataset (McAuley Lab, UC San Diego).

## Assumptions

Conversion rates by term type and placement, the rating effect, fulfillment fees, margins, repeat rates and stock are assumptions, the same for every product, and the page lets you change the ones a brand would know. Referral fees follow Amazon's public fee table (Beauty, Health and Personal Care: 8% at $10 or less, 15% above, $0.30 minimum); a device may fall under another fee row. Bids under Amazon's $0.02 minimum pause. Conversion moving with the last six months of written reviews is itself an assumption. The products are real listings, shown by type only.
