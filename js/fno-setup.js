"use strict";
/* 🎯 Set-up (24-Dec-2026, user): the ways to get out of a ⭐ call, played on the saved minutes of the 5-year run ("7p|…" of js/fno-bt.js).
   User's trailing SL: nothing is booked at 1:2 - there the SL goes up to 1:2, at 1:3 to 1:3 and so on, till an SL is hit (or 15:15).
   Before 1:2 the first SL stays. 2026 is kept for the last exam: only the user's rule and today's rule are shown for it. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test; if (!K || !X) return;
  const { S, F, dbGet, dbKeys, r2, inr, cls } = K, SQM = 15 * 60 + 15;
  const EX = [["now", "SL stays, book at 1:2 (now)"], ["trail", "Your trailing SL"], ["trail1", "Your trailing SL, filled 1 % lower"], ["behind", "At 1:3 SL to 1:2, at 1:4 to 1:3 …"], ["hold", "Only the first SL, out at 15:15"]];
  const PER = [["2022-24", d => d < "2025"], ["2025", d => d >= "2025" && d < "2026"], ["2026", d => d >= "2026"]];
  // P = [high, low, close] a minute in 1/1000 of the entry price. The SL that stood at the start of a minute is looked at first; a level
  // reached in a minute lifts the SL at the end of that minute (closed below it = out at the new SL). A minute wholly under the SL = out at its high,
  // one wholly above the 1:2 target = booked at its low (the same rule as in js/fno-bt.js).
  function play(kind, x, P) {
    const e = x.e, R = e - x.sl, n = P.length / 3, m0 = X.PMIN - n + 1, q = v => v * e / 1000, lift = kind === "trail" || kind === "trail1" ? 0 : kind === "behind" ? 1 : null;
    let sl = x.sl, k = 0, last = e, top = 0; const out = (p, why) => ({ p: kind === "trail1" && why === "SL" && sl > x.sl ? p * 0.99 : p, why, k, top: r2(top) });
    for (let m = 0; m < n && m0 + m < SQM; m++) { const h = P[m * 3], l = P[m * 3 + 1], c = P[m * 3 + 2]; if (!h) continue; const H = q(h), Lo = q(l), C = q(c);
      if (Lo <= sl + e * 5e-4) return out(m > 0 && H < sl ? H : sl, "SL");
      top = Math.max(top, (H - e) / R); last = C;
      if (kind === "now") { if (H >= e + 2 * R - e * 5e-4) return out(m > 0 && Lo > e + 2 * R ? Lo : e + 2 * R, "T2"); continue; }
      if (lift == null) continue;
      const g = Math.floor((H - e) / R + 5e-4 * e / R), z = g - lift; if (g >= 2 + lift && z > k) { k = z; sl = F.tick(e + z * R); if (C <= sl) return out(sl, "SL"); } }
    return out(last, "15:15");
  }
  function sum(L) {      // L = [day, ₹, R]; t = days as the unit
    const n = L.length; if (!n) return { n: 0, m: 0, r: 0, t: 0, w: 0 }; let m = 0, r = 0, w = 0; const D = new Map(); L.forEach(([d, a, b]) => { m += a; r += b; if (a > 0) w++; const g = D.get(d) || [0, 0]; g[0]++; g[1] += b; D.set(d, g); });
    const a = r / n; let z = 0; D.forEach(g => { z += (g[1] - g[0] * a) ** 2; }); return { n, m: m / n, r: a, t: z > 0 ? r / Math.sqrt(z) : 0, w: w / n * 100 };
  }
  const HOR = [["1 hour", 3 * 4 + 3], ["15:15", -1], ["Next day", X.SC * 4 + 1], ["5th day", X.SC * 4 + 9]];
  let D = null, busy = false;
  function add(R, W, o) {
    R.rows.forEach((x, i) => { const P = W.prem[i]; if (!x.a || !x.a[0] || !P || !(x.lot > 0) || !(x.e > x.sl)) return; o.n++;
      EX.forEach(([k]) => { const g = play(k, x, P), m = (g.p - x.e) * x.lot - X.cost(x.e, g.p, x.lot); o.ex[k].push([x.d, m, m / ((x.e - x.sl) * x.lot), g.k, g.why, g.why === "SL" && g.k === 0 && g.p < x.sl - x.e * 1e-3 ? (x.sl - g.p) * x.lot : 0]); });
      const u = x.a[0][2]; o.run.push([x.d, u[2] * x.lot - X.cost(x.e, x.e + u[2], x.lot), 0]); });
    // did the share go the way of the call? % of the call's price, no charges
    W.calls.forEach((c, i) => { if (!c.pre) return; if (c.left) o.left++; const at = i * X.SW; HOR.forEach(([h, j], z) => { let v = NaN; if (j >= 0) v = W.share[at + j]; else { const t0 = +c.h.slice(0, 2) * 60 + +c.h.slice(3, 5); for (let q = 0; q < X.SC && t0 + q * 15 < SQM; q++) { const y = W.share[at + q * 4 + 3]; if (y > 0) v = y; } } if (v > 0) { const r = (v - 1) * 100 * c.sd; o.dir[z].push([c.d, r, r]); } }); });
  }
  const fresh = () => ({ n: 0, left: 0, parts: 0, ex: Object.fromEntries(EX.map(e => [e[0], []])), dir: HOR.map(() => []), run: [] });
  async function load() { await window.mzFnoBt.ready; const o = fresh(); for (const k of await dbKeys("7p|")) { const W = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); if (!W || !R || W.prem.length !== R.rows.length) continue; add(R, W, o); o.parts++; await new Promise(r => setTimeout(r, 0)); } return o; }
  let have = 0;
  function tile(rd) { if (rd || !F.native() || !have) return ""; return `<span>${have}/${X.parts5().length} parts</span><small>trailing SL · all exits</small>`; }
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">🎯 Set-up <small>real premium</small></div>';
    if ((!D || D.parts !== have) && !busy) { busy = true; load().then(o => { D = o; have = o.parts; }).catch(e => { D = Object.assign(fresh(), { parts: have, err: String(e && e.message || e) }); }).then(() => { busy = false; F.redraw(); }); }
    if (!D) return hd + '<div class="fSub">Reading the saved minutes…</div></div>'; if (D.err) return hd + `<div class="fWarn">⚠️ ${K.esc(D.err)}</div></div>`;
    const full = D.parts >= X.parts5().length, cell = z => z.n ? `<td>${z.n}</td><td>${Math.round(z.w)} %</td><td class="${cls(z.r)}">${(z.r > 0 ? "+" : z.r < 0 ? "−" : "") + Math.abs(z.r).toFixed(2)}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td>${z.t.toFixed(1)}</td>` : "<td>0</td><td>-</td><td>-</td><td>-</td><td>-</td>";
    const tab = (k, all) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${PER.map(([n, f], i) => i === 2 && !all ? "" : `<tr><td>${n}</td>${cell(sum(D.ex[k].filter(x => f(x[0]))))}</tr>`).join("")}${all ? `<tr><td>All</td>${cell(sum(D.ex[k]))}</tr>` : ""}</tbody></table></div>`;
    const T = D.ex.trail, st = [["First SL", x => x[4] === "SL" && x[3] === 0], ["Out at 1:2", x => x[4] === "SL" && x[3] === 2], ["Out at 1:3", x => x[4] === "SL" && x[3] === 3], ["Out at 1:4 – 1:5", x => x[4] === "SL" && x[3] >= 4 && x[3] <= 5], ["Out at 1:6 or more", x => x[4] === "SL" && x[3] >= 6], ["15:15, 1:2 never reached", x => x[4] !== "SL" && x[3] === 0], ["15:15, above 1:2", x => x[4] !== "SL" && x[3] >= 2]];
    return hd + `${full ? "" : `<div class="fWarn">⏳ ${D.parts}/${X.parts5().length} parts - no verdict yet</div>`}
      ${EX.map(([k, n], i) => `<div class="fSub">${n}</div>${tab(k, i < 3)}`).join("")}
      <div class="fSub">How your trailing SL ended</div><div class="fChainWrap"><table class="fChain lStat"><tbody>${st.map(([n, f]) => { const c = T.filter(f).length; return `<tr><td class="btN">${n}</td><td>${c}</td><td>${T.length ? (c / T.length * 100).toFixed(1) : 0} %</td></tr>`; }).join("")}</tbody></table></div>
      ${(() => { const J = D.ex.now.filter(x => x[5] > 0), n = D.ex.now.filter(x => x[4] === "SL").length, a = sum(D.ex.now), b = sum(D.run); return `<div class="fSub">SL jumped over (now)</div>${[["Calls sold below their SL", `${J.length} of ${n} (${n ? Math.round(J.length / n * 100) : 0} %)`], ["Lost by that, ₹ / call of all calls", inr(-J.reduce((q, x) => q + x[5], 0) / (a.n || 1))], ["Check: ₹ / call here · in Dhan 5 years", `${inr(a.m)} · ${inr(b.m)}`]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}`; })()}
      <div class="fSub">Did the share go the way of the call?</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th colspan="2">2022-24</th><th colspan="2">2025</th></tr><tr><th></th><th>%</th><th>t</th><th>%</th><th>t</th></tr></thead><tbody>${HOR.map(([n], z) => `<tr><td>${n}</td>${[0, 1].map(i => { const q = sum(D.dir[z].filter(x => PER[i][1](x[0]))); return q.n ? `<td class="${cls(q.r)}">${(q.r > 0 ? "+" : q.r < 0 ? "−" : "") + Math.abs(q.r).toFixed(2)}</td><td>${q.t.toFixed(1)}</td>` : "<td>-</td><td>-</td>"; }).join("")}</tr>`).join("")}</tbody></table></div>
      <small>₹ and R after charges; the share's move without charges, ${D.left} calls of shares that have left F&O are in it. Not checked: bid–ask.</small></div>`;
  }
  const count = async () => { have = (await dbKeys("7p|")).length; };
  (async () => { await null; try { if (F.native()) { await window.mzFnoBt.ready; await count(); if (have) F.redraw(); } } catch (e) {} })();
  window.mzSetup = { tile, page, partDone: () => count().catch(() => {}), _test: { play, sum, add, fresh, EX, HOR, set: (d, h) => { D = d; have = h; } } };
})();
