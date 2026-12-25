"use strict";
/* 📏 Large, mid or small cap (25-Dec-2026, user): in which shares do the ⭐ calls lose and earn the most?
   The cap is the one of that time: data/fno-cap.json, from AMFI's half-yearly lists (rank 1-100 large, 101-250 mid, the rest small), each used
   for the half year after the one it was made from. Played on the saved minutes of the 5-year run with the same exits as 🎯 Set-up. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Z = window.mzSetup && mzSetup._test; if (!K || !X || !Z) return;
  const { F, dbGet, dbKeys, inr, cls, esc } = K, CAPS = [["L", "Large cap"], ["M", "Mid cap"], ["S", "Small cap"]];
  const PER = [["2022-24", d => d < "2025"], ["2025", d => d >= "2025" && d < "2026"], ["2026", d => d >= "2026"]];
  let H = null; async function list() { if (H) return H; const r = await fetch("data/fno-cap.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Cap list: HTTP " + r.status); const j = await r.json(); if (!j || !j.h || Object.keys(j.h).length < 10) throw new Error("The cap list is not complete"); return H = j.h; }
  const capOf = (h, s, d) => (h[d.slice(0, 4) + (d.slice(5, 7) <= "06" ? "-H1" : "-H2")] || {})[s] || null;
  const fresh = () => ({ L: [], parts: 0, nf: {} });
  function add(R, W, h, o) {
    R.rows.forEach((x, i) => { const P = W.prem[i]; if (!x.a || !x.a[0] || !P || !(x.lot > 0) || !(x.e > x.sl)) return; const c = capOf(h, x.s, x.d); if (!c) { o.nf[x.s] = (o.nf[x.s] || 0) + 1; return; }
      const r = { d: x.d, s: x.s, c, pay: x.e * x.lot }; ["now", "trail"].forEach(k => { const g = Z.play(k, x, P), m = (g.p - x.e) * x.lot - X.cost(x.e, g.p, x.lot); r[k] = [x.d, m, m / ((x.e - x.sl) * x.lot)]; }); o.L.push(r); });
  }
  // what the calls of one cap earned and lost in ₹
  function money(L) { let up = 0, dn = 0, nu = 0, nd = 0, pay = 0; L.forEach(r => { const m = r.now[1]; pay += r.pay; if (m > 0) { up += m; nu++; } else { dn += m; nd++; } }); return { up, dn, net: up + dn, au: nu ? up / nu : 0, ad: nd ? dn / nd : 0, pay: L.length ? pay / L.length : 0 }; }
  let D = null, busy = false, have = 0;
  async function load() { await window.mzFnoBt.ready; const h = await list(), o = fresh(); for (const k of await dbKeys("7p|")) { const W = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); if (!W || !R || W.prem.length !== R.rows.length) continue; add(R, W, h, o); o.parts++; await new Promise(r => setTimeout(r, 0)); } return o; }
  function tile(rd) { return rd || !F.native() || !have ? "" : "<span>Where is the loss?</span><small>⭐ by the size of the company</small>"; }
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">📏 Large · mid · small</div>';
    if (!D && !busy) { busy = true; load().then(o => { D = o; }).catch(e => { D = Object.assign(fresh(), { err: String(e && e.message || e) }); }).then(() => { busy = false; F.redraw(); }); }
    if (!D) return hd + '<div class="fSub">Reading the saved calls…</div></div>'; if (D.err) return hd + `<div class="fWarn">⚠️ ${esc(D.err)}</div></div>`;
    const row = (n, z) => `<tr><td class="btN">${n}</td><td>${z.n}</td>${z.n ? `<td>${Math.round(z.w)} %</td><td class="${cls(z.r)}">${(z.r > 0 ? "+" : z.r < 0 ? "−" : "") + Math.abs(z.r).toFixed(2)}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td>${z.t.toFixed(1)}</td>` : "<td>-</td><td>-</td><td>-</td><td>-</td>"}</tr>`;
    const tab = R => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${R.map(x => row(x[0], x[1])).join("")}</tbody></table></div>`;
    const of = (c, f, k) => Z.sum(D.L.filter(r => r.c === c && (!f || f(r.d))).map(r => r[k || "now"])), full = D.parts >= X.parts5().length, all = k => CAPS.map(([c, n]) => [n, of(c, null, k)]);
    const best = PER.map(([n, f]) => { const v = CAPS.map(([c, q]) => [q, of(c, f)]).filter(x => x[1].n).sort((a, b) => b[1].r - a[1].r); return [n, v.length ? v[0][0] + " → " + v[v.length - 1][0] : "-"]; }), M = CAPS.map(([c, n]) => [n, money(D.L.filter(r => r.c === c))]), mr = (n, f) => `<tr><td class="btN">${n}</td>${M.map(x => `<td class="${/^Money/.test(n) ? "" : cls(f(x[1]))}">${inr(f(x[1]))}</td>`).join("")}</tr>`, nf = Object.values(D.nf).reduce((a, b) => a + b, 0);
    return hd + `${full ? "" : `<div class="fWarn">⏳ ${D.parts}/${X.parts5().length} parts</div>`}<div class="fSub">5 years · SL stays, book at 1:2</div>${tab(all("now"))}
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${CAPS.map(x => `<th>${x[1].split(" ")[0]}</th>`).join("")}</tr></thead><tbody>${mr("All profits", m => m.up)}${mr("All losses", m => m.dn)}${mr("Left over", m => m.net)}${mr("A profit call", m => m.au)}${mr("A loss call", m => m.ad)}${mr("Money in a call", m => m.pay)}</tbody></table></div>
      ${PER.map(([n, f]) => `<div class="fSub">${n}</div>${tab(CAPS.map(([c, q]) => [q, of(c, f)]))}`).join("")}
      <div class="fSub">Best → worst by R / call</div>${best.map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <div class="fSub">Your trailing SL · 5 years</div>${tab(all("trail"))}
      <small>After charges. Cap of that time (AMFI, half-yearly). R = the money risked till the SL. Not checked: bid–ask. NOT FOUND: ${nf} calls without a cap${nf ? " (" + esc(Object.keys(D.nf).slice(0, 8).join(", ")) + (Object.keys(D.nf).length > 8 ? " …" : "") + ")" : ""}.</small></div>`;
  }
  (async () => { await null; try { if (F.native()) { await window.mzFnoBt.ready; have = (await dbKeys("7p|")).length; if (have) F.redraw(); } } catch (e) {} })();
  window.mzCap = { tile, page, _test: { add, fresh, capOf, list, load, money, set: (d, h) => { D = d; have = h; } } };
})();
