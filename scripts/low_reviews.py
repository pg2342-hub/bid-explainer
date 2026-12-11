"""Pull the written 1 and 2 star reviews for chosen products and months into data/low_reviews.json.

    python3 scripts/low_reviews.py Health_and_Personal_Care.jsonl.gz data/low_reviews.json foot-file:2022-07:2023-06 electrolyte-drops:2022-07:2023-06
"""
import datetime as dt
import gzip
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
products = {p["id"]: p for p in json.loads((root / "data" / "products.json").read_text())}
specs = [a.split(":") for a in sys.argv[3:]]
by_asin = {products[i]["asin"]: (i, lo, hi) for i, lo, hi in specs}
out = {i: {"from": lo, "to": hi, "low": [], "all_in_window": 0} for i, lo, hi in specs}
with gzip.open(sys.argv[1], "rt") as f:
    for line in f:
        d = json.loads(line)
        hit = by_asin.get(d["parent_asin"])
        if not hit:
            continue
        pid, lo, hi = hit
        m = dt.datetime.fromtimestamp(d["timestamp"] / 1000, dt.timezone.utc).strftime("%Y-%m")
        if not lo <= m <= hi:
            continue
        out[pid]["all_in_window"] += 1
        if d["rating"] <= 2:
            out[pid]["low"].append({"id": f'{pid}-{len(out[pid]["low"]) + 1}', "month": m, "stars": d["rating"],
                                    "title": d["title"], "text": d["text"][:1200]})
Path(sys.argv[2]).write_text(json.dumps(out, indent=1))
for k, v in out.items():
    print(k, v["all_in_window"], "reviews,", len(v["low"]), "at 1-2 stars")
