"use strict";
/* 🔍 Live or backtest? (24-Dec-2026, user: "3 of 4 days were in profit live - how can the past years lose? maybe the code is wrong")
   25-Dec-2026: ⭐⭐⭐ and ⭐⭐⭐½ calls too (their trailing SL, and whether the 5-minute watch was right); ⭐ calls only till 24-Dec-2026.
   Every live ⭐ share call of the Log is played again on Dhan's 1-minute premiums with its own entry, SL and 1:2 target, and put beside
   what the Log says and beside the backtest's own calls of the same day. Also: how often were 3 of 4 days in profit in the 5 years? */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test; if (!K || !X) return;
  const { S, F, dbGet, dbPut, add, day, hm, esc, r2, inr, cls } = K, FROM = "2026-12-18", OLD_TO = "2026-12-25"; let D = null, asked = false;
  const live = () => F.logLoad().filter(e => e.kind === "opt" && e.src === "scr" && !e.idx && e.pk && !e.ds && e.day >= FROM && e.day < OLD_TO && e.entry > 0 && e.sl > 0 && e.t2 > 0);
  const live3 = () => F.logLoad().filter(e => e.kind === "opt" && (e.ts || F.hsOn(e)) && e.final && e.entry > 0 && e.sl > 0 && e.l2 > 0);
  // the trailing SL of js/fno.js on real minutes: SL first in every minute, a level lifts the SL at the end of its minute; prices from the ⭐⭐⭐ call (ref)
  function trail(e, bars) {
    const o = e.ref || e.entry, R = o - e.sl, tg = o + 4 * R; let sl = e.sl, k = 0, last = null; const end = (s, p, b) => bars.lost.filter(t => t < b.t).length > 10 ? { nf: 1, why: "minutes" } : { s, p, k, at: hm(b.t) };
    for (const b of bars) {
      if (hm(b.t) >= "15:15") return end("15:15", b.o, b); const one = b === bars[0];
      if (b.l <= sl + 1e-9) return end(k ? "TRAIL" : "SL", !one && b.h < sl ? b.h : sl, b);
      if (b.h >= tg - 1e-9) return end("1:4", !one && b.l > tg ? b.l : tg, b);
      const g = Math.min(3, Math.floor((b.h - o) / R + 1e-9)); if (g >= (e.l1 ? 1 : 2) && g > k) { k = g; sl = F.tick(o + k * R); if (b.c <= sl) return end("TRAIL", sl, b); }
      last = b;
    }
    return last && hm(last.t) >= "15:00" ? end("15:15", last.c, last) : { nf: 1, why: "minutes" };
  }
  function again3(e, M) {
    const t0 = Math.floor(e.t / 60) * 60, bars = [], lost = [], end = Date.parse(e.day + "T15:15:00+05:30") / 1000; for (let t = t0 + 60; t <= end; t += 60) { const x = M.get(t); if (x) bars.push({ t, o: x[0], h: x[1], l: x[2], c: x[3] }); else lost.push(t); }
    if (!bars.length) return { nf: 1, why: "minutes" }; bars.lost = lost; const g = trail(e, bars);
    if (e.ts) { const W = [1, 2, 3, 4, 5].map(i => M.get(t0 + i * 60)).filter(Boolean); g.dip = W.length < 3 ? null : W.some(x => x[2] <= e.entry - 0.05 + 1e-9) ? 1 : 0; }      // did it trade a tick below the call's price in the 5 minutes after it?
    return g;
  }
  const end3 = e => e.status === "T2" ? "1:4" : e.status === "TRAIL" ? "TRAIL" + e.tk : e.status === "SQ OFF" ? "15:15" : e.status;
  function rows3() { return live3().map(e => { const g = D && D.R[e.key], o = { e, g, log: F.netOf(e) }; if (g && g.s && e.lot > 0) { o.real = (g.p - e.entry) * e.lot - X.cost(e.entry, g.p, e.lot); o.same = o.log == null ? null : end3(e) === (g.s === "TRAIL" ? "TRAIL" + g.k : g.s); } return o; }); }
  // the 5-minute watch: what the Log decided against the real minutes (known from the ⭐⭐⭐ call of the same option)
  function watch3() { const o = { ok: 0, missed: 0, wrong: 0 }; if (!D) return o; F.logLoad().filter(e => e.hs && (F.hsOn(e) || e.status === "DIPPED")).forEach(e => { const g = D.R[e.key.slice(0, -1) + "3"]; if (!g || g.dip == null) return; const b = F.hsOn(e); if (b === !g.dip) o.ok++; else if (b) o.missed++; else o.wrong++; }); return o; }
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
    S.strict = true; const id = await K.ids(), today = day(Date.now() / 1000), N = await K.candles("13", "IDX_I", "INDEX", add(FROM, -40), add(today, 1)), sess = [...new Set(Array.from(N[0], t => day(t)))], A0 = live().concat(live3()); if (!A0.length) throw new Error("No live call in the Log yet"); if (!D) { const x = await dbGet("live").catch(() => null); if (x && x.v === 2) D = x; }
    const R = Object.assign({}, D && D.R), L = A0.filter(e => !(R[e.key] && (R[e.key].u || R[e.key].s))); let n = 0;      // a call played once is not asked again
    await K.pool(L, 3, async e => {
      const ex = X.expiries(e.day, sess), code = e.exp ? ex.findIndex(d => d.slice(0, 7) === X.iso8(e.exp).slice(0, 7)) + 1 : 0, M = new Map();
      if (id[e.sym] && code > 0) for (const off of [0, 1, -1, 2, -2, 3, -3]) { const A = await K.prem(id[e.sym], e.day, e.type, code, off, true); if (A) for (let i = 0; i < A[0].length; i++) if (Math.abs(A[6][i] - e.strike) < 0.01 && !M.has(A[0][i])) M.set(A[0][i], [A[1][i], A[2][i], A[3][i], A[4][i]]); }
      R[e.key] = M.size ? (e.pk ? again : again3)(e, M) : { nf: 1, why: !id[e.sym] ? "share" : code > 0 ? "data" : "expiry" }; K.say(`Live calls ${++n}/${L.length}`); });
    D = { v: 2, at: Date.now(), R }; await dbPut("live", D);
  });
  const lotOf = e => e.lot > 0 ? e.lot : null;
  function rows() { return live().map(e => { const g = D && D.R[e.key], lot = lotOf(e), x = logExit(e), o = { e, lot, g, log: lot && x != null ? (x - e.entry) * lot : null }; if (g && g.u && lot) { o.real = g.u[2] * lot; o.net = o.real - X.cost(e.entry, e.entry + g.u[2], lot); o.same = e.status === g.u[0] || e.status === "SQ OFF" && g.u[0] === "15:15"; } return o; }); }
  // the backtest's own ⭐ calls: the newest result on the phone
  function btRows() { const P = X.cur5(), a = Object.values(P).flatMap(p => p.rows), last = a.reduce((m, x) => x.d > m ? x.d : m, ""), B = (window.mzFnoBt.load("fnoBtD") || {}).rows || []; return a.concat(B.filter(x => x.d > last)).filter(x => x.a && x.a[0] && x.lot > 0); }
  function dayMoney(L) { const m = new Map(); L.forEach(x => { const u = x.a[0][2], g = u[2] * x.lot, o = m.get(x.d) || { d: x.d, n: 0, g: 0, c: 0 }; o.n++; o.g += g; o.c += g - X.cost(x.e, x.e + u[2], x.lot); m.set(x.d, o); }); return [...m.values()].sort((a, b) => a.d < b.d ? -1 : 1); }
  function streaks(V) { const w = V.map(v => v > 0 ? 1 : 0); let a = 0, n = 0; for (let i = 0; i + 4 <= w.length; i++) { n++; if (w[i] + w[i + 1] + w[i + 2] + w[i + 3] >= 3) a++; } return { days: w.length ? w.reduce((x, y) => x + y, 0) / w.length * 100 : 0, four: n ? a / n * 100 : 0 }; }
  function tile(rd) { return rd || !F.native() ? "" : S.busy === "l" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${live3().length} live calls</span><small>played again on real minutes</small>`; }
  function page() {
    if (!asked) { asked = true; dbGet("live").then(x => { if (x && x.v === 2 && !D) { D = x; F.redraw(); } }).catch(() => {}); }
    const Q = rows(), bt = btRows(), BD = dayMoney(bt), dm = d => d.split("-").reverse().slice(0, 2).join("-"), mo = v => v == null ? "<td>NOT FOUND</td>" : `<td class="${cls(v)}">${inr(v)}</td>`, days = [...new Set(Q.map(q => q.e.day))].sort(), add1 = (L, k) => L.some(q => q[k] != null) ? L.reduce((a, q) => a + (q[k] || 0), 0) : null;
    const bar = K.barD(false, true), ok = Q.filter(q => q.g && q.g.u), inn = ok.filter(q => q.g.lo != null), fit = inn.filter(q => q.e.entry >= q.g.lo * 0.99 && q.e.entry <= q.g.hi * 1.01).length, dly = ok.filter(q => q.g.nx > 0).map(q => (q.g.nx / q.e.entry - 1) * 100), avg = dly.length ? dly.reduce((a, b) => a + b, 0) / dly.length : null, WH = { share: "share not known to Dhan", expiry: "expiry not found", data: "no data from Dhan", minutes: "minutes missing" }, no = Q.filter(q => !(q.g && q.g.u)).reduce((m, q) => { const k = WH[q.g && q.g.why] || "new since the last Compare"; m[k] = (m[k] || 0) + 1; return m; }, {}), both = ok.filter(q => q.log != null), s0 = streaks(BD.map(x => x.g)), s1 = streaks(BD.map(x => x.c));
    const T = D ? `<div class="fSub">Your live ⭐ share calls</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Log says</th><th>Real minutes</th><th>After charges</th></tr></thead><tbody>${days.concat(["All"]).map(d => { const L = d === "All" ? Q : Q.filter(q => q.e.day === d); return `<tr><td>${d === "All" ? d : dm(d)}</td><td>${L.length}</td>${mo(add1(L, "log"))}${mo(add1(L, "real"))}${mo(add1(L, "net"))}</tr>`; }).join("")}</tbody></table></div>
      ${[["Played again", `${ok.length} of ${Q.length}`], ["Same ending as the Log", `${ok.filter(q => q.same).length} of ${ok.length}`], ...Object.entries(no).map(([k, v]) => ["Not played: " + k, v]), ["Played calls: Log · real minutes", `${inr(add1(both, "log"))} · ${inr(add1(both, "real"))}`], ["Entry price fits Dhan's last 3 minutes", `${fit} of ${inn.length}`], ["Price one minute after the call", avg == null ? "NOT FOUND" : `${avg > 0 ? "+" : avg < 0 ? "−" : ""}${Math.abs(avg).toFixed(1)} %`]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <details class="btD"><summary>Calls with another ending</summary><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Log</th><th>Real</th></tr></thead><tbody>${ok.filter(q => !q.same).map(q => `<tr><td class="btN">${dm(q.e.day)} ${hm(q.e.t)}<br><small>${esc(q.e.sym)} ${q.e.strike} ${q.e.type} · ${q.e.entry}</small></td><td>${esc(q.e.status)}${q.e.endAt ? "<br><small>" + esc(q.e.endAt) + "</small>" : ""}</td><td>${esc(q.g.u[0])}<br><small>${esc(q.g.at || "")}</small></td></tr>`).join("")}</tbody></table></div></details>` : "";
    const Q3 = rows3(), W3 = watch3(), part3 = (n, f) => { const L = Q3.filter(q => f(q.e)), P = L.filter(q => q.real != null), B = P.filter(q => q.log != null), dd = [...new Set(L.map(q => q.e.day))].sort(), odd = B.filter(q => !q.same), why = L.filter(q => q.real == null).reduce((m, q) => { const k = !(q.e.lot > 0) ? "no lot size" : WH[q.g && q.g.why] || "new since the last Compare"; m[k] = (m[k] || 0) + 1; return m; }, {}); if (!L.length) return "";
      return `<div class="fSub">${n} · after charges</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Log says</th><th>Real minutes</th></tr></thead><tbody>${dd.concat(["All"]).map(d => { const z = d === "All" ? L : L.filter(q => q.e.day === d), y = z.filter(q => B.includes(q)); return `<tr><td>${d === "All" ? d : dm(d)}</td><td>${y.length} of ${z.length}</td>${mo(add1(y, "log"))}${mo(add1(y, "real"))}</tr>`; }).join("")}</tbody></table></div>${[["Same ending as the Log", `${B.length - odd.length} of ${B.length}`], ...(P.length > B.length ? [["No result in the Log (not read till 15:00)", P.length - B.length]] : []), ...Object.entries(why).map(([k, v]) => ["Not played: " + k, v])].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      ${odd.length ? `<details class="btD"><summary>Calls with another ending</summary>${odd.map(q => `<div class="btR"><span>${dm(q.e.day)} ${hm(q.e.t)} <b>${esc(q.e.sym)} ${q.e.strike} ${q.e.type}</b></span><span>Log ${esc(end3(q.e))}${q.e.endAt ? " " + esc(q.e.endAt) : ""} · real ${esc(q.g.s)}${q.g.k ? " 1:" + q.g.k : ""} ${esc(q.g.at)}</span></div>`).join("")}</details>` : ""}`; };
    const N3 = Q3.length ? part3("⭐⭐⭐", e => !!e.ts) + part3(F.half, e => !!e.hs) + (W3.ok + W3.missed + W3.wrong ? `<div class="fSub">Was the 5-minute watch right?</div>${[["Right", W3.ok], ["Bought, but it had fallen between two readings", W3.missed], ["Left out, but the minutes show no fall", W3.wrong]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}` : "") : '<div class="fSub">No finished ⭐⭐⭐ call yet</div>';
    const same = days.map(d => { const L = Q.filter(q => q.e.day === d), B = bt.filter(x => x.d === d), k = new Set(B.map(x => x.s + x.k + x.y)), m = BD.find(x => x.d === d); return [d, L.length, B.length, L.filter(q => k.has(q.e.sym + q.e.strike + q.e.type)).length, m ? m.g : null, m ? m.c : null]; }).filter(x => x[2]);
    return K.CSS + `<div class="fBox"><div class="fHead">🔍 Live or backtest?</div>${bar}${N3}<details class="btD"><summary>The ⭐ calls till 24-12-2026</summary>${T}
      ${same.length ? `<div class="fSub">The backtest on the same days</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Live</th><th>Backtest</th><th>In both</th><th>Before charges</th><th>After</th></tr></thead><tbody>${same.map(x => `<tr><td>${dm(x[0])}</td><td>${x[1]}</td><td>${x[2]}</td><td>${x[3]}</td>${mo(x[4])}${mo(x[5])}</tr>`).join("")}</tbody></table></div>` : ""}
      ${BD.length > 50 ? `<div class="fSub">Backtest · ${BD.length} days</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Before charges</th><th>After charges</th></tr></thead><tbody><tr><td class="btN">Days in profit</td><td>${s0.days.toFixed(0)} %</td><td>${s1.days.toFixed(0)} %</td></tr><tr><td class="btN">4 days in a row with 3 or 4 in profit</td><td>${s0.four.toFixed(0)} %</td><td>${s1.four.toFixed(0)} %</td></tr><tr><td class="btN">₹ a day, 1 lot each</td>${mo(BD.reduce((a, x) => a + x.g, 0) / BD.length)}${mo(BD.reduce((a, x) => a + x.c, 0) / BD.length)}</tr></tbody></table></div>` : ""}
      <small>Log: before charges; till 22-12 a call that touched 1:1 and fell to SL was counted at 1:1. Real minutes: booked at 1:2, SL stays, out at 15:15.</small></details>
      <small>Real minutes: from the first whole minute after the purchase. Not checked: bid–ask.</small></div>`;
  }
  window.mzLive = { run, tile, page, _test: { live3, rows3, watch3, again3, trail, again, rows, streaks, dayMoney, btRows, live, set: d => { D = d; asked = true; } } };
})();
