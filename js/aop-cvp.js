/* ===================== AOP → 📑 AOP: Consumption vs Production (12-Dec-2026) =====================
   For each financial year (Apr-Mar), month by month:
   - consumption = store issue value (₹) from the consumption Excel files of AOP vs Indent (OneDrive AOP/Consumption).
     A month is taken from the newest file that has it, so overlapping files are not counted twice.
   - production = billet production (MT) of the month from the Reports Excel (the same total as Dashboard → Monthly).
     A finished month is kept on this device; the running month is read again each time.
   - ₹ per MT = consumption ÷ production; split by section (Consumables, Spares, Minimax, SRN) using the AOP file
     (items not in it: J code → SRN, others → Consumables). A chart shows production (bars) and ₹/MT (line). ===== */
(function aopConsVsProd() {
  const $ = id => document.getElementById(id);
  if (!$("cvpCard") || typeof AOP_ROOT === "undefined") return;
  const CONS_DIR = AOP_ROOT + "/Consumption", MON = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
  const KINDS = ["Consumables", "Spares", "Minimax", "SRN"];
  const S = { months: null, kindOf: null, fy: null, chart: null, busy: false, why: {} };
  const esc = v => (typeof _escH === "function" ? _escH(v) : String(v == null ? "" : v).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";"));
  const rs = v => v == null || !isFinite(v) ? "-" : "₹" + Math.round(v).toLocaleString("en-IN");
  const mt = v => v == null || !isFinite(v) ? "-" : v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const per = (v, p) => v != null && p > 0 ? v / p : null;
  const rpm = v => v == null || !isFinite(v) ? "-" : "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fyOf = mk => { const y = Math.floor(mk / 12), m = mk % 12; return m >= 3 ? y : y - 1; };
  const fyName = y => `FY ${String(y % 100).padStart(2, "0")}-${String((y + 1) % 100).padStart(2, "0")}`;
  const mkOf = (fy, i) => (i < 9 ? fy : fy + 1) * 12 + (i + 3) % 12;          // i = 0 (Apr) .. 11 (Mar)
  const st = (cls, t) => { const el = $("cvpSt"); el.className = "aovNote" + (cls ? " " + cls : ""); el.textContent = t || ""; };
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

  async function graphList(dir) {
    const token = await getToken(); if (!token) throw new Error("sign in first");
    const r = await fetch(`${dir}:/children?$select=name,lastModifiedDateTime&$top=300`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error("OneDrive " + r.status);
    return ((await r.json()).value || []).filter(f => /\.xls[xm]?$/i.test(f.name));
  }
  async function readWb(dir, name) {
    const token = await getToken();
    const r = await fetch(`${dir}/${encodeURIComponent(name)}:/content`, { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw new Error(`${name} not readable (${r.status})`);
    return XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: "array" });
  }
  // consumption: month -> lines, the newest file first
  async function loadConsumption() {
    const T = window._aovTest; if (!T || !T.parseCons) throw new Error("AOP vs Indent did not load");
    const files = (await graphList(CONS_DIR)).sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)));
    if (!files.length) return {};
    const months = {};
    for (const f of files) {
      let parsed; try { parsed = T.parseCons(await readWb(CONS_DIR, f.name)); } catch (e) { continue; }
      const by = {}; parsed.lines.forEach(l => { if (l.mk != null) (by[l.mk] = by[l.mk] || []).push(l); });
      Object.keys(by).forEach(mk => { if (!months[mk]) months[mk] = { file: f.name, lines: by[mk] }; });
    }
    return months;
  }
  // sections: item code -> kind, from the AOP file of the AOP tile (else the newest AOP file)
  const kindOfTitle = t => /MINI\s*MAX/i.test(t) ? "Minimax" : /\bSRN\b|SERVICE/i.test(t) ? "SRN" : /SPARE/i.test(t) ? "Spares" : "Consumables";
  async function loadKinds() {
    const T = window._aovTest, map = new Map();
    try {
      const isSms = n => /^SMS[\s_-]*AOP/i.test(n || "");          // the SMS AOP workbook (PMS targets) is not the QAD-SMS AOP
      let name = $("aopFile") && $("aopFile").value;
      if (!name || isSms(name)) { const fs = (await graphList(AOP_ROOT)).map(x => x.name).filter(n => !isSms(n)).sort(); name = fs[0]; }
      if (name && T && T.parseAop) T.parseAop(await readWb(AOP_ROOT, name)).sections.forEach(sec => sec.items.forEach(it => { if (it.code && !map.has(it.code.toUpperCase())) map.set(it.code.toUpperCase(), kindOfTitle(sec.title || it.sec || "")); }));
    } catch (e) {}
    return code => map.get(String(code || "").toUpperCase()) || (/^J/i.test(String(code || "")) ? "SRN" : "Consumables");
  }
  // billet production (MT) of a month; finished months kept on this device
  async function prodOf(mk) {
    const now = new Date(), curMk = now.getFullYear() * 12 + now.getMonth();
    if (mk > curMk) return null;
    const key = "cvpProd:" + mk, kept = ls.get(key);
    if (kept && mk < curMk) return kept.mt;
    const token = await getToken(); if (!token) return null;
    const sheet = ($("sheetName") && $("sheetName").value.trim()) || "Prod.";
    let last = "";
    for (let attempt = 0; attempt < 2; attempt++) {     // one month at a time, once more after a pause if OneDrive refuses
      try {
        const t = await getMonthTotals(token, sheet, Math.floor(mk / 12), mk % 12);
        if (!t) { S.why[mk] = "no Reports Excel of the month found"; return kept ? kept.mt : null; }
        const tp = t.totals ? t.totals.totalProd : t.totalProd, v = isFinite(tp) ? Math.round(tp * 100) / 100 : null;   // getMonthTotals -> { days, filePath, totals: {...} }
        if (!(v > 0)) { S.why[mk] = `sheet "${sheet}" has no billet production`; return null; }
        if (mk < curMk) ls.set(key, { mt: v, at: Date.now() });
        delete S.why[mk];
        return v;
      } catch (e) { last = String(e && e.message || e).slice(0, 90); await new Promise(r => setTimeout(r, 1500)); }
    }
    S.why[mk] = last || "not readable";
    return kept ? kept.mt : null;
  }

  async function load() {
    if (S.busy) return; S.busy = true;
    try {
      st("", "Reading consumption files and billet production…");
      const [months, kindOf] = await Promise.all([loadConsumption(), loadKinds()]);
      S.months = months; S.kindOf = kindOf;
      const fys = [...new Set(Object.keys(months).map(mk => fyOf(+mk)))].sort((a, b) => b - a);
      const now = new Date(), curFy = fyOf(now.getFullYear() * 12 + now.getMonth());
      if (!fys.includes(curFy)) fys.unshift(curFy);
      const keep = S.fy != null && fys.includes(S.fy) ? S.fy : (fys.find(f => Object.keys(months).some(mk => fyOf(+mk) === f)) ?? curFy);
      $("cvpFy").innerHTML = fys.map(f => `<option value="${f}"${f === keep ? " selected" : ""}>${fyName(f)}</option>`).join("");
      S.fy = keep;
      await render();
    } catch (e) { st("aovWarn", "⚠️ " + (e.message || e)); }
    finally { S.busy = false; }
  }
  async function fyRows(fy) {
    const rows = [], lastCons = Math.max(-1, ...Object.keys(S.months).map(Number).filter(mk => fyOf(mk) === fy));
    for (let i = 0; i < 12; i++) {
      const mk = mkOf(fy, i), M = S.months[mk];
      const now = new Date(); if (mk > now.getFullYear() * 12 + now.getMonth()) break;
      if (lastCons >= 0 && mk > lastCons) break;          // consumption not updated yet after this month
      const k = {}; KINDS.forEach(x => k[x] = 0);
      let total = null;
      if (M) { total = 0; M.lines.forEach(l => { const v = +l.val || 0; total += v; k[S.kindOf(l.code)] += v; }); }
      rows.push({ mk, label: MON[i] + "-" + String(Math.floor(mk / 12) % 100).padStart(2, "0"), cons: total, kinds: M ? k : null, prod: null, file: M && M.file });
    }
    for (const r of rows) { if (r.cons != null || fy === S.fy) { st("", "Reading billet production: " + r.label + "…"); r.prod = await prodOf(r.mk); } }
    return rows;
  }
  const sum = (rows, f) => rows.reduce((t, r) => { const v = f(r); return v == null ? t : t + v; }, 0);
  async function render() {
    const fy = S.fy, rows = await fyRows(fy);
    const both = rows.filter(r => r.cons != null && r.prod > 0);
    const totC = sum(both, r => r.cons), totP = sum(both, r => r.prod);
    // the year before, for comparison (only when its consumption is here)
    let prevTxt = "";
    if (Object.keys(S.months).some(mk => fyOf(+mk) === fy - 1)) {
      const pr = (await fyRows(fy - 1)).filter(r => r.cons != null && r.prod > 0), pc = sum(pr, r => r.cons), pp = sum(pr, r => r.prod);
      if (pp > 0) prevTxt = `<div><small>${fyName(fy - 1)} (${pr.length} months)</small><b>${rpm(pc / pp)}</b><small>per MT</small></div>`;
    }
    const noCons = rows.filter(r => r.cons == null).map(r => r.label), noProd = rows.filter(r => r.cons != null && !(r.prod > 0)).map(r => r.label);
    st(noCons.length || noProd.length ? "aovWarn" : "", [(rows.length ? "Consumption till " + rows[rows.length - 1].label + ". " : "") + (noCons.length ? "No consumption for: " + noCons.join(", ") + "." : ""), noProd.length ? "No billet production found for: " + rows.filter(r => r.cons != null && !(r.prod > 0)).map(r => r.label + (S.why[r.mk] ? " (" + S.why[r.mk] + ")" : "")).join(", ") + "." : ""].filter(Boolean).join(" "));
    if (both.length && totP > 0) saveTile({ fy, v: totC / totP, till: rows[rows.length - 1].label, n: both.length, c: totC, p: totP, k: Object.fromEntries(KINDS.map(k => [k, sum(both, r => r.kinds[k])])) });
    $("cvpSum").innerHTML = both.length ? `<div class="aovSum cvpSum">
      <div><small>${fyName(fy)} · ${both.length} month(s)</small><b>${rpm(totC / totP)}</b><small>consumption per MT billet</small></div>
      <div><small>Consumption</small><b>${rs(totC)}</b><small>store issue value</small></div>
      <div><small>Billet production</small><b>${mt(totP)} MT</b><small>same months</small></div>${prevTxt}</div>` : "";
    const used = KINDS.filter(k => rows.some(r => r.kinds && r.kinds[k]));
    const td = v => `<td style="text-align:right">${v}</td>`;
    $("cvpTable").innerHTML = rows.length ? `<table class="matrixTable"><thead><tr><th>Month</th><th>Billet MT</th>${used.map(k => `<th>${k} ₹</th>`).join("")}<th>Total ₹</th><th>₹ / MT</th></tr></thead><tbody>` +
      rows.map(r => `<tr><th>${r.label}</th>${td(r.prod > 0 ? mt(r.prod) : "-")}${used.map(k => td(r.kinds ? rs(r.kinds[k]) : "-")).join("")}${td(rs(r.cons))}${td(`<b>${rpm(per(r.cons, r.prod))}</b>`)}</tr>`).join("") +
      (both.length ? `<tr style="font-weight:700"><th>${fyName(fy)}</th>${td(mt(totP))}${used.map(k => td(rs(sum(both, r => r.kinds[k])))).join("")}${td(rs(totC))}${td(rpm(totC / totP))}</tr>` +
        `<tr><th>₹ / MT</th><td></td>${used.map(k => td(rpm(sum(both, r => r.kinds[k]) / totP))).join("")}${td(rpm(totC / totP))}<td></td></tr>` : "") +
      `</tbody></table>` : "";
    drawChart(rows);
  }
  function drawChart(rows) {
    const box = $("cvpChartBox"), ok = rows.some(r => r.prod > 0 || r.cons != null);
    box.classList.toggle("hidden", !ok); if (!ok) return;
    if (S.chart) { try { S.chart.destroy(); } catch (e) {} S.chart = null; }
    const dark = document.body.classList.contains("themed") || document.body.classList.contains("dark");
    const ink = dark ? "#e8edf5" : "#33415c", grid = dark ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.08)";
    S.chart = new Chart($("cvpChart").getContext("2d"), {
      data: { labels: rows.map(r => r.label), datasets: [
        { type: "bar", label: "Billet production (MT)", data: rows.map(r => r.prod > 0 ? r.prod : null), backgroundColor: dark ? "rgba(201,162,39,.6)" : "rgba(31,56,100,.55)", borderRadius: 4, yAxisID: "y", order: 2 },
        { type: "line", label: "Consumption ₹ / MT", data: rows.map(r => per(r.cons, r.prod)), borderColor: "#e8761c", backgroundColor: "#e8761c", tension: .25, pointRadius: 4, spanGaps: true, yAxisID: "y1", order: 1 }] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: ink, boxWidth: 12 } },
          tooltip: { callbacks: { label: c => c.dataset.yAxisID === "y1" ? " ₹/MT " + rpm(c.parsed.y).slice(1) : " " + mt(c.parsed.y) + " MT" } } },
        scales: { x: { ticks: { color: ink }, grid: { display: false } },
          y: { position: "left", title: { display: true, text: "MT", color: ink }, ticks: { color: ink }, grid: { color: grid } },
          y1: { position: "right", title: { display: true, text: "₹ / MT", color: ink }, ticks: { color: ink }, grid: { drawOnChartArea: false } } } }
    });
  }

  /* ---------- the tile shows the latest FY's ₹ / MT (kept on this device, worked out again every 6 hours) ---------- */
  const K_TILE = "cvpTile";
  function saveTile(x) {
    const old = ls.get(K_TILE);
    if (old && old.fy > x.fy) return;                       // a past FY opened in the list does not replace the latest one
    ls.set(K_TILE, Object.assign({ at: Date.now() }, x)); showTile();
  }
  function showTile() {
    const T = ls.get(K_TILE);
    document.querySelectorAll('.navItem[data-subaop="cvp"]').forEach(b => {
      const ic = b.querySelector(".navIcon"); if (!ic) return;
      b.classList.add("cvpTile");
      if (!T || !isFinite(T.v)) { ic.innerHTML = '<span class="cvpE">📈</span><small class="cvpU">₹ / MT</small>'; return; }
      ic.innerHTML = `<span class="cvpE">📈</span><b class="cvpV">₹${T.v.toFixed(2)}</b><small class="cvpU">per MT · ${fyName(T.fy).replace("FY ", "FY")}</small>`;
      b.title = `Consumption ₹${T.v.toFixed(2)} per MT billet - ${fyName(T.fy)}, ${T.n} month(s) till ${T.till}`;
    });
  }
  async function refreshTile(force) {
    const T = ls.get(K_TILE);
    if (!force && T && Date.now() - (T.at || 0) < 6 * 3600000) return;
    if (S.busy || typeof account === "undefined" || !account) return;
    try { await load(); } catch (e) {}
  }
  $("cvpFy").addEventListener("change", async () => { S.fy = +$("cvpFy").value; if (S.months) { st("", "Reading billet production…"); await render(); } });
  $("cvpReload").addEventListener("click", load);
  document.querySelectorAll('[data-subaop="cvp"]').forEach(b => b.addEventListener("click", () => { if (!S.months) load(); }));
  showTile(); setTimeout(showTile, 1500);                    // after the menu icons are set up
  if (typeof mzAfterLoad === "function") mzAfterLoad(() => setTimeout(() => refreshTile(false), 25000));
  window._cvp = { load, render, fyRows, S, kindOfTitle, showTile, refreshTile };
})();
