const test = require("node:test");
const assert = require("node:assert");
const B = require("../docs/engine.js");
const base = { price: 23.8, stars: 4.5, term: { type: "category" }, margin: 0.65, goal: "profit", targetCac: 20, repeat: 0, daysCover: 45, leadDays: 21 };

test("referral fee follows the category's two bands", () => {
  assert.strictEqual(B.referralFee(10), 0.8);
  assert.ok(Math.abs(B.referralFee(20) - 3) < 1e-9);
});
test("profit per order is price minus cost and fees", () => {
  const r = B.explain(base);
  assert.ok(Math.abs(r.contribution - (23.8 - 23.8 * 0.35 - 3.57 - 4.1)) < 1e-9);
});
test("bid equals click value with stock, and placements are ordered", () => {
  const r = B.explain(base);
  assert.ok(Math.abs(r.rows[0].bid - Math.round(r.rows[0].clickValue * 100) / 100) < 1e-9);
  assert.ok(r.rows[0].bid > r.rows[1].bid && r.rows[1].bid > r.rows[2].bid);
});
test("repeat orders raise the bid, a target CAC replaces order value", () => {
  assert.ok(B.explain({ ...base, repeat: 0.5 }).rows[0].bid > B.explain(base).rows[0].bid);
  const c = B.explain({ ...base, goal: "cac", targetCac: 30 });
  assert.strictEqual(c.valuePerOrder, 30);
});
test("stock cut is 1 past lead time, 0 at 3 days, linear between", () => {
  assert.strictEqual(B.stockFactor(30, 21), 1);
  assert.strictEqual(B.stockFactor(3, 21), 0);
  assert.ok(Math.abs(B.stockFactor(12, 21) - 0.5) < 1e-9);
  assert.strictEqual(B.explain({ ...base, daysCover: 2 }).rows[0].bid, 0);
});
test("lower recent rating lowers the bid; losing products bid zero", () => {
  assert.ok(B.explain({ ...base, stars: 3.5 }).rows[0].bid < B.explain(base).rows[0].bid);
  assert.strictEqual(B.explain({ ...base, price: 7, margin: 0.2 }).rows[0].bid, 0);
});
test("bids under Amazon's $0.02 minimum pause; referral fee has a $0.30 floor", () => {
  const r = B.explain({ ...base, price: 7.19, margin: 0.6, repeat: 0.5, daysCover: 4 });
  assert.ok(r.rows.some((x) => x.paused && x.bid === 0));
  assert.strictEqual(B.referralFee(2), 0.3);
});
test("Campaign Manager view: base is rest of search, top of search is a percent increase", () => {
  const r = B.explain(base);
  assert.strictEqual(r.base, r.rows[1].bid);
  assert.strictEqual(r.topAdj, Math.round((r.rows[0].bid / r.rows[1].bid - 1) * 100));
});
