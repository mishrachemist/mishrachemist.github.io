/* ===================== ERP STOCK (Stock → 🏭 ERP Stock, 04-Dec-2026) =====================
   The ERP's "Stock Sheet Engine (Matrix)" report (menu 03.03.09.11) for a From - To period, fetched by the Moltrix
   Android app: it logs in to the ERP behind Moltrix, chooses Period Type "Custom Date", fills From / To, presses Show
   and reads the ERP's own reply (column names + rows). Nothing is saved in the ERP.
   The phone keeps the last result (MoltrixApp.erpStock) and copies it to OneDrive (approot:/erp_stock.json), so the
   website shows the last fetch too. Every column the ERP sends is shown (columns that are empty in every row and the
   ERP's internal row numbers are left out). ===== */
(function erpStock() {
  const $ = id => document.getElementById(id);
  if (!$("esTable")) return;
  const FILE_URL = "https://graph.microsoft.com/v1.0/me/drive/special/approot:/erp_stock.json:/content";
  const LS_PUSHED = "erpStockPushedAt";
  const HIDE = /^(ws_seqid|rowid_seq|group_seq_no|iud_seqid|rowid|row_?id|seq_?id|rn|rnum|row_?num)$/i;
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const app = () => !!(window.MoltrixApp && typeof MoltrixApp.erpStock === "function");
  const oldApp = () => !!window.MoltrixApp && !app();
  const isoToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const dmy = iso => iso ? iso.split("-").reverse().join("-") : "";
  const when = t => { const d = new Date(t); return d.toLocaleDateString("en-GB").replace(/\//g, "-") + " " + d.toTimeString().slice(0, 5); };
  let shown = null, busy = false, poll = 0, webAt = 0;

  // ---- dates: this month so far by default, the last choice is kept ----
  try { const f = JSON.parse(localStorage.getItem("erpStockForm") || "{}"); if (f.from) $("esFrom").value = f.from; if (f.to) $("esTo").value = f.to; } catch (e) {}
  if (!$("esFrom").value) $("esFrom").value = isoToday().slice(0, 8) + "01";
  if (!$("esTo").value) $("esTo").value = isoToday();
  const keepForm = () => { try { localStorage.setItem("erpStockForm", JSON.stringify({ from: $("esFrom").value, to: $("esTo").value })); } catch (e) {} };
  ["esFrom", "esTo"].forEach(id => $(id).addEventListener("change", keepForm));

  // ---- the result as a table ----
  function shape(d) {
    let cols = (d && d.cols) || [], rows = (d && d.rows) || [];
    if (!cols.length && d && d.gridCols && d.gridCols.length) { cols = d.gridCols; rows = d.gridRows || []; }
    rows = rows.map(r => Array.isArray(r) ? r : cols.map(c => r && r[c]));
    const keep = cols.map((c, i) => !HIDE.test(String(c).trim()) && rows.some(r => r[i] !== null && r[i] !== undefined && String(r[i]).trim() !== ""));
    const idx = cols.map((c, i) => i).filter(i => keep[i]);
    const num = idx.map(i => rows.length > 0 && rows.every(r => { const v = r[i]; return v === null || v === undefined || String(v).trim() === "" || isFinite(+String(v).replace(/,/g, "")); }));
    const label = c => String(c).replace(/_/g, " ").trim().toLowerCase().replace(/\b[a-z]/g, m => m.toUpperCase()).replace(/\bQty\b/g, "Qty").replace(/\bUm\b/g, "UM");
    return { head: idx.map(i => label(cols[i])), num, rows: rows.map(r => idx.map(i => r[i])) };
  }
  const fmt = (v, isNum) => {
    if (v === null || v === undefined || String(v).trim() === "") return "";
    if (!isNum) return String(v);
    const x = +String(v).replace(/,/g, "");
    return x.toLocaleString("en-IN", { maximumFractionDigits: 3 });
  };
  function render() {
    const d = shown && shown.data, t = $("esTable");
    $("esWrap").classList.toggle("hidden", !d);
    $("esPdf").disabled = !d || !shape(d).rows.length;
    if (!d) { t.innerHTML = ""; $("esMeta").textContent = ""; return; }
    const S = shape(d), q = ($("esFind").value || "").trim().toLowerCase();
    $("esMeta").textContent = `${dmy(d.from)} to ${dmy(d.to)} · ${S.rows.length} row(s) · fetched ${when(d.at)}`;
    if (!S.rows.length) { t.innerHTML = `<tr><td style="text-align:center;padding:14px;">No stock rows from the ERP for this period.</td></tr>`; return; }
    const rows = q ? S.rows.filter(r => r.some(v => String(v == null ? "" : v).toLowerCase().includes(q))) : S.rows;
    t.innerHTML = `<tr><th>#</th>${S.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr>` +
      rows.map((r, k) => `<tr><td>${k + 1}</td>${r.map((v, i) => `<td${S.num[i] ? ' class="esNum"' : ""}>${esc(fmt(v, S.num[i]))}</td>`).join("")}</tr>`).join("");
  }
  $("esFind").addEventListener("input", render);

  // ---- where the result comes from: the phone app, else the copy on OneDrive ----
  function readApp() {
    try { return JSON.parse(MoltrixApp.erpStock() || "{}") || {}; } catch (e) { return {}; }
  }
  function status(t, err) { const s = $("esStatus"); s.textContent = t || ""; s.classList.toggle("esErr", !!err); s.classList.toggle("hidden", !t); }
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
    } catch (e) { if (window.mzErr) mzErr("ERP Stock → website", String(e && e.message || e)); }
  }
  async function loadWeb(force) {
    if (!force && webAt && Date.now() - webAt < 60000) return;
    status("Loading the last ERP stock…");
    try {
      const r = await fetch(FILE_URL, { headers: { Authorization: "Bearer " + await token() }, cache: "no-store" });
      webAt = Date.now();
      if (r.status === 404) { shown = null; status("📱 No ERP stock fetched on the phone yet."); render(); return; }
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
    let dis = 0; try { dis = +localStorage.getItem("erpStockDismissAt") || 0; } catch (e) {}
    const gone = (err || stale) && (o.statusAt || 0) <= dis;
    status(!st || !recent || gone ? "" : stale ? "✗ The ERP part stopped before finishing - press Fetch again." : busy ? "⏳ " + st : st, err || stale);
    $("esFetch").disabled = busy;
    const inside = typeof MoltrixApp.erpStockShow === "function";
    $("esErpRow").classList.toggle("hidden", !inside || !(busy || (err || stale) && !gone));
    $("esStop").classList.toggle("hidden", !busy);
    clearTimeout(poll);
    if (busy && !$("substock-erp").classList.contains("hidden")) poll = setTimeout(refresh, 2000);
  }

  // ---- Fetch: the Moltrix ERP part of the app does it ----
  $("esFetch").addEventListener("click", async () => {
    const from = $("esFrom").value, to = $("esTo").value;
    if (!from || !to) { alert("Choose both dates."); return; }
    if (from > to) { alert("From date is after To date."); return; }
    if (to > isoToday()) { alert("To date is in the future."); return; }
    keepForm();
    if (oldApp()) { alert("Update the Moltrix app first (ERP Stock needs the new version)."); return; }
    if (!app()) { alert("ERP Stock is fetched by the Moltrix Android app. Open Moltrix on the phone and press Fetch there."); return; }
    if (typeof erpAppOpen !== "function") { alert("ERP part not loaded yet - try again in a moment."); return; }
    status("⏳ Starting the ERP…");
    $("esFetch").disabled = true;
    // 04-Dec-2026: inside Moltrix (an ERP page behind this one) when the app can; else the separate ERP screen,
    // which also asks for the ERP login / address the first time
    let r = "old";
    try { if (typeof MoltrixApp.erpStockStart === "function") r = MoltrixApp.erpStockStart(JSON.stringify({ mode: "stock", from, to })); } catch (e) {}
    if (r === "busy") { refresh(); return; }
    if (r !== "ok") await erpAppOpen({ mode: "stock", from, to }, null);
    clearTimeout(poll); poll = setTimeout(refresh, 2000);
  });
  $("esReload").addEventListener("click", () => app() ? refresh() : loadWeb(true));
  $("esShow").addEventListener("click", () => { try { MoltrixApp.erpStockShow(true); } catch (e) {} });
  $("esStop").addEventListener("click", () => { try { MoltrixApp.erpStockStop(); } catch (e) {} setTimeout(refresh, 600); });
  window.mzErpStockChanged = () => refresh();
  const rb = document.getElementById("refreshCornerBtn");
  if (rb) rb.addEventListener("click", () => {   // capture: before the page is opened again by the refresh
    if ($("substock-erp").classList.contains("hidden")) return;
    try { localStorage.setItem("erpStockDismissAt", String(Date.now())); } catch (e) {}
    webAt = 0;
    setTimeout(() => app() ? refresh() : loadWeb(true), 300);
  }, true);

  // ---- PDF ----
  $("esPdf").addEventListener("click", () => {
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
    doc.text(`ERP STOCK - ${dmy(d.from)} TO ${dmy(d.to)}`, pw / 2, 74, { align: "center" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text(`From the ERP Stock Sheet Engine (Matrix) · fetched ${when(d.at)} · ${S.rows.length} row(s)`, M, 92);
    const fs = S.head.length > 12 ? 6.5 : S.head.length > 8 ? 7.5 : 8.5;
    const cs = {}; S.num.forEach((n, i) => { if (n) cs[i + 1] = { halign: "right" }; });
    doc.autoTable({ startY: 98, theme: "grid", margin: { left: M, right: M },
      head: [["#"].concat(S.head)], body: S.rows.map((r, k) => [k + 1].concat(r.map((v, i) => fmt(v, S.num[i])))),
      headStyles: { fillColor: [221, 235, 247], textColor: 20, fontStyle: "bold" },
      styles: { fontSize: fs, cellPadding: 3, lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20, overflow: "linebreak" },
      columnStyles: cs });
    showPdfPreview(doc, `ERP Stock ${dmy(d.from)} to ${dmy(d.to)}.pdf`, "ERP Stock");
  });

  // ---- start: when the tile opens, and when the app comes back to the front ----
  document.querySelector('[data-substock="erp"]').addEventListener("click", () => {
    $("esFetchRow").classList.toggle("hidden", !window.MoltrixApp);
    setTimeout(refresh, 50);
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !$("substock-erp").classList.contains("hidden")) refresh(); });
  window.mzErpStock = { refresh, _shape: shape, _set: d => { shown = { data: d }; render(); } };
})();
