(async function () {
  "use strict";
  const get = async (f) => (await fetch(f)).json();
  const [data, defs, summary, answersFile] = await Promise.all([
    get("data.json"), get("defaults.json"), get("summary.json"),
    get("answers.json").catch(() => ({ answers: {} })),
  ]);
  const answers = answersFile.answers || {};
  const $ = (id) => document.getElementById(id);
  const usd = (v) => "$" + v.toFixed(2);
  const pct = (v, d = 0) => (v * 100).toFixed(d) + "%";
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const mname = (ym) => MONTHS[+ym.slice(5) - 1] + " " + ym.slice(0, 4);
  const mshort = (ym) => MONTHS[+ym.slice(5) - 1].slice(0, 3) + " " + ym.slice(2, 4);
  const TYPE = { brand: "your brand", category: "category", feature: "feature", competitor: "rival brand" };

  const st = { p: 0, t: 0, goal: "profit", month: null, margin: null, repeat: null, cac: defs.targetCac, cover: defs.daysCover, q: null };
  const prod = () => data.products[st.p];

  function setProduct(i) {
    st.p = i; st.t = 0;
    const p = prod();
    st.margin = p.margin; st.repeat = p.repeat; st.cover = defs.daysCover; st.cac = defs.targetCac; st.goal = "profit";
    st.month = p.series.length - 1; st.q = null;
    $("margin").value = Math.round(p.margin * 100); $("repeat").value = Math.round(p.repeat * 100);
    $("cover").value = defs.daysCover; $("cac").value = defs.targetCac;
    $("month").max = p.series.length - 1; $("month").value = st.month;
    drawPickers(); render();
  }
  const isDefault = () => {
    const p = prod();
    return st.t === 0 && st.goal === "profit" && Math.abs(st.margin - p.margin) < 1e-9 && Math.abs(st.repeat - p.repeat) < 1e-9 &&
      st.cover === defs.daysCover && st.month === p.series.length - 1;
  };

  function drawPickers() {
    $("prods").innerHTML = data.products.map((p, i) =>
      `<button type="button" role="radio" aria-checked="${i === st.p}" data-i="${i}">${p.name}<small>${usd(p.price)} · ${p.kind}</small></button>`).join("");
    $("terms").innerHTML = prod().terms.map((t, i) =>
      `<button type="button" role="radio" aria-checked="${i === st.t}" data-i="${i}">${t.text}<span>${TYPE[t.type]}</span></button>`).join("");
    document.querySelectorAll("#goal button").forEach((b) => b.setAttribute("aria-checked", b.dataset.v === st.goal));
    $("repeatk").hidden = st.goal !== "profit"; $("cack").hidden = st.goal !== "cac";
  }

  function scenario(monthIndex) {
    const p = prod();
    return { price: p.price, stars: p.series[monthIndex].stars, term: p.terms[st.t], margin: st.margin, goal: st.goal,
      targetCac: st.cac, repeat: st.repeat, daysCover: st.cover, leadDays: defs.leadDays };
  }

  function render() {
    const p = prod(), s = scenario(st.month), r = BidMath.explain(s), m = p.series[st.month];
    $("marginv").textContent = pct(st.margin); $("repeatv").textContent = pct(st.repeat);
    $("cacv").textContent = "$" + st.cac; $("coverv").textContent = st.cover + " days"; $("leadv").textContent = defs.leadDays;
    $("otitle").textContent = `"${p.terms[st.t].text}"`;
    $("osub").textContent = `${p.name}, ${usd(p.price)}. ${m.stars.toFixed(2)} stars in the six months of reviews to ${mname(m.month)}.`;

    $("bids").innerHTML = r.rows.map((x) => `<div class="bid"><h3>${x.label}</h3><div class="big">${usd(x.bid)}</div>
      <p>${pct(x.cvr, 1)} of clicks buy<br>click worth ${usd(x.clickValue)}</p></div>`).join("");

    let flag = "";
    if (r.contribution <= 0 && st.goal === "profit") flag = `<span class="flag risk">Every order loses money after fees, so no bid makes a profit. Fix price or cost before buying ads.</span>`;
    else if (r.stock === 0) flag = `<span class="flag risk">Stock runs out before a reorder can land. Pause, since every sale now risks a stockout.</span>`;
    else if (r.stock < 1) flag = `<span class="flag part">Bids cut ${pct(1 - r.stock)} so stock lasts until the reorder arrives.</span>`;
    else if (r.rows[0].bid < 0.1) flag = `<span class="flag part">A click is worth under 10 cents here. At this price the fees leave too little to advertise one unit at a time.</span>`;
    else flag = `<span class="flag ok">Full bid. Stock lasts past the ${defs.leadDays}-day reorder.</span>`;
    $("flag").innerHTML = flag;

    const top = r.rows[0];
    const li = (k, v, sub = "", cls = "") => `<li class="${cls}"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</li>`;
    let html = li("Price", usd(p.price)) +
      li("Product cost", "−" + usd(r.cogs), `${pct(st.margin)} margin before Amazon fees`) +
      li("Amazon referral fee", "−" + usd(r.ref), p.price <= 10 ? "8% at $10 or less" : "15% above $10") +
      li("Fulfillment fee (estimate)", "−" + usd(r.ful)) +
      li("Profit per order", usd(r.contribution), "", "tot");
    if (st.goal === "profit") html += li("Value of a new customer", usd(r.valuePerOrder), `${r.ltv.toFixed(2)} orders in a year at ${pct(st.repeat)} reordering`);
    else html += li("Value of a new customer", usd(r.valuePerOrder), "your target, whatever one order earns");
    html += li("Share of top-of-search clicks that buy", pct(top.cvr, 1),
      `${TYPE[p.terms[st.t].type]} term, rating effect ×${r.ratingFactor.toFixed(2)} at ${m.stars.toFixed(2)} stars`);
    html += li("Value of a top-of-search click", usd(top.clickValue));
    if (r.stock < 1) html += li("Stock cut", "×" + r.stock.toFixed(2), `${st.cover} days left, reorder takes ${defs.leadDays}`);
    html += li("Top-of-search bid", usd(top.bid), "", "tot");
    $("steps").innerHTML = html;

    chart(); scrubLabel(); askRender();
  }

  function chart() {
    const p = prod(), W = 640, H = 170, L = 40, R = 40, T = 12, B = 24;
    const bids = p.series.map((_, i) => BidMath.explain(scenario(i)).rows[0].rawBid);
    const stars = p.series.map((x) => x.stars);
    const n = bids.length, x = (i) => L + (i * (W - L - R)) / (n - 1);
    const bmax = Math.max(...bids, 0.01) * 1.15;
    const yb = (v) => T + (H - T - B) * (1 - v / bmax);
    const ys = (v) => T + (H - T - B) * (1 - (v - 2.5) / 2.5); // stars on a 2.5 to 5 scale
    const path = (a, y) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    let g = "";
    for (let k = 0; k <= 2; k++) {
      const v = (bmax / 1.15) * k / 2, yy = yb(v), lab = bmax < 0.3 ? "$" + v.toFixed(3) : usd(v);
      g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="var(--rule-soft)"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${lab}</text>`;
    }
    [3, 4, 5].forEach((v) => (g += `<text x="${W - R + 6}" y="${ys(v) + 4}">${v}</text>`));
    p.series.forEach((s, i) => { if (s.month.endsWith("-01") || i === 0) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${mshort(s.month)}</text>`; });
    g += `<path d="${path(stars, ys)}" fill="none" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="3 3"/>`;
    g += `<path d="${path(bids, yb)}" fill="none" stroke="var(--green)" stroke-width="2.2"/>`;
    const i = st.month;
    g += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-width="1"/>`;
    g += `<circle cx="${x(i)}" cy="${yb(bids[i])}" r="4.5" fill="var(--green)" stroke="#fff" stroke-width="1.5"/>`;
    $("chart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Top-of-search bid and six-month star rating by month">${g}</svg>
      <div class="keys"><span><i style="border-color:var(--green)"></i>Top-of-search bid (left)</span><span><i style="border-color:var(--ink-2);border-top-style:dashed"></i>Stars, last six months of reviews (right, 2.5 to 5)</span></div>`;
    const svg = $("chart").querySelector("svg");
    const pick = (ev) => {
      const rect = svg.getBoundingClientRect(), px = ((ev.clientX - rect.left) / rect.width) * W;
      const k = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))));
      if (k !== st.month) { st.month = k; $("month").value = k; render(); }
    };
    svg.addEventListener("pointerdown", (ev) => { pick(ev); svg.setPointerCapture(ev.pointerId); svg.onpointermove = pick; });
    svg.addEventListener("pointerup", () => (svg.onpointermove = null));
  }

  function scrubLabel() {
    const p = prod(), m = p.series[st.month];
    $("monthv").textContent = `Reviews to ${mname(m.month)}`;
    $("monthn").textContent = `${m.window_reviews} reviews over ${m.window_months} months`;
  }

  const QS = [["why", "Why is the bid what it is?"], ["placements", "Why less on product pages?"], ["change", "Why has it changed?"], ["repeat", "How do repeat orders change it?"], ["stock", "What if stock runs low?"]];
  function askRender() {
    const p = prod();
    $("chips").innerHTML = QS.map(([k, label]) => `<button type="button" aria-pressed="${st.q === k}" data-q="${k}">${label}</button>`).join("");
    if (!st.q) { $("answer").innerHTML = `<span class="meta">Pick a question. Answers are written for this product's default settings.</span>`; return; }
    const a = answers[`${p.id}__${st.q}`];
    if (!a) { $("answer").innerHTML = `<span class="meta">No checked answer for this one. The breakdown above has every number.</span>`; return; }
    const note = isDefault() ? "Written for these settings. Every number checked against the bid math."
      : `Written for the default settings, not yours. <button class="reset" type="button" id="reset">Reset to defaults</button>`;
    $("answer").innerHTML = `<p style="margin:0">${a.answer}</p><span class="meta">${note}</span>`;
    const rb = $("reset"); if (rb) rb.onclick = () => setProduct(st.p);
  }

  function facts() {
    const d = summary.biggest_drop, t = summary.thinnest, r = summary.repeat_lift;
    $("facts").innerHTML = [
      [`${usd(d.top_bid_first)} to ${usd(d.top_bid_last)}`, `top-of-search bid for the ${d.name.toLowerCase()} as its recent reviews fell from ${d.stars_first} to ${d.stars_last} stars (${mname(d.month_first)} to ${mname(d.month_last)})`],
      [usd(t.profit_per_order), `profit per order on the ${usd(t.price)} ${t.name.toLowerCase()} after fees, so a top click is worth ${usd(t.top_bid_last)}. Its recent reviews average ${t.stars_last} stars against ${t.lifetime_stars} lifetime`],
      [`+${r.lift_pct}%`, `on the bid for ${r.name.toLowerCase()} once repeat orders count (${usd(r.top_bid_without_repeats)} to ${usd(r.top_bid_last)})`],
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("");
  }

  $("prods").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setProduct(+b.dataset.i); });
  $("terms").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { st.t = +b.dataset.i; drawPickers(); render(); } });
  $("goal").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { st.goal = b.dataset.v; drawPickers(); render(); } });
  $("chips").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { st.q = st.q === b.dataset.q ? null : b.dataset.q; askRender(); } });
  $("margin").addEventListener("input", (e) => { st.margin = e.target.value / 100; render(); });
  $("repeat").addEventListener("input", (e) => { st.repeat = e.target.value / 100; render(); });
  $("cac").addEventListener("input", (e) => { st.cac = +e.target.value; render(); });
  $("cover").addEventListener("input", (e) => { st.cover = +e.target.value; render(); });
  $("month").addEventListener("input", (e) => { st.month = +e.target.value; render(); });

  facts();
  setProduct(data.products.findIndex((p) => p.id === "foot-file"));
})();
