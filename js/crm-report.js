/* ===================== CRM REPORT (Reports → 🎯 CRM Report, 12-Dec-2026) =====================
   The spectrometer's "Content Analysis" printout of a CRM check, made from readings typed (or pasted) here:
   C Si Mn P S Al Cu Ni Cr Mo Ti V N for each spark (N=1..n). Ave., R, SD (n-1), CV %, Fe (100 - sum of the rest)
   and C equ (C + Mn/6 + (Cr+Mo+V)/5 + (Ni+Cu)/15) are worked out like the instrument does.
   The report's date and time are the moment "Make report" is tapped - they cannot be typed or changed, so a report
   always carries the time its readings were entered. Every report made is kept on this device (Saved reports) and
   can be opened again with its own date and time. The page carries a small "Readings entered manually" line. ===== */
(function crmReport() {
  const $ = id => document.getElementById(id);
  if (!$("crmMakeBtn")) return;
  const EL = ["C", "Si", "Mn", "P", "S", "Al", "Cu", "Ni", "Cr", "Mo", "Ti", "V", "N"];   // typed
  const MAIN = EL.slice(0, 12);                                                          // first block of the page
  const LS_FORM = "crmForm", LS_LIST = "crmReports", MAX_KEEP = 400;
  const DEF = { company: "", group: "", master: "", working: "", acond: "", ids: ["", "", "", ""], runs: 3 };
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const num = v => { const s = String(v == null ? "" : v).trim().replace(",", "."); if (s === "") return null; const x = Number(s); return isFinite(x) ? x : null; };
  let form = Object.assign({}, DEF);
  try { const s = JSON.parse(localStorage.getItem(LS_FORM) || "null"); if (s) form = Object.assign(form, s); } catch (e) {}
  if (!form.company && typeof COMPANY !== "undefined" && COMPANY.name) form.company = COMPANY.name.toUpperCase();
  const saveForm = () => { try { localStorage.setItem(LS_FORM, JSON.stringify(form)); } catch (e) {} };
  const listLoad = () => { try { return JSON.parse(localStorage.getItem(LS_LIST) || "[]") || []; } catch (e) { return []; } };
  const listSave = L => { try { localStorage.setItem(LS_LIST, JSON.stringify(L.slice(0, MAX_KEEP))); return true; } catch (e) { alert("Could not keep the report on this device (storage full)."); return false; } };

  // ---- number format of the printout: 5 figures, no leading 0 (.27520, 1.5568, 97.208, 28.958) ----
  function fmt(x) {
    if (x === null || x === undefined || !isFinite(x)) return "";
    const a = Math.abs(x), sign = x < 0 ? "-" : "";
    let s;
    if (a < 1) { s = a.toFixed(5); if (s.startsWith("1")) s = a.toFixed(4); }
    else {
      const ip = Math.floor(Math.log10(a)) + 1; let dec = Math.max(0, 5 - ip); s = a.toFixed(dec);
      if (dec > 0 && s.split(".")[0].length > ip) s = a.toFixed(dec - 1);
    }
    return sign + s.replace(/^0\./, ".");
  }
  // ---- statistics ----
  const fe = r => 100 - EL.reduce((t, k) => t + r[k], 0);
  const ceq = r => r.C + r.Mn / 6 + (r.Cr + r.Mo + r.V) / 5 + (r.Ni + r.Cu) / 15;
  function stats(vals) {
    const n = vals.length, ave = vals.reduce((t, v) => t + v, 0) / n;
    const R = Math.max(...vals) - Math.min(...vals);
    const sd = n > 1 ? Math.sqrt(vals.reduce((t, v) => t + (v - ave) ** 2, 0) / (n - 1)) : null;
    const cv = sd !== null && ave !== 0 ? sd / ave * 100 : null;
    return { ave, R: n > 1 ? R : null, sd, cv };
  }
  function compute(runs) {          // runs: [{C,Si,...,N}] -> columns for the page
    const rows = runs.map(r => Object.assign({}, r, { Fe: fe(r), Cequ: ceq(r) }));
    const col = k => { const v = rows.map(r => r[k]); return { v, s: stats(v) }; };
    const out = {}; MAIN.concat(["Fe", "N", "Cequ"]).forEach(k => out[k] = col(k));
    return out;
  }

  // ---- input grid ----
  function buildGrid(keep) {
    const n = Math.min(5, Math.max(2, +form.runs || 3)), old = keep ? readGrid(true) : [];
    $("crmRuns").value = String(n);
    $("crmGridHead").innerHTML = "<tr><th></th>" + EL.map(k => `<th>${k}</th>`).join("") + "</tr>";
    $("crmGridBody").innerHTML = Array.from({ length: n }, (_, i) => `<tr><th>N=${i + 1}</th>` +
      EL.map(k => `<td><input type="text" inputmode="decimal" autocomplete="off" data-r="${i}" data-k="${k}" value="${esc(old[i] && old[i][k] != null ? old[i][k] : "")}" style="min-width:58px"></td>`).join("") + "</tr>").join("");
    live();
  }
  function readGrid(raw) {
    const rows = [];
    document.querySelectorAll("#crmGridBody input").forEach(inp => {
      const i = +inp.dataset.r; rows[i] = rows[i] || {};
      rows[i][inp.dataset.k] = raw ? inp.value : num(inp.value);
    });
    return rows;
  }
  function live() {
    const rows = readGrid(false), ok = rows.length && rows.every(r => EL.every(k => r[k] !== null));
    if (!ok) { $("crmLive").innerHTML = ""; return; }
    const c = compute(rows), keys = MAIN.concat(["Fe", "N", "Cequ"]);
    $("crmLive").innerHTML = `<table class="matrixTable"><thead><tr><th></th>${keys.map(k => `<th>${k === "Cequ" ? "C equ" : k}</th>`).join("")}</tr></thead><tbody>` +
      [["Ave.", "ave"], ["R", "R"], ["SD", "sd"], ["CV", "cv"]].map(([l, p]) => `<tr><th>${l}</th>${keys.map(k => `<td>${fmt(c[k].s[p])}</td>`).join("")}</tr>`).join("") + "</tbody></table>";
  }

  // ---- paste: the printout's own lines ("N=1 .27520 .51785 ...") or plain lines of 13 numbers ----
  function parsePaste(text) {
    const main = {}, nval = {}, plain = [];
    String(text || "").split(/\r?\n/).forEach(line => {
      const m = /^\s*N\s*=\s*(\d+)\s+(.*)$/i.exec(line);
      const nums = (m ? m[2] : line).match(/-?\d*\.\d+|-?\d+(?:\.\d+)?/g) || [];
      if (m) {
        const i = +m[1] - 1;
        if (nums.length >= 13 && !main[i]) { main[i] = nums.slice(0, 12); nval[i] = nums[12]; }
        else if (nums.length >= 12 && !main[i]) main[i] = nums.slice(0, 12);
        else if (nums.length === 3 && main[i]) nval[i] = nums[1];        // second block: Fe N C equ
      } else if (nums.length >= 12) plain.push(nums);
    });
    let rows = Object.keys(main).sort((a, b) => a - b).map(i => { const r = {}; MAIN.forEach((k, j) => r[k] = main[i][j]); r.N = nval[i] != null ? nval[i] : ""; return r; });
    if (!rows.length) rows = plain.map(nums => { const r = {}; MAIN.forEach((k, j) => r[k] = nums[j]); r.N = nums[12] != null ? nums[12] : ""; return r; });
    return rows;
  }

  // ---- page (Letter, like the instrument's printout) ----
  function makePdf(rep) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
    const FS = 9, LH = 12.07, X0 = 32.8, XL = 43.7, XC = 76.4, DX = 43.67, base = y => y + 9;
    doc.setFont("helvetica", "normal"); doc.setFontSize(FS); doc.setTextColor(0, 0, 0);
    const T = (s, x, y) => { if (s !== "" && s != null) doc.text(String(s), x, base(y)); };
    T(rep.company, X0, 24.1);
    T("** Content Analysis **", X0, 36.3);
    T("Date " + rep.stamp, 469.3, 36.3);
    [["Standards Group", rep.group], ["Master Curve Group", rep.master], ["Working Curve Group", rep.working], ["A.Cond. Group", rep.acond]]
      .forEach(([l, v], i) => { T(l, XL, 48.3 + i * LH); T(":" + (v || ""), 152.8, 48.3 + i * LH); });
    const FX = [[43.7, 107.4], [114.3, 192.2], [199.2, 277.1], [284.1, 345.8]];
    FX.forEach(([a, b], i) => { T("[" + (rep.ids[i] || ""), a, 108.7); T("]", b, 108.7); });
    const c = compute(rep.runs.map(r => { const o = {}; EL.forEach(k => o[k] = +r[k]); return o; })), n = rep.runs.length;
    const block = (keys, y0) => {
      keys.forEach((k, j) => T(k === "Cequ" ? "C equ" : k, XC + j * DX, y0));
      const lines = rep.runs.map((_, i) => ["N=" + (i + 1), k => fmt(c[k].v[i])])
        .concat([["Ave.", k => fmt(c[k].s.ave)], ["R", k => fmt(c[k].s.R)], ["SD", k => fmt(c[k].s.sd)], ["CV", k => fmt(c[k].s.cv)]]);
      lines.forEach(([lab, f], li) => { const y = y0 + (li + 1) * LH; T(lab, XL, y); keys.forEach((k, j) => T(f(k), XC + j * DX, y)); });
      return y0 + (lines.length + 1) * LH;
    };
    const yEnd = block(MAIN, 132.7);
    block(["Fe", "N", "Cequ"], yEnd + 2 * LH);
    doc.setFontSize(7); doc.setTextColor(140, 140, 140);
    doc.text("Readings entered manually - Moltrix", X0, doc.internal.pageSize.getHeight() - 24);
    doc.setTextColor(0, 0, 0);
    return { doc, n };
  }
  const fileName = rep => "CRM_" + (rep.group || "Report").replace(/[^\w.-]+/g, "_") + "_" + rep.iso.replace(/[-:]/g, "").replace("T", "_") + ".pdf";
  function open(rep) { const { doc } = makePdf(rep); showPdfPreview(doc, fileName(rep), "CRM Report - " + rep.stamp); }

  // ---- saved reports ----
  function renderList() {
    const L = listLoad();
    $("crmCount").textContent = L.length ? `(${L.length})` : "";
    $("crmList").innerHTML = L.length ? L.map((r, i) => `<div class="btnRow" style="align-items:center;gap:8px;flex-wrap:wrap">
        <span style="flex:1;min-width:160px">${esc(r.stamp)}  ·  ${esc(r.group || "")}  ·  N=${r.runs.length}</span>
        <button class="secondary" type="button" data-open="${i}">📄 PDF</button>
        <button class="secondary" type="button" data-del="${i}">🗑️</button></div>`).join("") : "—";
  }
  $("crmList").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const L = listLoad();
    if (b.dataset.open != null) { const r = L[+b.dataset.open]; if (r) open(r); }
    if (b.dataset.del != null) { const i = +b.dataset.del; if (L[i] && confirm("Delete the report of " + L[i].stamp + "?")) { L.splice(i, 1); listSave(L); renderList(); } }
  });

  // ---- make ----
  $("crmMakeBtn").addEventListener("click", () => {
    readHead();
    const raw = readGrid(true), rows = readGrid(false), miss = [];
    rows.forEach((r, i) => EL.forEach(k => { if (r[k] === null || r[k] < 0) miss.push(`N=${i + 1} ${k}`); }));
    if (miss.length) { alert("Enter every reading first:\n" + miss.slice(0, 12).join(", ") + (miss.length > 12 ? " …" : "")); return; }
    if (rows.some(r => fe(r) <= 0)) { alert("The readings add up to 100% or more - check them."); return; }
    const now = new Date(), p2 = x => String(x).padStart(2, "0");
    const stamp = `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()} ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`;
    const iso = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}T${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`;
    const rep = { stamp, iso, company: form.company, group: form.group, master: form.master, working: form.working, acond: form.acond,
      ids: form.ids.slice(), runs: raw.map(r => { const o = {}; EL.forEach(k => o[k] = String(r[k]).trim()); return o; }) };
    const L = listLoad(); L.unshift(rep);
    if (listSave(L)) { renderList(); document.querySelectorAll("#crmGridBody input").forEach(i => i.value = ""); $("crmPaste").value = ""; live(); }
    open(rep);
  });

  // ---- header fields ----
  const HEAD = [["crmCompany", "company"], ["crmGroup", "group"], ["crmMaster", "master"], ["crmWorking", "working"], ["crmAcond", "acond"]];
  function readHead() {
    HEAD.forEach(([id, k]) => form[k] = $(id).value.trim());
    form.ids = [0, 1, 2, 3].map(i => $("crmId" + i).value.trim());
    saveForm();
  }
  HEAD.forEach(([id, k]) => { $(id).value = form[k] || ""; $(id).addEventListener("change", readHead); });
  [0, 1, 2, 3].forEach(i => { $("crmId" + i).value = form.ids[i] || ""; $("crmId" + i).addEventListener("change", readHead); });
  $("crmGroup").addEventListener("input", () => {    // the other three groups follow the Standards Group unless typed separately
    const g = $("crmGroup").value;
    ["crmMaster", "crmWorking", "crmAcond"].forEach(id => { const el = $(id); if (!el.dataset.own) el.value = g; });
  });
  ["crmMaster", "crmWorking", "crmAcond"].forEach(id => { const el = $(id); if (el.value && el.value !== form.group) el.dataset.own = "1"; el.addEventListener("input", () => el.dataset.own = "1"); });
  $("crmRuns").addEventListener("change", () => { form.runs = +$("crmRuns").value; saveForm(); buildGrid(true); });
  $("crmGridBody").addEventListener("input", live);
  $("crmPasteBtn").addEventListener("click", () => {
    const rows = parsePaste($("crmPaste").value);
    if (!rows.length) { alert("No readings found in the pasted text."); return; }
    form.runs = Math.min(5, Math.max(2, rows.length)); saveForm(); buildGrid(false);
    rows.slice(0, 5).forEach((r, i) => EL.forEach(k => { const inp = document.querySelector(`#crmGridBody input[data-r="${i}"][data-k="${k}"]`); if (inp) inp.value = r[k] == null ? "" : r[k]; }));
    live();
  });
  buildGrid(false); renderList();
  window._crmTest = { fmt, compute, parsePaste, makePdf };
})();
