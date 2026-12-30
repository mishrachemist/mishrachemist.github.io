/* Kashvi AI - the agentic Kashvi (owner accounts only).
   The thinking happens in the bot's Google Apps Script ("brain": checks the Microsoft sign-in belongs to an owner,
   asks the open-source model on Groq, keeps the API key private). Everything Kashvi DOES happens here, with the
   app's own code: figures from the Reports Excel, the app's own reports (PDF / Dashboard JPG), opening screens,
   filling forms. A button (Save, Apply...) is pressed only after the user taps "Yes" in the chat.
   If the brain cannot be reached, the old Kashvi (fixed rules) answers. */
(function () {
  const BRAIN = "https://script.google.com/macros/s/AKfycbwkwsK06D2AEQNkgahm-tz5JrRHIBoq8u4idrEZ65gxpmxxFAaiOzOPrGP7fnPCvTjf/exec";
  const MAX_ROUNDS = 14, MAX_WAITS = 3;      // 28-Dec-2026: longer jobs; the free AI's limit is per minute, so she waits and goes on by herself
  let hist = [], histOf = null;           // this session's conversation with the brain (28-Dec-2026: the day's last talk is picked up again after a restart)
  let busy = false;
  let lastReportAt = 0;    // set when a PDF / JPG preview opens
  let closeAfter = false;  // a screen was opened for the user: close the chat after the answer so it can be seen
  let pendingAttach = null; // a file attached with 📎, sent with the next question { name, text }
  const attached = {};      // files attached in this session (name -> text), readable with read_document

  // ---------- the app's reports (same map as the cloud runner tools/bot-report.mjs) ----------
  const REPORTS = {
    today:      { run: () => printTodaySummary() },
    logsheet:   { ids: ["logFromDate", "logToDate"], run: () => downloadLogsheetPDF() },
    billetstock:{ ids: ["stockFromDate", "stockToDate"], run: () => downloadBilletStockPDF() },
    stripmill:  { ids: ["stripFromDate", "stripToDate"], run: () => downloadStripMillPDF() },
    bisdoc:     { ids: ["bisFromDate", "bisToDate"], run: () => downloadBisDocPDF() },
    tc:         { ids: ["tcFromDate", "tcToDate"], run: () => downloadTCPDF() },
    rmscrap:    { ids: ["rmReportFromDate", "rmReportToDate"], run: () => downloadRMReportPDF() },
    slag:       { ids: ["slagReportFromDate", "slagReportToDate"], run: () => downloadSlagReportPDF() },
    offspec:    { ids: ["chemSpecFromDate", "chemSpecToDate"], run: () => downloadChemSpecReportPDF() },
    mis:        { month: "misMonth", run: () => downloadMonthlyMisPDF() },
    rmstock:    { ids: ["stockFromDateStock", "stockToDateStock"], run: async () => { await loadStockReport(); clickId("stockReportPdfBtn"); } },
    rmdesc:     { ids: ["rmDashFromDate", "rmDashToDate"], run: async () => { await loadRawMaterialDashboard(); clickId("rmDashPdfBtn"); } },
    erpprod:    { ids: ["erpProdFromDate", "erpProdToDate"], run: async () => { await loadErpProduction(); clickId("erpProdPdfBtn"); } },
    debitnote:  { ids: ["debitFromDate", "debitToDate"], run: async () => { await loadDebitNoteData(); clickId("debitPdfBtn"); } },
    billetcum:  { run: () => clickId("bcPdfBtn") },
    // Dashboard as the app's own "JPG (sticky note)"; wait for the count-up (0.7 s) so the picture has the final numbers
    dash_daily: { one: "dashDate", run: async () => { await loadDashboard(); loadedOk(); await waitInsight(); await sleep(900); clickId("dashDailyJpgBtn"); } },
    dash_period:{ ids: ["dashFromDate", "dashToDate"], run: async () => { await loadMonthlyDashboard(); loadedOk(); await sleep(900); clickId("dashPeriodJpgBtn"); } },
    dash_mom:   { month: "momMonth", run: async () => { await loadMonthOverMonth(); loadedOk(); await sleep(900); clickId("momJpgBtn"); } },
    dash_cal:   { run: async () => { await loadContributionCalendar(); loadedOk(); await sleep(900); clickId("calendarJpgBtn"); } }
  };
  const SUB_GROUPS = ["subdash", "subwhatsapp", "subreport", "subiso", "substock", "suberp", "subtrend", "subelem", "subaop", "submkt", "subgs"];

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  function clickId(id) { const b = $(id); if (!b) throw new Error("button " + id + " not found"); b.click(); }
  function loadedOk() { const st = $("status"); if (st && st.className === "err") throw new Error(st.textContent); }
  async function waitInsight() { for (let i = 0; i < 40; i++) { const b = $("insightsNarrative"); if (b && !b.classList.contains("hidden") && b.textContent.trim()) return; await sleep(200); } }
  const todayIso = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return d.toISOString().slice(0, 10); };
  const addDaysIso = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const cleanDate = s => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(s || "").trim()); if (!m) throw new Error("date must be YYYY-MM-DD"); return m[1] + "-" + String(+m[2]).padStart(2, "0") + "-" + String(+m[3]).padStart(2, "0"); };
  const r3 = v => Math.round(v * 1000) / 1000;

  // know when the app shows a report (wrap its two preview functions once)
  function hookPreviews() {
    if (window.__kvHooked) return; window.__kvHooked = true;
    ["showPdfPreview", "showStickyJpgs"].forEach(name => {
      const orig = window[name]; if (typeof orig !== "function") return;
      window[name] = function () { lastReportAt = Date.now(); return orig.apply(this, arguments); };
    });
  }

  /* ===================== the chat ===================== */
  function say(text, fromUser) { _askChatTarget = "kashviChat"; return askDataAppendMessage(text, fromUser); }
  function card(text, buttons) {   // a message with tap buttons; resolves with the tapped button's value
    const bubble = say(text, false);
    return new Promise(resolve => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;";
      buttons.forEach(([label, value]) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.style.cssText = "padding:6px 14px;border-radius:8px;border:1px solid var(--navy);background:var(--navy);color:var(--navy-text);font-weight:700;cursor:pointer;";
        b.addEventListener("click", () => { row.querySelectorAll("button").forEach(x => { x.disabled = true; x.style.opacity = .5; }); b.style.opacity = 1; resolve(value); });
        row.appendChild(b);
      });
      bubble.appendChild(row);
      const chat = $("kashviChat"); if (chat) chat.scrollTop = chat.scrollHeight;
      setTimeout(() => resolve("timeout"), 180000);
    });
  }
  function currentScreen() {
    const sec = document.querySelector(".sectionPanel:not(.hidden)");
    if (!sec) return "home";
    const sub = sec.querySelector('[id^="sub"]:not(.hidden)[id*="-"]');
    return sec.id.replace(/^section-/, "") + (sub ? "/" + sub.id.split("-").slice(1).join("-") : "");
  }

  async function ask(question) {
    say(question.length > 400 ? question.slice(0, 400) + " …" : question, true);
    if (busy) { say("Please wait - I am still working on the last request.", false); return; }
    busy = true; closeAfter = false; hookPreviews();
    // ERP work (03-Dec-2026): start an entry, explain a run's log, heats still pending - done with the app's own code, no model
    const X = window.kashviMore;
    try { if (X && await X.local(question)) { busy = false; return; } if (window.kashviLab && await kashviLab.chat(question)) { busy = false; return; } if (await erpLocal(question)) { busy = false; return; } }
    catch (e) { busy = false; say("⚠️ " + String(e && e.message || e).slice(0, 300), false); return; }
    const att = pendingAttach; pendingAttach = null; showAttach();
    const thinking = say("Thinking...", false);
    if (X) { const me = accountEmail(account) || ""; if (histOf !== me) { histOf = me; hist = X.lastTalk(); } }
    let more = { text: "", data: [] }; try { if (X) more = await X.context(question, !!att); } catch (e) {}
    hist.push({ role: "user", content: (att ? attachNote(att) + "\n---\n" + question : more.data.length ? question.slice(0, 1500) : question) + more.text });
    let waits = 0;
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await brain();
        if (!res.ok && res.limit && waits < MAX_WAITS) {      // the minute's limit of the free AI: wait, then the same step again
          waits++; thinking.textContent = isHi(question) ? "फ्री AI की एक मिनट की सीमा आ गई - 1 मिनट में खुद आगे बढ़ूँगी..." : "The free AI's limit for this minute is reached - I go on by myself in 1 minute..."; await sleep(X && X.waitMs || 62000); thinking.textContent = "Thinking..."; round--; continue;
        }
        if (!res.ok) throw Object.assign(new Error(res.error || "no reply"), { soft: !res.limit });
        const m = res.message;
        (res.steps || []).forEach(x => hist.push(x));   // the brain's own tools (web search, calculate), already done
        if (m.tool_calls && m.tool_calls.length) {
          hist.push({ role: "assistant", content: m.content || "", tool_calls: m.tool_calls });
          for (const c of m.tool_calls) {
            if (res.done && res.done[c.id] != null) { hist.push({ role: "tool", tool_call_id: c.id, content: String(res.done[c.id]) }); continue; }
            let result;
            try { result = await runTool(c.function.name, JSON.parse(c.function.arguments || "{}")); }
            catch (e) { result = { error: String(e && e.message || e).slice(0, 300) }; }
            hist.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result).slice(0, 4500) });
          }
          continue;
        }
        thinking.remove();
        let answer = String(m.content || "").trim() || "NOT FOUND";
        const inner = /\bDATA (?:tat|aop|stock|grn|fno|why|production|offspec|pending|<)|\b[Aa]pp[_\W]features?\b.{0,20}quer/; if (inner.test(answer)) answer = answer.split(/(?<=[.!?।])\s+|\n+/).filter(x => !inner.test(x)).join(" ").trim() || "NOT FOUND";      // 28-Dec-2026: her inner command is not for the user
        hist.push({ role: "assistant", content: answer });
        say(answer, false);
        trimHistory(); if (X) X.keepTalk(hist);
        if (closeAfter && typeof closeKashvi === "function") setTimeout(closeKashvi, 1800);
        return;
      }
      thinking.remove();
      say("I could not finish this - please ask in simpler steps.", false);
    } catch (e) {
      thinking.remove();
      hist = hist.filter(x => x.role === "user" || (x.role === "assistant" && !x.tool_calls)).slice(-6); if (X) hist.forEach(m => { if (m.role === "user") m.content = X.bare(m.content); });
      if (more.data.length) { say("⚠️ " + e.message + "\n\n" + (isHi(question) ? "ऐप के आँकड़े:" : "The app's figures:") + "\n" + more.data.map(x => x[1]).join("\n\n"), false); return; }      // the AI is away: the figures themselves
      if (e.soft !== false && typeof answerAnyQuery === "function" && !/owner/.test(e.message)) {
        busy = false;
        const box = $("kashviChat"); if (box && box.lastChild) box.lastChild.remove();   // answerAnyQuery shows the question again
        return answerAnyQuery(question);   // the old Kashvi answers
      }
      say("⚠️ " + e.message, false);
    } finally { busy = false; }
  }
  function trimHistory() {   // keep the last few exchanges, starting at a user message
    // the free AI counts every word sent each time: finished turns keep only short tool results, and an attached
    // file only its first line (read_document still gives its text)
    hist.forEach(m => {
      if (m.role === "user" && window.kashviMore) m.content = kashviMore.bare(m.content);
      if (m.role === "tool" && m.content.length > 700) m.content = m.content.slice(0, 700) + " …(cut - ask the tool again for more)";
      if (m.role === "user" && /^Attached: /.test(m.content) && !/^[^\n]* - text not repeated/.test(m.content)) { const i = m.content.indexOf("\n---\n"); m.content = m.content.split("\n")[0] + " - text not repeated" + (i > 0 ? m.content.slice(i) : ""); }
    });
    if (hist.length <= 16) return;
    let i = hist.length - 16; while (i < hist.length && hist[i].role !== "user") i++;
    hist = hist.slice(i);
  }
  async function brain() {
    const token = await getToken();
    const r = await fetch(BRAIN + "?kashvi=1", { method: "POST", body: JSON.stringify({ token: token, messages: window.kashviMore ? kashviMore.forBrain(hist) : hist, lang: typeof uiLang === "function" ? uiLang() : "en", screen: currentScreen() }) });
    if (!r.ok) throw new Error("Kashvi's brain did not answer (" + r.status + ")");
    return r.json();
  }

  /* ===================== tools (all with the app's own code) ===================== */
  async function runTool(name, a) {
    switch (name) {
      case "get_production": return getProduction(cleanDate(a.from), cleanDate(a.to));
      case "get_heat": return getHeat(String(a.heat_no || ""));
      case "get_offspec": return getOffspec(cleanDate(a.from), cleanDate(a.to));
      case "list_sheets": return listSheets(String(a.month || ""));
      case "read_range": return readRange(String(a.month || ""), String(a.sheet || ""), String(a.range || ""));
      case "make_report": return makeReport(String(a.report || ""), a.from, a.to);
      case "open_screen": { const r = await openScreen(String(a.screen || "")); closeAfter = true; return { opened: r.opened }; }
      case "get_form": return getForm(String(a.screen || ""));
      case "fill_form": return fillForm(String(a.screen || ""), a.values || {});
      case "press_button": return pressButton(String(a.screen || ""), String(a.button_id || ""));
      case "get_market": return getMarket();
      case "search_knowledge": return searchKnowledge(String(a.query || ""));
      case "read_document": return readDocument(String(a.name || ""), +a.part || 1);
      case "sheet_stats": return sheetStats(a);
      case "get_iso": return getIso(String(a.record || "all"), String(a.status || ""));
      case "app_features": { const d = window.kashviMore && await kashviMore.dataQuery(String(a.query || "")); return d || appFeatures(String(a.query || "")); }
      case "edit_photo": case "make_poster": case "edit_video": case "make_slideshow": case "generate_image": case "ai_edit_photo": case "list_media": {
        const M = window.kashviMedia; if (!M) return { error: "photo / video tools did not load - reopen the app" };
        if (name === "list_media") return { files: M.list() };
        const fn = { edit_photo: "editPhoto", make_poster: "makePoster", edit_video: "editVideo", make_slideshow: "makeSlideshow", generate_image: "generateImage", ai_edit_photo: "aiEditPhoto" }[name];
        return M[fn](a);
      }
    }
    return { error: "unknown tool " + name };
  }

  // ---------- Reports Excel ----------
  const _wb = {};
  async function workbook(y, m0) {
    const k = y + "-" + m0;
    if (k in _wb) return _wb[k];
    const token = await getToken();
    const path = await detectFilePathForMonth(token, y, m0);
    return (_wb[k] = path ? { wb: await resolveWorkbook(token, path), path: path } : null);
  }
  function monthOf(s) { const m = /^(\d{4})-(\d{1,2})/.exec(s); if (!m) throw new Error("month must be YYYY-MM"); return [+m[1], +m[2] - 1]; }
  async function sheetNames(wb) { const token = await getToken(); return ((await graphFetch(wb + "/worksheets?$select=name", token)).value || []).map(x => x.name); }
  async function rangeValues(wb, sheet, addr) {
    const token = await getToken();
    const d = await graphFetch(wb + "/worksheets('" + encodeURIComponent(sheet.replace(/'/g, "''")) + "')/range(address='" + encodeURIComponent(addr) + "')?$select=values", token);
    return d.values || [];
  }
  function monthsIn(from, to) { const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7) - 1; const ey = +to.slice(0, 4), em = +to.slice(5, 7) - 1; while (y < ey || (y === ey && m <= em)) { out.push([y, m]); if (++m > 11) { m = 0; y++; } } return out; }
  const serialIso = v => { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); };
  const num = v => typeof v === "number" ? v : null;
  // the Prod. sheet(s) in [from, to], read exactly as the Dashboard's Daily Summary does (getDaySummary):
  // a day block starts at the date in A; its heat rows count only when really filled (isRealHeatRow);
  // the day's figures come from the block's Total row (AB = Total Prod, U = Hot Charging, AA = Bypass, AH = Hot Out,
  // O of the MAX + Total rows = RHF) - not from adding up the heat rows.
  const realHeat = r => typeof isRealHeatRow === "function" ? isRealHeatRow(r) :
    !!(r && r[1] != null && String(r[1]).trim() !== "" && [27, 2, 3, 4, 5, 6].some(i => typeof r[i] === "number" && r[i] > 0));
  async function heatsIn(from, to) {
    if (from > to) [from, to] = [to, from];
    const heats = [], days = [], missing = [];
    for (const [y, m0] of monthsIn(from, to).slice(0, 13)) {
      const w = await workbook(y, m0);
      if (!w) { missing.push(MONTH_ABBR[m0] + " " + y); continue; }
      const names = (await sheetNames(w.wb)).filter(n => /^Prod\.( [A-J])?$/.test(n));
      for (const sheet of (names.length ? names : ["Prod."])) {
        const v = await rangeValues(w.wb, sheet, "A1:AH2000");
        const first = v.findIndex(x => typeof x[0] === "number" && x[0] > 40000);
        const n = first < 0 ? 12 : (typeof heatsAt === "function" ? heatsAt(v, first) : 12);   // heats per day, as prodHeatsFor
        for (let i = 0; i < v.length; i++) {
          if (typeof v[i][0] !== "number" || v[i][0] < 40000) continue;
          const date = serialIso(v[i][0]);
          if (date < from || date > to) continue;
          const real = v.slice(i, i + n).filter(realHeat);
          real.forEach(r => heats.push({ date: date, sheet: sheet, heat: String(r[1]).trim(), c: num(r[2]), mn: num(r[3]), si: num(r[4]), s: num(r[5]), p: num(r[6]) }));
          const maxRow = v[i + n + 1] || [], tot = v[i + n + 2] || [], z = x => typeof x === "number" ? x : 0;
          days.push({ date: date, sheet: sheet, heats: real.length, heat_rows: n, total_prod_mt: r3(z(tot[27])), hot_charging_mt: r3(z(tot[20])), bypass_mt: r3(z(tot[26])),
                      rhf_mt: r3(z(maxRow[14]) + z(tot[14])), hot_out_mt: r3(z(tot[33])) });
        }
      }
    }
    return { heats, days, missing };
  }
  const SPEC = [["C", "c", 0.12], ["S", "s", 0.05], ["P", "p", 0.1]];
  const offOf = h => SPEC.filter(([, k, max]) => typeof h[k] === "number" && Math.round(h[k] * 1000) / 1000 > max).map(([K, k, max]) => K + "=" + (Math.round(h[k] * 1000) / 1000) + " (max " + max + ")").join(", ");
  async function getProduction(from, to) {
    const { days, missing } = await heatsIn(from, to), byDate = {};
    days.forEach(d => {   // two-furnace / crucible sheets: add the sheets of the same date
      const t = byDate[d.date] || (byDate[d.date] = { date: d.date, heats: 0, total_prod_mt: 0, hot_charging_mt: 0, bypass_mt: 0, rhf_mt: 0, hot_out_mt: 0 });
      ["heats", "total_prod_mt", "hot_charging_mt", "bypass_mt", "rhf_mt", "hot_out_mt"].forEach(k => { t[k] = r3(t[k] + d[k]); });
    });
    const list = Object.values(byDate).sort((a, b) => a.date < b.date ? -1 : 1);
    const rows = {}; days.forEach(d => { rows[d.date] = (rows[d.date] || 0) + d.heat_rows; });
    list.forEach(d => {   // fewer filled heats than the day's heat rows: the day's data is not all in the Excel yet
      if (d.heats < rows[d.date]) d.note = d.heats ? "only " + d.heats + " of " + rows[d.date] + " heats filled so far - figures so far, the rest not entered yet" : "no heat filled yet";
    });
    return { basis: "Dashboard Daily Summary (Total row)", days: list, total_prod_mt: r3(list.reduce((a, d) => a + d.total_prod_mt, 0)),
             total_heats: list.reduce((a, d) => a + d.heats, 0), files_not_found: missing };
  }
  async function getOffspec(from, to) {
    const { heats, missing } = await heatsIn(from, to);
    const bad = heats.map(h => Object.assign({ issues: offOf(h) }, h)).filter(h => h.issues).map(({ sheet, ...h }) => h);   // real heats only
    return { heats_scanned: heats.length, offspec_count: bad.length, offspec: bad.slice(0, 40), files_not_found: missing };
  }
  async function getHeat(no) {
    const q = /^\s*(?:F\s*-?\s*([A-J])\s*-\s*)?0*(\d{1,2})\s*\.\s*0*(\d{1,2})\s*\.\s*0*(\d{1,2})\s*$/i.exec(no);
    if (!q) return { error: "heat no. must look like 5.11.3 or F-A-5.11.3" };
    const mon = +q[3]; if (mon < 1 || mon > 12) return { error: "month part must be 1-12" };
    const t = todayIso(), y = +t.slice(0, 4) - (mon > +t.slice(5, 7) ? 1 : 0);
    const from = y + "-" + String(mon).padStart(2, "0") + "-01", end = new Date(Date.UTC(y, mon, 0)).toISOString().slice(0, 10);
    const { heats } = await heatsIn(from, end);
    const key = (+q[2]) + "." + (+q[3]) + "." + (+q[4]), fur = (q[1] || "").toUpperCase();
    const hit = heats.filter(h => { const m = /(?:F\s*-?\s*([A-J])\s*-\s*)?0*(\d{1,2})\.0*(\d{1,2})\.0*(\d{1,2})/i.exec(h.heat); return m && (+m[2]) + "." + (+m[3]) + "." + (+m[4]) === key && (!fur || (m[1] || "A").toUpperCase() === fur); });
    return hit.length ? { found: hit.map(h => Object.assign({ offspec: offOf(h) || "none" }, h)) } : { found: "NOT FOUND" };
  }
  async function listSheets(month) { const [y, m0] = monthOf(month); const w = await workbook(y, m0); return w ? { file: w.path, sheets: await sheetNames(w.wb) } : { error: "NOT FOUND - no Reports file for " + month }; }
  async function readRange(month, sheet, range) {
    const [y, m0] = monthOf(month); const w = await workbook(y, m0);
    if (!w) return { error: "NOT FOUND - no Reports file for " + month };
    if (!/^[A-Z]{1,3}\d{1,5}(:[A-Z]{1,3}\d{1,5})?$/i.test(range)) return { error: "range like A1:M40" };
    let v = (await rangeValues(w.wb, sheet, range)).slice(0, 80).map(r => r.slice(0, 26));
    while (v.length && v[v.length - 1].every(c => c === "" || c == null)) v.pop();
    return { sheet: sheet, range: range, values: v };
  }

  // ---------- reports ----------
  async function makeReport(rep, from, to) {
    const R = REPORTS[rep]; if (!R) return { error: "unknown report " + rep };
    const y = addDaysIso(todayIso(), -1);
    from = from ? cleanDate(from) : y; to = to ? cleanDate(to) : from;
    if (from > to) [from, to] = [to, from];
    const set = (id, v) => { const el = $(id); if (!el) throw new Error("input " + id + " missing"); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
    if (R.ids) { set(R.ids[0], from); set(R.ids[1], to); }
    if (R.one) set(R.one, to);
    if (R.month) set(R.month, from.slice(0, 7));
    const st = $("status"); if (st) { st.className = ""; st.textContent = ""; }
    const started = Date.now(); let err = "";
    const note = say("📄 Making " + rep + "...", false);
    Promise.resolve().then(R.run).catch(e => { err = String(e && e.message || e); });
    while (Date.now() - started < 180000) {
      await sleep(400);
      if (lastReportAt >= started) { note.remove(); if (typeof closeKashvi === "function") closeKashvi(); return { shown: true, report: rep, from: from, to: to }; }
      if (err || (st && st.className === "err")) break;
    }
    note.remove();
    return { shown: false, error: err || (st && st.textContent) || "the report did not open in 3 minutes" };
  }

  // ---------- market (Market Health screen) ----------
  // gold / silver rates (bullion.json saved hourly by the cloud sync), F&O screener signals (this phone's log) and the
  // day's mantra. The Market Health dashboards are Google Sheet pages shown inside the app - their numbers cannot be read.
  async function getMarket() {
    const out = {};
    let D = null; try { D = JSON.parse(localStorage.getItem("bxCache") || "null"); } catch (e) {}
    try {
      const r = await fetch("https://graph.microsoft.com/v1.0/me/drive/special/approot:/bullion.json:/content?t=" + Date.now(), { headers: { Authorization: "Bearer " + await getToken() }, cache: "no-store" });
      if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.gold) && j.gold.length) D = j; }
    } catch (e) {}
    if (D) {
      const g = (D.gold || []).find(x => x.k === 24) || (D.gold || [])[0], sv = (D.silver || []).find(x => x.p === 999) || (D.silver || [])[0];
      const head = m => D.head && D.head[m] ? { change_rs: D.head[m].chg, change_pct: D.head[m].pct } : undefined;
      if (g) out.gold_24k_inr = { per_10g: g.g10, per_1g: g.g1, today: head("gold") };
      if (sv) out.silver_999_inr = { per_kg: sv.kg, per_10g: sv.g10, today: head("silver") };
      out.rates_as_on = D.updated || null;
      out.news = (D.news || []).slice(0, 5).map(n => n.t);
    } else out.gold_silver = "NOT FOUND";
    // F&O log = option calls only
    for (const [ls, k, what] of [["fnoSigLog", "fno_signals", "F&O"]]) {
      let L = []; try { L = JSON.parse(localStorage.getItem(ls) || "[]"); } catch (e) {}
      const all = L.length; L = L.filter(x => x.ts || x.nx);      // 28-Dec-2026: only real calls (⭐⭐⭐ stocks, 🎯 Nifty); options of the first step are not shown or sent
      if (all && !L.length) { out[k] = "no call made yet"; continue; }
      if (L.length) {
        const lastDay = L[L.length - 1].day;
        out[k] = { day: lastDay, list: L.filter(x => x.day === lastDay).slice(-15).map(x => {
          const o = {}; Object.keys(x).forEach(f => { if (f !== "key" && f !== "at" && (typeof x[f] !== "object" || x[f] === null)) o[f] = x[f]; }); return o; }) };
      } else out[k] = "NOT FOUND on this device (the " + what + " screener runs in the Moltrix phone app)";
    }
    const mantra = $("mkNoteText"); if (mantra && mantra.textContent.trim()) out.todays_mantra = mantra.textContent.trim();
    out.dashboards = "Market Health India / USA are Google Sheet pages: open them with open_screen marketdash/ind, marketdash/us (their numbers cannot be read); marketdash/fno = F&O (option chain + option-call Screener)";
    return out;
  }

  // ---------- screens and forms ----------
  function screenParts(screen) {
    const [sec, sub] = String(screen).toLowerCase().replace(/^section-/, "").split("/");
    const panel = $("section-" + sec);
    if (!panel) throw new Error("unknown screen " + screen);
    return { sec, sub, panel };
  }
  async function openScreen(screen) {
    const { sec, sub, panel } = screenParts(screen);
    const nav = document.querySelector('#mainSidebar > .navItem[data-section="' + sec + '"]') || document.querySelector('.navItem[data-section="' + sec + '"]');
    if (!nav) throw new Error("screen " + sec + " is not available");
    if (panel.classList.contains("hidden")) { nav.click(); await sleep(400); }
    let box = panel;
    if (sec === "marketdash" && (sub === "gold" || sub === "silver")) {   // the gold / silver rate card
      if (window.bxDebug && typeof bxDebug.open === "function") { bxDebug.open(sub); await sleep(300); }
      return { opened: sec + "/" + sub, box: panel };
    }
    if (sub) {
      let btn = null, grp = "";
      for (const g of SUB_GROUPS) { btn = panel.querySelector("[data-" + g + '="' + sub + '"]'); if (btn) { grp = g; break; } }
      if (!btn) throw new Error("unknown screen " + screen);
      const target = $(grp + "-" + sub);
      if (!target || target.classList.contains("hidden")) { btn.click(); await sleep(400); }
      box = $(grp + "-" + sub) || panel;
    }
    return { opened: sec + (sub ? "/" + sub : ""), box: box };
  }
  const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  function labelOf(el) {
    const t = s => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (el.labels && el.labels[0]) return t(el.labels[0].textContent);
    if (el.getAttribute("aria-label")) return t(el.getAttribute("aria-label"));
    const wrap = el.closest("label"); if (wrap) return t(wrap.textContent);
    let p = el.previousElementSibling; for (let i = 0; p && i < 3; i++, p = p.previousElementSibling) if (p.textContent.trim()) return t(p.textContent);
    const par = el.parentElement; if (par && par.firstChild && par.firstChild.nodeType === 3 && par.firstChild.textContent.trim()) return t(par.firstChild.textContent);
    return t(el.placeholder || el.id);
  }
  async function getForm(screen) {
    const { opened, box } = await openScreen(screen);
    const fields = [], buttons = [];
    box.querySelectorAll("input, select, textarea").forEach(el => {
      if (!el.id || !visible(el) || ["file", "hidden", "button", "submit"].includes(el.type)) return;
      const f = { id: el.id, label: labelOf(el), type: el.tagName === "SELECT" ? "select" : (el.type || "text") };
      if (el.type === "checkbox") f.value = el.checked; else f.value = String(el.value || "").slice(0, 120);
      if (el.tagName === "SELECT") f.options = [...el.options].slice(0, 40).map(o => o.value === o.textContent ? o.value : o.value + "=" + o.textContent.trim());
      fields.push(f);
    });
    box.querySelectorAll("button").forEach(b => { if (b.id && visible(b) && !b.disabled) buttons.push({ id: b.id, label: b.textContent.replace(/\s+/g, " ").trim().slice(0, 50) }); });
    return { screen: opened, fields: fields.slice(0, 40), buttons: buttons.slice(0, 25) };
  }
  async function fillForm(screen, values) {
    const { opened, box } = await openScreen(screen);
    const done = [], problems = [];
    for (const [id, val] of Object.entries(values)) {
      const el = box.querySelector("#" + CSS.escape(id));
      if (!el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === "file") { problems.push(id + ": no such field on this screen"); continue; }
      if (el.type === "checkbox") el.checked = val === true || /^(true|yes|1)$/i.test(String(val));
      else if (el.tagName === "SELECT") {
        const opt = [...el.options].find(o => o.value === String(val)) || [...el.options].find(o => o.textContent.trim().toLowerCase() === String(val).toLowerCase());
        if (!opt) { problems.push(id + ": '" + val + "' is not one of its options"); continue; }
        el.value = opt.value;
      } else el.value = String(val);
      el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
      el.style.outline = "3px solid var(--gold, #f5a623)"; setTimeout(() => { el.style.outline = ""; }, 6000);
      done.push(labelOf(el) + " = " + (el.type === "checkbox" ? el.checked : el.value));
    }
    if (done.length) card("✏️ Filled on " + opened + ":\n• " + done.join("\n• "), [["👁️ Check the form", "see"]]).then(v => { if (v === "see" && typeof closeKashvi === "function") closeKashvi(); });
    return { screen: opened, filled: done, problems: problems, saved: false, note: "not saved - the user saves (or asks you to press the save button)" };
  }
  async function pressButton(screen, id) {
    const { opened, box } = await openScreen(screen);
    const b = box.querySelector("#" + CSS.escape(id));
    if (!b || b.tagName !== "BUTTON") return { pressed: false, error: "no button " + id + " on " + opened };
    const label = b.textContent.replace(/\s+/g, " ").trim().slice(0, 50) || id;
    const v = await card("Press \"" + label + "\" on " + opened + "?", [["✅ Yes", "yes"], ["❌ No", "no"]]);
    if (v !== "yes") return { pressed: false, reason: v === "no" ? "the user said No" : "no answer from the user" };
    const st = $("status"); const before = st ? st.textContent : "";
    b.click();
    for (let i = 0; i < 30; i++) { await sleep(500); if (st && st.textContent !== before && st.className !== "wait") break; }
    return { pressed: true, button: label, app_message: st ? String(st.textContent || "").slice(0, 300) : "" };
  }

  /* ===================== ERP: start an entry / explain a log / pending heats (03-Dec-2026) ===================== */
  // Replies: Hindi (Devanagari) when the user writes Hindi (Devanagari or Roman) or the app is in Hindi, else English.
  const ROMAN_HI = /\b(kar|karo|kariye|kijiye|kaunsi|kaun|kya|hai|hain|baaki|baki|bachi|bache|aaj|kal|parso|ki|ka|ke|me|mein|nahi|dijiye|do|batao|bataiye|chalao|daalo|bhejo)\b/i;
  const isHi = q => /[ऀ-ॿ]/.test(q) || ROMAN_HI.test(q) || (typeof uiLang === "function" && uiLang() === "hi");
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    "जनवरी": 1, "फरवरी": 2, "मार्च": 3, "अप्रैल": 4, "मई": 5, "जून": 6, "जुलाई": 7, "अगस्त": 8, "सितंबर": 9, "अक्टूबर": 10, "नवंबर": 11, "दिसंबर": 12 };
  const dmyOfIso = iso => iso.split("-").reverse().join("-");
  function dateIn(q) {   // the date the user named -> YYYY-MM-DD, or ""
    const t = todayIso(), y0 = +t.slice(0, 4);
    const fix = (d, m, y) => {
      if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return "";
      let yy = y ? (y < 100 ? 2000 + y : y) : y0;
      let iso = yy + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      if (!y && iso > t) iso = (yy - 1) + iso.slice(4);   // no year and in the future: last year's
      return iso;
    };
    let m = /\b(\d{1,2})[-\/.](\d{1,2})(?:[-\/.](\d{2,4}))?\b/.exec(q);
    if (m) return fix(+m[1], +m[2], m[3] ? +m[3] : 0);
    for (const x of [...q.matchAll(/\b(\d{1,2})\s*([a-z]{3})[a-z]*\b/gi), ...q.matchAll(/(\d{1,2})\s*(जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)/g)])
      if (MONTHS[x[2].toLowerCase()]) return fix(+x[1], MONTHS[x[2].toLowerCase()], 0);
    if (/\b(aaj|today)\b|आज/i.test(q)) return t;
    if (/\b(parso|parson)\b|परसों/i.test(q)) return addDaysIso(t, -2);
    if (/\b(kal|yesterday)\b|कल/i.test(q)) return addDaysIso(t, -1);
    return "";
  }
  const looksLog = q => q.length > 60 && /(✓|✗|NOT saved|Finished:\s*\d|One voucher for|check before saving|\bbillet\s+\S+\s+\d+\s*Mtr)/i.test(q);
  const isPending = q => /(baaki|baki|bachi|bache|pending|remaining|left|reh\s*ga|rah\s*ga|बाकी|बची|बचे|रह\s*ग)/i.test(q) && /(erp|ईआरपी|heat|हीट|entry|entri|एंट्री)/i.test(q);
  const isStart = q => !/(kaise|kyu|kyon|kya\s+hai|kab|how|why|what|when|कैसे|क्यों|क्या\s+है|कब)/i.test(q) && /(\berp\b|ईआरपी)/i.test(q) && /(entry|entri|एंट्री|kar\s*do|karo|kariye|kijiye|daal|chala|start|send|bhej|भेज|करो|कर\s*दो|कीजिए|चला|डाल)/i.test(q);
  const MODE_LBL = { full: ["प्रोडक्शन + RM", "Production + RM"], cons: ["RM जोड़ना", "Add RM"], approve: ["Approve", "Approve"], qc: ["QC", "QC"], qcapprove: ["QC Approve", "QC Approve"], m2m: ["M2M (SMS2 → BLRM)", "M2M (SMS2 → BLRM)"] };
  function modeIn(q) {
    if (/\bqc\b|क्यूसी/i.test(q)) return /approv|अप्रूव/i.test(q) ? "qcapprove" : "qc";
    if (/approv|अप्रूव/i.test(q)) return "approve";
    if (/\bm2m\b|transfer|ट्रांसफर/i.test(q)) return "m2m";
    if (/\brm\b|consum|कंज़्यूम|कंज्यूम/i.test(q) && !/production|प्रोडक्शन/i.test(q)) return "cons";
    return "full";
  }
  let erpAskDate = null;   // {mode} - Kashvi asked "which date?" for an entry
  let lastHi = null;       // the language of the user's last typed message (a pasted log has none of its own)

  async function erpLocal(q) {
    const log = looksLog(q);
    const hi = log ? (lastHi !== null ? lastHi : (typeof uiLang === "function" && uiLang() === "hi")) : isHi(q), T = (h, e) => hi ? h : e;
    if (!log && /[A-Za-z\u0900-\u097F]{2,}/.test(q)) lastHi = hi;
    if (log) { erpAskDate = null; say(await explainLog(q, hi), false); return true; }
    if (isPending(q) && !(window.kashviMore && kashviMore.topics(q).some(x => x !== "pending"))) { erpAskDate = null; say(await pendingHeats(dateIn(q), hi), false); return true; }
    if (erpAskDate && dateIn(q) && q.length < 40) { const { mode, hi: h0 } = erpAskDate; erpAskDate = null; await startEntry(dateIn(q), mode, h0); return true; }
    erpAskDate = null;
    if (isStart(q)) {
      const iso = dateIn(q), mode = modeIn(q);
      if (!iso) { erpAskDate = { mode, hi }; say(T("किस तारीख की ERP entry करनी है? जैसे: 01-12 या कल", "Which date's ERP entry? e.g. 01-12 or yesterday"), false); return true; }
      await startEntry(iso, mode, hi); return true;
    }
    return false;
  }

  async function startEntry(iso, mode, hi) {
    const T = (h, e) => hi ? h : e, dmy = dmyOfIso(iso), lbl = MODE_LBL[mode][hi ? 0 : 1];
    if (typeof account === "undefined" || !account) { say(T("इसके लिए पहले साइन इन कीजिए।", "Please sign in first."), false); return; }
    await openScreen("erpprod/entry");
    const di = $("erpEntryDate"); if (!di || typeof loadErpEntrySheet !== "function") throw new Error(T("ERP Entry स्क्रीन नहीं मिली", "ERP Entry screen not found"));
    const thinking = say(T(`${dmy} की शीट पढ़ रही हूँ...`, `Reading the sheet of ${dmy}...`), false);
    di.value = iso; di.dispatchEvent(new Event("change", { bubbles: true }));
    await loadErpEntrySheet();
    thinking.remove();
    const d = typeof erpEntryData !== "undefined" ? erpEntryData : null;
    if (!d || d.dateISO !== iso) { const st = $("status"); say(T("❌ ", "❌ ") + (st && st.textContent ? st.textContent : T(`${dmy} का डेटा नहीं मिला`, `No data found for ${dmy}`)), false); return; }
    const heats = d.vouchers.map(v => v.heat);
    const phone = document.body.classList.contains("erpPhone"), pc = typeof erpBridge !== "undefined" && erpBridge && window.opener;
    if (!phone && !pc) {
      say(T(`${dmy}: ${heats.length} heats (${heats.join(", ")}) लोड हो गईं।\nPC पर भेजने के लिए Moltrix को ERP के बुकमार्क से खोलिए, फिर "${lbl}" चुनकर Send to ERP दबाइए।`,
        `${dmy}: ${heats.length} heats (${heats.join(", ")}) loaded.\nOn the PC, open Moltrix from the ERP bookmark, pick "${lbl}" and press Send to ERP.`), false);
      return;
    }
    const v = await card(T(`${dmy} की ${heats.length} heats (${heats.join(", ")})\n"${lbl}" ERP में भेजूँ?`, `${dmy}: ${heats.length} heats (${heats.join(", ")})\nSend "${lbl}" to the ERP?`),
      [[T("✅ हाँ", "✅ Yes"), "yes"], [T("❌ नहीं", "❌ No"), "no"]]);
    if (v !== "yes") { say(T("ठीक है, नहीं भेजा।", "OK, not sent."), false); return; }
    if (phone) {
      const b = document.querySelector('[data-erpapp="' + mode + '"]'); if (!b) throw new Error("button " + mode + " not found");
      b.click();
      say(T("ERP ऐप खुल रहा है - entry वहीं चलेगी। खत्म होने पर लॉग यहाँ पेस्ट करेंगे तो मैं समझा दूँगी।", "Opening the ERP app - the entry runs there. Paste its log here afterwards and I'll explain it."), false);
    } else {
      const sel = $("erpSendMode"); sel.value = mode; sel.dispatchEvent(new Event("change", { bubbles: true }));
      clickId("erpSendBtn");
      say(T("भेज दिया - अब ERP विंडो में Start दबाइए।", "Sent - now press Start in the ERP window."), false);
    }
  }

  // a run's log from the ERP panel / ERP app -> what happened, in plain words. Only what the log says.
  const ERP_HINTS = [
    [/check before saving failed/i, ["भरने के बाद ERP में कुछ लाइनें बदल गईं, इसलिए वाउचर सेव नहीं हुआ (गलत डेटा ERP में नहीं गया)। पैनल 2026.12.03.1 से ऐसी लाइनें खुद ठीक करता है - ऐप रिफ्रेश करके वही entry फिर चलाइए। फिर भी आए तो नया लॉग भेजिए, उसमें लिखा होगा कौन-सा फ़ील्ड बदला।",
      "Some lines changed in the ERP after they were filled, so the voucher was not saved (no wrong data went in). From panel 2026.12.03.1 such lines are put right by themselves - refresh the app and run the same entry again. If it still comes, send the new log: it names the field that changed."]],
    [/couldn't read the vouchers/i, ["ERP की Production Entry Listing पढ़ी नहीं जा सकी। नए महीने में खाली लिस्ट वाली दिक्कत 2026.12.03.2 में ठीक हो चुकी है - ऐप रिफ्रेश करके फिर चलाइए।",
      "The ERP's Production Entry Listing could not be read. The empty-list problem of a new month is fixed in 2026.12.03.2 - refresh the app and run again."]],
    [/already approved/i, ["उस तारीख का वाउचर पहले ही approve हो चुका है, उसमें heats नहीं जुड़ सकतीं। अगर वो किसी दूसरी तारीख का है तो \"Voucher of\" बॉक्स में NEW लिखकर Start कीजिए।",
      "That date's voucher is already approved, so heats can't be added. If it belongs to another date, type NEW in the \"Voucher of\" box and Start."]],
    [/timed out/i, ["ERP ने समय पर जवाब नहीं दिया (धीमा था)। पैनल ऐसी heats को आखिर में Normal speed पर दोबारा करता है; फिर भी बचें तो वही entry दोबारा चलाइए - जो heats वाउचर में हैं, वो छोड़ दी जाती हैं।",
      "The ERP did not answer in time (it was slow). The panel tries such heats again at the end at Normal speed; if some are still left, run the same entry again - heats already in the voucher are skipped."]],
    [/login failed/i, ["ERP लॉगिन नहीं हुआ - ऐप के ⚙ में ERP ID / पासवर्ड जाँचिए।", "ERP login failed - check the ERP ID / password in the app's ⚙."]],
    [/stock/i, ["स्टॉक कम है या नहीं मिला - पहले देखिए कि प्रोडक्शन approve हुआ है और गोडाउन में स्टॉक है।", "Stock was short or not found - check the production is approved and the godown has the stock."]],
    [/same problem on two heats/i, ["एक ही गलती दो heats पर आई, इसलिए पैनल रुक गया - ERP स्क्रीन का स्क्रीनशॉट भेजिए।", "The same error came on two heats, so the panel stopped - send a screenshot of the ERP screen."]]
  ];
  async function explainLog(text, hi) {
    const T = (h, e) => hi ? h : e, out = [];
    const head = /One voucher for (\d{2}-\d{2}-\d{4}):\s*(\d+)\s*heat\(s\)\s*-\s*([0-9.,\s]+?)(?=\s+Heat\b|\s+billet\b|$)/i.exec(text);
    const date = head ? head[1] : "", heats = head ? head[3].split(/[,\s]+/).filter(Boolean) : [];
    const okN = (text.match(/✓/g) || []).length;
    const saved = [...text.matchAll(/\bsaved\s+([A-Z0-9]{4,}-\d{3,})(?::\s*(\d+)\s*heat\(s\)\s*-\s*([0-9.,\s]+))?/gi)].map(m => ({ vr: m[1], heats: m[3] ? m[3].split(/[,\s]+/).filter(Boolean) : null }));
    const already = [...text.matchAll(/these heats are already in\s+([A-Z0-9]{4,}-\d{3,})/gi)].map(m => m[1]);
    const approved = [...text.matchAll(/\bapproved\s+([A-Z0-9]{4,}-\d{3,})/gi)].map(m => m[1]);
    const errs = [...text.matchAll(/✗\s*(.+?)(?=\s+-\s+(?:this voucher|this heat|but heat)|\s+✗|\s{2,}|\n|$)/g)].map(m => m[1].trim()).filter(Boolean);
    const notSaved = (text.match(/NOT saved/g) || []).length, retry = /will try it again at the end/i.test(text);
    const fin = /Finished:\s*(\d+)\s+of\s+(\d+)/i.exec(text);
    if (date) out.push(T(`📅 ${date}: ${heats.length} heats (${heats.join(", ")})`, `📅 ${date}: ${heats.length} heats (${heats.join(", ")})`));
    if (okN) out.push(T(`✓ ${okN} लाइनें/काम ठीक भरे गए`, `✓ ${okN} lines/steps filled correctly`));
    saved.forEach(x => out.push(T(`💾 सेव: ${x.vr}${x.heats ? ` (${x.heats.join(", ")})` : ""}`, `💾 Saved: ${x.vr}${x.heats ? ` (${x.heats.join(", ")})` : ""}`)));
    already.forEach(v => out.push(T(`💾 heats पहले से ${v} में थीं`, `💾 heats were already in ${v}`)));
    approved.forEach(v => out.push(T(`✅ approve: ${v}`, `✅ Approved: ${v}`)));
    if (notSaved) out.push(T(`❌ ${notSaved} बार सेव नहीं हुआ${retry ? " (पैनल इसे आखिर में दोबारा चलाने वाला था - उसका नतीजा इस लॉग में नहीं है)" : ""}`, `❌ Not saved ${notSaved} time(s)${retry ? " (the panel was to try it again at the end - that result is not in this log)" : ""}`));
    if (fin) out.push(T(`🏁 कुल: ${fin[2]} में से ${fin[1]} heats हुईं`, `🏁 Total: ${fin[1]} of ${fin[2]} heats done`));
    const seen = new Set();
    errs.forEach(e => {
      const h = ERP_HINTS.find(([re]) => re.test(e));
      const key = h ? h[0].source : e.slice(0, 60); if (seen.has(key)) return; seen.add(key);
      out.push(T("⚠️ गलती: ", "⚠️ Error: ") + (e.length > 160 ? e.slice(0, 160) + " …" : e));
      out.push("👉 " + (h ? h[1][hi ? 0 : 1] : T("इसका कारण मैं लॉग से तय नहीं कर सकती - ERP स्क्रीन का स्क्रीनशॉट भेजिए।", "I can't tell the cause from the log - send a screenshot of the ERP screen.")));
    });
    if (!fin && !saved.length && !already.length && notSaved) out.push("👉 " + T("लॉग के हिसाब से ये वाउचर सेव नहीं हुआ। ऊपर बताया सुधार करके वही entry दोबारा चलाइए।", "By the log this voucher was not saved. Do the fix above and run the same entry again."));
    // production heats the log shows as saved -> the pending record (only a production run: "One voucher for ...")
    if (date && heats.length && window.erpHeatStAdd) {
      const evs = [];
      saved.forEach(x => (x.heats || (notSaved ? [] : heats)).forEach(h => evs.push({ mode: "full", date, heat: h, vr: x.vr })));
      already.forEach(v => heats.forEach(h => evs.push({ mode: "full", date, heat: h, vr: v })));
      if (evs.length) { await window.erpHeatStAdd(evs); out.push(T("📝 सेव हुई heats \"ERP में बाकी\" वाले रिकॉर्ड में जोड़ दीं।", "📝 The saved heats were added to the \"pending in the ERP\" record.")); }
    }
    return out.length ? out.join("\n") : T("इस लॉग में ERP entry की कोई जानकारी नहीं मिली।", "NOT FOUND - this log has nothing about an ERP entry.");
  }

  // which heats of a date (or the last 3 days) are not yet in the ERP - production / approve / QC / M2M - by Moltrix's record
  async function pendingHeats(iso, hi) {
    const T = (h, e) => hi ? h : e;
    if (typeof erpEntryFetch !== "function" || !window.erpHeatStLoad) throw new Error("ERP Entry not loaded");
    if (typeof account === "undefined" || !account) return T("इसके लिए पहले साइन इन कीजिए।", "Please sign in first.");
    if (window.erpPhoneEvents) await window.erpPhoneEvents();
    const rec = await window.erpHeatStLoad();
    const dates = iso ? [iso] : [todayIso(), addDaysIso(todayIso(), -1), addDaysIso(todayIso(), -2)];
    const out = [];
    for (const dIso of dates) {
      const dmy = dmyOfIso(dIso);
      let d; try { d = await erpEntryFetch(dIso); } catch (e) { if (iso) out.push(`📅 ${dmy}: ` + T("Reports शीट में heats नहीं मिलीं", "no heats in the Reports sheet") + ` (${e.message})`); continue; }
      const heats = d.vouchers.map(v => v.heat), rolled = d.vouchers.filter(v => v.lines.some(l => l.kind === "R")).map(v => v.heat);
      const st = h => rec[dmy + "|" + h] || {};
      const anyRec = heats.some(h => Object.keys(st(h)).length);
      out.push(`📅 ${dmy}: ${heats.length} heats`);
      if (!anyRec) { out.push("   " + T("इस तारीख का Moltrix में कोई रिकॉर्ड नहीं - Moltrix से हुई entries 03-12-2026 से ही दर्ज होती हैं, हाथ से हुई entries यहाँ नहीं दिखतीं।",
        "NOT FOUND in Moltrix's record - entries through Moltrix are recorded from 03-12-2026 on; entries made by hand don't show here.")); continue; }
      [["prod", T("प्रोडक्शन", "Production"), heats], ["approve", "Approve", heats], ["qc", "QC", heats], ["qcapp", "QC Approve", heats], ["m2m", "M2M", rolled]].forEach(([k, name, list]) => {
        if (!list.length) return;
        const left = list.filter(h => !st(h)[k]);
        out.push(`   ${name}: ` + (left.length ? T(`बाकी ${left.length} - ${left.join(", ")}`, `pending ${left.length} - ${left.join(", ")}`) : T("✓ सब हो गईं", "✓ all done")));
      });
    }
    if (!out.length) return T("पिछले 3 दिनों की Reports शीट में कोई heat नहीं मिली।", "NOT FOUND - no heats in the Reports sheet for the last 3 days.");
    out.push(T("(सिर्फ़ Moltrix से हुई entries गिनी जाती हैं।)", "(Only entries made through Moltrix are counted.)"));
    return out.join("\n");
  }

  // a multi-line log pasted into the one-line chat box would lose its lines: send it straight away as it is
  (function () {
    const inp = $("kashviInput"); if (!inp) return;
    inp.addEventListener("paste", ev => {
      const t = (ev.clipboardData || window.clipboardData || { getData: () => "" }).getData("text");
      if (!t || !/\n/.test(t) || !looksLog(t)) return;
      ev.preventDefault(); inp.value = "";
      _askChatTarget = "kashviChat"; ask(t.trim());
    });
  })();

  /* ===================== knowledge (10-Dec-2026) =====================
     search_knowledge looks in the app's own knowledge (Indian Standards, SOP / WI, help notes - the same index as the
     app's search) and in the documents of the OneDrive folder "Kashvi" (PDF, Word, text, CSV, Excel). Their text is
     read once and kept in this phone's cache (Cache Storage, per file version), so the next questions are quick. */
  const KB_FOLDER = "Kashvi", GRAPH = "https://graph.microsoft.com/v1.0";
  const KB_TYPES = /\.(pdf|docx|txt|md|csv|xlsx|xls)$/i;
  const words = q => (typeof qTokens === "function" ? qTokens(q) : String(q).toLowerCase().split(/[^a-z0-9.%ऀ-ॿ]+/)).filter(w => w.length > 1);
  // the parts of a text that match the question best, in their own order, up to max characters
  function passage(text, query, max) {
    const toks = words(query);
    const parts = String(text).split(/\n+| · |(?<=[.;:])\s+(?=[A-Z0-9(])/).map(x => x.trim()).filter(Boolean);
    if (!toks.length) return String(text).slice(0, max);
    const scored = parts.map((p, i) => { const l = p.toLowerCase(); return { i, p, s: toks.reduce((a, t) => a + (l.includes(t) ? 1 : 0), 0) }; });
    const pick = new Set(); let len = 0;
    scored.filter(x => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).some(x => {
      [x.i - 1, x.i, x.i + 1].forEach(k => { if (k >= 0 && k < parts.length && !pick.has(k) && len < max) { pick.add(k); len += parts[k].length + 1; } });
      return len >= max;
    });
    const out = [...pick].sort((a, b) => a - b).map(k => parts[k]).join("\n");
    return (out || String(text).slice(0, max)).slice(0, max);
  }
  const hitsIn = (text, toks) => { const l = String(text).toLowerCase(); return toks.reduce((a, t) => a + (l.includes(t) ? 1 : 0), 0); };

  let _kbList = null, _kbAt = 0;
  async function kbFiles() {   // the folder's files (and one level of sub-folders), kept 5 minutes
    if (_kbList && Date.now() - _kbAt < 300000) return _kbList;
    const token = await getToken();
    const list = async path => {
      const r = await fetch(GRAPH + "/me/drive/root:/" + path.split("/").map(encodeURIComponent).join("/") + ":/children?$select=id,name,size,file,folder,eTag&$top=200", { headers: { Authorization: "Bearer " + token } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("OneDrive error " + r.status);
      return (await r.json()).value || [];
    };
    const top = await list(KB_FOLDER);
    if (!top) { _kbList = []; _kbAt = Date.now(); return _kbList; }
    let files = top.filter(f => f.file).map(f => Object.assign({ path: f.name }, f));
    for (const d of top.filter(f => f.folder).slice(0, 10)) {
      const sub = await list(KB_FOLDER + "/" + d.name) || [];
      files = files.concat(sub.filter(f => f.file).map(f => Object.assign({ path: d.name + "/" + f.name }, f)));
    }
    _kbList = files.filter(f => KB_TYPES.test(f.name) && f.size < 25e6).slice(0, 80); _kbAt = Date.now();
    return _kbList;
  }
  async function kbText(f) {   // a file's text: from the cache, or read now (and cached)
    const key = "https://kashvi-kb.local/" + encodeURIComponent(f.id + "|" + f.eTag);
    let cache = null; try { cache = await caches.open("kashvi-kb"); const hit = await cache.match(key); if (hit) return await hit.text(); } catch (e) {}
    const token = await getToken();
    const r = await fetch(GRAPH + "/me/drive/items/" + f.id + "/content", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw new Error("could not open " + f.name + " (" + r.status + ")");
    const text = (await fileText(f.name, await r.arrayBuffer(), f.id)).text || "";
    try { if (cache && text) await cache.put(key, new Response(text)); } catch (e) {}
    return text;
  }
  async function searchKnowledge(query) {
    query = query.trim(); if (!query) return { error: "empty query" };
    const toks = words(query), found = [];
    if (typeof searchApp === "function") {
      try {
        const need = toks.length <= 2 ? toks.length : Math.ceil(toks.length * 0.6);   // most of the key words must be in it
        searchApp(query).filter(r => r.e.kind !== "section" && hitsIn(r.e.title + " " + r.e.text + " " + (r.e.extra || ""), toks) >= need).slice(0, 3).forEach(r => {
          const e = r.e, src = { std: "Indian Standard (Moltrix app)", sop: "SOP / WI (Moltrix app)", faq: "Moltrix app help" }[e.kind] || "Moltrix app";
          const full = e.kind === "sop" && typeof SOP_LIST !== "undefined" && typeof sopPlainText === "function"
            ? sopPlainText(SOP_LIST.find(x => x.id === e.sop) || {}) : e.text + (e.extra ? " · " + e.extra : "");
          found.push({ source: src, title: e.title, text: passage(full, query, 1300) });
        });
      } catch (e) {}
    }
    let files = [], note = "";
    try { files = await kbFiles(); } catch (e) { note = "OneDrive folder '" + KB_FOLDER + "' could not be read: " + e.message; }
    if (!note && !files.length) note = "OneDrive folder '" + KB_FOLDER + "' is empty or missing - documents put there can be searched.";
    const scored = [];
    for (const f of files) {
      let t = ""; try { t = await kbText(f); } catch (e) { continue; }
      const s = hitsIn(f.path, toks) * 2 + hitsIn(t, toks);
      if (s > 0) scored.push({ f, t, s });
    }
    scored.sort((a, b) => b.s - a.s).slice(0, 3).forEach(x => found.push({ source: "OneDrive " + KB_FOLDER + "/" + x.f.path, title: x.f.name, text: passage(x.t, query, 1300), parts: Math.ceil(x.t.length / 3500) }));
    return { query, found: found.length ? found : "NOT FOUND", documents_in_folder: files.length, note: note || undefined };
  }
  async function readDocument(name, part) {
    const n = name.toLowerCase().trim(); if (!n) return { error: "name needed" };
    let text = null, title = name;
    const ak = Object.keys(attached).find(k => k.toLowerCase() === n || k.toLowerCase().includes(n));
    if (ak) { text = attached[ak]; title = ak; }
    else {
      const files = await kbFiles();
      const f = files.find(x => x.name.toLowerCase() === n || x.path.toLowerCase() === n) || files.find(x => x.path.toLowerCase().includes(n));
      if (!f) return { error: "NOT FOUND - no document named " + name };
      text = await kbText(f); title = f.path;
    }
    const parts = Math.max(1, Math.ceil(text.length / 3500)); part = Math.min(Math.max(1, part), parts);
    return { document: title, part, of_parts: parts, text: text.slice((part - 1) * 3500, part * 3500) || "(no text)" };
  }

  /* ---------- a file's text: PDF (pdf.js; pictures only -> read as pictures), Word, text, CSV, Excel, photo ---------- */
  async function fileText(name, buf, driveId) {
    const ext = (/\.([a-z0-9]+)$/i.exec(name) || [, ""])[1].toLowerCase();
    if (/^(txt|md|csv)$/.test(ext)) return { text: new TextDecoder().decode(buf).slice(0, 400000) };
    if (/^(xlsx|xls)$/.test(ext)) {
      const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
      return { text: wb.SheetNames.slice(0, 6).map(sn => "Sheet " + sn + ":\n" + XLSX.utils.sheet_to_csv(wb.Sheets[sn], { blankrows: false }).split("\n").slice(0, 300).join("\n")).join("\n\n").slice(0, 400000) };
    }
    if (ext === "docx") return { text: await docxText(buf, driveId) };
    if (ext === "pdf") {
      const lib = await loadPdfJs();
      const pdf = await lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
      const pages = [];
      for (let i = 1; i <= Math.min(pdf.numPages, 80); i++) {
        const c = await (await pdf.getPage(i)).getTextContent();
        let line = "", lastY = null, out = [];
        c.items.forEach(it => { const y = it.transform ? Math.round(it.transform[5]) : 0; if (lastY !== null && Math.abs(y - lastY) > 3) { out.push(line); line = ""; } line += (line && !/\s$/.test(line) ? " " : "") + it.str; lastY = y; });
        out.push(line);
        pages.push(out.join("\n").replace(/[ \t]+/g, " ").trim());
      }
      const text = pages.map((t, i) => t ? "[page " + (i + 1) + "]\n" + t : "").filter(Boolean).join("\n");
      return { text, pdf, scanned: text.replace(/\[page \d+\]|\s/g, "").length < 30 * pages.length };   // almost no text: pictures of pages
    }
    throw new Error("this file type cannot be read: " + name);
  }
  async function docxText(buf, driveId) {
    try {
      const z = XLSX.CFB.read(new Uint8Array(buf), { type: "array" });
      const e = XLSX.CFB.find(z, "word/document.xml") || XLSX.CFB.find(z, "/word/document.xml");
      if (e && e.content) {
        const xml = new TextDecoder().decode(e.content instanceof Uint8Array ? e.content : new Uint8Array(e.content));
        return xml.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<\/w:tc>/g, " | ").replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\n{3,}/g, "\n\n").trim();
      }
    } catch (e) {}
    if (!driveId) throw new Error("Word file could not be read");
    const token = await getToken();   // OneDrive turns the Word file into a PDF
    const r = await fetch(GRAPH + "/me/drive/items/" + driveId + "/content?format=pdf", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw new Error("Word file could not be read (" + r.status + ")");
    return (await fileText("x.pdf", await r.arrayBuffer())).text;
  }
  async function vision(images, question) {   // pictures -> their text, read by the brain's vision model
    const token = await getToken();
    const r = await fetch(BRAIN + "?kashvi=1", { method: "POST", body: JSON.stringify({ token, vision: 1, images, question: String(question || "").slice(0, 400) }) });
    if (!r.ok) throw new Error("Kashvi's brain did not answer (" + r.status + ")");
    const j = await r.json(); if (!j.ok) throw new Error(j.error || "picture not read");
    return j.text;
  }
  const canvasJpeg = (cv, maxSide) => {
    const k = Math.min(1, maxSide / Math.max(cv.width, cv.height));
    if (k < 1) { const c2 = document.createElement("canvas"); c2.width = Math.round(cv.width * k); c2.height = Math.round(cv.height * k); c2.getContext("2d").drawImage(cv, 0, 0, c2.width, c2.height); cv = c2; }
    return cv.toDataURL("image/jpeg", 0.85);
  };
  function imageJpeg(file) {
    return new Promise((res, rej) => {
      const img = new Image(); img.onload = () => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0); URL.revokeObjectURL(img.src); res(canvasJpeg(c, 1600)); };
      img.onerror = () => rej(new Error("picture could not be opened")); img.src = URL.createObjectURL(file);
    });
  }
  async function readAttachment(file) {
    if (file.size > 25e6) throw new Error("file too large (max 25 MB)");
    if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) return { text: await vision([await imageJpeg(file)]), how: "picture" };
    const r = await fileText(file.name, await file.arrayBuffer());
    if (r.pdf && r.scanned) {   // a scanned PDF: read its first 3 pages as pictures
      const imgs = [];
      for (let i = 1; i <= Math.min(3, r.pdf.numPages); i++) {
        const pg = await r.pdf.getPage(i), vp = pg.getViewport({ scale: 1 }), sc = Math.min(2, 1600 / Math.max(vp.width, vp.height));
        const v2 = pg.getViewport({ scale: sc }), c = document.createElement("canvas"); c.width = v2.width; c.height = v2.height;
        await pg.render({ canvasContext: c.getContext("2d"), viewport: v2 }).promise; imgs.push(canvasJpeg(c, 1600));
      }
      return { text: await vision(imgs), how: "scanned PDF, first " + imgs.length + " page(s) read as pictures" };
    }
    return { text: r.text, how: "text" };
  }
  function attachNote(a) {
    const head = "Attached: " + a.name + " (" + a.how + ", " + a.text.length + " characters" + (a.text.length > 4000 ? "; this is part 1 - read_document gives the rest" : "") + ")";
    return head + "\n" + a.text.slice(0, 4000);
  }
  function showAttach() {
    const b = $("kashviAttach"); if (!b) return;
    b.textContent = pendingAttach ? "📎✓" : "📎";
    b.title = pendingAttach ? "Attached: " + pendingAttach.name + " (goes with your next question)" : "Attach a photo, PDF, Word, Excel or text file";
  }
  (function attachButton() {   // 📎 in Kashvi's chat box (photo / camera / PDF / Word / Excel / text)
    const send = $("kashviSend"); if (!send || $("kashviAttach")) return;
    const pick = document.createElement("input"); pick.type = "file"; pick.hidden = true;
    pick.accept = "image/*,video/*,.pdf,.docx,.txt,.md,.csv,.xlsx,.xls"; pick.multiple = true;
    const b = document.createElement("button"); b.id = "kashviAttach"; b.type = "button"; b.setAttribute("aria-label", "Attach a file");
    b.style.cssText = "background:none;border:none;font-size:20px;cursor:pointer;padding:0 6px;";
    send.parentNode.insertBefore(b, $("kashviMic") || send); send.parentNode.appendChild(pick); showAttach();
    // only the owner's accounts use the AI brain: the 📎 shows only for them
    const owner = () => { try { return !!account && typeof accountRole === "function" && accountRole(account) === "owner"; } catch (e) { return false; } };
    const panel = $("kashviPanel"), vis = () => { b.style.display = owner() ? "" : "none"; };
    vis(); if (panel) new MutationObserver(vis).observe(panel, { attributes: true, attributeFilter: ["class"] });
    b.addEventListener("click", () => { if (pendingAttach) { pendingAttach = null; showAttach(); say("📎 Attachment removed.", false); return; } pick.value = ""; pick.click(); });
    let reading = 0;
    const isImg = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name), isVid = f => /^video\//.test(f.type) || /\.(mp4|webm|mov|3gp|mkv)$/i.test(f.name);
    pick.addEventListener("change", async () => {
      const files = [...(pick.files || [])]; if (!files.length) return;
      const my0 = ++reading;
      // photos and videos are kept for editing (edit_photo, edit_video, slideshow ...); one photo alone is also read
      const mediaFiles = files.filter(f => isImg(f) || isVid(f));
      const kept = [];
      if (mediaFiles.length && window.kashviMedia) for (const f of mediaFiles.slice(0, 30)) { try { kept.push(await kashviMedia.register(f)); } catch (e) {} }
      if (files.length > 1 || (mediaFiles.length && isVid(files[0]))) {
        if (my0 !== reading) return;
        const docs = files.filter(f => !isImg(f) && !isVid(f));
        const desc = kept.map(k => k.name + " (" + (k.kind === "video" ? "video " + (k.dur ? Math.round(k.dur * 10) / 10 + " s, " : "") : "photo ") + (k.w ? k.w + "x" + k.h : "") + ")").join(", ");
        pendingAttach = { name: kept.map(k => k.name).join(", ") || files[0].name, text: (desc ? "Kept for editing: " + desc + "." : "") + (docs.length ? " Not read (attach documents one at a time): " + docs.map(d => d.name).join(", ") : ""), how: "photos / videos" };
        showAttach(); say("📎 " + (kept.length ? kept.length + " photo / video file(s) ready: " + kept.map(k => k.name).join(", ") + ". Tell me what to do with them." : "Attach documents one at a time."), false);
        return;
      }
      const f = files[0];
      const my = my0;   // only the last picked file counts
      const note = say("📎 " + f.name + " - reading...", false);
      try {
        const r = await readAttachment(f);
        if (my !== reading) { note.remove(); return; }
        if (!r.text || !r.text.trim()) throw new Error("no text found in it");
        pendingAttach = { name: f.name, text: r.text.trim() + (kept.length ? "\n(The photo is also kept for editing as " + kept[0].name + ".)" : ""), how: r.how }; attached[f.name] = pendingAttach.text; showAttach();
        note.textContent = "📎 " + f.name + " is read (" + pendingAttach.text.length + " characters). Now ask your question about it.";
        const inp = $("kashviInput"); if (inp) inp.focus();
      } catch (e) { note.textContent = "⚠️ " + f.name + ": " + String(e && e.message || e).slice(0, 200); }
    });
  })();

  /* ---------- sheet_stats: count / sum / average / min / max of a sheet range, with a filter and groups ---------- */
  const colNum = L => String(L).toUpperCase().split("").reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
  const colName = n => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  async function sheetStats(a) {
    const [y, m0] = monthOf(String(a.month || "")); const w = await workbook(y, m0);
    if (!w) return { error: "NOT FOUND - no Reports file for " + a.month };
    const range = String(a.range || "").toUpperCase().replace(/\s/g, "");
    const rm = /^([A-Z]{1,3})(\d{1,5}):([A-Z]{1,3})(\d{1,5})$/.exec(range); if (!rm) return { error: "range like A3:AH900" };
    if (+rm[4] - +rm[2] > 3000) return { error: "max 3000 rows at a time" };
    const v = await rangeValues(w.wb, String(a.sheet || ""), range);
    if (v.length < 2) return { error: "NOT FOUND - no rows" };
    const c0 = colNum(rm[1]), head = v[0].map((h, i) => String(h == null ? "" : h).replace(/\s+/g, " ").trim() || colName(c0 + i));
    const colOf = x => {
      x = String(x || "").trim(); if (!x) return -1;
      if (/^[A-Z]{1,3}$/i.test(x) && colNum(x) >= c0 && colNum(x) < c0 + head.length) return colNum(x) - c0;
      const l = x.toLowerCase(); let i = head.findIndex(h => h.toLowerCase() === l); if (i < 0) i = head.findIndex(h => h.toLowerCase().includes(l)); return i;
    };
    let rows = v.slice(1).filter(r => r.some(c => c !== "" && c != null));
    if (a.where) {
      const f = /^(.+?)\s*(>=|<=|!=|=|>|<|contains)\s*(.+)$/i.exec(String(a.where)); if (!f) return { error: "where like 'C > 0.12' or 'Grade = SAE 1008'" };
      const ci = colOf(f[1]); if (ci < 0) return { error: "column not found: " + f[1] };
      const op = f[2].toLowerCase(), want = f[3].trim().replace(/^['"]|['"]$/g, ""), wn = parseFloat(want);
      rows = rows.filter(r => { const c = r[ci], n = typeof c === "number" ? c : parseFloat(c), sv = String(c == null ? "" : c).trim().toLowerCase();
        if (op === "contains") return sv.includes(want.toLowerCase());
        if (op === "=") return isNaN(wn) || isNaN(n) ? sv === want.toLowerCase() : n === wn;
        if (op === "!=") return isNaN(wn) || isNaN(n) ? sv !== want.toLowerCase() : n !== wn;
        if (isNaN(n) || isNaN(wn)) return false;
        return op === ">" ? n > wn : op === "<" ? n < wn : op === ">=" ? n >= wn : n <= wn; });
    }
    let cols = (Array.isArray(a.columns) ? a.columns : []).map(colOf).filter(i => i >= 0);
    if (!cols.length) cols = head.map((h, i) => i).filter(i => !/date/i.test(head[i]) && rows.some(r => typeof r[i] === "number"));
    cols = cols.slice(0, 12);
    const r4 = x => Math.round(x * 10000) / 10000;
    const stat = (list, i) => { const ns = list.map(r => r[i]).filter(x => typeof x === "number"); if (!ns.length) return { count: 0 };
      const sum = ns.reduce((p, q) => p + q, 0); return { count: ns.length, sum: r4(sum), avg: r4(sum / ns.length), min: r4(Math.min(...ns)), max: r4(Math.max(...ns)) }; };
    const out = { file: w.path, sheet: a.sheet, range, rows_used: rows.length, where: a.where || undefined, columns: {} };
    cols.forEach(i => { out.columns[colName(c0 + i) + " " + head[i]] = stat(rows, i); });
    if (a.group_by) {
      const gi = colOf(a.group_by); if (gi < 0) return { error: "group_by column not found: " + a.group_by };
      const isDate = /date/i.test(head[gi]), key = c => typeof c === "number" && isDate && c > 40000 ? serialIso(c) : String(c == null || c === "" ? "(blank)" : c).trim();
      const g = {}; rows.forEach(r => { (g[key(r[gi])] = g[key(r[gi])] || []).push(r); });
      out.group_by = head[gi]; out.groups = Object.keys(g).slice(0, 40).map(k => { const o = { group: k, rows: g[k].length };
        cols.slice(0, 4).forEach(i => { const s = stat(g[k], i); if (s.count) o[head[i]] = { sum: s.sum, avg: s.avg }; }); return o; });
      if (Object.keys(g).length > 40) out.groups_note = Object.keys(g).length + " groups - first 40 shown";
    }
    return out;
  }

  /* ---------- get_iso: the app's ISO 9001 / NABL records (NCR / CAPA, calibration log, vendor evaluations,
     quality objectives, audit-ready checklists) ---------- */
  function getIso(record, status) {
    const today = typeof todayISO === "function" ? todayISO() : new Date().toISOString().slice(0, 10);
    const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const flat = o => { const r = {}; Object.keys(o || {}).forEach(k => { const v = o[k]; if (v == null || v === "" || typeof v === "object") return; r[k] = typeof v === "string" ? v.slice(0, 160) : v; }); return r; };
    const safe = f => { try { return f(); } catch (e) { return []; } };
    const out = {}, want = k => record === "all" || record === k || (record === "audit" && /^audit/.test(k));
    if (want("ncr")) {
      let l = safe(() => getNcrList()).map(flat);
      const open = l.filter(r => r.status !== "closed");
      if (/open/i.test(status)) l = open; else if (/closed/i.test(status)) l = l.filter(r => r.status === "closed");
      out.ncr = { total: safe(() => getNcrList()).length, open: open.length, past_target: open.filter(r => r.targetDate && r.targetDate < today).length,
        list: record === "all" ? undefined : l.slice(-40) };
    }
    if (want("calibration")) {
      let l = safe(() => getCalList()).map(flat);
      const over = l.filter(r => r.dueDate && r.dueDate < today), soon = l.filter(r => r.dueDate && r.dueDate >= today && r.dueDate <= in30);
      if (/over/i.test(status)) l = over; else if (/due|soon/i.test(status)) l = soon;
      out.calibration = { instruments: safe(() => getCalList()).length, overdue: over.length, due_in_30_days: soon.length, today,
        list: record === "all" ? undefined : l.slice(0, 60) };
    }
    if (want("vendor")) { const l = safe(() => getVenList()).map(flat); out.vendor_evaluations = { total: l.length, list: record === "all" ? undefined : l.slice(-40) }; }
    if (want("objectives")) { let t = {}; try { t = getObjTargets() || {}; } catch (e) {} out.quality_objective_targets = t; }
    if (want("audit_9001") || want("audit_17025")) {
      let a = {}; try { a = typeof auditStatus === "function" ? auditStatus() : {}; } catch (e) {}
      const pick = k => { const l = a[k] || []; return { ready: l.filter(x => x.ready).length + " of " + l.length, items: record === "all" ? l.filter(x => !x.ready).map(x => x.clause + " " + x.item) : l }; };
      if (want("audit_9001")) out.audit_ready_iso9001 = pick("9001");
      if (want("audit_17025")) out.audit_ready_nabl_17025 = pick("17025");
      if (record === "all") out.note = "audit items listed are the ones NOT ready";
    }
    if (!Object.keys(out).length) return { error: "record: ncr, calibration, vendor, objectives, audit_9001, audit_17025 or all" };
    out.records_on = "this phone (the app's ISO 9001 screens)";
    return out;
  }

  /* ---------- app_features: what Moltrix itself has (its screens, what each screen offers, its help notes), so
     questions about the app or ideas to improve it are answered from the app, not from general knowledge ---------- */
  function appFeatures(query) {
    let idx = [];
    try { if (typeof buildQueryIndex === "function") { if (typeof _qIndex !== "undefined" && _qIndex) idx = _qIndex; else idx = buildQueryIndex() || []; } } catch (e) {}
    if (!Array.isArray(idx) || !idx.length) { try { idx = (searchApp("report") || []).map(r => r.e); } catch (e) {} }
    const screens = idx.filter(e => e.kind === "section"), faq = idx.filter(e => e.kind === "faq");
    const outside = "Outside the app screens: the Telegram bot (all reports as PDF / JPG, a daily summary, off-spec heat alerts checked every hour, other users only if the owner approves them) and Kashvi (answers, reports, entries, standards / SOP / ISO records, documents, web search, photos and files).";
    if (!query.trim()) {
      return { screens: screens.map(e => e.title).filter((t, i, a) => a.indexOf(t) === i).join(" | ").slice(0, 3800),
        help_notes: faq.map(f => f.title), also: outside, how: "ask app_features again with a topic (e.g. 'export Excel', 'alerts') to see what the matching screens offer" };
    }
    const toks = words(query), need = Math.max(1, Math.ceil(toks.length / 2));   // at least half the key words
    const hits = screens.concat(faq).map(e => ({ e, n: hitsIn(e.title + " " + e.text + " " + (e.extra || ""), toks), s: hitsIn(e.title + " " + e.text + " " + (e.extra || ""), toks) + hitsIn(e.title, toks) * 2 })).filter(x => x.n >= need)
      .sort((a, b) => b.s - a.s).slice(0, 5)
      .map(x => ({ screen: x.e.kind === "faq" ? "help: " + x.e.title : x.e.title, open_with: x.e.go ? x.e.go + (x.e.sub ? "/" + x.e.sub[1] : "") : undefined, offers: passage(x.e.text + (x.e.extra ? " · " + x.e.extra : ""), query, 600) }));
    return { query, found: hits.length ? hits : "NOT FOUND in the app's screens", also: outside };
  }

  window.kashviAI = ask;
  // for js/kashvi-more.js
  // one question to the free AI outside of the talk (js/kashvi-lab.js): its text; waits by itself at the minute's limit
  async function once(text, tell) {
    for (let w = 0; ; w++) {
      const r = await fetch(BRAIN + "?kashvi=1", { method: "POST", body: JSON.stringify({ token: await getToken(), messages: [{ role: "user", content: text }], lang: "en", screen: "home" }) }); if (!r.ok) throw new Error("Kashvi's brain did not answer (" + r.status + ")");
      const j = await r.json(); if (j.ok) return String(j.message && j.message.content || ""); if (!j.limit || w >= MAX_WAITS) throw new Error(j.error || "no reply");
      if (tell) tell("The free AI's limit for this minute is reached - going on in 1 minute…"); await sleep(window.kashviMore && kashviMore.waitMs || 62000);
    }
  }
  window.__kv = { once, say, card, isHi, dateIn, today: todayIso, addDays: addDaysIso, heatsIn, offOf, getProduction, getOffspec, pendingHeats };
  // a photo -> its text, read by the brain's vision model (owner accounts); used by Reports -> SPECTRO
  window.kashviVision = async (file, question) => vision([await imageJpeg(file)], question);
})();
