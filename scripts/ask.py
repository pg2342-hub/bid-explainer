"""Write the page's "Ask why" answers with Claude, then check every number in them.

    ANTHROPIC_API_KEY=... python3 scripts/ask.py data/ask_context.json docs/answers.json

One batch request per product and question (Message Batches API, shared instructions cached).
An answer is kept only if every number in it is one the bid math produced (check_numbers).
A failed answer is retried once with the failure named; if it fails again it is left out and
the page shows the code-written breakdown alone.
"""
from __future__ import annotations

import json
import re
import sys
import time

MODEL = "claude-opus-5-5"

QUESTIONS = [
    ("why", "Why is the bid what it is?"),
    ("placements", "Why do we bid less on product pages than at the top of search?"),
    ("change", "Why is the bid different from {earlier_month}?"),
    ("repeat", "How do repeat orders change the bid?"),
    ("stock", "What happens to the bid when stock runs low?"),
]

SYSTEM = """You explain Amazon ad bids to the marketing director of a consumer brand. The bid comes from simple math:
profit per order = price - product cost - Amazon referral fee - fulfillment fee.
value of a new customer = profit per order x orders a new customer places in a year (repeat orders need no ad).
value of a click = conversion rate x value of a new customer, and the bid equals the value of a click
(in a second-price auction you then pay a bit less than you bid). Conversion depends on the term type, the
placement and the star rating of the last six months of reviews. When stock will run out before a reorder
arrives, the bid is cut, down to zero at 3 days left.

Rules:
- Answer the question in 2 to 4 short sentences of plain English, as the brand's ad strategist would in Slack.
  "You" is the brand. "We" is the strategist's team, which sets the bids. Say "your stock", never "we have".
- Conversion rates are what the model expects, not measured, so say "we expect" or "about", never "shoppers convert at".
- Write placements in lower case (top of search, rest of search, product pages), percentages with a % sign,
  and compound numbers with a hyphen (21-day). Do not describe a share with words like most or half; use the numbers.
- Price and costs are held at today's values in every month; only the review rating moves.
- Use only numbers that appear in the JSON you are given, written the same way (dollars with 2 decimals,
  percentages as given). Do not compute new numbers. Do not round.
- No headings, no bullet points, no colons, no dashes used as punctuation, no exclamation marks.
- Do not invent facts about the market, competitors or the brand."""


def fmt_allowed(ctx: dict) -> set[float]:
    vals: set[float] = set()

    def walk(x):
        if isinstance(x, bool):
            return
        if isinstance(x, (int, float)):
            vals.add(round(float(x), 2))
            vals.add(round(float(x) * 100, 1))  # rates written as percentages
        elif isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
        elif isinstance(x, str) and re.fullmatch(r"\d{4}-\d{2}", x):
            vals.add(float(x[:4]))
            vals.add(float(x[5:]))

    walk(ctx)
    vals.update({3.0})  # the "3 days left" rule in the instructions
    return vals


NUM = re.compile(r"(?<![\w.])\$?(\d+(?:,\d{3})*(?:\.\d+)?)%?")


def check_numbers(text: str, allowed: set[float]) -> list[str]:
    bad = []
    for m in NUM.finditer(text):
        v = float(m.group(1).replace(",", ""))
        if not any(abs(v - a) < 0.006 for a in allowed):
            bad.append(m.group(0))
    return bad


def style_problems(text: str) -> list[str]:
    out = []
    if not text.rstrip().endswith((".", "?")):
        out.append("does not end with a full sentence")
    if ":" in text:
        out.append("contains a colon")
    if "—" in text or "–" in text or " - " in text:
        out.append("contains a dash")
    if "!" in text:
        out.append("contains an exclamation mark")
    return out


def prompt_for(prod: dict, qkey: str, q: str) -> tuple[str, dict]:
    ctx = {"product": prod["name"], "kind": prod["kind"], "now": prod["now"]}
    if qkey == "change":
        ctx["earlier"] = prod["earlier"]
        q = q.format(earlier_month=month_name(prod["earlier"]["month"]))
    if qkey == "stock":
        ctx["if_10_days_of_stock_left"] = prod["low_stock"]
    return q, ctx


def month_name(ym: str) -> str:
    y, m = ym.split("-")
    return ["January", "February", "March", "April", "May", "June", "July", "August", "September",
            "October", "November", "December"][int(m) - 1] + " " + y


def run_batch(client, items):
    reqs = [{"custom_id": cid, "params": {
        "model": MODEL, "max_tokens": 2000,
        "system": [{"type": "text", "text": SYSTEM, "cache_control": {"type": "ephemeral"}}],
        "messages": [{"role": "user", "content": user}]}} for cid, user in items]
    b = client.messages.batches.create(requests=reqs)
    while True:
        b = client.messages.batches.retrieve(b.id)
        if b.processing_status == "ended":
            break
        time.sleep(15)
    out = {}
    for r in client.messages.batches.results(b.id):
        if r.result.type == "succeeded" and r.result.message.stop_reason == "end_turn":
            out[r.custom_id] = "".join(c.text for c in r.result.message.content if c.type == "text").strip()
    return out


def main(ctx_path: str, out_path: str) -> None:
    import anthropic
    import os

    client = anthropic.Anthropic()
    prods = json.load(open(ctx_path))
    prior = json.load(open(out_path)).get("answers", {}) if os.path.exists(out_path) else {}
    jobs = {}
    for p in prods:
        for qkey, q in QUESTIONS:
            question, ctx = prompt_for(p, qkey, q)
            cid = f"{p['id']}__{qkey}"
            jobs[cid] = (question, ctx, fmt_allowed(ctx))
    kept = {}
    for cid, (q, ctx, allowed) in list(jobs.items()):
        a = prior.get(cid, {}).get("answer", "")
        if a and prior[cid].get("question") == q and not check_numbers(a, allowed) and not style_problems(a):
            kept[cid] = prior[cid]  # still valid: no new call
    user = {cid: f"Numbers:\n{json.dumps(ctx, indent=1)}\n\nQuestion from the brand: {q}" for cid, (q, ctx, _) in jobs.items()}
    todo = [(cid, u) for cid, u in user.items() if cid not in kept]
    answers = run_batch(client, todo) if todo else {}
    failed = {}
    for cid, (q, ctx, allowed) in jobs.items():
        if cid in kept:
            continue
        a = answers.get(cid, "")
        probs = [f"number not in the JSON: {x}" for x in check_numbers(a, allowed)] + style_problems(a)
        if a and not probs:
            kept[cid] = {"question": q, "answer": a, "tries": 1}
        else:
            failed[cid] = probs or ["no answer"]
    if failed:
        retry = [(cid, user[cid] + f"\n\nA first draft broke the rules ({'; '.join(failed[cid])}). Write it again.") for cid in failed]
        again = run_batch(client, retry)
        for cid in list(failed):
            q, ctx, allowed = jobs[cid]
            a = again.get(cid, "")
            probs = [f"number not in the JSON: {x}" for x in check_numbers(a, allowed)] + style_problems(a)
            if a and not probs:
                kept[cid] = {"question": q, "answer": a, "tries": 2}
                del failed[cid]
            else:
                failed[cid] = probs or ["no answer"]
    json.dump({"model": MODEL, "answers": kept, "held_back": failed}, open(out_path, "w"), indent=1)
    print(f"kept {len(kept)} of {len(jobs)}; held back {len(failed)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
