/* ===================== SPECTRO (Reports → 🔬 SPECTRO; was "CRM Report", 12-Dec-2026) =====================
   OES RAW DATA SHEET - SPARK-WISE (A4), in the format of "3 - Spark burn-wise raw data sheet":
   header fields, A. the sample's sparks (burns) with Mean / Std. dev. / RSD %, B. the CRM check (Certified, Observed,
   Difference, Limit (±), Status), the check boxes, remarks and the two signatures.
   Values come from typing, from a pasted printout, or from a PHOTO of the spectrometer's "Content Analysis" screen
   (Ave, N=1, N=2 ... columns): read by Kashvi's vision model (owner accounts) or else by OCR in the phone. What the
   photo gave is filled in the grid and checked (Ave against the sparks, Fe against 100 - the rest) - the user checks
   before making the report.
   Date / Time of analysis = the moment "Make report" is tapped (cannot be typed). Every report is kept on this device
   (Saved reports) and opens again as the same page. ===== */
(function spectroReport() {
  const $ = id => document.getElementById(id);
  if (!$("crmMakeBtn")) return;
  const EL = ["C", "Mn", "Si", "S", "P", "Cr", "Ni", "Mo", "Cu", "Al", "V"];          // the sheet's columns
  const LS_FORM = "spectroForm", LS_LIST = "crmReports", LS_CRM = "spectroCrms", MAX_KEEP = 400;
  const KEEP = ["lab", "fmtNo", "sheetNo", "grade", "instr", "method", "argon", "lastStd", "grind", "mill", "room", "by", "checkBy", "crmId", "cert", "runs"];
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const lt = v => /</.test(String(v == null ? "" : v));
  const num = v => { const s = String(v == null ? "" : v).trim().replace(",", ".").replace(/[<>\s]/g, ""); if (s === "") return null; const x = Number(s); return isFinite(x) ? x : null; };
  const decs = v => { const m = /\.(\d+)/.exec(String(v || "")); return m ? m[1].length : 0; };
  const show = v => { const s = String(v == null ? "" : v).trim(); if (!s) return ""; const l = lt(s), x = s.replace(/[<\s]/g, ""); return (/^\./.test(x) ? "0" + x : /^-\./.test(x) ? "-0" + x.slice(1) : x) + (l ? " <" : ""); };
  const fix = (x, d) => x === null || x === undefined || !isFinite(x) ? "" : x.toFixed(d);
  let form = { lab: "", fmtNo: "", sheetNo: "", grade: "", instr: "", method: "", argon: "", lastStd: "", grind: true, mill: false, room: "", by: "", checkBy: "", crmId: "", cert: "", runs: 4 };
  try { const s = JSON.parse(localStorage.getItem(LS_FORM) || "null"); if (s) form = Object.assign(form, s); } catch (e) {}
  if (!form.lab && typeof COMPANY !== "undefined" && COMPANY.name) form.lab = COMPANY.name + " - QAD-SMS";
  const saveForm = () => { try { localStorage.setItem(LS_FORM, JSON.stringify(form)); } catch (e) {} };
  const listLoad = () => { try { return JSON.parse(localStorage.getItem(LS_LIST) || "[]") || []; } catch (e) { return []; } };
  const listSave = L => { try { localStorage.setItem(LS_LIST, JSON.stringify(L.slice(0, MAX_KEEP))); return true; } catch (e) { alert("Could not keep the report on this device (storage full)."); return false; } };
  const crmLoad = () => { try { return JSON.parse(localStorage.getItem(LS_CRM) || "{}") || {}; } catch (e) { return {}; } };

  // ---- statistics of one element over the sparks ----
  function stat(vals) {           // vals: strings as typed
    const xs = vals.map(num).filter(x => x !== null), n = xs.length;
    if (!n) return { n: 0 };
    const mean = xs.reduce((a, b) => a + b, 0) / n, d = Math.max(4, ...vals.map(decs));
    const sd = n > 1 ? Math.sqrt(xs.reduce((t, x) => t + (x - mean) ** 2, 0) / (n - 1)) : null;
    return { n, mean, sd, rsd: sd !== null && mean ? sd / mean * 100 : null, d };
  }
  function crmRows(B) {           // B: {certified:{}, observed:{}, limit:{}} -> difference, status per element
    const diff = {}, status = {};
    EL.forEach(k => {
      const c = num(B.certified[k]), o = num(B.observed[k]), l = num(B.limit[k]);
      if (c !== null && o !== null) { const d = Math.max(decs(B.observed[k]), decs(B.certified[k]), 3); diff[k] = (o - c >= 0 ? "+" : "") + (o - c).toFixed(d); }
      if (c !== null && o !== null && l !== null) status[k] = Math.abs(o - c) <= l + 1e-12 ? "OK" : "Not OK";
    });
    return { diff, status };
  }

  // ---- A. sparks grid ----
  function buildGrid(keep) {
    const n = Math.min(5, Math.max(1, +form.runs || 4)), old = keep ? readGrid() : [];
    $("crmRuns").value = String(n);
    $("crmGridHead").innerHTML = "<tr><th>Burn</th>" + EL.map(k => `<th>${k} %</th>`).join("") + "</tr>";
    $("crmGridBody").innerHTML = Array.from({ length: n }, (_, i) => `<tr><th>Burn ${i + 1}</th>` +
      EL.map(k => `<td><input type="text" inputmode="decimal" autocomplete="off" data-r="${i}" data-k="${k}" value="${esc(old[i] && old[i][k] != null ? old[i][k] : "")}" style="min-width:80px"></td>`).join("") + "</tr>").join("");
    live();
  }
  function readGrid() {
    const rows = [];
    document.querySelectorAll("#crmGridBody input").forEach(inp => { const i = +inp.dataset.r; rows[i] = rows[i] || {}; rows[i][inp.dataset.k] = inp.value.trim(); });
    return rows;
  }
  function setGrid(burns) {
    form.runs = Math.min(5, Math.max(1, burns.length)); saveForm(); buildGrid(false);
    burns.slice(0, 5).forEach((r, i) => EL.forEach(k => { const inp = document.querySelector(`#crmGridBody input[data-r="${i}"][data-k="${k}"]`); if (inp) inp.value = r[k] == null ? "" : r[k]; }));
    live();
  }
  function live() {
    const rows = readGrid();
    if (!rows.some(r => EL.some(k => num(r[k]) !== null))) { $("crmLive").innerHTML = ""; return; }
    const S = {}; EL.forEach(k => S[k] = stat(rows.map(r => r[k])));
    $("crmLive").innerHTML = `<table class="matrixTable"><thead><tr><th></th>${EL.map(k => `<th>${k} %</th>`).join("")}</tr></thead><tbody>` +
      [["Mean", k => fix(S[k].mean, S[k].d)], ["Std. dev.", k => fix(S[k].sd, Math.min(6, S[k].d + 1))], ["RSD %", k => fix(S[k].rsd, 2)]]
        .map(([l, f]) => `<tr><th>${l}</th>${EL.map(k => `<td>${S[k].n ? f(k) : ""}</td>`).join("")}</tr>`).join("") + "</tbody></table>";
  }

  // ---- B. CRM grid: Certified / Observed / Limit typed, Difference / Status worked out ----
  function buildB() {
    $("crmBHead").innerHTML = "<tr><th>Parameter</th>" + EL.map(k => `<th>${k} %</th>`).join("") + "</tr>";
    const inRow = (lab, key) => `<tr><th>${lab}</th>` + EL.map(k => `<td><input type="text" inputmode="decimal" autocomplete="off" data-b="${key}" data-k="${k}" style="min-width:80px"></td>`).join("") + "</tr>";
    $("crmBBody").innerHTML = inRow("Certified", "certified") + inRow("Observed", "observed") +
      `<tr><th>Difference</th>${EL.map(k => `<td data-diff="${k}"></td>`).join("")}</tr>` + inRow("Limit (±)", "limit") +
      `<tr><th>Status</th>${EL.map(k => `<td data-st="${k}"></td>`).join("")}</tr>`;
  }
  function readB() {
    const B = { certified: {}, observed: {}, limit: {} };
    document.querySelectorAll("#crmBBody input").forEach(inp => { B[inp.dataset.b][inp.dataset.k] = inp.value.trim(); });
    return B;
  }
  function setB(key, vals) { EL.forEach(k => { const inp = document.querySelector(`#crmBBody input[data-b="${key}"][data-k="${k}"]`); if (inp && vals[k] != null) inp.value = vals[k]; }); liveB(); }
  function liveB() {
    const { diff, status } = crmRows(readB());
    EL.forEach(k => {
      document.querySelector(`#crmBBody [data-diff="${k}"]`).textContent = diff[k] || "";
      const st = document.querySelector(`#crmBBody [data-st="${k}"]`); st.textContent = status[k] || "";
      st.style.color = status[k] === "OK" ? "#0f7a35" : status[k] ? "#c21f1f" : ""; st.style.fontWeight = status[k] ? "700" : "";
    });
  }
  function crmList() { $("crmCrmList").innerHTML = Object.keys(crmLoad()).sort().map(id => `<option value="${esc(id)}">`).join(""); }
  function crmPick() {            // a known CRM ID fills its certificate no., certified values and limits
    const C = crmLoad()[$("crmCrmId").value.trim()]; if (!C) return;
    if (C.cert && !$("crmCert").value.trim()) $("crmCert").value = C.cert;
    setB("certified", C.certified || {}); setB("limit", C.limit || {});
  }
  function crmKeep(id, cert, B) {
    if (!id) return; const all = crmLoad();
    const has = o => Object.keys(o).some(k => String(o[k] || "").trim());
    if (!has(B.certified) && !has(B.limit)) return;
    all[id] = { cert, certified: B.certified, limit: B.limit };
    try { localStorage.setItem(LS_CRM, JSON.stringify(all)); } catch (e) {}
    crmList();
  }

  // ---- photo of the "Content Analysis" screen -> columns Ave, N=1, N=2 ... ----
  const LABEL = { c: "C", mn: "Mn", s: "S", p: "P", si: "Si", s1: "Si", sl: "Si", ni: "Ni", n1: "Ni", nl: "Ni", cr: "Cr", cu: "Cu", mo: "Mo", al: "Al", a1: "Al", ai: "Al",
    ti: "Ti", t1: "Ti", tl: "Ti", v: "V", n: "N", ce: "CE", mns: "MnS", fe: "Fe" };
  function parseTable(text) {
    let cols = null; const rows = {};
    String(text || "").split(/\r?\n/).forEach(line => {
      const L = line.replace(/[|│┃]/g, " ").trim(); if (!L) return;
      if (!cols && /\bAve\b|N\s*=\s*\d/i.test(L) && !/^\s*[A-Za-z]{1,3}\s+[-\d.]/.test(L)) {
        cols = (L.match(/Ave|N\s*=\s*\d+/gi) || []).map(c => /ave/i.test(c) ? "Ave" : "N=" + c.replace(/\D/g, ""));
        return;
      }
      const m = /^[^A-Za-z]*([A-Za-z][A-Za-z0-9]{0,2})\b[\s:]*(.*)$/.exec(L); if (!m) return;
      const lab = LABEL[m[1].toLowerCase()]; if (!lab || rows[lab]) return;
      const vals = (m[2].match(/-?\d*\.\d+\s*<?|-?\d+(?:\.\d+)?\s*<?/g) || []).map(v => v.replace(/\s+/g, "")).map(v => /^0\d{3,}<?$/.test(v) ? "." + v : v);
      if (vals.length) rows[lab] = vals;
    });
    const width = Math.max(0, ...Object.values(rows).map(v => v.length));
    if (!cols || cols.length !== width) cols = width >= 2 ? ["Ave"].concat(Array.from({ length: width - 1 }, (_, i) => "N=" + (i + 1))) : ["N=1"];
    const col = name => { const i = cols.indexOf(name); if (i < 0) return null; const o = {}; Object.keys(rows).forEach(k => { if (rows[k][i] != null) o[k] = rows[k][i]; }); return o; };
    const burns = cols.filter(c => /^N=/.test(c)).map(col), ave = col("Ave");
    // checks: the average against the sparks, the analysis adding up to 100 with Fe
    const warn = [];
    if (ave && burns.length) EL.concat(["Ti", "N"]).forEach(k => {
      const xs = burns.map(b => num(b[k])).filter(x => x !== null), a = num(ave[k]);
      if (xs.length === burns.length && a !== null) { const m = xs.reduce((p, q) => p + q, 0) / xs.length; if (Math.abs(m - a) > Math.max(0.0002, Math.abs(a) * 0.01)) warn.push(k + " (Ave " + show(ave[k]) + " vs sparks " + m.toFixed(5) + ")"); }
    });
    const ref = ave || burns[0];
    if (ref && num(ref.Fe) !== null) {
      const sum = ["C", "Mn", "S", "P", "Si", "Ni", "Cr", "Cu", "Mo", "Al", "Ti", "V", "N"].reduce((t, k) => t + (num(ref[k]) || 0), 0);
      if (Math.abs(sum + num(ref.Fe) - 100) > 0.05) warn.push("Fe " + show(ref.Fe) + " + rest " + sum.toFixed(4) + " is not 100");
    }
    const missing = EL.filter(k => !ref || ref[k] == null);
    return { cols, burns, ave, warn, missing };
  }
  const Q = "Spark spectrometer 'Content Analysis' screen. Copy the table as plain text: first line the column headings (Ave, N=1, N=2...), " +
    "then one line per row: element name, then every value left to right exactly as shown (keep a trailing '<'). Nothing else.";
  async function ocrText(file) {
    if (typeof rmLoadOcr !== "function") throw new Error("OCR not available");
    await rmLoadOcr();
    const cv0 = await rmFileToCanvas(file), k = Math.min(2, 2200 / Math.max(cv0.width, cv0.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(cv0.width * k); cv.height = Math.round(cv0.height * k);
    const g = cv.getContext("2d"); g.filter = "grayscale(1) contrast(1.6)"; g.drawImage(cv0, 0, 0, cv.width, cv.height);
    const worker = await Tesseract.createWorker("eng");
    try { await worker.setParameters({ tessedit_pageseg_mode: "6" }); const r = await worker.recognize(cv); return r.data.text; }
    finally { try { await worker.terminate(); } catch (e) {} }
  }
  async function readPhoto(file, stEl) {
    stEl.className = "aovNote"; stEl.textContent = "📷 Reading the photo…";
    let text = "", how = "";
    if (typeof window.kashviVision === "function") { try { text = await window.kashviVision(file, Q); how = "Kashvi"; } catch (e) { text = ""; } }
    let T = parseTable(text);
    if (!T.burns.length && !T.ave || T.missing.length > 4) { try { text = await ocrText(file); how = "OCR"; T = parseTable(text); } catch (e) {} }
    if (!T.burns.length && !T.ave) { stEl.className = "aovNote aovWarn"; stEl.textContent = "⚠️ No values could be read from this photo - take it straight and sharp, or type the values."; return null; }
    const bits = [`Read by ${how}: ${T.cols.join(", ")}.`];
    if (T.missing.length) bits.push("Not read: " + T.missing.join(", ") + ".");
    if (T.warn.length) bits.push("⚠️ Check: " + T.warn.join("; ") + ".");
    bits.push("Check every value against the screen before making the report.");
    stEl.className = "aovNote" + (T.warn.length || T.missing.length ? " aovWarn" : ""); stEl.textContent = bits.join(" ");
    return T;
  }
  function pickPhoto(inputId, btnId, use) {
    $(btnId).addEventListener("click", () => $(inputId).click());
    $(inputId).addEventListener("change", async e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) use(f); });
  }
  pickPhoto("crmPhotoA", "crmPhotoABtn", async f => {
    const T = await readPhoto(f, $("crmPhotoASt")); if (!T) return;
    const burns = T.burns.length ? T.burns : [T.ave];
    setGrid(burns.map(b => { const o = {}; EL.forEach(k => o[k] = b[k] != null ? show(b[k]).replace(" <", "<") : ""); return o; }));
    srcA = "photo";
  });
  pickPhoto("crmPhotoB", "crmPhotoBBtn", async f => {
    const T = await readPhoto(f, $("crmPhotoBSt")); if (!T) return;
    const S = T.ave || T.burns[0], o = {};
    if (T.ave) EL.forEach(k => { if (S[k] != null) o[k] = show(S[k]).replace(" <", "<"); });
    else EL.forEach(k => { const s = stat(T.burns.map(b => b[k])); if (s.n) o[k] = s.mean.toFixed(s.d); });
    setB("observed", o); srcB = "photo";
  });
  let srcA = "typed", srcB = "typed";

  // ---- paste: the instrument's printout lines ("N=1 .27520 ..."), C Si Mn P S Al Cu Ni Cr Mo Ti V order ----
  function parsePaste(text) {
    const PR = ["C", "Si", "Mn", "P", "S", "Al", "Cu", "Ni", "Cr", "Mo", "Ti", "V"], main = {}, plain = [];
    String(text || "").split(/\r?\n/).forEach(line => {
      const m = /^\s*N\s*=\s*(\d+)\s+(.*)$/i.exec(line);
      const nums = (m ? m[2] : line).match(/-?\d*\.\d+|-?\d+(?:\.\d+)?/g) || [];
      if (m && nums.length >= 12 && !main[+m[1] - 1]) main[+m[1] - 1] = nums.slice(0, 12);
      else if (!m && nums.length >= 12) plain.push(nums);
    });
    let rows = Object.keys(main).sort((a, b) => a - b).map(i => main[i]);
    if (!rows.length) rows = plain;
    return rows.map(nums => { const r = {}; PR.forEach((k, j) => r[k] = nums[j]); return r; });
  }

  // ---- the page (A4, the "Spark burn-wise raw data sheet" format) ----
  function makePdf(rep) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
    const L = 33, R = 562, NAVY = [26, 74, 122], INK = [33, 37, 41], MUTED = [110, 117, 128], LINE = [150, 160, 172], HEAD = [233, 238, 245], SOFT = [244, 246, 249];
    const A1 = s => String(s == null ? "" : s).replace(/[^\x20-\x7E\xA0-\xFF±—–]/g, "").trim();
    const txt = (s, x, y, o) => { s = A1(s); if (s) doc.text(s, x, y, o); };
    const font = (sz, st, col) => { doc.setFont("helvetica", st || "normal"); doc.setFontSize(sz); doc.setTextColor(...(col || INK)); };
    const dots = (x1, x2, y) => { doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.setLineDashPattern([0.8, 1.6], 0); doc.line(x1, y, x2, y); doc.setLineDashPattern([], 0); };
    const box = (x, y, on) => { doc.setDrawColor(60, 60, 60); doc.setLineWidth(0.6); doc.rect(x, y - 6.6, 7, 7); if (on) { doc.setLineWidth(1.1); doc.line(x + 1.3, y - 3.2, x + 3, y - 1.2); doc.line(x + 3, y - 1.2, x + 6, y - 5.6); } };
    // title block
    font(8.5, "normal", MUTED); txt(`${rep.lab || "Laboratory"} · Internal record`, L, 37);
    font(15, "bold", NAVY); txt("OES RAW DATA SHEET — SPARK-WISE", L, 57);
    font(8.5, "normal", MUTED);
    const rf = (lab, val, y) => { const w = 44; doc.text(lab, R - w - 3, y, { align: "right" }); doc.setDrawColor(60, 60, 60); doc.setLineWidth(0.5); doc.line(R - w, y + 1.5, R, y + 1.5); font(8.5, "normal", INK); txt(val, R - w / 2, y, { align: "center" }); font(8.5, "normal", MUTED); };
    rf("Format No.:", rep.fmtNo, 46); rf("Sheet No.:", rep.sheetNo, 57.5);
    doc.setDrawColor(...NAVY); doc.setLineWidth(1.4); doc.line(L, 69, R, 69);
    // header fields, 3 a row
    const CX = [L, 214, 396], CW = 168;
    const field = (i, row, lab, val) => { const x = CX[i], y = 86 + row * 30; font(8, "normal", MUTED); txt(lab, x, y); font(9.5, "normal", INK); txt(val, x, y + 15.5); dots(x, x + CW, y + 20); };
    field(0, 0, "Sample ID / Heat No.", rep.sample); field(1, 0, "Grade", rep.grade); field(2, 0, "Date / Time of analysis", rep.stamp);
    field(0, 1, "Instrument ID", rep.instr); field(1, 1, "Analytical program / Method", rep.method); field(2, 1, "Argon purity / pressure", rep.argon);
    field(0, 2, "Last standardization (date / time)", rep.lastStd); field(2, 2, "Room temp. / RH", rep.room);
    font(8, "normal", MUTED); txt("Sample preparation", CX[1], 146);
    font(8.5, "normal", INK); box(CX[1], 160, rep.grind); txt("Grinding", CX[1] + 10, 160); box(CX[1] + 52, 160, rep.mill); txt("Milling", CX[1] + 62, 160);
    // table helper
    const colW = (R - L - 63) / EL.length;
    const table = (y0, head0, rows) => {   // rows: [{lab, cells:{k:text}, bold, fill, colors:{k:[r,g,b]}}]
      const RH = 20.1, ys = y0;
      doc.setFillColor(...HEAD); doc.rect(L, ys, R - L, RH, "F");
      rows.forEach((r, i) => { if (r.fill) { doc.setFillColor(...SOFT); doc.rect(L, ys + RH * (i + 1), R - L, RH, "F"); } });
      const H = RH * (rows.length + 1);
      doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
      for (let i = 0; i <= rows.length + 1; i++) doc.line(L, ys + RH * i, R, ys + RH * i);
      doc.line(L, ys, L, ys + H); doc.line(L + 63, ys, L + 63, ys + H);
      EL.forEach((k, j) => doc.line(L + 63 + colW * (j + 1), ys, L + 63 + colW * (j + 1), ys + H));
      doc.setDrawColor(...NAVY); doc.setLineWidth(0.9); doc.rect(L, ys, R - L, H);
      font(9, "bold", INK); txt(head0, L + 4, ys + 13.5);
      EL.forEach((k, j) => txt(k + " %", L + 63 + colW * (j + .5), ys + 13.5, { align: "center" }));
      rows.forEach((r, i) => {
        const y = ys + RH * (i + 1) + 13.5;
        font(9, r.bold ? "bold" : "normal", INK); txt(r.lab, L + 4, y);
        EL.forEach((k, j) => { const c = r.cells[k]; if (!c) return; font(c.length > 9 ? 7.6 : 8.4, r.bold ? "bold" : "normal", (r.colors && r.colors[k]) || INK); txt(c, L + 63 + colW * (j + .5), y, { align: "center" }); });
      });
      return ys + H;
    };
    // A
    font(9.5, "bold", INK); txt("A. Sample results — each spark (burn)", L, 182);
    const n = Math.max(4, rep.burns.length), S = {};
    EL.forEach(k => S[k] = stat(rep.burns.map(b => b[k])));
    const rowsA = Array.from({ length: n }, (_, i) => ({ lab: "Burn " + (i + 1), cells: Object.fromEntries(EL.map(k => [k, rep.burns[i] ? show(rep.burns[i][k]) : ""])) }))
      .concat([{ lab: "Mean", bold: true, fill: true, cells: Object.fromEntries(EL.map(k => [k, S[k].n ? fix(S[k].mean, S[k].d) : ""])) },
        { lab: "Std. dev.", fill: true, cells: Object.fromEntries(EL.map(k => [k, S[k].n > 1 ? fix(S[k].sd, Math.min(6, S[k].d + 1)) : ""])) },
        { lab: "RSD %", fill: true, cells: Object.fromEntries(EL.map(k => [k, S[k].n > 1 ? fix(S[k].rsd, 2) : ""])) }]);
    let y = table(191, "Burn", rowsA);
    font(8.5, "normal", MUTED); txt("Burns rejected (No. & reason):", L, y + 11);
    doc.setDrawColor(60, 60, 60); doc.setLineWidth(0.5); doc.line(L + 120, y + 12.5, L + 300, y + 12.5);
    font(8.5, "normal", INK); txt(rep.rejected, L + 124, y + 10.5);
    // B
    y += 33;
    const B = rep.crm || { certified: {}, observed: {}, limit: {} }, CB = crmRows(B);
    font(9.5, "bold", INK); txt("B. Control sample / CRM check", L, y);
    const xb = L + doc.getTextWidth("B. Control sample / CRM check") + 4;
    font(8.5, "normal", MUTED); txt("— CRM ID:", xb, y); doc.setDrawColor(60, 60, 60); doc.setLineWidth(0.5);
    const xi = xb + doc.getTextWidth("— CRM ID:") + 3; doc.line(xi, y + 1.5, xi + 50, y + 1.5);
    txt("Certificate No.:", xi + 56, y); const xc = xi + 56 + doc.getTextWidth("Certificate No.:") + 3; doc.line(xc, y + 1.5, xc + 50, y + 1.5);
    font(8.5, "normal", INK); txt(B.id, xi + 25, y - 1, { align: "center" }); txt(B.cert, xc + 25, y - 1, { align: "center" });
    const red = [194, 31, 31], green = [15, 122, 53];
    const rowsB = [
      { lab: "Certified", cells: Object.fromEntries(EL.map(k => [k, show(B.certified[k])])) },
      { lab: "Observed", cells: Object.fromEntries(EL.map(k => [k, show(B.observed[k])])) },
      { lab: "Difference", cells: CB.diff },
      { lab: "Limit (±)", cells: Object.fromEntries(EL.map(k => [k, show(B.limit[k])])) },
      { lab: "Status", bold: true, fill: true, cells: CB.status, colors: Object.fromEntries(EL.map(k => [k, CB.status[k] === "OK" ? green : red])) }];
    y = table(y + 9, "Parameter", rowsB);
    // check boxes
    y += 15;
    doc.setFillColor(...SOFT); doc.rect(L, y, R - L, 57, "F");
    const X2 = L + 274;
    font(8.5, "normal", INK);
    txt("Spark spot quality:", L + 9, y + 15); let x = L + 9 + doc.getTextWidth("Spark spot quality:") + 5;
    box(x, y + 15, rep.spot === "good"); txt("Good", x + 10, y + 15); x += 10 + doc.getTextWidth("Good") + 6;
    box(x, y + 15, rep.spot === "porous"); txt("Porous / irregular (re-", x + 10, y + 15); txt("prepared)", L + 9, y + 26);
    txt("Result reported:", X2, y + 15); x = X2 + doc.getTextWidth("Result reported:") + 5; box(x, y + 15, rep.meanRep); txt("Mean of accepted burns", x + 10, y + 15);
    txt("Repeat analysis required:", L + 9, y + 44); x = L + 9 + doc.getTextWidth("Repeat analysis required:") + 5;
    box(x, y + 44, rep.repeat === "yes"); txt("Yes", x + 10, y + 44); x += 10 + doc.getTextWidth("Yes") + 6; box(x, y + 44, rep.repeat === "no"); txt("No", x + 10, y + 44);
    txt("Entered in LIMS / report:", X2, y + 44); x = X2 + doc.getTextWidth("Entered in LIMS / report:") + 5; box(x, y + 44, rep.lims); txt("Yes  Report No.", x + 10, y + 44);
    x += 10 + doc.getTextWidth("Yes  Report No.") + 3; doc.setDrawColor(60, 60, 60); doc.line(x, y + 45.5, Math.max(x + 40, Math.min(R - 4, x + 4 + doc.getTextWidth(A1(rep.reportNo)))), y + 45.5); txt(rep.reportNo, x + 2, y + 43.5);
    // remarks
    y += 73; font(9, "bold", INK); txt("Remarks", L, y);
    const rem = doc.splitTextToSize(A1(rep.remarks || ""), R - L - 4).slice(0, 2);
    font(9, "normal", INK); rem.forEach((l, i) => txt(l, L + 2, y + 21 + i * 19)); dots(L, R, y + 24); dots(L, R, y + 43);
    // signatures (bottom)
    const ys = 783;
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.6); doc.line(L, ys, 280, ys); doc.line(316, ys, R, ys);
    font(9, "normal", INK); txt([rep.by, rep.by ? rep.stamp : ""].filter(Boolean).join("  /  "), L, ys - 5); txt(rep.checkBy, 316, ys - 5);
    font(9, "bold", INK); txt("Analysed by", L, ys + 12); txt("Checked by", 316, ys + 12);
    font(8.5, "normal", MUTED); txt("Name / Date / Time", L, ys + 25); txt("Name / Date / Time", 316, ys + 25);
    font(6.3, "normal", [150, 150, 150]);
    txt("Moltrix - values " + (rep.src || "entered manually") + "; date / time = when the sheet was made", R, 78, { align: "right" });
    return doc;
  }
  const fileName = rep => "SPECTRO_" + String(rep.sample || "Sample").replace(/[^\w.-]+/g, "_") + "_" + rep.iso.replace(/[-:]/g, "").replace("T", "_") + ".pdf";
  function open(rep) {
    if (!rep.v) rep = fromOld(rep);
    showPdfPreview(makePdf(rep), fileName(rep), "SPECTRO - " + (rep.sample || "") + " " + rep.stamp);
  }
  function fromOld(r) {        // a report kept by the old "CRM Report" (13 elements, no sheet fields)
    return { v: 2, stamp: r.stamp, iso: r.iso, lab: r.company || "", sample: (r.ids || []).filter(Boolean).join(" "), method: r.working || r.group || "",
      burns: (r.runs || []).map(x => { const o = {}; EL.forEach(k => o[k] = x[k] != null ? x[k] : ""); return o; }), crm: { certified: {}, observed: {}, limit: {} }, meanRep: true, src: "entered manually" };
  }

  // ---- saved reports ----
  function renderList() {
    const L = listLoad();
    $("crmCount").textContent = L.length ? `(${L.length})` : "";
    $("crmList").innerHTML = L.length ? L.map((r, i) => `<div class="btnRow" style="align-items:center;gap:8px;flex-wrap:wrap">
        <span style="flex:1;min-width:160px">${esc(r.stamp)}  ·  ${esc(r.v ? (r.sample || "-") + (r.grade ? " · " + r.grade : "") : (r.group || "old CRM report"))}  ·  ${(r.burns || r.runs || []).length} burn(s)</span>
        <button class="secondary" type="button" data-open="${i}">📄 PDF</button>
        <button class="secondary" type="button" data-del="${i}">🗑️</button></div>`).join("") : "—";
  }
  $("crmList").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const L = listLoad();
    if (b.dataset.open != null) { const r = L[+b.dataset.open]; if (r) open(r); }
    if (b.dataset.del != null) { const i = +b.dataset.del; if (L[i] && confirm("Delete the report of " + L[i].stamp + "?")) { L.splice(i, 1); listSave(L); renderList(); } }
  });

  // ---- header fields (kept for the next sheet) ----
  const F = { crmLab: "lab", crmFmt: "fmtNo", crmSheet: "sheetNo", crmGrade: "grade", crmInstr: "instr", crmMethod: "method", crmArgon: "argon", crmStd: "lastStd",
    crmRoom: "room", crmBy: "by", crmCheckBy: "checkBy", crmCrmId: "crmId", crmCert: "cert" };
  function readHead() {
    if (!$("crmLab").value.trim() && typeof COMPANY !== "undefined" && COMPANY.name) $("crmLab").value = COMPANY.name + " - QAD-SMS";
    Object.keys(F).forEach(id => form[F[id]] = $(id).value.trim());
    form.grind = $("crmGrind").checked; form.mill = $("crmMill").checked; saveForm();
  }
  Object.keys(F).forEach(id => { $(id).value = form[F[id]] || ""; $(id).addEventListener("change", readHead); });
  $("crmGrind").checked = !!form.grind; $("crmMill").checked = !!form.mill;
  ["crmGrind", "crmMill"].forEach(id => $(id).addEventListener("change", readHead));
  $("crmCrmId").addEventListener("change", crmPick);

  // ---- make ----
  $("crmMakeBtn").addEventListener("click", () => {
    readHead();
    const burns = readGrid(), bad = [];
    burns.forEach((r, i) => EL.forEach(k => { if (r[k] && num(r[k]) === null) bad.push(`Burn ${i + 1} ${k}`); }));
    if (!burns.some(r => EL.some(k => num(r[k]) !== null))) { alert("Enter the readings of at least one burn (or fill them from the spectro photo)."); return; }
    if (bad.length) { alert("These are not numbers:\n" + bad.slice(0, 12).join(", ")); return; }
    if (!$("crmSample").value.trim() && !confirm("Sample ID / Heat No. is empty. Make the sheet anyway?")) return;
    const B = readB();
    const now = new Date(), p2 = x => String(x).padStart(2, "0");
    const stamp = `${p2(now.getDate())}-${p2(now.getMonth() + 1)}-${now.getFullYear()} ${p2(now.getHours())}:${p2(now.getMinutes())}`;
    const iso = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}T${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`;
    const src = srcA === "photo" || srcB === "photo" ? "read from the spectrometer photo and checked" : "entered manually";
    const rep = { v: 2, stamp, iso, src, lab: form.lab, fmtNo: form.fmtNo, sheetNo: form.sheetNo, sample: $("crmSample").value.trim(), grade: form.grade,
      instr: form.instr, method: form.method, argon: form.argon, lastStd: form.lastStd, grind: form.grind, mill: form.mill, room: form.room,
      burns, rejected: $("crmRej").value.trim(), crm: { id: form.crmId, cert: form.cert, certified: B.certified, observed: B.observed, limit: B.limit },
      spot: $("crmSpot").value, meanRep: $("crmMeanRep").checked, repeat: $("crmRepeat").value, lims: $("crmLims").checked, reportNo: $("crmReportNo").value.trim(),
      remarks: $("crmRemarks").value.trim(), by: form.by, checkBy: form.checkBy };
    crmKeep(form.crmId, form.cert, B);
    const L = listLoad(); L.unshift(rep);
    if (listSave(L)) {
      renderList();
      document.querySelectorAll("#crmGridBody input").forEach(i => i.value = "");
      document.querySelectorAll('#crmBBody input[data-b="observed"]').forEach(i => i.value = "");
      ["crmSample", "crmRej", "crmReportNo", "crmRemarks", "crmPaste"].forEach(id => $(id).value = "");
      $("crmPhotoASt").textContent = ""; $("crmPhotoBSt").textContent = ""; srcA = srcB = "typed"; live(); liveB();
    }
    open(rep);
  });
  $("crmRuns").addEventListener("change", () => { form.runs = +$("crmRuns").value; saveForm(); buildGrid(true); });
  $("crmGridBody").addEventListener("input", () => { live(); });
  $("crmBBody").addEventListener("input", liveB);
  $("crmPasteBtn").addEventListener("click", () => {
    const rows = parsePaste($("crmPaste").value);
    if (!rows.length) { alert("No readings found in the pasted text."); return; }
    setGrid(rows);
  });
  buildGrid(false); buildB(); crmList(); crmPick(); liveB(); renderList();
  window._crmTest = { parseTable, stat, crmRows, makePdf, parsePaste, show };
})();
