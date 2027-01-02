/* ===================== AOP → 🚨 Budget Alerts & Indent List (10-Dec-2026) ===================== */
// Reads the Next FY AOP (WIP) file (OneDrive → AOP → WIP) - the same file and columns the WIP tile shows:
//   Budgeted Consumption Qty (this FY), Total Consumed Qty Till <cut-off> (A), expected use from the cut-off to 31-Mar (B),
//   Expected Opening Qty (stock at the cut-off), Pending Indent Qty.
// 1. Alerts: items that used 100 % or more of this FY's budget qty, 80-100 %, and items that will cross it by March (A+B).
//    A 🔔 notification (and a phone notification) comes once when an item first crosses 80 % and again at 100 %.
//    Checked at start (owner, at most every 6 hours, the file is read only when it has changed) and right after the
//    app updates the WIP file.
// 2. Requisition / Indent list till March, the same rules as the list of 09-Dec-2026:
//    - Consumables / Spares: requisition = the expected use covered by the stock, then by the pending indents;
//      indent = expected use - stock - pending indent (not below 0).
//    - Central Store Minimax: the whole expected use by store requisition (Central Stores keeps these items).
//    - SRN (services) and items without an item code are not in this list.
(function aopAlertModule() {
  const $ = id => document.getElementById(id);
  if (!$("subaop-alert") || typeof AOP_ROOT === "undefined") return;
  const WIP_DIR = AOP_ROOT + "/WIP", WARN = 80, OVER = 100, EVERY = 6 * 3600000;
  const K_FILE = "aopAlertFile", K_AT = "aopAlertAt", K_TAG = "aopAlertTag:", K_DONE = "aopAlertDone:";
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const S = { name: "", data: null, tab: "alert" };
  const esc = v => (typeof _escH === "function" ? _escH(v) : String(v == null ? "" : v).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";"));
  const q = v => { if (v === null || v === undefined || isNaN(v)) return "-"; const r = Math.round(v * 1000) / 1000; return r.toLocaleString("en-IN", { maximumFractionDigits: 3 }); };
  const isOwner = () => { try { return typeof account !== "undefined" && !!account && accountRole(account) === "owner"; } catch (e) { return false; } };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

  /* ---------- OneDrive ---------- */
  async function listWip() {
    const token = await getToken(); if (!token) return null;
    const r = await fetch(`${WIP_DIR}:/children?$select=name,eTag,lastModifiedDateTime&$top=200`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error("WIP folder not readable (" + r.status + ")");
    return ((await r.json()).value || []).filter(f => /\.xlsx$/i.test(f.name)).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  }
  // the file chosen here before, else the first one (the one the Next FY AOP (WIP) tile opens first)
  const pick = files => files.find(f => f.name === ls.get(K_FILE)) || files[0] || null;
  async function readWip(name) {
    const token = await getToken(); if (!token) throw new Error("not signed in");
    const r = await fetch(`${WIP_DIR}/${encodeURIComponent(name)}:/content`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (!r.ok) throw new Error(`${name} not readable (${r.status})`);
    return parse(XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: "array" }), name);
  }

  /* ---------- the WIP file: sections, items, cut-off date ---------- */
  const DATE_RE = /Till\s+(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3})[A-Za-z]*[-\s]+(\d{4})/i;
  const dateOf = h => { const u = /^Consumption Upto\s+([A-Za-z]{3})[a-z]*-(\d{4})/i.exec(h || ""), ui = u ? MON.findIndex(x => x.toLowerCase() === u[1].toLowerCase()) : -1;
    if (ui >= 0) { const d = new Date(+u[2], ui + 1, 0).getDate(); return { d, mo: ui, y: +u[2], label: `${d}-${MON[ui]}-${u[2]}` }; }   // the final format: a month only
    const m = DATE_RE.exec(h || ""); if (!m) return null; const mo = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()); return mo < 0 ? null : { d: +m[1], mo, y: +m[3], label: `${m[1].padStart(2, "0")}-${MON[mo]}-${m[3]}` }; };
  function parse(wb, name) {
    const ws = wb.Sheets[wb.SheetNames[0]]; if (!ws || !ws["!ref"]) throw new Error(name + ": empty sheet");
    const rg = XLSX.utils.decode_range(ws["!ref"]), cell = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
    const tx = c => (c && c.v != null) ? String(c.v).replace(/ /g, " ").replace(/\s+/g, " ").trim() : "";
    const nv = c => { if (!c || c.v == null) return 0; if (typeof c.v === "number") return isFinite(c.v) ? c.v : 0; const s = String(c.v).replace(/,/g, "").trim(); return s !== "" && isFinite(+s) ? +s : 0; };
    const items = []; let till = null, indBy = null, dept = "";
    for (let r = 1; r <= rg.e.r; r++) {
      const title = tx(cell(r - 1, 0)) || (r > 1 ? tx(cell(r - 2, 0)) : ""), m = {};      // (final format: a sum row between title and headings)
      if (!/^s(r)?\.?\s*no/i.test(tx(cell(r, 0))) || !title) continue;
      for (let c = 0; c <= Math.min(rg.e.c, 40); c++) {
        const h = tx(cell(r, c)); if (!h) continue;
        const k = /^Item Code/i.test(h) ? "code" : /^(Material Description|Item Name$)/i.test(h) ? "name" : /^(UoM|UM)$/i.test(h) ? "um"
          : /^(Budgeted Consumption Qty|Annual Consumption Budget Qty FY \d\d-\d\d$)/i.test(h) ? "bud" : /^(Total Consumed Qty Till|Consumption Upto)/i.test(h) ? "used"
          : /^(Assumption\s*Total Expected Consumed Qty|To be consume upto)/i.test(h) ? "est" : /^Total Expected Opening/i.test(h) ? ""
          : /Expected Opening Qty Till/i.test(h) ? "stock" : /^Pending Indent Qty/i.test(h) ? "pend" : /^To Be indent Qty/i.test(h) ? "ind" : "";
        if (k && m[k] === undefined) { m[k] = c; if (k === "used" && !till) till = dateOf(h); if (k === "ind" && !indBy) indBy = dateOf(h); }
      }
      if (m.name === undefined || m.used === undefined) continue;
      if (!dept) { const d = /^(\S+-\S+)\s/.exec(title); if (d) dept = d[1]; }
      const sec = title.replace(/^\S+-\S+\s+/, "").replace(/\s+FY-?\s*\d{4}\/\d{2}\s*$/i, "").trim() || title;
      for (let rr = r + 1; rr <= rg.e.r && /^\d+$/.test(tx(cell(rr, 0))); rr++) {
        const g = k => m[k] === undefined ? null : cell(rr, m[k]);
        const it = { sec, code: tx(g("code")), name: tx(g("name")), um: tx(g("um")), bud: nv(g("bud")), used: nv(g("used")), est: nv(g("est")), stock: nv(g("stock")), pend: nv(g("pend")) };
        if (it.name || it.code) items.push(it);
      }
    }
    if (!items.length) throw new Error(`${name}: no AOP section ("S. No." heading with "Material Description" and "Total Consumed Qty Till ...") found`);
    // what is left of this FY after the cut-off: the month after it till March
    let span = "";
    if (till) { const f0 = till.mo + 1, fromY = till.y + (f0 > 11 ? 1 : 0), from = f0 % 12, endY = from <= 2 ? fromY : fromY + 1;
      span = `${MON[from]}-${fromY} to Mar-${endY}`; }
    return Object.assign({ name, items, till, indBy, dept, span }, groups(items));
  }
  const noCode = it => !it.code || it.code === "-" || !/^[A-Za-z]/.test(it.code) || /NOT FOUND/i.test(it.code);
  const keyOf = it => it.sec + "|" + (noCode(it) ? "N:" + it.name : it.code);
  function groups(items) {
    const pct = it => it.bud > 0 ? it.used / it.bud * 100 : null;
    const over = items.filter(it => it.bud > 0 && pct(it) >= OVER).sort((a, b) => pct(b) - pct(a));
    const warn = items.filter(it => it.bud > 0 && pct(it) >= WARN && pct(it) < OVER).sort((a, b) => pct(b) - pct(a));
    const will = items.filter(it => it.bud > 0 && pct(it) < WARN && it.used + it.est > it.bud + 1e-9).sort((a, b) => (b.used + b.est) / b.bud - (a.used + a.est) / a.bud);
    const noBud = items.filter(it => !(it.bud > 0) && it.used > 0);
    const req = [], mm = [], ind = [];
    items.forEach(it => {
      if (noCode(it) || !(it.est > 0) || /\bSRN\b/i.test(it.sec)) return;
      if (/MINIMAX/i.test(it.sec)) { mm.push(it); return; }
      const now = Math.min(it.est, Math.max(0, it.stock)), later = Math.min(it.est - now, Math.max(0, it.pend)), short = Math.max(0, it.est - Math.max(0, it.stock) - Math.max(0, it.pend));
      const x = Object.assign({}, it, { now, later, short });
      if (now + later > 1e-9) req.push(x);
      if (short > 1e-9) ind.push(x);
    });
    return { over, warn, will, noBud, req, mm, ind, pct };
  }

  /* ---------- 🔔 alerts (once at 80 %, once at 100 %) ---------- */
  function newCrossings(D) {
    let done = {}; try { done = JSON.parse(ls.get(K_DONE + D.name) || "{}") || {}; } catch (e) { done = {}; }
    const nOver = D.over.filter(it => done[keyOf(it)] !== OVER), nWarn = D.warn.filter(it => !done[keyOf(it)]);
    D.over.forEach(it => { done[keyOf(it)] = OVER; }); D.warn.forEach(it => { if (!done[keyOf(it)]) done[keyOf(it)] = WARN; });
    ls.set(K_DONE + D.name, JSON.stringify(done));
    return { nOver, nWarn };
  }
  function notify(D, nOver, nWarn) {
    if (!nOver.length && !nWarn.length) return;
    const p = it => Math.round(D.pct(it)) + "%";
    const title = `🚨 AOP budget: ` + [nOver.length ? `${nOver.length} item(s) at 100%+` : "", nWarn.length ? `${nWarn.length} item(s) crossed 80%` : ""].filter(Boolean).join(", ");
    const list = nOver.concat(nWarn), body = list.slice(0, 6).map(it => `${it.name} - ${p(it)} of budget`).join("\n") + (list.length > 6 ? `\n+${list.length - 6} more` : "") + "\nAOP → Budget Alerts";
    try { if (typeof addNotification === "function") addNotification(title + (D.till ? ` (consumption till ${D.till.label})` : "") + ": " + list.slice(0, 6).map(it => `${it.name} ${p(it)}`).join(", ") + (list.length > 6 ? ` +${list.length - 6} more` : ""), "🚨"); } catch (e) {}
    try { if (typeof phoneNotify === "function") phoneNotify(title, body); } catch (e) {}
  }
  let checking = false;
  async function check(force) {
    if (!isOwner() || checking) return;
    if (!force && Date.now() - (+ls.get(K_AT) || 0) < EVERY) return;
    checking = true;
    try {
      ls.set(K_AT, String(Date.now()));
      const files = await listWip(); if (!files || !files.length) return;
      const f = pick(files); if (!f) return;
      if (f.eTag && ls.get(K_TAG + f.name) === f.eTag) return;          // not changed since the last check
      const D = await readWip(f.name);
      if (f.eTag) ls.set(K_TAG + f.name, f.eTag);
      const { nOver, nWarn } = newCrossings(D);
      notify(D, nOver, nWarn);
      if (S.name === D.name) { S.data = D; render(); }
    } catch (e) { try { if (window.mzErr) window.mzErr("AOP budget alerts", String(e && e.message || e)); } catch (x) {} }
    finally { checking = false; }
  }
  window.aopAlertCheck = force => check(!!force);
  window.aopAlertData = async () => { const L = await listWip(); if (!L) throw new Error("sign in first"); const f = pick(L); return f ? await readWip(f.name) : null; };      // for Kashvi: only reads

  /* ---------- the screen ---------- */
  const st = (cls, t) => { const el = $("aalSt"); if (el) { el.className = "aovNote" + (cls ? " " + cls : ""); el.textContent = t || ""; } };
  async function open(name) {
    try {
      st("", "Reading the WIP file…");
      const files = await listWip(); if (!files) { st("aovWarn", "Sign in first."); return; }
      const sel = $("aalFile");
      if (!files.length) { sel.innerHTML = `<option value="">(no Next FY AOP (WIP) file yet)</option>`; S.data = null; render(); st("", ""); return; }
      const f = (name && files.find(x => x.name === name)) || pick(files);
      sel.innerHTML = files.map(x => `<option${x.name === f.name ? " selected" : ""}>${esc(x.name)}</option>`).join("");
      S.name = f.name; ls.set(K_FILE, f.name);
      const D = await readWip(f.name);
      S.data = D; render(); st("", "");
      // seeing the list counts as told: no notification afterwards for what is on screen now
      if (f.eTag) ls.set(K_TAG + f.name, f.eTag);
      newCrossings(D);
    } catch (e) { st("aovWarn", "⚠️ " + (e.message || e)); }
  }
  function card(it, D, extra) {
    const p = D.pct(it);
    return `<div class="aovItem${p !== null && p >= OVER ? " look" : ""}"><div class="aovItemHead"><b>${esc(it.name)}</b><small>${esc(it.code || "no code")}${it.um ? " · " + esc(it.um) : ""} · ${esc(it.sec)}</small></div>` +
      `<div class="aovLine">${extra}</div></div>`;
  }
  function render() {
    const out = $("aalOut"), info = $("aalInfo"); if (!out) return;
    const D = S.data;
    if (!D) { out.innerHTML = ""; if (info) info.innerHTML = ""; return; }
    const till = D.till ? D.till.label : "the file's cut-off", by = D.indBy ? D.indBy.label : "";
    info.innerHTML = `🛠️ ${esc(D.name)}<br>📦 Consumption till <b>${esc(till)}</b>${D.span ? ` · list for <b>${esc(D.span)}</b>` : ""}<br>` +
      `🚨 <b>${D.over.length}</b> at 100%+ · ⚠️ <b>${D.warn.length}</b> at 80-100% · 📈 <b>${D.will.length}</b> will cross by March`;
    const tabs = [["alert", "🚨 Alerts", D.over.length + D.warn.length], ["req", "📦 Requisition", D.req.length], ["mm", "🏬 Minimax", D.mm.length], ["ind", "🧾 Indent", D.ind.length]];
    let h = `<div class="aovTabs" role="tablist">` + tabs.map(([k, t, n]) => `<button type="button" role="tab" class="aovTab${S.tab === k ? " on" : ""}" data-aal="${k}">${t} <span class="aovBadge${k === "alert" && D.over.length ? " bad" : ""}">${n}</span></button>`).join("") + `</div><div class="aovPanel">`;
    const pc = it => `<b class="${D.pct(it) >= OVER ? "psvNeg" : ""}">${Math.round(D.pct(it))}% used</b>`;
    const use = it => `<span>Budget ${q(it.bud)}</span><span>Used ${q(it.used)}</span>${pc(it)}<span>By March ~${q(it.used + it.est)}</span>`;
    const part = (title, list, f, none) => `<h3 class="aovH3">${title} (${list.length})</h3>` + (list.length ? list.map(f).join("") : `<p class="aovNote">${none}</p>`);
    if (S.tab === "alert") {
      h += part("🚨 Used 100% or more of the budget", D.over, it => card(it, D, use(it)), "No item has used its whole budget.");
      h += part("⚠️ Used 80-100% of the budget", D.warn, it => card(it, D, use(it)), "No item between 80 and 100 %.");
      h += part("📈 Below 80% now, but will cross the budget by March", D.will, it => card(it, D, use(it) + `<b class="psvNeg">+${q(it.used + it.est - it.bud)} over</b>`), "No item is expected to cross its budget.");
      if (D.noBud.length) h += part("🆕 Used, but no budget qty this FY", D.noBud, it => card(it, D, `<span>Used ${q(it.used)} ${esc(it.um)}</span><span>By March ~${q(it.used + it.est)}</span>`), "");
      h += `<p class="aovNote">% used = Total consumed till ${esc(till)} ÷ Budgeted Consumption Qty of this FY. "By March" = consumed + the expected use of the months left (the file's own estimate).</p>`;
    } else if (S.tab === "req") {
      h += part("📦 Store requisition - from SMS-QAD stock and pending indents", D.req, it => card(it, D,
        `<span>Expected use ${q(it.est)}</span><span>Stock ${q(it.stock)}</span><span>Pending indent ${q(it.pend)}</span><b>Requisition ${q(it.now + it.later)}</b>` +
        (it.later > 1e-9 ? `<small>${q(it.later)} after the pending indent comes</small>` : "") + (it.short > 1e-9 ? `<small>rest ${q(it.short)} in the Indent list</small>` : "")), "Nothing to requisition.");
    } else if (S.tab === "mm") {
      h += part("🏬 Central Store Minimax - whole expected use by requisition", D.mm, it => card(it, D, `<b>Requisition ${q(it.est)}</b>`), "No Minimax item with expected use.");
    } else {
      h += part(`🧾 To indent${by ? " by " + esc(by) : ""}`, D.ind, it => card(it, D,
        `<span>Expected use ${q(it.est)}</span><span>Stock ${q(it.stock)}</span><span>Pending indent ${q(it.pend)}</span><b class="psvNeg">Indent ${q(it.short)}</b>`), "Nothing to indent - stock and pending indents cover the expected use.");
      h += `<p class="aovNote">Indent qty = Expected use - Stock - Pending indent (not below 0). SRN (services) and items without an item code are not in this list.</p>`;
    }
    out.innerHTML = h + `</div>`;
  }

  /* ---------- 📄 PDF: Requisition + Minimax + Indent (+ budget alerts) ---------- */
  function pdf() {
    const D = S.data; if (!D) { st("aovWarn", "Open a WIP file first."); return; }
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      const pw = doc.internal.pageSize.getWidth(), M = 30, NAVY = [31, 56, 100], GOLD = [201, 162, 39], MUTED = [105, 112, 125], RED = [176, 32, 32];
      const L1 = v => String(v == null ? "" : v).replace(/₹\s*/g, "Rs ").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "").trim();
      const dept = D.dept || "QAD-SMS", till = D.till ? D.till.label : "-", by = D.indBy ? D.indBy.label : "";
      let y = 44;
      doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.setTextColor(...NAVY);
      doc.text(L1(`${dept} - Store Requisition and Indent List${D.span ? " (" + D.span + ")" : ""}`), M, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
      doc.text(L1(`From ${D.name}: consumption till ${till}, stock and pending indents as in the file`), M, y + 16);
      doc.setDrawColor(...GOLD); doc.setLineWidth(1.2); doc.line(M, y + 24, pw - M, y + 24);
      y += 38;
      const T = (title, head, body, numCols, opts) => {
        if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = 40; }
        doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text(L1(title), M, y); y += 6;
        const cs = {}; numCols.forEach(c => { cs[c] = { halign: "right" }; });
        doc.autoTable(Object.assign({ startY: y, head: [head], body: body.length ? body : [[{ content: "None", colSpan: head.length, styles: { halign: "center", textColor: MUTED } }]],
          theme: "grid", margin: { left: M, right: M, bottom: 30 }, styles: { fontSize: 8.4, cellPadding: 3, lineColor: [154, 165, 184], lineWidth: 0.4, valign: "middle" },
          headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [238, 242, 248] }, columnStyles: cs }, opts || {}));
        y = doc.lastAutoTable.finalY + 18;
      };
      const nm = it => L1(it.name);
      T("1. Store Requisition - from SMS-QAD stock and pending indents (Consumables, Spares)",
        ["No.", "Item Code", "Material Description", "UoM", "Expected use", "Stock", "Pending indent", "Requisition qty", "Note"],
        D.req.map((it, i) => [i + 1, L1(it.code), nm(it), L1(it.um), q(it.est), q(it.stock), q(it.pend), { content: q(it.now + it.later), styles: { fontStyle: "bold" } },
          [it.later > 1e-9 ? `${q(it.later)} after pending indent is received` : "", it.short > 1e-9 ? `rest ${q(it.short)} in Indent list` : ""].filter(Boolean).join("; ")]),
        [4, 5, 6, 7], { columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 62 }, 2: { cellWidth: 210 }, 3: { cellWidth: 36 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } } });
      T("2. Store Requisition - Central Store Minimax items (full expected use)",
        ["No.", "Item Code", "Material Description", "UoM", "Expected use", "Requisition qty"],
        D.mm.map((it, i) => [i + 1, L1(it.code), nm(it), L1(it.um), q(it.est), { content: q(it.est), styles: { fontStyle: "bold" } }]), [4, 5],
        { columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 62 }, 2: { cellWidth: 380 }, 4: { halign: "right" }, 5: { halign: "right" } } });
      T(`3. Indent - to be indented${by ? " by " + by : ""} (Consumables, Spares)`,
        ["No.", "Item Code", "Material Description", "UoM", "Expected use", "Stock", "Pending indent", "Indent qty"],
        D.ind.map((it, i) => [i + 1, L1(it.code), nm(it), L1(it.um), q(it.est), q(it.stock), q(it.pend), { content: q(it.short), styles: { fontStyle: "bold", textColor: RED } }]),
        [4, 5, 6, 7], { columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 62 }, 2: { cellWidth: 300 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } } });
      const al = D.over.concat(D.warn);
      T("4. Budget alerts - items at 80% or more of this FY's budget qty",
        ["No.", "Item Code", "Material Description", "UoM", "Section", "Budget qty", `Used till ${till}`, "% used", "By March (A+B)"],
        al.map((it, i) => [i + 1, L1(it.code || "-"), nm(it), L1(it.um), L1(it.sec), q(it.bud), q(it.used), { content: Math.round(D.pct(it)) + "%", styles: { fontStyle: "bold", textColor: D.pct(it) >= OVER ? RED : [150, 95, 0] } }, q(it.used + it.est)]),
        [5, 6, 7, 8], { columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 62 }, 2: { cellWidth: 230 }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { halign: "right" } } });
      if (y > doc.internal.pageSize.getHeight() - 70) { doc.addPage(); y = 40; }
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      doc.text(doc.splitTextToSize(L1("Requisition qty = the part of the expected use covered by the stock, then by the pending indents. Indent qty = Expected use - Stock - Pending indent (not below 0). " +
        "Central Store Minimax items are requisitioned in full from Central Stores. SRN (services) and items without an item code are not listed. % used = consumed till the cut-off / this FY's budget qty."), pw - 2 * M), M, y);
      const n = doc.internal.getNumberOfPages();
      for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text(`Page ${p} of ${n}`, pw - M, doc.internal.pageSize.getHeight() - 10, { align: "right" }); }
      const fname = L1(`${dept} Requisition and Indent ${D.span || ""}`).replace(/\s+/g, " ").trim().replace(/ to /, "-").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
      showPdfPreview(doc, fname, "Requisition & Indent");
    } catch (e) { st("aovWarn", "PDF error: " + (e.message || e)); }
  }

  /* ---------- wiring ---------- */
  $("aalFile").addEventListener("change", e => open(e.target.value));
  $("aalReload").addEventListener("click", () => open(S.name));
  $("aalPdf").addEventListener("click", pdf);
  $("aalOut").addEventListener("click", e => { const b = e.target.closest("[data-aal]"); if (!b) return; S.tab = b.dataset.aal; render(); });
  document.querySelectorAll('[data-subaop="alert"]').forEach(b => b.addEventListener("click", () => open(S.name)));
  mzAfterLoad(() => setTimeout(() => check(false), 20000));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(false); });
  window._aopAlert = { parse, groups, S, render, open, pdf, check };
})();
