// Computes the page's "What the real products show" numbers and writes docs/summary.json.
// Run: node scripts/report.js
const fs = require("fs");
const path = require("path");
const B = require("../docs/engine.js");
const D = require("../docs/data.json");
const DEF = require("../docs/defaults.json");

function bidAt(p, i, over = {}) {
  const st = p.series[i];
  return B.explain(Object.assign({ price: p.price, stars: st.stars, term: p.terms[0], margin: p.margin, goal: "profit",
    targetCac: DEF.targetCac, repeat: p.repeat, daysCover: DEF.daysCover, leadDays: DEF.leadDays }, over));
}
const rows = D.products.map((p) => {
  const n = p.series.length - 1;
  const k = n - 12; // twelve months earlier
  const a = bidAt(p, k), b = bidAt(p, n);
  const noRepeat = bidAt(p, n, { repeat: 0 });
  return {
    id: p.id, name: p.name, price: p.price, lifetime_stars: p.lifetime_stars,
    stars_first: p.series[k].stars, stars_last: p.series[n].stars, month_first: p.series[k].month, month_last: p.series[n].month,
    top_bid_first: a.rows[0].bid, top_bid_last: b.rows[0].bid,
    change_pct: Math.round((b.rows[0].rawBid / a.rows[0].rawBid - 1) * 100),
    profit_per_order: +b.contribution.toFixed(2), top_bid_without_repeats: noRepeat.rows[0].bid,
  };
});
const drop = rows.reduce((x, y) => (y.change_pct < x.change_pct ? y : x));
const thin = rows.reduce((x, y) => (y.profit_per_order < x.profit_per_order ? y : x));
const rep = rows.filter((r) => r.top_bid_without_repeats >= 0.5).map((r) => ({ ...r, lift: r.top_bid_last / r.top_bid_without_repeats - 1 }))
  .reduce((x, y) => (y.lift > x.lift ? y : x));
const out = { rows, biggest_drop: drop, thinnest: thin, repeat_lift: { ...rep, lift_pct: Math.round(rep.lift * 100) } };
fs.writeFileSync(path.join(__dirname, "..", "docs", "summary.json"), JSON.stringify(out, null, 1));
for (const r of rows) console.log(r.id.padEnd(18), r.stars_first, "->", r.stars_last, "$" + r.top_bid_first, "->", "$" + r.top_bid_last, r.change_pct + "%", "profit/order", r.profit_per_order, "no-repeat", r.top_bid_without_repeats);
console.log("drop", drop.id, "thin", thin.id, "repeat", rep.id, Math.round(rep.lift * 100) + "%");
