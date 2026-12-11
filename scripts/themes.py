"""Read the written 1 and 2 star reviews behind a rating drop, group them into themes, and draft the
note a strategist would send the brand. Every quote must appear word for word in the review it cites.

    ANTHROPIC_API_KEY=... python3 scripts/themes.py data/low_reviews.json docs/summary.json docs/themes.json
"""
from __future__ import annotations

import json
import re
import sys
import time

sys.path.insert(0, __import__("os").path.dirname(__file__))
from ask import MODEL, check_numbers, fmt_allowed, style_problems  # noqa: E402

TOOL = {
    "name": "report",
    "description": "Themes in the low-star reviews, and a note to the brand.",
    "input_schema": {
        "type": "object",
        "properties": {
            "themes": {"type": "array", "maxItems": 4, "items": {"type": "object", "properties": {
                "theme": {"type": "string", "description": "A few plain words, e.g. 'Battery dies after a few weeks'"},
                "review_ids": {"type": "array", "items": {"type": "string"}},
                "quote": {"type": "string", "description": "Under 20 words, copied exactly from one of those reviews"},
                "quote_review_id": {"type": "string"}},
                "required": ["theme", "review_ids", "quote", "quote_review_id"]}},
            "note": {"type": "string", "description": "3 or 4 sentences to the brand's marketing director"},
        },
        "required": ["themes", "note"],
    },
}

SYSTEM = """You help an ad strategist investigate why a product's recent star rating fell. You get every written
1 and 2 star review from the window, with ids. Group them into at most 4 themes by what went wrong; a review
can sit in one theme only, and reviews that fit no theme stay out. For each theme give one short quote copied
exactly from one of its reviews.

Then write the note the strategist sends the brand's marketing director: what changed (use the numbers given),
what the reviews say, what it does to the ad bid, and one recommended action that sits with the brand rather
than with ads. Always answer by calling the report tool. Write dollar amounts with a $ sign. When you say how many reviews
say something, give the theme's count (for example 11 of the 24); never use words like most, many or majority. Use only numbers from the JSON you are given, written the same way. 3 or 4 sentences, plain
English, no colons, no dashes as punctuation, no exclamation marks, no lists."""


def norm(t: str) -> str:
    t = re.sub(r"<br\s*/?>", " ", t)
    return re.sub(r"\s+", " ", t).strip().lower()


def check(rep: dict, reviews: list[dict], allowed: set[float], facts_dollars: dict) -> list[str]:
    by_id = {r["id"]: r for r in reviews}
    seen, probs = set(), []
    for th in rep["themes"]:
        for i in th["review_ids"]:
            if i not in by_id:
                probs.append(f"unknown review id {i}")
            if i in seen:
                probs.append(f"review {i} in two themes")
            seen.add(i)
        src = by_id.get(th["quote_review_id"])
        if th["quote_review_id"] not in th["review_ids"] or not src:
            probs.append(f"quote for '{th['theme']}' cites a review outside its theme")
        elif norm(th["quote"].strip('"')) not in norm(src["title"] + " " + src["text"]) and norm(th["quote"].strip('"')) not in norm(src["text"]):
            probs.append(f"quote not found word for word: {th['quote']}")
        if len(th["quote"].split()) > 20:
            probs.append("quote over 20 words")
    # theme sizes are checked against real review ids above, so the note may cite them
    allowed = allowed | {float(len(th["review_ids"])) for th in rep["themes"]}
    probs += [f"number not in the JSON: {x}" for x in check_numbers(rep["note"], allowed)]
    probs += style_problems(rep["note"])
    if re.search(r"\b(most|many|majority)\b", rep["note"], re.I):
        probs.append("uses most, many or majority instead of a count")
    for k in ("price", "top_of_search_bid_from", "top_of_search_bid_to"):
        v = f"{facts_dollars[k]:.2f}"
        if re.search(r"(?<![$\d.])" + re.escape(v), rep["note"]):
            probs.append(f"{v} written without a $ sign")
    return probs


def main(low_path: str, summary_path: str, out_path: str) -> None:
    import anthropic

    client = anthropic.Anthropic()
    low = json.load(open(low_path))
    rows = {r["id"]: r for r in json.load(open(summary_path))["rows"]}
    out = {}
    try:
        prev = json.load(open(out_path))
    except (OSError, ValueError):
        prev = {}
    for pid, block in low.items():
        r = rows[pid]
        facts = {"product": r["name"], "price": r["price"], "from_month": r["month_first"], "to_month": r["month_last"],
                 "stars_from": r["stars_first"], "stars_to": r["stars_last"], "top_of_search_bid_from": r["top_bid_first"],
                 "top_of_search_bid_to": r["top_bid_last"], "bid_change_pct": r["change_pct"],
                 "written_reviews_in_window": block["all_in_window"], "one_and_two_star_reviews": len(block["low"])}
        allowed = fmt_allowed(facts) | {abs(float(facts["bid_change_pct"])), 1.0, 2.0}  # 1 and 2 star
        if prev.get(pid, {}).get("note") and prev[pid]["facts"] == facts:
            out[pid] = prev[pid]
            print(pid, "kept")
            continue
        user = json.dumps({"facts": facts, "reviews": block["low"]}, indent=1)
        msgs = [{"role": "user", "content": user}]
        for attempt in (1, 2):
            resp = client.messages.create(model=MODEL, max_tokens=4000, system=SYSTEM, tools=[TOOL],
                                          tool_choice={"type": "auto"}, messages=msgs)
            rep = next((c.input for c in resp.content if c.type == "tool_use"), {"themes": [], "note": ""})
            probs = check(rep, block["low"], allowed, facts) if rep["themes"] else ["did not call the report tool"]
            if not probs:
                break
            msgs = [{"role": "user", "content": user + f"\n\nA first answer broke the rules ({'; '.join(probs)}). Answer again."}]
        by_id = {x["id"]: x for x in block["low"]}
        out[pid] = {"facts": facts, "tries": attempt, "problems": probs, "note": rep["note"] if not probs else None,
                    "themes": [{**t, "count": len(t["review_ids"]), "quote_month": by_id.get(t["quote_review_id"], {}).get("month")}
                               for t in rep["themes"]] if not probs else []}
        print(pid, "ok" if not probs else probs)
        time.sleep(1)
    json.dump(out, open(out_path, "w"), indent=1)


if __name__ == "__main__":
    main(*sys.argv[1:4])
