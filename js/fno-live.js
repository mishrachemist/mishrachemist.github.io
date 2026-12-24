"use strict";
/* 🔍 Live or backtest? (24-Dec-2026, user: "3 of 4 days were in profit live - how can the past years lose? maybe the code is wrong")
   Every live ⭐ share call of the Log is played again on Dhan's 1-minute premiums with its own entry, SL and 1:2 target, and put beside
   what the Log says and beside the backtest's own calls of the same day. Also: how often were 3 of 4 days in profit in the 5 years? */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test; if (!K || !X) return;
  const { S, F, dbGet, dbPut, add, day, hm, esc, r2, inr, cls } = K, FROM = "2026-12-18"; let D = null, asked = false;
  const live = () => F.logLoad().filter(e => e.kind === "opt" && e.src === "scr" && !e.idx && e.pk && !e.ds && e.day >= FROM && e.entry > 0 && e.sl > 0 && e.t2 > 0);
  // what the Log itself says, the way its day-end summary counts (js/fno.js sumRows)
  const logExit = e => e.status === "T2" ? e.t2 : e.status === "T1" ? e.t1 : e.status === "SL" ? e.sl : e.status === "SQ OFF" ? e.lastP : null;
  // M = Map(minute's time -> [open, high, low, close]) of the very strike; from the first whole minute after the call
  function again(e, M) {
    const t0 = Math.floor(e.t / 60) * 60, bars = [], lost = []; const end = t0 - (+hm(t0).slice(0, 2) * 60 + +hm(t0).slice(3, 5)) * 60 + (15 * 60 + 15) * 60;
    for (let t = t0 + 60; t <= end; t += 60) { const x = M.get(t); if (x) bars.push({ t, o: x[0], h: x[1], l: x[2], c: x[3] }); else lost.push(t); }
    if (!bars.length) return { nf: 1, why: "minutes" }; bars.lost = lost; const g = X.walk({ p: e.entry, sl: e.sl, t1: e.t1, t2: e.t2 }, bars, false), near = [0, 60, 120, 180].map(x => M.get(t0 - x)).filter(Boolean), m = near.length ? [0, Math.max(...near.map(x => x[1])), Math.min(...near.map(x => x[2]))] : null;
    return { u: g.nf ? null : g.u[2], at: g.at, t1: g.t1hit ? 1 : 0, nf: g.nf ? 1 : 0, why: g.nf ? "minutes" : undefined, nx: bars[0].t - t0 <= 180 ? bars[0].o : null, lo: m ? m[2] : null, hi: m ? m[1] : null };
  }
  // the contract is found by its MONTH: a coming holiday moves the day (Jan-2027: the 26th is a holiday, NSE's contract is of the 25th)
  const run = () => K.job("l", "errL", async () => {
    S.strict = true; const id = await K.ids(), today = day(Date.now() / 1000), N = await K.candles("13", "IDX_I", "INDEX", add(FROM, -40), add(today, 1)), sess = [...new Set(Array.from(N[0], t => day(t)))], L = live(), R = {}; let n = 0; if (!L.length) throw new Error("No live ⭐ call in the Log since 18-12-2026");
    await K.pool(L, 3, async e => {
      const ex = X.expiries(e.day, sess), code = e.exp ? ex.findIndex(d => d.slice(0, 7) === X.iso8(e.exp).slice(0, 7)) + 1 : 0, M = new Map();
      if (id[e.sym] && code > 0) for (const off of [0, 1, -1, 2, -2, 3, -3]) { const A = await K.prem(id[e.sym], e.day, e.type, code, off, true); if (A) for (let i = 0; i < A[0].length; i++) if (Math.abs(A[6][i] - e.strike) < 0.01 && !M.has(A[0][i])) M.set(A[0][i], [A[1][i], A[2][i], A[3][i], A[4][i]]); }
      R[e.key] = M.size ? again(e, M) : { nf: 1, why: !id[e.sym] ? "share" : code > 0 ? "data" : "expiry" }; K.say(`Live calls ${++n}/${L.length}`); });
    D = { v: 2, at: Date.now(), R }; await dbPut("live", D);
  });
  const lotOf = e => e.lot > 0 ? e.lot : null;
  function rows() { return live().map(e => { const g = D && D.R[e.key], lot = lotOf(e), x = logExit(e), o = { e, lot, g, log: lot && x != null ? (x - e.entry) * lot : null }; if (g && g.u && lot) { o.real = g.u[2] * lot; o.net = o.real - X.cost(e.entry, e.entry + g.u[2], lot); o.same = e.status === g.u[0] || e.status === "SQ OFF" && g.u[0] === "15:15"; } return o; }); }
  // the backtest's own ⭐ calls: the newest result on the phone
  function btRows() { const P = X.cur5(), a = Object.values(P).flatMap(p => p.rows), last = a.reduce((m, x) => x.d > m ? x.d : m, ""), B = (window.mzFnoBt.load("fnoBtD") || {}).rows || []; return a.concat(B.filter(x => x.d > last)).filter(x => x.a && x.a[0] && x.lot > 0); }
  function dayMoney(L) { const m = new Map(); L.forEach(x => { const u = x.a[0][2], g = u[2] * x.lot, o = m.get(x.d) || { d: x.d, n: 0, g: 0, c: 0 }; o.n++; o.g += g; o.c += g - X.cost(x.e, x.e + u[2], x.lot); m.set(x.d, o); }); return [...m.values()].sort((a, b) => a.d < b.d ? -1 : 1); }
  function streaks(V) { const w = V.map(v => v > 0 ? 1 : 0); let a = 0, n = 0; for (let i = 0; i + 4 <= w.length; i++) { n++; if (w[i] + w[i + 1] + w[i + 2] + w[i + 3] >= 3) a++; } return { days: w.length ? w.reduce((x, y) => x + y, 0) / w.length * 100 : 0, four: n ? a / n * 100 : 0 }; }
  function tile(rd) { return rd || !F.native() ? "" : S.busy === "l" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${live().length} live ⭐ calls</span><small>played again on real minutes</small>`; }
  function page() {
    if (!asked) { asked = true; dbGet("live").then(x => { if (x && x.v === 2 && !D) { D = x; F.redraw(); } }).catch(() => {}); }
    const Q = rows(), bt = btRows(), BD = dayMoney(bt), dm = d => d.split("-").reverse().slice(0, 2).join("-"), mo = v => v == null ? "<td>NOT FOUND</td>" : `<td class="${cls(v)}">${inr(v)}</td>`, days = [...new Set(Q.map(q => q.e.day))].sort(), add1 = (L, k) => L.some(q => q[k] != null) ? L.reduce((a, q) => a + (q[k] || 0), 0) : null;
    const bar = K.barD(false, false, true), ok = Q.filter(q => q.g && q.g.u), inn = ok.filter(q => q.g.lo != null), fit = inn.filter(q => q.e.entry >= q.g.lo * 0.99 && q.e.entry <= q.g.hi * 1.01).length, dly = ok.filter(q => q.g.nx > 0).map(q => (q.g.nx / q.e.entry - 1) * 100), avg = dly.length ? dly.reduce((a, b) => a + b, 0) / dly.length : null, WH = { share: "share not known to Dhan", expiry: "expiry not found", data: "no data from Dhan", minutes: "minutes missing" }, no = Q.filter(q => !(q.g && q.g.u)).reduce((m, q) => { const k = WH[q.g && q.g.why] || "new since the last Compare"; m[k] = (m[k] || 0) + 1; return m; }, {}), both = ok.filter(q => q.log != null), s0 = streaks(BD.map(x => x.g)), s1 = streaks(BD.map(x => x.c));
    const T = D ? `<div class="fSub">Your live ⭐ share calls</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Log says</th><th>Real minutes</th><th>After charges</th></tr></thead><tbody>${days.concat(["All"]).map(d => { const L = d === "All" ? Q : Q.filter(q => q.e.day === d); return `<tr><td>${d === "All" ? d : dm(d)}</td><td>${L.length}</td>${mo(add1(L, "log"))}${mo(add1(L, "real"))}${mo(add1(L, "net"))}</tr>`; }).join("")}</tbody></table></div>
      ${[["Played again", `${ok.length} of ${Q.length}`], ["Same ending as the Log", `${ok.filter(q => q.same).length} of ${ok.length}`], ...Object.entries(no).map(([k, v]) => ["Not played: " + k, v]), ["Played calls: Log · real minutes", `${inr(add1(both, "log"))} · ${inr(add1(both, "real"))}`], ["Entry price fits Dhan's last 3 minutes", `${fit} of ${inn.length}`], ["Price one minute after the call", avg == null ? "NOT FOUND" : `${avg > 0 ? "+" : avg < 0 ? "−" : ""}${Math.abs(avg).toFixed(1)} %`]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <details class="btD"><summary>Calls with another ending</summary><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Log</th><th>Real</th></tr></thead><tbody>${ok.filter(q => !q.same).map(q => `<tr><td class="btN">${dm(q.e.day)} ${hm(q.e.t)}<br><small>${esc(q.e.sym)} ${q.e.strike} ${q.e.type} · ${q.e.entry}</small></td><td>${esc(q.e.status)}${q.e.endAt ? "<br><small>" + esc(q.e.endAt) + "</small>" : ""}</td><td>${esc(q.g.u[0])}<br><small>${esc(q.g.at || "")}</small></td></tr>`).join("")}</tbody></table></div></details>` : "";
    const same = days.map(d => { const L = Q.filter(q => q.e.day === d), B = bt.filter(x => x.d === d), k = new Set(B.map(x => x.s + x.k + x.y)), m = BD.find(x => x.d === d); return [d, L.length, B.length, L.filter(q => k.has(q.e.sym + q.e.strike + q.e.type)).length, m ? m.g : null, m ? m.c : null]; }).filter(x => x[2]);
    return K.CSS + `<div class="fBox"><div class="fHead">🔍 Live or backtest?</div>${bar}${T}
      ${same.length ? `<div class="fSub">The backtest on the same days</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Live</th><th>Backtest</th><th>In both</th><th>Before charges</th><th>After</th></tr></thead><tbody>${same.map(x => `<tr><td>${dm(x[0])}</td><td>${x[1]}</td><td>${x[2]}</td><td>${x[3]}</td>${mo(x[4])}${mo(x[5])}</tr>`).join("")}</tbody></table></div>` : ""}
      ${BD.length > 50 ? `<div class="fSub">Backtest · ${BD.length} days</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Before charges</th><th>After charges</th></tr></thead><tbody><tr><td class="btN">Days in profit</td><td>${s0.days.toFixed(0)} %</td><td>${s1.days.toFixed(0)} %</td></tr><tr><td class="btN">4 days in a row with 3 or 4 in profit</td><td>${s0.four.toFixed(0)} %</td><td>${s1.four.toFixed(0)} %</td></tr><tr><td class="btN">₹ a day, 1 lot each</td>${mo(BD.reduce((a, x) => a + x.g, 0) / BD.length)}${mo(BD.reduce((a, x) => a + x.c, 0) / BD.length)}</tr></tbody></table></div>` : ""}
      <small>Log: before charges; till 22-12 a call that touched 1:1 and fell to SL was counted at 1:1. Real minutes: booked at 1:2, SL stays, out at 15:15.</small></div>`;
  }
  window.mzLive = { run, tile, page, _test: { again, rows, streaks, dayMoney, btRows, live, set: d => { D = d; asked = true; } } };
})();
