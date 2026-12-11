// Bid math for one product, one search term and one placement.
// Pure functions, shared by the page (docs/) and node (scripts/, tests/).
(function (root) {
  "use strict";

  // Amazon referral fee schedule for Health & Personal Care (public seller fee table):
  // 8% of the sale price for items at or under $10, 15% above.
  function referralFee(price) {
    return price * (price <= 10 ? 0.08 : 0.15);
  }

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
  const CPC_TO_BID = 0.85; // second-price auction: paid CPC is about 85% of the bid (assumption)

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
      // In a second-price auction, bidding the click's value is the best bid: you pay
      // about CPC_TO_BID of it, which leaves room for error. Stock cuts it.
      const bid = clickValue * stock;
      return { key: pl.key, label: pl.label, cvr, clickValue, bid: round2(bid), rawBid: bid };
    });
    return {
      cogs, ref, ful, contribution, ltv, valuePerOrder,
      ratingFactor: ratingFactor(s.stars), stock, baseCvr, rows,
      breakEvenAcos: contribution > 0 ? contribution / s.price : 0,
    };
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  const api = { explain, referralFee, fulfillmentFee, ratingFactor, stockFactor, ltvMultiplier, TERM_CVR, PLACEMENTS, CPC_TO_BID };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BidMath = api;
})(this);
