/* ===================== GOLD / SILVER RATES (Market screen, owner) =====================
   The cloud sync saves the day's bullion rates to the OneDrive app folder (bullion.json) every hour:
   rates by karat / purity in 6 units, 1 day / week / month / year change, MCX + Comex, headlines and
   10 years of daily rates (24K / 10 g and 999 / kg) for the chart. */
(function bullionRates() {
  const BX_URL = "https://graph.microsoft.com/v1.0/me/drive/special/approot:/bullion.json:/content";
  const $ = id => document.getElementById(id);
  const strip = $("bxStrip"), panel = $("bxPanel"), body = $("bxBody");
  if (!strip || !panel) return;
  let D = null, metal = "gold", loadedAt = 0, busy = null;
  const pur = { gold: 24, silver: 999 }, unit = { gold: "g10", silver: "kg" }, range = { gold: "1Y", silver: "1Y" };
  const UNITS = [["g1", "1 g"], ["g10", "10 g"], ["g100", "100 g"], ["kg", "1 kg"], ["oz", "1 oz"], ["tola", "1 tola"]];
  const GOLD_NO = { 24: "999", 22: "916", 20: "833", 18: "750", 16: "667", 14: "583", 12: "500", 10: "417" };
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const inr = v => "₹" + Math.round(v).toLocaleString("en-IN");
  const rowsOf = m => (D && D[m]) || [];
  const keyOf = m => m === "gold" ? "k" : "p";
  const baseOf = m => rowsOf(m).find(r => r[keyOf(m)] === (m === "gold" ? 24 : 999)) || rowsOf(m)[0];
  const rowOf = m => rowsOf(m).find(r => r[keyOf(m)] === pur[m]) || baseOf(m);
  const histUnit = m => m === "gold" ? "g10" : "kg";
  const unitName = u => (UNITS.find(x => x[0] === u) || ["", u])[1];
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function series(m) {   // daily rates of the chosen purity and unit (history is 24K / 10 g and 999 / kg; scaled exactly as the rate table)
    const h = ((D && D.hist && D.hist[m]) || []).slice();
    const b = baseOf(m); if (!b) return [];
    if (h.length && h[h.length - 1][0] < todayISO()) h.push([todayISO(), b[histUnit(m)]]);
    else if (h.length && h[h.length - 1][0] === todayISO()) h[h.length - 1] = [todayISO(), b[histUnit(m)]];   // the newest rate
    const f = rowOf(m)[unit[m]] / b[histUnit(m)];
    return h.map(([d, v]) => [d, v * f]);
  }
  function upd(m) {   // "Thursday, 19 Nov 2026 07:30 AM" -> "19 NOV 2026, 07:30 IST"
    const s = String((m === "silver" ? D.silverUpdated : D.updated) || D.updated || "");
    const x = /(\d{1,2}) (\w{3}) (\d{4}) (\d{1,2}):(\d{2}) ([AP]M)/.exec(s);
    if (!x) return s.toUpperCase();
    let h = +x[4] % 12 + (x[6] === "PM" ? 12 : 0);
    return `${x[1]} ${x[2].toUpperCase()} ${x[3]}, ${String(h).padStart(2, "0")}:${x[5]} IST`;
  }
  function dayPct(m) {
    const c = D.change && D.change[m] && D.change[m][0];
    if (c && c.pct) return c.pct;
    const l = (D.live || []).find(x => x.name.toLowerCase().startsWith(m) && /MCX/.test(x.name));
    return l ? l.pct : 0;
  }
  function renderStrip() {
    if (!D || !rowsOf("gold").length || !rowsOf("silver").length) { strip.classList.add("hidden"); return; }
    // 12-Dec-2026: Gold and Silver are tiles of the Market menu (with the price), not cards under it
    strip.classList.add("hidden");
    renderTiles();
  }

  /* ---------- 22-Dec-2026: the inside page of a tile, in the look of the rates page (bank-note paper): rate card, "find your
     rate", the rate through time, coin drawer + full table, change by period, distance from the peak, gold / silver ratio,
     exchange prices, purities and news - only the opened metal's own data. Drawn here; no pictures or code of the site. ---------- */
  const MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const PUR_PCT = { 24: 99.9, 22: 91.67, 20: 83.33, 18: 75, 16: 66.67, 14: 58.33, 12: 50, 10: 41.67, 999: 99.9, 925: 92.5, 900: 90, 800: 80 };
  const nInt = v => Math.round(v).toLocaleString("en-US"), n2d = v => Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = v => (v > 0 ? "+" : v < 0 ? "−" : ""), arrow = v => v > 0 ? "▲" : v < 0 ? "▼" : "●", tone = v => v > 0 ? "up" : v < 0 ? "dn" : "fl";
  const pctS = (v, d = 2) => `${arrow(v)} ${sign(v)}${Math.abs(v).toFixed(d)}%`;
  const dTxt = iso => { const [y, m, d] = iso.split("-"); return `${+d} ${MONS[+m - 1]} ${y}`; }, mTxt = iso => { const [y, m] = iso.split("-"); return `${MONS[+m - 1]} ${y}`; };
  const isoAgo = f => { const d = new Date(); f(d); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const PER = { g1: "per 1 gram", g10: "per 10 grams", g100: "per 100 grams", kg: "per 1 kilogram", oz: "per 1 ounce", tola: "per 1 tola" };
  const hall = (m, r) => m === "gold" ? GOLD_NO[r.k] || "" : String(r.p);
  const fullName = (m, r) => m === "gold" ? `Gold ${r.k} Karat` : `Silver ${r.p}`;
  const ROSE = '<svg class="bnRose" viewBox="0 0 200 200" aria-hidden="true"><g fill="none" stroke="currentColor">' +
    Array.from({ length: 12 }, (_, i) => `<ellipse cx="100" cy="100" rx="96" ry="42" transform="rotate(${i * 15} 100 100)"/>`).join("") + '<circle cx="100" cy="100" r="97"/><circle cx="100" cy="100" r="33"/><circle cx="100" cy="100" r="14"/></g></svg>';
  const WAVE = '<i class="bnWave" aria-hidden="true"></i>';
  const head2 = t => `<h2 class="bnH"><i class="bnGem"></i><span>${t}</span></h2>${WAVE}`;
  const coin = (t, cls2) => `<i class="bnCoin ${cls2 || ""}"><b>${esc(t)}</b></i>`;
  const upTxt = m => { const t = upd(m), x = /^(\d+) (\w{3}) (.*)$/.exec(t); return x ? `${x[1]} ${x[2][0]}${x[2].slice(1).toLowerCase()} ${x[3]}` : t; };
  const BR = [["1W", "1 week", d => d.setDate(d.getDate() - 7)], ["1M", "1 month", d => d.setMonth(d.getMonth() - 1)], ["1Y", "1 year", d => d.setFullYear(d.getFullYear() - 1)], ["2Y", "2 years", d => d.setFullYear(d.getFullYear() - 2)],
    ["3Y", "3 years", d => d.setFullYear(d.getFullYear() - 3)], ["5Y", "5 years", d => d.setFullYear(d.getFullYear() - 5)], ["10Y", "10 years", d => d.setFullYear(d.getFullYear() - 10)], ["Max", "all dates", null]];
  let tblOpen = true;

  // the four changes: the site's own figures, else worked out from the saved daily rates
  function changesOf(m) {
    const c = D.change && D.change[m]; if (c && c.length === 4 && c.every(x => x && x.price > 0)) return c;
    const h = (D.hist && D.hist[m]) || [], b = baseOf(m), now = b && b[histUnit(m)]; if (!now || !h.length) return null;
    const out = [d => d.setDate(d.getDate() - 1), d => d.setDate(d.getDate() - 7), d => d.setMonth(d.getMonth() - 1), d => d.setFullYear(d.getFullYear() - 1)].map(f => {
      const day = isoAgo(f); let p = null; for (const x of h) { if (x[0] <= day) p = x; else break; }
      return p ? { price: p[1], pct: (now - p[1]) / p[1] * 100 } : null; });
    return out.every(Boolean) ? out : null;
  }
  function niceTicks(lo, hi, n) {
    const raw = (hi - lo) / n || 1, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw);
    const a = Math.floor(lo / st) * st, out = []; for (let v = a; v < hi + st * .999; v += st) out.push(Math.round(v * 1e6) / 1e6); return out;
  }
  /* one line chart (SVG) with a date slider; opt: { fmt, hi, lo, dash, onRead(i, j) } - drag across it = from day i to day j */
  function lineChart(box, s, opt) {
    const W = Math.max(280, box.clientWidth || 340), H = Math.min(330, Math.round(W * .72)), L = opt.left || 56, R = 12, T = 14, B = 26;
    const vals = s.map(x => x[1]), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * .06 || hi * .01, tk = niceTicks(Math.max(0, lo - pad), hi + pad, 4), y0 = tk[0], y1 = tk[tk.length - 1];
    const t0 = Date.parse(s[0][0]), t1 = Date.parse(s[s.length - 1][0]) || 1, X = i => L + (W - L - R) * (t1 > t0 ? (Date.parse(s[i][0]) - t0) / (t1 - t0) : 0), Y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0 || 1));
    const xs = s.map((_, i) => X(i)), line = s.map((p, i) => (i ? "L" : "M") + xs[i].toFixed(1) + " " + Y(p[1]).toFixed(1)).join("");
    const iHi = vals.indexOf(hi), iLo = vals.lastIndexOf(lo), id = "bn" + box.id, mid = s[xs.findIndex(x => x >= (L + W - R) / 2)] || s[0], wide = t1 - t0 > 200 * 86400000, dl = wide ? mTxt : d => dTxt(d).replace(/ \d{4}$/, "");
    const mark = (i, txt, below) => { const x = xs[i], y = Y(vals[i]), rt = x > W * .5, w = txt.length * 6 + 8, ty = below ? Math.min(y + 14, H - B - 4) : Math.max(y - 5, 11);
      return `<circle cx="${x}" cy="${y}" r="4" class="mk"/>` + (txt ? `<line x1="${x}" x2="${rt ? Math.max(L, x - w) : Math.min(W - R, x + w)}" y1="${y}" y2="${y}" class="ds"/><text x="${rt ? x - 7 : x + 7}" y="${ty}" text-anchor="${rt ? "end" : "start"}" class="mt">${txt}</text>` : ""); };
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(opt.label)}"><defs><pattern id="${id}h" width="4" height="8" patternUnits="userSpaceOnUse"><path d="M1 0V8" class="hl"/></pattern></defs>
      ${tk.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="gr"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" class="tx">${nInt(v)}</text>`).join("")}
      <path d="${line}L${xs[xs.length - 1]} ${H - B}L${xs[0]} ${H - B}Z" fill="url(#${id}h)"/><path d="${line}" class="glow"/><rect class="sel" y="${T}" height="${H - T - B}" width="0"/><path d="${line}" class="ln"/>
      ${opt.dash ? `<line x1="${L}" x2="${W - R}" y1="${Y(vals[vals.length - 1])}" y2="${Y(vals[vals.length - 1])}" class="ds2"/>` : ""}
      ${mark(iHi, opt.hi ? `${opt.hi} · ${opt.fmt(hi)}` : "", false)}${mark(iLo, opt.lo ? `${opt.lo} · ${opt.fmt(lo)}` : "", true)}
      <text x="${L}" y="${H - 7}" class="tx">${dl(s[0][0])}</text><text x="${(L + W - R) / 2}" y="${H - 7}" text-anchor="middle" class="tx">${dl(mid[0])}</text><text x="${W - R}" y="${H - 7}" text-anchor="end" class="tx">${dl(s[s.length - 1][0])}</text>
      <line class="cur" y1="${T}" y2="${H - B}"/><circle class="dot" r="7"/><circle class="dot2" r="4"/></svg>
      <input type="range" class="bnSl" min="0" max="${s.length - 1}" value="${s.length - 1}" aria-label="Date on the chart">`;
    const svg = box.querySelector("svg"), cur = svg.querySelector(".cur"), d1 = svg.querySelector(".dot"), d2 = svg.querySelector(".dot2"), sel = svg.querySelector(".sel"), sl = box.querySelector(".bnSl");
    const show = (i, j) => { const x = xs[i], y = Y(vals[i]); cur.setAttribute("x1", x); cur.setAttribute("x2", x); [d1, d2].forEach(c => { c.setAttribute("cx", x); c.setAttribute("cy", y); });
      if (j == null) sel.setAttribute("width", 0); else { sel.setAttribute("x", Math.min(x, xs[j])); sel.setAttribute("width", Math.abs(x - xs[j])); }
      sl.value = i; opt.onRead(i, j); };
    const at = e => { const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width; let a = 0, b = xs.length - 1; while (b - a > 1) { const c = (a + b) >> 1; if (xs[c] < x) a = c; else b = c; } return x - xs[a] < xs[b] - x ? a : b; };
    let from = null;
    svg.addEventListener("pointerdown", e => { from = at(e); try { svg.setPointerCapture(e.pointerId); } catch (x) {} show(from); });
    svg.addEventListener("pointermove", e => { if (from !== null) { const i = at(e); show(i, i === from ? null : from); } else if (e.pointerType === "mouse") show(at(e)); });
    ["pointerup", "pointercancel"].forEach(t => svg.addEventListener(t, () => { from = null; }));
    sl.addEventListener("input", () => show(+sl.value));
    show(s.length - 1);
  }
  function chartDraw(m) {
    const box = $("bxChart"), read = $("bxRead"); if (!box) return;
    const all = series(m), r = BR.find(x => x[0] === range[m]) || BR[2], from = r[2] ? isoAgo(r[2]) : "", s = all.filter(x => x[0] >= from);
    $("bxSub").textContent = `${fullName(m, rowOf(m))} · ₹ per ${unitName(unit[m]).replace(/^1 /, "")} · ${r[1]}`;
    if (s.length < 2) { box.innerHTML = '<div class="bnNone">No chart data</div>'; read.innerHTML = ""; return; }
    lineChart(box, s, { fmt: v => "₹" + nInt(v), hi: "Highest", lo: "Lowest", label: `${fullName(m, rowOf(m))}, ${r[1]}`, left: unit[m] === "kg" && m === "gold" ? 74 : 58,
      onRead: (i, j) => { const last = i === s.length - 1 && j == null;
        if (j != null) { const a = Math.min(i, j), b = Math.max(i, j), p = (s[b][1] - s[a][1]) / s[a][1] * 100; read.innerHTML = `<small>${dTxt(s[a][0])} → ${dTxt(s[b][0])}</small><b>₹${nInt(s[a][1])} → ₹${nInt(s[b][1])}</b><em class="${tone(p)}">${pctS(p)}</em>`; return; }
        const p = (s[i][1] - s[0][1]) / s[0][1] * 100; read.innerHTML = `<small>${dTxt(s[i][0])}${last ? " (latest rate)" : ""}</small><b>₹${nInt(s[i][1])}</b><em class="${tone(p)}">${pctS(p, 1)}</em> <span>since ${dTxt(s[0][0])}</span>`; } });
  }
  function ratioDraw() {
    const box = $("bxRatio"); if (!box) return;
    const g = (D.hist && D.hist.gold) || [], sv = new Map((D.hist && D.hist.silver) || []), s = g.filter(x => sv.get(x[0]) > 0).map(x => [x[0], x[1] * 100 / sv.get(x[0])]);   // gold per kg / silver per kg
    const bg = baseOf("gold"), bs = baseOf("silver"), now = bg && bs ? bg.kg / bs.kg : null, sec = box.closest(".bnSec");
    if (now) { if (s.length && s[s.length - 1][0] === todayISO()) s[s.length - 1][1] = now; else s.push([todayISO(), now]); }
    if (s.length < 2) { sec.classList.add("hidden"); return; }
    const hi = s.reduce((a, b) => b[1] > a[1] ? b : a), lo = s.reduce((a, b) => b[1] < a[1] ? b : a);
    $("bxRatioTop").innerHTML = `<div class="bnBig">${s[s.length - 1][1].toFixed(1)}</div><p>Grams of silver for one gram of gold</p><p class="bnMono">Highest <b class="up">${hi[1].toFixed(1)}</b> in ${mTxt(hi[0])}<br>Lowest <b class="dn">${lo[1].toFixed(1)}</b> in ${mTxt(lo[0])}</p>`;
    lineChart(box, s, { fmt: v => v.toFixed(1), label: "Gold to silver price ratio", dash: true, left: 40, onRead: i => { $("bxRatioRead").textContent = `${dTxt(s[i][0])} · ${s[i][1].toFixed(1)}`; } });
  }

  function render() {
    if (!D) { body.innerHTML = `<div class="bxBox">No rates yet - they come with the next cloud sync.</div>`; return; }
    const m = metal, G = m === "gold", r = rowOf(m), b = baseOf(m), u = unit[m], M = G ? "Gold" : "Silver", rows = rowsOf(m), hu = histUnit(m), price = b[hu];
    const hd = (D.head && D.head[m]) || {}, ch = changesOf(m), yest = hd.yest > 0 ? hd.yest : ch ? ch[0].price : null;
    const chg = typeof hd.chg === "number" ? hd.chg : yest ? price - yest : null, pct = typeof hd.pct === "number" ? hd.pct : ch ? ch[0].pct : null;
    const live = (D.live || []).filter(x => x.name.toLowerCase().startsWith(m)), news = (D.news || []).filter(n => new RegExp(m, "i").test(n.t));
    const h = series(m).map(([d, v]) => [d, v * price / r[u]]), since10 = isoAgo(d => d.setFullYear(d.getFullYear() - 10)), h10 = h.filter(x => x[0] >= since10);   // the headline purity and weight
    const top = h.length ? h.reduce((a, c) => c[1] > a[1] ? c : a) : null, low = h10.length ? h10.reduce((a, c) => c[1] < a[1] ? c : a) : null;
    const below = top ? (top[1] - price) / top[1] * 100 : 0, pos = top && low && top[1] > low[1] ? Math.max(0, Math.min(100, (price - low[1]) / (top[1] - low[1]) * 100)) : 0;
    const ranges = BR.filter(x => x[2] || (h.length && h[0][0] < isoAgo(d => { d.setFullYear(d.getFullYear() - 10); d.setMonth(d.getMonth() - 1); })));
    if (!ranges.some(x => x[0] === range[m])) range[m] = "1Y";
    const pcts = ch ? ch.map(c => c.pct) : [0], ax = niceTicks(Math.min(0, ...pcts), Math.max(0, ...pcts), 3), a0 = ax[0], a1 = ax[ax.length - 1], ap = v => (v - a0) / (a1 - a0 || 1) * 100;
    const purBtn = x => { const k = x[keyOf(m)], on = k === r[keyOf(m)]; return `<button type="button" data-p="${k}" aria-pressed="${on}" class="bnPur ${on ? "on" : ""}">${coin(hall(m, x), on ? m : "plain")}<span>${G ? k + "K" : esc(x.name || k)}</span></button>`; };
    body.innerHTML = `<div class="bn ${m}">
      <h1>${M} rate in India today</h1>
      <div class="bnFrame"><div class="bnCard">${ROSE}
        <h3>${fullName(m, b)}</h3><div class="bnMono">Fine ${m} · hallmark 999</div>
        <div class="bnPrice"><sup>₹</sup>${nInt(price)}<small>.00</small></div><div class="bnPer">₹ ${PER[hu]}</div>
        ${yest ? `<div class="bnYest">Yesterday <b>₹${nInt(yest)}</b></div>` : ""}
        ${pct !== null ? `<div class="bnPill ${tone(pct)}">${arrow(pct)} ${chg !== null ? sign(chg) + nInt(Math.abs(chg)) + " · " : ""}${sign(pct)}${Math.abs(pct).toFixed(2)}%</div>` : ""}
        <div class="bnMono bnUpd">Updated - ${esc(upTxt(m))}</div></div></div>

      <section class="bnSec">${head2("Find your rate")}<div class="bnBox bnDbl">
        <div class="bnLab">${G ? "Karat and hallmark" : "Purity"}</div><div class="bnPurs">${rows.map(purBtn).join("")}</div>
        <div class="bnLab">Weight</div><div class="bnWts">${UNITS.map(([k, t]) => `<button type="button" data-u="${k}" aria-pressed="${k === u}" class="${k === u ? "on" : ""}">${t}</button>`).join("")}</div>
        <div class="bnCard bnYour">${ROSE}<div class="bnTag">Your rate</div><h3>${fullName(m, r)}</h3><div class="bnMono">Hallmark ${hall(m, r)} · ${PUR_PCT[r[keyOf(m)]] ? PUR_PCT[r[keyOf(m)]].toFixed(2) + "% pure" : ""}</div>
          <div class="bnPrice"><sup>₹</sup>${nInt(r[u])}</div><div class="bnPer">${PER[u]}</div><div class="bnMono bnUpd">Updated - ${esc(upTxt(m))}</div></div></div></section>

      <section class="bnSec">${head2("The rate through time")}<div class="bnBox"><h3>Rate chart: India</h3><p id="bxSub"></p>
        <div class="bnRng" id="bxRange">${ranges.map(([k, t]) => `<button type="button" data-r="${k}" aria-label="${t}" aria-pressed="${k === range[m]}" class="${k === range[m] ? "on" : ""}">${k}</button>`).join("")}</div>
        <div class="bnRead" id="bxRead" aria-live="polite"></div><div class="bnChart" id="bxChart"></div></div></section>

      <section class="bnSec">${head2(G ? "The gold karat drawer" : "The silver purity drawer")}<div class="bnDrawer">${rows.map(x => { const k = x[keyOf(m)];
        return `<button type="button" data-p="${k}" class="${k === r[keyOf(m)] ? "on" : ""}">${coin(hall(m, x), m + " k" + k)}<span><b>${G ? k + "K" : esc(x.name || k)} · ${(PUR_PCT[k] || 0).toFixed(2)}%</b>₹${nInt(x[u])}</span></button>`; }).join("")}</div>
        <button type="button" class="bnTglT" id="bxTgl" aria-expanded="${tblOpen}">${tblOpen ? "Hide the full table" : "Show the full table"}</button>
        <div class="bnTblW ${tblOpen ? "" : "hidden"}" id="bxTblW"><table><thead><tr><th>${G ? "Karat and hallmark" : "Purity"}</th>${UNITS.map(([k, t]) => `<th class="${k === u ? "on" : ""}">${t}</th>`).join("")}</tr></thead><tbody>
          ${rows.map(x => `<tr><td><b>${fullName(m, x)}</b><small>${G ? `Hallmark ${hall(m, x)}` : esc(x.name || "")} · ${(PUR_PCT[x[keyOf(m)]] || 0).toFixed(2)}%</small></td>${UNITS.map(([k]) => `<td class="${k === u ? "on" : ""}">${nInt(x[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>

      ${ch || (top && low) ? `<section class="bnSec">${head2("Change & distance from peak")}
        ${ch ? `<div class="bnBox"><h3>Change by period</h3><p><b>${fullName(m, b)}</b> per ${unitName(hu)}</p><div class="bnChg"><div class="ax"><span></span><i>${ax.map(v => `<s style="left:${ap(v)}%">${v < 0 ? "−" : ""}${Math.abs(v)}%</s>`).join("")}</i><span></span></div>
          ${["1 day", "1 week", "1 month", "1 year"].map((t, i) => `<div><span><b>${t}</b><small>from ₹${nInt(ch[i].price)}</small></span><i>${ax.map(v => `<u class="${v === 0 ? "z" : ""}" style="left:${ap(v)}%"></u>`).join("")}<em class="${tone(ch[i].pct)}" style="left:${ap(Math.min(0, ch[i].pct))}%;width:${Math.abs(ap(ch[i].pct) - ap(0))}%"></em></i><span class="${tone(ch[i].pct)}">${pctS(ch[i].pct)}</span></div>`).join("")}</div></div>` : ""}
        ${top && low ? `<div class="bnBox"><h3>Where are we against the peak</h3><p>${fullName(m, b)}, per ${unitName(hu)}</p><div class="bnPk ${below > 0.05 ? "dn" : "up"}">${below > 0.05 ? `▼ ${below.toFixed(1)}% below the peak` : "▲ At the peak"}</div>
          <div class="bnBar"><b style="left:${Math.max(14, Math.min(86, pos))}%">Today ${nInt(price)}</b><i><s style="width:${pos}%"></s></i><u style="left:${pos}%"></u></div>
          <div class="bnEnds"><span>Lowest in 10 years<br><b>₹${nInt(low[1])}</b> · ${dTxt(low[0])}</span><span>Highest<br><b>₹${nInt(top[1])}</b> · ${dTxt(top[0])}</span></div></div>` : ""}</section>` : ""}

      <section class="bnSec">${head2("Gold vs Silver Ratio")}<div class="bnBox"><div id="bxRatioTop"></div><div class="bnChart" id="bxRatio"></div><p class="bnC bnMono" id="bxRatioRead"></p></div></section>

      <section class="bnSec">${head2("Live exchange rates")}${live.length ? live.map(x => { const us = x.unit.startsWith("$"), f = us ? n2d : nInt, w = x.high > x.low ? Math.max(0, Math.min(100, (x.price - x.low) / (x.high - x.low) * 100)) : 50;
        return `<div class="bnBox bnEx">${WAVE}<div class="bnMono bnUp">${M} · ${esc(x.unit.replace("/", " per ").replace("₹ ", "₹ "))}<br>${us ? "US" : "India"} Commodity Exchange</div><div class="bnXp"><small>${us ? "$" : "₹"}</small>${f(x.price)}</div>
          <div class="bnXc ${tone(x.chg)}">${arrow(x.chg)} ${sign(x.chg)}${f(Math.abs(x.chg))} (${sign(x.pct)}${Math.abs(x.pct).toFixed(2)}%)</div><div class="bnDay"><i style="left:${w}%"></i></div>
          <div class="bnEnds"><span>Low <b>${f(x.low)}</b></span><span>High <b>${f(x.high)}</b></span></div><p>Previous close ${f(x.prev)}${x.time ? " · " + esc(x.time) + " IST" : ""}</p></div>`; }).join("") : '<div class="bnBox bnNone">NOT FOUND</div>'}</section>

      <section class="bnSec">${head2("Purity and hallmarks")}<div class="bnBox bnPu">${rows.map(x => { const k = x[keyOf(m)], p = PUR_PCT[k] || 0; return `<div class="${k === r[keyOf(m)] ? "on" : ""}"><b>${G ? k + " Karat" : esc(x.name || k)}</b><i><s style="width:${p}%"></s></i><em>${hall(m, x)}</em><span>${p.toFixed(2)}%</span></div>`; }).join("")}</div></section>

      ${news.length ? `<section class="bnSec">${head2(M + " news")}${news.map(n => { const ok = /^https:\/\/bullions\.co\.in\//.test(n.u || ""), t = ok ? "a" : "div"; return `<${t} class="bnNews"${ok ? ` href="${esc(n.u)}" target="_blank" rel="noopener noreferrer"` : ""}>${coin(G ? "Au" : "Ag", m)}<span><b>${esc(n.t)}</b><small>${esc(n.d)}</small></span></${t}>`; }).join("")}</section>` : ""}
      <div class="bnFoot">Rates: bullions.co.in · ${esc(upTxt(m))}</div></div>`;
    chartDraw(m); ratioDraw();
  }

  // shiny stacked bars for the Market tiles (the gold / silver bars of the mantra card, drawn: 2 + 1 ingots, light streak, sparkle)
  function ingots(m) {
    const C = m === "gold" ? { t0: "#fffbe0", t1: "#ffe27a", f0: "#ffe9a0", f1: "#f4c430", f2: "#b8860b", ed: "#7a5600", sp: "#fff8d0" }
                           : { t0: "#ffffff", t1: "#e9edf2", f0: "#f7f9fb", f1: "#cfd5dd", f2: "#8b939e", ed: "#5b636e", sp: "#ffffff" };
    const id = "bxi" + m;
    const bar = (x, y, w, h) => `<polygon points="${x + .16 * w},${y} ${x + .84 * w},${y} ${x + .92 * w},${y + .3 * h} ${x + .08 * w},${y + .3 * h}" fill="url(#${id}t)" stroke="${C.ed}" stroke-width=".7"/>` +
      `<polygon points="${x + .08 * w},${y + .3 * h} ${x + .92 * w},${y + .3 * h} ${x + w},${y + h} ${x},${y + h}" fill="url(#${id}f)" stroke="${C.ed}" stroke-width=".7"/>` +
      `<polygon points="${x + .2 * w},${y + .36 * h} ${x + .32 * w},${y + .36 * h} ${x + .2 * w},${y + .94 * h} ${x + .08 * w},${y + .94 * h}" fill="#fff" opacity=".55"/>` +
      `<line x1="${x + .1 * w}" y1="${y + .31 * h}" x2="${x + .9 * w}" y2="${y + .31 * h}" stroke="#fff" stroke-width=".8" opacity=".8"/>`;
    const star = (x, y, r) => `<path d="M${x} ${y - r} L${x + r * .22} ${y - r * .22} L${x + r} ${y} L${x + r * .22} ${y + r * .22} L${x} ${y + r} L${x - r * .22} ${y + r * .22} L${x - r} ${y} L${x - r * .22} ${y - r * .22} Z" fill="${C.sp}"/>`;
    return `<svg class="bxIng" viewBox="0 0 64 46" aria-hidden="true"><defs>
      <linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.t0}"/><stop offset="1" stop-color="${C.t1}"/></linearGradient>
      <linearGradient id="${id}f" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="${C.f0}"/><stop offset=".45" stop-color="${C.f1}"/><stop offset="1" stop-color="${C.f2}"/></linearGradient></defs>
      ${bar(1, 23, 32, 21)}${bar(31, 23, 32, 21)}${bar(16, 5, 32, 21)}${star(52, 7, 6)}${star(9, 15, 3.5)}</svg>`;
  }
  // Market menu tiles: bar icon + today's rate + day change in the box, name below (24K / 10 g, 999 / 1 kg)
  function renderTiles() {
    const nav = $("marketSubNav"); if (!nav) return;
    ["gold", "silver"].forEach(m => {
      const b0 = baseOf(m); if (!b0) return;
      const price = b0[histUnit(m)], hd = D.head && D.head[m], pct = hd && typeof hd.pct === "number" ? hd.pct : dayPct(m);
      const dir = pct > 0 ? "up" : pct < 0 ? "dn" : "fl", ar = pct > 0 ? "▲" : pct < 0 ? "▼" : "●";
      let b = nav.querySelector(`.navItem[data-bx="${m}"]`);
      if (!b) { b = document.createElement("button"); b.type = "button"; b.className = "navItem bxTile"; b.dataset.bx = m; if (nav.dataset.grp) b.dataset.grp = nav.dataset.grp; nav.appendChild(b); }
      const name = m === "gold" ? "Gold 24 Carat" : "Silver 999", per = m === "gold" ? "per 10 grams" : "per 1 kilogram";
      const chg = isFinite(pct) ? `${ar} ${Math.abs(pct).toFixed(2)}%` : "";
      b.title = `${name} - ${inr(price)} ${per}${chg ? ", " + chg + " today" : ""}`;
      b.setAttribute("aria-label", b.title);
      b.innerHTML = `<span class="navIcon bxTI ${m}">${ingots(m)}<b class="bxTP">${inr(price)}</b><small class="bxTC ${dir}">${esc(chg)}</small></span>` +
        `<span class="navShort subLabel sFull">${m === "gold" ? "GOLD 24K" : "SILVER 999"}</span>`;
    });
  }
  async function load(force) {
    if (busy) return busy;
    busy = (async () => {
      try {
        if (!D) { try { D = JSON.parse(localStorage.getItem("bxCache") || "null"); } catch (e) { D = null; } if (D) renderStrip(); }
        if (!force && Date.now() - loadedAt < 10 * 60000) return;
        if (typeof account === "undefined" || !account || (typeof isViewer === "function" && isViewer())) return;
        const token = await getToken(); if (!token) return;
        const r = await fetch(BX_URL + "?t=" + Date.now(), { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
        if (!r.ok) return;
        const j = await r.json();
        if (!j || !Array.isArray(j.gold) || !j.gold.length) return;
        D = j; loadedAt = Date.now();
        try { localStorage.setItem("bxCache", JSON.stringify(D)); } catch (e) {}
        renderStrip();
        if (!panel.classList.contains("hidden")) render();
      } catch (e) { /* keep the last rates */ } finally { busy = null; }
    })();
    return busy;
  }
  function open(m) {
    metal = m;
    $("marketSubNav").classList.add("hidden");
    const mb = $("mainBackBar"); if (mb) mb.classList.add("hidden");
    panel.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "instant" });
    render(); load(false);
  }
  let rzT = 0; window.addEventListener("resize", () => { clearTimeout(rzT); rzT = setTimeout(() => { if (D && !panel.classList.contains("hidden") && $("bxChart")) { chartDraw(metal); ratioDraw(); } }, 250); });
  strip.addEventListener("click", e => { const c = e.target.closest("[data-bx]"); if (c) open(c.dataset.bx); });
  if ($("marketSubNav")) $("marketSubNav").addEventListener("click", e => { const c = e.target.closest(".navItem[data-bx]"); if (c) open(c.dataset.bx); });
  $("bxBack").addEventListener("click", () => {
    panel.classList.add("hidden"); $("marketSubNav").classList.remove("hidden");
    const mb = $("mainBackBar"); if (mb) mb.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  panel.addEventListener("click", e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.p) { pur[metal] = +t.dataset.p; render(); }
    else if (t.dataset.u) { unit[metal] = t.dataset.u; render(); }
    else if (t.dataset.r) { range[metal] = t.dataset.r; document.querySelectorAll("#bxRange button").forEach(b => { b.classList.toggle("on", b === t); b.setAttribute("aria-pressed", b === t); }); chartDraw(metal); }
    else if (t.id === "bxTgl") { tblOpen = !tblOpen; $("bxTblW").classList.toggle("hidden", !tblOpen); t.setAttribute("aria-expanded", tblOpen); t.textContent = tblOpen ? "Hide the full table" : "Show the full table"; }
  });
  document.querySelectorAll('.navItem[data-section="marketdash"]').forEach(b => b.addEventListener("click", () => load(false)));
  setTimeout(() => load(false), 6000);
  window.bxDebug = { set: j => { D = j; renderStrip(); }, open };
})();
