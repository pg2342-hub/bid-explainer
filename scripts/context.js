// Writes data/ask_context.json: the numbers each "Ask why" answer may use, per product,
// at the page's default settings. Run: node scripts/context.js
const fs = require("fs");
const path = require("path");
const B = require("../docs/engine.js");
const D = require("../docs/data.json");
const DEF = require("../docs/defaults.json");

function state(p, over = {}) {
  const last = p.series[p.series.length - 1];
  return Object.assign({ price: p.price, stars: last.stars, term: p.terms[0], margin: p.margin, goal: "profit",
    targetCac: DEF.targetCac, repeat: p.repeat, daysCover: DEF.daysCover, leadDays: DEF.leadDays }, over);
}
function brief(s, r) {
  return {
    price: s.price, stars_last_6_months: s.stars, term: s.term.text, term_type: s.term.type,
    margin_before_amazon_fees_pct: Math.round(s.margin * 100), product_cost: +r.cogs.toFixed(2), amazon_referral_fee: +r.ref.toFixed(2),
    fulfillment_fee_estimate: +r.ful.toFixed(2), profit_per_order: +r.contribution.toFixed(2),
    chance_each_order_is_followed_by_another_pct: Math.round(s.repeat * 100), orders_per_new_customer_in_a_year: +r.ltv.toFixed(2), value_per_new_customer: +r.valuePerOrder.toFixed(2),
    days_of_stock: s.daysCover, reorder_lead_days: s.leadDays, stock_multiplier: +r.stock.toFixed(2),
    placements: r.rows.map((x) => ({ placement: x.label.toLowerCase(), expected_conversion_rate_pct: +(x.cvr * 100).toFixed(1), value_per_click: +x.clickValue.toFixed(2), bid: x.paused ? "pause (under Amazon's $0.02 minimum)" : x.bid })),
    campaign_manager: { base_bid: r.base, top_of_search_increase_pct: r.topAdj },
  };
}
const out = D.products.map((p) => {
  const s = state(p), r = B.explain(s);
  const first = p.series[p.series.length - 13]; // twelve months earlier
  const s0 = state(p, { stars: first.stars }), r0 = B.explain(s0);
  const sLow = state(p, { daysCover: 10 }), rLow = B.explain(sLow);
  return {
    id: p.id, name: p.name, kind: p.kind,
    now: { month: p.series[p.series.length - 1].month, ...brief(s, r) },
    earlier: { month: first.month, ...brief(s0, r0) },
    low_stock: brief(sLow, rLow),
    lifetime_stars: p.lifetime_stars,
  };
});
fs.writeFileSync(path.join(__dirname, "..", "data", "ask_context.json"), JSON.stringify(out, null, 1));
console.log("wrote", out.length, "products");
