// Bid math for one product, one search term and one placement.
// Pure functions, shared by the page (docs/) and node (scripts/, tests/).
(function (root) {
  "use strict";

  // Amazon referral fee for Beauty, Health and Personal Care (sell.amazon.com/pricing):
  // 8% of the sale price at $10 or less, 15% above, never under $0.30.
  function referralFee(price) {
    return Math.max(0.3, price * (price <= 10 ? 0.08 : 0.15));
  }
  const MIN_BID = 0.02; // Amazon's lowest Sponsored Products bid in the US

  // Fulfillment fee is an estimate by price band (assumption, labeled on the page).
  function fulfillmentFee(price) {
    if (price < 10) return 3.3;
    if (price < 25) return 4.1;
    if (price < 50) return 5.2;
    return 6.4;
  }

  // Each term type converts at a different base rate (assumption, labeled on the page).
  const TERM_CVR = { brand: 0.16, category: 0.085, feature: 0.065, competitor: 0.035 };
  // Placements convert differently: top of search best, product pages worst (assumption).
  const PLACEMENTS = [
    { key: "top", label: "Top of search", cvr: 1.3 },
    { key: "rest", label: "Rest of search", cvr: 1.0 },
    { key: "product", label: "Product pages", cvr: 0.7 },
  ];

  // Star rating moves conversion: 4.5 stars is the reference point.
  function ratingFactor(stars) {
    const f = 1 + 0.35 * (stars - 4.5);
    return Math.max(0.3, Math.min(1.25, f));
  }

  // Stock rule: no cut while cover lasts past the reorder lead time,
  // then a straight-line cut to zero at 3 days left.
  function stockFactor(daysCover, leadDays) {
    if (daysCover >= leadDays) return 1;
    if (daysCover <= 3) return 0;
    return (daysCover - 3) / (leadDays - 3);
  }

  // Expected orders per first order over a year, from a repeat-purchase rate per order.
  function ltvMultiplier(repeat) {
    let m = 1, p = 1;
    for (let i = 0; i < 6; i++) { p *= repeat; m += p; } // at most 6 repeats in a year
    return m;
  }

  /**
   * s: { price, stars, term:{type}, margin (product margin before Amazon fees, 0..1),
   *      goal: "profit"|"cac", targetCac, repeat, daysCover, leadDays, event: bool }
   */
  function explain(s) {
    const cogs = s.price * (1 - s.margin);
    const ref = referralFee(s.price);
    const ful = fulfillmentFee(s.price);
    const contribution = s.price - cogs - ref - ful;
    const ltv = ltvMultiplier(s.repeat);
    // Repeat orders come without ad cost, so they add their contribution.
    const valuePerOrder = s.goal === "cac" ? s.targetCac : contribution * ltv;
    const baseCvr = TERM_CVR[s.term.type] * ratingFactor(s.stars) * (s.event ? 1.6 : 1);
    const stock = stockFactor(s.daysCover, s.leadDays);
    const rows = PLACEMENTS.map((pl) => {
      const cvr = baseCvr * pl.cvr;
      const clickValue = Math.max(0, cvr * valuePerOrder);
      // A break-even bid: pay at most what the click is worth. Amazon's auction usually charges
      // less than the bid, so this is a ceiling. Stock cuts it; under Amazon's minimum it pauses.
      const raw = clickValue * stock;
      const paused = round2(raw) < MIN_BID;
      return { key: pl.key, label: pl.label, cvr, clickValue, bid: paused ? 0 : round2(raw), rawBid: raw, paused };
    });
    const base = rows[1].bid; // Campaign Manager: base bid serves rest of search
    const topAdj = base > 0 ? Math.round((rows[0].bid / base - 1) * 100) : null;
    // ACOS on the first order if every click cost the full bid (a ceiling): bid / (conversion x price).
    const acos = rows[0].bid > 0 ? rows[0].bid / (rows[0].cvr * s.price) : null;
    return {
      base, topAdj, acos, profitValue: contribution * ltv,
      cogs, ref, ful, contribution, ltv, valuePerOrder,
      ratingFactor: ratingFactor(s.stars), stock, baseCvr, rows,
      breakEvenAcos: contribution > 0 ? contribution / s.price : 0,
    };
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  const api = { explain, referralFee, fulfillmentFee, ratingFactor, stockFactor, ltvMultiplier, TERM_CVR, PLACEMENTS, MIN_BID };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BidMath = api;
})(this);
