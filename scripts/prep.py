"""Build docs/data.json from the public Amazon Reviews 2023 files (Health and Personal Care).

    python3 scripts/prep.py meta_Health_and_Personal_Care.jsonl.gz Health_and_Personal_Care.jsonl.gz docs/data.json

For each product in data/products.json it keeps the list price (a 2023 snapshot), the lifetime star
rating and rating count, and, for every month from FIRST to LAST, the number of written reviews and the
average rating of the written reviews from the trailing six months (widened, up to MAX_WINDOW months,
until it holds MIN_REVIEWS; a month that still falls short stops the build).
"""
from __future__ import annotations

import datetime as dt
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

FIRST, LAST = "2022-01", "2023-06"
MAX_WINDOW = 12
MIN_REVIEWS = 15


def months(first: str, last: str) -> list[str]:
    y, m = map(int, first.split("-"))
    out = []
    while f"{y:04d}-{m:02d}" <= last:
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def month_of(ts_ms: int) -> str:
    return dt.datetime.fromtimestamp(ts_ms / 1000, dt.timezone.utc).strftime("%Y-%m")


def trailing(by_month: dict[str, list[float]], month: str, window: int = 6, min_n: int = MIN_REVIEWS):
    """Average rating of reviews in the `window` months ending at `month`, widened until min_n reviews."""
    w = window
    while True:
        lo = months("2000-01", month)[-w]  # calendar months, not just months with reviews
        vals = [r for m, rs in by_month.items() if lo <= m <= month for r in rs]
        if len(vals) >= min_n or w >= MAX_WINDOW:
            return (sum(vals) / len(vals) if vals else None), len(vals), w
        w += 1


def build(meta_path: str, reviews_path: str, products: list[dict]) -> dict:
    want = {p["asin"]: p for p in products}
    meta = {}
    with gzip.open(meta_path, "rt") as f:
        for line in f:
            d = json.loads(line)
            if d["parent_asin"] in want:
                meta[d["parent_asin"]] = d
    revs: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    with gzip.open(reviews_path, "rt") as f:
        for line in f:
            d = json.loads(line)
            if d["parent_asin"] in want:
                revs[d["parent_asin"]][month_of(d["timestamp"])].append(float(d["rating"]))
    span = months(FIRST, LAST)
    out = []
    for p in products:
        m = meta[p["asin"]]
        series = []
        for mo in span:
            avg, n, w = trailing(revs[p["asin"]], mo)
            if n < MIN_REVIEWS:
                raise SystemExit(f'{p["id"]} {mo}: only {n} reviews in {w} months')
            series.append({"month": mo, "reviews": len(revs[p["asin"]].get(mo, [])),
                           "stars": round(avg, 2), "window_reviews": n, "window_months": w})
        out.append({**p, "price": float(m["price"]), "lifetime_stars": m["average_rating"],
                    "lifetime_reviews": m["rating_number"], "series": series})
    return {"source": "Amazon Reviews 2023, Health and Personal Care (McAuley Lab)",
            "first": FIRST, "last": LAST, "min_reviews": MIN_REVIEWS, "products": out}


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    products = json.loads((root / "data" / "products.json").read_text())
    data = build(sys.argv[1], sys.argv[2], products)
    Path(sys.argv[3]).write_text(json.dumps(data, indent=1))
    for p in data["products"]:
        s = p["series"]
        print(f'{p["id"]:18} ${p["price"]:6.2f}  stars {s[0]["stars"]} -> {s[-1]["stars"]}  min {min(x["stars"] for x in s)}')
