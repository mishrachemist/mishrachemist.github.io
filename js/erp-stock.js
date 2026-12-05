/* ===================== ERP REPORTS (ERP → 🏭 ERP Stock, 04-Dec-2026 · ERP → 🔁 M2M Report, 05-Dec-2026) =====================
   Read-only ERP reports for a From - To period, fetched by the Moltrix Android app: it logs in to the ERP behind
   Moltrix, opens the report screen, makes it ready, fills From / To, runs it and reads the ERP's own reply (column
   names + rows). Nothing is saved in the ERP.
   - ERP Stock: "Stock Sheet Engine (Matrix)" (03.03.09.11) - Period Type "Custom Date", Show.
   - M2M Report: "Material to Material Transfer Engine" (03.03.04.62) - saved report S0024 (its columns), Process Data.
   The phone keeps the last result of each (MoltrixApp.erpReport(mode)) and copies it to OneDrive (approot:/erp_*.json),
   so the website shows the last fetch too. Every column the ERP sends is shown (columns that are empty in every row
   and the ERP's internal row numbers are left out). ===== */
function mzErpReport(C) {
  const $ = id => document.getElementById(C.pre + id);
  if (!$("Table")) return null;
  const FILE_URL = `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${C.file}:/content`;
  const LS_PUSHED = C.key + "PushedAt";
  const HIDE = /^(ws_seqid|rowid_seq|group_seq_no|group_seq_(parent|child)_fkey|iud_seqid|rowid|row_?id|seq_?id|rn|rnum|row_?num|\d+)$/i;
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const app = () => !!(window.MoltrixApp && typeof MoltrixApp[C.mode === "stock" ? "erpStock" : "erpReport"] === "function");
  const oldApp = () => !!window.MoltrixApp && !app();
  const isoToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const dmy = iso => iso ? iso.split("-").reverse().join("-") : "";
  const when = t => { const d = new Date(t); return d.toLocaleDateString("en-GB").replace(/\//g, "-") + " " + d.toTimeString().slice(0, 5); };
  const panel = () => document.getElementById("suberp-" + C.sub);
  let shown = null, busy = false, poll = 0, webAt = 0;

  // ---- dates: this month so far by default, the last choice is kept ----
  try { const f = JSON.parse(localStorage.getItem(C.key + "Form") || "{}"); if (f.from) $("From").value = f.from; if (f.to) $("To").value = f.to; } catch (e) {}
  if (!$("From").value) $("From").value = isoToday().slice(0, 8) + "01";
  if (!$("To").value) $("To").value = isoToday();
  const keepForm = () => { try { localStorage.setItem(C.key + "Form", JSON.stringify({ from: $("From").value, to: $("To").value })); } catch (e) {} };
  ["From", "To"].forEach(id => $(id).addEventListener("change", keepForm));

  // ---- the result as a table ----
  function shape(d) {
    let cols = (d && d.cols) || [], rows = (d && d.rows) || [];
    if (!cols.length && d && d.gridCols && d.gridCols.length) { cols = d.gridCols; rows = d.gridRows || []; }
    rows = rows.map(r => Array.isArray(r) ? r : cols.map(c => r && r[c]));
    if (C.derive) ({ cols, rows } = C.derive(cols, rows));
    const keep = cols.map((c, i) => !HIDE.test(String(c).trim()) && rows.some(r => r[i] !== null && r[i] !== undefined && String(r[i]).trim() !== ""));
    const idx = cols.map((c, i) => i).filter(i => keep[i]);
    const num = idx.map(i => rows.length > 0 && rows.every(r => { const v = r[i]; return v === null || v === undefined || String(v).trim() === "" || isFinite(+String(v).replace(/,/g, "")); }));
    const label = c => (C.labels && C.labels[String(c).toUpperCase()]) ||
      String(c).replace(/_/g, " ").trim().toLowerCase().replace(/\b[a-z]/g, m => m.toUpperCase()).replace(/\bUm\b/g, "UM");
    return { head: idx.map(i => label(cols[i])), num, rows: rows.map(r => idx.map(i => r[i])) };
  }
  const fmt = (v, isNum) => {
    if (v === null || v === undefined || String(v).trim() === "") return "";
    if (!isNum) return String(v);
    return (+String(v).replace(/,/g, "")).toLocaleString("en-IN", { minimumFractionDigits: C.dec || 0, maximumFractionDigits: 3 });
  };
  // the Total row (M2M: the quantities add up; not for stock, where items of different units would be added)
  const totals = (S, rows) => S.num.map((n, i) => n ? rows.reduce((a, r) => a + (+String(r[i] == null ? "" : r[i]).replace(/,/g, "") || 0), 0) : null);
  const totRow = (S, rows) => { const T = totals(S, rows), f = S.num.findIndex(n => n); return T.map((v, i) => i === f - 1 ? "Total" : v === null ? "" : fmt(v, true)); };
  function render() {
    const d = shown && shown.data, t = $("Table");
    $("Wrap").classList.toggle("hidden", !d);
    $("Pdf").disabled = !d || !shape(d).rows.length;
    if (!d) { t.innerHTML = ""; $("Meta").textContent = ""; return; }
    const S = shape(d), q = ($("Find").value || "").trim().toLowerCase();
    $("Meta").textContent = `${dmy(d.from)} to ${dmy(d.to)} · ${S.rows.length} row(s) · fetched ${when(d.at)}`;
    if (!S.rows.length) { t.innerHTML = `<tr><td style="text-align:center;padding:14px;">${esc(C.empty)}</td></tr>`; return; }
    const rows = q ? S.rows.filter(r => r.some(v => String(v == null ? "" : v).toLowerCase().includes(q))) : S.rows;
    const LIM = 1000, shownRows = rows.slice(0, LIM);
    const cell = (v, i) => `<td${S.num[i] ? ' class="esNum"' : ""}>${esc(v)}</td>`;
    t.innerHTML = `<tr><th>#</th>${S.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr>` +
      shownRows.map((r, k) => `<tr><td>${k + 1}</td>${r.map((v, i) => cell(fmt(v, S.num[i]), i)).join("")}</tr>`).join("") +
      (rows.length > LIM ? `<tr><td colspan="${S.head.length + 1}" style="text-align:center;font-weight:700;">${LIM} of ${rows.length} rows shown - search to narrow (the PDF has all)</td></tr>` : "") +
      (C.totals && S.num.some(n => n) ? `<tr class="esTot"><td></td>${totRow(S, rows).map(cell).join("")}</tr>` : "");
  }
  $("Find").addEventListener("input", render);

  // ---- where the result comes from: the phone app, else the copy on OneDrive ----
  function readApp() {
    try { return JSON.parse((C.mode === "stock" ? MoltrixApp.erpStock() : MoltrixApp.erpReport(C.mode)) || "{}") || {}; } catch (e) { return {}; }
  }
  function status(t, err) { const s = $("Status"); s.textContent = t || ""; s.classList.toggle("esErr", !!err); s.classList.toggle("hidden", !t); }
  async function token() {
    if (typeof msalInstance === "undefined" || !msalInstance) throw new Error("not signed in");
    if (typeof msalReady !== "undefined") { try { await msalReady; } catch (e) {} }
    const a = (typeof account !== "undefined" && account) || msalInstance.getAllAccounts()[0];
    if (!a) throw new Error("not signed in");
    return (await msalInstance.acquireTokenSilent({ scopes: typeof graphScopes !== "undefined" ? graphScopes : ["Files.ReadWrite", "User.Read"], account: a })).accessToken;
  }
  async function pushWeb(d) {   // the phone's result → OneDrive, for the website
    let pushed = 0; try { pushed = +localStorage.getItem(LS_PUSHED) || 0; } catch (e) {}
    if (!d || !d.at || d.at <= pushed) return;
    try {
      const r = await fetch(FILE_URL, { method: "PUT", headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json" }, body: JSON.stringify(d) });
      if (r.ok) try { localStorage.setItem(LS_PUSHED, String(d.at)); } catch (e) {}
    } catch (e) { if (window.mzErr) mzErr(C.title + " → website", String(e && e.message || e)); }
  }
  async function loadWeb(force) {
    if (!force && webAt && Date.now() - webAt < 60000) return;
    status("Loading the last " + C.title + "…");
    try {
      const r = await fetch(FILE_URL, { headers: { Authorization: "Bearer " + await token() }, cache: "no-store" });
      webAt = Date.now();
      if (r.status === 404) { shown = null; status("📱 No " + C.title + " fetched on the phone yet."); render(); return; }
      if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
      shown = { data: await r.json() }; status(""); render();
    } catch (e) { status("⚠️ " + String(e && e.message || e), true); }
  }
  function refresh() {
    if (!app()) { if (!window.MoltrixApp) loadWeb(false); return; }
    const o = readApp();
    if (o.data && (!shown || !shown.data || o.data.at !== shown.data.at)) { shown = { data: o.data }; render(); pushWeb(o.data); }
    // the ERP part writes its progress every 1-3 s while it works: older than 90 s = it stopped (screen closed, phone
    // killed it) without saying so - not "busy" any more
    const st = o.status || "", age = Date.now() - (o.statusAt || 0), recent = age < 10 * 60000, err = /^✗/.test(st);
    const stale = !!st && !err && age > 90000;
    busy = !!st && !err && !stale;
    // 🔄 (top of the screen) clears an old ✗ / stopped message - the tile is then ready for a new Fetch
    let dis = 0; try { dis = +localStorage.getItem(C.key + "DismissAt") || 0; } catch (e) {}
    const gone = (err || stale) && (o.statusAt || 0) <= dis;
    status(!st || !recent || gone ? "" : stale ? "✗ The ERP part stopped before finishing - press Fetch again." : busy ? "⏳ " + st : st, err || stale);
    $("Fetch").disabled = busy;
    const inside = typeof MoltrixApp.erpStockShow === "function";
    $("ErpRow").classList.toggle("hidden", !inside || !(busy || (err || stale) && !gone));
    $("Stop").classList.toggle("hidden", !busy);
    clearTimeout(poll);
    if (busy && !panel().classList.contains("hidden")) poll = setTimeout(refresh, 2000);
  }

  // ---- Fetch: the Moltrix ERP part of the app does it ----
  $("Fetch").addEventListener("click", async () => {
    const from = $("From").value, to = $("To").value;
    if (!from || !to) { alert("Choose both dates."); return; }
    if (from > to) { alert("From date is after To date."); return; }
    if (to > isoToday()) { alert("To date is in the future."); return; }
    keepForm();
    if (oldApp()) { alert("Update the Moltrix app first (" + C.title + " needs the new version)."); return; }
    if (!app()) { alert(C.title + " is fetched by the Moltrix Android app. Open Moltrix on the phone and press Fetch there."); return; }
    if (typeof erpAppOpen !== "function") { alert("ERP part not loaded yet - try again in a moment."); return; }
    status("⏳ Starting the ERP…");
    $("Fetch").disabled = true;
    // inside Moltrix (an ERP page behind this one) when the app can; else the separate ERP screen, which also asks
    // for the ERP login / address the first time
    let r = "old";
    try { if (typeof MoltrixApp.erpStockStart === "function") r = MoltrixApp.erpStockStart(JSON.stringify({ mode: C.mode, from, to })); } catch (e) {}
    if (r === "busy") { alert("Another ERP report is being fetched - wait for it to finish."); refresh(); return; }
    if (r !== "ok") await erpAppOpen({ mode: C.mode, from, to }, null);
    clearTimeout(poll); poll = setTimeout(refresh, 2000);
  });
  $("Reload").addEventListener("click", () => app() ? refresh() : loadWeb(true));
  $("Show").addEventListener("click", () => { try { MoltrixApp.erpStockShow(true); } catch (e) {} });
  $("Stop").addEventListener("click", () => { try { MoltrixApp.erpStockStop(); } catch (e) {} setTimeout(refresh, 600); });
  const rb = document.getElementById("refreshCornerBtn");
  if (rb) rb.addEventListener("click", () => {   // capture: before the page is opened again by the refresh
    if (panel().classList.contains("hidden")) return;
    try { localStorage.setItem(C.key + "DismissAt", String(Date.now())); } catch (e) {}
    webAt = 0;
    setTimeout(() => app() ? refresh() : loadWeb(true), 300);
  }, true);

  // ---- PDF ----
  $("Pdf").addEventListener("click", () => {
    const d = shown && shown.data; if (!d) return;
    const S = shape(d); if (!S.rows.length) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4", orientation: S.head.length > 6 ? "landscape" : "portrait" });
    const pw = doc.internal.pageSize.getWidth(), M = 30;
    doc.setDrawColor(60); doc.setLineWidth(0.6); doc.rect(M, 22, pw - 2 * M, 38);
    try { coDrawLogo(doc, M + 6, 26, 130, 30); } catch (e) {}
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(20, 20, 20);
    try { if (COMPANY.name) coFitText(doc, COMPANY.name, pw / 2 + 50, 46, pw - 2 * M - 160, "center"); } catch (e) {}
    doc.rect(M, 60, pw - 2 * M, 20); doc.setFontSize(11.5);
    doc.text(`${C.title.toUpperCase()} - ${dmy(d.from)} TO ${dmy(d.to)}`, pw / 2, 74, { align: "center" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text(`From the ERP ${C.screen} · fetched ${when(d.at)} · ${S.rows.length} row(s)`, M, 92);
    const fs = S.head.length > 12 ? 6.5 : S.head.length > 8 ? 7.5 : 8.5;
    const cs = {}; S.num.forEach((n, i) => { if (n) cs[i + 1] = { halign: "right" }; });
    doc.autoTable({ startY: 98, theme: "grid", margin: { left: M, right: M },
      head: [["#"].concat(S.head)], body: S.rows.map((r, k) => [k + 1].concat(r.map((v, i) => fmt(v, S.num[i])))),
      foot: C.totals && S.num.some(n => n) ? [[""].concat(totRow(S, S.rows))] : undefined, showFoot: "lastPage",
      headStyles: { fillColor: [221, 235, 247], textColor: 20, fontStyle: "bold" },
      footStyles: { fillColor: [235, 235, 235], textColor: 20, fontStyle: "bold" },
      styles: { fontSize: fs, cellPadding: 3, lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20, overflow: "linebreak" },
      columnStyles: cs });
    showPdfPreview(doc, `${C.title} ${dmy(d.from)} to ${dmy(d.to)}.pdf`, C.title);
  });

  // ---- start: when the tile opens, and when the app comes back to the front ----
  document.querySelector(`[data-suberp="${C.sub}"]`).addEventListener("click", () => {
    $("FetchRow").classList.toggle("hidden", !window.MoltrixApp);
    setTimeout(refresh, 50);
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !panel().classList.contains("hidden")) refresh(); });
  return { refresh, _shape: shape, _set: d => { shown = { data: d }; render(); } };
}
window.mzErpStock = mzErpReport({ mode: "stock", pre: "es", sub: "stock", file: "erp_stock.json", key: "erpStock", title: "ERP Stock",
  screen: "Stock Sheet Engine (Matrix)", empty: "No stock rows from the ERP for this period.", totals: false });
window.mzErpM2m = mzErpReport({ mode: "m2mrep", pre: "mm", sub: "m2mrep", file: "erp_m2m.json", key: "erpM2m", title: "M2M Report",
  screen: "Material to Material Transfer Engine", empty: "No material to material transfers in the ERP for this period.", totals: true, dec: 3,
  // 05-Dec-2026 (owner): one Accepted and one Issued column (the ERP's main unit, UM - the AUM pair is left out) and
  // Net Qty = Issued - Accepted
  derive: (cols, rows) => {
    const U = cols.map(c => String(c).toUpperCase()), a = U.indexOf("QTYRECD"), i = U.indexOf("QTYISSUED");
    if (a < 0 || i < 0) return { cols, rows };
    const drop = ["AQTYRECD", "AQTYISSUED"].map(k => U.indexOf(k)).filter(k => k >= 0);
    const n = v => +String(v == null ? "" : v).replace(/,/g, "") || 0;
    const keep = cols.map((c, k) => k).filter(k => drop.indexOf(k) < 0);
    return { cols: keep.map(k => cols[k]).concat("NET_QTY"),
      rows: rows.map(r => keep.map(k => r[k]).concat(Math.round((n(r[i]) - n(r[a])) * 1000) / 1000)) };
  },
  labels: { DIV_NAME: "Division Name", ITEM_GROUP: "Item Group", ITEM_NAME: "Item Name", QTYRECD: "Accepted Qty", QTYISSUED: "Issued Qty", NET_QTY: "Net Qty (Issued − Accepted)" } });
// 05-Dec-2026: more ERP "Engine" reports
window.mzErpMore = {
  prodeng: mzErpReport({ mode: "prodeng", pre: "pe", sub: "prodeng", file: "erp_prodeng.json", key: "erpProdeng", title: "ERP Production",
    screen: "Production Engine (saved report S0026)", empty: "No production in the ERP for this period.", totals: true, dec: 3,
    labels: { SERIES: "Series", DIV_NAME: "Division", VRDATE: "Date", ITEM_CODE: "Item Code", PLANT_NAME: "Plant", ITEM_NAME: "Item", ITEM_NATURE: "Nature",
      ITEM_GROUP: "Group", BATCHNO: "Heat No", QTYRECD: "Production (MT)", AQTYRECD: "Pieces", QTYISSUED: "Issued (MT)", AQTYISSUED: "Issued Pieces" } }),
  rmcons: mzErpReport({ mode: "rmcons", pre: "rc", sub: "rmcons", file: "erp_rmcons.json", key: "erpRmcons", title: "RM Consumption",
    screen: "Production Engine (saved report S0020)", empty: "No raw material consumption in the ERP for this period.", totals: true, dec: 3,
    labels: { SERIES: "Series", ITEM_NATURE: "Nature", ITEM_NAME: "Item", VRDATE: "Date", QTYISSUED: "Consumed Qty (UM)", AQTYISSUED: "Consumed Qty (AUM)" } }),
  grn: mzErpReport({ mode: "grn", pre: "gr", sub: "grn", file: "erp_grn.json", key: "erpGrn", title: "GRN",
    screen: "GRN Engine", empty: "No GRN in the ERP for this period.", totals: true, dec: 3,
    labels: { VRDATE: "Date", VRNO: "GRN No", VENDOR_NAME: "Party", ITEM_NAME: "Item", TRUCKNO: "Vehicle", CHALLANNO: "Challan No",
      PARTYQTY: "Party Qty", QTYRECD: "Accepted Qty", QTY2: "Rejected Qty", QTY1: "Shortage Qty", WBG_NETWT: "WB Net Wt" } }),
  issue: mzErpReport({ mode: "issue", pre: "si", sub: "issue", file: "erp_issue.json", key: "erpIssue", title: "Store Issue",
    screen: "Store Issue Engine", empty: "No store issue in the ERP for this period.", totals: false,
    labels: { VRDATE: "Date", VRNO: "Issue No", DEPT_NAME: "Department", COST_NAME: "Cost Centre", ITEM_NAME: "Item", REQ_QTY: "Requisition Qty", QTYISSUED: "Issued Qty" } })
};
window.mzErpStockChanged = () => { [window.mzErpStock, window.mzErpM2m].concat(Object.values(window.mzErpMore)).forEach(r => { try { if (r) r.refresh(); } catch (e) {} }); };
