"use strict";
/* 🌙 Next day · future (25-Dec-2026): the ⭐ signal traded in the share's FUTURE and held till the next day's close, instead of an option.
   The idea came from 2022-25 (the share went the call's way by +0.13 % / +0.11 % till the next close). It was fixed BEFORE 2026 was looked
   at: the share's first ⭐ signal of the day, in at the call's price, out at the next session's close, no SL. 2026 = the exam, once.
   Everything in % of the contract and in ₹ on a contract of ₹10 lakh (share candles are adjusted for splits, old lots are not). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test; if (!K || !X) return;
  const { F, dbGet, dbKeys, inr, cls, esc } = K, BASE = 1e6;
  const PER = [["2022-24", d => d < "2025"], ["2025", d => d >= "2025" && d < "2026"], ["2026", d => d >= "2026"]];
  // Zerodha's futures charges of Dec-2026 on a buy at 1 and a sale at y (short: the sale first): brokerage 20 an order, STT 0.05 % of the sale,
  // NSE 0.00183 % both ways, SEBI 10 a crore, stamp 0.002 % of the purchase, GST 18 % on brokerage + NSE + SEBI
  function cost(buy, sell) { const b = buy * BASE, v = sell * BASE, tx = (b + v) * 0.0000183, se = (b + v) * 1e-6; return (40 + tx + se) * 1.18 + v * 0.0005 + b * 0.00002; }
  const net = (sd, a, z) => ((z - a) * sd * BASE - (sd > 0 ? cost(a, z) : cost(z, a))) / (a * BASE) * 100;      // % of the contract
  const N0 = X.SC * 4, OUTS = [["No", N0], ["Nc", N0 + 1], ["F5", N0 + 9]];
  function add(W, o) {
    const seen = new Set(); W.calls.forEach((c, i) => { if (!c.pre) return; const k = c.d + "|" + c.s; if (seen.has(k)) return; seen.add(k); const at = i * X.SW, A = W.share; let sq = NaN; const t0 = +c.h.slice(0, 2) * 60 + +c.h.slice(3, 5); for (let q = 0; q < X.SC && t0 + q * 15 < 915; q++) if (A[at + q * 4 + 3] > 0) sq = A[at + q * 4 + 3];
      const r = { d: c.d, s: c.s, sd: c.sd, left: c.left, day: sq > 0 ? net(c.sd, 1, sq) : null }; OUTS.forEach(([n, j]) => { const z = A[at + j]; r[n] = z > 0 ? net(c.sd, 1, z) : null; }); const l = A[at + 3], z = A[at + N0 + 1]; r.late = l > 0 && z > 0 ? net(c.sd, l, z) : null; if (r.Nc == null) o.miss++; o.L.push(r); });
  }
  const fresh = () => ({ L: [], miss: 0, parts: 0 });
  // t: the calls of one day move together, so days are the unit
  function sum(L, k) { const V = L.filter(r => r[k] != null), n = V.length; if (!n) return { n: 0, m: 0, t: 0, w: 0 }; const m = V.reduce((a, r) => a + r[k], 0) / n, D = new Map(); V.forEach(r => D.set(r.d, (D.get(r.d) || 0) + r[k] - m)); let z = 0; D.forEach(v => { z += v * v; }); return { n, m, t: z > 0 ? m * n / Math.sqrt(z) : 0, w: V.filter(r => r[k] > 0).length / n * 100 }; }
  function money(L, k) { const D = new Map(); let worst = 0; L.forEach(r => { if (r[k] == null) return; worst = Math.min(worst, r[k]); const g = D.get(r.d) || [0, 0]; g[0] += r[k]; g[1]++; D.set(r.d, g); }); let c = 0, pk = 0, dd = 0, wd = 0, mx = 0, n = 0; [...D.keys()].sort().forEach(d => { const [v, q] = D.get(d); c += v; n += q; pk = Math.max(pk, c); dd = Math.max(dd, pk - c); wd = Math.min(wd, v); mx = Math.max(mx, q); }); return { days: D.size, a: D.size ? n / D.size : 0, mx, worst, wd, dd, tot: c }; }
  let D = null, busy = false, have = 0;
  async function load() { await window.mzFnoBt.ready; const o = fresh(); for (const k of await dbKeys("7p|")) { const W = await dbGet(k); if (W && W.share && W.calls) { add(W, o); o.parts++; } await new Promise(r => setTimeout(r, 0)); } return o; }
  const full = () => D && D.parts >= X.parts5().length;
  function tile(rd) { return rd || !F.native() || !have ? "" : "<span>⭐ in the future</span><small>till the next day's close</small>"; }
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">🌙 Next day · future</div>';
    if (!D && !busy) { busy = true; load().then(o => { D = o; }).catch(e => { D = Object.assign(fresh(), { err: String(e && e.message || e) }); }).then(() => { busy = false; F.redraw(); }); }
    if (!D) return hd + '<div class="fSub">Reading the saved calls…</div></div>'; if (D.err) return hd + `<div class="fWarn">⚠️ ${esc(D.err)}</div></div>`;
    const pc = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(3) + " %", row = (n, z) => `<tr><td class="btN">${n}</td><td>${z.n}</td>${z.n ? `<td>${Math.round(z.w)} %</td><td class="${cls(z.m)}">${pc(z.m)}</td><td class="${cls(z.m)}">${inr(z.m / 100 * BASE)}</td><td>${z.t.toFixed(1)}</td>` : "<td>-</td><td>-</td><td>-</td><td>-</td>"}</tr>`;
    const tab = R => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>% / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${R.map(x => row(x[0], x[1])).join("")}</tbody></table></div>`;
    const P = i => D.L.filter(r => PER[i][1](r.d)), old = D.L.filter(r => r.d < "2026"), ex = sum(P(2), "Nc"), ok = !full() ? "wait" : ex.n < 100 ? "few" : ex.m <= 0 ? "no" : ex.t >= 2 ? "yes" : "weak", V = { wait: "⏳ Not all parts yet - no verdict", few: "⚠️ Too few calls in 2026", no: "❌ Failed in 2026", weak: "⚠️ Profit in 2026, but it can be luck", yes: "✅ Held in 2026" }, M = money(D.L, "Nc");
    return hd + `${[["In", "first ⭐ signal of the share, at the call's price"], ["Out", "next day's close"], ["SL", "none"]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      ${tab([["2022-24", sum(P(0), "Nc")], ["2025", sum(P(1), "Nc")]].concat(full() ? [["2026 · exam", ex], ["All", sum(D.L, "Nc")]] : []))}<div class="${ok === "yes" ? "fSub" : "fWarn"}">${V[ok]}</div>
      <div class="fSub">Other ways · 2022-25</div>${tab([["In 15 min later", sum(old, "late")], ["Out the same day 15:15", sum(old, "day")], ["Out at the next open", sum(old, "No")], ["Out on the 5th day", sum(old, "F5")], ["Only buy calls", sum(old.filter(r => r.sd > 0), "Nc")], ["Only sell calls", sum(old.filter(r => r.sd < 0), "Nc")], ["Shares that have left F&O", sum(old.filter(r => r.left), "Nc")]])}
      <div class="fSub">What it asks of you · ₹10 lakh a contract</div>${[["Calls on a day, average · most", `${M.a.toFixed(1)} · ${M.mx}`], ["Worst call", inr(M.worst / 100 * BASE)], ["Worst day, all calls taken", inr(M.wd / 100 * BASE)], ["Biggest fall, all calls taken", inr(-M.dd / 100 * BASE)]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <small>After charges. Not checked: bid–ask, the future's own price (the share's price is used), dividends. NOT FOUND: ${D.miss} calls without a next day.</small></div>`;
  }
  (async () => { await null; try { if (F.native()) { await window.mzFnoBt.ready; have = (await dbKeys("7p|")).length; if (have) F.redraw(); } } catch (e) {} })();
  window.mzNext = { tile, page, _test: { add, fresh, sum, money, net, cost, set: (d, h) => { D = d; have = h; } } };
})();
