/* ===================== ORDER BLOCK (Market → Order Block) =====================
   12-Dec-2026: one screen for all F&O stocks - Bullish / Bearish count, sector flow (each stock's % line through the day,
   sector lines = average of that sector's F&O stocks), order-block zones + liquidity levels ranked into the strongest
   bullish and bearish setups, stock tiles grouped by sector, search, and a chart of each stock with its zones.
   Data: NSE's F&O list (live price / % change) and NSE's sector index lists through the Moltrix Android app, Yahoo 5-min
   candles (5 days) for the lines and zones - the same phone bridge as F&O / Intraday (js/fno.js → window.mzMkt).
   The website (no phone app) shows the phone's last scan, saved to the signed-in user's OneDrive (app folder, ob_relay.json).
   Missing data stays missing (NOT FOUND), never guessed. Mechanical rules only - not investment advice. ===== */
(function orderBlockModule() {
  const OB_CFG = {
    PARALLEL: 6,                 // Yahoo requests at a time
    SCAN_MIN: 5,                 // full scan (Yahoo candles) every 5 min while the screen is open in market hours
    QUOTE_S: 60,                 // NSE prices / counts every 60 s
    RELAY_MS: 120000,            // website: the phone's copy re-read every 2 min
    SWING_BARS: 10,              // 15-min candles looked back for the swing high / low the impulse must break
    IMPULSE_BARS: 3,             // candles after the order-block candle that make the impulse
    DISP_ATR: 1.0,               // impulse at least 1.0 × ATR(14) beyond the order-block candle
    MAX_DIST_PCT: 3,             // zones further than 3 % from the price are not ranked
    TOP: 12,                     // ranked setups shown on each side
    A_GRADE: 7                   // score (of 10) marked A
  };
  // NSE sector indices whose stocks give each F&O stock its sector (first match wins - PSU / private banks before BANK)
  const SECTORS = [
    ["PSU BANK", "NIFTY PSU BANK"], ["PVT BANK", "NIFTY PRIVATE BANK"], ["BANK", "NIFTY BANK"], ["IT", "NIFTY IT"],
    ["AUTO", "NIFTY AUTO"], ["PHARMA", "NIFTY PHARMA"], ["HEALTHCARE", "NIFTY HEALTHCARE INDEX"], ["FMCG", "NIFTY FMCG"],
    ["METAL", "NIFTY METAL"], ["REALTY", "NIFTY REALTY"], ["OIL & GAS", "NIFTY OIL & GAS"], ["ENERGY", "NIFTY ENERGY"],
    ["MEDIA", "NIFTY MEDIA"], ["CONSUMER", "NIFTY CONSUMER DURABLES"], ["CAP MKTS", "NIFTY CAPITAL MARKETS"],
    ["DEFENCE", "NIFTY INDIA DEFENCE"], ["CHEMICALS", "NIFTY CHEMICALS"], ["FIN SERV", "NIFTY FINANCIAL SERVICES"],
    ["INFRA", "NIFTY INFRASTRUCTURE"]
  ];
  const NF = "NOT FOUND", OPEN_MIN = 555, SLOTS = 75;   // 09:15 = minute 555 of the day; 75 five-minute slots to 15:30
  const $ = id => document.getElementById(id);
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const T_ = s => (typeof uiT === "function" ? uiT(s) : s);
  const err = (m) => { try { if (window.mzErr) window.mzErr("Order Block", m); } catch (e) {} };
  const M = () => window.mzMkt || null;
  const native = () => !!(M() && M().native());
  const relayMode = () => !window.MoltrixApp;
  const num = v => (v === null || v === undefined || v === "" || v === "-" || !isFinite(+v)) ? null : +v;
  const f2 = v => v == null ? NF : (+v).toFixed(2);
  const pct = v => v == null ? NF : (v > 0 ? "+" : "") + (+v).toFixed(2) + "%";
  // IST has no daylight saving: +5:30 is enough
  const ist = t => { const d = new Date((t + 19800) * 1000); return { day: d.toISOString().slice(0, 10), m: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
  const nowIst = () => ist(Math.floor(Date.now() / 1000));
  const hm = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");

  const S = { open: false, busy: false, at: 0, quoteAt: 0, err: "", done: 0, total: 0, loading: "", src: "",
    stocks: [], secMap: {}, side: 1, bg: false, q: "", sel: "", timer: 0, qtimer: 0, relay: { data: null, at: 0, busy: false, err: "", timer: 0 } };

  // ---------- maths ----------
  function wilder(arr, n) { let a = null; return arr.map((x, i) => { if (i < n - 1) return null; if (a === null) { a = arr.slice(0, n).reduce((s, v) => s + v, 0) / n; return a; } a = (a * (n - 1) + x) / n; return a; }); }
  function atrOf(B, n) { const tr = B.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - B[i - 1].c), Math.abs(b.l - B[i - 1].c)) : b.h - b.l); return wilder(tr, n); }
  // 5-min candles → 15-min candles on the NSE clock (09:15, 09:30 …)
  function agg15(B) {
    const out = []; let cur = null, key = "";
    for (const b of B) {
      const p = ist(b.t), k = p.day + "|" + Math.floor((p.m - OPEN_MIN) / 15);
      if (k !== key) { if (cur) out.push(cur); key = k; cur = { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0, d: p.day }; }
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // order blocks: the last opposite candle before an impulse (≥ DISP_ATR × ATR) that breaks the swing high / low of the
  // SWING_BARS candles before it. A zone is broken (dropped) once a candle CLOSES beyond it; touches = times price came back in.
  function findZones(B) {
    const A = atrOf(B, 14), Z = [], n = B.length, IB = OB_CFG.IMPULSE_BARS, SB = OB_CFG.SWING_BARS;
    const vAvg = i => { const s = B.slice(Math.max(0, i - 20), i); const v = s.reduce((a, x) => a + (x.v || 0), 0) / (s.length || 1); return v || null; };
    for (let i = SB; i < n - IB; i++) {
      const b = B[i], a = A[i]; if (!a) continue;
      const nx = B.slice(i + 1, i + 1 + IB), back = B.slice(i - SB, i + 1);
      const sh = Math.max(...back.map(x => x.h)), sl = Math.min(...back.map(x => x.l));
      const nv = nx.reduce((s, x) => s + (x.v || 0), 0) / IB, va = vAvg(i), vr = va ? nv / va : null;
      if (b.c < b.o) {
        const disp = (Math.max(...nx.map(x => x.c)) - b.h) / a;
        if (disp >= OB_CFG.DISP_ATR && Math.max(...nx.map(x => x.h)) > sh) Z.push({ side: 1, i, t: b.t, lo: b.l, hi: b.h, disp, vr });
      } else if (b.c > b.o) {
        const disp = (b.l - Math.min(...nx.map(x => x.c))) / a;
        if (disp >= OB_CFG.DISP_ATR && Math.min(...nx.map(x => x.l)) < sl) Z.push({ side: -1, i, t: b.t, lo: b.l, hi: b.h, disp, vr });
      }
    }
    return Z.filter(z => {
      let inside = false; z.touch = 0;
      for (let j = z.i + IB + 1; j < n; j++) {
        const c = B[j];
        if (z.side === 1 ? c.c < z.lo : c.c > z.hi) return false;
        const inNow = z.side === 1 ? c.l <= z.hi : c.h >= z.lo;
        if (inNow && !inside) z.touch++;
        inside = inNow;
      }
      return true;
    });
  }
  // everything for one stock from its 5-min candles; P = live price, pc = previous close (NSE)
  function analyse(B5, P, pc, ch) {
    const today = nowIst().day;
    const days = [...new Set(B5.map(b => ist(b.t).day))].sort();
    const lastDay = days[days.length - 1], prevDay = days.length > 1 ? days[days.length - 2] : null;
    const tb = B5.filter(b => ist(b.t).day === lastDay), pb = prevDay ? B5.filter(b => ist(b.t).day === prevDay) : [];
    if (P == null) P = tb.length ? tb[tb.length - 1].c : null;
    if (pc == null && pb.length) pc = pb[pb.length - 1].c;
    // today's % line, one point per 5-min slot
    const line = [];
    if (pc) tb.forEach(b => { const s = Math.floor((ist(b.t).m - OPEN_MIN) / 5); if (s >= 0 && s < SLOTS) line[s] = Math.round((b.c - pc) / pc * 1e4) / 100; });
    let vw = null; { let pv = 0, vv = 0; tb.forEach(b => { if (b.v) { pv += (b.h + b.l + b.c) / 3 * b.v; vv += b.v; } }); if (vv) vw = pv / vv; }
    const pdh = pb.length ? Math.max(...pb.map(b => b.h)) : null, pdl = pb.length ? Math.min(...pb.map(b => b.l)) : null;
    const hh = Math.max(...B5.map(b => b.h)), ll = Math.min(...B5.map(b => b.l));
    const out = { line, vwap: vw, pdh, pdl, hi5: hh, lo5: ll, day: lastDay, bull: null, bear: null, zones: [] };
    if (P == null) return out;
    const B15 = agg15(B5), Z = findZones(B15);
    out.zones = Z.map(z => ({ side: z.side, t: z.t, lo: z.lo, hi: z.hi }));
    const recent = t => { const d = ist(t).day; return d === lastDay || d === prevDay; };
    const pick = side => {
      let best = null;
      for (const z of Z) {
        if (z.side !== side) continue;
        let d;
        if (side === 1) { if (P < z.lo) continue; d = P > z.hi ? (P - z.hi) / P * 100 : 0; }
        else { if (P > z.hi) continue; d = P < z.lo ? (z.lo - P) / P * 100 : 0; }
        if (d > OB_CFG.MAX_DIST_PCT) continue;
        if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && z.t > best.t)) best = Object.assign({ d }, z);
      }
      if (!best) return null;
      // score out of 10 (each part shown in the chart panel)
      const k = {
        near: best.d === 0 ? 3 : best.d <= 0.5 ? 2 : best.d <= 1 ? 1 : 0,
        disp: best.disp >= 2 ? 2 : best.disp >= 1.5 ? 1 : 0,
        fresh: best.touch === 0 ? 1 : best.touch === 1 ? 0.5 : 0,
        vol: best.vr != null && best.vr >= 1.5 ? 1 : 0,
        day: ch != null && Math.sign(ch) === side ? 1 : 0,
        vwap: vw != null && (side === 1 ? P > vw : P < vw) ? 1 : 0,
        recent: recent(best.t) ? 1 : 0
      };
      const score = Object.values(k).reduce((s, v) => s + v, 0);
      const lv = [pdh, hh].filter(v => v != null && v > P), lvD = [pdl, ll].filter(v => v != null && v < P);
      return { lo: best.lo, hi: best.hi, t: best.t, d: Math.round(best.d * 100) / 100, touch: best.touch, disp: Math.round(best.disp * 100) / 100,
        vr: best.vr == null ? null : Math.round(best.vr * 100) / 100, k, score, liq: side === 1 ? (lv.length ? Math.min(...lv) : null) : (lvD.length ? Math.max(...lvD) : null) };
    };
    out.bull = pick(1); out.bear = pick(-1);
    if (lastDay !== today) out.old = true;
    return out;
  }

  // ---------- NSE / Yahoo (phone) ----------
  async function nseIndex(name) {
    const j = await M().nse("/api/equity-stockIndices?index=" + encodeURIComponent(name));
    return ((j && j.data) || []).filter(x => x && x.symbol && x.priority !== 1 && !/\s/.test(x.symbol));
  }
  async function sectorMap() {
    const day = nowIst().day;
    try { const c = JSON.parse(localStorage.getItem("obSecMap") || "null"); if (c && c.day === day && c.map && Object.keys(c.map).length) return c.map; } catch (e) {}
    const map = {}, errs = [];
    for (const [lbl, ix] of SECTORS) {
      S.loading = ix; renderProgress();
      try { (await nseIndex(ix)).forEach(r => { if (!map[r.symbol]) map[r.symbol] = lbl; }); } catch (e) { errs.push(ix); }
    }
    if (errs.length) err("sector lists NOT FOUND: " + errs.join(", "));
    if (Object.keys(map).length) { try { localStorage.setItem("obSecMap", JSON.stringify({ day, map })); } catch (e) {} }
    return map;
  }
  const secOf = (sym, row) => S.secMap[sym] || (row && row.meta && row.meta.industry ? String(row.meta.industry).toUpperCase().slice(0, 14) : "OTHERS");
  const fromRow = r => ({ sym: r.symbol, lp: num(r.lastPrice), pc: num(r.previousClose), ch: num(r.pChange), op: num(r.open), hi: num(r.dayHigh), lo: num(r.dayLow) });
  async function quotes() {   // NSE: live price / % of every F&O stock (one request)
    const L = await M().listOf("SECURITIES IN F&O");
    return L;
  }
  async function scan() {
    if (relayMode()) { relayLoad(true); return; }
    if (S.busy || !native()) { render(); return; }
    S.busy = true; S.err = ""; S.done = 0; S.total = 0; render();
    try { localStorage.setItem("obScanAt", String(Date.now())); } catch (e) {}
    try {
      S.secMap = await sectorMap();
      S.loading = "SECURITIES IN F&O"; renderProgress();
      const rows = await quotes();
      const old = new Map(S.stocks.map(s => [s.sym, s]));
      const list = rows.map(r => Object.assign({}, old.get(r.symbol) || {}, fromRow(r), { sec: secOf(r.symbol, r) }));
      S.total = list.length; S.stocks = list; S.quoteAt = Date.now(); render();
      let i = 0;
      await Promise.all(Array.from({ length: OB_CFG.PARALLEL }, async () => {
        while (i < list.length) {
          const s = list[i++];
          try {
            const B = await M().yahoo(s.sym + ".NS", "5m", "5d");
            if (B && B.length > 30) {
              const bars = B.map(b => ({ t: b.t, o: b.o == null ? b.c : b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }));
              Object.assign(s, analyse(bars, s.lp, s.pc, s.ch));
              s.nb = 0;
              s.bars = bars.filter(b => ist(b.t).day === s.day);                 // the chart: today + the day before
              s.prev = bars.filter(b => ist(b.t).day < s.day).slice(-SLOTS);
            } else s.nb = 1;
          } catch (e) { s.nb = 1; }
          S.done++; renderProgress();
        }
      }));
      S.at = Date.now();
      if (list.every(s => s.nb)) throw new Error("Yahoo candles NOT FOUND");
      savePack(); relayQueue();
    } catch (e) { S.err = e.message || String(e); err(S.err); }
    finally { S.busy = false; render(); schedule(); }
  }
  async function quoteTick() {   // between full scans: prices, % and the counts only
    if (relayMode() || S.busy || !native() || !S.open) return;
    try {
      const rows = await quotes(), byS = new Map(rows.map(r => [r.symbol, r]));
      S.stocks.forEach(s => { const r = byS.get(s.sym); if (r) Object.assign(s, fromRow(r)); });
      S.quoteAt = Date.now(); render();
    } catch (e) { /* the next full scan shows the error */ }
  }
  function schedule() {
    clearTimeout(S.timer); clearTimeout(S.qtimer);
    if (!S.open || relayMode() || !native() || !M().marketOpen()) return;
    S.timer = setTimeout(() => { if (S.open && document.visibilityState === "visible") scan(); else schedule(); }, OB_CFG.SCAN_MIN * 60000);
    const q = () => { S.qtimer = setTimeout(async () => { if (S.open && document.visibilityState === "visible" && !S.busy) await quoteTick(); if (S.open) q(); }, OB_CFG.QUOTE_S * 1000); };
    q();
  }

  // ---------- the pack (phone memory + website copy) ----------
  function pack(full) {
    const ranked = new Set(ranks(1).concat(ranks(-1)).map(s => s.sym));
    return { v: 1, t: S.at, q: S.quoteAt, stocks: S.stocks.map(s => {
      const o = { sym: s.sym, sec: s.sec, lp: s.lp, pc: s.pc, ch: s.ch, line: s.line || [], bull: s.bull || null, bear: s.bear || null,
        vwap: s.vwap == null ? null : Math.round(s.vwap * 100) / 100, pdh: s.pdh, pdl: s.pdl, day: s.day || "", nb: s.nb || 0 };
      if (full || ranked.has(s.sym)) { o.bars = cBars(s.bars); o.prev = cBars(s.prev); }
      return o;
    }) };
  }
  const cBars = B => (B || []).map(b => [b.t, +b.o.toFixed(2), +b.h.toFixed(2), +b.l.toFixed(2), +b.c.toFixed(2)]);
  const uBars = B => (B || []).map(a => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4] }));
  function unpack(P) {
    if (!P || !Array.isArray(P.stocks)) return;
    S.at = P.t || 0; S.quoteAt = P.q || 0;
    S.stocks = P.stocks.map(s => Object.assign({}, s, { bars: uBars(s.bars), prev: uBars(s.prev) }));
  }
  function savePack() { try { localStorage.setItem("obPack", JSON.stringify(pack(false))); } catch (e) {} }
  function loadPack() {   // the last scan kept on the phone - also the background scan's, when it is newer than what is on screen
    if (S.busy) return;
    try { const P = JSON.parse(localStorage.getItem("obPack") || "null"); if (P && (P.t || 0) > S.at) unpack(P); } catch (e) {}
  }
  const RELAY_URL = "https://graph.microsoft.com/v1.0/me/drive/special/approot:/ob_relay.json:/content";
  async function relayPush() {
    const tok = await M().relayToken();
    const r = await fetch(RELAY_URL, { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify(pack(false)) });
    if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
  }
  let rq = 0;
  function relayQueue() {
    if (!native() || S.bg) return;   // the background scan saves the website copy itself (and waits for it)
    clearTimeout(rq);
    rq = setTimeout(() => relayPush().catch(e => err("→ website: " + (e.message || e))), 1500);
  }
  async function relayLoad(force) {
    const R = S.relay;
    clearTimeout(R.timer);
    const again = () => { R.timer = setTimeout(() => { if (S.open) relayLoad(true); }, OB_CFG.RELAY_MS); };
    if (R.busy || !M()) return;
    if (!force && R.at && Date.now() - R.at < OB_CFG.RELAY_MS) { render(); again(); return; }
    R.busy = true; R.err = ""; render();
    try {
      const tok = await M().relayToken();
      const r = await fetch(RELAY_URL, { headers: { Authorization: "Bearer " + tok }, cache: "no-store" });
      if (r.status === 404) { R.data = null; R.err = "📱 Nothing from the phone yet"; }
      else if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
      else { R.data = await r.json(); unpack(R.data); }
      R.at = Date.now();
    } catch (e) { R.err = "⚠️ " + String(e && e.message || e); }
    R.busy = false; render(); again();
  }

  // ---------- ranking ----------
  function ranks(side) {
    const k = side === 1 ? "bull" : "bear";
    return S.stocks.filter(s => s[k]).sort((a, b) => (b[k].score - a[k].score) || (a[k].d - b[k].d)).slice(0, OB_CFG.TOP);
  }
  function sectors() {
    const m = new Map();
    S.stocks.forEach(s => { if (!m.has(s.sec)) m.set(s.sec, []); m.get(s.sec).push(s); });
    return [...m.entries()].map(([name, L]) => {
      const chs = L.map(s => s.ch).filter(v => v != null);
      const line = [];
      for (let k = 0; k < SLOTS; k++) { const v = L.map(s => s.line && s.line[k]).filter(x => x != null); if (v.length) line[k] = v.reduce((a, b) => a + b, 0) / v.length; }
      return { name, n: L.length, ch: chs.length ? chs.reduce((a, b) => a + b, 0) / chs.length : null, line, L };
    }).sort((a, b) => (b.ch == null ? -99 : b.ch) - (a.ch == null ? -99 : a.ch));
  }

  // ---------- screen ----------
  function root() {
    let r = $("obRoot"); if (r) return r;
    const wrap = document.querySelector("#marketSubContent .mdWrap"); if (!wrap) return null;
    r = document.createElement("div"); r.id = "obRoot"; r.className = "fnoRoot obRoot hidden";
    wrap.parentNode.insertBefore(r, wrap.nextSibling);
    r.addEventListener("click", e => {
      const a = e.target.closest("[data-oba]");
      if (a) {
        const act = a.dataset.oba;
        if (act === "scan") { if (relayMode()) relayLoad(true); else scan(); }
        else if (act === "side") { S.side = +a.dataset.side; renderRank(); }
        else if (act === "close") { S.sel = ""; renderDetail(); }
        else if (act === "bg") { let on = false; try { on = MoltrixApp.scrBgOn(); MoltrixApp.scrBg(!on); } catch (x) {} setTimeout(renderBg, 300); }
        return;
      }
      const st = e.target.closest("[data-obsym]"); if (st) { openDetail(st.dataset.obsym); }
    });
    r.addEventListener("input", e => { if (e.target.id === "obQ") { S.q = e.target.value.trim().toUpperCase(); renderTiles(); renderSugg(); } });
    r.addEventListener("keydown", e => {
      if (e.target.id !== "obQ" || e.key !== "Enter") return;
      e.preventDefault();
      const q = S.q, hit = S.stocks.find(s => s.sym === q) || S.stocks.find(s => s.sym.startsWith(q));
      if (hit) openDetail(hit.sym);
    });
    return r;
  }
  function build(r) {
    r.dataset.built = "1";
    r.innerHTML = `${relayMode() ? `<div class="fnoMsg relayNote" data-k="relay"></div>` : ""}
      <div class="obTop"><input id="obQ" type="search" autocomplete="off" spellcheck="false"><div class="obCnt"><span class="obUp">▲ ${esc(T_("BULLISH"))} <b data-k="up">…</b></span><span class="obDn">▼ ${esc(T_("BEARISH"))} <b data-k="dn">…</b></span></div></div>
      <div class="obSugg hidden" data-k="sugg"></div>
      <div class="fStatus obStat"><span data-k="stat"></span><span data-k="bg"></span><button type="button" class="scrGo" data-oba="scan">⟳</button><div class="obProg"><i data-k="prog"></i></div></div>
      <div class="fBox obBox"><div class="obH">🌊 ${esc(T_("Sector flow"))}</div><div class="obFlowWrap"><canvas id="obFlow"></canvas></div><div class="obSecs" data-k="secs"></div></div>
      <div class="fBox obBox"><div class="obH">🧱 ${esc(T_("Order blocks"))}<span class="obSide"><button type="button" data-oba="side" data-side="1">▲ ${esc(T_("Bullish"))}</button><button type="button" data-oba="side" data-side="-1">▼ ${esc(T_("Bearish"))}</button></span></div><div data-k="rank"></div></div>
      <div class="fBox obBox"><div class="obH">🔲 ${esc(T_("Stocks"))}</div><div data-k="tiles"></div></div>
`;
  }
  // the stock chart sits on <body>: the Market screen's open animation would pin a fixed panel inside the page
  function detHost() {
    let h = $("obDetHost"); if (h) return h;
    h = document.createElement("div"); h.id = "obDetHost"; h.className = "obRoot obDet hidden";
    h.addEventListener("click", e => { if (e.target === h || e.target.closest('[data-oba="close"]')) { S.sel = ""; renderDetail(); } });
    document.body.appendChild(h); return h;
  }
  const q1 = k => { const r = $("obRoot"); return r && r.querySelector(`[data-k="${k}"]`); };
  function renderProgress() {
    const p = q1("prog"); if (p) p.style.width = (S.busy ? (S.total ? S.done / S.total * 100 : 4) : 0) + "%";
    const t = q1("stat"); if (t && S.busy) t.textContent = S.total ? `${T_("Scanning")} ${S.done} / ${S.total}…` : `${T_("Loading")} ${S.loading}…`;
  }
  const tTime = t => { if (!t) return ""; const p = ist(Math.floor(t / 1000)); return (p.day === nowIst().day ? "" : p.day.split("-").reverse().join("-") + " ") + hm(p.m) + " IST"; };
  function renderStat() {
    const t = q1("stat"); if (!t) return;
    if (S.busy) { renderProgress(); return; }
    if (relayMode()) {
      const R = S.relay;
      const n = q1("relay"); if (n) n.textContent = R.busy ? "📱 " + T_("Loading the phone's results…") : R.err && !R.data ? R.err : "📱 " + T_("From the phone") + (S.at ? " · " + tTime(S.at) : "") + (R.err ? " · " + R.err : "");
    }
    if (!relayMode() && M() && M().nativeOld && M().nativeOld()) { t.textContent = "📲 Update the Moltrix app: ☰ → Download Android App"; return; }
    if (!relayMode() && !native()) { t.textContent = "📲 Moltrix Android app"; return; }
    const nb = S.stocks.filter(s => s.nb).length;
    t.textContent = S.err ? "⚠️ " + S.err : S.at ? `${S.stocks.length} ${T_("stocks")} · ${tTime(S.at)}${S.quoteAt > S.at ? " · " + T_("prices") + " " + tTime(S.quoteAt) : ""}${nb ? ` · ${nb} ${T_("candles")} ${NF}` : ""}` : (S.stocks.length ? "" : "…");
    renderProgress();
  }
  // 🔔 Background scan: the same switch as F&O / Intraday (the app's ScrAlarm every 15 min on weekdays) - scr-bg.html runs
  // F&O, Intraday and then this Order Block scan, and saves it on the phone + for the website
  const bgOk = () => !!(window.MoltrixApp && typeof MoltrixApp.scrBg === "function");
  function renderBg() {
    const b = q1("bg"); if (!b) return;
    if (!bgOk()) { b.innerHTML = ""; return; }
    let on = false, st = ""; try { on = MoltrixApp.scrBgOn(); st = MoltrixApp.scrBgStatus() || ""; } catch (e) {}
    b.innerHTML = `<button type="button" data-oba="bg" class="scrGo ${on ? "on" : ""}">🔔 ${esc(T_(on ? "ON" : "OFF"))}</button>`;
    b.title = st;
  }
  function render() {
    if (!S.open) return;
    const r = root(); if (!r) return;
    if (!r.dataset.built) build(r);
    const inp = $("obQ"); if (inp) inp.placeholder = `${T_("Search")} ${S.stocks.length || ""} ${T_("stocks")}`.replace(/\s+/g, " ");
    const up = S.stocks.filter(s => s.ch > 0).length, dn = S.stocks.filter(s => s.ch < 0).length;
    const u = q1("up"), d = q1("dn"); if (u) u.textContent = S.stocks.length ? up : "…"; if (d) d.textContent = S.stocks.length ? dn : "…";
    renderStat(); renderBg(); drawFlow(); renderSecs(); renderRank(); renderTiles(); renderDetail();
  }
  function renderSecs() {
    const b = q1("secs"); if (!b) return;
    const SS = sectors();
    b.innerHTML = SS.map(x => `<span class="${x.ch == null ? "" : x.ch >= 0 ? "pos" : "neg"}"><b>${esc(x.name)}</b> ${esc(pct(x.ch))}</span>`).join("");
  }
  function renderSugg() {
    const b = q1("sugg"); if (!b) return;
    const q = S.q; const L = q ? S.stocks.filter(s => s.sym.includes(q)).slice(0, 8) : [];
    b.classList.toggle("hidden", !L.length);
    b.innerHTML = L.map(s => `<button type="button" data-obsym="${esc(s.sym)}"><b>${esc(s.sym)}</b> <span class="${s.ch >= 0 ? "pos" : "neg"}">${esc(pct(s.ch))}</span></button>`).join("");
  }
  function renderRank() {
    const b = q1("rank"); if (!b) return;
    $("obRoot").querySelectorAll('[data-oba="side"]').forEach(x => x.classList.toggle("on", +x.dataset.side === S.side));
    const k = S.side === 1 ? "bull" : "bear", L = ranks(S.side);
    if (!L.length) { b.innerHTML = `<div class="obNone">${S.at ? NF : "…"}</div>`; return; }
    b.innerHTML = `<div class="obRank">` + L.map(s => {
      const z = s[k];
      return `<button type="button" class="obRow" data-obsym="${esc(s.sym)}"><span class="obSym"><b>${esc(s.sym)}</b><small>${esc(s.sec)}</small></span>
        <span class="obNum"><b>${esc(f2(s.lp))}</b><small class="${s.ch >= 0 ? "pos" : "neg"}">${esc(pct(s.ch))}</small></span>
        <span class="obZone"><b>${esc(f2(z.lo))} – ${esc(f2(z.hi))}</b><small>${z.d === 0 ? esc(T_("In zone")) : esc(z.d.toFixed(2) + "% " + T_("away"))}</small></span>
        <span class="obSc${z.score >= OB_CFG.A_GRADE ? " a" : ""}">${z.score % 1 ? z.score.toFixed(1) : z.score}<small>/10</small></span></button>`;
    }).join("") + `</div>`;
  }
  const tileBg = ch => { if (ch == null) return "rgba(148,163,184,.18)"; const a = Math.min(1, Math.abs(ch) / 3) * 0.7 + 0.18; return ch >= 0 ? `rgba(22,163,74,${a.toFixed(2)})` : `rgba(220,38,38,${a.toFixed(2)})`; };
  function spark(line) {
    const pts = []; (line || []).forEach((v, i) => { if (v != null) pts.push([i, v]); });
    if (pts.length < 2) return "";
    const lo = Math.min(...pts.map(p => p[1]), 0), hi = Math.max(...pts.map(p => p[1]), 0), rg = hi - lo || 1;
    const P = pts.map(([i, v]) => `${(i / (SLOTS - 1) * 100).toFixed(1)},${(22 - (v - lo) / rg * 20).toFixed(1)}`).join(" ");
    const z = (22 - (0 - lo) / rg * 20).toFixed(1);
    return `<svg viewBox="0 0 100 24" preserveAspectRatio="none"><line x1="0" x2="100" y1="${z}" y2="${z}" stroke="rgba(255,255,255,.35)" stroke-width=".6" stroke-dasharray="2 2"/><polyline points="${P}" fill="none" stroke="#fff" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function renderTiles() {
    const b = q1("tiles"); if (!b) return;
    const q = S.q;
    const html = sectors().map(x => {
      const L = x.L.filter(s => !q || s.sym.includes(q)).sort((a, c) => (c.ch == null ? -99 : c.ch) - (a.ch == null ? -99 : a.ch));
      if (!L.length) return "";
      return `<div class="obSecH"><b>${esc(x.name)}</b> <span class="${x.ch >= 0 ? "pos" : "neg"}">${esc(pct(x.ch))}</span> <small>${x.n}</small></div><div class="obTiles">` +
        L.map(s => `<button type="button" class="obTile" data-obsym="${esc(s.sym)}" style="background:${tileBg(s.ch)}"><b>${esc(s.sym)}</b><span>${esc(pct(s.ch))}</span>${spark(s.line)}${s.bull && s.bull.score >= OB_CFG.A_GRADE ? `<i class="obA up">▲</i>` : s.bear && s.bear.score >= OB_CFG.A_GRADE ? `<i class="obA dn">▼</i>` : ""}</button>`).join("") + `</div>`;
    }).join("");
    b.innerHTML = html || `<div class="obNone">${S.stocks.length ? NF : "…"}</div>`;
  }

  // ---------- canvas: sector flow ----------
  function canvasFit(cv, h) {
    const w = cv.parentElement.clientWidth || 360, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = w + "px"; cv.style.height = h + "px"; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); return { g, w, h };
  }
  function drawFlow() {
    const cv = $("obFlow"); if (!cv || !cv.parentElement || cv.offsetParent === null) return;
    const { g, w, h } = canvasFit(cv, 300);
    g.fillStyle = "#050b16"; g.fillRect(0, 0, w, h);
    const SS = sectors(), lines = S.stocks.map(s => s.line || []).filter(l => l.some(v => v != null));
    const padL = 6, padR = 86, padT = 10, padB = 20, W = w - padL - padR, H = h - padT - padB;
    if (!lines.length) { g.fillStyle = "#94a3b8"; g.font = "12px system-ui"; g.textAlign = "center"; g.fillText(S.at || S.busy ? (S.busy ? "…" : NF) : "…", w / 2, h / 2); return; }
    const abs = lines.flatMap(l => l.filter(v => v != null).map(Math.abs)).sort((a, b) => a - b);
    const R = Math.max(1, abs[Math.floor(abs.length * 0.98)] || 1) * 1.08;
    const X = i => padL + i / (SLOTS - 1) * W, Y = v => padT + (R - Math.max(-R, Math.min(R, v))) / (2 * R) * H;
    // grid
    g.strokeStyle = "rgba(148,163,184,.12)"; g.lineWidth = 1; g.fillStyle = "#64748b"; g.font = "10px system-ui"; g.textAlign = "center";
    [0, 21, 45, 69].forEach(i => { g.beginPath(); g.moveTo(X(i), padT); g.lineTo(X(i), padT + H); g.stroke(); g.fillText(hm(OPEN_MIN + i * 5), X(i), h - 6); });
    g.textAlign = "left";
    for (const v of [R * 0.66, R * 0.33, -R * 0.33, -R * 0.66]) { g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(padL + W, Y(v)); g.stroke(); }
    g.strokeStyle = "rgba(226,232,240,.5)"; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(padL + W, Y(0)); g.stroke(); g.setLineDash([]);
    const path = (l, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); let on = false; l.forEach((v, i) => { if (v == null) return; if (!on) { g.moveTo(X(i), Y(v)); on = true; } else g.lineTo(X(i), Y(v)); }); g.stroke(); };
    const last = l => { for (let i = l.length - 1; i >= 0; i--) if (l[i] != null) return l[i]; return null; };
    g.globalCompositeOperation = "lighter";
    lines.forEach(l => { const v = last(l); path(l, v >= 0 ? "rgba(34,197,94,.16)" : "rgba(239,68,68,.16)", 1); });
    g.globalCompositeOperation = "source-over";
    // sector lines + labels on the right (pushed apart so they never overlap)
    const lab = [];
    SS.forEach(x => { const v = last(x.line); if (v == null) return; path(x.line, v >= 0 ? "#4ade80" : "#f87171", 1.6); lab.push({ y: Y(v), v, name: x.name }); });
    lab.sort((a, b) => a.y - b.y);
    for (let i = 1; i < lab.length; i++) if (lab[i].y - lab[i - 1].y < 11) lab[i].y = lab[i - 1].y + 11;
    const over = lab.length ? lab[lab.length - 1].y - (padT + H) : 0;
    if (over > 0) lab.forEach(l => l.y -= over);
    g.font = "bold 9.5px system-ui"; g.textAlign = "left";
    lab.forEach(l => { g.fillStyle = l.v >= 0 ? "#86efac" : "#fca5a5"; g.fillText(`${l.name} ${l.v > 0 ? "+" : ""}${l.v.toFixed(2)}`, padL + W + 4, Math.max(padT + 8, l.y + 3)); });
    g.fillStyle = "#94a3b8"; g.font = "10px system-ui"; g.fillText((R).toFixed(1) + "%", padL + 2, padT + 9); g.fillText("-" + R.toFixed(1) + "%", padL + 2, padT + H - 2);
  }

  // ---------- one stock: chart + zones ----------
  function openDetail(sym) { S.sel = sym; S.q = ""; const i = $("obQ"); if (i) i.value = ""; renderSugg(); renderTiles(); renderDetail(); }
  function renderDetail() {
    const b = detHost();
    const s = S.sel && S.stocks.find(x => x.sym === S.sel);
    b.classList.toggle("hidden", !s);
    if (!s) { b.innerHTML = ""; return; }
    const z = (k, side) => s[k] ? `<div class="obZ ${side}"><b>${side === "up" ? "▲ " + T_("Bullish") : "▼ " + T_("Bearish")} OB</b>
        <span>${T_("Zone")} <b>${f2(s[k].lo)} – ${f2(s[k].hi)}</b></span><span>${s[k].d === 0 ? T_("In zone") : s[k].d.toFixed(2) + "% " + T_("away")}</span>
        <span>${T_("Score")} <b>${s[k].score % 1 ? s[k].score.toFixed(1) : s[k].score}/10</b></span><span>${T_("Impulse")} ${s[k].disp}× ATR · ${T_("Volume")} ${s[k].vr == null ? NF : s[k].vr + "×"} · ${T_("Touches")} ${s[k].touch}</span>
        <span>${side === "up" ? T_("Liquidity above") : T_("Liquidity below")} <b>${f2(s[k].liq)}</b></span></div>`
      : `<div class="obZ ${side}"><b>${side === "up" ? "▲ " + T_("Bullish") : "▼ " + T_("Bearish")} OB</b><span>${NF}</span></div>`;
    b.innerHTML = `<div class="obDetIn"><div class="obDetH"><div><b>${esc(s.sym)}</b> <small>${esc(s.sec)}</small><br><span class="obBig">${esc(f2(s.lp))}</span> <span class="${s.ch >= 0 ? "pos" : "neg"}">${esc(pct(s.ch))}</span></div><button type="button" data-oba="close">✕</button></div>
      <div class="obChartWrap"><canvas id="obChart"></canvas></div>
      <div class="obLv"><span>PDH <b>${f2(s.pdh)}</b></span><span>PDL <b>${f2(s.pdl)}</b></span><span>VWAP <b>${f2(s.vwap)}</b></span><span>${T_("Prev close")} <b>${f2(s.pc)}</b></span></div>
      ${z("bull", "up")}${z("bear", "dn")}</div>`;
    requestAnimationFrame(() => drawChart(s));
  }
  function drawChart(s) {
    const cv = $("obChart"); if (!cv || cv.offsetParent === null) return;
    const { g, w, h } = canvasFit(cv, 260);
    g.fillStyle = "#050b16"; g.fillRect(0, 0, w, h);
    let B = (s.prev || []).concat(s.bars || []), lineMode = false;
    if (!B.length && s.pc && s.line && s.line.some(v => v != null)) {   // website copy without candles: today's % line as price
      lineMode = true; const day = s.day || nowIst().day, t0 = Date.parse(day + "T03:45:00Z") / 1000;
      B = []; s.line.forEach((v, i) => { if (v != null) { const c = s.pc * (1 + v / 100); B.push({ t: t0 + i * 300, o: c, h: c, l: c, c }); } });
    }
    if (!B.length) { g.fillStyle = "#94a3b8"; g.font = "12px system-ui"; g.textAlign = "center"; g.fillText(NF, w / 2, h / 2); return; }
    const padL = 4, padR = 54, padT = 8, padB = 18, W = w - padL - padR, H = h - padT - padB;
    const zones = [s.bull, s.bear].filter(Boolean);
    const vals = B.flatMap(b => [b.h, b.l]).concat(zones.flatMap(z => [z.lo, z.hi]), [s.pdh, s.pdl].filter(v => v != null));
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.04 || hi * 0.01; lo -= pad; hi += pad;
    const n = B.length, cw = W / n, X = i => padL + (i + 0.5) * cw, Y = v => padT + (hi - v) / (hi - lo) * H;
    const tIdx = t => { let k = B.findIndex(b => b.t >= t); return k < 0 ? 0 : k; };
    // zones (from the candle that made them to the right edge)
    const zr = (z, col) => { const x0 = z.t < B[0].t ? padL : X(tIdx(z.t)) - cw / 2; g.fillStyle = col; g.fillRect(x0, Y(z.hi), padL + W - x0, Math.max(2, Y(z.lo) - Y(z.hi))); };
    if (s.bull) zr(s.bull, "rgba(34,197,94,.22)");
    if (s.bear) zr(s.bear, "rgba(239,68,68,.22)");
    const hl = (v, col, txt) => { if (v == null || v < lo || v > hi) return; g.strokeStyle = col; g.setLineDash([4, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(padL + W, Y(v)); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.font = "9.5px system-ui"; g.fillText(txt, padL + W + 3, Y(v) + 3); };
    hl(s.pdh, "#fbbf24", "PDH"); hl(s.pdl, "#fbbf24", "PDL"); hl(s.vwap, "#60a5fa", "VWAP");
    // day separator
    const d1 = B.findIndex(b => s.day && ist(b.t).day === s.day);
    if (d1 > 0) { g.strokeStyle = "rgba(148,163,184,.25)"; g.beginPath(); g.moveTo(X(d1) - cw / 2, padT); g.lineTo(X(d1) - cw / 2, padT + H); g.stroke(); }
    if (lineMode) {
      g.strokeStyle = "#e2e8f0"; g.lineWidth = 1.4; g.beginPath(); B.forEach((b, i) => i ? g.lineTo(X(i), Y(b.c)) : g.moveTo(X(i), Y(b.c))); g.stroke();
    } else {
      B.forEach((b, i) => {
        const up = b.c >= b.o; g.strokeStyle = g.fillStyle = up ? "#22c55e" : "#ef4444";
        g.lineWidth = 1; g.beginPath(); g.moveTo(X(i), Y(b.h)); g.lineTo(X(i), Y(b.l)); g.stroke();
        const y0 = Y(Math.max(b.o, b.c)), y1 = Y(Math.min(b.o, b.c)); g.fillRect(X(i) - Math.max(0.6, cw * 0.35), y0, Math.max(1.2, cw * 0.7), Math.max(1, y1 - y0));
      });
    }
    if (s.lp != null && s.lp >= lo && s.lp <= hi) { g.fillStyle = s.ch >= 0 ? "#16a34a" : "#dc2626"; g.fillRect(padL + W + 1, Y(s.lp) - 7, padR - 2, 14); g.fillStyle = "#fff"; g.font = "bold 10px system-ui"; g.fillText(f2(s.lp), padL + W + 4, Y(s.lp) + 4); }
    g.fillStyle = "#64748b"; g.font = "10px system-ui"; g.textAlign = "left";
    const p0 = ist(B[0].t), p1 = ist(B[n - 1].t);
    g.fillText(p0.day.slice(8) + "/" + p0.day.slice(5, 7) + " " + hm(p0.m), padL + 2, h - 5);
    g.textAlign = "right"; g.fillText(hm(p1.m), padL + W, h - 5); g.textAlign = "left";
  }

  let rz = 0;
  window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (S.open) { drawFlow(); const s = S.sel && S.stocks.find(x => x.sym === S.sel); if (s) drawChart(s); } }, 200); });
  document.addEventListener("visibilitychange", () => {
    if (!(S.open && document.visibilityState === "visible" && !relayMode() && native())) return;
    loadPack(); render();   // a background scan may have run meanwhile
    if (Date.now() - S.at > OB_CFG.SCAN_MIN * 60000) scan();
  });

  window.mzOb = {
    show() {
      const r = root(); if (!r) return;
      S.open = true; r.classList.remove("hidden"); loadPack(); render();
      if (relayMode()) { relayLoad(false); return; }
      if (!native()) return;
      const t = nowIst(), lastDay = S.at ? ist(Math.floor(S.at / 1000)) : null;
      const stale = !S.at || Date.now() - S.at > OB_CFG.SCAN_MIN * 60000 && (M().marketOpen() || lastDay.day !== t.day || lastDay.m < 931);
      if (stale) scan(); else schedule();
    },
    hide() { S.open = false; S.sel = ""; renderDetail(); clearTimeout(S.timer); clearTimeout(S.qtimer); clearTimeout(S.relay.timer); const r = $("obRoot"); if (r) r.classList.add("hidden"); },
    refresh() { if (relayMode()) relayLoad(true); else scan(); },
    // the app's background scan (scr-bg.html, every 15 min in market hours): skipped when the screen scanned in the last 10 min
    async bgScan() {
      if (!native()) return { skip: "no app" };
      if (!M().marketOpen()) return { skip: "market closed" };
      let last = 0; try { last = +localStorage.getItem("obScanAt") || 0; } catch (e) {}
      if (Date.now() - last < 10 * 60000) return { skip: "scanned in the app at " + hm(ist(Math.floor(last / 1000)).m) };
      S.bg = true; loadPack();
      try { await scan(); } finally { S.bg = false; }
      if (S.err) return { err: S.err };
      let web = "ok"; try { await relayPush(); } catch (e) { web = String(e && e.message || e); err("→ website: " + web); }
      return { checked: S.stocks.filter(s => !s.nb).length, bull: ranks(1).length, bear: ranks(-1).length, web };
    },
    _test: { S, analyse, findZones, agg15, ranks, sectors, pack, unpack, OB_CFG }
  };
})();
