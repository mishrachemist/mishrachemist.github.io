"use strict";
/* 🤖 Paper robot (25-Dec-2026, user): trades the live 📊 INDEX calls (Nifty 50, weekly options) by itself with play money. NOTHING is sent to a broker: this file
   has no address, no token and no order call. (Dhan has no paper trading: its sandbox fills every order at 100, so real prices are used here instead.)
   - buys a new call at NSE's ask of that reading, sells at the bid of the reading that ends the call (an SL never better than its own price, the 1:4 target at its own
     price because that is a waiting sell order), after all charges;
   - SL and targets are the ones of the call (js/fno.js, logWatchOptions): at 1:1 / 1:2 / 1:3 the SL goes up, all booked at 1:4, out at 15:15;
   - one position at a time; no call whose SL would lose more than what is left of the day's loss limit; at the limit everything is sold and the day is over;
   - STOP sells at the bid and ends the day. A call seen more than 2 minutes late is not bought. Without an ask, a bid or a lot size: NOT FOUND, never guessed.
   Second account "Expiry day 1:7" (26-Dec-2026, user), own store "fnoPaperX1", nothing shared with the first one: on Nifty's expiry day the same signals, but the
   ATM option that expires THAT day (js/fno-exp.js: 5 years, 162 calls); 1 lot, every call (also several at once, as in the backtest), SL not moved, all booked at 1:7,
   out at 15:15. 1:7 was fixed before the first live trade. These trades are in no Log, no message to the bots and no summary.
   📡 Live seconds (26-Dec-2026, user: "accuracy"): with the Android app's Dhan feed (LiveService, only prices) both accounts are played second by second: walk() goes
   through every recorded second since the last look, so an SL or a target is seen at its own second and sold at the bid of that second, also when this page looks
   only once a minute. For seconds in which the connection was not there, or without the feed, the once-a-minute reading decides as before.
   Third account "🧭 Nifty 1:2 screener" (26-Dec-2026, user), own store "fnoPaperF1": the 📊 INDEX calls that also pass nxFilter (js/fno.js); 1 lot, every one of them; the SL stays at its
   first place until 1:2 is touched, then it goes to 1:2, at 1:3 to 1:3, all booked at 1:4, out at 15:15. In no message to the bots and no summary.
   Fourth account "🎯 Strategy" (26-Dec-2026, from the study of his data file), own store "fnoPaperG1": exactly the same calls, but the SL goes up from 1:1 on as in the live INDEX calls.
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
  function close(p, x, why, at) {
    const v = x > 0 ? Math.round(x * 100) / 100 : null; Object.assign(p, { done: 1, x: v, tx: at || now(), why, pl: v == null ? null : Math.round(plAt(p, v) * 100) / 100 }); p.o.push([p.tx, "SELL", v, why]);
    if (!p.q0) tell(`🤖 PAPER · sold ${name(p)}`, `${why} · ${v == null ? "price NOT FOUND" : f2(p.e) + " → " + f2(v) + " · " + rs(p.pl) + " after charges"}`);
  }
  // ---------- 📡 seconds ----------
  const iso = x => !x ? "" : /^\d{4}-/.test(x) ? x : F.expISO(x), sod = t => Math.floor(t + 19800) % 86400, END = 15 * 3600 + 15 * 60, SHUT = 15 * 3600 + 30 * 60, hasLv = () => { try { return typeof MoltrixApp.liveSecs === "function" && typeof MoltrixApp.liveInfo === "function"; } catch (e) { return false; } };
  const lvInfo = d => { try { return hasLv() ? JSON.parse(MoltrixApp.liveInfo(d || "")) || {} : {}; } catch (e) { return {}; } };
  const rng = s => String(s || "").split(";").filter(Boolean).map(x => x.split("-").map(Number));
  // the seconds of one option from second a on: { R: [[second, last, high, low, bid, ask] in ₹, 0 = not known], to: the last second up to which the connection was surely there without a hole since a; null = the feed cannot be used from a on }
  function secs(p, a) {
    if (!hasLv()) return null; const t0 = p.day === today() ? sod(now()) - 1 : SHUT, I = lvInfo(p.day), al = rng(I.alive).find(x => x[0] <= a + 1 && x[1] >= a - 15); if (!al) return null; let s = ""; try { s = MoltrixApp.liveSecs(p.day, iso(p.exp), p.k, p.y, a) || ""; } catch (e) {} const i = s.indexOf("|"); if (i < 0 || !(+s.slice(0, i) >= 0) || +s.slice(0, i) > a + 1) return null;
    const to = Math.min(al[1], t0); return { to, R: s.slice(i + 1).split(";").filter(Boolean).map(x => x.split(",").map((v, j) => j ? Math.round(v * 5) / 100 : +v)).filter(r => r[0] >= a && r[0] <= to) };
  }
  // one open position through its seconds; levels = prices at which the SL goes up to that price (none = not moved). true = the seconds decide, nothing else may
  function walk(p, target, levels, why) {
    if (p.ls == null) p.ls = sod(p.t); const W = secs(p, p.ls + 1); if (!W) return false; const T = s => Date.parse(p.day + "T00:00:00+05:30") / 1000 + s; p.sec = 1;
    // a level reached lifts the SL at the end of its minute, exactly as in the tested rule (lifting it in the same second would sell nearly every trade one tick later)
    const lift = s => { if (!p.pk || s < p.pm) return false; const k = p.pk, t = T(p.pm); delete p.pk; delete p.pm; p.tk = k; p.sl = levels[k - 1]; p.o.push([t, "SL", p.sl, "1:" + k + " reached"]); if (!(p.last <= p.sl + 1e-9)) return false; close(p, p.bid > 0 ? Math.min(p.sl, p.bid) : null, "SL at 1:" + k, t); return true; };
    for (const [s, last, hi, lo, bid] of W.R) { if (lift(Math.min(s, END))) return true; if (s > END) break; p.ls = s; if (bid > 0) p.bid = bid; else delete p.bid; p.last = last; p.at = T(s) * 1000;
      if (s >= END) { close(p, bid > 0 ? bid : null, "15:15", T(s)); return true; }
      if (lo <= p.sl + 1e-9) { close(p, bid > 0 ? Math.min(p.sl, bid) : null, p.tk ? "SL at 1:" + p.tk : "SL", T(s)); return true; }
      if (hi >= target - 1e-9) { close(p, target, why, T(s)); return true; }
      for (let k = levels.length; k > (p.tk || 0); k--) if (levels[k - 1] > 0 && hi >= levels[k - 1] - 1e-9) { if (k > (p.pk || 0)) { p.pk = k; p.pm = (Math.floor(s / 60) + 1) * 60; } break; } }
    if (lift(Math.min(W.to, END))) return true;
    if (W.to >= END) { close(p, p.bid > 0 ? p.bid : null, "15:15", T(END)); return true; }
    p.ls = Math.max(p.ls, W.to); return p.day === today() && sod(now()) - W.to <= 20;      // the feed is up to date
  }
  // the last price, bid and ask of this moment (the connection must be alive, the last change at most 2 minutes ago); k = 0: Nifty itself
  function lvNow(exp, k, y) { const t = sod(now()), W = secs({ day: today(), exp, k, y }, Math.max(0, t - 120)) || secs({ day: today(), exp, k, y }, Math.max(0, t - 15)); if (!W || t - W.to > 6 || !W.R.length) return null; const r = W.R[W.R.length - 1]; return r[1] > 0 ? { last: r[1], bid: r[4], ask: r[5], s: r[0] } : null; }
  // the ask of this moment (at most 5 seconds old); null = take NSE's
  function askNow(exp, k, y) { const t = sod(now()), W = secs({ day: today(), exp, k, y }, Math.max(0, t - 5)); if (!W || t - W.to > 4) return null; const r = W.R[W.R.length - 1]; if (r) return r[5] > 0 ? r[5] : null; const Z = secs({ day: today(), exp, k, y }, Math.max(0, t - 120)), q = Z && Z.R[Z.R.length - 1]; return q && q[5] > 0 ? q[5] : null; }
  function follow(B, p, e) {
    if (e && e.l1) p.L = [e.l1, e.l2, e.l3]; if (p.L && walk(p, p.t4, p.L, "1:4, all booked")) { if (!p.done && p.bid > 0 && dayPl(B, p.day) <= -B.c.loss) { close(p, p.bid, "Day's loss limit"); B.stop = p.day; B.stopWhy = "loss limit"; } return; } if (p.done) return; const wasSec = p.sec && p.ls;
    if (!e) { if (p.day < today()) close(p, null, "Call no longer in the Log"); return; }
    if (e.bid > 0) p.bid = e.bid; else delete p.bid; if (e.lastP > 0) p.last = e.lastP; if (e.seenAt) p.at = e.seenAt;
    if (e.tsl && e.tsl !== p.sl) { p.sl = e.tsl; p.tk = e.tk; p.o.push([now(), "SL", e.tsl, "1:" + e.tk + " reached"]); }
    delete p.pk; delete p.pm; if (p.day === today()) p.ls = sod(now());      // no seconds for this stretch: this reading stands for it
    if (F.isDone(e)) { const b = e.bid > 0 && !(wasSec && now() - (e.seenAt || 0) / 1000 > 180) ? e.bid : null, s = e.status; close(p, s === "T2" ? e.t2 : b == null ? null : s === "SL" ? Math.min(e.sl, b) : s === "TRAIL" ? Math.min(e.tsl, b) : b, s === "T2" ? "1:4, all booked" : s === "SL" ? "SL" : s === "TRAIL" ? "SL at 1:" + e.tk : "15:15"); }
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
    if (!F.native()) return; try { xpEnd(); } catch (e) {} const B = load(), L = F.logLoad().filter(e => e.nx && e.sym === SYM), by = new Map(L.map(e => [e.key, e])), was = JSON.stringify(B), d = today();
    B.p.filter(p => !p.done).forEach(p => follow(B, p, by.get(p.key))); try { fSync(L, d); } catch (x) { if (typeof mzErrAdd === "function") mzErrAdd("Paper robot, 1:2 screener", String(x && x.message || x)); }
    const known = new Set(B.p.map(p => p.key).concat(B.s.map(s => s.key)));
    L.filter(e => e.day === d && !known.has(e.key)).sort((a, b) => a.t - b.t).forEach(e0 => {
      const la = now() - e0.t <= LATE ? askNow(e0.exp, e0.strike, e0.type) : null, e = la ? Object.assign({}, e0, { ask: la }) : e0;
      const q = (e.lot || 0) * B.c.lots, why = no(B, e, q); if (why) { B.s.push({ key: e.key, day: e.day, t: e.t, k: e.strike, y: e.type, why }); return; }
      const p = { key: e.key, day: e.day, k: e.strike, y: e.type, exp: e.exp, q, t: now(), e: e.ask, c: e.entry, sl0: e.sl, sl: e.sl, t4: e.t2, L: e.l1 ? [e.l1, e.l2, e.l3] : undefined, sec: la ? 1 : undefined, o: [] }; p.o.push([p.t, "BUY", p.e, `${q} pcs`], [p.t, "SL", p.sl, "first SL"]); B.p.push(p);
      tell(`🤖 PAPER · bought ${name(p)}`, `${q} × ${f2(p.e)} = ${rp(q * p.e)} · SL ${f2(p.sl)} · play money`);
    });
    if (JSON.stringify(B) !== was) save(B);
  }
  // ---------- ⏳ expiry day, 1:7 ----------
  const XKEY = "fnoPaperX1", FKEY = "fnoPaperF1", GKEY = "fnoPaperG1", XT = 7, SQ = "15:15";
  function xLoad(K) { let B = null; try { B = JSON.parse(localStorage.getItem(K || XKEY) || "null"); } catch (e) {} return B && B.v === 1 ? B : { v: 1, p: [], s: [] }; }
  function xSave(B, K) { B.p = B.p.slice(-KEEP); B.s = B.s.slice(-KEEP); try { localStorage.setItem(K || XKEY, JSON.stringify(B)); } catch (e) { if (typeof mzErrAdd === "function") mzErrAdd("Paper robot not saved", String(e && e.message || e)); } }
  // both own accounts: [store, levels at which the SL goes up, what the target is called]
  const ACC = [[XKEY, () => [], "1:7, all booked"], [FKEY, p => p.L, "1:4, all booked"], [GKEY, p => p.L, "1:4, all booked"]], xpOpen = () => [...new Set(ACC.flatMap(([K]) => xLoad(K).p.filter(p => !p.done && p.day === today()).map(p => p.exp)))];
  // 🧭 a new INDEX call that passes the filter is bought like the first account does, but always, with 1 lot
  const fSync = (L, d) => { fBuy(L, d, GKEY); fBuy(L, d, FKEY); };
  function fBuy(L, d, KY) {
    const G = KY === GKEY, B = xLoad(KY), has = new Set(B.p.map(p => p.key).concat(B.s.map(s => s.key))), N = L.filter(e => e.day === d && !has.has(e.key)).sort((a, b) => a.t - b.t); if (!N.length) return; const A = load();
    N.forEach(e => { const f = e.f2, not = why => B.s.push({ key: e.key, day: d, t: e.t, k: e.strike, y: e.type, why }), la = now() - e.t <= LATE ? askNow(e.exp, e.strike, e.type) : null, ask = la || e.ask;
      if (!f) return not("Filter NOT FOUND"); if (!f.ok) return not(!f.y ? "Yesterday against the call" : "Less than 60 % of a usual day's range used"); if (!A.c.on) return not("Robot was off"); if (A.stop === d && A.stopWhy !== "loss limit") return not("STOP was pressed"); if (now() - e.t > LATE) return not("Seen too late"); if (e.final) return not("Call already over");
      if (!(e.lot > 0)) return not("Lot size NOT FOUND"); if (!(ask > 0)) return not("Ask price NOT FOUND"); if (!(e.l2 > 0 && e.l3 > 0 && e.t2 > 0)) return not("Targets NOT FOUND");
      if (G && !(e.l1 > 0)) return not("Targets NOT FOUND"); const p = { key: e.key, a: G ? "g" : "f", q0: G ? undefined : 1, day: d, k: e.strike, y: e.type, exp: e.exp, q: e.lot, t: now(), e: ask, c: e.entry, sl0: e.sl, sl: e.sl, L: [G ? e.l1 : null, e.l2, e.l3], tg: e.t2, f: [f.y, f.r], sec: la ? 1 : undefined, o: [] }; if (e.bid > 0) p.bid = e.bid; p.o.push([p.t, "BUY", p.e, `${p.q} pcs`], [p.t, "SL", p.sl, G ? "first SL" : `stays till 1:2, ${f2(e.l2)}`]); B.p.push(p);
      if (G) tell(`🎯 PAPER · bought ${name(p)} · strategy`, `${p.q} × ${f2(p.e)} = ${rp(p.q * p.e)} · SL ${f2(p.sl)} · 1:1 ${f2(e.l1)} · 1:4 ${f2(p.tg)} · play money`); }); xSave(B, KY);
  }
  function bs(ce, s, k, T, v) { const q = Math.sqrt(T), a = (Math.log(s / k) + (F.RISK_FREE + v * v / 2) * T) / (v * q), b = a - v * q, d = k * Math.exp(-F.RISK_FREE * T); return ce ? s * F.nCdf(a) - d * F.nCdf(b) : d * F.nCdf(-b) - s * F.nCdf(-a); }
  // the volatility in this premium with the hours that are left: [for the Greeks (calendar), in trading time (minutes till 15:30 of 375 a day, 252 days)]
  function xIv(ce, s, k, sec, p) { const T = sec / 31536000; if (!(sec > 0) || !(bs(ce, s, k, T, 0.01) < p && bs(ce, s, k, T, 5) > p)) return null; let a = 0.01, b = 5; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (bs(ce, s, k, T, m) < p) a = m; else b = m; } const v = (a + b) / 2; return [v * 100, v * Math.sqrt(T / (sec / 60 / 375 / 252)) * 100]; }
  // r = the reading of the live INDEX rule with its signal; SL and target from the last price as in the backtest, bought at the ask
  async function xpBuy(r) {
    if (!F.native() || !r || !r.sig || !F.mktOpen()) return; const d = today(), E = await F.expsOf(SYM), exp = E[0]; if (F.expISO(exp) !== d) return;
    const side = r.q.side, a = r.a, ch = await F.chainOnly(SYM, exp), an = F.analyse(ch); if (!an) return; const w = ch.rows[an.atmI], ce = side !== -1, y = ce ? "CE" : "PE", leg = ce ? w.ce : w.pe, key = `${d}|${w.k}${y}`, t = now();
    const has = B => B.p.some(p => p.key === key) || B.s.some(s => s.key === key && s.h), not = (why, h) => { const B = xLoad(); if (has(B) || B.s.some(s => s.key === key && s.why === why)) return; B.s.push({ key, day: d, t, k: w.k, y, why, h: h ? 1 : 0 }); xSave(B); }; if (has(xLoad())) return;
    const p = F.ltp(leg), Q = F.quoteOf(leg); if (!(p > 0)) return not("Premium NOT FOUND"); const iv = xIv(ce, ch.spot, w.k, Date.parse(d + "T10:00:00Z") / 1000 - t, p); if (!iv) return not("Volatility NOT FOUND"); if (iv[1] > F.PICK.IV_HV_MAX * a.hv) return not("IV too dear");
    if (Q.dead) return not(Q.dead); if (!(Q.ask > 0)) return not("Ask price NOT FOUND"); if (!(Q.bid > 0)) return not("Bid price NOT FOUND"); if ((Q.ask - Q.bid) / p * 100 > F.PICK.SPREAD_MAX_PCT) return not("Bid–ask too wide");
    const L = F.optLevels(p, F.greeks(y, ch.spot, w.k, exp, iv[0]), { sl: a.sl * ch.spot / r.q.lp }, ch.spot); if (L.lv !== "greeks" || !L.sl) return not("SL NOT FOUND"); const lot = await F.lotOf(SYM, exp).catch(() => null); if (!(lot > 0)) return not("Lot size NOT FOUND");
    const A = load(); if (!A.c.on) return not("Robot was off", 1); if (A.stop === d && A.stopWhy !== "loss limit") return not("STOP was pressed", 1);
    const B = xLoad(); if (has(B)) return; const la = askNow(exp, w.k, y), n = { key, day: d, k: w.k, y, exp, q: lot, t: now(), e: la || Q.ask, sec: la ? 1 : undefined, c: p, sl0: L.sl, sl: L.sl, tg: F.tick(p + XT * (p - L.sl)), bid: Q.bid, at: Date.now(), iv: Math.round(iv[1] * 10) / 10, o: [] }; n.o.push([n.t, "BUY", n.e, `${lot} pcs`], [n.t, "SL", n.sl, `target ${f2(n.tg)}`]); B.p.push(n); xSave(B);
    tell(`🤖 PAPER · bought ${name(n)} · expiry day`, `${lot} × ${f2(n.e)} = ${rp(lot * n.e)} · SL ${f2(n.sl)} · 1:7 ${f2(n.tg)} · play money`);
  }
  function xpRead(ch) {
    if (!F.native() || !F.mktOpen()) return; ACC.forEach(([K, lv, why]) => { const d = today(), B = xLoad(K), P = B.p.filter(p => !p.done && p.day === d && p.exp === ch.exp); if (!P.length) return; const sq = F.hm(now()) >= SQ; let moved = false;
      P.forEach(p => { const l0 = p.ls, L = lv(p); if (walk(p, p.tg, L, why) || p.done) { moved = true; return; } if (p.ls !== l0) moved = true; const w = ch.rows.find(r => r.k === p.k), leg = w && (p.y === "CE" ? w.ce : w.pe), x = leg ? F.ltp(leg) : null; if (!(x > 0)) return; moved = true; p.ls = sod(now()); delete p.pk; delete p.pm; const b = F.quoteOf(leg).bid; if (b > 0) p.bid = b; else delete p.bid; p.last = x; p.at = Date.now();
        if (x <= p.sl) close(p, b > 0 ? Math.min(p.sl, b) : null, p.tk ? "SL at 1:" + p.tk : "SL"); else if (x >= p.tg) close(p, p.tg, why); else if (sq) close(p, b > 0 ? b : null, "15:15");
        else for (let k = L.length; k > (p.tk || 0); k--) if (L[k - 1] > 0 && x >= L[k - 1]) { p.tk = k; p.sl = L[k - 1]; p.o.push([now(), "SL", p.sl, "1:" + k + " reached"]); break; } });
      if (moved) xSave(B, K); });
  }
  // after the market: not read at 15:15 = the last bid if it is from 15:00 or later, else NOT FOUND
  function xpEnd() { ACC.forEach(([K, lv, why]) => { const B = xLoad(K), d = today(), P = B.p.filter(p => !p.done && (p.day < d || F.hm(now()) >= "15:31")); if (!P.length) return; P.forEach(p => { if (walk(p, p.tg, lv(p), why) || p.done) return; const ok = p.at && F.day(p.at / 1000) === p.day && F.hm(p.at / 1000) >= "15:00" && p.bid > 0; close(p, ok ? p.bid : null, ok ? "15:15" : "Premium not read till 15:00"); }); xSave(B, K); }); }
  const xpSec = () => ACC.forEach(([K, lv, why]) => { const B = xLoad(K), P = B.p.filter(p => !p.done && p.day === today()); if (!P.length) return; P.forEach(p => walk(p, p.tg, lv(p), why)); xSave(B, K); });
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
    if (a === "pplive") { if (hasLv()) { MoltrixApp.liveSet(!lvInfo().on); UI.msg = ""; setTimeout(() => F.redraw(), 1500); } return; }
    else if (a === "ppchart") { chart(); return; }
    else if (/^ppc~/.test(a)) { const [, w, key] = a.split("~"), p = (w === "x" ? xLoad() : w === "f" ? xLoad(FKEY) : w === "g" ? xLoad(GKEY) : load()).p.find(q => q.key === key); if (p) chart(p); return; }
    else if (a === "ppkey") { try { MoltrixApp.dhanAsk(); } catch (e) {} return; }
    else if (a === "ppon") { B.c.on = !B.c.on; save(B); } else if (a === "ppstop") { if (confirm("STOP: sell the paper position now and buy nothing more today?")) stop(); return; }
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
  function tile() { if (!F.native()) return ""; const B = load(), d = today(), n = B.p.filter(p => p.day === d).length, o = B.p.some(p => !p.done), t = sums(B.p); const xo = xLoad().p.some(p => !p.done); return `<span>${!B.c.on ? "OFF" : o || xo ? "1 position open" : t.n ? rs(t.tot) : "ON"}</span><small>play money · ${n} today · ${B.p.length} in all</small>`; }
  const E = { BUY: "fOk", SELL: "fNo", SL: "" }, cl = v => v > 0 ? "fOk" : v < 0 ? "fNo" : "", dm = x => x.split("-").reverse().join("-"), li = (a, b, c) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:12px;border-top:1px dashed rgba(148,163,184,.2)"><span>${a}</span><b class="${c || ""}" style="text-align:right">${b}</b></div>`;
  const ord = p => `<div style="padding:7px 0;border-top:1px solid rgba(148,163,184,.25)"><div style="display:flex;justify-content:space-between;gap:10px"><b>${name(p)}${p.sec ? ` <button type="button" class="mBtn" data-act="ppc~${p.a || (p.L ? "i" : "x")}~${esc(p.key)}" aria-label="Chart" style="padding:2px 8px">📈</button>` : ""}</b><b class="${p.done ? cl(p.pl) : ""}">${!p.done ? "open" : p.pl == null ? "NOT FOUND" : rs(p.pl)}</b></div>${p.o.map(o => `<div style="display:flex;gap:10px;font-size:12px;padding:2px 0"><span style="width:${p.sec ? 62 : 44}px">${F.hm(o[0])}${p.sec ? ":" + String(Math.floor(o[0]) % 60).padStart(2, "0") : ""}</span><b class="${E[o[1]]}" style="width:36px">${o[1]}</b><span style="width:62px;text-align:right">${o[2] == null ? "-" : f2(o[2])}</span><span>${esc(o[3])}</span></div>`).join("")}</div>`;
  function page() {
    const B = load(), C = B.c, d = today(), hm = t => F.hm(t), op = B.p.find(p => !p.done), S = sums(B.p), dp = dayPl(B, d), stopped = B.stop === d, wk = F.day(now() - 6 * 86400);
    const bt = (a, t, x) => `<button type="button" data-act="${a}" class="scrGo ${x || ""}">${t}</button>`;
    const row = (n, P) => { const s = sums(P); return `<tr><td>${n}</td><td>${s.n}</td>${s.n ? `<td>${Math.round(s.win / s.n * 100)} %</td><td class="${cl(s.tot)}">${rs(s.tot / s.n)}</td><td class="${cl(s.tot)}">${rs(s.tot)}</td>` : "<td>-</td><td>-</td><td>-</td>"}</tr>`; };
    const inp = (id, t, v) => `<label style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:5px 0;font-size:12px"><span>${t}</span><input id="${id}" type="number" inputmode="numeric" value="${esc(UI.d[id] != null ? UI.d[id] : v)}" style="width:120px;margin:0;padding:7px 8px;border-radius:8px;border:1px solid #475569;background:#0b1220;color:#fff;text-align:right"></label>`;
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
      ${lvBox(li, bt)}
      <small>Bought at the ask, sold at the bid of the reading (every second with 📡, else about once a minute). The 1:4 target counts as filled at its price. Is it proven? See "📊 INDEX Calls".</small></div>` + xBox();
  }
  // 📡 the feed: switch, token, what it does now
  // the dashboards' chart on the recorded seconds (sec-chart.html), on the whole screen
  function chart(p) {
    const old = document.getElementById("scOverlay"); if (old) old.remove(); const o = document.createElement("div"); o.id = "scOverlay"; o.style.cssText = "position:fixed;inset:0;z-index:100000;background:#0b1220;padding-top:env(safe-area-inset-top)"; const h = p ? "#d=" + p.day + "&s=" + encodeURIComponent(iso(p.exp) + "|" + p.k + p.y) + "&lv=" + [p.e, p.sl0, null, p.t4 || p.tg].map(v => v == null ? "" : v).join() : "";
    o.innerHTML = `<iframe title="Seconds chart" style="border:0;width:100%;height:100%;display:block"></iframe><button type="button" id="scClose" aria-label="Close" style="position:absolute;right:4px;top:calc(4px + env(safe-area-inset-top));width:40px;height:32px;border:0;border-radius:6px;background:#1e293b;color:#fff;font-size:16px;z-index:2">✕</button>`; o.querySelector("iframe").src = "sec-chart.html?t=" + Math.floor(Date.now() / 6e5) + h; o.querySelector("button").onclick = () => o.remove(); document.body.appendChild(o);
  }
  // Yahoo's candle right after its end against the one from the seconds
  function lvBox(li, bt) {
    const nc = () => { let C = []; try { C = JSON.parse(localStorage.getItem("nxCmp") || "[]"); } catch (e) {} if (!C.length) return ""; const D = C.filter(x => x.y).map(x => Math.abs(x.y[3] - x.d[3])).sort((a, b) => a - b), no = C.length - D.length; return li("Yahoo's last candle, close off by", D.length ? `${f2(D[D.length >> 1])} · most ${f2(D[D.length - 1])} · ${D.length} candles` : "NOT FOUND") + (no ? li("Yahoo's last candle missing", `${no} of ${C.length}`) : ""); };
    if (!hasLv()) return `<div class="fSub">📡 Live seconds (Dhan)</div><div class="fBar"><span class="fStatus">Update the Moltrix app (☰ → Download Android App)</span></div>`; const I = lvInfo(), A = rng(I.alive), hms = s => [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, "0")).join(":"), t = sod(now()), open = F.mktOpen(), old = I.at ? Math.round(now() - I.at / 1000) : null;
    const inDay = A.filter(x => x[1] >= 33300 && x[0] < SHUT), got = inDay.reduce((a, x) => a + Math.min(x[1], SHUT) - Math.max(x[0], 33300), 0), due = I.day === today() && open ? Math.max(1, t - 33300) : SHUT - 33300, P = load().p.concat(xLoad().p), n = P.filter(p => p.sec).length;
    const st = !I.on ? "OFF" : I.err ? "⚠️ " + esc(I.err) : !I.tok ? "⚠️ No valid token: press 🔑" : I.run ? (I.at && open && old > 60 ? "⚠️ No price for " + old + " s" : esc(I.state || "Starting…")) : "Starts by itself at 09:08 on trading days";
    return `<div class="fSub">📡 Live seconds (Dhan)</div><div class="fBar">${bt("pplive", I.on ? "Seconds: ON" : "Seconds: OFF", I.on ? "on" : "")}${bt("ppkey", "🔑 Token")}${bt("ppchart", "📈 Seconds chart")}</div>${li("State", st)}${I.run && I.spot ? li("Nifty · options followed", f2(I.spot) + " · " + (I.n || 0)) : ""}${I.on && inDay.length ? li("Connection today", `${Math.min(100, got / due * 100).toFixed(1)} % · ${inDay.length - 1} break(s)`) + li("Last second", hms(inDay[inDay.length - 1][1])) : ""}${I.mb ? li("Data used today", I.mb.toFixed(1) + " MB") : ""}${I.days ? li("Days kept", `${I.days} · ${(I.kb / 1024).toFixed(0)} MB`) : ""}${nc()}${P.length ? li("Trades with seconds", `${n} of ${P.length}`) : ""}`;
  }
  function xBox() {
    const B = xLoad(), P = B.p, op = P.filter(p => !p.done), V = P.filter(p => p.done && p.pl != null), S = sums(P), pc = (a, n) => n ? `${a} · ${Math.round(a / n * 100)} %` : "-", why = {}, days = [...new Set(P.map(p => p.day).concat(B.s.map(s => s.day)))].sort().reverse().slice(0, 60); B.s.forEach(s => { why[s.why] = (why[s.why] || 0) + 1; });
    let bt = null; try { const E = window.mzExp && mzExp._test, D = E && E.data(); if (D && D.full && D.one[1].length) { const Z = E.far(D.one[1]), W = Z.way[XT - 2]; if (Z.n) bt = [Z.n, W.filter(x => x.w === "T").length, W.filter(x => x.w === "SL").length, W.reduce((a, x) => a + x.tr[1], 0) / Z.n]; } } catch (e) {}
    const row = (n, a) => `<tr><td>${n}</td><td>${a[0]}</td><td>${pc(a[1], a[0])}</td><td>${pc(a[2], a[0])}</td>${a[0] ? `<td class="${cl(a[3])}">${rs(a[3])}</td>` : "<td>-</td>"}</tr>`;
    return `<div class="fBox"><div class="fHead">⏳ Paper · expiry day 1:7 <small>own account · 1 lot · play money</small></div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Trades</th><th>1:7</th><th>SL</th><th>₹ / trade</th></tr></thead><tbody>${row("Live", [V.length, V.filter(p => p.why === "1:7, all booked").length, V.filter(p => p.why === "SL").length, V.length ? S.tot / V.length : 0])}${bt ? row("Backtest", bt) : ""}</tbody></table></div>
      ${V.length ? li("Total", rs(S.tot), cl(S.tot)) + li("Biggest fall", rp(-S.dd), S.dd ? "fNo" : "") + li("Paid above the call's price", rp(S.slip), S.slip > 0 ? "fNo" : "") : ""}${S.nf ? li("Selling price NOT FOUND, not counted", S.nf) : ""}
      ${op.map(p => `<div class="fSub">Open · ${name(p)}</div>${li("Bought " + F.hm(p.t), f2(p.e))}${li("Bid now" + (p.at ? " · " + F.hm(p.at / 1000) : ""), p.bid > 0 ? f2(p.bid) : "NOT FOUND")}${li("SL · target 1:7", f2(p.sl) + " · " + f2(p.tg))}${p.bid > 0 ? li("If sold now, after charges", rs(plAt(p, p.bid)), cl(plAt(p, p.bid))) : ""}`).join("")}
      ${Object.keys(why).length ? `<div class="fSub">Not bought</div>${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, n]) => li(esc(w), n)).join("")}` : ""}
      ${days.map((x, i) => { const Q = P.filter(p => p.day === x), t = sums(Q); return `<details class="fDay" ${i ? "" : "open"}><summary>${dm(x)} · ${Q.length} trade(s)${t.n ? " · " + rs(t.tot) : ""}</summary>${Q.slice().reverse().map(ord).join("")}${B.s.filter(s => s.day === x).reverse().map(s => li(`${F.hm(s.t)} ${SYM} ${s.k} ${s.y}`, esc(s.why))).join("")}</details>`; }).join("")}
      <small>Only on Nifty's expiry day: the option of that day, SL not moved, all booked at 1:7, else out at 15:15. Follows Robot ON / OFF; money and loss limit above are not for it. STOP: no new trades today, open ones here run on.</small></div>`;
  }
  // 🧭 the 1:2 screener's own page: live trades beside the same way in the backtest
  function tileF() { const P = xLoad(GKEY).p, t = sums(P), d = today(); return `<span>${P.some(p => !p.done) ? "Position open" : t.n ? rs(t.tot) : "Waiting"}</span><small>play money · ${P.filter(p => p.day === d).length} today · ${P.length} in all</small>`; }
  function pageF() {
    const B = xLoad(GKEY), P = B.p, S = sums(P), PF = xLoad(FKEY).p, why = {}, days = [...new Set(P.map(p => p.day).concat(B.s.map(s => s.day)))].sort().reverse().slice(0, 60), wk = F.day(now() - 6 * 86400), d = today(); B.s.forEach(s => { why[s.why] = (why[s.why] || 0) + 1; }); let bk = null, b6 = null, f5 = null, f6 = null; try { if (window.mzFind) { bk = mzFind.fixed("5", "g"); b6 = mzFind.fixed("6", "g"); f5 = mzFind.fixed("5"); f6 = mzFind.fixed("6"); } } catch (e) {}
    const row = (n, s) => `<tr><td>${n}</td><td>${s.n}</td>${s.n ? `<td>${Math.round(s.win / s.n * 100)} %</td><td class="${cl(s.tot)}">${rs(s.tot / s.n)}</td><td class="${cl(s.tot)}">${rs(s.tot)}</td><td>${rp(-s.dd)}</td>` : "<td>-</td>".repeat(4)}</tr>`;
    return `<div class="fBox"><div class="fHead">🎯 Nifty strategy <small>Nifty 50 · paper only · 1 lot</small></div>${load().c.on ? "" : '<div class="fWarn">Robot is OFF: nothing is bought</div>'}
      ${li("1 · Call", "📊 INDEX call of Nifty 50")}${li("2 · Yesterday", "closed with the call")}${li("3 · Today's range", "60 % or more of a usual day")}${li("At 1:1 · 1:2 · 1:3", "SL to 1:1 · 1:2 · 1:3")}${li("Sold", "1:4, SL or 15:15")}
      <div class="fSub">Result · after charges</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Trades</th><th>Profit</th><th>₹ / trade</th><th>₹ total</th><th>Biggest fall</th></tr></thead><tbody>${row("Today", sums(P.filter(p => p.day === d)))}${row("7 days", sums(P.filter(p => p.day >= wk)))}${row("Live, all", S)}${b6 ? row("Backtest, 6 months", b6) : ""}${bk ? row("Backtest, 5 years", bk) : ""}</tbody></table></div><div class="fSub">Same calls, SL only from 1:2 on</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Trades</th><th>Profit</th><th>₹ / trade</th><th>₹ total</th><th>Biggest fall</th></tr></thead><tbody>${row("Live, all", sums(PF))}${f6 ? row("Backtest, 6 months", f6) : ""}${f5 ? row("Backtest, 5 years", f5) : ""}</tbody></table></div>${S.n ? li("Paid above the call's price", rp(S.slip), S.slip > 0 ? "fNo" : "") : ""}${S.nf ? li("Selling price NOT FOUND, not counted", S.nf) : ""}
      ${P.filter(p => !p.done).map(p => `<div class="fSub">Open · ${name(p)}</div>${li("Bought " + F.hm(p.t), f2(p.e))}${li("Bid now" + (p.at ? " · " + F.hm(p.at / 1000) : ""), p.bid > 0 ? f2(p.bid) : "NOT FOUND")}${li("SL now", f2(p.sl) + (p.tk ? " (1:" + p.tk + ")" : ""))}${li("1:1 · 1:2 · 1:3 · 1:4", p.L.concat(p.tg).map(f2).join(" · "))}${p.bid > 0 ? li("If sold now, after charges", rs(plAt(p, p.bid)), cl(plAt(p, p.bid))) : ""}`).join("")}
      ${Object.keys(why).length ? `<div class="fSub">Calls not taken</div>${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, n]) => li(esc(w), n)).join("")}` : ""}
      ${days.map((x, i) => { const Q = P.filter(p => p.day === x), t = sums(Q); return `<details class="fDay" ${i ? "" : "open"}><summary>${dm(x)} · ${Q.length} trade(s)${t.n ? " · " + rs(t.tot) : ""}</summary>${Q.slice().reverse().map(ord).join("")}${B.s.filter(s => s.day === x).reverse().map(s => li(`${F.hm(s.t)} ${SYM} ${s.k} ${s.y}`, esc(s.why))).join("")}</details>`; }).join("")}
      <small>Follows Robot ON / OFF; the money and loss limit of the Paper robot are not for it. STOP: no new trades today, open ones here run on. More: “📊 Index backtest” → 🎯 Strategy.</small></div>`;
  }
  window.mzPaper = { live: { secs, walk, info: lvInfo, now: lvNow }, xpSec, xpBuy, xpRead, xpOpen, sync, tile, page, tileF, pageF, act, _test: { xLoad, xSave, xIv, xpEnd, XKEY, FKEY, GKEY, load, save, KEY, DEF, dayPl, allPl, sums, stop, plAt, UI } };
})();
