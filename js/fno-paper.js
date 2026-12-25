"use strict";
/* 🤖 Paper robot (25-Dec-2026, user): trades the live 📊 INDEX calls (Nifty 50, weekly options) by itself with play money. NOTHING is sent to a broker: this file
   has no address, no token and no order call. (Dhan has no paper trading: its sandbox fills every order at 100, so real prices are used here instead.)
   - buys a new call at NSE's ask of that reading, sells at the bid of the reading that ends the call (an SL never better than its own price, the 1:4 target at its own
     price because that is a waiting sell order), after all charges;
   - SL and targets are the ones of the call (js/fno.js, logWatchOptions): at 1:1 / 1:2 / 1:3 the SL goes up, all booked at 1:4, out at 15:15;
   - one position at a time; no call whose SL would lose more than what is left of the day's loss limit; at the limit everything is sold and the day is over;
   - STOP sells at the bid and ends the day. A call seen more than 2 minutes late is not bought. Without an ask, a bid or a lot size: NOT FOUND, never guessed.
   sync() runs after every reading of the Nifty option chain, in the app and in its background page (scr-bg.html). Kept on the phone: "fnoPaper1". */
(function () {
  const F = window.mzFno && mzFno._bt; if (!F) return;
  const KEY = "fnoPaper1", DEF = { on: true, money: 50000, lots: 1, loss: 5000 }, LATE = 120, KEEP = 1500, SYM = "NIFTY";
  const now = () => Date.now() / 1000, today = () => F.day(now()), f2 = v => (+v).toFixed(2), esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function load() { let B = null; try { B = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {} B = B && B.v === 1 ? B : { v: 1, p: [], s: [], stop: "" }; B.c = Object.assign({}, DEF, B.c); return B; }
  function save(B) { B.p = B.p.slice(-KEEP); B.s = B.s.slice(-KEEP); try { localStorage.setItem(KEY, JSON.stringify(B)); } catch (e) { if (typeof mzErrAdd === "function") mzErrAdd("Paper robot not saved", String(e && e.message || e)); } }
  const tell = (t, x) => { try { if (window.MoltrixApp && MoltrixApp.notify) MoltrixApp.notify(t, x); } catch (e) {} };
  const name = p => `${SYM} ${p.k} ${p.y}`, rs = v => (v < 0 ? "−₹" : v > 0 ? "+₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN"), rp = v => (v < 0 ? "−₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN");
  const plAt = (p, x) => (x - p.e) * p.q - F.optCost(p.e, x, p.q), risk = p => -plAt(p, p.sl0);
  // the day's result for the loss limit: a sale whose price is NOT FOUND counts as a full SL there; an open position at its last bid
  const dayPl = (B, d) => B.p.filter(p => p.day === d).reduce((a, p) => a + (p.done ? p.pl == null ? -risk(p) : p.pl : p.bid > 0 ? plAt(p, p.bid) : 0), 0);
  const allPl = B => B.p.reduce((a, p) => a + (p.done && p.pl != null ? p.pl : 0), 0);
  function close(p, x, why) {
    const v = x > 0 ? Math.round(x * 100) / 100 : null; Object.assign(p, { done: 1, x: v, tx: now(), why, pl: v == null ? null : Math.round(plAt(p, v) * 100) / 100 }); p.o.push([p.tx, "SELL", v, why]);
    tell(`🤖 PAPER · sold ${name(p)}`, `${why} · ${v == null ? "price NOT FOUND" : f2(p.e) + " → " + f2(v) + " · " + rs(p.pl) + " after charges"}`);
  }
  function follow(B, p, e) {
    if (!e) { if (p.day < today()) close(p, null, "Call no longer in the Log"); return; }
    if (e.bid > 0) p.bid = e.bid; else delete p.bid; if (e.lastP > 0) p.last = e.lastP; if (e.seenAt) p.at = e.seenAt;
    if (e.tsl && e.tsl !== p.sl) { p.sl = e.tsl; p.tk = e.tk; p.o.push([now(), "SL", e.tsl, "1:" + e.tk + " reached"]); }
    if (F.isDone(e)) { const b = e.bid > 0 ? e.bid : null, s = e.status; close(p, s === "T2" ? e.t2 : b == null ? null : s === "SL" ? Math.min(e.sl, b) : s === "TRAIL" ? Math.min(e.tsl, b) : b, s === "T2" ? "1:4, all booked" : s === "SL" ? "SL" : s === "TRAIL" ? "SL at 1:" + e.tk : "15:15"); }
    else if (e.final) close(p, null, "Premium not read till 15:00");
    else if (p.day === today() && p.bid > 0 && dayPl(B, p.day) <= -B.c.loss) { close(p, p.bid, "Day's loss limit"); B.stop = p.day; B.stopWhy = "loss limit"; }
  }
  // why this call is not bought ("" = buy it)
  function no(B, e, q) {
    const c = B.c, d = e.day; if (!c.on) return "Robot was off"; if (B.stop === d) return B.stopWhy === "loss limit" ? "Day's loss limit reached" : "STOP was pressed"; if (now() - e.t > LATE) return "Seen too late"; if (e.final) return "Call already over";
    if (!(e.lot > 0)) return "Lot size NOT FOUND"; if (!(e.ask > 0)) return "Ask price NOT FOUND"; if (B.p.some(p => !p.done)) return "A position is open";
    const p = { e: e.ask, q, sl0: e.sl }, left = c.loss + dayPl(B, d); if (risk(p) > left) return `Its SL would lose ${rp(risk(p))}, only ${rp(Math.max(0, left))} left for the day`; const m = c.money + allPl(B); if (e.ask * q > m) return `Needs ${rp(e.ask * q)}, only ${rp(m)} there`; return "";
  }
  function sync() {
    if (!F.native()) return; const B = load(), L = F.logLoad().filter(e => e.nx && e.sym === SYM), by = new Map(L.map(e => [e.key, e])), was = JSON.stringify(B), d = today();
    B.p.filter(p => !p.done).forEach(p => follow(B, p, by.get(p.key)));
    const known = new Set(B.p.map(p => p.key).concat(B.s.map(s => s.key)));
    L.filter(e => e.day === d && !known.has(e.key)).sort((a, b) => a.t - b.t).forEach(e => {
      const q = (e.lot || 0) * B.c.lots, why = no(B, e, q); if (why) { B.s.push({ key: e.key, day: e.day, t: e.t, k: e.strike, y: e.type, why }); return; }
      const p = { key: e.key, day: e.day, k: e.strike, y: e.type, exp: e.exp, q, t: now(), e: e.ask, c: e.entry, sl0: e.sl, sl: e.sl, t4: e.t2, o: [] }; p.o.push([p.t, "BUY", p.e, `${q} pcs`], [p.t, "SL", p.sl, "first SL"]); B.p.push(p);
      tell(`🤖 PAPER · bought ${name(p)}`, `${q} × ${f2(p.e)} = ${rp(q * p.e)} · SL ${f2(p.sl)} · play money`);
    });
    if (JSON.stringify(B) !== was) save(B);
  }
  // STOP: the position is sold at the bid of a new reading, and nothing more is bought today
  let busy = false;
  async function stop() {
    if (busy) return; busy = true; UI.msg = ""; { const B = load(); B.stop = today(); B.stopWhy = "STOP"; save(B); } F.redraw();
    try { let B = load(), p = B.p.find(x => !x.done); if (p) { if (!F.mktOpen()) UI.msg = "The market is closed: the open position could not be sold";
        else { const t0 = Date.now(); try { await F.chainOnly(SYM, p.exp); } catch (e) {} sync(); B = load(); p = B.p.find(x => !x.done); if (p) { if (p.bid > 0 && p.at >= t0) { close(p, p.bid, "STOP"); save(B); } else UI.msg = "⚠️ No buying price from NSE: still open. Press STOP again."; } } } } finally { busy = false; F.redraw(); }
  }
  const UI = { msg: "", set: false, d: {} };
  function act(a) {
    const B = load();
    if (a === "ppon") { B.c.on = !B.c.on; save(B); } else if (a === "ppstop") { if (confirm("STOP: sell the paper position now and buy nothing more today?")) stop(); return; }
    else if (a === "ppgo") { B.stop = ""; B.stopWhy = ""; save(B); }
    else if (a === "ppset") { UI.set = !UI.set; UI.d = {}; }
    else if (a === "ppsave") { const g = id => { const x = document.getElementById(id), v = x ? Number(x.value) : NaN; return isFinite(v) ? v : NaN; }, m = Math.round(g("ppMoney")), l = g("ppLots"), s = Math.round(g("ppLoss"));
      if (!(m >= 1000 && m <= 1e8) || !(l >= 1 && l <= 20 && l === Math.round(l)) || !(s >= 500 && s <= m)) { UI.msg = "Money from ₹1,000, lots 1 to 20, loss limit from ₹500 up to the money"; } else { Object.assign(B.c, { money: m, lots: l, loss: s }); save(B); UI.msg = "Saved: for the next call"; UI.set = false; UI.d = {}; } }
    else if (a === "ppnew") { if (B.p.some(p => !p.done)) UI.msg = "First sell the open position (STOP)"; else if (confirm("Start the paper account again? All its trades on this phone are deleted.")) { const n = load(); save({ v: 1, c: n.c, p: [], s: n.s.concat(n.p.map(p => ({ key: p.key, day: p.day, t: p.t, k: p.k, y: p.y, why: "Account started again", h: 1 }))).filter(s => s.day === today()).map(s => Object.assign(s, { h: 1 })), stop: n.stop, stopWhy: n.stopWhy }); } }
    F.redraw();
  }
  document.addEventListener("input", e => { if (e.target && /^pp(Money|Lots|Loss)$/.test(e.target.id || "")) UI.d[e.target.id] = e.target.value; });
  function sums(P) {
    const V = P.filter(p => p.done && p.pl != null), n = V.length, tot = V.reduce((a, p) => a + p.pl, 0), D = new Map(); let c = 0, pk = 0, dd = 0; V.slice().sort((a, b) => a.tx - b.tx).forEach(p => { c += p.pl; pk = Math.max(pk, c); dd = Math.max(dd, pk - c); D.set(p.day, (D.get(p.day) || 0) + p.pl); });
    return { n, tot, dd, win: V.filter(p => p.pl > 0).length, nf: P.filter(p => p.done && p.pl == null).length, worst: Math.min(0, ...D.values()), slip: V.reduce((a, p) => a + (p.e - p.c) * p.q, 0) };
  }
  function tile() { if (!F.native()) return ""; const B = load(), d = today(), n = B.p.filter(p => p.day === d).length, o = B.p.some(p => !p.done), t = sums(B.p); return `<span>${!B.c.on ? "OFF" : o ? "1 position open" : t.n ? rs(t.tot) : "ON"}</span><small>play money · ${n} today · ${B.p.length} in all</small>`; }
  function page() {
    const B = load(), C = B.c, d = today(), hm = t => F.hm(t), op = B.p.find(p => !p.done), S = sums(B.p), dp = dayPl(B, d), stopped = B.stop === d, wk = F.day(now() - 6 * 86400), cl = v => v > 0 ? "fOk" : v < 0 ? "fNo" : "", dm = x => x.split("-").reverse().join("-");
    const li = (a, b, c) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:12px;border-top:1px dashed rgba(148,163,184,.2)"><span>${a}</span><b class="${c || ""}" style="text-align:right">${b}</b></div>`, bt = (a, t, x) => `<button type="button" data-act="${a}" class="scrGo ${x || ""}">${t}</button>`;
    const row = (n, P) => { const s = sums(P); return `<tr><td>${n}</td><td>${s.n}</td>${s.n ? `<td>${Math.round(s.win / s.n * 100)} %</td><td class="${cl(s.tot)}">${rs(s.tot / s.n)}</td><td class="${cl(s.tot)}">${rs(s.tot)}</td>` : "<td>-</td><td>-</td><td>-</td>"}</tr>`; };
    const inp = (id, t, v) => `<label style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:5px 0;font-size:12px"><span>${t}</span><input id="${id}" type="number" inputmode="numeric" value="${esc(UI.d[id] != null ? UI.d[id] : v)}" style="width:120px;margin:0;padding:7px 8px;border-radius:8px;border:1px solid #475569;background:#0b1220;color:#fff;text-align:right"></label>`;
    const E = { BUY: "fOk", SELL: "fNo", SL: "" }, ord = p => `<div style="padding:7px 0;border-top:1px solid rgba(148,163,184,.25)"><div style="display:flex;justify-content:space-between;gap:10px"><b>${name(p)}</b><b class="${p.done ? cl(p.pl) : ""}">${!p.done ? "open" : p.pl == null ? "NOT FOUND" : rs(p.pl)}</b></div>${p.o.map(o => `<div style="display:flex;gap:10px;font-size:12px;padding:2px 0"><span style="width:44px">${hm(o[0])}</span><b class="${E[o[1]]}" style="width:36px">${o[1]}</b><span style="width:62px;text-align:right">${o[2] == null ? "-" : f2(o[2])}</span><span>${esc(o[3])}</span></div>`).join("")}</div>`;
    const days = [...new Set(B.p.map(p => p.day).concat(B.s.filter(s => !s.h).map(s => s.day)))].sort().reverse().slice(0, 60), why = {}; B.s.filter(s => !s.h).forEach(s => { const w = s.why.replace(/₹[\d,]+/g, "₹…"); why[w] = (why[w] || 0) + 1; });
    return `<div class="fBox"><div class="fHead">🤖 Paper robot <small>Nifty 50 · play money · no real orders</small></div>
      <div class="fBar">${bt("ppon", C.on ? "Robot: ON" : "Robot: OFF", C.on ? "on" : "")}${stopped ? bt("ppgo", "▶ Trade again today") : bt("ppstop", busy ? "…" : "■ STOP")}${bt("ppset", "⚙️")}</div>${UI.msg ? `<div class="fWarn">${esc(UI.msg)}</div>` : ""}
      ${UI.set ? `<div style="padding:4px 0 8px">${inp("ppMoney", "Play money ₹", C.money)}${inp("ppLots", "Lots a call", C.lots)}${inp("ppLoss", "Most to lose in a day ₹", C.loss)}<div class="fBar">${bt("ppsave", "Save")}${bt("ppnew", "Start again")}</div></div>` : ""}
      ${stopped ? `<div class="fWarn">${B.stopWhy === "loss limit" ? "The day's loss limit is reached" : "Stopped"}: nothing more is bought today</div>` : ""}
      <div class="fSub">Today</div>${li("Result, open position at the bid", rs(dp), cl(dp))}${li("Loss limit left", rp(Math.max(0, C.loss + dp)))}${li("Money now", rp(C.money + S.tot))}
      ${op ? `<div class="fSub">Open position</div>${li(name(op) + " · exp " + esc(op.exp), `${op.q} pcs`)}${li("Bought " + hm(op.t), f2(op.e))}${li("Bid now" + (op.at ? " · " + hm(op.at / 1000) : ""), op.bid > 0 ? f2(op.bid) : "NOT FOUND")}${li("SL now", f2(op.sl) + (op.tk ? " (1:" + op.tk + ")" : ""))}${li("Target 1:4", f2(op.t4))}${op.bid > 0 ? li("If sold now, after charges", rs(plAt(op, op.bid)), cl(plAt(op, op.bid))) : ""}` : ""}
      <div class="fSub">Result · after charges</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Trades</th><th>Profit</th><th>₹ / trade</th><th>₹ total</th></tr></thead><tbody>${row("Today", B.p.filter(p => p.day === d))}${row("7 days", B.p.filter(p => p.day >= wk))}${row("All", B.p)}</tbody></table></div>
      ${S.n ? li("Biggest fall", rp(-S.dd), S.dd ? "fNo" : "") + li("Worst day", rp(S.worst), S.worst ? "fNo" : "") + li("Paid above the call's price", rp(S.slip), S.slip > 0 ? "fNo" : "") : ""}${S.nf ? li("Selling price NOT FOUND, not counted", S.nf) : ""}
      ${Object.keys(why).length ? `<div class="fSub">Calls not bought</div>${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, n]) => li(esc(w), n)).join("")}` : ""}
      ${days.map((x, i) => { const P = B.p.filter(p => p.day === x), N = B.s.filter(s => s.day === x && !s.h), t = sums(P); return `<details class="fDay" ${i ? "" : "open"}><summary>${dm(x)} · ${P.length} trade(s)${t.n ? " · " + rs(t.tot) : ""}</summary>${P.slice().reverse().map(ord).join("")}${N.slice().reverse().map(s => li(`${hm(s.t)} ${SYM} ${s.k} ${s.y}`, esc(s.why))).join("")}</details>`; }).join("")}
      <small>Bought at the ask, sold at the bid of the reading (about once a minute), so a fast market can be worse. The 1:4 target counts as filled at its price. Is it proven? See "📊 INDEX Calls".</small></div>`;
  }
  window.mzPaper = { sync, tile, page, act, _test: { load, save, KEY, DEF, dayPl, allPl, sums, stop, plAt, UI } };
})();
