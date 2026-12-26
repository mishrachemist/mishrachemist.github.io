"use strict";
/* 📊 Index backtest (25-Dec-2026, user): only the indices with a WEEKLY expiry - NIFTY (NSE) and SENSEX (BSE) - on real 1-minute premiums (Dhan).
   Since 20-Nov-2024 every exchange may have weekly options on one index only. Sensex weeklies started again on 15-May-2023, so its test is shorter.
   The live index checklist needs the open interest of all strikes at that moment; Dhan has the past only near the money, so that rule cannot be tested.
   Tested is the rule of the ⭐ share calls, fixed before the first run and not changed by its result:
   - 15-minute candles of the index, looked at every 15 minutes from 10:00 to 13:45, up or down by the Screener's own first look;
   - an index has no volume: of the ten checks VWAP and Volume fall away, at least 7 of the other 8 must be ✓ (share: 8 of 10), EMA, Supertrend and RSI always;
   - no resistance / support before 1:1, IV at most 1.3 × HV 20, SL from the index's SL by the Greeks (10 - 35 % of the premium);
   - the nearest WEEKLY ATM option, the next one when it expires today / tomorrow; a strike once a day. The theta limit of the shares (5 % a day) is not used:
     a weekly ATM option is always above it, and the call is closed the same day (what the time costs till then is in the real premiums);
   - the SL of the ⭐⭐⭐ calls: at 1:1 to 1:1, at 1:2 to 1:2, at 1:3 to 1:3, all booked at 1:4, out at 15:15.
   Nothing was chosen on this data, so every year is a test. Kept on the phone: "xw|<quarter>" (calls and their minutes). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test; if (!K || !X || !Q3) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, esc, inr, cls } = K, SPLIT = "2025-01-01", MIN = 7, SQM = 15 * 60 + 15;
  // [name, Dhan's id, lowest and highest value it can have (to be sure it is this index), key of its options, shown as, first day of weekly options]
  const IX = [["NIFTY", "13", 12000, 45000, "I13", "Nifty 50", "2021-12-01"], ["SENSEX", "51", 40000, 150000, "B51", "Sensex", "2023-05-15"]];
  const LOT_BSE = { SENSEX: 25 };      // contracts from January 2027 on (BSE notice 20260930-58; till December 2026: 20). NSE's lots are read from its own file
  const qOf = d => `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`, G = {}; let loaded = false, EXP = null;
  // the next two weekly expiries from day d on. NIFTY: NSE's real days (data/fno-index-expiries.json), after that list every Tuesday. SENSEX: Friday, from
  // 4-Jan-2025 Tuesday, from September 2025 Thursday (BSE's notices). No trading that day = the trading day before
  function expiries(E, s, sess, d) {
    const L = (E[s] || []).filter(x => x >= d).slice(0, 2), set = new Set(sess), last = sess[sess.length - 1], wd = x => s === "SENSEX" ? x <= "2025-01-03" ? 5 : x < "2025-09-01" ? 2 : 4 : 2, after = E[s] && E[s].length ? E[s][E[s].length - 1] : "";
    for (let x = d > after ? d : add(after, 1), n = 0; L.length < 2 && n < 40; x = add(x, 1), n++) { if (new Date(x + "T00:00:00Z").getUTCDay() !== wd(x)) continue; let y = x; while (y <= last && !set.has(y)) y = add(y, -1); if (y >= d && y > after && !L.includes(y)) L.push(y); }
    return L;
  }
  // every call of one index: T = start of a 15-minute candle, only the candles finished by then are seen
  function signals(sym, B, nifty, sess, from, to) {
    const by = new Map(), nb = new Map(), out = []; B.forEach((b, i) => { const d = day(b.t), r = by.get(d); if (r) r[1] = i; else by.set(d, [i, i]); }); nifty.forEach((b, i) => nb.set(b.t, i)); const n0 = new Map(); nifty.forEach((b, i) => { const d = day(b.t); if (!n0.has(d)) n0.set(d, i); });
    sess.forEach((d, n) => { if (n < 21 || d < from || d > to || !by.has(d)) return; const d0 = sess[n - 21], a0 = (by.get(d0) || [0])[0], [i0, i1] = by.get(d); if (!i0) return; const pc = B[i0 - 1].c; let hi = -Infinity, lo = Infinity;
      for (let i = i0; i <= i1; i++) { const b = B[i], h = hm(b.t); if (i > i0 && h >= F.AG.FNO_FROM && h < F.AG.FNO_TO && nb.has(b.t)) {
          const lp = b.o, c = F.prefilter([{ symbol: sym, lastPrice: lp, open: B[i0].o, dayHigh: Math.max(hi, lp), dayLow: Math.min(lo, lp), previousClose: pc, pChange: (lp / pc - 1) * 100 }], 1)[0];
          if (c) { const a = F.at(b.t, () => F.indexChecks(B.slice(a0, i), F.niftyBias(nifty.slice(n0.get(d0) || 0, nb.get(b.t))), c.side)), rsi = a && a.chk.find(x => x.k === "rsi");
            if (a && a.go === "now" && a.score >= MIN && rsi.ok === true && !a.block && a.hv > 0 && a.sl) out.push({ d, t: b.t, h, s: sym, side: c.side, lp, a, f: { sc: a.score } }); } }
        hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); } });
    return out;
  }
  // the end of a call by the ⭐⭐⭐ rule; more than 10 minutes without a premium before it, or none after 15:00 = NOT FOUND
  function result(o, bars) {
    const P = X.premPath(o, bars), g = Q3.play(true, { e: o.p, sl: o.sl }, P, 1);
    return { P, nf: gaps(g, P), p: g.p, k: g.k, sl: g.k === 0 && g.why === "SL" ? 1 : 0 };
  }
  function gaps(g, P) {
    const m0 = X.PMIN - P.length / 3 + 1, end = g.why === "15:15" ? SQM - m0 : g.m; let lost = 0, last = 0; for (let m = 0; m < end; m++) if (P[m * 3]) last = m; else lost++;
    return lost > 10 || (g.why === "15:15" && m0 + last < 15 * 60) ? 1 : 0;
  }
  const run = () => K.job("x", "errX", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); K.say("Nifty, Sensex…"); const today = day(Date.now() / 1000), from = add(today, -5 * 365 + 5);
    if (!EXP) { const r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status); const j = await r.json(); if (!j || !j.m || !j.m.NIFTY || j.m.NIFTY.length < 200) throw new Error("The expiry days are not complete"); EXP = j.m; }
    const lots = await F.lots().catch(() => ({})), lot = Object.fromEntries(IX.map(([s]) => [s, LOT_BSE[s] || (lots[s] > 0 ? lots[s] : null)])), C = {};
    for (const [s, id, lo, hi] of IX) { const A = await K.candles(id, "IDX_I", "INDEX", from, today); C[s] = Array.from(A[0], (_, i) => ({ t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 })).filter(b => day(b.t) < today); const z = C[s][C[s].length - 1]; if (!z) throw new Error("Dhan gave no candles of " + s); if (z.c < lo || z.c > hi) throw new Error(`Dhan's candles are not ${s} (${z.c})`); }
    const sess = [...new Set(C.NIFTY.map(b => day(b.t)))]; if (sess.length < 250) throw new Error("Dhan gave only " + sess.length + " days of Nifty candles");
    const test = sess.slice(21), QS = [...new Set(test.map(qOf))].reverse(); await dbPut("xwall", S.ixAll = QS.length);
    for (let n = 0; n < QS.length; n++) { const q = QS[n], T = test.filter(d => qOf(d) === q), had = G[q]; if (had && had.v === 1 && had.days[had.days.length - 1] >= T[T.length - 1]) continue;
      S.pre = `Part ${n + 1}/${QS.length} · ${q} · `; K.say("checking…"); await new Promise(r => setTimeout(r, 0));
      const L = IX.flatMap(([s, , , , , , f]) => signals(s, C[s], C.NIFTY, sess, T[0] > f ? T[0] : f, T[T.length - 1])), id = Object.fromEntries(IX.map(x => [x[0], x[4]])), rows = [], fit = [], why = {}; let k = 0; const no = w => { why[w] = (why[w] || 0) + 1; };
      await K.pool(L, 4, async c => { c.wk = 1; const o = await X.realOption(c, id[c.s], expiries(EXP, c.s, sess, c.d)); K.say(`Premiums ${++k}/${L.length}`); if (!o || !o.sl) return no("nf"); fit.push(o.fit);
        if (o.lv !== "greeks") return no("nf"); if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) return no("iv");
        const b = await X.strikeBars(o, id[c.s], c.d, null, 10), r = result(o, b); rows.push({ d: c.d, h: c.h, s: c.s, k: o.k, y: o.type, x: o.exp, e: o.p, sl: o.sl, sc: c.a.score, th: Math.round((o.thp || 0) * 100) / 100, nf: r.nf, o: r.p, l: r.k, z: r.sl, P: r.P }); });
      // the newest part is made first: an index without a single premium there = something is wrong (nothing is saved, so it can be tried again)
      if (n === 0) IX.forEach(x => { const m = L.filter(c => c.s === x[0]).length; if (m >= 5 && !rows.some(r => r.s === x[0])) throw new Error(`Dhan gave no usable premium of ${x[5]} (${m} signals) - send this to Claude`); });
      const seen = new Set(), R = rows.sort((a, b) => a.d + a.h + a.s < b.d + b.h + b.s ? -1 : 1).filter(x => { const u = `${x.d}|${x.s}|${x.k}${x.y}`; return seen.has(u) ? false : seen.add(u); }); fit.sort((a, b) => a - b);
      G[q] = { v: 1, days: T, sig: L.length, why, fit: fit.length ? fit[Math.floor(fit.length / 2)] : null, lot, rows: R }; await dbPut("xw|" + q, G[q]); await dbDel((await dbKeys("5o|I")).concat(await dbKeys("5o|B"))); F.redraw();
    }
  });
  async function load() { if (loaded || !F.native()) return; await window.mzFnoBt.ready; for (const k of await dbKeys("xw|")) G[k.slice(3)] = await dbGet(k); S.ixAll = await dbGet("xwall") || 0; loaded = true; }
  // [day, ₹ after charges on 1 lot of today, R]; p = bought so many % dearer than the call's price
  const money = (x, lot, p) => { const e = x.e * (1 + (p || 0) / 100), m = (x.o - e) * lot - X.cost(e, x.o, lot); return [x.d, m, m / ((x.e - x.sl) * lot)]; };
  function data() { const P = Object.values(G), lot = (Object.keys(G).sort().map(q => G[q].lot).pop()) || {}, all = P.flatMap(p => p.rows), L = all.filter(x => !x.nf && lot[x.s] > 0).sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0); L.forEach(x => { x.tr = money(x, lot[x.s]); x.lot = lot[x.s]; });
    const w = k => P.reduce((n, p) => n + (p.why[k] || 0), 0), days = P.flatMap(p => p.days).sort(); return { P, lot, L, days, rows: all.length + w("nf"), nf: w("nf") + all.filter(x => x.nf).length, iv: w("iv"), sig: P.reduce((n, p) => n + p.sig, 0), odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, nolot: IX.filter(x => !(lot[x[0]] > 0)).map(x => x[0]) }; }
  function judge(L) { const s = f => Q3.sum(L.filter(f).map(x => x.tr)), a = s(() => true), o = s(x => x.d < SPLIT), n = s(x => x.d >= SPLIT); return a.n < 100 || o.n < 30 || n.n < 30 ? "few" : a.m <= 0 || a.r <= 0 ? "no" : o.m > 0 && n.m > 0 && a.t >= 2 ? "yes" : "weak"; }
  function tile(rd) { if (rd || !F.native()) return ""; if (S.busy === "x") return "<span>Running…</span><small>keep the app open</small>"; const n = Object.keys(G).length; return `<span>${n ? (S.ixAll && n < S.ixAll ? `${n}/${S.ixAll} parts` : "5 years") : "Not run yet"}</span><small>Nifty 50 · Sensex · weekly</small>`; }
  function page() {
    const hd = K.CSS + `<div class="fBox"><div class="fHead">📊 Index backtest <small>Nifty 50 · Sensex · weekly expiry</small></div>${K.barD(false, false, true)}`, A = data(), L = A.L; if (!A.P.length) return hd + "</div>";
    const full = S.ixAll && A.P.length >= S.ixAll, dm = d => d.split("-").reverse().join("-"), c = v => `<td class="${cls(v)}">${inr(v)}</td>`, sum = f => Q3.sum(L.filter(f).map(x => x.tr)), tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`;
    const row = f => { const s = sum(f); return s.n ? `<td>${s.n}</td><td>${Math.round(s.w)} %</td><td class="${cls(s.r)}">${(s.r > 0 ? "+" : s.r < 0 ? "−" : "") + Math.abs(s.r).toFixed(2)}</td>${c(s.m)}<td>${s.t.toFixed(1)}</td>` : "<td>0</td><td>-</td><td>-</td><td>-</td><td>-</td>"; }, H = ["Calls", "Profit", "R / call", "₹ / call", "t"], Y = [...new Set(A.days.map(d => d.slice(0, 4)))];
    const V = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" }, R = Q3.report(L), U = IX.map(x => [x[5], y => y.s === x[0]]);
    const dear = (f, p) => { const M = L.filter(f); return M.length ? M.reduce((a, x) => a + money(x, x.lot, p)[1], 0) / M.length : 0; }, ends = [["SL", x => x.z], ["15:15, below 1:1", x => !x.z && !x.l], ["1:1", x => x.l === 1], ["1:2", x => x.l === 2], ["1:3", x => x.l === 3], ["1:4, all booked", x => x.l === 4]];
    return hd + `<div class="fSub">${dm(A.days[0])} → ${dm(A.days[A.days.length - 1])} · ${A.days.length} days</div>${A.odd ? `<div class="fWarn">⚠️ The premiums do not fit the expected expiry in ${A.odd} part(s) - send this to Claude before using the result</div>` : ""}${A.nolot.length ? `<div class="fWarn">⚠️ Lot size NOT FOUND: ${A.nolot.join(", ")} - not counted</div>` : ""}
      ${full ? U.map(([n, f]) => { const v = judge(L.filter(f)); return `<div class="${v === "yes" ? "fSub" : "fWarn"}">${n}: ${V[v]}</div>`; }).join("") : `<div class="fWarn">⏳ ${A.P.length}/${S.ixAll || "?"} parts - no verdict yet</div>`}${A.rows && A.nf / A.rows > 0.05 ? `<div class="fWarn">⚠️ ${Math.round(A.nf / A.rows * 100)} % of the calls without a full premium: the result can be off</div>` : ""}
      ${tb(H, U.concat([["Both", () => true]]).map(([n, f]) => [n, row(f)]))}
      ${U.map(([n, f]) => `<div class="fSub">${n} · year by year</div>${tb(H, Y.filter(y => L.some(x => f(x) && x.d.slice(0, 4) === y)).map(y => [y, row(x => f(x) && x.d.slice(0, 4) === y)]))}`).join("")}
      <div class="fSub">Bought dearer · ₹ / call</div>${tb(U.map(u => u[0]), [0, 0.25, 0.5, 1].map(p => [p ? p + " % dearer" : "At the call's price", U.map(u => c(dear(u[1], p))).join("")]))}
      <div class="fSub">What it asks of you · 1 lot each</div>${[["Calls in all · a week", `${L.length} · ${(L.length / A.days.length * 5).toFixed(1)}`], ["Money for a day's calls, average · most", `${inr(R.pay)} · ${inr(R.payMost)}`], ["Total", inr(R.tot)], ["Worst day", inr(R.worst)], ["Biggest fall", inr(-R.dd)], ["Losing calls in a row", R.lc]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <div class="fSub">How the calls ended</div>${ends.map(([n, f]) => { const k = L.filter(f).length; return `<div class="btR"><span>${n}</span><b>${k} · ${L.length ? (k / L.length * 100).toFixed(1) : 0} %</b></div>`; }).join("")}
      <small>After charges, with today's lots (${IX.map(x => `${x[0]} ${A.lot[x[0]] || "NOT FOUND"}`).join(", ")}). Weekly options, the next week when it expires today or tomorrow; Sensex from 15-05-2023. SL of the ⭐⭐⭐ calls. The rule is the one of the ⭐ share calls without VWAP and Volume (an index has no volume), fixed before the run. Not checked: bid–ask. Of ${A.sig} signals left out: ${A.iv} IV too dear; NOT FOUND: ${A.nf} without a premium or with minutes missing. The live INDICES cards use another rule (open interest), which cannot be tested on the past.</small></div>`;
  }
  // 🕰️ Index 6 months (25-Dec-2026, user: like "Dhan 6 months" of the shares): only Nifty 50 (his choice), the calls of the last 6 months out of the 5 years
  // saved above. Same rule, same calls, nothing asked again; "▶ Update" = the run above, which only fetches the days that are not there yet
  function six() {
    const A = data(), end = A.days[A.days.length - 1]; if (!end) return null; const from = add(end, -183), D = A.days.filter(d => d >= from), on = x => x.s === "NIFTY" && x.d >= from, P = A.P.filter(p => p.days.some(d => d >= from));
    return { from, days: D, short: A.days[0] > from, lot: A.lot.NIFTY, odd: P.some(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)), L: A.L.filter(on).map(x => Object.assign({}, x, { out: x.o })), nf: A.P.flatMap(p => p.rows).filter(x => on(x) && x.nf).length };
  }
  const tile6 = () => { if (S.busy === "x") return "<span>Running…</span><small>keep the app open</small>"; const Z = Object.keys(G).length ? six() : null; return Z ? `<span>${Z.days.length} days</span><small>Nifty 50 · after charges</small>` : "<span>Not run yet</span><small>Nifty 50 · weekly</small>"; };
  function page6() {
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`, Z = six(), hd = x => K.CSS + `<div class="fBox"><div class="fHead">🕰️ Index 6 months <small>${x}</small></div>${K.barD(false, false, "6")}`;
    if (!Z) return hd("Nifty 50 · weekly expiry · real premium") + "</div>"; const L = Z.L, top = hd(`Nifty 50 · ${dm(Z.days[0])} → ${dm(Z.days[Z.days.length - 1])} · ${Z.days.length} days`);
    const warn = `${Z.short ? `<div class="fWarn">⏳ Only from ${dm(Z.days[0])} on the phone so far</div>` : ""}${Z.odd ? '<div class="fWarn">⚠️ The premiums do not fit the expected expiry - send this to Claude before using the result</div>' : ""}`; if (!(Z.lot > 0)) return top + warn + '<div class="fWarn">⚠️ Lot size NOT FOUND: NIFTY</div></div>'; if (!L.length) return top + warn + '<div class="fWarn">No calls in these days</div></div>';
    const c = v => `<td class="${cls(v)}">${inr(v)}</td>`, tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`, li = R => R.map(([n, v, k]) => `<div class="btR"><span>${n}</span><b class="${k == null ? "" : cls(k)}">${v}</b></div>`).join(""), rs = (n, v) => [n, inr(v), v];
    const s = Q3.sum(L.map(x => x.tr)), T = Q3.traded(L), R = Q3.report(L), dear = p => L.reduce((a, x) => a + money(x, x.lot, p)[1], 0) / L.length, Mo = [...new Set(Z.days.map(d => d.slice(0, 7)))], tot = M => M.reduce((a, x) => a + x.tr[1], 0), win = M => M.length ? Math.round(M.filter(x => x.tr[1] > 0).length / M.length * 100) + " %" : "-";
    const END = x => x.z ? "SL" : x.l ? "1:" + x.l : "15:15", ends = [["SL", x => x.z], ["15:15, below 1:1", x => !x.z && !x.l], ["1:1", x => x.l === 1], ["1:2", x => x.l === 2], ["1:3", x => x.l === 3], ["1:4, all booked", x => x.l === 4]], v = s.n < 30 ? "⚠️ Too few calls" : s.m <= 0 ? "❌ A loss after charges" : s.t >= 2 ? "✅ In profit after charges" : "⚠️ In profit, but it can be luck";
    return top + warn + `<div class="fSub">After charges · 1 lot (${Z.lot})</div>${tb(["Calls", "a week", "Profit", "₹ / call", "₹ total"], [["Nifty 50", `<td>${s.n}</td><td>${(s.n / Z.days.length * 5).toFixed(1)}</td><td>${Math.round(s.w)} %</td>${c(s.m)}${c(R.tot)}`]].concat([["CE", "CALL (CE)"], ["PE", "PUT (PE)"]].map(([y, n]) => { const M = L.filter(x => x.y === y); return [n, `<td>${M.length}</td><td>${(M.length / Z.days.length * 5).toFixed(1)}</td><td>${win(M)}</td>${M.length ? c(tot(M) / M.length) + c(tot(M)) : "<td>-</td><td>-</td>"}`]; })))}<div class="${v[0] === "✅" ? "fSub" : "fWarn"}">${v}</div>
      <div class="fSub">Total trade in 6 months</div>${li([["Bought", inr(T.b)], ["Sold", inr(T.s)], ["Total trade (bought + sold)", inr(T.t)], rs("Before charges", T.g), ["Charges", inr(T.x)], ["Profit, % of the money bought", (T.m < 0 ? "−" : "") + Math.abs(T.m / T.b * 100).toFixed(2) + " %", T.m]])}
      <div class="fSub">Month by month</div>${tb(["Calls", "Profit", "₹ total"], Mo.map(m => { const M = L.filter(x => x.d.slice(0, 7) === m); return [`${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}`, `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M))}`]; }))}
      <div class="fSub">What it asks of you</div>${li([rs("₹ / call, bought 0.5 % dearer", dear(0.5)), rs("… 1 % dearer", dear(1)), rs("… 2 % dearer", dear(2)), rs("Biggest fall", -R.dd), rs("Worst day", R.worst), ["Losing days in a row", R.ld], ["Losing calls in a row", R.lc], ["Money for a day's calls, average", inr(R.pay)], ["… the most", inr(R.payMost)]])}
      <div class="fSub">How the calls ended</div>${li(ends.map(([n, f]) => { const k = L.filter(f).length; return [n, `${k} · ${(k / L.length * 100).toFixed(1)} %`]; }))}
      <details class="btD"><summary>Every call · ${L.length}</summary><div class="btT">${tb(["Option", "Bought", "Sold", "End", "₹"], L.slice().reverse().map(x => [`${dm(x.d).slice(0, 6)} ${x.h}`, `<td>${x.k} ${x.y}</td><td>${x.e.toFixed(2)}</td><td>${x.o.toFixed(2)}</td><td>${END(x)}</td>${c(x.tr[1])}`]))}</div></details>
      <small>These days are a part of the 5 years in "Index backtest", not a new proof. The rule of the live INDEX calls. With today's lot. Not checked: bid–ask.${Z.nf ? ` NOT FOUND: ${Z.nf} call(s) with minutes missing.` : ""} Signals without any premium are counted only in "Index backtest".</small></div>`;
  }
  // 🎯 Index 1:2 · 1:3 · 1:4 (25-Dec-2026, user): the same Nifty calls with the SL left where it was, all booked at 1:2, 1:3 or 1:4, else out at 15:15; beside
  // them the live way (SL trails). The minutes of the whole day are saved, so nothing is asked again. All rows have the same calls: one with minutes
  // missing for any of the four ways is in none of them. Only to look at: the live INDEX calls keep their rule
  const TO = [2, 3, 4], WAY = ["SL trails (live)", "1:2", "1:3", "1:4"];
  function fixed() {
    const A = data(), all = A.P.flatMap(p => p.rows).filter(x => x.s === "NIFTY"), end = A.days[A.days.length - 1]; let nf = 0; if (!end) return null; const L = [];
    all.forEach(x => { if (!x.fx) x.fx = TO.map(k => { const g = Q3.play(false, x, x.P, 1, k); return { o: g.p, w: g.why === "SL" ? "SL" : g.why === "15:15" ? "15:15" : "T", nf: gaps(g, x.P) }; }); if (x.nf || x.fx.some(f => f.nf)) { nf++; return; } if (!(A.lot.NIFTY > 0)) return;
      const W = [{ o: x.o, w: x.z ? "SL" : x.l ? "T" : "15:15" }].concat(x.fx).map(f => ({ o: f.o, w: f.w, tr: money({ d: x.d, e: x.e, sl: x.sl, o: f.o }, A.lot.NIFTY) })); L.push({ d: x.d, h: x.h, k: x.k, y: x.y, e: x.e, sl: x.sl, lot: A.lot.NIFTY, W }); });
    L.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0); return { L, nf, days: A.days, from: add(end, -183), lot: A.lot.NIFTY, odd: A.odd };
  }
  const tileT = () => S.busy === "x" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${Object.keys(G).length ? "SL not moved" : "Not run yet"}</span><small>Nifty 50 · 6 months · 5 years</small>`;
  function pageT() {
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`, Z = fixed(), hd = K.CSS + `<div class="fBox"><div class="fHead">🎯 Booked at 1:2, 1:3 or 1:4 <small>Nifty 50 · SL not moved · else out at 15:15</small></div>${K.barD(false, false, "6")}`; if (!Z) return hd + "</div>";
    const full = S.ixAll && Object.keys(G).length >= S.ixAll, warn = `${full ? "" : `<div class="fWarn">⏳ ${Object.keys(G).length}/${S.ixAll || "?"} parts - no verdict yet</div>`}${Z.odd ? '<div class="fWarn">⚠️ The premiums do not fit the expected expiry - send this to Claude before using the result</div>' : ""}`; if (!(Z.lot > 0)) return hd + warn + '<div class="fWarn">⚠️ Lot size NOT FOUND: NIFTY</div></div>'; if (!Z.L.length) return hd + warn + '<div class="fWarn">No calls</div></div>';
    const c = v => `<td class="${cls(v)}">${inr(v)}</td>`, na = "<td>-</td>", tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`, of = (L, i) => L.map(x => Object.assign({}, x, { o: x.W[i].o, tr: x.W[i].tr })), H4 = ["Trails", "1:2", "1:3", "1:4"];
    const L6 = Z.L.filter(x => x.d >= Z.from), d0 = Z.days.find(d => d >= Z.from), dn = Z.days[Z.days.length - 1], main = L => tb(["Profit", "₹ / call", "₹ total", "Biggest fall", "t"], WAY.map((n, i) => { if (!L.length) return [n, na.repeat(5)]; const M = of(L, i), s = Q3.sum(M.map(x => x.tr)), R = Q3.report(M); return [n, `<td>${Math.round(s.w)} %</td>${c(s.m)}${c(R.tot)}${c(-R.dd)}<td>${s.t.toFixed(1)}</td>`]; }));
    const endT = L => tb(["Target", "SL", "15:15"], TO.map((k, j) => ["1:" + k, ["T", "SL", "15:15"].map(w => { const n = L.filter(x => x.W[j + 1].w === w).length; return L.length ? `<td>${n} · ${Math.round(n / L.length * 100)} %</td>` : na; }).join("")])), avg = (L, i, p) => L.reduce((a, x) => a + money({ d: x.d, e: x.e, sl: x.sl, o: x.W[i].o }, x.lot, p)[1], 0) / L.length, tot = (L, i) => L.reduce((a, x) => a + x.W[i].tr[1], 0);
    const V = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" }, Y = [...new Set(Z.L.map(x => x.d.slice(0, 4)))], Mo = [...new Set(Z.days.filter(d => d >= Z.from).map(d => d.slice(0, 7)))];
    return hd + warn + `<div class="fSub">6 months · ${dm(d0)} → ${dm(dn)} · ${L6.length} calls</div>${main(L6)}
      <div class="fSub">${full ? "5 years" : "All so far"} · ${dm(Z.days[0])} → ${dm(dn)} · ${Z.L.length} calls</div>${main(Z.L)}${full ? WAY.map((n, i) => { const v = judge(of(Z.L, i)); return `<div class="${v === "yes" ? "fSub" : "fWarn"}">${n}: ${V[v]}</div>`; }).join("") : ""}
      <div class="fSub">Year by year · ₹ / call</div>${tb(H4, Y.map(y => { const M = Z.L.filter(x => x.d.slice(0, 4) === y); return [`${y} · ${M.length}`, H4.map((_, i) => c(tot(M, i) / M.length)).join("")]; }))}
      <div class="fSub">Last 6 months · ₹ total</div>${tb(H4, Mo.map(m => { const M = L6.filter(x => x.d.slice(0, 7) === m); return [`${MN[+m.slice(5) - 1]} ${m.slice(0, 4)} · ${M.length}`, H4.map((_, i) => c(tot(M, i))).join("")]; }))}
      <div class="fSub">How the calls ended · 6 months</div>${endT(L6)}<div class="fSub">… ${full ? "5 years" : "all so far"}</div>${endT(Z.L)}
      <div class="fSub">Bought dearer · ₹ / call · ${full ? "5 years" : "all so far"}</div>${tb(H4, [0, 0.5, 1, 2].map(p => [p ? p + " % dearer" : "At the call's price", H4.map((_, i) => c(avg(Z.L, i, p))).join("")]))}
      <details class="btD"><summary>Every call of 6 months · ${L6.length}</summary><div class="btT">${tb(["Option"].concat(H4), L6.slice().reverse().map(x => [`${dm(x.d).slice(0, 6)} ${x.h}`, `<td>${x.k} ${x.y}</td>${x.W.map(w => c(w.tr[1])).join("")}`]))}</div></details>
      <small>After charges, 1 lot (${Z.lot}). The same calls in every row. The best of several ways on old data looks better than it will be; the live INDEX calls keep their rule. Not checked: bid–ask.${Z.nf ? ` NOT FOUND: ${Z.nf} call(s) with minutes missing.` : ""}</small></div>`;
  }
  (async () => { await null; try { await load(); if (Object.keys(G).length) F.redraw(); } catch (e) {} })();
  window.mzIxBt = { run, tile, page, tile6, page6, tileT, pageT, _test: { gaps, six, fixed, expiries, signals, result, money, data, judge, G, IX, setExp: x => { EXP = x; }, load } };
})();
