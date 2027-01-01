/* ===================== STOCK LOT CALCULATOR (Stock → 📐 Stock Lot Calculator, 03-Dec-2026) =====================
   The 6 heap shapes of the "Stock Lot Volume & Weight Calculation" sheet: choose the shape, enter the measurements
   (metres) and the density (T/M³); volume and weight are worked out with the sheet's own formulas and constants.
   Lots can be added to a list (one heap split into parts = one lot per part) and the list downloaded as a PDF with the
   sign-off lines. The list is kept on this device. ===== */
(function stockLot() {
  const $ = id => document.getElementById(id);
  if (!$("slShape")) return;
  const MAT = [["Sponge Iron Lumps", 1.79], ["Sponge Iron Fines", 2.26], ["Sponge Iron Pellets", 2.00], ["Other", null]];
  const LS_LIST = "stockLotList", LS_FORM = "stockLotForm", LS_DENS = "stockLotDens";
  // 03-Dec-2026: the densities change from time to time - the list shows names only; choosing a material fills the
  // density last entered for it on this device (the sheet's value the first time)
  const densLoad = () => { try { return JSON.parse(localStorage.getItem(LS_DENS) || "{}") || {}; } catch (e) { return {}; } };
  const densKeep = () => { const i = +$("slMat").value, v = n($("slDens").value); if (i === MAT.length - 1 || v === null) return; const D = densLoad(); D[MAT[i][0]] = v; try { localStorage.setItem(LS_DENS, JSON.stringify(D)); } catch (e) {} };
  const n = v => { const x = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(x) ? x : null; };
  const g = x => String(+(+x).toFixed(4));           // a measurement as typed, no trailing zeros
  const f3 = x => (+x).toFixed(3);
  const fW = (W, k) => { const s = String(+(+W).toFixed(6)); return k && (s.split(".")[1] || "").length > 3 ? s : f3(W); };      // a known weight is shown as it was entered (0.05205, not 0.052), so that weight / volume can be checked by hand
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");

  // ---- shapes: fields, diagram, calculation (lines = the formula with the numbers put in) ----
  const SH = {
    1: { name: "Rectangular heap, flat top (Frustum)", f: [["A", "Base length"], ["B", "Base width"], ["a", "Top length"], ["b", "Top width"], ["h", "Vertical height"]],
      calc(m) {
        const { A, B, a, b, h } = m; if ([A, B, a, b, h].some(v => v === null)) return null;
        const Am = ((A + a) / 2) * ((B + b) / 2), V = h / 6 * (A * B + a * b + 4 * Am);
        return { V, lines: [
          ["Am = ((A + a) / 2) × ((B + b) / 2)", `((${g(A)} + ${g(a)}) / 2) × ((${g(B)} + ${g(b)}) / 2)`, f3(Am) + " m²"],
          ["V = h / 6 × [A×B + a×b + 4×Am]", `${g(h)} / 6 × [${g(A)}×${g(B)} + ${g(a)}×${g(b)} + 4×${f3(Am)}]`, f3(V) + " m³"]],
          full: `[${g(h)}/6 × (${g(A)}×${g(B)} + ${g(a)}×${g(b)} + 4×((${g(A)}+${g(a)})/2)×((${g(B)}+${g(b)})/2))]` };
      } },
    2: { name: "Ridge / roof heap (sharp top line)", f: [["A", "Base length"], ["B", "Base width"], ["a", "Ridge length (0 = pointed)"], ["h", "Vertical height"]],
      calc(m) {
        const { A, B, a, h } = m; if ([A, B, a, h].some(v => v === null)) return null;
        const V = h * B * (2 * A + a) / 6;
        return { V, lines: [["V = h × B × (2A + a) / 6", `${g(h)} × ${g(B)} × (2×${g(A)} + ${g(a)}) / 6`, f3(V) + " m³"]],
          full: `[${g(h)} × ${g(B)} × (2×${g(A)} + ${g(a)}) / 6]` };
      } },
    3: { name: "Cone (round heap, pointed top)", f: [["D", "Base diameter"], ["C", "or Base circumference"], ["h", "Vertical height"]],
      calc(m) {
        const { D, C, h } = m; if (h === null || (D === null && C === null)) return null;
        if (D !== null) { const V = 0.2618 * D * D * h; return { V, lines: [["V = 0.2618 × D² × h", `0.2618 × ${g(D)}² × ${g(h)}`, f3(V) + " m³"]], full: `[0.2618 × ${g(D)}² × ${g(h)}]` }; }
        const V = 0.02653 * C * C * h; return { V, lines: [["V = 0.02653 × C² × h", `0.02653 × ${g(C)}² × ${g(h)}`, f3(V) + " m³"]], full: `[0.02653 × ${g(C)}² × ${g(h)}]` };
      } },
    4: { name: "Truncated cone (round heap, flat top)", f: [["D1", "Base diameter"], ["D2", "Top diameter"], ["C1", "or Base circumference"], ["C2", "or Top circumference"], ["h", "Vertical height"]],
      calc(m) {
        const { D1, D2, C1, C2, h } = m; if (h === null) return null;
        const byD = D1 !== null && D2 !== null, byC = C1 !== null && C2 !== null; if (!byD && !byC) return null;
        const R = byD ? D1 / 2 : C1 / 6.2832, r = byD ? D2 / 2 : C2 / 6.2832, V = 1.0472 * h * (R * R + R * r + r * r);
        const rs = byD ? [`${g(D1)} / 2`, `${g(D2)} / 2`] : [`${g(C1)} / 6.2832`, `${g(C2)} / 6.2832`];
        return { V, lines: [[byD ? "R = D1 / 2" : "R = C1 / 6.2832", rs[0], f3(R) + " m"], [byD ? "r = D2 / 2" : "r = C2 / 6.2832", rs[1], f3(r) + " m"],
          ["V = 1.0472 × h × (R² + R×r + r²)", `1.0472 × ${g(h)} × (${f3(R)}² + ${f3(R)}×${f3(r)} + ${f3(r)}²)`, f3(V) + " m³"]],
          full: `[1.0472 × ${g(h)} × (${f3(R)}² + ${f3(R)}×${f3(r)} + ${f3(r)}²)]` };
      } },
    5: { name: "Box / bay (between walls, level top)", f: [["L", "Length"], ["W", "Width"], ["H", "Height"]],
      calc(m) {
        const { L, W, H } = m; if ([L, W, H].some(v => v === null)) return null;
        const V = L * W * H; return { V, lines: [["V = L × W × H", `${g(L)} × ${g(W)} × ${g(H)}`, f3(V) + " m³"]], full: `[${g(L)} × ${g(W)} × ${g(H)}]` };
      } },
    6: { name: "Irregular heap (grid method)", f: [["s", "Grid size"]], grid: true,
      calc(m) {
        const s = m.s; if (s === null) return null;
        const rows = (m.rows || []).filter(r => r.some(v => v !== null));
        if (!rows.length) return null;
        let V = 0; const parts = [];
        const lines = [["s² = s × s", `${g(s)} × ${g(s)}`, f3(s * s) + " m²"]];
        rows.forEach((r, i) => {
          const hs = r.map(v => v === null ? 0 : v), avg = (hs[0] + hs[1] + hs[2] + hs[3]) / 4, v = s * s * avg;
          V += v; parts.push(`${g(s)}²×(${hs.map(g).join("+")})/4`);
          lines.push([`Square ${i + 1}: s² × (h1+h2+h3+h4)/4`, `${f3(s * s)} × (${hs.map(g).join(" + ")}) / 4`, f3(v) + " m³"]);
        });
        lines.push(["V = sum of all squares", "", f3(V) + " m³"]);
        return { V, lines, full: `[${parts.join(" + ")}]` };
      } },
    // 03-Dec-2026: heap against a wall - one side vertical; the volume is the same frustum formula as shape 1
    7: { name: "Heap against a wall (one vertical side)", f: [["A", "Base length"], ["B", "Base width"], ["a", "Top length"], ["b", "Top width"], ["h", "Vertical height"]],
      calc(m) { return SH[1].calc(m); } }
  };
  // simple line drawings of each shape with its letters
  const SVG = {
    1: `<polygon points="20,120 200,120 240,95 60,95" class="b"/><polygon points="70,60 160,60 185,45 95,45" class="t"/><path d="M20,120 70,60 M200,120 160,60 M240,95 185,45 M60,95 95,45" class="e"/>
        <path d="M128,52 128,108" class="d"/><text x="110" y="136">A</text><text x="225" y="115">B</text><text x="110" y="40">a</text><text x="176" y="58">b</text><text x="133" y="86">h</text>`,
    2: `<polygon points="20,120 200,120 240,95 60,95" class="b"/><path d="M20,120 80,55 M200,120 160,55 M240,95 160,55 M60,95 80,55 M80,55 160,55" class="e"/>
        <path d="M120,55 120,108" class="d"/><text x="110" y="136">A</text><text x="225" y="115">B</text><text x="112" y="48">a</text><text x="125" y="86">h</text>`,
    3: `<ellipse cx="130" cy="112" rx="100" ry="18" class="b"/><path d="M30,112 130,30 230,112" class="e"/><path d="M130,30 130,112" class="d"/><path d="M30,112 230,112" class="d"/>
        <text x="160" y="108">D</text><text x="226" y="136">C</text><text x="136" y="78">h</text>`,
    4: `<ellipse cx="130" cy="112" rx="100" ry="18" class="b"/><ellipse cx="130" cy="45" rx="45" ry="9" class="t"/><path d="M30,112 85,45 M230,112 175,45" class="e"/>
        <path d="M130,45 130,112" class="d"/><text x="160" y="108">D1</text><text x="150" y="38">D2</text><text x="136" y="82">h</text>`,
    5: `<path d="M20,40 20,120 220,120 220,40" class="w"/><rect x="28" y="62" width="184" height="56" class="b"/><path d="M205,62 205,118" class="d"/>
        <text x="110" y="136">L</text><text x="226" y="100">W</text><text x="190" y="94">H</text>`,
    7: `<polygon points="14,22 50,4 50,104 14,122" class="w2"/>` + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `<path d="M14,${32 + i * 10} 50,${14 + i * 10}" class="g"/>`).join("") +
        `<polygon points="20,120 200,120 240,95 56,95" class="b"/><polygon points="20,62 130,62 158,46 48,46" class="t"/>
        <path d="M20,120 20,62 M200,120 130,62 M240,95 158,46" class="e"/><path d="M56,95 48,46" class="d"/>
        <path d="M92,54 92,112" class="d"/><text x="110" y="137">A</text><text x="226" y="116">B</text><text x="80" y="40">a</text><text x="150" y="62">b</text><text x="97" y="90">h</text><text x="0" y="16">wall</text>`,
    6: `<path d="M20,120 C60,40 110,70 140,50 C180,30 220,90 240,120 Z" class="b"/>` +
        [40, 80, 120, 160, 200].map(x => `<path d="M${x},40 ${x},120" class="g"/>`).join("") + [60, 80, 100].map(y => `<path d="M20,${y} 240,${y}" class="g"/>`).join("") +
        `<text x="56" y="136">s</text><text x="96" y="136">s</text>`
  };

  // ---- form state ----
  let st = { shape: "1", mat: "0", dens: "1.79", wt: "", lot: "", date: "", m: {}, rows: [["", "", "", ""], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""]] };
  try { const s = JSON.parse(localStorage.getItem(LS_FORM) || "null"); if (s && SH[s.shape]) st = Object.assign(st, s); } catch (e) {}
  const save = () => { try { localStorage.setItem(LS_FORM, JSON.stringify(st)); } catch (e) {} };
  const listLoad = () => { try { return JSON.parse(localStorage.getItem(LS_LIST) || "[]"); } catch (e) { return []; } };
  const listSave = L => { try { localStorage.setItem(LS_LIST, JSON.stringify(L)); } catch (e) {} };

  $("slShape").innerHTML = Object.keys(SH).map(k => `<option value="${k}">${k}. ${esc(SH[k].name)}</option>`).join("");
  $("slMat").innerHTML = MAT.map((x, i) => `<option value="${i}">${esc(x[0])}</option>`).join("");

  function measures() {
    const sh = SH[st.shape], m = {};
    sh.f.forEach(([k]) => { m[k] = n(st.m[k]); });
    if (sh.grid) m.rows = st.rows.map(r => r.map(n));
    return m;
  }
  function material() { const i = +st.mat; return i === MAT.length - 1 ? ($("slMatOther").value.trim() || "Other") : MAT[i][0]; }
  function buildFields() {
    const sh = SH[st.shape];
    $("slDiagram").innerHTML = `<svg viewBox="0 0 260 145" role="img" aria-label="${esc(sh.name)}">${SVG[st.shape]}</svg>`;
    $("slFields").innerHTML = sh.f.map(([k, lbl]) => `<div><label for="slF_${k}">${esc(k)} (m) · ${esc(lbl)}</label>
      <input type="number" inputmode="decimal" step="any" min="0" id="slF_${k}" data-k="${k}" value="${esc(st.m[k] == null ? "" : st.m[k])}"></div>`).join("");
    const gw = $("slGridWrap"); gw.classList.toggle("hidden", !sh.grid);
    if (sh.grid) {
      $("slGridBody").innerHTML = st.rows.map((r, i) => `<tr><td>${i + 1}</td>${r.map((v, j) => `<td><input type="number" inputmode="decimal" step="any" min="0" data-r="${i}" data-c="${j}" value="${esc(v)}" aria-label="Square ${i + 1} h${j + 1}"></td>`).join("")}<td data-avg="${i}"></td><td data-vol="${i}"></td></tr>`).join("");
    }
  }
  // 31-Dec-2026 (user): a known weight gives the density (weight / volume). While the weight box is filled it decides; typing a density empties it again. st.dens stays the density
  // entered by hand: a density worked out is never kept for the material by itself
  const known = () => { const w = n(st.wt); return w !== null && w > 0 ? w : null; };
  const densOf = r => { const w = known(); if (w === null) return n(st.dens); return r && r.V > 0 ? w / r.V : null; };
  const weightOf = (r, d) => { const w = known(); return w !== null ? w : r.V * d; };
  function render() {
    const sh = SH[st.shape], m = measures(), r = sh.calc(m), kw = known(), d = densOf(r);
    if (kw !== null) $("slDens").value = d === null ? "" : g(d);
    if (sh.grid) {
      const s = m.s;
      st.rows.forEach((row, i) => {
        const hs = row.map(n), any = hs.some(v => v !== null), avg = any ? hs.reduce((a, v) => a + (v || 0), 0) / 4 : null;
        const a = document.querySelector(`#slGridBody [data-avg="${i}"]`), v = document.querySelector(`#slGridBody [data-vol="${i}"]`);
        if (a) a.textContent = avg === null ? "" : f3(avg);
        if (v) v.textContent = avg === null || s === null ? "" : f3(s * s * avg);
      });
    }
    const out = $("slResult");
    if (!r) { out.innerHTML = ""; $("slAdd").disabled = true; return; }
    const W = d === null ? null : weightOf(r, d);
    out.innerHTML = `<div class="scMM">${r.lines.map(([fm, num, res]) => `<div class="slLine"><b>${esc(fm)}</b>${num ? `<span>= ${esc(num)}</span>` : ""}<span>= <b>${esc(res)}</b></span></div>`).join("")}
        ${W === null ? "" : kw !== null ? `<div class="slLine"><b>Density = Weight / V</b><span>= ${fW(W, 1)} / ${f3(r.V)}</span><span>= <b>${g(d)} T/M³</b></span></div>` : `<div class="slLine"><b>Stock Weight = V × Density</b><span>= ${f3(r.V)} × ${g(d)}</span><span>= <b>${f3(W)} MT</b></span></div>
        <div class="slLine slFull"><span>${esc(r.full)} × ${g(d)}</span></div>`}</div>
      <div class="scBig"><span>Volume</span><b>${f3(r.V)} m³</b>${W === null ? "" : `${kw !== null ? `<span>Density</span><b>${g(d)} T/M³</b>` : ""}<span>Stock Weight</span><b>${fW(W, kw !== null)} MT</b>`}</div>`;
    $("slAdd").disabled = W === null;
  }
  function renderList() {
    const L = listLoad(), box = $("slList");
    $("slListWrap").classList.toggle("hidden", !L.length);
    if (!L.length) { box.innerHTML = ""; return; }
    const tot = L.reduce((a, x) => a + x.W, 0), byMat = {};
    L.forEach(x => { byMat[x.mat] = (byMat[x.mat] || 0) + x.W; });
    box.innerHTML = `<div class="tableScroll"><table class="matrixTable"><tr><th>#</th><th>Lot No.</th><th>Material</th><th>Shape</th><th>Volume (m³)</th><th>Density</th><th>Weight (MT)</th><th></th></tr>
      ${L.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.lot || "-")}</td><td>${esc(x.mat)}</td><td>${esc(x.shape)}. ${esc(SH[x.shape].name)}</td><td>${f3(x.V)}</td><td>${g(x.d)}</td><td><b>${fW(x.W, x.wk)}</b></td>
        <td><button type="button" class="slDel" data-del="${i}" aria-label="Remove">✕</button></td></tr>`).join("")}
      ${Object.keys(byMat).length > 1 ? Object.keys(byMat).map(k => `<tr><td></td><td colspan="5">${esc(k)}</td><td><b>${f3(byMat[k])}</b></td><td></td></tr>`).join("") : ""}
      <tr><td></td><td colspan="5"><b>Total</b></td><td><b>${f3(tot)}</b></td><td></td></tr></table></div>`;
  }

  // ---- events ----
  function syncHead() {
    st.shape = $("slShape").value; st.mat = $("slMat").value; if (known() === null) st.dens = $("slDens").value; st.lot = $("slLot").value; st.date = $("slDate").value;
    $("slMatOtherWrap").classList.toggle("hidden", +st.mat !== MAT.length - 1);
  }
  $("slShape").addEventListener("change", () => { syncHead(); buildFields(); render(); save(); });
  $("slMat").addEventListener("change", () => {
    const m = MAT[+$("slMat").value], kept = densLoad()[m[0]], d = kept != null ? kept : m[1];
    if (d !== null) { st.dens = g(d); if (known() === null) $("slDens").value = st.dens; }
    syncHead(); render(); save();
  });
  $("slWt").addEventListener("input", () => { st.wt = $("slWt").value; if (known() === null) $("slDens").value = st.dens; render(); save(); });
  ["slDens", "slLot", "slDate", "slMatOther"].forEach(id => $(id).addEventListener("input", () => { if (id === "slDens") { st.wt = ""; $("slWt").value = ""; } syncHead(); render(); save(); if (id === "slDens") densKeep(); }));
  $("slFields").addEventListener("input", e => { const k = e.target.dataset.k; if (!k) return; st.m[k] = e.target.value; render(); save(); });
  $("slGridBody").addEventListener("input", e => { const r = e.target.dataset.r, c = e.target.dataset.c; if (r == null) return; st.rows[+r][+c] = e.target.value; render(); save(); });
  $("slGridAdd").addEventListener("click", () => { st.rows.push(["", "", "", ""]); buildFields(); render(); save(); });
  $("slClear").addEventListener("click", () => { st.m = {}; st.wt = ""; $("slWt").value = ""; $("slDens").value = st.dens; st.rows = [["", "", "", ""], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""]]; buildFields(); render(); save(); });
  $("slAdd").addEventListener("click", () => {
    const sh = SH[st.shape], m = measures(), r = sh.calc(m), d = densOf(r); if (!r || d === null) return;
    const meas = sh.grid ? { s: m.s, rows: m.rows.filter(x => x.some(v => v !== null)) } : Object.fromEntries(sh.f.map(([k]) => [k, m[k]]).filter(x => x[1] !== null));
    const L = listLoad();
    L.push({ lot: st.lot.trim(), mat: material(), date: st.date, shape: st.shape, meas, d, V: r.V, W: weightOf(r, d), wk: known() !== null ? 1 : 0, lines: r.lines, full: r.full });
    listSave(L); renderList();
    if (window.mzToast) window.mzToast("Lot added");
  });
  $("slList").addEventListener("click", e => { const b = e.target.closest("[data-del]"); if (!b) return; const L = listLoad(); L.splice(+b.dataset.del, 1); listSave(L); renderList(); });
  $("slListClear").addEventListener("click", () => { if (!confirm("Remove all lots from the list?")) return; listSave([]); renderList(); });
  $("slPdf").addEventListener("click", pdf);

  // ---- PDF: one lot = one page (as the sheet). 31-Dec-2026 (user): several lots stand under each other, as many as a page holds, with the summary below - not a page for each ----
  function pdf() {
    const L = listLoad(); if (!L.length) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight(), M = 36;
    const dt = iso => iso ? iso.split("-").reverse().join("-") : "";
    const head = title => {
      doc.setDrawColor(60); doc.setLineWidth(0.6); doc.rect(M, 24, pw - 2 * M, 40);
      let logo = false; try { const a = coDrawIn(doc, "gp", M + 6, 28, 130, 32), b = coDrawIn(doc, "logo", pw - M - 136, 28, 130, 32, true); logo = a || b; } catch (e) {}   // group logo left, company logo right
      doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(20, 20, 20);
      try { if (COMPANY.name) coFitText(doc, COMPANY.name, pw / 2, 49, pw - 2 * M - (logo ? 288 : 16), "center"); } catch (e) {}
      doc.rect(M, 64, pw - 2 * M, 20); doc.setFontSize(11.5); doc.text(title, pw / 2, 78, { align: "center" });
      return 84;
    };
    const signs = () => {
      const y = ph - 70, w = (pw - 2 * M) / 3;
      doc.setFont("helvetica", "bold"); doc.setFontSize(9);
      ["PRODUCTION MANAGER", "QAD MANAGER", "SMS GM"].forEach((t, i) => {
        const x = M + w * i + w / 2; doc.line(x - 70, y, x + 70, y); doc.text(t, x, y + 13, { align: "center" });
      });
    };
    // the PDF's built-in font has no ² / ³: written as ^2 / ^3
    const sup = v => typeof v === "string" ? v.replace(/²/g, "^2").replace(/³/g, "^3") : v && typeof v === "object" && typeof v.content === "string" ? Object.assign({}, v, { content: sup(v.content) }) : v;
    const fix = rows => rows && rows.map(r => r.map(sup));
    const tbl = (startY, body, opts) => doc.autoTable(Object.assign({ startY, theme: "grid", margin: { left: M, right: M },
      styles: { fontSize: 9, cellPadding: 4, lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20, overflow: "linebreak" } }, opts || {}, { body: fix(body), head: fix(opts && opts.head) }));
    // 31-Dec-2026 / 01-Jan-2027 (user): every lot type is drawn on the page with its own measurements (a box with its length, width and height); lots with the same shape and measurements share one drawing
    const cm = v => v > 0 && v < 1 ? g(v * 100) + " cm" : g(v) + " m";
    let FS = 9.5;
    const ink = () => { doc.setDrawColor(20); doc.setFillColor(20, 20, 20); doc.setTextColor(20, 20, 20); doc.setFont("helvetica", "bold"); doc.setFontSize(FS); };
    const ln = (p, q, lw, dash) => { doc.setLineWidth(lw); doc.setLineDashPattern(dash ? [3, 2.5] : [], 0); doc.line(p[0], p[1], q[0], q[1]); doc.setLineDashPattern([], 0); };
    const dim = (p, q, dash) => { ink(); const [ax, ay] = p, [bx, by] = q, n1 = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / n1, uy = (by - ay) / n1, k1 = Math.min(1, n1 / 18); ln(p, q, 0.6, dash); [[ax, ay, 1], [bx, by, -1]].forEach(([px, py, k]) => { const e = k * 7 * k1; doc.triangle(px, py, px + e * ux - uy * 2.6, py + e * uy + ux * 2.6, px + e * ux + uy * 2.6, py + e * uy - ux * 2.6, "F"); if (!dash) ln([px - uy * 4.5, py + ux * 4.5], [px + uy * 4.5, py - ux * 4.5], 0.6); }); };
    const lab = (s, x, y, al) => { ink(); const w = doc.getTextWidth(s), x0 = al === "center" ? x - w / 2 : x; doc.setFillColor(255, 255, 255); doc.rect(x0 - 1.5, y - 8, w + 3, 10.5, "F"); ink(); doc.text(s, x0, y); };
    // heaps with straight sides (shapes 1, 2, 5, 7): base A × B, top a × b standing at x0, y0 over the base; edges behind are dashed
    const drawStraight = (x, y, w, h, it) => {
      const m = it.meas, k = it.shape, v = k === "5" ? { A: m.L, B: m.W, a: m.L, b: m.W, h: m.H } : k === "2" ? { A: m.A, B: m.B, a: m.a, b: 0, h: m.h } : m, same = (p, q) => Math.abs(p - q) < 1e-9, wall = k !== "7" ? "" : same(v.A, v.a) ? "back" : "left";      /* the wall stands at the side that does not slope: full length on top = the long side is at the wall */
      const LX = Math.max(v.A, v.a), LY = Math.max(v.B, v.b), mx = Math.max(LX, LY, v.h) || 1, lo = w < 300 ? 0.45 : 0.28, fac = z => z > 0 ? Math.max(z / mx, lo) / z : 0, fx = fac(LX), fy = fac(LY), fz = fac(v.h), A = v.A * fx, a = v.a * fx, B = v.B * fy, b = v.b * fy, H = v.h * fz, KX = 0.42, KY = 0.34;
      const xa = wall === "left" ? 0 : (A - a) / 2, ya = wall === "back" ? B - b : (B - b) / 2, V = [[0, 0, 0], [A, 0, 0], [A, B, 0], [0, B, 0], [xa, ya, H], [xa + a, ya, H], [xa + a, ya + b, H], [xa, ya + b, H]], raw = V.map(p => [p[0] + p[1] * KX, -p[2] - p[1] * KY]);
      const X = raw.map(p => p[0]), Y = raw.map(p => p[1]), x1 = Math.min(...X), x2 = Math.max(...X), y1 = Math.min(...Y), y2 = Math.max(...Y), mg = { l: wall === "left" ? 26 : 14, r: FS * 7.8, t: wall === "back" ? 42 : k === "5" ? 10 : 26, b: 32 }, s = Math.min((w - mg.l - mg.r) / (x2 - x1), (h - mg.t - mg.b) / (y2 - y1)), ox = x + mg.l + (w - mg.l - mg.r - (x2 - x1) * s) / 2 - x1 * s, oy = y + mg.t + (h - mg.t - mg.b - (y2 - y1) * s) / 2 - y1 * s;
      const P = (X1, Y1, Z1) => [ox + (X1 + Y1 * KX) * s, oy - (Z1 + Y1 * KY) * s], Q = V.map(p => P(...p)), up = p => [p[0], p[1] - 17];
      if (wall) { const c = wall === "back" ? [P(0, B, 0), P(A, B, 0), up(P(A, B, H)), up(P(0, B, H))] : [P(0, 0, 0), P(0, B, 0), up(P(0, B, H)), up(P(0, 0, H))], at = (u, z) => [0, 1].map(i => (c[0][i] * (1 - u) + c[1][i] * u) * (1 - z) + (c[3][i] * (1 - u) + c[2][i] * u) * z), wl = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]), hl = c[0][1] - c[3][1], sl = hl / wl, N = Math.max(4, Math.round((wl + hl) / 9));
        doc.setDrawColor(150); for (let i = 0; i <= N; i++) { const u0 = -sl + (1 + sl) * i / N, z0 = u0 < 0 ? -u0 / sl : 0, z1 = Math.min(1, (1 - u0) / sl); if (z1 > z0) ln(at(u0 + z0 * sl, z0), at(u0 + z1 * sl, z1), 0.35); } doc.setDrawColor(90); c.forEach((p, i) => ln(p, c[(i + 1) % 4], 0.8)); const q = wall === "back" ? [c[3][0] - 4, c[3][1] + 11] : [c[3][0] - 4, c[3][1] + 4]; ink(); doc.setFontSize(8); doc.text("Wall", q[0], q[1], { align: "right" }); }
      const F = [[0, 1, 5, 4, 246], [1, 2, 6, 5, 226], [2, 3, 7, 6, 240], [3, 0, 4, 7, 240], [4, 5, 6, 7, 236], [3, 2, 1, 0, 240]], vis = F.map(q => { let z = 0; for (let i = 0; i < 4; i++) { const p = Q[q[i]], r = Q[q[(i + 1) % 4]]; z += p[0] * r[1] - r[0] * p[1]; } return z < -0.5; });
      F.forEach((q, i) => { if (!vis[i]) return; const c = q.slice(0, 4).map(n1 => Q[n1]); doc.setFillColor(q[4], q[4], q[4]); doc.triangle(...c[0], ...c[1], ...c[2], "F"); doc.triangle(...c[0], ...c[2], ...c[3], "F"); });
      const E = {}; F.forEach((q, i) => { for (let j1 = 0; j1 < 4; j1++) { const e = [q[j1], q[(j1 + 1) % 4]].sort().join(); E[e] = E[e] || vis[i]; } }); doc.setLineJoin("round"); doc.setLineCap("round"); [false, true].forEach(on => Object.keys(E).forEach(e => { if (E[e] !== on) return; const [p, r] = e.split(",").map(n1 => Q[n1]); if (Math.hypot(p[0] - r[0], p[1] - r[1]) < 0.5) return; doc.setDrawColor(on ? 20 : 130); ln(p, r, on ? 1.4 : 0.6, !on); }));
      const N1 = k === "5" ? ["L", "W", "", "", "H"] : ["A", "B", "a", "b", "h"], tx = (i, z) => (k === "5" && it.wk ? "" : N1[i] + " = ") + cm(z), mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], mv = (p, dx, dy) => [p[0] + dx, p[1] + dy];
      { const p = mv(Q[0], 0, 12), q = mv(Q[1], 0, 12); dim(p, q); lab(tx(0, v.A), mid(p, q)[0], p[1] + 14, "center"); }
      { const p = mv(Q[1], 9, 7), q = mv(Q[2], 9, 7), c = mid(p, q); dim(p, q); lab(tx(1, v.B), c[0] + 9, c[1] + 10); }
      if (k === "5" || wall === "back") { const p = mv(Q[2], 13, 0), q = mv(P(A, B, H), 13, 0); dim(p, q); lab(tx(4, v.h), p[0] + 7, mid(p, q)[1] + 1); }
      else { const cx = xa + a / 2, cy = ya + b / 2, p = P(cx, cy, 0), q = P(cx, cy, H); dim(p, q, true); lab(tx(4, v.h), p[0] + 6, mid(p, q)[1] + 8); }
      if (k !== "5" && v.a > 0) { const o = wall === "back" ? -27 : -10, p = mv(Q[7], 0, o), q = mv(Q[6], 0, o); dim(p, q); lab(tx(2, v.a), mid(p, q)[0], p[1] - 6, "center"); }
      if (k !== "5" && v.b > 0) { if (wall === "back") { const p = mv(Q[5], -12, 0), q = mv(Q[6], -12, 0), c = mid(p, q); dim(p, q); const z = tx(3, v.b); ink(); lab(z, c[0] - 9 - doc.getTextWidth(z), c[1] + 3); } else { const p = mv(Q[5], 8, 3), q = mv(Q[6], 8, 3), c = mid(p, q); dim(p, q); lab(tx(3, v.b), c[0] + 8, c[1] + 4); } }
    };
    // round heaps (shapes 3, 4)
    const drawRound = (x, y, w, h, it) => {
      const m = it.meas, flat = it.shape === "4", byD = flat ? m.D1 != null && m.D2 != null : m.D != null, d1 = flat ? (byD ? m.D1 : m.C1 / 6.2832) * (byD ? 1 : 2) : byD ? m.D : m.C / 3.1416, d2 = !flat ? 0 : byD ? m.D2 : m.C2 / 3.1416, big = Math.max(d1, d2, m.h) || 1, D = Math.max(Math.max(d1, d2) / big, 0.3), H = Math.max(m.h / big, 0.28), q = D / Math.max(d1, d2), EY = 0.17, mt = flat ? 30 : 10, mb = 34;
      const s = Math.min((w - 70) / D, (h - mt - mb) / (H + D * EY)), r1 = d1 * q * s / 2, r2 = d2 * q * s / 2, hh = H * s, cx = x + w / 2, top = y + mt + (h - mt - mb - hh - r1 * EY - r2 * EY) / 2 + r2 * EY, bot = top + hh, arc = (cy, r, a0, a1, lw, dash) => { const n1 = 40; let p = null; for (let i = 0; i <= n1; i++) { const z = a0 + (a1 - a0) * i / n1, c = [cx + r * Math.cos(z), cy + r * EY * Math.sin(z)]; if (p && !(dash && i % 2)) ln(p, c, lw); p = c; } };
      doc.setFillColor(240, 240, 240); doc.ellipse(cx, bot, r1, r1 * EY, "F"); doc.triangle(cx - r1, bot, cx + r1, bot, cx - r2, top, "F"); doc.triangle(cx + r1, bot, cx - r2, top, cx + r2, top, "F"); if (flat) { doc.setFillColor(226, 226, 226); doc.ellipse(cx, top, r2, r2 * EY, "F"); }
      doc.setLineJoin("round"); doc.setLineCap("round"); doc.setDrawColor(130); arc(bot, r1, Math.PI, 2 * Math.PI, 0.6, true); doc.setDrawColor(20); arc(bot, r1, 0, Math.PI, 1.4); if (flat) arc(top, r2, 0, 2 * Math.PI, 1.4); ln([cx - r1, bot], [cx - r2, top], 1.4); ln([cx + r1, bot], [cx + r2, top], 1.4);
      dim([cx, bot], [cx, top], true); lab("h = " + cm(m.h), cx + 6, (top + bot) / 2 + 6);
      const yb = bot + r1 * EY + 11; if (byD) { dim([cx - r1, yb], [cx + r1, yb]); lab((flat ? "D1 = " : "D = ") + cm(d1), cx, yb + 14, "center"); } else lab((flat ? "C1" : "C") + " (around the base) = " + cm(flat ? m.C1 : m.C), cx, yb + 8, "center");
      if (flat) { const yt = top - r2 * EY - 9; if (byD) { dim([cx - r2, yt], [cx + r2, yt]); lab("D2 = " + cm(d2), cx, yt - 6, "center"); } else lab("C2 (around the top) = " + cm(m.C2), cx, yt, "center"); }
    };
    // grid method (shape 6): each square as a column with its four corner heights
    const drawGrid = (x, y, w, h, it) => {
      const s0 = it.meas.s, R = it.meas.rows, nc = Math.max(1, Math.min(R.length, Math.floor(w / 125))), nr = Math.max(1, Math.min(Math.ceil(R.length / nc), Math.floor(h / 100))), n1 = Math.min(R.length, nc * nr), cw = w / nc, ch = (h - 8) / nr, mx = Math.max(...R.flat().map(z => z || 0)) || 1;
      for (let i = 0; i < n1; i++) { const H = R[i].map(z => z || 0), bx = Math.min(54, cw * 0.4), dx = bx * 0.42, dy = bx * 0.34, hm = ch - dy - 44, ox = x + (i % nc) * cw + (cw - bx - dx) / 2 - 8, oy = y + Math.floor(i / nc) * ch + ch - 26, B = [[ox, oy], [ox + bx, oy], [ox + bx + dx, oy - dy], [ox + dx, oy - dy]], T = B.map((p, j1) => [p[0], p[1] - H[j1] / mx * hm]);
        doc.setFillColor(246, 246, 246); doc.triangle(...B[0], ...B[1], ...T[1], "F"); doc.triangle(...B[0], ...T[1], ...T[0], "F"); doc.setFillColor(226, 226, 226); doc.triangle(...B[1], ...B[2], ...T[2], "F"); doc.triangle(...B[1], ...T[2], ...T[1], "F"); doc.setDrawColor(130); ln(B[2], B[3], 0.6, true); ln(B[3], B[0], 0.6, true); ln(B[3], T[3], 0.6, true); doc.setDrawColor(20); doc.setLineCap("round"); ln(B[0], B[1], 1.2); ln(B[1], B[2], 1.2); [0, 1, 2].forEach(j1 => ln(B[j1], T[j1], 1.2)); [0, 1, 2, 3].forEach(j1 => ln(T[j1], T[(j1 + 1) % 4], 1.2));
        const sm = (z, px, py, al) => { ink(); doc.setFontSize(7.5); doc.text(z, px, py, { align: al }); }; sm("h1 " + g(H[0]), T[0][0] - 3, T[0][1] + 3, "right"); sm("h2 " + g(H[1]), T[1][0] - 3, T[1][1] + 10, "right"); sm("h3 " + g(H[2]), T[2][0] + 3, T[2][1] + 3, "left"); sm("h4 " + g(H[3]), T[3][0], T[3][1] - 4, "center"); sm("s = " + cm(s0), ox + bx / 2, oy + 10, "center"); sm("Square " + (i + 1), ox + bx / 2, oy + 20, "center"); }
      if (n1 < R.length) { ink(); doc.setFontSize(7.5); doc.text(`Squares 1 to ${n1} of ${R.length}`, x + w, y + h + 2, { align: "right" }); }
    };
    const diagrams = (y, bottom) => {
      const seen = {}, B = []; L.forEach((x, i) => { const k = x.shape + "|" + (x.shape === "5" && x.wk ? 1 : 0) + "|" + JSON.stringify(x.meas); if (seen[k]) seen[k].no.push(i + 1); else B.push(seen[k] = { it: x, no: [i + 1] }); });
      const one = B.length === 1, wide = b => b.it.shape === "6" && b.it.meas.rows.length > 1, G = B.filter(wide), S = B.filter(b => !wide(b)), fits = (p, mn) => y + Math.ceil(S.length / p) * (mn + 26) <= bottom, per = S.length < 2 ? 1 : S.every(b => b.it.wk && b.it.shape === "5") ? Math.min(3, S.length) : S.length < 3 || S.length === 4 || fits(2, 138) || !fits(3, 110) ? 2 : 3, rows = [];      /* two beside each other are clearer; three when that saves a page */
      for (let i = 0; i < S.length; i += per) rows.push(S.slice(i, i + per)); G.forEach(b => rows.push([b])); let h = 0;
      rows.forEach((R, ri) => {
        const grid = wide(R[0]), w = (pw - 2 * M) / (grid ? 1 : per), full = grid ? Math.min(330, 8 + Math.ceil(R[0].it.meas.rows.length / 4) * 105) : one ? 230 : per === 2 ? 180 : 150, min = Math.min(full, grid ? 110 : per === 1 ? 120 : per === 2 ? 138 : 110), left = bottom - y - 18, more = grid ? 1 : rows.filter((q, k) => k >= ri && !wide(q[0])).length;
        h = Math.max(min, Math.min(full, (left - (more - 1) * 26) / more)); if (h > left) { doc.addPage(); y = 96; h = Math.min(full, Math.max(min, (bottom - y - 18 - (more - 1) * 26) / more)); }
        R.forEach((b, i) => { const x = M + i * w, it = b.it, box = it.shape === "5" && it.wk; FS = w < 200 ? 7.5 : w < 300 ? 8.5 : 9.5;
          ink(); doc.setFontSize(10); coFitText(doc, (box ? "Density box" : w > 200 ? SH[it.shape].name : "Shape " + it.shape) + (L.length > 1 ? " (No. " + b.no.join(", ") + ")" : ""), x + w / 2, y + 12, w - 10, "center");
          (it.shape === "3" || it.shape === "4" ? drawRound : it.shape === "6" ? drawGrid : drawStraight)(x, y + 18, w, h, it); });
        y += h + 26; });
      y -= h + 26;
      ink(); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text("Diagrams are not to scale", M, Math.min(y + h + 27, bottom + 8));
    };
    if (L.length === 1) L.forEach(x => {
      let y = head("STOCK LOT CALCULATION - SHAPE " + x.shape + ": " + SH[x.shape].name);
      tbl(y + 4, [["LOT NO.", x.lot || "", "MATERIAL", x.mat, "DATE", dt(x.date)], ["DENSITY", g(x.d) + " T/M³", { content: "", colSpan: 4 }]],
        { columnStyles: { 0: { fontStyle: "bold", cellWidth: 62 }, 2: { fontStyle: "bold", cellWidth: 66 }, 4: { fontStyle: "bold", cellWidth: 40 } } });
      y = doc.lastAutoTable.finalY + 8;
      if (x.shape === "6") {
        const s = x.meas.s;
        tbl(y, x.meas.rows.map((r, k) => { const hs = r.map(v => v === null ? 0 : v), avg = hs.reduce((a, v) => a + v, 0) / 4; return [k + 1, ...hs.map(g), f3(avg), f3(s * s * avg)]; }),
          { head: [["Sq. No.", "h1 (m)", "h2 (m)", "h3 (m)", "h4 (m)", "Avg h (m)", "Volume (m³)"]], headStyles: { fillColor: [221, 235, 247], textColor: 20 }, styles: { fontSize: 9, cellPadding: 3, halign: "center", lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20 } });
        y = doc.lastAutoTable.finalY + 6;
        tbl(y, [["Grid size s", g(s) + " m", "Area of one square s²", f3(s * s) + " m²"]], { columnStyles: { 0: { fontStyle: "bold" }, 2: { fontStyle: "bold" } } });
      } else {
        tbl(y, [SH[x.shape].f.filter(([k]) => x.meas[k] != null).map(([k, lbl]) => ({ content: `${k} (m)\n${lbl.replace(/^or /, "")}`, styles: { fontStyle: "bold", halign: "center" } })),
          SH[x.shape].f.filter(([k]) => x.meas[k] != null).map(([k]) => ({ content: g(x.meas[k]), styles: { halign: "center", fontSize: 11 } }))]);
      }
      y = doc.lastAutoTable.finalY + 10;
      const rows = x.lines.map(([fm, num, res]) => [fm, num ? "= " + num : "", "= " + res]);
      if (x.wk) rows.push(["Density = Weight / V", `= ${fW(x.W, 1)} / ${f3(x.V)}`, `= ${g(x.d)} T/M³`], ["Stock Weight (known)", "", `= ${fW(x.W, 1)} MT`]);
      else rows.push(["Stock Weight = V × Density", `= ${f3(x.V)} × ${g(x.d)}`, `= ${f3(x.W)} MT`]);
      if (!x.wk) rows.push([{ content: x.full + " × " + g(x.d) + " = " + f3(x.W) + " MT", colSpan: 3, styles: { fontStyle: "bold", fillColor: [242, 242, 242] } }]);
      tbl(y, rows, { columnStyles: { 0: { fontStyle: "bold", cellWidth: 190 }, 2: { cellWidth: 95, fontStyle: "bold" } } });
      diagrams(doc.lastAutoTable.finalY + 16, ph - 90); if (doc.getNumberOfPages() > 1) head("STOCK LOT CALCULATION"); signs();
    });
    if (L.length > 1) {
      const grid = { fontSize: 8.5, cellPadding: 2.6, lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20 }, pg = { top: 92, bottom: 96, left: M, right: M }, blue = [221, 235, 247];
      let y = 92;
      L.forEach((x, i) => {
        const sh = SH[x.shape], ms = sh.f.filter(([k]) => x.meas[k] != null).map(([k, lbl]) => `${k} (${lbl.replace(/^or /, "")}) = ${g(x.meas[k])} m`).join("     ");
        const rows = [[{ content: `${i + 1}. ${x.mat}${x.lot ? "   |   Lot No. " + x.lot : ""}${x.date ? "   |   " + dt(x.date) : ""}`, colSpan: 3, styles: { fontStyle: "bold", fillColor: blue, fontSize: 9.5 } }],
          [{ content: `Shape ${x.shape}: ${sh.name}`, colSpan: 3 }], [{ content: ms, colSpan: 3 }]].concat(x.lines.map(([fm, num, res]) => [fm, num ? "= " + num : "", "= " + res]));
        if (x.wk) rows.push(["Density = Weight / V", `= ${fW(x.W, 1)} / ${f3(x.V)}`, `= ${g(x.d)} T/M³`]);
        else rows.push(["Stock Weight = V × Density", `= ${f3(x.V)} × ${g(x.d)}`, `= ${f3(x.W)} MT`]);
        tbl(y, rows, { margin: pg, pageBreak: "avoid", rowPageBreak: "avoid", styles: grid, columnStyles: { 0: { fontStyle: "bold", cellWidth: 190 }, 2: { cellWidth: 95, fontStyle: "bold" } } });
        y = doc.lastAutoTable.finalY + 8;
      });
      const tot = L.reduce((a, x) => a + x.W, 0), allK = L.every(x => x.wk);
      tbl(y + 2, L.map((x, i) => [i + 1, x.lot || "", x.mat, x.shape, dt(x.date), f3(x.V), g(x.d), fW(x.W, x.wk)])
        .concat([[{ content: "Total", colSpan: 7, styles: { fontStyle: "bold", halign: "right" } }, { content: fW(tot, allK), styles: { fontStyle: "bold" } }]]),
        { margin: pg, pageBreak: "avoid", head: [["#", "Lot No.", "Material", "Shape", "Date", "Volume (m³)", "Density (T/M³)", "Weight (MT)"]], headStyles: { fillColor: blue, textColor: 20 }, styles: grid });
      diagrams(doc.lastAutoTable.finalY + 14, ph - 90);
      const np = doc.getNumberOfPages(); for (let i = 1; i <= np; i++) { doc.setPage(i); head("STOCK LOT VOLUME & WEIGHT CALCULATION" + (np > 1 ? ` (${i} / ${np})` : "")); signs(); }
    }
    const first = L[0], name = "Stock Lot " + (L.length === 1 && first.lot ? first.lot.replace(/[^\w .-]/g, "") : "Calculation") + (first.date ? " " + dt(first.date) : "") + ".pdf";
    showPdfPreview(doc, name, "Stock Lot Calculation");
  }

  // ---- start ----
  $("slShape").value = st.shape; $("slMat").value = st.mat; $("slDens").value = st.dens; $("slWt").value = st.wt; $("slLot").value = st.lot;
  $("slDate").value = st.date || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  syncHead(); buildFields(); render(); renderList();
  window.mzStockLot = { calc: (shape, m) => SH[shape].calc(m), SH };
})();
