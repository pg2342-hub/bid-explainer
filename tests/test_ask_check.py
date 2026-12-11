import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import ask

def test_numbers_must_come_from_the_json():
    ctx = {"now": {"price": 16.99, "placements": [{"bid": 0.21, "conversion_rate_pct": 7.5}]}, "earlier": {"month": "2021-07"}}
    allowed = ask.fmt_allowed(ctx)
    assert ask.check_numbers("At $16.99 the bid is $0.21 and 7.5% buy, as in 2021.", allowed) == []
    assert ask.check_numbers("The bid fell 38% to $0.20.", allowed) == ["38%", "$0.20"]

def test_style_rules():
    assert ask.style_problems("Fine sentence.") == []
    assert "contains a colon" in ask.style_problems("Note: this")
