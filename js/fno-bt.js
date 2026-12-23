/* ===================== F&O → Log → 🕰️ Backtest (23-Dec-2026) =====================
   "How many ⭐ / ⭐⭐ calls would today's rules have made on every past day, and with what profit / loss on 1 lot?"
   Data: Yahoo 15-min candles of every F&O share (Yahoo keeps about 60 days), 5-min candles for what happened after the call.
   Runs in the phone app (a browser may not read Yahoo). The checks are the Screener's own functions (js/fno.js) with the clock set
   to the past moment and only the candles finished by then - nothing of the later day is seen.
   ESTIMATED: the option premium. No free source has the past premiums, so it is Black-Scholes with IV = the share's HV 20 x the
   usual IV / HV of the user's own logged calls. Strike = nearest usual strike step. Not checked: bid-ask, IV cost, index calls. */
(function fnoBacktest() {
  const F = window.mzFno && window.mzFno._bt; if (!F) return;
  const KEY = "fnoBt", V = 1, SCAN_FROM = "09:30", SCAN_TO = "14:45", SQ = "15:15";
  const S = { busy: false, stop: false, msg: "", err: "" };
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); return j && j.v === V ? j : null; } catch (e) { return null; } };
  const day = t => F.day(t), hm = t => F.hm(t);
  // usual strike steps by price (NSE's own steps per share are not in this data) - ESTIMATED
  const stepOf = p => p < 50 ? 1 : p < 250 ? 2.5 : p < 500 ? 5 : p < 1000 ? 10 : p < 2500 ? 20 : p < 5000 ? 50 : 100;
  function bs(type, s, k, T, v) {
    if (!(T > 0)) return Math.max(0, type === "CE" ? s - k : k - s);
    const q = Math.sqrt(T), d1 = (Math.log(s / k) + (F.RISK_FREE + v * v / 2) * T) / (v * q), d2 = d1 - v * q, disc = k * Math.exp(-F.RISK_FREE * T);
    return type === "CE" ? s * F.nCdf(d1) - disc * F.nCdf(d2) : disc * F.nCdf(-d2) - s * F.nCdf(-d1);
  }
  const iso = d => d.toISOString().slice(0, 10);
  // stock options expire on the last Tuesday of the month; when the market was closed that day, the trading day before it
  function expiries(from, sessions) {
    const out = [], a = new Date(from + "T00:00:00Z"), last = sessions[sessions.length - 1], set = new Set(sessions);
    for (let i = 0; i < 4; i++) {
      const e = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + i + 1, 0)); while (e.getUTCDay() !== 2) e.setUTCDate(e.getUTCDate() - 1);
      while (iso(e) <= last && !set.has(iso(e)) && iso(e) > sessions[0]) e.setUTCDate(e.getUTCDate() - 1);
      if (iso(e) >= from) out.push(iso(e));
    }
    return out;
  }
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nse = d => `${d.slice(8)}-${MON[+d.slice(5, 7) - 1]}-${d.slice(0, 4)}`;
  const yrs = (exp, t) => (Date.parse(exp + "T10:00:00Z") / 1000 - t) / (365 * 86400), dte = (exp, d) => Math.round((Date.parse(exp) - Date.parse(d)) / 86400000);

  function optionAt(side, a, spot, t, d, iv, exps) {
    const type = side === -1 ? "PE" : "CE", st = stepOf(spot), k = Math.round(spot / st) * st, first = dte(exps[0], d) <= 1 && exps[1] ? 1 : 0;
    const make = exp => { const T = yrs(exp, t), p = F.tick(bs(type, spot, k, T, iv / 100)); if (!(p > 0)) return null;
      const g = F.at(t, () => F.greeks(type, spot, k, nse(exp), iv)), o = { exp, k, type, p, thp: g ? -g.theta / p * 100 : null };
      return Object.assign(o, F.optLevels(p, g, a, spot)); };
    let o = make(exps[first]); if (o && o.thp > F.PICK.THETA_MAX_PCT && exps[first + 1]) o = make(exps[first + 1]) || o;
    return o;
  }
  // what happened after the call: the premium at each candle's worst and best price; the worst is looked at first
  function follow(o, side, iv, t0, d, bars, two) {
    const R = o.p - o.sl, t1 = two ? F.tick(o.p + 2 * R) : o.t1, t2 = two ? F.tick(o.p + 3 * R) : o.t2, n = two ? 1 : 0, sec = bars.sec, prem = (s, t) => bs(o.type, s, o.k, yrs(o.exp, t), iv / 100);
    let hit = false, lastP = o.p, both = 0;
    const end = (st, x, t) => ({ st, r: st === "SL" ? -1 : st === "T1" ? 1 + n : st === "T2" ? 2 + n : (x - o.p) / R, pl: x - o.p, at: t ? hm(t) : SQ, both, t1, t2 });
    for (const b of bars) {
      if (b.t < t0) continue; if (day(b.t) !== d) break;
      if (hm(b.t) >= SQ) { lastP = prem(b.o != null ? b.o : b.c, b.t); break; }
      const m = b.t + sec / 2, lo = prem(side === 1 ? b.l : b.h, m), hi = prem(side === 1 ? b.h : b.l, m);
      if (lo <= o.sl) { if (hi >= (hit ? t2 : t1)) both = 1; return hit ? end("T1", t1, b.t + sec) : end("SL", o.sl, b.t + sec); }
      if (hi >= t2) return end("T2", t2, b.t + sec);
      if (hi >= t1) hit = true;
      lastP = prem(b.c, b.t + sec);
    }
    return hit ? end("T1", t1, 0) : end("SQ OFF", lastP, 0);
  }

  async function yah(sym, iv) {
    for (let k = 0; k < 3; k++) { if (S.stop) throw new Error("stopped"); const b = await F.yahoo(sym, iv, "60d").catch(() => null); if (b) return b; await nap(1200 * (k + 1)); }
    return null;
  }
  async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length && !S.stop) await fn(list[i++]); })); if (S.stop) throw new Error("stopped"); }
  const say = m => { S.msg = m; const e = document.getElementById("fnoBtMsg"); if (e) e.textContent = m; };

  async function run() {
    if (S.busy || !F.native()) return;
    Object.assign(S, { busy: true, stop: false, err: "" }); say("NSE's F&O list…"); F.redraw();
    let lock = null; try { lock = await navigator.wakeLock.request("screen"); } catch (e) {}
    try {
      const syms = (await F.listOf("SECURITIES IN F&O")).map(x => x.symbol), H = new Map(); let done = 0, miss = 0;
      const nifty = await yah("^NSEI", "15m"); if (!nifty) throw new Error("Yahoo gave no Nifty candles");
      await pool(syms, 3, async s => {
        const b = await yah(s + ".NS", "15m"); done++; say(`Candles ${done}/${syms.length}`);
        if (!b) { miss++; return; }
        const by = new Map(); b.forEach((x, i) => { const d = day(x.t); let r = by.get(d); if (!r) by.set(d, r = { i0: i, i1: i }); r.i1 = i; }); H.set(s, { b, by });
      });
      const nd = new Map(); nifty.forEach((x, i) => { const d = day(x.t); if (!nd.has(d)) nd.set(d, i); });
      const today = day(Date.now() / 1000), sess = [...nd.keys()], warm = sess.length >= 50 ? 20 : 12;      // the live scan reads one month of candles
      const test = sess.slice(warm).filter(d => d < today);
      if (!test.length) throw new Error("Yahoo gave only " + sess.length + " days of candles");
      // IV = HV 20 x the middle IV / HV of the real Screener calls in the Log
      const real = F.logLoad().filter(e => e.src === "scr" && !e.ds && !e.idx), ra = real.filter(e => e.iv > 0 && e.hv > 0).map(e => e.iv / e.hv).sort((a, b) => a - b);
      const ivk = ra.length >= 5 ? ra[Math.floor(ra.length / 2)] : 1;
      const seen = new Map(), calls = []; let n = 0;
      for (const d of test) {
        const d0 = sess[Math.max(0, sess.indexOf(d) - 21)], ni0 = nd.get(d0), base = nd.get(d), exps = expiries(d, sess);
        for (let q = 0; q < 25; q++) {
          const nb = nifty[base + q]; if (!nb || day(nb.t) !== d) break;
          const T = nb.t, h = hm(T); if (h < SCAN_FROM || h > SCAN_TO) continue;
          // the share list as NSE would have shown it at that moment
          const list = [];
          H.forEach((x, s) => { const r = x.by.get(d); if (!r || r.i0 < 1) return; let j = r.i0; while (j <= r.i1 && x.b[j].t < T) j++;
            if (j > r.i1 || x.b[j].t !== T || j === r.i0) return;
            const lp = x.b[j].o != null ? x.b[j].o : x.b[j - 1].c, pc = x.b[r.i0 - 1].c, op = x.b[r.i0].o; let hi = lp, lo = lp; for (let k = r.i0; k < j; k++) { hi = Math.max(hi, x.b[k].h); lo = Math.min(lo, x.b[k].l); }
            list.push({ symbol: s, lastPrice: lp, open: op, dayHigh: hi, dayLow: lo, previousClose: pc, pChange: (lp / pc - 1) * 100, j }); });
          const J = new Map(list.map(x => [x.symbol, x.j]));
          const out = F.at(T, () => { const nf = F.niftyBias(nifty.slice(ni0, base + q));
            return F.prefilter(list, F.PER).map(c => { const x = H.get(c.symbol), r0 = x.by.get(d0); return { q: c, a: F.tenChecks(x.b.slice(r0 ? r0.i0 : 0, J.get(c.symbol)), nf, c.side) }; }); });
          const med = F.hvMedian(out);
          out.filter(x => x.a && x.a.go === "now").sort((x, y) => (y.a.score - x.a.score) || (Math.abs(y.q.ch) - Math.abs(x.q.ch))).slice(0, F.TOP).forEach(x => {
            if (!(x.a.hv > 0)) return;
            const iv = x.a.hv * ivk, o = optionAt(x.q.side, x.a, x.q.lp, T, d, iv, exps); if (!o || !o.sl) return;
            const key = `${d}|${x.q.symbol}|${o.k}${o.type}`; if (seen.has(key)) return; seen.set(key, 1);      // decided at its first call, like the Log
            const rsi = x.a.chk.find(c => c.k === "rsi"), pk = h >= F.AG.FNO_FROM && h < F.AG.FNO_TO && rsi && rsi.ok === true && x.a.score >= F.PICK.SCORE_MIN && !x.a.block && o.thp != null && o.thp <= F.PICK.THETA_MAX_PCT && o.lv === "greeks";
            if (pk) calls.push({ d, t: T, h, s: x.q.symbol, side: x.q.side, iv, o, two: med > 0 && x.a.hv >= med });
          });
          if (++n % 4 === 0) { say(`Checking ${d.slice(8)}-${d.slice(5, 7)} · ${calls.length} ⭐ call(s) so far`); await nap(0); if (S.stop) throw new Error("stopped"); }
        }
      }
      // after the call: 5-min candles of the shares that had one (else their 15-min candles)
      const cs = [...new Set(calls.map(c => c.s))], M = new Map(); let k5 = 0, no5 = 0;
      await pool(cs, 3, async s => { let b = await yah(s + ".NS", "5m"); k5++; say(`Results ${k5}/${cs.length}`); if (b) b.sec = 300; else { b = H.get(s).b; b.sec = 900; no5++; } M.set(s, b); });
      const lots = F.lots ? await F.lots().catch(() => ({})) : {};
      const rows = calls.map(c => { let b = M.get(c.s); if (b.sec === 300 && !b.some(x => x.t === c.t)) { b = H.get(c.s).b; b.sec = 900; }
        const one = follow(c.o, c.side, c.iv, c.t, c.d, b, false), tw = c.two ? follow(c.o, c.side, c.iv, c.t, c.d, b, true) : null, r2 = v => Math.round(v * 100) / 100, z = x => x && [x.st, r2(x.r), r2(x.pl), x.at, x.both];
        return { d: c.d, h: c.h, s: c.s, k: c.o.k, y: c.o.type, x: c.o.exp, e: c.o.p, sl: c.o.sl, t1: c.o.t1, t2: c.o.t2, lot: lots[c.s] || null, a: z(one), b: z(tw) }; });
      // the real ⭐ calls of the Log on the same days, to see how near the backtest is (shares only)
      const log = {}; F.logLoad().filter(e => e.src === "scr" && !e.idx && (e.pk || e.ds) && test.includes(e.day)).forEach(e => { const L = log[e.day] || (log[e.day] = [0, 0, 0, 0]), i = e.ds ? 2 : 0; L[i]++; if (e.r != null) L[i + 1] = Math.round((L[i + 1] + e.r) * 100) / 100; });
      const res = { v: V, at: Date.now(), days: test, n: H.size, miss, ivk: Math.round(ivk * 100) / 100, ivn: ra.length, no5, rows, log };
      try { localStorage.setItem(KEY, JSON.stringify(res)); } catch (e) { S.err = "not saved on the phone: " + e.message; }
      say(""); F.saved();
    } catch (e) { S.err = e.message === "stopped" ? "Stopped" : String(e && e.message || e); }
    finally { S.busy = false; S.msg = ""; if (lock) lock.release().catch(() => {}); F.redraw(); }
  }

  // ---------- the table ----------
  const inr = v => (v < 0 ? "−₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN"), cls = v => v > 0 ? "fOk" : v < 0 ? "fNo" : "", sg = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
  function sum(rows, k) {
    const o = { n: 0, t1: 0, t2: 0, sl: 0, sq: 0, r: 0, pl: 0, nl: 0, both: 0 };
    rows.forEach(x => { const a = x[k]; if (!a) return; o.n++; o[{ T1: "t1", T2: "t2", SL: "sl" }[a[0]] || "sq"]++; o.r += a[1]; o.both += a[4] ? 1 : 0; if (x.lot > 0) o.pl += a[2] * x.lot; else o.nl++; });
    return o;
  }
  function html(relayed) {
    const R = relayed === undefined ? load() : relayed, can = relayed === undefined && F.native();
    const bar = can ? `<div class="fBar"><button type="button" data-act="${S.busy ? "btstop" : "btrun"}" class="scrGo">${S.busy ? "■ Stop" : "▶ Run backtest"}</button><span class="fStatus" id="fnoBtMsg">${esc(S.busy ? S.msg : S.err ? "⚠️ " + S.err : "")}</span></div>` : "";
    if (!R) return can ? `<div class="fBox"><div class="fHead">🕰️ Backtest <small>about 60 days · premium ESTIMATED</small></div>${bar}</div>` : "";
    const D = R.days.slice().reverse(), by = d => R.rows.filter(x => x.d === d), dt = d => `${d.slice(8)}-${MON[+d.slice(5, 7) - 1]}`;
    const cell = o => o.n ? `<td>${o.n}</td><td class="fOk">${o.t1}</td><td class="fOk">${o.t2}</td><td class="fNo">${o.sl}</td><td>${o.sq}</td><td class="${cls(o.r)}">${sg(o.r)}</td><td class="${cls(o.pl)}">${o.nl === o.n ? "NOT FOUND" : inr(o.pl) + (o.nl ? "*" : "")}</td>` : `<td>0</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>`;
    const tot = k => { const o = sum(R.rows, k), ds = D.map(d => sum(by(d), k)).filter(x => x.n), g = ds.filter(x => x.r > 0).length, l = ds.filter(x => x.r < 0).length;
      return `<tr><td>${k === "a" ? "⭐" : "⭐⭐"}</td>${cell(o)}<td>${(o.n / D.length).toFixed(1)}</td><td>${g} / ${l}</td></tr>`; };
    const th = "<th>Calls</th><th>T1</th><th>T2</th><th>SL</th><th>15:15</th><th>R</th><th>₹ 1 lot</th>";
    const tbl = k => `<div class="fSub">${k === "a" ? "⭐ T1 1:1 · T2 1:2" : "⭐⭐ T1 1:2 · T2 1:3"} · day by day</div><div class="fChainWrap btT"><table class="fChain lStat"><thead><tr><th>Day</th>${th}${Object.keys(R.log).length ? "<th>Real Log</th>" : ""}</tr></thead><tbody>${D.map(d => { const L = R.log[d], i = k === "a" ? 0 : 2;
      return `<tr><td>${dt(d)}</td>${cell(sum(by(d), k))}${Object.keys(R.log).length ? `<td>${L && L[i] ? `${L[i]} · ${sg(L[i + 1])}R` : "-"}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>`;
    const z = a => a ? `<b class="${cls(a[1])}">${esc(a[0])} ${sg(a[1])}R</b>` : "";
    const list = D.map(d => { const L = by(d); return L.length ? `<details class="btD"><summary>${dt(d)} · ${L.length}</summary>${L.map(x => `<div class="btR"><span>${esc(x.h)} <b>${esc(x.s)} ${x.k} ${x.y}</b></span><span>${x.e.toFixed(2)} · SL ${x.sl.toFixed(2)}</span><span>⭐ ${z(x.a)}${x.b ? ` ⭐⭐ ${z(x.b)}` : ""}</span></div>`).join("")}</details>` : ""; }).join("");
    const nb = sum(R.rows, "a").both, nl = sum(R.rows, "a").nl, a = new Date(R.at);
    return `<style>.btT{max-height:340px;overflow:auto}.btD{border-top:1px solid rgba(148,163,184,.25);padding:6px 0}.btD summary{cursor:pointer;font-weight:700}.btR{display:flex;flex-wrap:wrap;gap:2px 12px;justify-content:space-between;font-size:12px;padding:5px 0;border-top:1px dashed rgba(148,163,184,.2)}</style>
      <div class="fBox"><div class="fHead">🕰️ Backtest <small>${dt(D[D.length - 1])} → ${dt(D[0])} · ${D.length} days · ${R.n} shares</small></div>${bar}
      <div class="fWarn">⚠️ ₹ and R are ESTIMATED: the premium is worked out (IV = HV × ${R.ivk}${R.ivn >= 5 ? ", from " + R.ivn + " real calls" : ", no real calls to go by"}), not the market's.</div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${th}<th>A day</th><th>+ / − days</th></tr></thead><tbody>${tot("a")}${tot("b")}</tbody></table></div>
      ${tbl("a")}${tbl("b")}
      <div class="fSub">Calls</div>${list || "<small>-</small>"}
      <small>Not checked: bid–ask, IV cost, index calls, charges. SL and target in one candle = SL (${nb}).${nl ? ` * ${nl} call(s) without a lot size left out of ₹.` : ""}${R.miss ? ` ${R.miss} share(s) without candles.` : ""} Made ${esc(day(a / 1000).split("-").reverse().join("-"))} ${esc(hm(a / 1000))}</small></div>`;
  }
  window.mzFnoBt = { html, run, load, stop() { S.stop = true; }, busy: () => S.busy, _test: { bs, expiries, optionAt, follow, sum, S } };
})();
