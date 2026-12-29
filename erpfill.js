/* Moltrix → Lighthouse ERP filler  (loaded by the "Moltrix ERP" bookmark on the ERP page)
   1. Bookmark loads this file on the ERP page and shows a small panel.
   2. "Open Moltrix" opens Moltrix (already signed in to OneDrive); there you pick the
      date and press "Send to ERP". Moltrix sends the ERP Entry Sheet here with postMessage.
   3. Tick the heats and press Start. For every heat the filler creates a Production Entry
      (series Q2) through the ERP's own screens, fills the billet lines and the RM
      consumption, and saves it (Unapproved). Every value is read back and checked
      before saving; a heat with any problem is NOT saved and is reported.
   Modes:  full – billets + ONE RM line of 0.001 MT, of the first RM item with SMS1 stock (the ERP refuses a
                  Production Entry without an RM line); the rest of the consumption goes in with cons mode.
                  RM Report still empty for the date: the previous day's biggest item with stock (heat.rmPh).
           prod – billets only (only works if the ERP admin makes RM consumption optional)
           cons – open the heat's saved voucher and add the RM lines that are missing
                  (also the quantity still lacking for items entered as 0.001 MT placeholder; a 0.001 MT line
                  of an item not used on that date is removed).
           qc   – Production QC (series 2G, HEAT WISE ANALYSIS): (29-Dec-2026, ERP change) one entry for EVERY billet
                  size of the heat (every ERP item in its production), the same values in each: the BIS Doc Final row (C Mn P S Si N S+P CE, Bend, Camber,
                  Length, Width, Freedom From Defects, Grade if asked), QC Time = heat date
                  10:00 (shift A), every test Pass. Needs the production voucher approved (only
                  approved vouchers are in the ERP's Batch No. list). Start on Production QC.
           grnmulti – (17-Dec-2026) GRN - Multi Against WB Slip (03.03.03.05): series GA, Transaction Type PD (Domestic
                  Purchase), From - To date, Show (the ERP lists the pending weighbridge slips), Assign Default Values:
                  Godown BC SHED (SMS1), Cost RAW MATERIAL (CD002), Copy Reached Qty to Acc.Qty, only the raw material
                  slips (item code R...) ticked, Default, every ticked slip re-checked (godown, accepted = reached), Save.
           m2m  – Material to Material Transfer (series BL), one voucher per heat and length for the hot charging (R)
                  billets: SMS2 (F03..) -> BLRM (R06.., division RM), Dept QAD03, Cost INDF1, qty MT, Batch / Ref
                  No d/m/nR, voucher date = heat date. Trial box = fill one heat, don't save. Start on M2M.   */
(() => {
  "use strict";
  const VERSION = "2026.12.29.11";
  // 03-Dec-2026: every heat that went into the ERP {mode, date, heat, vr} - the phone app hands these to Moltrix
  // (Kashvi: "which heats are still pending in the ERP?"); on the PC they go by postMessage as before
  const MZF_EVENTS = (window.MZF && Array.isArray(window.MZF.events)) ? window.MZF.events : [];
  const mzfEvent = (mode, date, heat, vr) => { try { MZF_EVENTS.push({ mode, date, heat, vr, t: Date.now() }); if (MZF_EVENTS.length > 300) MZF_EVENTS.splice(0, MZF_EVENTS.length - 300); } catch (e) {} };
  const APP_ORIGIN = "https://mishrachemist.github.io";
  const APP_URL = APP_ORIGIN + "/?erpbridge=1";
  const DONE_KEY = "moltrixErpDone";   // date|heat -> voucher no (this browser only)
  const QC_DONE_KEY = "moltrixErpQcDone"; // date|heat|item code -> Production QC voucher no (till 28-Dec-2026: date|heat, one QC on one size of the heat)
  const APPROVE_DONE_KEY = "moltrixErpApproved"; // date|heat -> production voucher no approved from here
  const QC_NOEDIT_KEY = "moltrixErpQcNoEdit"; // set when the ERP refused Edit on a saved QC (no rights) - saved QCs then aren't ticked by themselves
  const QC_LEFT_KEY = "moltrixErpQcLeft"; // date|heat -> tests not entered yet in that QC (tried again on the next run)
  const PLACEHOLDER_MT = 0.001;   // used only when NO RM line could be entered in full: the ERP needs one RM line to save
  if (window.MZF && window.MZF.busy) { window.MZF.show(); return; }
  // a panel left by an older erpfill (bookmark tapped again without reloading the page) would keep running the old code
  { const old = document.getElementById("mzfPanel"); if (old && old.dataset.v !== VERSION) old.remove(); }

  /* ================= helpers ================= */
  // 28-Nov-2026 speed: every fixed wait is multiplied by SPEED (Normal 1 / Fast 0.6 / Faster 0.4, chosen in the panel).
  // Waits for the ERP to show something (waitFor) are not cut - only the extra pauses. A heat that fails while fast is
  // tried once more at Normal speed at the end, and the rest of the run goes on at Normal.
  let SPEED = 1;
  const SPEEDS = { "1": "Normal", "0.6": "Fast", "0.4": "Faster" };
  const speedSaved = () => { try { const v = localStorage.getItem("mzfSpeed"); return SPEEDS[v] ? v : "0.6"; } catch (e) { return "0.6"; } };
  // 29-Nov-2026: the pauses are timed by a small worker - when the screen is off / locked or the tab is in the
  // background, the browser slows the page's own timers down (to once a second, after 5 minutes to once a minute);
  // a worker's timers are not slowed. If the ERP site doesn't allow a worker, the page's own timer is used.
  let TW = null, TWn = 0; const TWcb = new Map();
  const twOff = () => { TW = null; TWcb.forEach(f => setTimeout(f, 0)); TWcb.clear(); };
  try {
    TW = new Worker(URL.createObjectURL(new Blob(["onmessage=function(e){setTimeout(function(){postMessage(e.data[0])},e.data[1])}"], { type: "text/javascript" })));
    TW.onmessage = e => { const f = TWcb.get(e.data); if (f) { TWcb.delete(e.data); f(); } };
    TW.onerror = twOff;
  } catch (e) { TW = null; }
  const later = ms => new Promise(r => {
    if (TW) { const id = ++TWn; TWcb.set(id, r); try { TW.postMessage([id, ms]); return; } catch (e) { TWcb.delete(id); } }
    setTimeout(r, ms);
  });
  const sleep = ms => later(ms <= 0 ? 0 : Math.max(20, Math.round(ms * SPEED)));
  const vis = e => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const txt = e => (e && e.innerText || "").replace(/\s+/g, " ").trim();
  let STOP = false;
  const chk = () => { if (STOP) throw new Error("Stopped by user"); };
  // Chrome freezes the page while the phone screen is off / locked; the time it was frozen is not counted, so a
  // wait just carries on when the screen comes back instead of timing out
  let FROZEN = 0;
  let GDCHK_BUSY = false;
  async function waitFor(fn, ms = 15000, what = "") {
    let used = 0, last = Date.now();
    while (used < ms) {
      chk(); let v; try { v = fn(); } catch (e) { if (/^ERP said/.test(e.message)) throw e; v = null; } if (v) return v;
      // 15-Dec-2026: the ERP's own "Failed GD_CHK_FOR_ATTR ... ORA-01007" box (its godown check is broken) - OK it and go on
      { const g = alertBox(); if (g && /GD_CHK_FOR_ATTR/i.test(g.text) && !GDCHK_BUSY) { GDCHK_BUSY = true; try { log("   (the ERP's GD_CHK_FOR_ATTR error box - closed, carrying on)", "h"); } catch (e) {} closeAlert(g).finally(() => { GDCHK_BUSY = false; }); } }
      await sleep(150);
      const now = Date.now(), gap = now - last; last = now;
      if (gap > 4000) { FROZEN += gap; try { log(`   (page was paused ${Math.round(gap / 1000)} s - the ERP busy, or the screen off; carrying on)`, "h"); } catch (e) {} } else used += gap;
    }
    const a = alertBox();
    if (a && /TypeError|Cannot read propert|of (null|undefined)/i.test(a.text))   // the ERP's own script broke - its login session is half restored
      throw new Error(`The ERP's own script error (${a.text.replace(/Know More.*$/i, "").replace(/^\s*Information\s*/i, "").replace(/\s*OK\s*$/, "").slice(0, 120)}) while waiting for ${what || "the ERP"}`);
    throw new Error("Timed out waiting for " + (what || "the ERP") + (a ? ` (ERP message: ${a.text.replace(/Know More.*$/i, "").slice(0, 160)})` : ""));
  }
  let DEBUG = false, dbgT = Date.now();
  const dbg = m => { if (!DEBUG) return; const t = Date.now(); console.log(`[MZF +${((t - dbgT) / 1000).toFixed(1)}s] ${m}`); dbgT = t; };
  const mouse = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
  const click = el => { mouse(el, "mousedown"); mouse(el, "mouseup"); mouse(el, "click"); };
  const keyEv = (el, k) => { const kc = { Tab: 9, Enter: 13 }[k] || 0;
    ["keydown", "keyup"].forEach(t => el.dispatchEvent(new KeyboardEvent(t, { key: k, code: k, keyCode: kc, which: kc, bubbles: true, cancelable: true }))); };
  const setIn = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  const setTa = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  async function typeInto(inp, v, wait = 350) {
    inp.focus(); (inp.tagName === "TEXTAREA" ? setTa : setIn).call(inp, String(v));
    inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
    keyEv(inp, "Tab");
    inp.dispatchEvent(new FocusEvent("blur", { bubbles: true })); inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); inp.blur();
    await sleep(wait);
  }
  // a date typed key by key the way a person does it ("30/11/26"), then a tap somewhere else on the page - the ERP's own
  // date code then turns it into "30-Nov-2026". A value put in all at once is shown but not taken (the item kept today's
  // date, Default Details Ok gave "G_YRBEGDATE", Save gave "Problem in Approval")
  // The ERP reads a typed date when the field gets "blur" or "change" (focusout / Enter / a tap do nothing). With only the
  // text put in, it fell back to today - so it also wants what the keyboard sends while typing. Tried in turn:
  async function typeDateLikeHand(inp, str, how) {
    const setter = (inp.tagName === "TEXTAREA" ? setTa : setIn), host = inp.closest("ion-input");
    click(inp); inp.focus(); await sleep(150);
    setter.call(inp, ""); inp.dispatchEvent(new Event("input", { bubbles: true }));
    const kc = ch => /\d/.test(ch) ? 48 + +ch : ch === "/" ? 191 : ch === "-" ? 189 : ch.toUpperCase().charCodeAt(0);
    const key = (t, ch) => inp.dispatchEvent(new KeyboardEvent(t, how.android
      ? { key: "Unidentified", keyCode: 229, which: 229, bubbles: true, cancelable: true }
      : { key: ch, code: /\d/.test(ch) ? "Digit" + ch : "", keyCode: kc(ch), which: kc(ch), charCode: t === "keypress" ? ch.charCodeAt(0) : 0, bubbles: true, cancelable: true }));
    for (const ch of str) {
      if (how.keys) { key("keydown", ch); if (!how.android) key("keypress", ch); }
      setter.call(inp, inp.value + ch);
      try { inp.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" })); } catch (e) { inp.dispatchEvent(new Event("input", { bubbles: true })); }
      if (how.keys) key("keyup", ch);
      await sleep(80);
    }
    if (host && host.value !== inp.value) try { host.value = inp.value; } catch (e) {}
    await sleep(250);
    inp.dispatchEvent(new FocusEvent(how.end || "blur"));   // "blur" is what the ERP listens to
    if (how.end === "change") inp.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(1200);
  }
  // text typed letter by letter with key events, then blur (a value put in all at once is shown but may not be taken)
  async function typeTextLikeHand(inp, str) {
    const setter = (inp.tagName === "TEXTAREA" ? setTa : setIn);
    click(inp); inp.focus(); await sleep(150);
    setter.call(inp, ""); inp.dispatchEvent(new Event("input", { bubbles: true }));
    for (const ch of String(str)) {
      const kc = ch.toUpperCase().charCodeAt(0), o = { key: ch, keyCode: kc, which: kc, bubbles: true, cancelable: true };
      inp.dispatchEvent(new KeyboardEvent("keydown", o)); inp.dispatchEvent(new KeyboardEvent("keypress", Object.assign({}, o, { charCode: ch.charCodeAt(0) })));
      setter.call(inp, inp.value + ch);
      try { inp.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" })); } catch (e) { inp.dispatchEvent(new Event("input", { bubbles: true })); }
      inp.dispatchEvent(new KeyboardEvent("keyup", o));
      await sleep(40);
    }
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    inp.dispatchEvent(new FocusEvent("blur")); inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await sleep(600);
  }
  const dateOk = (inp, dmy) => dmyOf(String(inp.value || "").trim()) === dmy;   // only once the ERP itself made it "30-Nov-2026"
  // every element, shadow roots included (a date picker may be a web component)
  function deepAll(root = document) {
    const out = [], walk = r => { for (const e of r.querySelectorAll("*")) { out.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
    walk(root); return out;
  }
  const dTxt = e => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim();
  // pick the date from the field's calendar - taps work where typed text isn't read (14-Nov: typed dates in the app were
  // shown but not taken by the ERP -> "Problem in Approval" on Save)
  async function pickFromCalendar(inp, dmy) {
    const [d, m, y] = dmy.split("-").map(Number);
    const MN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    let w = inp, icon = null;
    for (let k = 0; k < 5 && w && !icon; k++, w = w.parentElement)
      icon = [...w.querySelectorAll("ion-icon, i, img, svg, button, span")].filter(e => vis(e) && !/close|clear|times/i.test((e.getAttribute("name") || "") + " " + (e.getAttribute("class") || "")))
        .find(e => /calendar|date|event/i.test((e.getAttribute("name") || "") + " " + (e.getAttribute("class") || "") + " " + (e.getAttribute("src") || "") + " " + (e.getAttribute("aria-label") || "")));
    if (!icon) return "no calendar icon next to the field";
    const before = new Set(deepAll().filter(vis));
    let fresh = [];
    // 17-Dec-2026: in the phone app a plain click on the icon didn't open the calendar - try a finger tap, then the box itself
    for (const go of [() => click(icon.closest("ion-button, button") || icon), () => fingerTap(icon), () => click(inp), () => fingerTap(inp)]) {
      go(); await sleep(1300);
      fresh = deepAll().filter(e => vis(e) && !before.has(e) && !(e.closest && e.closest("#mzfPanel")));
      if (fresh.length) break;
    }
    if (!fresh.length) return `the calendar didn't open - tapped <${icon.tagName.toLowerCase()} ${(icon.getAttribute("name") || icon.getAttribute("class") || "").slice(0, 40)}>`;
    // 17-Dec-2026: the GRN filters open an ng-bootstrap calendar (month / year drop-downs, days labelled "Wednesday, November 18, 2026")
    const ngb = fresh.find(e => e.tagName === "NGB-DATEPICKER") || fresh.map(e => e.closest && e.closest("ngb-datepicker")).find(Boolean);
    if (ngb) {
      const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const pick = (sel, v) => { if (sel && String(sel.value) !== String(v)) { sel.value = String(v); sel.dispatchEvent(new Event("change", { bubbles: true })); } };
      pick(ngb.querySelector('select[title="Select year"]'), y); await sleep(400);
      pick(ngb.querySelector('select[title="Select month"]'), m); await sleep(600);
      const want = `${LONG[m - 1]} ${d}, ${y}`;
      let day = null;
      for (let k = 0; k < 20 && !day; k++) { day = [...ngb.querySelectorAll(".ngb-dp-day")].find(e => (e.getAttribute("aria-label") || "").endsWith(want) && !/disabled|hidden/.test(e.className)); if (!day) await sleep(200); }
      if (!day) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return `day "${want}" not found in the calendar`; }
      click(day.firstElementChild || day);
      for (let k = 0; k < 10 && !dateOk(inp, dmy); k++) await sleep(200);
      if (vis(ngb)) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await sleep(300); }
      return "";
    }
    const pop = fresh.reduce((a, b) => (b.querySelectorAll("*").length > a.querySelectorAll("*").length ? b : a));
    const head = () => { const t = dTxt(pop).toLowerCase(), mm = MN.findIndex(x => new RegExp("\\b" + x).test(t)), yr = (t.match(/\b(20\d\d)\b/) || [])[1]; return { mm: mm + 1, yr: +yr }; };
    const navNext = () => [...pop.querySelectorAll("*")].filter(vis).find(e => /next|forward|right/i.test((e.getAttribute("name") || "") + " " + (e.getAttribute("class") || "") + " " + (e.getAttribute("aria-label") || "")) || /^[>›»]$/.test(dTxt(e)));
    for (let k = 0; k < 12; k++) { const h = head(); if (h.mm === m && h.yr === y) break; const n = navNext(); if (!n) break; click(n.closest("button, ion-button") || n); await sleep(500); }
    const h = head();
    if (!(h.mm === m && h.yr === y)) { const info = `calendar shows "${dTxt(pop).slice(0, 80)}"`; document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return info; }
    const bad = e => { let x = e; for (let k = 0; k < 3 && x; k++, x = x.parentElement) if (/disabled|other-month|outside|adjacent|not-current|unavailable/i.test(x.getAttribute("class") || "") || x.getAttribute("aria-disabled") === "true") return true; return false; };
    const day = [...pop.querySelectorAll("*")].concat(pop.shadowRoot ? deepAll(pop.shadowRoot) : []).filter(e => vis(e) && dTxt(e) === String(d) && e.querySelectorAll("*").length < 3 && !bad(e))[0];
    if (!day) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return `day ${d} not found in "${dTxt(pop).slice(0, 80)}"`; }
    click(day.closest("button, td, ion-button") || day); await sleep(700);
    const ok = [...pop.querySelectorAll("button, ion-button, span, div")].filter(vis).find(e => /^(Done|OK|Ok|Set|Select|Apply)$/.test(dTxt(e)) && e.querySelectorAll("*").length < 4);
    if (ok && vis(ok)) { click(ok.closest("button, ion-button") || ok); await sleep(700); }
    await sleep(500);
    return "";
  }
  async function setErpDate(inp, dmy, what) {
    const before = inp.value; let why = await pickFromCalendar(inp, dmy).catch(e => "calendar: " + e.message);
    // the first time a form is opened the calendar can come up slowly - one more go
    if (!dateOk(inp, dmy)) { await sleep(1000); if (!dateOk(inp, dmy)) why = await pickFromCalendar(inp, dmy).catch(e => "calendar: " + e.message); }
    if (!why && dateOk(inp, dmy)) { log(`   Required Date picked from the calendar (${before || "empty"} → ${inp.value})`, "h"); return "calendar"; }
    log(`   calendar didn't give the date (${why || `field shows "${inp.value}"`}) - typing it`, "h");
    const [d, m, y] = dmy.split("-"), yy = String(y).slice(-2), slash = `${d}/${m}/${yy}`;
    const ways = [
      { n: "ddmmyy + PC keys", s: `${d}${m}${yy}`, keys: true },   // by hand on the PC: "291126" → the ERP made it 29-NOV-2026
      { n: "ddmmyy + phone keys", s: `${d}${m}${yy}`, keys: true, android: true },
      { n: "dd/mm/yy + phone keys", s: slash, keys: true, android: true },
      { n: "dd/mm/yy + PC keys", s: slash, keys: true },
      { n: "dd-Mon-yyyy + PC keys", s: monDate(dmy), keys: true },
      { n: "dd/mm/yyyy + PC keys", s: `${d}/${m}/${y}`, keys: true },
      { n: "dd/mm/yy + phone keys, change", s: slash, keys: true, android: true, end: "change" }
    ];
    const seen = [];
    for (const w of ways) {
      await typeDateLikeHand(inp, w.s, w);
      if (dateOk(inp, dmy)) { log(`   Required Date taken (${w.n})${/dd-Mon/.test(w.n) ? " - typed in the ERP's own format, so it is not sure the ERP read it" : ""}`, "h"); return w.n; }
      seen.push(`${w.n} → "${inp.value}"`);
    }
    throw new Error(`${what}: the ERP didn't take Required Date ${dmy} (${seen.join("; ")}) [${inp.closest("ion-input") ? "ion-input" : inp.parentElement ? inp.parentElement.tagName.toLowerCase() : "?"}${inp.type ? " type=" + inp.type : ""}]`);
  }
  const btn = (re, root = document) => [...root.querySelectorAll("ion-button, button")].filter(vis).find(b => re.test(txt(b)));
  const near = (a, b, tol) => Math.abs(+a - +b) <= tol;
  // a program error (not an ERP message): add where in erpfill.js it happened, for the screenshot
  const whereOf = e => e instanceof TypeError || e instanceof ReferenceError ? ` [erpfill ${((e.stack || "").split("\n").slice(1, 3).map(l => (l.match(/:(\d+:\d+)\)?\s*$/) || [])[1]).filter(Boolean).join(" < ")) || "?"}]` : "";
  // a voucher form is open: Save / Update shows, or (phone layout, where those sit in the "..." menu) the Series field shows
  const formOpen = () => !!btn(/^(Save|Update)$/) || (!btn(/^Create New Record$/) && [...document.querySelectorAll("p.input-group-label, ion-label.input-group-label")].some(p => vis(p) && txt(p).replace(/\*$/, "") === "Series"));
  // On a narrow screen (phone) the ERP moves Create New Record / Save / Back into the "..." menu at the top right.
  // doAction clicks the button if it shows, else opens that menu and clicks the item with the same name.
  const moreBtns = () => [...document.querySelectorAll("ion-button, button, ion-icon, [role=button]")].filter(vis).filter(b => !b.closest("#mzfPanel") && b.getBoundingClientRect().top < 170 &&
    (/^(\.\.\.|…|⋯|⋮)$/.test(txt(b)) || (b.tagName === "ION-ICON" ? /ellipsis/i.test(b.getAttribute("name") || "") : !!b.querySelector("ion-icon[name*=ellipsis]"))))
    .filter((b, k, all) => !all.some(o => o !== b && o.contains(b)));   // the outer button only
  const actionEls = re => [...document.querySelectorAll("ion-item, ion-button, button, ion-label, a, li, p, span, div")].filter(e => vis(e) && !e.closest("#mzfPanel") && re.test(txt(e)));
  const pageText = () => [...document.body.children].filter(e => e.id !== "mzfPanel").map(e => e.innerText || "").join("\n");
  async function doAction(re, what) {
    const b = [...document.querySelectorAll("ion-button, button")].filter(vis).find(x => !x.closest("#mzfPanel") && re.test(txt(x)));
    if (b) { click(b); return; }
    const tried = [], cands = moreBtns();
    for (const m of cands) {
      const before = new Set(actionEls(re)), t0 = new Set(pageText().split("\n").map(x => x.trim()).filter(Boolean));
      m.scrollIntoView({ block: "center" }); await sleep(200);
      ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach(t => m.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window })));
      let hit = null;
      for (let w = 0; w < 10 && !hit; w++) { await sleep(250); hit = actionEls(re).filter(e => !before.has(e)).sort((x, y) => x.querySelectorAll("*").length - y.querySelectorAll("*").length)[0]; }
      if (hit) { click(hit.closest("ion-item, ion-button, button, a, li") || hit); await sleep(400); return; }
      const fresh = pageText().split("\n").map(x => x.trim()).filter(x => x && !t0.has(x));
      tried.push(`${m.tagName.toLowerCase()}${m.getAttribute("name") ? " " + m.getAttribute("name") : ""} → ${fresh.length ? fresh.slice(0, 8).join(", ") : "nothing new on the page"}`);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); const bd = [...document.querySelectorAll("ion-backdrop")].find(vis); if (bd) click(bd); await sleep(500);
    }
    const e = new Error(`"${what}" button not found` + (cands.length ? ` (tapped the ... button: ${tried.join(" | ").slice(0, 300)})` : " (no ... button found at the top)"));
    e.stopAll = true; throw e;
  }

  // what the listing check sees - shown when a listing is not recognised (e.g. on a phone layout)
  const seen = () => `title "${screenTitle() || "none"}", Create New Record button ${btn(/^Create New Record$/) ? "found" : "NOT found"}, Save/Update ${formOpen() ? "showing" : "not showing"}, lookup ${lov() ? "open" : "closed"}; buttons: ${[...document.querySelectorAll("ion-button, button")].filter(vis).filter(b => !b.closest("#mzfPanel")).map(txt).filter(Boolean).slice(0, 12).join(" | ")}`;

  /* ================= ERP message boxes ================= */
  // boxes already answered: in the phone app a closed "saved successfully" box can stay in the page looking visible
  // (every way of closing it done, it doesn't go) - such a box with the same text is not a new message
  const CLOSED = new WeakMap();
  function alertBox() {
    const box = [...document.querySelectorAll("ion-popover.modelalert-box, ion-content.alert-boxes")].map(b => b.closest("ion-popover") || b)
      .find(b => vis(b) && CLOSED.get(b) !== txt(b));
    if (!box) return null;
    const t = txt(box);
    return { box, text: t, kind: /saved successfully|updated successfully/i.test(t) ? "ok" : /which figure do you want to change/i.test(t) ? "opt" : "err" };
  }
  // an ERP message box: OK; in the phone app the mouse-event click sometimes leaves it open - then the button's own
  // click, pointer events, Escape and the backdrop are tried in turn (only this box; a different message is left for the caller)
  async function closeAlert(a) {
    const gone = () => !vis(a.box) || !document.contains(a.box);
    const tries = [
      () => { const ok = btn(/^OK$/i, a.box); if (ok) click(ok); },
      () => { const ok = btn(/^OK$/i, a.box); if (ok) ok.click(); },
      () => { const ok = btn(/^OK$/i, a.box); if (ok) { ["pointerdown", "pointerup"].forEach(t => ok.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true }))); ok.click(); } },
      () => { keyEv(a.box, "Escape"); keyEv(document.body, "Escape"); const bd = a.box.querySelector("ion-backdrop"); if (bd) bd.click(); }
    ];
    for (const t of tries) { if (gone()) break; t(); await waitFor(gone, 2500, "message to close").catch(() => {}); }
    if (!gone()) { CLOSED.set(a.box, txt(a.box)); dbg("message box would not close - ignored from now: " + txt(a.box).slice(0, 80)); }
    await sleep(300);
  }
  // "Which figure do you want to change?" → keep C/F, recalculate the other quantity
  async function answerOptions() { await sleep(400); const a = alertBox(); if (a && a.kind === "opt") { const b = btn(/^Adnl Quantity$/i, a.box); if (b) click(b); await sleep(500); } }

  /* ================= lookups ================= */
  const lov = () => document.querySelector("#sigleMultiLov.show");
  async function closeLov() { const L = lov(); if (!L) return; const c = btn(/^Close$/, L); if (c) click(c); await waitFor(() => !lov(), 5000).catch(() => {});
    if (lov()) { const c2 = btn(/^Close$/, lov()); if (c2) c2.click(); await waitFor(() => !lov(), 4000).catch(() => {}); }   // phone app: the element's own click
    await sleep(250); }
  const lovRows = L => [...L.querySelectorAll("tbody.single_selectlov tr")].filter(r => txt(r));
  async function pickLov(col, value) {
    await waitFor(lov, 15000, "lookup panel");
    // look the panel up afresh each time: on a phone the previous lookup's panel can still be closing when this one opens
    const L = await waitFor(() => { const x = lov(); return x && lovRows(x).length && x; }, 40000, `lookup rows (${col} ${value})`);   // a phone on mobile data can be slow
    const heads = [...L.querySelectorAll("thead tr")].find(tr => [...tr.children].some(c => txt(c)));
    const names = [...heads.children].map(c => txt(c).replace(/\*$/, "").toLowerCase());
    const ci = names.indexOf(col.toLowerCase());
    if (ci < 0) throw new Error(`Lookup column "${col}" not found`);
    const ftr = [...L.querySelectorAll("thead tr")].find(tr => tr.querySelector("input"));
    const f = ftr && ftr.children[ci] && ftr.children[ci].querySelector("input");
    const want = String(value).trim().toUpperCase();
    const match = () => lovRows(L).find(r => { const c = r.children[ci]; return c && txt(c).toUpperCase() === want; });
    if (!match() && f) await typeInto(f, `%${value}%`, 300);
    let row;
    try { row = await waitFor(match, 15000, `"${value}"`); }
    catch (e) { await closeLov(); throw new Error(`"${value}" is not in the ERP's ${col} list`); }
    const td = [...row.children].find(t => getComputedStyle(t).display !== "none") || row.firstElementChild;
    mouse(td, "click"); mouse(td, "dblclick");
    await waitFor(() => !lov(), 15000, "lookup to close"); await sleep(600);
  }

  /* ================= header fields ================= */
  function field(label) {
    let lab = [...document.querySelectorAll("p.input-group-label, ion-label.input-group-label")].filter(vis).find(p => txt(p).replace(/\*$/, "") === label);
    // on a phone some fields (the dates) carry a small label above the box instead - any label-like text with that name
    if (!lab) lab = [...document.querySelectorAll("p, ion-label, label, span, div, ion-text")].filter(e => vis(e) && !e.closest("#mzfPanel, ion-button, button, table") &&
      ![...e.children].some(c => txt(c)) && txt(e).replace(/\s*\*$/, "") === label)[0];
    if (!lab) throw new Error(`Field "${label}" not found`);
    let w = lab; for (let i = 0; i < 6 && w && !w.querySelector("input,textarea"); i++) w = w.parentElement;
    return { inp: w.querySelector("input,textarea"), wrap: w };
  }
  // Create New Record + the series. On a weak line the ERP's series list can keep spinning and never fill: then it is
  // closed, the listing is opened again and Create New Record pressed once more (3 tries)
  async function newWithSeries(code, back) {
    for (let t = 0; t < 3; t++) {
      if (t) { log(`   the series list did not load - trying again (${t + 1}/3)`, "h"); if (lov()) await closeLov(); await sleep(3000); await back(); }
      await doAction(/^Create New Record$/, "Create New Record");
      try {
        await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); return lov(); }, 15000, "series list");
        await pickLov("Series", code); return;
      }
      catch (e) { if (t === 2 || !/^Timed out waiting for (lookup|series)/.test(e.message)) throw e; }
    }
  }
  async function seriesSet(code) {
    const named = () => { try { return field("Series").inp.value.trim(); } catch (e) { return "no Series field"; } };
    if (!code) { await waitFor(named, 30000, "the Series to fill in"); await sleep(800); return; }
    // 17-Dec-2026 (phone, 2nd GRN in a row): the series code showed but its name stayed empty - pick the series once more
    for (let t = 0; t < 3; t++) {
      try { await waitFor(named, t ? 20000 : 12000, "the Series to fill in"); await sleep(800); return; }
      catch (e) {
        if (t === 2 || e.message === "Stopped by user") throw e;
        log(`   the Series name didn't fill in - picking ${code} again (${t + 2}/3)`, "h");
        if (lov()) await closeLov();
        const { wrap } = field("Series");
        click(wrap.querySelector("ion-icon[name=search]") || wrap.querySelector("ion-icon"));
        try { await pickLov("Series", code); } catch (e2) { if (lov()) await closeLov(); }
      }
    }
  }
  async function headerLov(label, col, value, expect) {
    const { inp, wrap } = field(label);
    if (lov()) await closeLov();
    for (let t = 0; t < 2; t++) {   // a lookup that never fills is closed and opened once more
      click(wrap.querySelector("ion-icon[name=search]") || wrap.querySelector("ion-icon"));
      try { await pickLov(col, value); break; }
      catch (e) { if (t || !/Timed out waiting for lookup (rows|panel)/.test(e.message)) throw e; await closeLov(); await sleep(2000); }
    }
    if (expect && !new RegExp(expect, "i").test(inp.value)) throw new Error(`${label} shows "${inp.value}"`);
  }

  /* ================= grids ================= */
  function grid(title) {
    const t = [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && txt(e) === title && !e.closest("ion-button,button"));
    if (!t) throw new Error(`Grid "${title}" not found`);
    let fr = t; for (let i = 0; i < 8 && fr && !fr.querySelector("table"); i++) fr = fr.parentElement;
    return fr;
  }
  // real (editable) rows have a search icon in the Item Name cell; the grey filler rows don't
  // the ERP's boxes: on a PC the <input> itself carries the field id (ITEM_NAME ...); on a phone the ERP draws
  // <ion-input id="ITEM_NAME"> around an <input id="ion-input-123">, so look inside that too
  const inpOf = (root, id) => root.querySelector("input#" + id) || root.querySelector(`#${id} input, #${id} textarea`);
  const realRows = fr => [...fr.querySelector("table").querySelectorAll("tbody tr")].filter(r => { const i = inpOf(r, "ITEM_NAME"); return i && i.closest("td").querySelector("ion-icon[name=search]"); });
  const cell = (tr, id) => inpOf(tr, id);
  // the first (blank) row of a grid; on a phone the grid can draw its rows a moment later, so bring it into view and wait
  async function firstRow(fr, name) {
    try { fr.scrollIntoView({ block: "center" }); } catch (e) {}
    try { return await waitFor(() => realRows(fr)[0], 10000, `the first row of the ${name} grid`); }
    catch (e) {
      const t = fr.querySelector("table"), rows = t ? t.querySelectorAll("tbody tr").length : 0, ids = t ? [...new Set([...t.querySelectorAll("tbody [id]")].map(i => i.tagName.toLowerCase() + "#" + i.id))].slice(0, 10).join(", ") : "";
      throw new Error(`${e.message} (grid table ${t ? "found" : "NOT found"}, ${rows} row(s), inputs: ${ids || "none"})`);
    }
  }
  let TAP_ROWS = false;
  // a tap as a finger makes it: pointer + touch + mouse events at the middle of the element
  function fingerTap(el) {
    const r = el.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 20), y = r.top + r.height / 2;
    const o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, pointerId: 1, pointerType: "touch", isPrimary: true };
    let touch = null; try { touch = new Touch({ identifier: Date.now(), target: el, clientX: x, clientY: y }); } catch (e) {}
    el.dispatchEvent(new PointerEvent("pointerdown", o));
    if (touch) try { el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] })); } catch (e) {}
    el.dispatchEvent(new PointerEvent("pointerup", o));
    if (touch) try { el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [touch] })); } catch (e) {}
    ["mousedown", "mouseup", "click"].forEach(t => el.dispatchEvent(new MouseEvent(t, o)));
  }
  async function activate(tr) {      // the grid works on its "active" row, which follows focus -
    // always re-focus: the row can look active while the ERP's own current-row index is elsewhere
    const inp = cell(tr, "SLNO") || tr.querySelector("input");
    const on = () => tr.classList.contains("trow-active");
    // 29-Nov-2026: one voucher per date = 30-60 rows; the ERP (on a phone) takes longer to move the active row in a big
    // grid - the waits grow with the rows (+60 ms a row), and a row that turns active a moment after the last wait is fine
    const extra = Math.min(6000, (tr.parentElement ? tr.parentElement.children.length : 0) * 60);
    inp.dispatchEvent(new FocusEvent("focus", { bubbles: true })); inp.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    try { if (TAP_ROWS) throw 0; await waitFor(on, 2000 + extra, "row to become active"); }
    catch (e) {   // phone layout: the row follows a tap, not focus alone (remembered, so later rows are tapped straight away)
      if (e !== 0 && !on()) TAP_ROWS = true;
      try { tr.scrollIntoView({ block: "center" }); } catch (e2) {}
      const host = inp.closest("ion-input") || inp, td = inp.closest("td") || tr.firstElementChild;
      const name = cell(tr, "ITEM_NAME"), targets = [td, host, inp, tr, name && (name.closest("td") || name)].filter(Boolean);
      // 29-Nov-2026: with 30-40 rows the ERP on a phone stalls for seconds at a time ("page was paused 4-6 s" with the
      // screen ON) - up to 5 rounds of taps, with longer pauses in between (1.5 / 3 / 5 / 8 s, real time)
      for (let round = 0; round < 5 && !on(); round++) {
        if (round) await later([0, 1500, 3000, 5000, 8000][round]);
        for (const el of targets) {
          if (on()) break;
          fingerTap(el); try { el.focus && el.focus(); } catch (e2) {}
          await sleep(500);
        }
        inp.focus(); inp.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        try { await waitFor(on, 3000, "row to become active"); } catch (e4) {}
      }
      try { await waitFor(on, 1000 + extra, "row to become active"); }
      catch (e3) {
        // the log of 29-Nov showed "active row now: 34; row classes: trow-active" - it had turned active just then
        for (let i = 0; i < 10 && !on(); i++) await later(300);   // real time, not cut by the speed
        if (on()) { await sleep(150); return; }
        const rows = [...tr.parentElement.children], act = rows.findIndex(r => r.classList.contains("trow-active"));
        throw new Error(`Timed out waiting for row ${rows.indexOf(tr) + 1} to become active (active row now: ${act < 0 ? "none" : act + 1}; row classes: ${tr.className || "none"})`);
      }
    }
    await sleep(150);
  }
  async function addRow(fr) {
    const n = realRows(fr).length;
    const last = realRows(fr).slice(-1)[0]; if (last) await activate(last);
    const add = [...fr.querySelectorAll("ion-icon[name=add-circle-outline]")].find(vis); click(add.closest("ion-button") || add);
    const grown = () => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.slice(0, 200)); return realRows(fr).length > n; };
    // slow internet / a phone tap the ERP didn't take: wait, then press + once more (only if still no new row)
    try { await waitFor(grown, 25000, "new row"); }
    catch (e) {
      if (/^ERP said/.test(e.message)) throw e;
      if (realRows(fr).length > n) e = null;   // 29-Nov-2026: it came just after the wait - carry on (it used to stop here)
      const b = add.closest("ion-button") || add; if (e) { fingerTap(b); click(b); }
      if (e) try { await waitFor(grown, 30000, "new row (+ pressed twice)"); }
      catch (e2) {   // 29-Nov-2026: say what the grid looked like, so the next screenshot tells why
        if (/^ERP said/.test(e2.message)) throw e2;
        const t = fr.querySelector("table"), all = t ? t.querySelectorAll("tbody tr").length : 0, act = t ? [...t.querySelectorAll("tbody tr")].findIndex(r => r.classList.contains("trow-active")) : -1;
        const pager = [...fr.querySelectorAll("*")].filter(e => !e.children.length && /Records\s*:|^Page$|Show/i.test(txt(e))).map(e => txt(e)).slice(0, 3).join(" ");
        throw new Error(`${e2.message} [grid: ${realRows(fr).length} entry rows (${n} before +), ${all} rows in all, active row ${act + 1}, + button ${b.disabled || b.getAttribute("disabled") !== null ? "DISABLED" : "ok"}, page ${document.visibilityState}${pager ? ", pager: " + pager : ""}]`);
      }
    }
    const empties = realRows(fr).filter(r => !cell(r, "ITEM_CODE").value.trim());
    const nr = empties[empties.length - 1]; if (!nr) throw new Error("new row not found");
    await activate(nr); return nr;
  }
  // 29-Nov-2026 (the user's idea): a new billet line from the row's own "Copy" button (first column) of the last line
  // of the same item in the grid. Returns { tr, copied }. If Copy doesn't work once, the rest of the run uses +.
  let COPY_OFF = false;
  async function lineRow(fr, code) {
    if (!COPY_OFF) {
      const rows = realRows(fr), src = rows.slice().reverse().find(r => cell(r, "ITEM_CODE").value.trim() === code);
      const cb = src && [...src.querySelectorAll("ion-button, button")].find(b => vis(b) && /^copy$/i.test(txt(b)));
      if (cb) {
        const before = new Set(rows), n = rows.length;
        click(cb);
        const nr = await waitFor(() => { const r = realRows(fr); return r.length > n ? r.find(x => !before.has(x)) || null : null; }, 15000, "copied row").catch(() => null);
        if (nr && cell(nr, "ITEM_CODE").value.trim() === code) { await activate(nr); return { tr: nr, copied: true }; }
        COPY_OFF = true;
        if (nr) return { tr: nr, copied: false };          // a row came, but not with the item - filled in full
        if (realRows(fr).length > n) throw new Error("Copy made a row that can't be told apart - check the grid");
        dbg("Copy didn't make a row - using + from now on");
      }
    }
    return { tr: await addRow(fr), copied: false };
  }
  // delete works on the last CLICKED row (not the focused one), so focus + click it, then make sure
  // exactly that row went
  async function deleteRow(fr, tr) {
    const codes = () => realRows(fr).map(r => cell(r, "ITEM_CODE").value.trim());
    const before = codes(), idx = realRows(fr).indexOf(tr);
    await activate(tr);
    click((cell(tr, "SLNO") || tr.querySelector("input")).closest("td")); click(tr); await sleep(400);
    const t = [...fr.querySelectorAll("ion-icon[name=trash-outline]")].find(vis); click(t.closest("ion-button") || t);
    await waitFor(() => realRows(fr).length < before.length, 5000, "row delete");
    await sleep(400);
    const want = before.slice(0, idx).concat(before.slice(idx + 1)).join("|");
    if (codes().join("|") !== want) throw new Error(`row delete went wrong (now ${codes().join(", ")})`);
  }
  async function cellLov(tr, id, col, value) {
    await activate(tr);
    const inp = cell(tr, id); if (!inp) throw new Error("Cell " + id + " not found");
    if (lov()) await closeLov();
    for (let t = 0; t < 2; t++) {
      click(inp.closest("td").querySelector("ion-icon[name=search]"));
      try { await pickLov(col, value); return; }
      catch (e) { if (t || !/Timed out waiting for lookup (rows|panel)/.test(e.message)) throw e; await closeLov(); await sleep(2000); await activate(tr); }
    }
  }
  // 15-Dec-2026: the godown search (🔍) of a line gave the ERP's own "Failed GD_CHK_FOR_ATTR : Not validated (proc error)
  // ... ORA-01007" - typing the godown code into the cell and pressing Enter goes through (found by the user). So the code is
  // typed + Enter first; the search only if that did not take. true when the line shows the godown.
  // typeName (15-Dec-2026, the user): the godown's name is typed into the Godown (name) cell - "CD SHED" for SMS2 - and the
  // line must then show the godown code
  async function godownTyped(tr, code, typeName) {
    await activate(tr); if (lov()) await closeLov();
    const has = () => cell(tr, "GODOWN_CODE") && cell(tr, "GODOWN_CODE").value.trim().toUpperCase() === code;
    // the item usually brings its godown (SMS2) itself - then the godown cell is not touched at all (a click on it gives the error)
    if (await waitFor(has, 2500, "godown from the item").catch(() => false)) { dbg("godown came with the item"); return true; }
    const tries = typeName ? [["GODOWN_NAME", typeName], ["GODOWN_CODE", code]] : [["GODOWN_CODE", code], ["GODOWN_NAME", code]];
    for (const [id, val] of tries) {
      const inp = cell(tr, id); if (!inp || inp.readOnly || inp.disabled) continue;
      mouse(inp, "click"); mouse(inp, "dblclick"); await sleep(300);
      inp.focus(); setIn.call(inp, val); inp.dispatchEvent(new Event("input", { bubbles: true }));
      keyEv(inp, "Enter"); inp.dispatchEvent(new Event("change", { bubbles: true }));
      const r = await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") return "err"; if (lov()) return "lov"; return has() ? "ok" : null; }, 7000, "godown").catch(() => null);
      dbg("godown typed in " + id + ": " + r);
      if (r === "ok") { await sleep(400); return true; }
      if (r === "err") { const a = alertBox(); if (a) await closeAlert(a); await sleep(500); if (has()) return true; }
      if (r === "lov") { try { await pickLov(id === "GODOWN_NAME" && typeName ? "Godown Name" : "Godown Code", val); if (has()) return true; } catch (e) { if (lov()) await closeLov(); } }
    }
    return has();
  }
  async function editCell(inp, v) {   // grid cells only take typing after a double-click
    const tr = inp.closest("tr"); if (tr && cell(tr, "SLNO")) await activate(tr);
    mouse(inp, "click"); mouse(inp, "dblclick"); await sleep(300); await typeInto(inp, v);
  }
  async function setStockType(tr, v = "R") {
    const s = tr.querySelector("ion-select"); if (!s || s.value === v) return;
    s.value = v; s.dispatchEvent(new CustomEvent("ionChange", { detail: { value: v }, bubbles: true })); await sleep(300);
  }
  async function openTab(name) {
    [...document.querySelectorAll("*")].filter(vis).filter(e => e.children.length === 0 && txt(e) === name && !e.closest("app-frame-newtable2")).forEach(t => click(t));
    await sleep(900);
  }

  /* ================= one billet line ================= */
  // copied = the row was made with the ERP's own "Copy" from a line of the same item: item, godown, department, unit and
  // stock type came with it - only Batch / Ref / pcs / C/F are typed (no lists to open: much quicker on a phone)
  async function fillProdLine(tr, l, copied) {
    dbg("line start " + l.ref + (copied ? " (copy)" : ""));
    if (!copied) {
      await cellLov(tr, "ITEM_NAME", "Item Code", l.code); dbg("item");
      if (cell(tr, "ITEM_CODE").value.trim() !== l.code) throw new Error(`item ${l.code} not set`);
      if (!(await godownTyped(tr, "SMS2", "CD SHED"))) await cellLov(tr, "GODOWN_NAME", "Godown Code", "SMS2"); dbg("godown");
    } else if (cell(tr, "ITEM_CODE").value.trim() !== l.code) throw new Error(`the copied row has item ${cell(tr, "ITEM_CODE").value.trim()}, not ${l.code}`);
    await editCell(cell(tr, "BATCHNO"), l.batch);
    await editCell(cell(tr, "REF_SLNO"), l.ref);
    if (!copied || (tr.querySelector("ion-select") || {}).value !== "R") await setStockType(tr, "R");
    if (!copied) {
      await cellLov(tr, "DEPT_NAME", "Department", "QAD03"); dbg("dept");
      await cellLov(tr, "AUM", "Tranum", "PCS"); dbg("aum");
    } else if (cell(tr, "AUM").value.trim() !== "PCS") {   // 03-Dec-2026: a copied row came with UOM "MT" (the item's own unit) - set PCS again
      dbg("aum on copy: " + cell(tr, "AUM").value.trim()); await cellLov(tr, "AUM", "Tranum", "PCS"); await sleep(500);
    }
    await sleep(copied ? 300 : 500);
    await editCell(cell(tr, "AQTYRECD"), String(l.pcs)); await answerOptions();
    for (let k = 0; k < 5; k++) {   // the ERP reloads the master C/F a moment later - keep ours
      await sleep(600);
      if (near(cell(tr, "AUMTOUM").value, l.cf, 1e-6)) { await sleep(700); if (near(cell(tr, "AUMTOUM").value, l.cf, 1e-6)) break; }
      await editCell(cell(tr, "AUMTOUM"), String(l.cf)); await answerOptions();
    }
    // the ERP works out the MT a moment later (slower on a phone / weak internet); wait, and retype C/F once if it still doesn't come
    if (!near(cell(tr, "QTYRECD").value, l.mt, 0.0005)) {
      await waitFor(() => near(cell(tr, "QTYRECD").value, l.mt, 0.0005), 8000, "MT").catch(() => {});
      if (!near(cell(tr, "QTYRECD").value, l.mt, 0.0005)) { await editCell(cell(tr, "AUMTOUM"), String(l.cf)); await answerOptions(); await waitFor(() => near(cell(tr, "QTYRECD").value, l.mt, 0.0005), 10000, "MT").catch(() => {}); }
    }
    // MT can stay worked out from the master C/F (phone app: 33.768 instead of 33.265) - enter the pcs again so the ERP
    // works the MT out with our C/F, keeping our C/F; as the last try type the MT itself (only if the cell takes typing)
    let typedMt = false;
    for (let k = 0; k < 2 && !near(cell(tr, "QTYRECD").value, l.mt, 0.0005); k++) {
      dbg("MT from master C/F - pcs again");
      await editCell(cell(tr, "AQTYRECD"), String(l.pcs)); await answerOptions(); await sleep(1500);
      if (!near(cell(tr, "AUMTOUM").value, l.cf, 1e-6)) { await editCell(cell(tr, "AUMTOUM"), String(l.cf)); await answerOptions(); }
      await waitFor(() => near(cell(tr, "QTYRECD").value, l.mt, 0.0005), 6000, "MT").catch(() => {});
    }
    { const q = cell(tr, "QTYRECD");
      if (!near(q.value, l.mt, 0.0005) && !q.readOnly && !q.disabled) { dbg("MT typed"); await editCell(q, String(l.mt)); await answerOptions(); await sleep(1500); typedMt = true; } }
    dbg("cf");
    // 17-Dec-2026: "billet F03010023 16/12/2B: batch did not take" twice in a row - type Batch / Ref No once more, and say what the box showed
    for (const [id, want] of [["BATCHNO", l.batch], ["REF_SLNO", l.ref]]) {
      for (let k = 0; k < 2 && cell(tr, id).value !== want; k++) {
        dbg(`${id} shows "${cell(tr, id).value}" - typing ${want} again`);
        await editCell(cell(tr, id), want); await answerOptions(); await sleep(900);
      }
    }
    const got = { um: cell(tr, "AUM").value.trim(), batch: cell(tr, "BATCHNO").value, ref: cell(tr, "REF_SLNO").value, pcs: cell(tr, "AQTYRECD").value, cf: cell(tr, "AUMTOUM").value, mt: cell(tr, "QTYRECD").value, st: (tr.querySelector("ion-select") || {}).value, godown: cell(tr, "GODOWN_CODE").value };
    const bad = [];
    if (got.godown !== "SMS2") bad.push("godown"); if (got.um !== "PCS") bad.push(`UOM "${got.um}"`); if (got.batch !== l.batch) bad.push(`batch (box shows "${got.batch}", not ${l.batch})`); if (got.ref !== l.ref) bad.push(`Ref No (box shows "${got.ref}", not ${l.ref})`);
    if (!near(got.pcs, l.pcs, 1e-9)) bad.push("pcs"); if (!near(got.cf, l.cf, typedMt ? 1e-4 : 1e-6)) bad.push("C/F " + got.cf);   // MT typed: the ERP may work C/F back out of the 3-decimal MT
    if (!near(got.mt, l.mt, 0.0005)) bad.push(`MT ${got.mt} (expected ${l.mt})`); if (got.st !== "R") bad.push("stock type");
    if (bad.length) throw new Error(`billet ${l.code} ${l.ref}: ${bad.join(", ")} did not take`);
  }

  /* ================= one RM consumption line (SMS1 stock) ================= */
  // "Voucher number … saved successfully" boxes left open (the ERP can show two at once): close them, they are not answers
  async function closeOkAlerts() { for (let i = 0; i < 3; i++) { const a = alertBox(); if (a && a.kind === "ok") await closeAlert(a); else break; } }
  async function fillRmLine(rf, tr, l, want) {   // want = MT to add on this item; returns {short, avail} if SMS1 stock is not enough
    await closeOkAlerts();
    await cellLov(tr, "ITEM_NAME", "Item Code", l.code);
    // on a row that held another item (the one before had no stock) the new item can take a moment, or a second pick
    if (cell(tr, "ITEM_CODE").value.trim() !== l.code) await waitFor(() => cell(tr, "ITEM_CODE").value.trim() === l.code, 3000).catch(() => {});
    if (cell(tr, "ITEM_CODE").value.trim() !== l.code) { await cellLov(tr, "ITEM_NAME", "Item Code", l.code); await waitFor(() => cell(tr, "ITEM_CODE").value.trim() === l.code, 3000).catch(() => {}); }
    if (cell(tr, "ITEM_CODE").value.trim() !== l.code) throw new Error(`item ${l.code} not set (the line shows ${cell(tr, "ITEM_CODE").value.trim() || "nothing"})`);
    const pre = realRows(rf).filter(t => t !== tr && cell(t, "ITEM_CODE").value.trim() === l.code).reduce((s, t) => s + (+cell(t, "QTYISSUED").value || 0), 0);   // already in the voucher
    // 22-Nov-2026 phone: after an item with no stock, the next item's picker did not open on the first tap (timed out twice) -
    // if it doesn't show, the row is made active again and the godown search tapped again (3 taps in all)
    const tapGodown = () => click(cell(tr, "GODOWN_NAME").closest("td").querySelector("ion-icon[name=search]"));
    tapGodown();
    let sf, closing = false;   // an ERP alert instead of the picker (e.g. negative / no stock) = skip this item, like short stock
    for (let t = 0; !sf; t++) {
      try {
        sf = await waitFor(() => {
          const a = alertBox(); if (a && a.kind === "ok") { if (!closing) { closing = true; closeAlert(a).finally(() => { closing = false; }); } return null; }   // an old "saved successfully" - close it, keep waiting
          if (a && /GD_CHK_FOR_ATTR/i.test(a.text)) return null;   // 15-Dec-2026: the ERP's broken godown check - waitFor OKs it; not "no stock"
          if (a) { const e = new Error("ERP said: " + a.text.slice(0, 150)); e.erpAlert = a; throw e; }
          return [...document.querySelectorAll("[id^=WETE]")].find(e => vis(e) && /Stock Details/.test(txt(e.querySelector("h2") || e)));
        }, t ? 20000 : 12000, "stock picker");
      } catch (e) {
        if (e.erpAlert) { await closeAlert(e.erpAlert); return { short: true, avail: 0, reason: e.message.replace(/^ERP said: /, "") }; }
        if (t >= 2 || !/^Timed out waiting for stock picker/.test(e.message)) throw e;
        if (lov()) await closeLov();
        await activate(tr); await sleep(800); tapGodown();
      }
    }
    let d = sf; while (d && !(btn(/^Ok$/, d) && btn(/^Show$/, d))) d = d.parentElement;
    const back = async () => { const b = btn(/^Back$/, d); if (b) click(b); await waitFor(() => !vis(sf), 8000).catch(() => {}); await sleep(400); };
    click(btn(/^Show$/, d));
    const rowsOf = () => [...sf.querySelectorAll("table tbody tr")].filter(r => txt(r.children[3]));
    await waitFor(() => rowsOf().length, 12000, "stock rows").catch(() => {});
    const stock = r => +txt(r.children[11]).replace(/,/g, "") || 0;
    const rows = rowsOf().filter(r => txt(r.children[3]) === "SMS1" && stock(r) > 0);
    const avail = rows.reduce((s, r) => s + stock(r), 0);
    if (avail + 1e-9 < want) { await back(); return { short: true, avail }; }
    let left = Math.round(want * 1000) / 1000; const used = [];
    for (const r of rows) {
      if (left <= 0) break;
      const take = Math.min(left, stock(r));
      const cb = r.querySelector("ion-checkbox"); if (!cb.checked) { click(cb); await sleep(300); }
      await editCell(r.children[12].querySelector("input"), take.toFixed(3));
      const aq = r.children[16] && r.children[16].querySelector("input");
      if (aq && !near(aq.value, take, 0.0005)) await editCell(aq, take.toFixed(3));
      used.push(`${txt(r.children[7])} ${take.toFixed(3)}`);
      left = Math.round((left - take) * 1000) / 1000;
    }
    click(btn(/^Ok$/, d));
    await waitFor(() => !vis(sf), 10000, "stock picker to close"); await sleep(600);
    const a = alertBox(); if (a) {
      const t = a.text; await closeAlert(a);
      if (/stock|negative|insufficient|balance|availab|-ve/i.test(t)) return { short: true, avail: 0, reason: t.slice(0, 150) };   // stock problem: skip the item
      throw new Error("ERP said: " + t.slice(0, 200));
    }
    // both quantity columns must show our figure
    for (const t of realRows(rf).filter(t => cell(t, "ITEM_CODE").value.trim() === l.code)) {
      const q = cell(t, "QTYISSUED").value, aq = cell(t, "AQTYISSUED");
      if (!near(aq.value, q, 0.0005)) { await editCell(aq, q); await answerOptions(); }
      await setStockType(t, "R");
    }
    const lines = realRows(rf).filter(t => cell(t, "ITEM_CODE").value.trim() === l.code);
    const q = lines.reduce((s, t) => s + (+cell(t, "QTYISSUED").value || 0), 0), aqs = lines.reduce((s, t) => s + (+cell(t, "AQTYISSUED").value || 0), 0);
    const exp = pre + want;
    if (!near(q, exp, 0.0005) || !near(aqs, exp, 0.0005)) throw new Error(`ERP shows ${q.toFixed(3)} / ${aqs.toFixed(3)} MT, expected ${exp.toFixed(3)}`);
    return { used: used.join(", ") };
  }

  // add the RM lines. Items without an ERP code, or whose SMS1 stock is short, are SKIPPED and reported (the
  // half-filled row is deleted again) - the quantity is added later with "cons" mode. placeholder=true (new
  // production voucher): if NO line could be entered in full, 0.001 MT of one short item that has some stock
  // is entered - the ERP only needs one RM line to save. have = RM already in the voucher {code: MT}.
  // Any other problem stops this heat WITHOUT saving. Returns {ok, missing, added}
  const notInList = e => /is not in the ERP's Item Code list/.test(e.message);   // an item code the RM lookup doesn't have: skip that item, not the heat
  async function fillRm(rm, log, have = {}, placeholder = false) {
    await openTab("RM Consumption");
    const rf = await waitFor(() => grid("R.M. Consumed For Material"), 10000, "RM Consumption grid");
    const ok = [], missing = [], added = {}, need = {}, shorts = [];
    let spare = realRows(rf).find(t => !cell(t, "ITEM_CODE").value.trim()) || null;   // the blank first row
    for (const l of rm) {
      if (!l.code) { missing.push(`${l.label} ${l.qty.toFixed(3)} MT (no ERP item code)`); log(`   RM ${l.label} ${l.qty.toFixed(3)} MT skipped - no ERP item code`, "err"); continue; }
      need[l.code] = r3((need[l.code] || 0) + l.qty);
      const want = r3(need[l.code] - (have[l.code] || 0) - (added[l.code] || 0));   // what the voucher still lacks for this item
      if (want <= 0.0005) continue;
      const tr = spare || await addRow(rf); spare = null;
      try {
        const r = await fillRmLine(rf, tr, l, want);
        if (r.short) { shorts.push({ l, want, avail: r.avail, tr, reason: r.reason }); log(`   RM ${l.label} ${want.toFixed(3)} MT skipped - ${r.reason ? "ERP: " + r.reason : "SMS1 stock only " + r.avail.toFixed(3) + " MT"}`, "err"); continue; }
        ok.push(l.code); added[l.code] = r3((added[l.code] || 0) + want);
        log(`   RM ${l.label} ${want.toFixed(3)} MT ✓ (${r.used})`, "ok");
      }
      catch (e) {
        if (lov()) await closeLov();
        if (notInList(e) && cell(tr, "ITEM_CODE").value.trim() !== l.code) {
          missing.push(`${l.label} ${want.toFixed(3)} MT (${l.code} is not in the ERP's RM item list)`); log(`   RM ${l.label} ${want.toFixed(3)} MT skipped - ${l.code} is not in the ERP's RM item list`, "err");
          spare = tr; continue;
        }
        throw new Error(`RM ${l.label} ${want.toFixed(3)} MT: ${e.message}`);
      }
    }
    if (spare && !cell(spare, "ITEM_CODE").value.trim() && realRows(rf).length > 1) { await deleteRow(rf, spare); spare = null; }   // the row left by a skipped item
    if (placeholder && !ok.length) {   // nothing in full: one 0.001 MT line is enough for the ERP to save
      const s = shorts.find(x => x.avail + 1e-9 >= PLACEHOLDER_MT);
      if (s) {
        try {
          await fillRmLine(rf, s.tr, s.l, PLACEHOLDER_MT);
          ok.push(s.l.code); added[s.l.code] = PLACEHOLDER_MT; s.placed = true;
          log(`   RM ${s.l.label} stock short - ${PLACEHOLDER_MT.toFixed(3)} MT placeholder entered (need ${s.want.toFixed(3)} MT)`, "err");
        } catch (e) { if (lov()) await closeLov(); throw new Error(`RM ${s.l.label} ${PLACEHOLDER_MT.toFixed(3)} MT: ${e.message}`); }
      }
    }
    shorts.forEach(s => missing.push(s.placed
      ? `${s.l.label}: only ${PLACEHOLDER_MT.toFixed(3)} MT entered, ${s.want.toFixed(3)} MT needed (add later with Consumption mode)`
      : `${s.l.label} ${s.want.toFixed(3)} MT not entered - ${s.reason ? "ERP: " + s.reason : "SMS1 stock " + s.avail.toFixed(3) + " MT"} (add later with Consumption mode)`));
    if (ok.length) for (const s of shorts.filter(x => !x.placed)) {   // remove the skipped items' rows
      try { await deleteRow(rf, s.tr); } catch (e) { throw new Error(`could not remove the skipped RM line ${s.l.label}: ${e.message}`); }
    }
    return { ok, missing, added };
  }

  /* ================= final check before saving ================= */
  const r3 = v => Math.round(+v * 1000) / 1000;
  function prodRowsNow() {
    const pf = grid("Production Received");
    return realRows(pf).map(t => ({ tr: t, code: cell(t, "ITEM_CODE").value.trim(), godown: cell(t, "GODOWN_CODE").value.trim(), batch: cell(t, "BATCHNO").value, ref: cell(t, "REF_SLNO").value,
      um: cell(t, "AUM").value.trim(), pcs: +cell(t, "AQTYRECD").value, cf: +cell(t, "AUMTOUM").value, mt: +cell(t, "QTYRECD").value, st: (t.querySelector("ion-select") || {}).value }));
  }
  // 28-Nov-2026: one voucher per date can hold 40-80 billet lines. If the ERP's grid shows them a page at a time, the
  // lines on other pages can't be read - a heat already in the voucher would look missing and go in twice. The grid's
  // total row (pcs and MT under the columns) is compared with the lines read: both bigger = lines are hidden, so stop.
  function prodHiddenRows() {
    try {
      const pf = grid("Production Received"), rr = realRows(pf); if (!rr.length) return "";
      const col = id => { const i = cell(rr[0], id), td = i && i.closest("td"); return td ? [...td.parentElement.children].indexOf(td) : -1; };
      const num = t => { const v = String(t || "").replace(/,/g, "").trim(); return /^-?\d+(\.\d+)?$/.test(v) ? +v : null; };
      const ip = col("AQTYRECD"), im = col("QTYRECD"); if (ip < 0 || im < 0) return "";
      const foot = [...pf.querySelectorAll("tr")].filter(tr => !rr.includes(tr) && tr.children[ip] && tr.children[im] && num(txt(tr.children[ip])) !== null && num(txt(tr.children[im])) !== null).pop();
      if (!foot) return "";
      const fp = num(txt(foot.children[ip])), fm = num(txt(foot.children[im])), rows = prodRowsNow();
      const sp = rows.reduce((x, r) => x + (r.pcs || 0), 0), sm = rows.reduce((x, r) => x + (r.mt || 0), 0);
      return fp > sp + 0.5 && fm > sm + 0.0015 ? `the ERP shows only ${rows.length} billet lines (${sp} pcs) but the voucher's total is ${fp} pcs / ${fm.toFixed(3)} MT - some lines are on another page of the grid` : "";
    } catch (e) { return ""; }
  }
  function rmRowsNow() {
    const rf = grid("R.M. Consumed For Material");
    return realRows(rf).map(t => ({ code: cell(t, "ITEM_CODE").value.trim(), godown: cell(t, "GODOWN_CODE").value.trim(), q: +cell(t, "QTYISSUED").value || 0, aq: +cell(t, "AQTYISSUED").value || 0 }));
  }
  const rmTotals = rows => rows.reduce((m, r) => { if (r.code) m[r.code] = r3((m[r.code] || 0) + r.q); return m; }, {});
  async function checkProd(lines, repair = true) {
    await openTab("Production Received");
    const hid = prodHiddenRows();
    if (hid) throw Object.assign(new Error(hid + " - send me a screenshot of the bottom of the Production Received grid"), { stopAll: true });
    const got = prodRowsNow(), bad = [];
    if (got.length !== lines.length) bad.push(`${got.length} billet lines in the ERP, expected ${lines.length}`);
    // 29-Nov-2026: matched in any order - a row made with Copy can come right after the row it was copied from
    const ok = (g, l) => g.code === l.code && g.godown === "SMS2" && g.batch === l.batch && g.ref === l.ref && g.um === "PCS" && near(g.pcs, l.pcs, 1e-9) && near(g.cf, l.cf, 1e-6) && near(g.mt, l.mt, 0.0005) && g.st === "R";
    const free = got.slice();
    lines.forEach(l => { const j = free.findIndex(g => ok(g, l)); if (j >= 0) free.splice(j, 1); else bad.push(`no line in the ERP matches ${l.code} ${l.ref} ${l.pcs} pcs C/F ${l.cf} = ${l.mt}`); });
    // 03-Dec-2026: say WHICH field differs (a line with the same item / Ref / pcs), and put those lines right once
    if (!bad.length) return;
    const miss = lines.filter(l => !got.some(g => ok(g, l))), pairs = [], left = free.slice();
    miss.forEach(l => { const j = left.findIndex(g => g.code === l.code && g.ref === l.ref && near(g.pcs, l.pcs, 1e-9)); if (j >= 0) pairs.push([l, left.splice(j, 1)[0]]); });
    const diff = (l, g) => [g.godown !== "SMS2" && `godown "${g.godown}"`, g.batch !== l.batch && `batch "${g.batch}" (want "${l.batch}")`, g.um !== "PCS" && `UOM "${g.um}"`,
      !near(g.cf, l.cf, 1e-6) && `C/F ${g.cf} (want ${l.cf})`, !near(g.mt, l.mt, 0.0005) && `MT ${g.mt} (want ${l.mt})`, g.st !== "R" && `stock type "${g.st || ""}"`].filter(Boolean).join(", ");
    if (repair && pairs.length && pairs.length === miss.length && pairs.every(([l, g]) => !/godown/.test(diff(l, g)))) {   // UOM too (03-Dec-2026): fillProdLine sets PCS again
      log(`  ${pairs.length} line(s) changed after filling (${diff(pairs[0][0], pairs[0][1])}) - putting them right`);
      for (const [l, g] of pairs) { await activate(g.tr); await fillProdLine(g.tr, l, true); }
      await sleep(800);
      return checkProd(lines, false);
    }
    const said = new Set(pairs.map(p => p[0]));
    const msg = pairs.map(([l, g]) => `${l.code} ${l.ref} ${l.pcs} pcs: ${diff(l, g)}`)
      .concat(lines.length !== got.length ? [`${got.length} billet lines in the ERP, expected ${lines.length}`] : [])
      .concat(miss.filter(l => !said.has(l)).map(l => `no line in the ERP for ${l.code} ${l.ref} ${l.pcs} pcs = ${l.mt}`))
      .concat(free.filter(g => !pairs.some(p => p[1] === g)).map(g => `extra line in the ERP: ${g.code} ${g.ref} ${g.pcs} pcs = ${g.mt}`));
    throw new Error("check before saving failed - " + msg.join("; "));
  }
  async function checkRm(expect) {        // expect: {code: qty}
    await openTab("RM Consumption");
    const rows = rmRowsNow(), bad = [];
    if (rows.some(r => !r.code)) bad.push("an empty RM line is left");
    rows.forEach(r => { if (r.code && (r.godown !== "SMS1" || !near(r.q, r.aq, 0.0005))) bad.push(`${r.code} ${r.godown} ${r.q} / ${r.aq}`); });
    const tot = rmTotals(rows);
    const codes = new Set([...Object.keys(tot), ...Object.keys(expect)]);
    codes.forEach(c => { if (!near(tot[c] || 0, expect[c] || 0, 0.0005)) bad.push(`${c}: ERP ${(tot[c] || 0).toFixed(3)}, expected ${(expect[c] || 0).toFixed(3)}`); });
    if (bad.length) throw new Error("check before saving failed - " + bad.join("; "));
  }

  /* ================= listing / vouchers ================= */
  // the screen title, e.g. "Production Entry Listing [QP:PROD]" / "Production Entry [QP:PROD]"
  const screenTitle = () => {
    const c = [...document.querySelectorAll("body *")].filter(x => { if (x.closest("#mzfPanel")) return false; const tc = x.textContent || ""; if (tc.length > 120 || !/\[[A-Z]{2}:/.test(tc) || !vis(x)) return false; return /[A-Za-z]\s*\[[A-Z]{2}:[A-Z0-9]+\]\s*$/.test(txt(x)); });
    c.sort((a, b) => txt(a).length - txt(b).length); if (c.length) return txt(c[0]);
    // 05-Dec-2026: on the phone the ERP hides the screen name ("Production Entry Listing [QP:PROD]", div.left2-title in
    // div.breadcrumb-header) while its buttons in the same header stay visible - read the name from the visible header
    const tc = e => (e.textContent || "").replace(/\s+/g, " ").trim();
    const onTopH = h => [...h.querySelectorAll("*")].some(x => { const r = x.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return false;
      const p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!p && h.contains(p); });   // not an old page kept behind
    const hc = [...document.querySelectorAll(".breadcrumb-header")].filter(h => vis(h) && !h.closest("#mzfPanel") && onTopH(h))
      .flatMap(h => [...h.querySelectorAll("*")].filter(x => { const t = tc(x); return t.length <= 120 && /[A-Za-z]\s*\[[A-Z]{2}:[A-Z0-9]+\]$/.test(t); }));
    hc.sort((a, b) => tc(a).length - tc(b).length); if (hc.length) return tc(hc[0]);
    // the ERP's top strip does not always show the screen's name with its code (seen 05-Dec-2026 on the phone): the
    // Material to Material Transfer listing is then known by its list heading plus its own list columns
    const head = [...document.querySelectorAll("body *")].some(e => e.children.length === 0 && !e.closest("#mzfPanel") && vis(e) && txt(e) === "Material to Material Transfer");
    if (head) {
      const cols = new Set([...document.querySelectorAll("th, thead td")].filter(vis).map(txt));
      if (cols.has("Voucher Number") && cols.has("Transaction Type") && cols.has("Transaction Code")) return "Material to Material Transfer [QM:M2M]";
    }
    // the Production Entry Listing: its own "Production Entry FMCG" button and its "Production Voucher Details" list
    const leafIs = t => [...document.querySelectorAll("body *")].some(e => e.children.length === 0 && !e.closest("#mzfPanel") && vis(e) && txt(e) === t);
    if ([...document.querySelectorAll("ion-button, button")].some(b => vis(b) && txt(b) === "Production Entry FMCG") && leafIs("Production Voucher Details"))
      return "Production Entry Listing [QP:PROD]";
    return "";
  };
  const onListing = () => /^Production Entry Listing/i.test(screenTitle()) && !formOpen() && !lov();
  // the ERP's own tab strip at the top ("Production Entry Listing | Menu Object | ...")
  const erpTab = () => [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && txt(e) === "Production Entry Listing" && e.getBoundingClientRect().top < 80);
  // the ERP can drop back to its landing page in the middle of a run (it logs in again): open the screen again through
  // Quick Search (🔍 → text → "Search menu" → Open on the row with the menu code), like the Moltrix ERP app does
  const SCREENS = {
    prod: { search: "production entry", code: "05.02.01.31", name: "Production Entry" },
    qc: { search: "production qc", code: "07.01.02.01", name: "Production QC" },
    m2m: { search: "material transfer", code: "03.03.04.06", name: "Material to Material Transfer" },
    req: { search: "store requisition", code: "03.04.02.01", name: "Store Issue Requisition" },
    indent: { search: "purchase requisition", code: "", name: "Purchase Requisition Entry" },
    grnmulti: { search: "03.03.03.05", code: "03.03.03.05", name: "GRN - Multi Against WB Slip" }
  };
  let LAST_QUICK_OPEN = 0;
  async function quickOpen(key, onIt) {
    // only from the ERP's landing page (no screen title, its "Go to Landing Page" / "Quick Menu" buttons, no form, no listing),
    // and not again within 2 minutes - a form that is still loading has no title either, and must not send us searching in a loop
    const t = SCREENS[key];
    if (!t || screenTitle() || formOpen() || btn(/^Create New Record$/) || !(btn(/^Go to Landing Page$/i) || btn(/^Quick Menu$/i))) return false;
    if (Date.now() - LAST_QUICK_OPEN < 120000) return false;
    LAST_QUICK_OPEN = Date.now();
    log(`   the ERP is on its landing page - opening ${t.name} through Quick Search`, "h");
    const norm = x => String(x || "").replace(/\s+/g, " ").trim().toLowerCase();
    const openBtn = () => {
      const leaves = [...document.querySelectorAll("body *")].filter(e => e.children.length === 0 && vis(e) && !e.closest("#mzfPanel"));
      let hit = leaves.find(e => t.code ? txt(e) === t.code : norm(txt(e)) === norm(t.name));
      if (!hit && t.code) hit = leaves.find(e => norm(txt(e)) === norm(t.name));
      for (let row = hit, i = 0; row && i < 7; i++, row = row.parentElement) {
        const ob = [...row.querySelectorAll("ion-button, button, a, [role=button]")].find(b => vis(b) && /^open$/i.test(txt(b)));
        if (ob) return ob;
      }
      return null;
    };
    const box = () => [...document.querySelectorAll("input")].find(i => vis(i) && !i.closest("#mzfPanel") && /^(text|search)?$/i.test(i.type || "") && !/where to search/i.test(i.placeholder || "") && i.getBoundingClientRect().top < 300);
    // 29-Nov-2026: in the PC layout the Quick Search box ("What to search") sits lower than 300 px - it was not found, and
    // M2M stopped with "not on the Material to Material Transfer screen"; the driver of the Moltrix ERP app already looks for it this way
    const box0 = box;
    const boxQ = () => [...document.querySelectorAll("input")].find(i => vis(i) && !i.closest("#mzfPanel") && /what to search/i.test(i.placeholder || "")) || box0();
    const icon = () => { const c = [...document.querySelectorAll("ion-icon, ion-button, button, a, svg, img, i, span")].find(e => vis(e) && !e.closest("#mzfPanel") && e.getBoundingClientRect().top < 140 &&
        /search|magnif/i.test([e.getAttribute("name"), e.getAttribute("icon"), e.getAttribute("class"), e.getAttribute("aria-label"), e.getAttribute("title")].join(" ")));
      return c ? c.closest("ion-button, button, a, [role=button]") || c : null; };
    try {
      if (!btn(/^Search menu$/i)) { const ic = icon(); if (!ic) return false; click(ic); await waitFor(() => btn(/^Search menu$/i) && boxQ(), 10000, "Quick Search"); }
      const b = boxQ(); if (!b) return false; await typeInto(b, t.search); keyEv(b, "Enter"); await sleep(1500);
      if (!openBtn()) { click(btn(/^Search menu$/i)); }
      const ob = await waitFor(openBtn, 15000, `${t.name} in Quick Search`);
      click(ob);
      await waitFor(onIt, 30000, t.name);
      log(`   ${t.name} open again ✓`, "ok");
      return true;
    } catch (e) { if (e.message === "Stopped by user") throw e; return false; }
  }
  async function backToListing() {
    for (let i = 0; i < 4 && !onListing(); i++) {
      const a = alertBox(); if (a) await closeAlert(a); if (lov()) await closeLov();
      const b = btn(/^Back$/);
      if (!b && formOpen()) { try { await doAction(/^Back$/, "Back"); } catch (e) {} await sleep(2500); continue; }
      if (/^Production Entry Listing/i.test(screenTitle()) && !formOpen()) { await sleep(1500); continue; }   // already on the listing - just wait
      if (b && /\[QP:PROD\]/.test(screenTitle())) click(b);         // a Production Entry voucher is open
      else { const t = erpTab(); if (t) click(t); else if (b && formOpen()) click(b); }
      await sleep(2500);
    }
    try { await waitFor(onListing, 15000, "Production Entry Listing"); }
    catch (e) {
      if (e.message === "Stopped by user") throw e;
      if (await quickOpen("prod", onListing)) return;
      const shown = screenTitle() || "(no screen title found)";
      throw new Error(`the ERP is not on Production Entry Listing (it shows "${shown}"). Open the Production Entry Listing screen, wait for the list, then press Start again. [seen: ${seen()}]`);
    }
  }
  async function save(re) {
    await doAction(re, String(re).replace(/[\/^$]/g, ""));
    const a = await waitFor(alertBox, 120000, "the ERP to answer Save");
    const text = a.text; await closeAlert(a);
    for (let i = 0; i < 2; i++) { const b = alertBox(); if (b && b.text === text) await closeAlert(b); else break; }   // the same message shown twice (phone app)
    if (a.kind === "ok") await closeOkAlerts();
    if (a.kind !== "ok") throw new Error("ERP said: " + text.replace(/Know More.*$/i, "").slice(0, 300));
    const m = text.match(/Voucher number\s+(\S+)\s+(saved|updated)/i); return m ? m[1] : "(number not shown)";
  }
  async function newVoucher(h, mode, log) {
    await backToListing();
    await newWithSeries("Q2", backToListing); await seriesSet();
    await waitFor(() => { try { return field("Transaction Type"); } catch (e) { return null; } }, 20000, "new Production Entry"); await sleep(800);
    if (!/STOCK MATERIAL/i.test(field("Transaction Type").inp.value)) await headerLov("Transaction Type", "Tran-Type Name", "STOCK MATERIAL", "STOCK MATERIAL");
    await headerLov("Plant Name", "Plant Code", "INDF1", "INDUCTION FURNACE");
    await headerLov("Process Name", "Process Code", "BILLETS", "BILLETS");
    await headerLov("Cost Name", "Cost Code", "INFUR", "INDUCTION FURNACE");
    await typeInto(field("Remark").inp, h.remark);
    // 12-Nov-2026 first: a phone WebView reads 12-11-2026 as month-day (11-Dec-2026); then 12-11-2026 as before
    for (const l of ["Production In Date", "Production Out Date"]) { const i = field(l).inp, ok = () => i.value === h.date || dmyOf(i.value) === h.date;
      await typeInto(i, monDate(h.date)); if (!ok()) await typeInto(i, h.date); if (!ok()) throw new Error(`${l} shows "${i.value}"`); }   // PC shows 11-11-2026, phone 11-Nov-2026
    // 05-Dec-2026: the voucher itself is dated the heat date too (left to the ERP it took the day of entry, and then an M2M
    // of the heat date found no stock yet)
    { let vf = null; try { vf = field("Voucher Date"); } catch (e) {}
      if (!vf) throw Object.assign(new Error(`no "Voucher Date" box found on the new Production Entry - nothing saved`), { stopAll: true });
      const vd = vf.inp, ok = () => vd.value === h.date || dmyOf(vd.value) === h.date;
      if (!ok()) await typePlain(vd, monDate(h.date), 700);
      if (!ok()) await typeInto(vd, monDate(h.date), 700);
      if (!ok()) await typeInto(vd, h.date, 700);
      if (!ok()) throw new Error(`Voucher Date shows "${vd.value}" instead of ${h.date} - nothing saved`);
      log(`   Voucher Date ${monDate(h.date)} (the heat date) ✓`, "ok"); }
    const pf = grid("Production Received");
    let partial = null;
    { const parts = (h.members || [h]).map(m => ({ heat: m.heat, n: (m.lines || []).length }));
      if (parts.reduce((x, p) => x + p.n, 0) !== h.lines.length) parts.length = 0;   // can't tell the heats apart - no part-save
      let filled = 0; const made = [];
      try {
        for (let i = 0; i < h.lines.length; i++) {
          const nl = i === 0 ? { tr: await firstRow(pf, "Production Received"), copied: false } : await lineRow(pf, h.lines[i].code);
          made.push(nl.tr);
          await fillProdLine(nl.tr, h.lines[i], nl.copied); log(`   billet ${h.lines[i].ref} ${h.lines[i].len} Mtr ${h.lines[i].pcs} pcs = ${h.lines[i].mt.toFixed(3)} MT ✓`, "ok"); filled++;
        }
      } catch (e) {
        let kept = null;
        try { kept = await keepWhole(pf, 0, parts, filled, e, log, made); } catch (e2) { log(`   (couldn't save the finished heats: ${e2.message})`, "err"); }
        if (!kept) throw e;
        partial = { e, kept }; h = Object.assign({}, h, { lines: h.lines.slice(0, kept.k) });   // the voucher is saved with these
      }
    }
    let missing = [], expect = {};
    // ONE RM line only, 0.001 MT, of the first RM item that has SMS1 stock - the ERP needs one RM line to save; the rest of
    // the heat's consumption goes in later with "Add RM to saved vouchers" (Consumption mode). Quicker on the phone.
    let one = null; const skip = new Set(RUN_SKIP);   // items the ERP refused on Save earlier in this run are not tried again
    // RM Report still empty for this date (22-Nov-2026): the 0.001 MT line is of the previous day's biggest item that has
    // SMS1 stock (Moltrix sends them biggest first in rmPh); Add RM later removes it if that item was not used on this date
    const ph = !(h.rm || []).length;
    const pool = ph ? (h.rmPh || []).filter(x => x.code).map(x => ({ code: x.code, label: x.label, qty: ONE_RM_MAX })) : h.rm;
    const leftOver = () => ph ? [`all RM consumption of ${h.date} - the RM Report had none yet; add it with Add RM (it also removes the 0.001 MT line if that item was not used)`] : (h.rm || []).map(l => {
      if (!l.code) return `${l.label} ${l.qty.toFixed(3)} MT (no ERP item code)`;
      const left = r3(l.qty - (one && one.code === l.code ? one.qty : 0));
      return left > 0.0005 ? `${l.label} ${left.toFixed(3)} MT` : "";
    }).filter(Boolean);
    if (mode === "full") {
      if (!pool.length) throw new Error(`the RM Report has no consumption for ${h.date} or the 7 days before, so there is no item for the 0.001 MT RM line the ERP needs - fill the RM Report and send again from Moltrix`);
      if (ph) log(`   RM Report has no consumption for ${h.date} yet - 0.001 MT of the biggest item of ${h.rmPhFrom || "the previous day"} that has SMS1 stock`, "h");
      one = await oneRm(pool, log, skip);
      await checkRm({ [one.code]: one.qty });
    }
    await checkProd(h.lines);
    log("   all lines re-checked ✓", "ok");
    // the ERP checks the division stock again on Save ("Qty Issued should not be More than available stock for item code X");
    // then the next RM item with stock goes in instead and Save is pressed again
    for (let t = 0; ; t++) {
      try {
        const vr = await save(/^Save$/);
        if (partial) throw partialErr(partial.e, partial.kept, vr);
        const rest = mode === "full" ? leftOver() : [];
        return { vr, missing: rest.length ? [`to add with Consumption mode: ${rest.join("; ")}`] : [] };
      }
      catch (e) {
        const m = /available stock for item code\s+([A-Z0-9]+)[^]*?Available Stock:\s*(-?[\d.]+)/i.exec(e.message);
        if (mode !== "full" || !m || !one || m[1] !== one.code || t >= 4) throw e;
        const l = pool.find(x => x.code === one.code);
        log(`   RM ${l ? l.label : one.code}: the ERP says its division stock is ${m[2]} MT - trying the next RM item`, "err");
        skip.add(one.code); RUN_SKIP.add(one.code);
        const old = one.code;
        one = await oneRm(pool, log, skip);                       // a new line first (the ERP needs one), then the refused one goes
        const rf = grid("R.M. Consumed For Material");
        for (const tr of realRows(rf).filter(x => cell(x, "ITEM_CODE").value.trim() === old).reverse()) await deleteRow(rf, tr);
        await checkRm({ [one.code]: one.qty });
      }
    }
  }
  // enter one RM line: the first item (in RM Report order) whose SMS1 stock covers min(0.001, its qty); if none does, the item with
  // the most stock, as much as it has. Returns {code, qty}.
  const ONE_RM_MAX = 0.001;   // just enough for the ERP to take the voucher; the heat's consumption goes in with Add RM later
  const RUN_SKIP = new Set();   // RM items whose division stock the ERP refused on Save (this run)
  async function oneRm(rm, log, skip) {
    await openTab("RM Consumption");
    const rf = await waitFor(() => grid("R.M. Consumed For Material"), 10000, "RM Consumption grid");
    let tr = realRows(rf).find(t => !cell(t, "ITEM_CODE").value.trim()) || null;
    const cands = rm.filter(l => l.code && !skip.has(l.code) && l.qty > 0);
    let best = null;
    for (const l of cands) {
      const want = r3(Math.min(ONE_RM_MAX, l.qty));
      if (!tr) tr = await addRow(rf);
      let r;
      try { r = await fillRmLine(rf, tr, l, want); }
      catch (e) { if (lov()) await closeLov(); if (notInList(e) && cell(tr, "ITEM_CODE").value.trim() !== l.code) { log(`   RM ${l.label}: ${l.code} is not in the ERP's RM item list - next item`); skip.add(l.code); continue; } throw e; }
      if (!r.short) { log(`   RM ${l.label} ${want.toFixed(3)} MT ✓ (${r.used}) - one RM line only; the rest with Consumption mode`, "ok"); return { code: l.code, qty: want }; }
      log(`   RM ${l.label}: ${r.reason ? "ERP: " + r.reason : "SMS1 stock " + r.avail.toFixed(3) + " MT"} - next item`);
      if (!r.reason && r.avail >= 0.001 && (!best || r.avail > best.avail)) best = { l, avail: r.avail };
    }
    if (best) {
      const want = r3(Math.min(best.avail, ONE_RM_MAX, best.l.qty));
      const r = await fillRmLine(rf, tr, best.l, want);
      if (!r.short) { log(`   RM ${best.l.label} ${want.toFixed(3)} MT ✓ (${r.used}) - all its SMS1 stock; the rest with Consumption mode`, "ok"); return { code: best.l.code, qty: want }; }
    }
    throw new Error("no RM item of this heat has SMS1 stock - no RM line could be entered and the ERP needs one");
  }
  async function openVoucherForEdit(vr, back = backToListing, remark = "RM consumption added by Moltrix") {
    await back();
    const findRow = () => [...document.querySelectorAll("tr")].filter(vis).find(r => new RegExp("\\b" + vr + "\\b").test(txt(r)));
    if (!findRow()) {
      const s = [...document.querySelectorAll("input")].filter(vis).find(i => /Search Here/i.test(i.placeholder || ""));
      if (s) { await typeInto(s, vr); keyEv(s, "Enter"); await sleep(2500); }
    }
    const r = await waitFor(findRow, 15000, "voucher " + vr + " in the list");
    click(r.children[1]); await sleep(800);
    // 29-Nov-2026: right after an Update the ERP (on a phone) can take a while to show the toolbar's Edit - wait up to
    // 12 s, tapping the voucher's row once more halfway
    const penNow = () => [...document.querySelectorAll("ion-icon")].filter(vis).find(i => /create|pencil/.test(i.getAttribute("name") || ""));
    let pen = await waitFor(penNow, 6000, "Edit").catch(() => null);
    if (!pen) { const r2 = findRow(); if (r2) click(r2.children[1]); pen = await waitFor(penNow, 6000, "Edit").catch(() => null); }
    if (!pen) throw new Error("Edit button not found"); click(pen.closest("ion-button") || pen);
    // the ERP answers Edit with a message when this login may not edit the screen ("You do not have rights to perform this activity")
    await waitFor(() => { const a = alertBox();
      if (a && a.kind === "err") { const e = new Error(/rights/i.test(a.text) ? `the ERP does not let this login edit a saved voucher here ("${a.text.replace(/^Failed\s*/i, "").replace(/\s*OK$/, "").replace(/Know More.*$/i, "").trim()}")` : "ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); if (/rights/i.test(a.text)) { e.stopAll = true; e.noRights = true; } throw e; }
      return btn(/^Update$/) || formOpen(); }, 20000, "voucher to open in Edit");
    await waitFor(() => { const v = document.getElementById("VRNO") || inpOf(document, "VRNO"); return v ? v.value === vr : back !== backToListing; }, 10000, "voucher " + vr);
    await sleep(800);
    let ar = null; try { ar = field("Audit Remark").inp; } catch (e) { if (back === backToListing) throw e; }   // QC: only if the screen has one
    if (ar) await typeInto(ar, remark);
  }
  // the open voucher must be of the production date (28-Nov-2026: the date's voucher may be looked up in the ERP)
  function prodDateIs(vr, date) {
    const dv = field("Production In Date").inp.value, din = dmyOf(dv) || dv.trim();
    if (din && din !== date) throw Object.assign(new Error(`${vr} is a voucher of ${din}, not ${date} - clear the voucher box (or type the right one) and Start again`), { stopAll: true, wrongDate: true });
  }
  async function checkVoucherDate(vr, date) {          // Approve: look (Edit, then Back without saving) before approving
    await openVoucherForEdit(vr, backToListing, "checked by Moltrix before Approve"); prodDateIs(vr, date); await backToListing();
  }
  async function addConsumption(h, vr, log) {
    await openVoucherForEdit(vr); prodDateIs(vr, h.date);
    await openTab("RM Consumption");
    const rf = await waitFor(() => grid("R.M. Consumed For Material"), 10000, "RM Consumption grid");
    const before = rmRowsNow().filter(x => x.code);
    const have = rmTotals(before);
    const r = await fillRm(h.rm, log, have, false);
    // 0.001 MT lines of items NOT in this date's consumption are the placeholder put in when the RM Report was still empty
    // (22-Nov-2026): removed, as long as another RM line stays (the ERP needs one)
    const used = new Set((h.rm || []).map(l => l.code).filter(Boolean)), removed = {};
    const extra = () => realRows(grid("R.M. Consumed For Material")).filter(t => { const c = cell(t, "ITEM_CODE").value.trim();
      return c && !used.has(c) && near(+cell(t, "QTYISSUED").value || 0, PLACEHOLDER_MT, 0.0005); });
    if (used.size && extra().length && realRows(grid("R.M. Consumed For Material")).filter(t => cell(t, "ITEM_CODE").value.trim()).length > extra().length) {
      for (const t of extra().reverse()) {
        const c = cell(t, "ITEM_CODE").value.trim(), q = +cell(t, "QTYISSUED").value || 0;
        await deleteRow(grid("R.M. Consumed For Material"), t); removed[c] = r3((removed[c] || 0) + q);
        log(`   RM ${c} ${q.toFixed(3)} MT removed - placeholder line, not in the consumption of ${h.date}`, "ok");
      }
    }
    if (!r.ok.length && !Object.keys(removed).length) { await backToListing(); return { vr, missing: r.missing, nothing: true }; }
    const expect = { ...have };
    Object.keys(r.added).forEach(c => { expect[c] = r3((expect[c] || 0) + r.added[c]); });
    Object.keys(removed).forEach(c => { expect[c] = r3((expect[c] || 0) - removed[c]); if (expect[c] <= 0.0005) delete expect[c]; });
    await checkRm(expect);
    log("   all RM lines re-checked ✓", "ok");
    const v2 = await save(/^Update$/);
    return { vr: v2, missing: r.missing };
  }

  // 28-Nov-2026: the date's voucher looked up in the ERP itself, so it is found whichever phone / PC made it.
  // Production Entry Listing shows (SMS vouchers only): Voucher No. (Q226N27-0003) | Voucher Date (27-Nov-2026) | Division |
  // Plant | Status (Approved / Unapproved). The Voucher Date may be the day of entry, so every voucher dated the production
  // date or up to 2 days after it is a candidate; the one whose Production In Date is the date is used (checked on opening).
  function listingRows() {
    return [...document.querySelectorAll("tr")].filter(vis).map(r => {
      const c = [...r.children].map(x => txt(x).trim()), vr = c.find(x => /^[A-Z0-9]{4,}-\d{3,}$/.test(x)), d = c.map(dmyOf).find(Boolean);
      const st = c.find(x => /^(un)?approved$/i.test(x)) || "";
      return vr && d ? { vr, date: d, approved: /^approved$/i.test(st) } : null;
    }).filter(Boolean);
  }
  async function findDayVoucher(date, log) {
    await backToListing(); await sleep(1500);
    const dn = s => { const [d, m, y] = s.split("-"); return Date.UTC(+y, +m - 1, +d) / 864e5; }, d0 = dn(date);
    const near = rows => rows.filter(x => dn(x.date) - d0 >= 0 && dn(x.date) - d0 <= 2);
    let rows = listingRows();
    if (!near(rows).length) {                                      // not on the first page: the list's search box
      const sb = [...document.querySelectorAll("input")].filter(vis).find(i => /Search Here/i.test(i.placeholder || ""));
      if (sb) { await typeInto(sb, monDate(date)); keyEv(sb, "Enter"); await sleep(2500); rows = rows.concat(listingRows());
        await typeInto(sb, ""); keyEv(sb, "Enter"); await sleep(1500); }
    }
    // 03-Dec-2026: a new month starts with an EMPTY listing (no voucher yet) - that is "make a new one", not an error.
    // Wait a bit (the list can load slowly); empty only when the listing's own column headings are there and no row.
    if (!rows.length) { await waitFor(() => listingRows().length > 0, 8000).catch(() => {}); rows = listingRows(); }
    if (!rows.length && onListing()) {
      const heads = [...document.querySelectorAll("th, td, span, div")].filter(e => vis(e) && e.children.length === 0).map(e => txt(e).trim());
      const hasHead = heads.some(t => /^Voucher\s*No\.?$/i.test(t)) && heads.some(t => /^Voucher\s*Date$/i.test(t));
      const noRec = heads.some(t => /no\s+(records?|data)\b/i.test(t));
      if (hasHead || noRec) { log(`No voucher in the Production Entry Listing yet (new month?) - a new one is made for ${date}`, "h"); return { open: [], approved: [] }; }
    }
    if (!rows.length) throw Object.assign(new Error(`couldn't read the vouchers in Production Entry Listing - type the voucher number of ${date} in the "Voucher of" box (or NEW for a new voucher) and Start again`), { stopAll: true });
    const seen = new Set(), c = near(rows).filter(x => !seen.has(x.vr) && seen.add(x.vr))
      .sort((a, b) => (a.date === date ? 0 : 1) - (b.date === date ? 0 : 1) || (b.vr > a.vr ? 1 : -1));
    const open = c.filter(x => !x.approved), approved = c.filter(x => x.approved && x.date === date);
    log(open.length || approved.length ? `In the ERP: ${c.map(x => `${x.vr} (${x.date.slice(0, 5)}, ${x.approved ? "approved" : "unapproved"})`).join(", ")}` : `No voucher of ${date} in the ERP yet - a new one is made`, "h");
    const late = c.filter(x => x.date !== date);
    if (late.length) log(`⚠ ${late.map(x => `${x.vr} is dated ${x.date}`).join(", ")} - not the heat date ${date}; an M2M of ${date} finds no stock from it`, "err");
    return { open, approved };
  }

  // 06-Dec-2026: which heats each voucher of the date already holds - read on the listing itself (the voucher's row →
  // "Production Received Against Voucher", nothing opened in Edit). Vouchers dated the date up to 3 days after it count
  // (old ones were dated the day of entry). So a heat already in ANY voucher is never entered again, and a voucher of
  // another production date that happens to carry this date (Q226D05-0001 held the 04-12 heats) is not taken for it.
  async function dateVoucherHeats(date, log, strict = true) {
    await backToListing(); await sleep(1500);
    // a voucher number typed earlier in the list's search box hides the other vouchers: cleared first
    const sb = [...document.querySelectorAll("input")].filter(vis).find(i => /Search Here/i.test(i.placeholder || ""));
    if (sb && sb.value) { await typeInto(sb, ""); keyEv(sb, "Enter"); await sleep(2500); }
    // 07-Dec-2026: the list must have loaded (its KPI box shows the Total count) - an empty list read too early would
    // make a second voucher of the date
    const kpi = () => { const t = [...document.querySelectorAll("body *")].filter(vis).find(e => e.children.length === 0 && /^Filter KPI/i.test(txt(e)));
      let b = t; for (let i = 0; i < 6 && b && !/\d+\s*Total/.test(b.innerText || ""); i++) b = b.parentElement;
      return b && /\d+\s*Total/.test(b.innerText || "") ? b : null; };
    if (!(await waitFor(kpi, 30000, "").catch(() => null))) {
      const rf = btn(/^Refresh$/); if (rf) { click(rf); await sleep(3000); }
      if (!(await waitFor(kpi, 20000, "").catch(() => null)) && !listingRows().length && strict)
        throw Object.assign(new Error(`the Production Entry list did not load (no Total count, no voucher shown) - nothing entered, so no second voucher of ${date} is made. Open the list, check it shows this month's vouchers, then Start again (type NEW in the "Voucher of" box only if ${date} really has no voucher yet)`), { stopAll: true });
    }
    const dn = s => { const [d, m, y] = s.split("-"); return Date.UTC(+y, +m - 1, +d) / 864e5; }, d0 = dn(date);
    const seen = new Set(), rows = listingRows().filter(x => { const d = dn(x.date) - d0; return d >= 0 && d <= 3 && !seen.has(x.vr) && seen.add(x.vr); });
    const read = () => { let g; try { g = grid("Production Received Against Voucher"); } catch (e) { return null; }
      const hd = [...g.querySelectorAll("thead th, thead td")].map(c => txt(c).replace(/\*$/, "")), bi = hd.findIndex(h => /^Batch No/i.test(h)), ri = hd.findIndex(h => /^Ref No/i.test(h));
      if (bi < 0 && ri < 0) return null;
      return [...g.querySelectorAll("tbody tr")].map(r => heatKey((bi >= 0 && txt(r.children[bi])) || (ri >= 0 && txt(r.children[ri])) || "")).filter(Boolean); };
    const out = [];
    for (const x of rows) {
      const tr = [...document.querySelectorAll("tr")].filter(vis).find(r => [...r.children].some(c => txt(c) === x.vr));
      const b = tr && (tr.children[0].querySelector("ion-button, button") || tr.children[0]);
      if (!b) throw Object.assign(new Error(`couldn't open the lines of ${x.vr} on Production Entry Listing - nothing entered`), { stopAll: true });
      const before = (read() || []).join(","); click(b);
      let v = null, last = null;
      for (let t = 0; t < 24; t++) { await sleep(500); const n = read(); const j = n ? n.join(",") : null;
        if (j !== null && j === last && ((j && j !== before) || t >= 16)) { v = n; break; } last = j; }   // empty or unchanged: only after 8 s
      if (!v) throw Object.assign(new Error(`the lines of ${x.vr} did not show on Production Entry Listing - nothing entered`), { stopAll: true });
      out.push({ vr: x.vr, date: x.date, approved: x.approved, heats: [...new Set(v)] });
    }
    log(out.length ? `In the ERP: ${out.map(v => `${v.vr} (${v.date.slice(0, 5)}, ${v.approved ? "approved" : "unapproved"}: ${v.heats.join(" ") || "no billet line"})`).join("; ")}` : `No voucher of ${date} in the ERP yet`, "h");
    return out;
  }

  // 29-Nov-2026: an error part-way through filling a voucher - the heats already entered IN FULL are saved anyway (the
  // rows of the heat in hand are removed first), so the next run has fewer to do. Returns { heats, k } (k = lines kept)
  // or null when no heat is complete / it's a trial / the user stopped / a stop-all error.
  async function keepWhole(pf, base, parts, filled, err, log, made) {
    let k = 0; const heats = [];
    for (const p of parts) { if (p.n && filled >= k + p.n) { k += p.n; heats.push(p.heat); } else break; }
    if (!heats.length || window.MZF_DRY || err.stopAll || err.message === "Stopped by user" || STOP) return null;
    log(`   saving the ${heats.length} heat(s) entered in full (${heats.join(", ")}); the rest stays for the next run ...`, "h");
    try { const a = alertBox(); if (a) await closeAlert(a); } catch (e) {}
    try { if (lov()) await closeLov(); } catch (e) {}
    // the rows made for the unfinished heat (a copied row can sit in the middle of the grid), then any empty one
    for (const tr of (made || []).slice(k).reverse()) if (tr.isConnected && realRows(pf).includes(tr)) await deleteRow(pf, tr);
    for (let t = 0; t < 30 && realRows(pf).length > base + k; t++) {
      const rr = realRows(pf), empty = rr.filter(r => !cell(r, "ITEM_CODE").value.trim()).pop();
      await deleteRow(pf, empty || rr[rr.length - 1]);
    }
    if (realRows(pf).length !== base + k) throw new Error(`the rows of the unfinished heat could not be removed (${realRows(pf).length} rows, ${base + k} wanted)`);
    return { heats, k };
  }
  const partialErr = (e, kept, vr) => Object.assign(new Error(`${e.message} - but heat(s) ${kept.heats.join(", ")} were SAVED in ${vr}; the rest is left for the next run`), { savedHeats: kept.heats, savedVr: vr });

  // more heats of the same date into the voucher already made for it (27-Nov-2026: one production voucher per date):
  // Edit → Production Received → the new billet lines after the ones there → every line checked → Update.
  // Lines already in the voucher (same item + Batch + Ref) are not added twice. No new RM line: the voucher has one.
  async function addProdToVoucher(h, vr, log) {
    await openVoucherForEdit(vr, backToListing, `Heats ${(h.members || [h]).map(x => x.heat).join(", ")} added by Moltrix`);
    prodDateIs(vr, h.date);
    await openTab("Production Received");
    const pf = await waitFor(() => grid("Production Received"), 10000, "Production Received grid");
    // 28-Nov-2026: the voucher may have been made by hand in the lab, with some heats in it already - every heat is looked
    // for in it by its heat number (Batch No. / Ref No., e.g. F-A-12/345/6 or F-A-12/345/6R); a heat found there is NOT
    // entered again (whatever its lines look like - a difference is only reported), only the heats not in it are added
    const hid = prodHiddenRows();
    if (hid) throw Object.assign(new Error(hid + " - so it can't be checked which heats are already in it. Send me a screenshot of the bottom of the Production Received grid"), { stopAll: true });
    const before = prodRowsNow().filter(x => x.code);
    const hk = v => { const t = String(v || "").toUpperCase().replace(/\s+/g, ""), m = t.match(/(?:^|[^0-9])(\d+)\/(\d+)\/(\d+)/), f = t.match(/^F-([A-Z])-/);
      return m ? `${f ? f[1] : ""}${+m[1]}/${+m[2]}/${+m[3]}` : t.replace(/[RC]$/, ""); };
    const there = new Map();
    before.forEach(g => [g.batch, g.ref].forEach(v => { const k = hk(v); if (k) { if (!there.has(k)) there.set(k, []); if (!there.get(k).includes(g)) there.get(k).push(g); } }));
    const add = [], parts = [];
    (h.members || [h]).forEach(m => {
      const ls = m.lines || [], k = hk(ls[0] && ls[0].batch), dg = x => x.replace(/^[A-Z](?=\d+\/)/, ""), fu = x => (x.match(/^([A-Z])(?=\d+\/)/) || [])[1] || "";
      // the same numbers; the furnace letter must agree only when both have one (a hand entry may leave it out)
      const hits = [...there.keys()].filter(t => dg(t) === dg(k) && (!fu(t) || !fu(k) || fu(t) === fu(k)));
      const have = hits.length ? [...new Set([].concat(...hits.map(t => there.get(t))))] : null;
      if (!have) { add.push(...ls); parts.push({ heat: m.heat, n: ls.length }); return; }
      const pcsV = have.reduce((x, g) => x + (+g.pcs || 0), 0), pcsM = ls.reduce((x, l) => x + (+l.pcs || 0), 0);
      // 29-Nov-2026: remembered as entered (in this voucher), so the heat is not ticked next time
      try { remember(h.date + "|" + m.heat, vr, DONE_KEY); mzfEvent("full", h.date, m.heat, vr); if (appWin) appWin.postMessage({ type: "moltrix-erp-done", mode: "full", date: h.date, heat: m.heat, vr, missing: [] }, APP_ORIGIN); } catch (e) {}
      log(`   heat ${m.heat} is already in ${vr} (${have.length} line(s), ${pcsV} pcs) - not entered again` + (pcsV !== pcsM ? ` ⚠ Moltrix has ${pcsM} pcs for it - check that heat in the ERP` : ""), pcsV !== pcsM ? "err" : "h");
    });
    if (!add.length) { await backToListing(); return { vr, missing: [], inVoucher: true }; }
    let filled = 0; const made = [];
    const was = before.map(g => ({ code: g.code, batch: g.batch, ref: g.ref, pcs: g.pcs, cf: g.cf, mt: g.mt }));
    try {
      for (const l of add) {
        const nl = await lineRow(pf, l.code); made.push(nl.tr);
        await fillProdLine(nl.tr, l, nl.copied); log(`   billet ${l.ref} ${l.len} Mtr ${l.pcs} pcs = ${l.mt.toFixed(3)} MT ✓`, "ok"); filled++;
      }
    } catch (e) {
      let kept = null;
      try {
        kept = await keepWhole(pf, before.length, parts, filled, e, log, made);
        if (kept) { await checkProd(was.concat(add.slice(0, kept.k))); const v3 = await save(/^Update$/); kept.vr = /^\(/.test(v3 || "(") ? vr : v3; }
      } catch (e2) { log(`   (couldn't save the finished heats: ${e2.message})`, "err"); kept = null; }
      throw kept ? partialErr(e, kept, kept.vr) : e;
    }
    await checkProd(was.concat(add));
    log(`   all ${before.length + add.length} billet lines re-checked ✓ (${before.length} were there, ${add.length} added)`, "ok");
    if (window.MZF_DRY) { log("   (trial - not updated; press Back in the ERP to throw it away)", "h"); return { vr: "DRY RUN", missing: [] }; }
    const v2 = await save(/^Update$/);
    return { vr: /^\(/.test(v2 || "(") ? vr : v2, missing: [] };
  }

  /* ================= Check / Correct (03-Dec-2026): the date's production vouchers against the logsheet =================
     Check (mode verify) only reads: every production voucher of the date is opened in Edit, its billet lines read, and Back
     (nothing saved). Each ERP line is matched to its heat by the heat number in Batch / Ref No. Shown: lines that differ from
     the logsheet, lines missing, extra lines (a heat not in the logsheet, or a heat that is also in another voucher).
     Correct (mode fix, only after the user says yes) checks again and puts the UNAPPROVED vouchers right: wrong lines
     filled again, missing lines added, extra lines deleted, every line re-checked, Update. Approved vouchers: only shown.
     RM consumption is not touched. Heats not in any voucher are only shown (Production + RM enters them). */
  let CAN_FIX = 0;
  const heatKey = v => { const t = String(v || "").toUpperCase().replace(/\s+/g, ""), m = t.match(/(?:^|[^0-9])(\d+)\/(\d+)\/(\d+)/), f = t.match(/^F-([A-Z])-/);
    return m ? `${f ? f[1] : ""}${+m[1]}/${+m[2]}/${+m[3]}` : t.replace(/[RC]$/, ""); };
  const hkDig = x => x.replace(/^[A-Z](?=\d+\/)/, ""), hkFur = x => (x.match(/^([A-Z])(?=\d+\/)/) || [])[1] || "";
  const sameHeat = (a, b) => !!a && !!b && hkDig(a) === hkDig(b) && (!hkFur(a) || !hkFur(b) || hkFur(a) === hkFur(b));
  const lineDiff = (l, g) => [g.code !== l.code && `item ${g.code} (want ${l.code})`, g.godown !== "SMS2" && `godown "${g.godown}"`,
    g.batch !== l.batch && `batch "${g.batch}" (want "${l.batch}")`, g.ref !== l.ref && `Ref "${g.ref}" (want "${l.ref}")`, g.um !== "PCS" && `UOM "${g.um}"`,
    !near(g.pcs, l.pcs, 1e-9) && `${g.pcs} pcs (want ${l.pcs})`, !near(g.cf, l.cf, 1e-6) && `C/F ${g.cf} (want ${l.cf})`,
    !near(g.mt, l.mt, 0.0005) && `MT ${g.mt} (want ${l.mt})`, g.st !== "R" && `stock type "${g.st || ""}"`].filter(Boolean).join(", ");
  const gSig = g => [g.code, g.godown, g.batch, g.ref, g.um, g.pcs, g.cf, g.mt, g.st].join("|");
  const gTxt = g => `${g.code} ${g.ref || g.batch} ${g.pcs} pcs = ${g.mt}`;
  function pairUp(L, G) {
    L = L.slice(); G = G.slice(); const fixes = []; let ok = 0;
    for (const l of L.slice()) { const j = G.findIndex(g => !lineDiff(l, g)); if (j >= 0) { ok++; G.splice(j, 1); L.splice(L.indexOf(l), 1); } }
    for (const l of L.slice()) {          // the same item: the line with the nearest pcs
      let b = -1; G.forEach((g, j) => { if (g.code === l.code && (b < 0 || Math.abs(g.pcs - l.pcs) < Math.abs(G[b].pcs - l.pcs))) b = j; });
      if (b >= 0) { fixes.push({ l, g: G[b] }); G.splice(b, 1); L.splice(L.indexOf(l), 1); }
    }
    while (L.length && G.length) fixes.push({ l: L.shift(), g: G.shift() });   // another item: the line is filled again in full
    return { ok, fixes, adds: L, dels: G.map(g => ({ g, why: "not in the logsheet for this heat" })) };
  }
  // read every voucher, then decide per voucher what is right / to fix / to add / to delete
  async function verifyRead(date, heats, log) {
    const dvBox = panel().querySelector("#mzfDayVr"), dvIn = dvBox ? dvBox.value.trim().toUpperCase() : "";
    let cands;
    if (dvIn && dvIn !== "NEW") cands = [{ vr: dvIn, approved: Object.values(store(APPROVE_DONE_KEY)).includes(dvIn) }];
    else { const f = await findDayVoucher(date, log); cands = f.open.map(x => ({ vr: x.vr, approved: false })).concat(f.approved.map(x => ({ vr: x.vr, approved: true }))); }
    const vs = [];
    for (const c of cands) {
      if (STOP) throw new Error("Stopped by user");
      try { await openVoucherForEdit(c.vr, backToListing, "Checked by Moltrix"); }
      catch (e) { if (e.noRights || c.approved) { log(`   ${c.vr}${c.approved ? " (approved)" : ""}: could not be opened - not checked (${e.message})`, "err"); await backToListing(); continue; } throw e; }
      try { prodDateIs(c.vr, date); } catch (e) { if (!e.wrongDate) throw e; log(`   ${c.vr} is of another production date - not this one`, "h"); await backToListing(); continue; }
      await openTab("Production Received"); await waitFor(() => grid("Production Received"), 10000, "Production Received grid");
      const hid = prodHiddenRows(); if (hid) throw Object.assign(new Error(`${c.vr}: ${hid} - send me a screenshot of the bottom of the Production Received grid`), { stopAll: true });
      vs.push({ vr: c.vr, approved: c.approved, rows: prodRowsNow().filter(x => x.code).map(g => Object.assign({}, g, { tr: null })) });
      await backToListing();
    }
    const H = heats.map(h => ({ h, key: heatKey((h.lines[0] || {}).batch || (h.lines[0] || {}).ref) }));
    const heatOf = g => { const ks = [heatKey(g.batch), heatKey(g.ref)].filter(Boolean); return H.find(x => ks.some(k => sameHeat(k, x.key))) || null; };
    vs.forEach(v => { v.byHeat = new Map(); v.stray = []; v.rows.forEach(g => { const x = heatOf(g); if (!x) v.stray.push(g); else { if (!v.byHeat.has(x)) v.byHeat.set(x, []); v.byHeat.get(x).push(g); } }); });
    // a heat in more than one voucher: kept in the approved one, else the one where most of its lines are right; equal -
    // the voucher saved first (06-Dec-2026: 5.12.1/2 in Q226D05-0002 and again in -0003 - removed from -0003)
    const keeper = new Map();
    H.forEach(x => {
      const has = vs.filter(v => v.byHeat.has(x)); if (!has.length) return;
      const score = v => (v.approved ? 1000 : 0) + pairUp(x.h.lines, v.byHeat.get(x)).ok;
      keeper.set(x, has.slice().sort((a, b) => score(b) - score(a) || (a.vr < b.vr ? -1 : a.vr > b.vr ? 1 : 0))[0]);
    });
    vs.forEach(v => {
      v.ok = 0; v.fixes = []; v.adds = []; v.dels = v.stray.map(g => ({ g, why: "its heat is not in the logsheet of " + date })); v.want = [];
      v.byHeat.forEach((G, x) => {
        if (keeper.get(x) !== v) { G.forEach(g => v.dels.push({ g, why: `heat ${x.h.heat} is also in ${keeper.get(x).vr}` })); return; }
        const p = pairUp(x.h.lines, G); v.ok += p.ok; v.fixes.push(...p.fixes.map(f => Object.assign(f, { heat: x.h.heat }))); v.adds.push(...p.adds.map(l => ({ l, heat: x.h.heat })));
        v.dels.push(...p.dels); v.want.push(...x.h.lines);
      });
      v.n = v.fixes.length + v.adds.length + v.dels.length;
    });
    const missing = H.filter(x => !keeper.has(x)).map(x => x.h.heat);
    return { vs, missing };
  }
  function verifyReport(r, log) {
    let can = 0;
    r.vs.forEach(v => {
      log(`${v.vr}${v.approved ? " (approved)" : ""}: ${v.rows.length} billet line(s) - ${v.ok} right${v.n ? `, ${v.n} to put right` : " ✓"}`, v.n ? "err" : "ok");
      v.fixes.forEach(f => log(`   ✗ heat ${f.heat} · ${gTxt(f.g)}: ${lineDiff(f.l, f.g)}`, "err"));
      v.adds.forEach(a => log(`   ✗ heat ${a.heat} · missing: ${a.l.code} ${a.l.ref} ${a.l.len} Mtr ${a.l.pcs} pcs = ${a.l.mt.toFixed(3)} MT`, "err"));
      v.dels.forEach(d => log(`   ✗ extra line ${gTxt(d.g)} - ${d.why}`, "err"));
      if (!v.n) return;
      if (v.approved) log(`   ${v.vr} is approved - not changed (the ERP doesn't open an approved voucher in Edit)`, "err");
      else if (!v.want.length) log(`   ${v.vr} has no heat of the logsheet - not changed (a voucher can't be left without lines; delete it in the ERP by hand)`, "err");
      else can += v.n;
    });
    if (r.missing.length) log(`Not in any voucher: heat ${r.missing.join(", ")} - enter with Production + RM`, "err");
    return can;
  }
  async function fixVoucher(v, log) {
    await openVoucherForEdit(v.vr, backToListing, "Corrected by Moltrix (checked with the logsheet)"); prodDateIs(v.vr, data.date);
    await openTab("Production Received");
    const pf = await waitFor(() => grid("Production Received"), 10000, "Production Received grid");
    const now = prodRowsNow().filter(x => x.code);
    if (now.map(gSig).sort().join("\n") !== v.rows.map(gSig).sort().join("\n")) throw new Error(`${v.vr} changed since the check - press Check again`);
    const rowOf = g => prodRowsNow().find(x => gSig(x) === gSig(g));
    for (const f of v.fixes) {
      const g = rowOf(f.g); if (!g) throw new Error(`line ${gTxt(f.g)} not found again`);
      await activate(g.tr); await fillProdLine(g.tr, f.l, f.g.code === f.l.code && f.g.godown === "SMS2");
      log(`   heat ${f.heat} · ${f.l.code} ${f.l.ref} ${f.l.pcs} pcs = ${f.l.mt.toFixed(3)} MT ✓ (was: ${lineDiff(f.l, f.g)})`, "ok");
    }
    for (const a of v.adds) {
      const nl = await lineRow(pf, a.l.code); await fillProdLine(nl.tr, a.l, nl.copied);
      log(`   heat ${a.heat} · added ${a.l.code} ${a.l.ref} ${a.l.pcs} pcs = ${a.l.mt.toFixed(3)} MT ✓`, "ok");
    }
    for (const d of v.dels) {
      const g = rowOf(d.g); if (!g) throw new Error(`extra line ${gTxt(d.g)} not found again`);
      await deleteRow(grid("Production Received"), g.tr); log(`   removed ${gTxt(d.g)} ✓`, "ok");
    }
    await checkProd(v.want);
    log(`   all ${v.want.length} billet lines re-checked ✓`, "ok");
    const v2 = await save(/^Update$/);
    return /^\(/.test(v2 || "(") ? v.vr : v2;
  }
  async function startVerify(fix) {
    if (MZF.busy || !data) return;
    keepAwake(true); MZF.busy = true; STOP = false; CAN_FIX = 0; COPY_OFF = false; SPEED = 1;
    const t0 = Date.now(), heats = data.heats.filter(h => h.lines && h.lines.length);
    log(`${fix ? "Correct" : "Check"} production of ${data.date}: logsheet ${heats.length} heat(s), ${heats.reduce((x, h) => x + h.lines.length, 0)} billet line(s)`, "h");
    let done = 0, todo = 0;
    try {
      await backToListing(); await prodPeriod(data.date, log);
      const r = await verifyRead(data.date, heats, log);
      if (!r.vs.length) log(`No production voucher of ${data.date} in the ERP - nothing to check (enter with Production + RM)`, "err");
      CAN_FIX = verifyReport(r, log);
      if (fix) {
        const go = r.vs.filter(v => v.n && !v.approved && v.want.length); todo = go.length;
        for (const v of go) {
          if (STOP) break;
          log(`Correcting ${v.vr} ...`, "h");
          try { const vr = await fixVoucher(v, log); done++; log(`   updated ${vr}`, "ok"); }
          catch (e) { log(`   ✗ ${e.message}${whereOf(e)} - ${v.vr} was NOT updated`, "err"); try { await backToListing(); } catch (e2) {} }
        }
        CAN_FIX = 0;
        log(`Finished: ${done} of ${todo} voucher(s) corrected in ${Math.round((Date.now() - t0) / 1000)} s.`, "h");
      } else log(CAN_FIX ? `Finished: check - ${CAN_FIX} difference(s) can be put right - press ✔ Correct` : `Finished: check - nothing to correct (${Math.round((Date.now() - t0) / 1000)} s)`, CAN_FIX ? "err" : "ok");
    } catch (e) {
      log(`✗ ${e.message}${whereOf(e)} - nothing was changed${fix && done ? " after the vouchers updated above" : ""}`, "err");
      try { await backToListing(); } catch (e2) {}
      if (fix) log(`Finished: ${done} of ${Math.max(todo, done + 1)} voucher(s) corrected.`, "h");
    }
    keepAwake(false); MZF.busy = false; STOP = false; renderData();
  }

  // Approve: Production Entry Listing → the voucher's row → ✓ in the toolbar → the voucher opens with Approve / Back → Approve
  async function approveVoucher(vr) {
    await backToListing();
    const findRow = () => [...document.querySelectorAll("tr")].filter(vis).find(r => new RegExp("\\b" + vr + "\\b").test(txt(r)));
    if (!findRow()) {
      const s = [...document.querySelectorAll("input")].filter(vis).find(i => /Search Here/i.test(i.placeholder || ""));
      if (s) { await typeInto(s, vr); keyEv(s, "Enter"); await sleep(2500); }
    }
    const clean = t => t.replace(/^(Failed|Information)\s*/i, "").replace(/Know More.*$/i, "").replace(/\s*OK$/, "").trim();
    const tickBtn = () => { const i = [...document.querySelectorAll("ion-icon")].filter(vis).find(e => /checkmark/.test(e.getAttribute("name") || "")); return i ? i.closest("ion-button") || i : null; };
    let already = false, opened = false;
    // the list and its toolbar load a moment after the listing shows (slower in the phone app): wait for the row and the ✓,
    // select the row, press ✓; if the voucher doesn't open, select and press once more
    for (let t = 0; t < 2 && !opened; t++) {
      const r = await waitFor(findRow, 20000, "voucher " + vr + " in the list");
      click(r.children[1]); await sleep(1200);
      const tb = await waitFor(tickBtn, 15000, "the Approve (✓) button above the voucher list");
      click(tb);
      try {
        await waitFor(() => { const a = alertBox();
          if (a && a.kind === "err") { if (/already\s+approved/i.test(a.text)) { already = true; return true; } throw new Error("ERP said: " + clean(a.text).slice(0, 200)); }
          return btn(/^Approve$/); }, 20000, "voucher to open for Approve");
        opened = true;
      } catch (e) { if (t || /^ERP said/.test(e.message)) throw e; await backToListing(); }
    }
    if (already) { const a = alertBox(); if (a) await closeAlert(a); await backToListing(); return { vr, already: true }; }
    // never approve another voucher: the open one must show this voucher number
    await waitFor(() => { const v = document.getElementById("VRNO") || inpOf(document, "VRNO"); return v ? v.value === vr : (document.body.innerText || "").includes(vr); }, 10000, "voucher " + vr + " to show in the open voucher");
    if (window.MZF_DRY) { log("   (dry run - not approved)", "h"); await backToListing(); return { vr: "DRY RUN" }; }
    await doAction(/^Approve$/, "Approve");
    const a = await waitFor(() => alertBox() || (onListing() ? { none: true } : null), 60000, "the ERP to answer Approve");
    if (!a.none) {
      const text = clean(a.text); await closeAlert(a);
      if (!/approv/i.test(text) || /not|fail|error|rights|cannot|can't|unable/i.test(text)) throw new Error("ERP said: " + text.slice(0, 200));
    }
    await backToListing();
    return { vr };
  }

  /* ================= Production QC (one per heat and billet size, 29-Dec-2026) ================= */
  // Moltrix sends the heats; here every heat becomes one entry per billet line of its production, in the order of the voucher. 29-Dec-2026 (user): the same size on two
  // lines (hot charging R + the rest) = two QC, the second one is kept as "code#2"; LENGTH is the size's own length, the other values are the heat's
  const qcExpand = heats => [].concat(...heats.map(h => {
    if (!h.qc || h.qc.of) return [h];
    const L = (h.lines || []).filter(l => l.code), T = L.length ? L : (h.qc.codes && h.qc.codes.length ? h.qc.codes : [h.qc.code]).map(code => ({ code })), cnt = {}, S = T.map(l => { const n = cnt[l.code] = (cnt[l.code] || 0) + 1; return { l, n, slot: l.code + (n > 1 ? "#" + n : "") }; }), all = S.map(x => x.slot);
    return S.map(({ l, n, slot }, i) => Object.assign({}, h, { qc: Object.assign({}, h.qc, { code: l.code, codes: [l.code], slot, nth: n, all, n: i + 1, of: S.length, vals: Object.assign({}, h.qc.vals, +l.len > 0 ? { Length: String(l.len) } : {}),
      size: ([l.size, l.len ? l.len + " Mtr" : ""].filter(Boolean).join(" ") || l.code) + (cnt[l.code] > 1 && l.ref ? ` (${l.ref})` : "") }) }));
  }));
  const qcKey = (date, h) => `${date}|${h.heat}|${h.qc.slot}`;
  // a QC saved before 29-Dec-2026 is kept without its size; "" when there is none or when its size is known by now
  function qcOldVr(date, h) { const s = store(QC_DONE_KEY), b = `${date}|${h.heat}`, v = s[b]; return v && !Object.keys(s).some(k => k.startsWith(b + "|") && s[k] === v) ? v : ""; }
  // ---- which sizes have a QC in the ERP already (made here, on the phone or by hand)? Read before anything is entered. The list opens with the
  // current week only and names the batch, not the item: so the period is widened, the batch column searched for the date's heats, and every QC found
  // is opened once in View for its item. Nothing is changed there.
  const qlTable = () => [...document.querySelectorAll("table")].filter(vis).find(t => { const x = txt(t.querySelector("thead")); return /Voucher Number/.test(x) && /Batch Number/.test(x); });
  const qlCol = n => { const t = qlTable(), r = t && [...t.querySelectorAll("thead tr")].filter(r => [...r.children].some(c => txt(c))).pop(); return r ? [...r.children].findIndex(c => txt(c) === n) : -1; };
  const qlBox = n => { const t = qlTable(), r = t && [...t.querySelectorAll("thead tr")].find(r => r.querySelector("input")), c = r && r.children[qlCol(n)]; return c ? c.querySelector("input") : null; };
  const qlRows = () => { const t = qlTable(); if (!t) return null; const v = qlCol("Voucher Number"), b = qlCol("Batch Number"); return [...t.querySelectorAll("tbody tr")].filter(r => r.children.length > b && txt(r.children[v])).map(r => ({ tr: r, vr: txt(r.children[v]), batch: txt(r.children[b]) })); };
  const qlCard = (n = 7) => { let c = qlTable(); for (let i = 0; i < n && c && !(c.querySelector("ion-icon[name=eye-outline], ion-icon[name=construct-outline]")); i++) c = c.parentElement; return c; };
  // 29-Dec-2026: the ERP's lists (Production Entry, Production QC) now open with the current week only (Monday - Sunday). The list's own Filter -> Period Type is set wider
  const dayOf = date => { const [d, m, y] = date.split("-").map(Number); return new Date(y, m - 1, d); }, periodOf = date => (Date.now() - dayOf(date)) / 864e5 <= 28 ? "Last 30 Days" : "Current Year";
  const beforeWeek = date => { const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return dayOf(date) < t; };
  async function listPeriod(date) {
    const period = periodOf(date), per = () => { try { return field("Period Type").inp; } catch (e) { return null; } };
    if (!per()) { const fi = await waitFor(() => [...document.querySelectorAll("ion-icon[name^=funnel]")].filter(vis).filter(i => !i.closest("#mzfPanel")).pop(), 10000, "the list's Filter button"); click(fi.closest("ion-button, button") || fi); }
    // Production Entry has the dates on a tab of their own ("Filter with Dates & Voucher ...")
    const tab = () => [...document.querySelectorAll("a, li, span, ion-segment-button, button")].filter(vis).filter(e => /^Filter with Dates/i.test(txt(e))).pop();
    await waitFor(() => per() || tab(), 15000, "the Filter window"); if (!per()) { await sleep(600); if (!per() && tab()) click(tab()); }
    await waitFor(per, 10000, "Period Type in the Filter window"); await sleep(1500);      // the period chosen last comes a moment later
    if (per().value.trim() !== period) await headerLov("Period Type", "Period Type", period, period.replace(/ /g, "\\s*"));
    click(await waitFor(() => btn(/^Show$/), 8000, "Show in the Filter window")); await waitFor(() => !per(), 20000, "the Filter window to close");
  }
  // Production Entry Listing: only for a date before this week. Without it a voucher of last week is not seen and a second one would be made
  async function prodPeriod(date, log) {
    if (!beforeWeek(date)) return; log(`   ${date} is before this week - the ERP's list is opened for ${periodOf(date)}`, "h"); await listPeriod(date); let last = null; await sleep(2000);
    await waitFor(() => { const R = listingRows(), k = R.length ? R.map(x => x.vr).join() : /No data found/i.test(document.body.innerText || "") ? "none" : null, same = k !== null && k === last && R.every(x => x.vr); last = k; return same; }, 45000, "the Production Entry list");
  }
  async function qlSettled(ok, what) {      // the list has loaded: rows that fit, or "No data found"; the same twice in a row
    let last = null; await sleep(1500);
    return waitFor(() => { const R = qlRows(); if (!R) { last = null; return null; } const none = !R.length && /No data found/i.test((qlCard() || document.body).innerText || ""), k = none ? "none" : R.length && R.every(ok) ? R.map(x => x.vr).join() : null, same = k !== null && k === last; last = k; return same ? { R } : null; }, 45000, what);
  }
  async function qcErpCheck(date, heats, log) {
    await backToQcListing(); const period = periodOf(date);
    log(`Looking for QC of ${date} already in the ERP (${period}) ...`, "h");
    await listPeriod(date);
    await qlSettled(() => true, "the Production QC list");
    if (!qlBox("Batch Number")) { const c = qlCard(), ic = c && [...c.querySelectorAll("ion-icon[name=search-outline]")].filter(vis)[0]; if (!ic) throw new Error("the search of the Production QC list was not found"); click(ic.closest("ion-button, button") || ic); await waitFor(() => qlBox("Batch Number"), 8000, "the column search of the list"); }
    const batches = new Set(heats.map(h => h.qc.batch)), pre = [...new Set([...batches].map(b => (/^(.*\/)[^\/]+$/.exec(b) || [])[1] || b))], found = [];
    const ask = async p => { const bx = qlBox("Batch Number"); bx.focus(); setIn.call(bx, `%${p}%`); ["input", "change"].forEach(t => bx.dispatchEvent(new Event(t, { bubbles: true }))); keyEv(bx, "Enter"); const { R } = await qlSettled(x => x.batch.includes(p), `the QC list of batch ${p}`);
      const pg = [...(qlCard() || document).querySelectorAll("select")].filter(vis).pop(); return { R, more: R.length > 0 && !!pg && pg.options.length > 1 }; };
    for (const p of pre) { let r = await ask(p); if (r.more) { for (const b of batches) if (b.startsWith(p)) { r = await ask(b); if (r.more) throw new Error(`more QC of ${b} than one page of the list shows`); found.push(...r.R.map(x => ({ vr: x.vr, batch: x.batch }))); } } else found.push(...r.R.map(x => ({ vr: x.vr, batch: x.batch }))); }
    const seen = new Set(), F = found.filter(x => batches.has(x.batch) && !seen.has(x.vr) && seen.add(x.vr)), out = []; let n = 0;
    for (const x of F) {
      const h = heats.find(q => q.qc.batch === x.batch), st = store(QC_DONE_KEY), kn = h.qc.all.find(c => st[`${date}|${h.heat}|${c}`] === x.vr); if (kn) { out.push(`${x.batch} ${kn} ${x.vr}`); continue; }
      let row = (qlRows() || []).find(r => r.vr === x.vr); if (!row) { await ask(x.batch); row = (qlRows() || []).find(r => r.vr === x.vr); } if (!row) throw new Error(`QC ${x.vr} is no longer in the list`);
      click(row.tr.children[1]); await sleep(600); const eye = [...(qlCard() || document).querySelectorAll("ion-icon[name=eye-outline]")].filter(vis).pop(); if (!eye) throw new Error("the View button of the list was not found"); click(eye.closest("ion-button, button") || eye);
      const code = await waitFor(() => { const v = [...document.querySelectorAll("#VRNO, #ITEM_CODE")].filter(vis), g = id => v.filter(e => e.id === id).map(e => (e.value || (e.querySelector("input") || {}).value || "").trim()).pop(); return g("VRNO") === x.vr && g("ITEM_CODE") || null; }, 25000, `QC ${x.vr} to open in View`);
      // the first line of this item that has no QC yet; a line whose remembered number is not in the ERP any more is free again
      const inErp = new Set(F.map(q => q.vr)), sl = h.qc.all.find(c => c.split("#")[0] === code && !inErp.has(store(QC_DONE_KEY)[`${date}|${h.heat}|${c}`])) || code + "#x" + x.vr;
      n++; remember(`${date}|${h.heat}|${sl}`, x.vr, QC_DONE_KEY); const left = store(QC_LEFT_KEY)[`${date}|${h.heat}`]; remember(`${date}|${h.heat}|${sl}`, Array.isArray(left) && store(QC_DONE_KEY)[`${date}|${h.heat}`] === x.vr ? left : [], QC_LEFT_KEY);
      out.push(`${x.batch} ${sl} ${x.vr}`); await backToQcListing(); await qlSettled(() => true, "the Production QC list");
    }
    log(out.length ? `   in the ERP already, not made again: ${out.join("; ")}` : "   none yet", "h"); return n;
  }
  // the heat counts as done in the ERP only when all its sizes are: { vr: "…, …" } or null
  function qcHeatDone(date, h) { const s = store(QC_DONE_KEY), v = h.qc.all.map(c => s[`${date}|${h.heat}|${c}`]); return v.every(Boolean) ? [...new Set(v)].join(", ") : null; }
  // a QC open in View has no Save, and the list stays in the page behind it: known by its voucher number box
  const qcView = () => [...document.querySelectorAll("#VRNO")].some(vis) && !btn(/^(Save|Update)$/);
  const onQcListing = () => /^Production QC \[NQ:QCPRO\]/i.test(screenTitle()) && !formOpen() && !lov() && !qcView();
  const qcTab = () => [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && txt(e) === "Production QC" && e.getBoundingClientRect().top < 80);
  async function backToQcListing() {
    for (let i = 0; i < 4 && !onQcListing(); i++) {
      const a = alertBox(); if (a) await closeAlert(a); if (lov()) await closeLov();
      const b = btn(/^Back$/);
      if (qcView()) { if (b) click(b); else try { await doAction(/^Back$/, "Back"); } catch (e) {} await waitFor(() => !qcView(), 8000, "").catch(() => {}); await sleep(800); continue; }
      if (!b && formOpen()) { try { await doAction(/^Back$/, "Back"); } catch (e) {} await sleep(2500); continue; }
      if (/\[NQ:QCPRO\]/.test(screenTitle()) && !formOpen()) { await sleep(1500); continue; }
      if (b && /\[NQ:QCPRO\]/.test(screenTitle())) click(b); else { const t = qcTab(); if (t) click(t); else if (b && formOpen()) click(b); }
      await sleep(2500);
    }
    try { await waitFor(onQcListing, 15000, "Production QC"); }
    catch (e) {
      if (e.message === "Stopped by user") throw e;
      if (await quickOpen("qc", onQcListing)) return;
      throw new Error(`the ERP is not on the Production QC screen (it shows "${screenTitle() || "(no screen title found)"}"). Open Production QC (Quick Search → QC → Production QC), then press Start again. [seen: ${seen()}]`);
    }
  }
  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  const dmyOf = s => { const m = String(s).trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/); return m ? `${m[1].padStart(2, "0")}-${String(MON[m[2].toUpperCase()]).padStart(2, "0")}-${m[3]}` : ""; };
  // Batch No. list = lines of approved production vouchers; its search box only matches the
  // voucher number from the start, so list the Q2 vouchers and filter on the batch column
  async function qcPickBatch(h, log) {
    const { inp, wrap } = field("Batch No.");
    if (lov()) await closeLov();
    click(wrap.querySelector("ion-icon[name=search]") || wrap.querySelector("ion-icon"));
    const L = await waitFor(lov, 15000, "Batch No. list");
    const s = [...L.querySelectorAll("input")].find(i => /Search Here/i.test(i.placeholder || ""));
    s.focus(); setIn.call(s, "Q2"); s.dispatchEvent(new Event("input", { bubbles: true }));
    click(btn(/^Find$/, L));
    await waitFor(() => lovRows(L).length, 30000, "production vouchers in the Batch No. list");
    const heads = [...L.querySelectorAll("thead tr")].find(tr => [...tr.children].some(c => txt(c)));
    const names = [...heads.children].map(c => txt(c).replace(/\*$/, "").toLowerCase());
    const ci = n => { const i = names.indexOf(n); if (i < 0) throw new Error(`Batch No. list has no "${n}" column`); return i; };
    const cB = ci("batch no."), cI = ci("item code"), cD = ci("production vr date"), cV = ci("production vr no."), cS = ci("slno");
    const ftr = [...L.querySelectorAll("thead tr")].find(tr => tr.querySelector("input"));
    const f = ftr && ftr.children[cB] && ftr.children[cB].querySelector("input");
    if (f) await typeInto(f, `%${h.qc.batch}%`, 300);
    // the voucher date is the day it was entered (not the heat date) and the list only shows some
    // of the voucher's lines, so take the first listed billet line of this heat's batch
    const codes = h.qc.codes && h.qc.codes.length ? h.qc.codes : [h.qc.code];
    const match = () => { const r = lovRows(L).filter(r => txt(r.children[cB]) === h.qc.batch && codes.includes(txt(r.children[cI])));
      return r.length ? r.sort((a, b) => +txt(a.children[cS]) - +txt(b.children[cS])) : null; };
    let rows;
    try { rows = await waitFor(match, 15000, `batch ${h.qc.batch}`); }
    catch (e) {   // 29-Nov-2026: say what the list did show for this batch (other item codes? nothing at all?)
      const seen = lovRows(L).filter(r => txt(r.children[cB]).replace(/\s/g, "") === h.qc.batch.replace(/\s/g, "") || txt(r.children[cB]).indexOf(h.qc.batch) === 0)
        .slice(0, 8).map(r => `${txt(r.children[cB])} ${txt(r.children[cI])} ${txt(r.children[cV])}`);
      const n = lovRows(L).length; await closeLov();
      throw new Error(`batch ${h.qc.batch} (${codes.join("/")}) is not in the ERP's Batch No. list - ` + (seen.length
        ? `the list has it only with other item codes: ${seen.join("; ")} - send me a screenshot`
        : `the list shows ${n} row(s), none of this batch${f ? "" : " (no filter box)"} - is the voucher's billet line there / approved?`)); }
    const nth = h.qc.nth || 1;      // the same size twice in the heat: its second line in the voucher for the second QC
    if (rows.length < nth) { await closeLov(); throw Object.assign(new Error(`the ERP's list has only ${rows.length} line(s) of ${codes[0]} for batch ${h.qc.batch}, the logsheet has ${nth} - no second QC made`), { noStock: true }); }
    const row = rows[nth - 1], vr = txt(row.children[cV]), code = txt(row.children[cI]), sl = txt(row.children[cS]);
    const td = [...row.children].find(t => getComputedStyle(t).display !== "none") || row.firstElementChild;
    mouse(td, "click"); mouse(td, "dblclick");
    await waitFor(() => !lov(), 15000, "lookup to close"); await sleep(800);
    if (inp.value.trim() !== h.qc.batch) throw new Error(`Batch No. shows "${inp.value}"`);
    return { vr, code, sl };
  }
  // ERP test (code or name) -> BIS Doc column. The ERP admin sets the test names, so match loosely.
  const QC_KEYS = ["C", "Mn", "P", "S", "Si", "N", "S+P", "CE", "Bend", "Camber", "Length", "Width", "Defects", "Grade"];
  const QC_NEED = ["C", "Mn", "P", "S", "Si", "N", "S+P", "CE", "Bend", "Camber", "Length", "Width", "Defects"];   // Grade only if the ERP asks
  function qcKeyOf(raw) {
    const t = String(raw || "").toLowerCase().replace(/[%()\s._-]+/g, " ").trim();
    if (!t || /print/.test(t)) return null;      // SULPHUR PRINT TEST is not the sulphur %
    if (/s ?\+ ?p|sulph?f?ur ?\+ ?phos|s and p/.test(t)) return "S+P";
    if (/carbon equiv|^ce$|^c ?e$|^c\.?e\.?$/.test(t)) return "CE";
    if (/^c$|carbon/.test(t)) return "C";
    if (/^mn$|mangan/.test(t)) return "Mn";
    if (/^p$|phosph/.test(t)) return "P";
    if (/^s$|sulph|sulf/.test(t)) return "S";
    if (/^si$|silic/.test(t)) return "Si";
    if (/^n$|nitrog/.test(t)) return "N";
    if (/bend/.test(t)) return "Bend";
    if (/camber/.test(t)) return "Camber";
    if (/length/.test(t)) return "Length";
    if (/width|size|dimension/.test(t)) return "Width";
    if (/defect|crack|visual|freedom|surface/.test(t)) return "Defects";
    if (/grade/.test(t)) return "Grade";
    return null;
  }
  // tests of the 4 / 6 Mtr list that the BIS Doc has no column for; the ERP does not save a test without a status and offers only Pass / Fail / Accepted With Deviation.
  // 29-Dec-2026 (user): macro = Pass; tolerances (IS 14650 / IS 10748) = Satisfactory; sulphur print and colour code are not applicable - said so in Result Remark. Any other test is left empty
  const QC_FIXED = [[/macro/i, ""], [/toler/i, "Satisfactory"], [/print/i, "N/A"], [/colou?r/i, "N/A"]];
  const qcFixedOf = tr => testOf(tr) ? null : QC_FIXED.find(([re]) => re.test(inpOf(tr, "TEST_CODE").value + " " + ((inpOf(tr, "TEST_NAME") || {}).value || ""))) || null;
  function qcRowsNow() {
    const t = [...document.querySelectorAll("table")].filter(vis).filter(t => /Test Code/.test(txt(t.querySelector("thead") || t))).pop();
    return t ? [...t.querySelectorAll("tbody tr")].filter(tr => { const c = inpOf(tr, "TEST_CODE"); return c && c.value.trim(); }) : [];
  }
  const testOf = tr => qcKeyOf(inpOf(tr, "TEST_CODE").value) || qcKeyOf((inpOf(tr, "TEST_NAME") || {}).value);
  // numbers must come back equal (the ERP may round them); text must come back the same
  const sameVal = (got, want) => /^-?\d*\.?\d+$/.test(String(want).trim()) ? near(got, +want, 1e-9) : String(got).replace(/\s+/g, " ").trim() === String(want).replace(/\s+/g, " ").trim();
  async function newQc(h, log) {
    await backToQcListing();
    await newWithSeries("2G", backToQcListing); await seriesSet();
    await waitFor(() => { try { return field("Batch No."); } catch (e) { return null; } }, 20000, "new Production QC"); await sleep(800);
    await headerLov("Plant", "Plant Code", "INDF1", "INDUCTION FURNACE");
    await headerLov("Process", "Process Code", "BILLETS", "BILLETS");
    await headerLov("Item Category", "Item Category", "BL", "BILLETS");
    await headerLov("Shift Code", "Shift Code", "A", "^A$");
    const qt = field("QC Time").inp, when = `${h.date} 10:00:00`;
    // PC shows 11-11-2026 10:00:00, the phone 11-Nov-2026 10:00:00 - same time
    const sameWhen = v => { v = String(v || "").trim(); if (v === when) return true; const m = /^(\S+)\s+(\d{1,2}:\d{2}(:\d{2})?)$/.exec(v); return !!m && dmyOf(m[1]) === h.date && /^10:00(:00)?$/.test(m[2]); };
    await typeInto(qt, `${monDate(h.date)} 10:00:00`); if (!sameWhen(qt.value)) await typeInto(qt, when); if (!sameWhen(qt.value)) throw new Error(`QC Time shows "${qt.value}"`);
    const pb = await qcPickBatch(h, log);
    await headerLov("Item Name", "Item Code", pb.code);
    if (field("Batch No.").inp.value.trim() !== h.qc.batch) throw new Error(`Batch No. was cleared after choosing the item (shows "${field("Batch No.").inp.value}")`);
    log(`   production voucher ${pb.vr} line ${pb.sl}, batch ${h.qc.batch}, item ${pb.code}`);
    click(btn(/^Show$/));
    await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); return qcRowsNow().length; }, 20000, "test list");
    await sleep(800);
    const r = await qcFill(h, log, false);
    if (!r.done) throw new Error(`none of the ERP's tests (${r.inErp.map(k => k || "?").join(", ")}) could be filled from the BIS Doc - nothing to save`);
    if (!sameWhen(field("QC Time").inp.value)) throw new Error(`check before saving failed - QC Time shows "${field("QC Time").inp.value}"`);
    if (window.MZF_DRY) { log("   (dry run - not saved)", "h"); return { vr: "DRY RUN", left: r.left }; }
    return { vr: await save(/^Save$/), left: r.left };
  }
  // fill the test list now on the screen from the BIS Doc. onlyEmpty: a saved QC opened again - tests that already
  // have a result stay as they are, only the empty ones are filled
  async function qcFill(h, log, onlyEmpty) {
    // what the ERP's test list has gets entered; parameters it doesn't have (yet) are only reported
    const rows = qcRowsNow(), inErp = rows.map(testOf);
    const unknown = rows.filter(r => !testOf(r) && !qcFixedOf(r)).map(r => inpOf(r, "TEST_CODE").value.trim() + " " + ((inpOf(r, "TEST_NAME") || {}).value || ""));
    if (unknown.length) log(`   ERP test(s) that are not in the BIS Doc, left empty: ${unknown.join(", ")}`, "h");
    const notInErp = QC_NEED.filter(k => !inErp.includes(k));
    if (notInErp.length) log(`   not in the ERP's test list for ${h.qc.code} (not entered): ${notInErp.join(", ")}`, "err");
    const remOf = tr => inpOf(tr, "RESULT_REMARK"), remVal = tr => String((remOf(tr) || {}).value || "").trim();
    const hasVal = tr => String(inpOf(tr, "TEST_RESULT").value || "").trim() !== "" || remVal(tr) !== "";
    const had = new Set(onlyEmpty ? rows.filter(tr => testOf(tr) && hasVal(tr)).map(testOf) : []);
    if (had.size) log(`   already in this QC (left as they are): ${[...had].join(", ")}`);
    const statOf = tr => (tr.querySelector("ion-select") || {}).value;
    const setPass = async (tr, k) => { const sel = tr.querySelector("ion-select");
      if (sel && sel.value !== "P") { sel.value = "P"; sel.dispatchEvent(new CustomEvent("ionChange", { detail: { value: "P" }, bubbles: true })); await sleep(300); }
      if (!sel || sel.value !== "P") throw new Error(`${k}: Test Status did not take Pass`); };
    const nameOf = tr => ((inpOf(tr, "TEST_NAME") || {}).value || inpOf(tr, "TEST_CODE").value).trim();
    const done = new Set(), noVal = [], rounded = [], keptVal = new Map(), inRem = new Set();
    for (const tr of rows) {
      const k = testOf(tr); if (!k || had.has(k)) continue;
      const want = h.qc.vals[k];
      if (want === null || want === undefined || want === "") { noVal.push(k); continue; }
      const inp = inpOf(tr, "TEST_RESULT");
      inp.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      const isNum = /^-?\d*\.?\d+$/.test(String(want).trim());
      const asText = !isNum && inp.type === "number";   // 29-Dec-2026: the ERP's Test Result takes numbers only - a text (Width 131 × 130, Defects OK) goes into Result Remark of the same test
      if (!asText) await editCell(inp, String(want));
      if (asText || (!isNum && !String(inp.value).trim())) {
        const rm = remOf(tr); if (!rm) throw new Error(`${k}: the ERP's Test Result takes numbers only and there is no Result Remark box for "${want}"`);
        await editCell(rm, String(want));
        if (!sameVal(rm.value, want)) throw new Error(`${k}: typed "${want}" in Result Remark but the ERP keeps "${rm.value}"`);
        inRem.add(k);
      } else if (!sameVal(inp.value, want)) {
        // the ERP keeps fewer decimals (0.034 -> 0.03): saved as the ERP keeps it, and noted
        const kept = String(inp.value).trim(), dec = (kept.split(".")[1] || "").length;
        if (/^-?\d*\.?\d+$/.test(String(want).trim()) && /^-?\d*\.?\d+$/.test(kept) && Math.abs(+kept - +want) <= 0.5 * Math.pow(10, -dec) + 1e-9) {
          rounded.push(`${k} ${want} → ${kept}`); keptVal.set(k, kept);
        } else throw new Error(`${k}: typed "${want}" but the ERP keeps "${inp.value}"`);
      }
      await setPass(tr, k);
      done.add(k);
    }
    const fixed = [];
    for (const tr of rows) {
      const f = qcFixedOf(tr); if (!f || (onlyEmpty && (statOf(tr) || hasVal(tr)))) continue;
      const nm = nameOf(tr);
      if (f[1]) { const rm = remOf(tr); if (!rm) throw new Error(`${nm}: no Result Remark box for "${f[1]}"`); await editCell(rm, f[1]); if (!sameVal(rm.value, f[1])) throw new Error(`${nm}: typed "${f[1]}" in Result Remark but the ERP keeps "${rm.value}"`); }
      await setPass(tr, nm); fixed.push([inpOf(tr, "TEST_CODE").value, nm, f[1]]);
    }
    if (fixed.length) log(`   not in the BIS Doc: ${fixed.map(f => f[1] + (f[2] ? ` "${f[2]}"` : "") + " Pass").join(", ")}`, "h");
    if (inRem.size) log(`   Test Result takes numbers only - entered in Result Remark: ${[...inRem].map(k => `${k} ${h.qc.vals[k]}`).join(", ")}`, "h");
    if (noVal.length) log(`   no value in the BIS Doc for ${noVal.join(", ")} - left empty`, "err");
    if (rounded.length) log(`   the ERP keeps fewer decimals - saved as: ${rounded.join(", ")} (BIS Doc value → ERP)`, "err");
    // tests still without a result in this QC - tried again on the next run (BIS Doc filled later / test added in the ERP)
    const need = QC_NEED.concat(inErp.includes("Grade") ? ["Grade"] : []);
    const left = need.filter(k => !had.has(k) && !done.has(k));
    if (!done.size) return { done: 0, inErp, left };
    // final check (only the tests filled now)
    const filled = qcRowsNow().filter(tr => done.has(testOf(tr)));
    const nowVal = tr => inRem.has(testOf(tr)) ? remVal(tr) : inpOf(tr, "TEST_RESULT").value;
    const got = filled.map(tr => `${testOf(tr)} ${nowVal(tr)} ${(tr.querySelector("ion-select") || {}).value}`);
    const bad = filled.filter(tr => { const k = testOf(tr); return !sameVal(nowVal(tr), keptVal.has(k) ? keptVal.get(k) : h.qc.vals[k]) || (tr.querySelector("ion-select") || {}).value !== "P"; });
    fixed.forEach(([c, nm, t]) => { const tr = qcRowsNow().find(x => inpOf(x, "TEST_CODE").value === c); if (!tr || statOf(tr) !== "P" || remVal(tr) !== t) { bad.push(tr); got.push(`${nm} ${tr ? remVal(tr) + " " + statOf(tr) : "line gone"}`); } });
    if (bad.length || field("Batch No.").inp.value.trim() !== h.qc.batch) throw new Error("check before saving failed - " + got.join("; "));
    log(`   ${got.map(g => g.replace(/ P$/, "")).join(", ")} · Pass ✓`, "ok");
    return { done: done.size, inErp, left };
  }
  // Length is always known (the billet line's own), so a QC left without it = the ERP has no such test for this item (3 / 5 Mtr: only C, Mn, P, S, Si). Such a QC is
  // complete as far as the ERP goes: not ticked again by itself (it can still be ticked by hand once the ERP admin has added the tests)
  const qcShort = left => Array.isArray(left) && left.includes("Length");
  // run again for a heat whose QC is already saved: open that QC, fill the tests that are still empty and Update
  async function qcAddRest(h, vr, log) {
    log(`   QC ${vr} is already saved - opening it to add the tests that are still empty`);
    await openVoucherForEdit(vr, backToQcListing, "QC tests added by Moltrix");
    await waitFor(() => qcRowsNow().length, 20000, "the QC's test list");
    await sleep(800);
    if (field("Batch No.").inp.value.trim() !== h.qc.batch) throw new Error(`QC ${vr} is for batch "${field("Batch No.").inp.value}", not ${h.qc.batch}`);
    const r = await qcFill(h, log, true);
    if (!r.done) { await backToQcListing(); return { vr, nothing: true, left: r.left }; }
    if (window.MZF_DRY) { log("   (dry run - not updated)", "h"); return { vr: "DRY RUN", left: r.left }; }
    const v2 = await save(/^Update$/);
    return { vr: /^\(/.test(v2) ? vr : v2, left: r.left };
  }

  /* ================= Production QC: approve (29-Dec-2026, user) =================
     Every UNAPPROVED QC of the ticked heats, one after the other: its row in the list -> ✓ -> the QC opens with Approve / Back -> Approve. Before Approve the open QC must be the
     one asked for (voucher and batch) and every test in it must say Pass; else it is left as it is and told. At the end the list is read again: only what the ERP shows as Approved counts. */
  const QCAP_DONE_KEY = "moltrixErpQcApproved";  // date|heat -> QC numbers the ERP shows as approved
  const qcapBatches = h => [...new Set((h.lines || []).map(l => l.batch).filter(Boolean))];
  async function qcapSearch(p) {
    if (!qlBox("Batch Number")) { const c = qlCard(), ic = c && [...c.querySelectorAll("ion-icon[name=search-outline]")].filter(vis)[0]; if (!ic) throw new Error("the search of the Production QC list was not found"); click(ic.closest("ion-button, button") || ic); await waitFor(() => qlBox("Batch Number"), 8000, "the column search of the list"); }
    const bx = qlBox("Batch Number"); bx.focus(); setIn.call(bx, `%${p}%`); ["input", "change"].forEach(t => bx.dispatchEvent(new Event(t, { bubbles: true }))); keyEv(bx, "Enter");
    const { R } = await qlSettled(x => x.batch.includes(p), `the QC list of batch ${p}`), st = qlCol("Status"); if (st < 0) throw new Error('the Production QC list has no "Status" column');
    const pg = [...(qlCard() || document).querySelectorAll("select")].filter(vis).pop();
    return { R: R.map(x => Object.assign(x, { status: txt(x.tr.children[st]) })), more: R.length > 0 && !!pg && pg.options.length > 1 };
  }
  async function qcapList(date, batches) {
    await backToQcListing(); await listPeriod(date); await qlSettled(() => true, "the Production QC list");
    const want = new Set(batches), out = new Map(), add = R => R.forEach(x => { if (want.has(x.batch)) out.set(x.vr, { vr: x.vr, batch: x.batch, ok: /^approved$/i.test(x.status), status: x.status }); });
    for (const p of [...new Set(batches.map(b => (/^(.*\/)[^\/]+$/.exec(b) || [])[1] || b))]) { const r = await qcapSearch(p); if (!r.more) { add(r.R); continue; }
      for (const b of batches) if (b.startsWith(p)) { const q = await qcapSearch(b); if (q.more) throw new Error(`more QC of ${b} than one page of the list shows`); add(q.R); } }
    return [...out.values()].sort((a, b) => a.vr < b.vr ? -1 : 1);
  }
  async function qcApproveOne(x, date, log) {
    await backToQcListing(); const row = () => (qlRows() || []).find(r => r.vr === x.vr);
    // after an Approve the ERP may show its list from the start again
    if (!row()) { await sleep(1500); if (!row()) await qcapSearch(x.batch); if (!row()) { await listPeriod(date); await qlSettled(() => true, "the Production QC list"); await qcapSearch(x.batch); } }
    const clean = t => t.replace(/^(Failed|Information)\s*/i, "").replace(/Know More.*$/i, "").replace(/\s*OK$/, "").trim();
    let opened = false, already = false;
    for (let t = 0; t < 2 && !opened; t++) {
      const r = await waitFor(row, 20000, `QC ${x.vr} in the list`); click(r.tr.children[1]); await sleep(900);
      const tick = await waitFor(() => { const i = [...(qlCard() || document).querySelectorAll("ion-icon[name^=checkmark]")].filter(vis).pop(); return i && (i.closest("ion-button, button") || i); }, 15000, "the Approve (✓) button above the QC list"); click(tick);
      try { await waitFor(() => { const a = alertBox(); if (a) { if (/already\s+approved/i.test(a.text)) { already = true; return true; } throw new Error("ERP said: " + clean(a.text).slice(0, 200)); } return btn(/^Approve$/); }, 20000, `QC ${x.vr} to open for Approve`); opened = true; }
      catch (e) { if (t || /^ERP said/.test(e.message)) throw e; await backToQcListing(); }
    }
    if (already) { const a = alertBox(); if (a) await closeAlert(a); await backToQcListing(); return "already"; }
    const boxOf = id => [...document.querySelectorAll("#" + id)].filter(vis).map(e => String(e.value || (e.querySelector("input") || {}).value || "").trim()).pop() || "";
    // never approve another QC
    await waitFor(() => boxOf("VRNO") === x.vr, 15000, `QC ${x.vr} to show in the open form`);
    await waitFor(() => qcRowsNow().length, 20000, "the QC's test list"); await sleep(700);
    const b = field("Batch No.").inp.value.trim(); if (b !== x.batch) throw new Error(`QC ${x.vr} shows batch "${b}", the list said ${x.batch}`);
    const T = qcRowsNow(), notP = T.filter(tr => (tr.querySelector("ion-select") || {}).value !== "P").map(tr => ((inpOf(tr, "TEST_NAME") || {}).value || inpOf(tr, "TEST_CODE").value).trim());
    if (notP.length) { await backToQcListing(); throw Object.assign(new Error(`${notP.join(", ")}: status is not Pass - look at this QC in the ERP yourself`), { skip: true }); }
    if (window.MZF_DRY) { await backToQcListing(); return "dry"; }
    await doAction(/^Approve$/, "Approve");
    const a = await waitFor(() => alertBox() || (onQcListing() ? { none: true } : null), 60000, "the ERP to answer Approve");
    if (!a.none) { const t = clean(a.text); await closeAlert(a); if (!/approv/i.test(t) || /\bnot\b|fail|error|rights|cannot|can't|unable/i.test(t)) throw new Error("ERP said: " + t.slice(0, 200)); }
    await backToQcListing(); return "ok";
  }
  async function startQcApprove() {
    const trialBox = panel().querySelector("#mzfTrial"), trial = !!(trialBox && trialBox.checked), dry0 = window.MZF_DRY, date = data.date;
    const H = [...panel().querySelectorAll("#mzfBody input[type=checkbox][data-i]")].filter(c => c.checked).map(c => data.heats[+c.dataset.i]); if (!H.length) { log("No heat selected.", "err"); return; }
    if (trial) window.MZF_DRY = true; keepAwake(true); MZF.busy = true; STOP = false; const t0 = Date.now(); let okN = 0, total = 0;
    log(`Starting Approve QC: ${H.length} heat(s) of ${date}${trial ? " (trial: the first one is only opened, not approved)" : ""}`, "h");
    try {
      const B = [...new Set([].concat(...H.map(qcapBatches)))]; if (!B.length) throw new Error("no batch number in the data");
      const L = await qcapList(date, B), todo = L.filter(x => !x.ok); total = L.length; okN = L.length - todo.length;
      log(`In the ERP: ${L.length} QC - ${okN} approved, ${todo.length} to approve`, "h");
      H.forEach(h => { const b = qcapBatches(h), n = L.filter(x => b.includes(x.batch)).length, m = (h.lines || []).length; if (n < m) log(`   Heat ${h.heat}: ${m} billet line(s) in the logsheet, only ${n} QC in the ERP - make the rest with QC first`, "err"); });
      let last = "";
      for (const x of trial ? todo.slice(0, 1) : todo) {
        try { const r = await qcApproveOne(x, date, log); last = "";
          if (r === "dry") log(`   ${x.vr} (${x.batch}) opened, voucher, batch and all tests are right - trial, not approved`, "ok"); else log(`   ${r === "already" ? `${x.vr} (${x.batch}) was approved already` : `approved ${x.vr} (${x.batch})`} ✓`, "ok"); }
        catch (e) { if (e.message === "Stopped by user") throw e; log(`   ✗ ${x.vr} (${x.batch}): ${e.message}${e.skip ? "" : whereOf(e)} - NOT approved`, "err"); if (e.skip) continue;
          if (/right/i.test(e.message) || e.message.replace(x.vr, "") === last) { log("   Stopped - the others would fail the same way; send me a screenshot of this.", "err"); break; } last = e.message.replace(x.vr, ""); try { const a = alertBox(); if (a) await closeAlert(a); await backToQcListing(); } catch (e2) {} }
      }
      const E = trial || !todo.length ? L : await qcapList(date, B); okN = E.filter(x => x.ok).length; total = E.length;
      if (!trial && todo.length) { const left = E.filter(x => !x.ok); if (left.length) log(`   the ERP still shows as unapproved: ${left.map(x => `${x.vr} (${x.batch})`).join(", ")}`, "err"); }
      H.forEach(h => { const b = qcapBatches(h), q = E.filter(x => b.includes(x.batch)); if (!q.length || q.length < (h.lines || []).length || !q.every(x => x.ok)) return; const v = q.map(x => x.vr).join(", "); remember(`${date}|${h.heat}`, v, QCAP_DONE_KEY); mzfEvent("qcapprove", date, h.heat, v);
        try { if (appWin) appWin.postMessage({ type: "moltrix-erp-done", mode: "qcapprove", date, heat: h.heat, vr: v, missing: [] }, APP_ORIGIN); } catch (e) {} });
    } catch (e) { log(`✗ ${e.message}${whereOf(e)}`, "err"); }
    log(`Finished: ${okN} of ${total} QC are approved in the ERP (${Math.round((Date.now() - t0) / 1000)} s).`, "h");
    window.MZF_DRY = dry0; keepAwake(false); MZF.busy = false; STOP = false; renderData();
  }

  /* ================= Indent (Purchase Requisition [IP:INDI]) / Requisition - Store Issue [NI:REQI] ================= */
  const IRQ_DONE_KEY = "moltrixErpIrqDone";   // list id -> voucher no
  const IRQ = {
    indent: { re: /\[IP:INDI\]/, listing: /^Purchase Requisition Listing \[IP:INDI\]/i, tab: "Purchase Requisition Listing", name: "Indent (Purchase Requisition)",
      open: "Quick Search → requ → Purchase Requisition Entry", qty: "AQTYINDENT", qtyUm: "QTYINDENT" },
    req: { re: /\[NI:REQI\]/, listing: /^Requisition - Store Issue \[NI:REQI\]/i, tab: "Requisition - Store Issue - Listing", name: "Requisition - Store Issue",
      open: "Quick Search → store issue → Store Issue Requisition", qty: "APARTYQTY", qtyUm: "PARTYQTY" }
  };
  const irqCfg = m => IRQ[m];
  // these screens jump to the next field (and open its lookup) on a Tab key, so type without one
  async function typePlain(inp, v, wait = 500) {
    inp.focus(); (inp.tagName === "TEXTAREA" ? setTa : setIn).call(inp, String(v));
    inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
    inp.dispatchEvent(new FocusEvent("blur")); inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); inp.blur();
    await sleep(wait);
  }
  const onIrqListing = m => irqCfg(m).listing.test(screenTitle()) && !formOpen() && !lov() && !irqModalOpen();
  const irqModalOpen = () => vis(inpOf(document, "ITEM_NAME")) && !!inpOf(document, inpOf(document, "AQTYINDENT") ? "AQTYINDENT" : "APARTYQTY");
  const val = id => ((inpOf(document, id) || {}).value || "").trim();
  const byTitle = (t, tag = "input,textarea") => [...document.querySelectorAll(tag)].filter(vis).filter(e => e.title === t).pop();
  async function backToIrqListing(m) {
    const c = irqCfg(m);
    for (let i = 0; i < 4 && !onIrqListing(m); i++) {
      const a = alertBox(); if (a) await closeAlert(a); if (lov()) await closeLov();
      if (irqModalOpen()) { const cr = btn(/^Cancel Record$/); if (cr) { click(cr); await sleep(1500); continue; } }
      const b = btn(/^Back$/);
      if (!b && formOpen() && !irqModalOpen()) { try { await doAction(/^Back$/, "Back"); } catch (e) {} await sleep(2500); continue; }
      if (c.listing.test(screenTitle()) && !formOpen() && !irqModalOpen()) { await sleep(1500); continue; }
      if (b && c.re.test(screenTitle())) click(b);
      else { const t = [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && txt(e) === c.tab && e.getBoundingClientRect().top < 80); if (t) click(t); else if (b) click(b); }
      await sleep(2500);
    }
    try { await waitFor(() => onIrqListing(m), 15000, c.tab); }
    catch (e) {
      if (e.message === "Stopped by user") throw e;
      if (await quickOpen(m === "indent" ? "indent" : "req", () => onIrqListing(m))) return;
      throw new Error(`the ERP is not on the ${c.tab} screen (it shows "${screenTitle() || "(no screen title found)"}"). Open it (${c.open}), wait for the list, then press Start again. [seen: ${seen()}]`);
    }
  }
  // search icon next to an input inside the item form
  function iconOf(id) { let w = inpOf(document, id); for (let k = 0; k < 5 && w && !w.querySelector("ion-icon[name=search]"); k++) w = w.parentElement; return w && w.querySelector("ion-icon[name=search]"); }
  async function itemLov(id, col, value) {
    for (let t = 0; t < 2; t++) {
      const ic = iconOf(id); if (!ic) throw new Error(`lookup for ${id} not found`); if (lov()) await closeLov(); click(ic);
      try { await pickLov(col, value); return; }
      catch (e) { if (t || !/Timed out waiting for lookup rows/.test(e.message)) throw e; await closeLov(); await sleep(2000); }
    }
  }
  // ng-select dropdowns (Stock Type, Priority): the ERP reacts only when the field loses focus
  // a list field on the item form, whatever it is here: ng-select (PC), ion-select / <select> (phone browsers)
  async function itemSel(label, re) {
    const l = [...document.querySelectorAll("p, ion-label, label, span, div")].filter(e => vis(e) && e.children.length === 0 && txt(e).replace(/\*$/, "").trim() === label && !e.closest("#mzfPanel")).pop();
    if (!l) throw new Error(`Field "${label}" not found`);
    let z = l; for (let k = 0; k < 6 && z && !z.querySelector("ng-select, ion-select, select"); k++) z = z.parentElement;
    const ns = z && z.querySelector("ng-select, ion-select, select"); if (!ns) throw new Error(`"${label}" list not found`);
    const tag = ns.tagName.toLowerCase();
    if (tag === "ng-select") {
      const cur = () => txt(ns.querySelector(".ng-value") || { innerText: "" });
      if (!re.test(cur())) {
        const inp = ns.querySelector("input");
        let opts = [];
        for (let t = 0; t < 4 && !opts.some(x => re.test(txt(x))); t++) {   // the list can open empty and fill a moment later - open it again
          if (inp) inp.focus();
          if (!document.querySelector("ng-dropdown-panel")) (t % 2 ? (ns.querySelector(".ng-arrow-wrapper") || ns.querySelector(".ng-select-container")) : ns.querySelector(".ng-select-container")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
          for (let w = 0; w < 8 && !opts.some(x => re.test(txt(x))); w++) { await sleep(300); opts = [...document.querySelectorAll("ng-dropdown-panel .ng-option")]; }
          if (!opts.some(x => re.test(txt(x)))) { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await sleep(500); }
        }
        const o = opts.find(x => re.test(txt(x)));
        if (!o) throw new Error(`"${label}" has no option ${re} (it has ${opts.map(txt).join(", ") || "none"})`);
        ["mousedown", "mouseup", "click"].forEach(t => o.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); await sleep(800);
      }
      if (!re.test(cur())) throw new Error(`"${label}" shows "${cur()}"`);
      return;
    }
    const opts = tag === "select" ? [...ns.options].map(o => ({ v: o.value, t: o.text.trim() })) : [...ns.querySelectorAll("ion-select-option")].map(o => ({ v: o.value != null ? o.value : o.getAttribute("value"), t: txt(o) }));
    const curT = () => { const o = opts.find(x => String(x.v) === String(ns.value)); return o ? o.t : String(ns.value || ""); };
    if (!re.test(curT())) {
      const o = opts.find(x => re.test(x.t)) || opts.find(x => re.test(String(x.v)));
      if (!o) throw new Error(`"${label}" has no option ${re} (has ${opts.map(x => x.t).join(", ") || "none"})`);
      ns.value = o.v;
      if (tag === "select") ns.dispatchEvent(new Event("change", { bubbles: true }));
      else ns.dispatchEvent(new CustomEvent("ionChange", { detail: { value: o.v }, bubbles: true }));
      await sleep(800);
    }
    if (!re.test(curT())) throw new Error(`"${label}" shows "${curT()}"`);
  }
  async function ngPick(label, re) {
    const lab = [...document.querySelectorAll("p.input-group-label, ion-label.input-group-label")].filter(e => vis(e) && txt(e).replace(/\*$/, "") === label).pop();
    if (!lab) throw new Error(`Field "${label}" not found`);
    let w = lab; for (let k = 0; k < 5 && w && !w.querySelector("ng-select"); k++) w = w.parentElement;
    const ns = w && w.querySelector("ng-select"); if (!ns) throw new Error(`"${label}" list not found`);
    const inp = ns.querySelector("input"), cur = () => txt(ns.querySelector(".ng-value") || { innerText: "" });
    if (!re.test(cur())) {
      inp.focus(); ns.querySelector(".ng-select-container").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); await sleep(500);
      const opts = [...document.querySelectorAll("ng-dropdown-panel .ng-option")], o = opts.find(x => re.test(txt(x)));
      if (!o) throw new Error(`"${label}" has no option ${re} (it has ${opts.map(txt).join(", ")})`);
      ["mousedown", "mouseup", "click"].forEach(t => o.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); await sleep(300);
    }
    inp.dispatchEvent(new FocusEvent("blur")); inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); await sleep(1200);
    if (!re.test(cur())) throw new Error(`${label} shows "${cur()}"`);
  }
  // Stock Type / Priority set inside the item form don't reliably take (the field is often locked), so set the
  // voucher's Default Details once - Stock Type R, cost (+ Priority, Required Date for an indent; godown, Ref / Batch
  // N.D. for a requisition) - and every item gets them when its item (and division) is chosen
  async function irqDefaults(m, d) {
    IRQ_NODEF = false;
    // on the phone layout the item form's buttons (Add Record, Ok, Default Details …) sit at its very bottom and come a bit later
    await toFormBottom();   // the phone layout may only build the bottom buttons once they are scrolled to
    const b = await waitFor(() => btn(/^Default Details$/) || anyAct(/^Default Details$/), 12000, "the Default Details button").catch(() => null);
    if (b) await pressAct(b);
    else { log(`   Default Details not seen (v${VERSION}, ${document.querySelectorAll("*").length} elements, text on page: ${/Default\s*Details/i.test(document.body.innerText) ? "yes" : "no"}) - buttons on screen: ${[...document.querySelectorAll("ion-button, button")].filter(vis).filter(x => !x.closest("#mzfPanel")).map(txt).filter(Boolean).slice(0, 20).join(" | ")}`, "h"); await doAction(/^Default Details$/, "Default Details"); }
    const cost = await waitFor(() => { const i = inpOf(document, "DEFAULT_COST_NAME"); return vis(i) && i; }, 10000, "Default Details");
    await sleep(500);
    // the Default Details box: the first parent of its cost field that has a dropdown and an Ok button. Its dropdowns are
    // ng-select on the PC; in the phone app they can be ion-select or a plain <select> - all three are handled
    const SEL = "ng-select, ion-select, select";
    let box = cost; for (let k = 0; k < 16 && box && !(box.querySelector(SEL) && ([...box.querySelectorAll("ion-button,button")].some(x => /^Ok$/i.test(txt(x))) || anyAct(/^Ok$/i, box))); k++) box = box.parentElement;
    if (!box) box = document.body;
    async function ng(label, re) {
      const lab = [...box.querySelectorAll("p, ion-label, label, span, div")].filter(e => vis(e) && e.children.length === 0 && txt(e).replace(/\*$/, "").trim() === label)[0];
      let q = lab; for (let k = 0; k < 6 && q && !q.querySelector(SEL); k++) q = q.parentElement;
      const ns = q && q.querySelector(SEL); if (!ns) throw new Error(`Default Details: ${label} not found`);
      const tag = ns.tagName.toLowerCase();
      if (tag === "ng-select") {
        const cur = () => txt(ns.querySelector(".ng-value") || { innerText: "" });
        if (!re.test(cur())) {
          ns.querySelector("input").focus(); ns.querySelector(".ng-select-container").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); await sleep(500);
          const o = [...document.querySelectorAll("ng-dropdown-panel .ng-option")].find(x => re.test(txt(x))); if (!o) throw new Error(`Default Details: ${label} has no option ${re}`);
          o.click(); await sleep(600);
        }
        if (!re.test(cur())) throw new Error(`Default Details: ${label} shows "${cur()}"`);
        return;
      }
      const opts = tag === "select" ? [...ns.options].map(o => ({ v: o.value, t: o.text.trim() })) : [...ns.querySelectorAll("ion-select-option")].map(o => ({ v: o.value != null ? o.value : o.getAttribute("value"), t: txt(o) }));
      const curT = () => { const o = opts.find(x => String(x.v) === String(ns.value)); return o ? o.t : String(ns.value || ""); };
      if (!re.test(curT())) {
        const o = opts.find(x => re.test(x.t)) || opts.find(x => re.test(String(x.v)));
        if (!o) throw new Error(`Default Details: ${label} has no option ${re} (has ${opts.map(x => x.t).join(", ") || "none"})`);
        ns.value = o.v;
        if (tag === "select") ns.dispatchEvent(new Event("change", { bubbles: true }));
        else ns.dispatchEvent(new CustomEvent("ionChange", { detail: { value: o.v }, bubbles: true }));
        await sleep(600);
      }
      if (!re.test(curT())) throw new Error(`Default Details: ${label} shows "${curT()}"`);
    }
    await ng("Stock Type", /^R\b/);
    if (m === "indent") await ng("Priority", new RegExp("^" + (d.opts.priority || "Medium") + "$", "i"));
    await itemLov("DEFAULT_COST_NAME", "Cost Code", d.opts.cost || "LAB01"); await sleep(500);
    const want = [["DEFAULT_COST_CODE", d.opts.cost || "LAB01"]];
    if (m === "req") {
      await itemLov("DEFAULT_GODOWN_NAME", "Godown Name", d.opts.godown || "CENTRAL STORE"); await sleep(500);
      await typePlain(inpOf(document, "DEFAULT_REF_SLNO"), "N.D.", 400);
      await typePlain(inpOf(document, "DEFAULT_BATCHNO"), "N.D.", 400);
      want.push(["DEFAULT_GODOWN_CODE", "STORE"], ["DEFAULT_REF_SLNO", "N.D."], ["DEFAULT_BATCHNO", "N.D."]);
    } else {
      const rd = [...box.querySelectorAll("input")].filter(vis).find(e => /Required Date/i.test(e.title || ""));
      if (!rd) throw new Error("Default Details: Required Date not found");
      await setErpDate(rd, d.opts.reqDate, "Default Details");
    }
    const bad = want.filter(([k, v]) => val(k) !== v);
    if (bad.length) throw new Error("Default Details: " + bad.map(([k]) => `${k.replace("DEFAULT_", "")} shows "${val(k)}"`).join(", "));
    let q = cost, ok = null; while (q && !ok) { q = q.parentElement; ok = q && ([...q.querySelectorAll("ion-button,button")].filter(vis).find(x => /^Ok$/i.test(txt(x))) || (q !== document.body && anyAct(/^Ok$/i, q))); }
    if (!ok) throw new Error("Default Details: Ok button not found");
    await pressAct(ok);
    // In the phone app the ERP's own Ok code fails here: "TypeError … (reading 'G_YRBEGDATE')" and the box stays open
    // (by hand in Chrome it works). Then: close the message, Cancel the box and fill the item form itself (Division SM
    // brings the defaults; Required Date is typed on the item).
    try { await waitFor(() => !vis(inpOf(document, "DEFAULT_COST_NAME")), 8000, "Default Details to close"); }
    catch (e) {
      const a = alertBox();
      if (!a || !/TypeError|Cannot read propert|G_YRBEG/i.test(a.text)) throw e;
      log(`   The ERP's own error on Default Details Ok (${a.text.replace(/^\s*Information\s*/i, "").replace(/\s*OK\s*$/, "").slice(0, 90)}) - closing the box and filling the item form directly`, "h");
      await closeAlert(a); await sleep(600);
      let q2 = cost, cancel = null; while (q2 && !cancel) { q2 = q2.parentElement; cancel = q2 && [...q2.querySelectorAll("ion-button,button")].filter(vis).find(x => /^Cancel$/i.test(txt(x))); }
      if (cancel) click(cancel);
      await waitFor(() => !vis(inpOf(document, "DEFAULT_COST_NAME")), 6000, "Default Details to close after Cancel");
      IRQ_NODEF = true;
    }
    await sleep(600);
  }
  let IRQ_NODEF = false;   // Default Details couldn't be used - the item form gets everything itself
  // "Show Stock" fills the item form's stock table; read the Division row
  async function irqStock() {
    const b = btn(/^Show Stock$/);
    if (b) { b.click(); await waitFor(() => val("DIV_STOCK") !== "" || val("DIV_BAL_INDENT") !== "", 6000, "stock").catch(() => {}); await sleep(400); }
    const f = (k, n) => { const v = val(k); return `${n} ${v === "" ? "not shown" : v}`; };
    return [f("DIV_STOCK", "available"), f("DIV_BAL_INDENT", "indent balance"), f("DIV_PUR_STOCK", "in purchase"), f("DIV_DEPT_STOCK", "dept stock")].join(" · ");
  }
  // on the phone layout the item form's bottom buttons are not <button>s: the smallest thing on the page with that text
  function anyAct(re, root = document) {
    return [...root.querySelectorAll("*")].filter(e => vis(e) && !e.closest("#mzfPanel") && re.test(txt(e)) && (e.innerText || "").length < 40)
      .sort((x, y) => x.querySelectorAll("*").length - y.querySelectorAll("*").length)[0] || null;
  }
  function itemFormBox() { let w = inpOf(document, "ITEM_NAME"); for (let k = 0; k < 14 && w && w.parentElement && !/Default\s*Details/i.test(w.innerText || ""); k++) w = w.parentElement; return w || document; }
  async function toFormBottom() {
    const i = inpOf(document, "ITEM_NAME"), ic = i && i.closest("ion-content");
    try { if (ic && ic.scrollToBottom) await ic.scrollToBottom(0); } catch (e) {}
    let w = i; for (let k = 0; k < 20 && w; k++, w = w.parentElement) if (w.scrollHeight > w.clientHeight + 20) w.scrollTop = w.scrollHeight;
    await sleep(800);
  }
  async function pressAct(e) {
    e.scrollIntoView({ block: "center" }); await sleep(300);
    const t = e.closest("ion-button, button, a, [role=button], ion-item, ion-col") || e;
    click(t);
    await sleep(300);
  }
  function modalOk() { let w = inpOf(document, "ITEM_NAME"); while (w) { w = w.parentElement; const b = w && [...w.querySelectorAll("ion-button,button")].filter(vis).find(x => /^OK$/i.test(txt(x))); if (b) return b; } return null; }
  const irqGridRows = () => { const t = grid("Item Details").querySelector("table"); const H = [...t.querySelectorAll("thead th")].map(th => txt(th)).filter(Boolean);
    return [...t.querySelectorAll("tbody tr")].map(r => { const c = [...r.children].map(td => txt(td)); const o = {}; H.forEach((h, i) => o[h] = c[i] || ""); return o; }).filter(o => (o["Item Code"] || "").trim()); };
  const numOf = s => +String(s || "").replace(/,/g, "");
  async function irqAddItem(m, it, d, log) {
    const c = irqCfg(m), before = irqGridRows().length;
    const fr = grid("Item Details"), add = [...fr.querySelectorAll("ion-icon[name=add-circle-outline]")].find(vis);
    if (!add) throw new Error("the + (add item) button was not found");
    (add.closest("ion-button,button") || add).click();
    await waitFor(() => irqModalOpen() && !val("ITEM_CODE"), 15000, "item form");
    await sleep(600);
    // Indent: Default Details is not opened at all - its Ok fails inside the ERP ("G_YRBEGDATE") when filled by Moltrix,
    // and the voucher then gives "Problem in Approval" on Save. The ERP itself puts Stock Type, Priority, Division and
    // Cost on the item; Moltrix sets Cost (if needed) and the Required Date on the item.
    if (m === "indent") { if (!d._defaultsSet) { IRQ_NODEF = true; d._defaultsSet = true; log("   (Default Details not used - item filled directly)", "h"); } }
    else if (!d._defaultsSet) { await irqDefaults(m, d); d._defaultsSet = true; }
    await itemLov("ITEM_NAME", "Item Code", it.code); await sleep(1500);
    if (val("ITEM_CODE").toUpperCase() !== it.code.toUpperCase()) throw new Error(`item shows "${val("ITEM_CODE")}" instead of ${it.code}`);
    const erpName = val("ITEM_NAME");
    const ngVal = label => {   // ng-select on the PC; ion-select / <select> in the phone app
      const l = [...document.querySelectorAll("p.input-group-label, ion-label.input-group-label, p, ion-label, label")].filter(e => vis(e) && e.children.length === 0 && txt(e).replace(/\*$/, "").trim() === label && !e.closest("#mzfPanel")).pop();
      let z = l; for (let k = 0; k < 6 && z && !z.querySelector("ng-select, ion-select, select"); k++) z = z.parentElement;
      const n = z && z.querySelector("ng-select, ion-select, select"); if (!n) return "";
      if (n.tagName === "NG-SELECT") return txt(n.querySelector(".ng-value") || { innerText: "" });
      const opts = n.tagName === "SELECT" ? [...n.options].map(o => ({ v: o.value, t: o.text.trim() })) : [...n.querySelectorAll("ion-select-option")].map(o => ({ v: o.value != null ? o.value : o.getAttribute("value"), t: txt(o) }));
      const o = opts.find(x => String(x.v) === String(n.value)); return o ? o.t : String(n.value || "");
    };
    if (m === "indent") {   // defaults come in once the Division is chosen (the first item gets it by itself)
      await sleep(800);
      // as done by hand on the PC (14-Nov, IR26-000028 saved): Stock Type R from its list - the ERP then puts Division SM
      if (IRQ_NODEF && !/^R\b/.test(ngVal("Stock Type"))) {
        try { await itemSel("Stock Type", /^R\b/); await waitFor(() => val("DIV_NAME"), 5000, "Division after Stock Type").catch(() => {}); }
        catch (e) { log(`   Stock Type: ${e.message}`, "h"); }
      }
      if (!val("DIV_NAME") || !/^R\b/.test(ngVal("Stock Type"))) { await itemLov("DIV_NAME", "Division Code", "SM"); await sleep(2000); }
      await waitFor(() => val("COST_CODE") && /^R\b/.test(ngVal("Stock Type")), 6000, "default details on the item").catch(() => {});
      const bad = [];
      if (!/^R\b/.test(ngVal("Stock Type"))) bad.push(`Stock Type shows "${ngVal("Stock Type")}"`);
      if (!new RegExp("^" + (d.opts.priority || "Medium") + "$", "i").test(ngVal("Priority"))) bad.push(`Priority shows "${ngVal("Priority")}"`);
      if (IRQ_NODEF) {   // no Default Details: Priority, Cost and Required Date on the item itself
        if (val("COST_CODE") !== (d.opts.cost || "LAB01")) { await itemLov("COST_NAME", "Cost Code", d.opts.cost || "LAB01"); await sleep(800); }
        const prRe = new RegExp("^" + (d.opts.priority || "Medium") + "$", "i");
        if (!prRe.test(ngVal("Priority"))) { try { await itemSel("Priority", prRe); } catch (e) { log(`   Priority: ${e.message}`, "h"); } }   // the PC item form leaves it empty
        const rdI = [...document.querySelectorAll("input")].filter(vis).find(e => /Required Date/i.test(e.title || "") && !e.closest("#mzfPanel"));
        if (rdI && dmyOf(rdI.value) !== d.opts.reqDate) await setErpDate(rdI, d.opts.reqDate, "Item");
        const a = alertBox(); if (a && /TypeError|G_YRBEG/i.test(a.text)) throw new Error("The ERP's own error on the item's Required Date too: " + a.text.slice(0, 90));
        bad.length = 0;
        if (!/^R\b/.test(ngVal("Stock Type"))) bad.push(`Stock Type shows "${ngVal("Stock Type")}"`);
        if (!new RegExp("^" + (d.opts.priority || "Medium") + "$", "i").test(ngVal("Priority"))) bad.push(`Priority shows "${ngVal("Priority")}"`);
        if (val("COST_CODE") !== (d.opts.cost || "LAB01")) bad.push(`Cost/Project shows "${val("COST_CODE")}"`);
        if (rdI && !dateOk(rdI, d.opts.reqDate)) bad.push(`Required Date shows "${rdI.value}"`);
      }
      if (bad.length) throw new Error(bad.join(", "));
    } else {   // godown, cost, stock type, batch, ref come from Default Details
      await waitFor(() => val("GODOWN_CODE") && val("COST_CODE") && val("BATCHNO") && val("REF_SLNO"), 8000, "default details on the item").catch(() => {});
      const bad = [["GODOWN_CODE", "STORE"], ["COST_CODE", d.opts.cost || "LAB01"], ["BATCHNO", "N.D."], ["REF_SLNO", "N.D."]].filter(([k, v]) => val(k) !== v);
      if (bad.length) throw new Error(bad.map(([k]) => `${k} shows "${val(k)}"`).join(", "));
      await itemLov("AUM", "Tranum", val("AUM") || val("UM")); await sleep(2000);   // gives C/F and the rate
    }
    if (val("COST_CODE") !== (d.opts.cost || "LAB01")) throw new Error(`Cost/Project shows "${val("COST_CODE")}"`);
    if (!val("DIV_NAME")) throw new Error("Division is empty");
    if (!val("AUMTOUM")) { const um = val("AUM") || val("UM"); if (um) { await itemLov("AUM", "Tranum", um); await sleep(800); } }
    const cf = +val("AUMTOUM"); if (!cf) throw new Error("C/F (Tran UM) is empty");
    // the ERP sometimes opens the Cost/Project lookup by itself; until it is answered nothing else is worked out
    const settle = async () => { await sleep(300); const L = lov(); if (!L) return;
      if (/Cost\/Project/i.test(txt(L).slice(0, 40))) { await pickLov("Cost Code", d.opts.cost || "LAB01"); await sleep(800); } else await closeLov(); };
    await settle();
    // stock of this item in the division (what the ERP's "Item Stock Validation" rule looks at) - only shown, Moltrix doesn't decide
    const stock = await irqStock(); await settle();
    it._bal = numOf(val("DIV_BAL_INDENT")) || 0;   // an Indent already pending for this item
    // the first typing right after a lookup is sometimes not taken (Quantity UM stays empty) - type again
    const q = inpOf(document, c.qty);
    const cfIn = inpOf(document, "AUMTOUM");
    for (let t = 0; t < 4 && !near(val(c.qtyUm), it.qty * cf, 0.0005); t++) {
      await settle();
      if (t % 2 === 1 && cfIn && !cfIn.readOnly) await typePlain(cfIn, cfIn.value, 700);   // retyping C/F makes the ERP work out Quantity UM
      else { if (t) { await typePlain(q, "", 400); await sleep(400); } await typePlain(q, it.qty, 700); await answerOptions(); }
      await waitFor(() => near(val(c.qtyUm), it.qty * cf, 0.0005) || lov(), 3000, "Quantity UM").catch(() => {});
    }
    await settle();
    if (!near(q.value, it.qty, 0.0005)) throw new Error(`Quantity shows "${q.value}" instead of ${it.qty}`);
    if (!near(val(c.qtyUm), it.qty * cf, 0.0005)) throw new Error(`Quantity UM shows "${val(c.qtyUm)}" (expected ${r3(it.qty * cf)})`);
    let rateNote = "";
    if (m === "indent") {
      // rate = the ERP's own FC Rate; only when the ERP gives none, the rate from Moltrix (typed / last indent)
      await waitFor(() => numOf(val("FC_RATE")) > 0, 4000, "FC Rate").catch(() => {});
      const erpRate = numOf(val("FC_RATE"));
      if (erpRate > 0) { it._rate = erpRate; rateNote = ` @ ${erpRate} (ERP rate)`; }
      else {
        if (!(+it.rate > 0)) throw new Error("the ERP gives no rate for this item and Moltrix has none - type the rate in Moltrix and send again");
        await typePlain(inpOf(document, "FC_RATE"), it.rate, 600);
        if (!near(numOf(val("FC_RATE")), it.rate, 0.0001)) throw new Error(`FC Rate shows "${val("FC_RATE")}" instead of ${it.rate}`);
        it._rate = +it.rate; rateNote = ` @ ${it.rate} (ERP had no rate - rate from Moltrix)`;
      }
      const rd = byTitle("Required Date", "input"); if (!rd) throw new Error("Required Date not found");
      if (dmyOf(rd.value) !== d.opts.reqDate) await setErpDate(rd, d.opts.reqDate, "Item");
      const pu = byTitle("Purpose", "textarea"); if (!pu) throw new Error("Purpose not found");
      await typeTextLikeHand(pu, d.opts.purpose); if (pu.value !== d.opts.purpose) throw new Error("Purpose did not take the text");
    } else {
      const rm = byTitle("Remark", "textarea"); if (!rm) throw new Error("Remark not found");
      await typeTextLikeHand(rm, d.opts.remark); if (rm.value !== d.opts.remark) throw new Error("Remark did not take the text");
      rateNote = val("PROVRATE") ? ` (prov. rate ${val("PROVRATE")})` : "";
    }
    await settle();
    if (!near(val(c.qtyUm), it.qty * cf, 0.0005)) throw new Error(`Quantity UM changed to "${val(c.qtyUm)}"`);
    await toFormBottom();
    const ok = modalOk() || anyAct(/^Ok$/i, itemFormBox()); if (ok) await pressAct(ok); else await doAction(/^Ok$/i, "Ok (item form)");
    await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); return !irqModalOpen() && irqGridRows().length > before; }, 15000, "item to go into the list");
    await sleep(500);
    log(`   ${it.code} ${erpName} · ${it.qty} ${val("UM") || it.um || ""}${rateNote} ✓`, "ok");
    log(`      stock: ${stock}`, /available [1-9]|available 0\.\d*[1-9]/.test(stock) ? "h" : "");
  }
  async function newIrq(d, log) {
    const m = d.mode, c = irqCfg(m);
    d._defaultsSet = false;
    await backToIrqListing(m);
    await newWithSeries(m === "indent" ? (d.opts.series || "IR") : "3O", () => backToIrqListing(m));
    await waitFor(() => { try { return field("Department"); } catch (e) { return null; } }, 20000, "new " + c.name); await sleep(1000);
    if (m === "req") await headerLov("Transaction Type", "Tran-Type", "IM", "MATERIAL ISSUES");
    await headerLov("Department", "Department Code", "QAD03", "QAD-SMS");
    if (m === "indent" && !/INDIAN RUPEES/i.test(val("CURRENCY_NAME"))) throw new Error(`Currency shows "${val("CURRENCY_NAME")}"`);
    for (const it of d.items) { chk(); await irqAddItem(m, it, d, log); }
    // final check: every line once, right qty (and rate / date for an indent)
    const rows = irqGridRows(), bad = [];
    if (rows.length !== d.items.length) bad.push(`${rows.length} line(s) in the ERP, ${d.items.length} sent`);
    d.items.forEach(it => {
      const r = rows.filter(x => (x["Item Code"] || "").toUpperCase() === it.code.toUpperCase());
      if (r.length !== 1) { bad.push(`${it.code}: ${r.length} line(s)`); return; }
      const q = numOf(r[0][m === "indent" ? "Quantity" : "Quantity (AUM)"]);
      if (!near(q, it.qty, 0.0005)) bad.push(`${it.code}: qty ${q}`);
      if (m === "indent" && !near(numOf(r[0]["FC Rate"]), it._rate, 0.0001)) bad.push(`${it.code}: rate ${r[0]["FC Rate"]} (expected ${it._rate})`);
      if (m === "indent" && dmyOf(r[0]["Required Date"]) !== d.opts.reqDate) bad.push(`${it.code}: date ${r[0]["Required Date"]}`);
      if (m === "indent" && "Purpose" in r[0] && (r[0]["Purpose"] || "").trim() !== d.opts.purpose) bad.push(`${it.code}: purpose "${r[0]["Purpose"]}" in the list (sent "${d.opts.purpose}")`);   // shown in the box but not taken by the ERP
    });
    if (bad.length) throw new Error("check before saving failed - " + bad.join("; "));
    log(`   all ${rows.length} line(s) re-checked ✓`, "ok");
    if (m === "indent") rows.forEach(r => log(`   list: ${Object.entries(r).filter(([k, v]) => k && String(v).trim()).map(([k, v]) => `${k}=${String(v).trim().slice(0, 30)}`).join(" · ").slice(0, 600)}`, "h"));   // what the ERP holds - to compare with a hand entry
    if (window.MZF_DRY) { log("   (dry run - not saved; press Back in the ERP to throw it away)", "h"); return "DRY RUN"; }
    try { return await save(/^Save$/); }
    catch (e) {
      // 14-Nov: the ERP refuses an item whose earlier Indent is still pending - as "Item Stock Validation … STOP" or as
      // "Problem in Approval of Indent/PR voucher"
      const pend = m === "indent" ? d.items.filter(it => it._bal > 0) : [];
      if (pend.length && /Stock Validation|Problem in Approval/i.test(e.message))
        e.message += ` - already in a pending Indent: ${pend.map(it => `${it.code} (indent balance ${it._bal})`).join(", ")}. Such an item may not go in until the first Indent is approved / cancelled - remove it from the list and send again.`;
      throw e;
    }
  }

  /* ================= Material to Material Transfer [QM:M2M] - billets SMS2 -> BLRM ================= */
  // one voucher per heat and length (the ERP takes one Received line when there are several Issued lines), series BL
  // (Billet Tranfer from SMS to RM), Tran-Type STOCK MATERIAL (MS), voucher date = heat date. Order, as done by hand: both
  // lines without quantity -> Save (refused) -> Division Code SM -> RM on the received line -> quantities -> check -> Save.
  // Issued: F03.. item, godown SMS2 (stock row of the heat's Ref No if the ERP has one, else the N.D. row), Dept QAD03,
  //         Cost INDF1, qty in MT (Tran UM MT, C/F 1). Received: R06.. item (same billet), godown BLRM, Division RM, Dept QAD03, Cost INDF1,
  //         Stock Type R, Batch No. and Ref No = the heat's Ref No (e.g. 4/11/1R), qty in MT.
  const M2M_DONE_KEY = "moltrixErpM2mDone";   // date|heat -> M2M voucher no
  const M2M = { series: "BL", dept: "QAD03", cost: "INDF1", from: "SMS2", to: "BLRM", div: "RM" };
  const MONS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const monDate = dmy => { const [d, m, y] = dmy.split("-"); return `${d}-${MONS[+m - 1]}-${y}`; };
  const onM2mListing = () => /^Material to Material Transfer \[QM:M2M\]/i.test(screenTitle()) && !formOpen() && !lov();
  async function backToM2mListing() {
    for (let i = 0; i < 4 && !onM2mListing(); i++) {
      const a = alertBox(); if (a) await closeAlert(a); if (lov()) await closeLov();
      const b = btn(/^Back$/);
      if (!b && formOpen()) { try { await doAction(/^Back$/, "Back"); } catch (e) {} await sleep(2500); continue; }
      if (/\[QM:M2M\]/.test(screenTitle()) && !formOpen()) { await sleep(1500); continue; }
      if (b && /\[QM:M2M\]/.test(screenTitle())) click(b);
      else { const t = [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && txt(e) === "Material to Material Transfer" && e.getBoundingClientRect().top < 80); if (t) click(t); else if (b) click(b); }
      await sleep(2500);
    }
    try { await waitFor(onM2mListing, 15000, "Material to Material Transfer listing"); }
    catch (e) {
      if (e.message === "Stopped by user") throw e;
      if (await quickOpen("m2m", onM2mListing)) return;
      throw new Error(`the ERP is not on the Material to Material Transfer screen (it shows "${screenTitle() || "(no screen title found)"}"). Open it (Quick Search → material to material), wait for the list, then press Start again. [seen: ${seen()}]`);
    }
  }
  // column of a grid by its heading text
  function colIdx(fr, name) {
    const hr = [...fr.querySelector("table").querySelectorAll("thead tr")].find(tr => [...tr.children].some(c => txt(c)));
    return hr ? [...hr.children].findIndex(c => txt(c).replace(/\*$/, "") === name) : -1;
  }
  const colTxt = (fr, tr, name) => { const i = colIdx(fr, name); return i < 0 ? "" : txt(tr.children[i]); };
  const m2mVal = (tr, id) => ((cell(tr, id) || {}).value || "").trim();
  async function m2mAddRow(fr) {   // like addRow, but these grids have no Item Code input
    const n = realRows(fr).length;
    await activate(realRows(fr).slice(-1)[0]);
    const add = [...fr.querySelectorAll("ion-icon[name=add-circle-outline]")].find(vis); if (!add) throw new Error("the + (add row) button was not found");
    click(add.closest("ion-button") || add);
    await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.slice(0, 200)); return realRows(fr).length > n; }, 20000, "new row");
    const nr = realRows(fr).filter(r => !m2mVal(r, "ITEM_NAME")).pop(); if (!nr) throw new Error("new row not found");
    await activate(nr); return nr;
  }
  // a lookup can open by itself after a cell is filled (Cost/Project, Department ...): answer it, or close anything else
  async function m2mSettle() {
    await sleep(300); const L = lov(); if (!L) return;
    const head = txt(L).slice(0, 60);
    if (/Cost\/Project/i.test(head)) await pickLov("Cost Code", M2M.cost); else if (/Department/i.test(head)) await pickLov("Department Code", M2M.dept); else await closeLov();
    await sleep(500);
  }
  // Tran UM MT from the ERP's own list (gives C/F 1), then the MT qty; the ERP works out the UM qty only after C/F is
  // typed again, so retype C/F when it stays 0
  async function m2mQty(tr, mt, aId, qId) {
    await cellLov(tr, "AUM", "Tranum", "MT"); await m2mSettle();
    if (!near(m2mVal(tr, "AUMTOUM"), 1, 1e-9)) throw new Error(`C/F shows "${m2mVal(tr, "AUMTOUM")}" for MT (expected 1)`);
    for (let t = 0; t < 4 && !(near(m2mVal(tr, qId), mt, 0.0005) && near(m2mVal(tr, aId), mt, 0.0005)); t++) {
      if (t % 2 === 0) await editCell(cell(tr, aId), mt.toFixed(3)); else await editCell(cell(tr, "AUMTOUM"), "1");
      await answerOptions(); await m2mSettle(); await sleep(500);
    }
  }
  // Issued godown: the stock rows of the item; take SMS2 with the heat's Ref No, else the N.D. row
  async function m2mIssueGodown(tr, l) {
    await activate(tr); if (lov()) await closeLov();
    click(cell(tr, "GODOWN_NAME").closest("td").querySelector("ion-icon[name=search]"));
    const L = await waitFor(() => { const a = alertBox(); if (a && a.kind === "err") throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); return lov(); }, 15000, "godown list");
    await waitFor(() => lovRows(L).length, 20000, "godown rows").catch(() => {});
    const heads = [...[...L.querySelectorAll("thead tr")].find(tr => [...tr.children].some(c => txt(c))).children].map(c => txt(c).replace(/\*$/, "").toLowerCase());
    const ci = n => heads.findIndex(h => h === n.toLowerCase());
    const [gC, bC, rC, sC] = [ci("Godown Code"), ci("Batchno"), ci("Refrence slno"), heads.findIndex(h => /^stock/.test(h) && !/type/.test(h))];
    if (gC < 0) { await closeLov(); throw new Error("godown list has no Godown Code column"); }
    const pick = () => { const rows = lovRows(L).filter(r => txt(r.children[gC]).toUpperCase() === M2M.from);
      return rows.find(r => rC >= 0 && txt(r.children[rC]).toUpperCase() === l.ref.toUpperCase()) || null; };
    const nd = () => lovRows(L).filter(r => txt(r.children[gC]).toUpperCase() === M2M.from).find(r => bC < 0 || /^N\.?D\.?$/i.test(txt(r.children[bC])));
    let row = pick(); const ndRow = row ? null : nd();
    // 28-Nov-2026: the list shows only its first 100 rows - 27/11/2R, 4R, 6R were further down, so they "had no stock".
    // Not in the first rows: the list's own filter box of Batchno (else Refrence slno) narrows it to this heat
    if (!row) {
      const ftr = [...L.querySelectorAll("thead tr")].find(tr => tr.querySelector("input"));
      const fi = k => k >= 0 && ftr && ftr.children[k] && ftr.children[k].querySelector("input");
      const f = fi(bC) || fi(rC);                        // the batch: its B rows stay in view too (for the message)
      if (f) { await typeInto(f, `%${f === fi(bC) ? l.batch : l.ref}%`, 300); row = await waitFor(pick, 15000, "stock row " + l.ref).catch(() => null); }
      else {                                             // no filter row: the list's Search box + Find
        const sb = [...L.querySelectorAll("input")].find(i => /Search Here/i.test(i.placeholder || "")), fb = btn(/^Find$/, L);
        if (sb) { sb.focus(); setIn.call(sb, l.ref); sb.dispatchEvent(new Event("input", { bubbles: true })); if (fb) click(fb); else keyEv(sb, "Enter");
          row = await waitFor(pick, 15000, "stock row " + l.ref).catch(() => null); }
      }
    }
    if (!row && ndRow && ndRow.isConnected) row = ndRow;
    else if (!row) row = nd() || null;
    if (!row) {   // 28-Nov-2026: only this heat's rows in the message (the whole list was hundreds of rows long)
      const mine = lovRows(L).map(r => ({ g: gC < 0 ? "" : txt(r.children[gC]), b: bC < 0 ? "" : txt(r.children[bC]), r: rC < 0 ? "" : txt(r.children[rC]), s: sC < 0 ? "" : txt(r.children[sC]) }))
        .filter(x => x.b.toUpperCase() === String(l.batch).toUpperCase() || x.r.toUpperCase().startsWith(String(l.batch).toUpperCase()));
      await closeLov();
      throw Object.assign(new Error(`no ${M2M.from} stock of ${l.code} with Ref No ${l.ref} - ` + (mine.length
        ? `this heat has only ${mine.map(x => `${x.g} ${x.r || x.b}${x.s ? ` (${x.s})` : ""}`).join(", ")}. Already transferred by an earlier M2M voucher, or entered in the production voucher with another Ref No - check in the ERP`
        : `the ERP's stock list (godown list) of this item has no row of this heat at all. Check the production voucher of this heat in the ERP: is ${l.code} there with Batch ${l.batch} / Ref No ${l.ref}, and is that voucher dated on the heat date? (05-Dec-2026: the 04-12 heats were in the voucher dated 05-Dec, so on the M2M date 04-Dec they had no stock yet.) Or was it already moved by an earlier M2M voucher?`)), { noStock: true });
    }
    const td = [...row.children].find(t => getComputedStyle(t).display !== "none") || row.firstElementChild;
    mouse(td, "click"); mouse(td, "dblclick");
    await waitFor(() => !lov(), 15000, "godown list to close"); await sleep(800);
  }
  async function m2mIssueLine(fr, tr, l, withQty = true) {
    await cellLov(tr, "ITEM_NAME", "Item Code", l.code); await sleep(800); await m2mSettle();
    if (colTxt(fr, tr, "Item Code").toUpperCase() !== l.code) throw new Error(`issued item shows "${colTxt(fr, tr, "Item Code")}" instead of ${l.code}`);
    await m2mIssueGodown(tr, l); await m2mSettle();
    await cellLov(tr, "DEPT_NAME", "Department Code", M2M.dept); await m2mSettle();
    await cellLov(tr, "COST_NAME", "Cost Code", M2M.cost); await m2mSettle();
    await setStockType(tr, "R");
    if (withQty) await m2mQty(tr, l.mt, "AQTYISSUED", "QTYISSUED");
    const st = +m2mVal(tr, "STOCK").replace(/,/g, "");
    const bad = [];
    if (m2mVal(tr, "GODOWN_CODE") !== M2M.from) bad.push(`godown ${m2mVal(tr, "GODOWN_CODE")}`);
    if (!m2mVal(tr, "GODOWN_NAME")) bad.push("Godown Name (empty)");
    if (m2mVal(tr, "DEPT_CODE") !== M2M.dept) bad.push(`department ${m2mVal(tr, "DEPT_CODE")}`);
    if (m2mVal(tr, "COST_CODE") !== M2M.cost) bad.push(`cost ${m2mVal(tr, "COST_CODE")}`);
    if (withQty && (!near(m2mVal(tr, "AQTYISSUED"), l.mt, 0.0005) || !near(m2mVal(tr, "QTYISSUED"), l.mt, 0.0005))) bad.push(`qty ${m2mVal(tr, "AQTYISSUED")} / ${m2mVal(tr, "QTYISSUED")} (expected ${l.mt.toFixed(3)})`);
    if ((tr.querySelector("ion-select") || {}).value !== "R") bad.push("stock type");
    if (bad.length) throw new Error(`issued ${l.code}: ${bad.join(", ")} did not take`);
    if (withQty && m2mVal(tr, "STOCK") !== "" && st + 1e-9 < l.mt) throw new Error(`issued ${l.code}: SMS2 stock is only ${st.toFixed(3)} MT, need ${l.mt.toFixed(3)} MT`);
    return { batch: m2mVal(tr, "BATCHNO"), ref: m2mVal(tr, "REF_SLNO"), stock: m2mVal(tr, "STOCK") };
  }
  // received line without Division and qty: the ERP opens the Division for editing only after one Save was refused
  async function m2mRecvLine(fr, tr, l) {
    await cellLov(tr, "ITEM_NAME", "Item Code", l.rcode); await sleep(800); await m2mSettle();
    if (colTxt(fr, tr, "Item Code").toUpperCase() !== l.rcode) throw new Error(`received item shows "${colTxt(fr, tr, "Item Code")}" instead of ${l.rcode}`);
    if (!(await godownTyped(tr, M2M.to))) await cellLov(tr, "GODOWN_NAME", "Godown Code", M2M.to); await m2mSettle();
    // 17-Dec-2026: BLRM typed + Enter showed the code but left Godown Name empty -> the ERP refused Save ("Please enter valid ,Godown Name*")
    if (!m2mVal(tr, "GODOWN_NAME")) { dbg("BLRM name empty - from the list"); await cellLov(tr, "GODOWN_NAME", "Godown Code", M2M.to); await m2mSettle(); }
    if (!m2mVal(tr, "DIV_CODE")) { await cellLov(tr, "DIV_NAME", "Division Code", "SM"); await m2mSettle(); }   // BLRM leaves it empty; the list has only SM
    await cellLov(tr, "DEPT_NAME", "Department Code", M2M.dept); await m2mSettle();
    await cellLov(tr, "COST_NAME", "Cost Code", M2M.cost); await m2mSettle();
    await setStockType(tr, "R");
    await editCell(cell(tr, "DEFAULT_BATCHNO"), l.ref); await m2mSettle();
    await editCell(cell(tr, "DEFAULT_REF_SLNO"), l.ref); await m2mSettle();
    const bad = [];
    if (m2mVal(tr, "GODOWN_CODE") !== M2M.to) bad.push(`godown ${m2mVal(tr, "GODOWN_CODE")}`);
    if (!m2mVal(tr, "GODOWN_NAME")) bad.push("Godown Name (empty)");
    if (m2mVal(tr, "DEPT_CODE") !== M2M.dept) bad.push(`department ${m2mVal(tr, "DEPT_CODE")}`);
    if (m2mVal(tr, "COST_CODE") !== M2M.cost) bad.push(`cost ${m2mVal(tr, "COST_CODE")}`);
    if (m2mVal(tr, "DEFAULT_BATCHNO") !== l.ref) bad.push(`batch ${m2mVal(tr, "DEFAULT_BATCHNO")}`);
    if (m2mVal(tr, "DEFAULT_REF_SLNO") !== l.ref) bad.push(`Ref No ${m2mVal(tr, "DEFAULT_REF_SLNO")}`);
    if ((tr.querySelector("ion-select") || {}).value !== "R") bad.push("stock type");
    if (bad.length) throw new Error(`received ${l.rcode}: ${bad.join(", ")} did not take`);
  }
  // Save with every quantity empty: the ERP refuses it (no quantity) - this is what makes the Division editable
  async function m2mBlankSave(log) {
    const filled = [...realRows(grid("Item Issued Details")).map(t => m2mVal(t, "AQTYISSUED")), ...realRows(grid("Item Received Details")).map(t => m2mVal(t, "AQTYRECD"))].filter(v => +v);
    if (filled.length) throw new Error("a quantity is already filled - the Save-without-quantity step was not done");
    await doAction(/^Save$/, "Save");
    const a = await waitFor(alertBox, 60000, "the ERP to answer Save");
    const text = a.text.replace(/Know More.*$/i, ""); await closeAlert(a);
    if (a.kind === "ok") { const m = text.match(/Voucher number\s+(\S+)/i); const e = new Error(`the ERP SAVED a voucher without quantities (${m ? m[1] : "number not shown"}) - open it in the ERP and correct or delete it`); e.stopAll = true; throw e; }
    log(`   Save without quantity refused by the ERP as expected ("${text.slice(0, 120)}")`);
    await sleep(800); for (let i = 0; i < 2 && alertBox(); i++) await closeAlert(alertBox());
    if (lov()) await closeLov();
  }
  // Division RM on the received line, after the refused Save: type RM over SM in Division Code (the Division Name
  // keeps showing STEEL MELTING SHOP - the same happens when it is done by hand, and the ERP saves it)
  async function m2mRecvDiv(tr, l) {
    for (let t = 0; t < 2 && m2mVal(tr, "DIV_CODE") !== M2M.div; t++) { await editCell(cell(tr, "DIV_CODE"), M2M.div); await m2mSettle(); await sleep(400); }
    if (m2mVal(tr, "DIV_CODE") !== M2M.div) throw new Error(`received ${l.rcode}: Division Code shows "${m2mVal(tr, "DIV_CODE")}" instead of ${M2M.div}`);
  }
  async function m2mRecvQty(tr, l) {
    await m2mQty(tr, l.mt, "AQTYRECD", "QTYRECD");
    if (!near(m2mVal(tr, "AQTYRECD"), l.mt, 0.0005) || !near(m2mVal(tr, "QTYRECD"), l.mt, 0.0005)) throw new Error(`received ${l.rcode}: qty ${m2mVal(tr, "AQTYRECD")} / ${m2mVal(tr, "QTYRECD")} (expected ${l.mt.toFixed(3)}) did not take`);
  }
  function m2mRowsNow(title, recv) {
    const fr = grid(title);
    return realRows(fr).map(t => ({ code: colTxt(fr, t, "Item Code").toUpperCase(), godown: m2mVal(t, "GODOWN_CODE"), div: m2mVal(t, "DIV_CODE"), dept: m2mVal(t, "DEPT_CODE"), cost: m2mVal(t, "COST_CODE"),
      st: (t.querySelector("ion-select") || {}).value, ref: recv ? m2mVal(t, "DEFAULT_REF_SLNO") : m2mVal(t, "REF_SLNO"), batch: recv ? m2mVal(t, "DEFAULT_BATCHNO") : m2mVal(t, "BATCHNO"),
      aq: +m2mVal(t, recv ? "AQTYRECD" : "AQTYISSUED"), q: +m2mVal(t, recv ? "QTYRECD" : "QTYISSUED") }));
  }
  async function newM2m(h, log) {
    await backToM2mListing();
    await newWithSeries(M2M.series, backToM2mListing); await seriesSet();
    await waitFor(() => { try { return field("Transaction Type"); } catch (e) { return null; } }, 20000, "new Material to Material Transfer"); await sleep(1000);
    if (!/STOCK MATERIAL/i.test(field("Transaction Type").inp.value)) await headerLov("Transaction Type", "Tran-Type", "MS", "STOCK MATERIAL");
    await m2mSettle();
    await typePlain(field("Remark").inp, h.remark, 400);
    const vd = field("Voucher Date").inp;
    if (dmyOf(vd.value) !== h.date) await typePlain(vd, monDate(h.date), 700);
    if (dmyOf(vd.value) !== h.date) await typeInto(vd, monDate(h.date), 700);
    if (dmyOf(vd.value) !== h.date) await typeInto(vd, h.date, 700);
    await m2mSettle();
    if (dmyOf(vd.value) !== h.date) throw new Error(`Voucher Date shows "${vd.value}" instead of ${h.date}`);
    if (field("Remark").inp.value !== h.remark) throw new Error(`Remark shows "${field("Remark").inp.value}"`);
    // the ERP takes only one Received line when there are several Issued lines, so a voucher = one billet item
    if (h.lines.length !== 1) throw new Error(`${h.lines.length} lines in one voucher - send it again from the new Moltrix (one voucher per length)`);
    // 1. both sides without quantity (received Division SM, as the ERP gives)
    const fi = grid("Item Issued Details"), issued = [];
    for (let i = 0; i < h.lines.length; i++) {
      const l = h.lines[i], tr = i === 0 ? await firstRow(fi, "Item Issued Details") : await m2mAddRow(fi);
      issued.push(await m2mIssueLine(fi, tr, l, false));
    }
    const fr = grid("Item Received Details");
    for (let i = 0; i < h.lines.length; i++) {
      const l = h.lines[i], tr = i === 0 ? await firstRow(fr, "Item Received Details") : await m2mAddRow(fr);
      await m2mRecvLine(fr, tr, l);
    }
    // 2. Save without quantity - the ERP refuses it and opens the Division for editing (same as done by hand)
    await m2mBlankSave(log);
    // 3. Division Code RM on the received line, then the quantities on both sides
    for (let i = 0; i < h.lines.length; i++) await m2mRecvDiv(realRows(grid("Item Received Details"))[i], h.lines[i]);
    for (let i = 0; i < h.lines.length; i++) {
      const l = h.lines[i], tr = realRows(grid("Item Issued Details"))[i];
      await m2mQty(tr, l.mt, "AQTYISSUED", "QTYISSUED");
      if (!near(m2mVal(tr, "AQTYISSUED"), l.mt, 0.0005) || !near(m2mVal(tr, "QTYISSUED"), l.mt, 0.0005)) throw new Error(`issued ${l.code}: qty ${m2mVal(tr, "AQTYISSUED")} / ${m2mVal(tr, "QTYISSUED")} (expected ${l.mt.toFixed(3)}) did not take`);
      const st = +m2mVal(tr, "STOCK").replace(/,/g, "");
      if (m2mVal(tr, "STOCK") !== "" && st + 1e-9 < l.mt) throw new Error(`issued ${l.code}: SMS2 stock is only ${st.toFixed(3)} MT, need ${l.mt.toFixed(3)} MT`);
      log(`   issue ${l.code} ${l.size} ${l.len} Mtr ${l.mt.toFixed(3)} MT from ${M2M.from} (batch ${issued[i].batch || "-"}, ref ${issued[i].ref || "-"}, stock ${issued[i].stock || "not shown"}) ✓`, "ok");
    }
    for (let i = 0; i < h.lines.length; i++) {
      const l = h.lines[i]; await m2mRecvQty(realRows(grid("Item Received Details"))[i], l);
      log(`   receive ${l.rcode} ${l.mt.toFixed(3)} MT into ${M2M.to} (division ${M2M.div}), batch / ref ${l.ref} ✓`, "ok");
    }
    // final check: both sides, every line once, right item / godown / qty
    const iss = m2mRowsNow("Item Issued Details", false), rec = m2mRowsNow("Item Received Details", true), bad = [];
    if (iss.length !== h.lines.length) bad.push(`${iss.length} issued line(s), expected ${h.lines.length}`);
    if (rec.length !== h.lines.length) bad.push(`${rec.length} received line(s), expected ${h.lines.length}`);
    h.lines.forEach((l, i) => {
      const a = iss[i], b = rec[i];
      if (a && (a.code !== l.code || a.godown !== M2M.from || a.dept !== M2M.dept || a.cost !== M2M.cost || a.st !== "R" || !near(a.aq, l.mt, 0.0005) || !near(a.q, l.mt, 0.0005)))
        bad.push(`issued line ${i + 1} shows ${a.code} ${a.godown} ${a.dept} ${a.cost} ${a.aq} / ${a.q}`);
      if (b && (b.code !== l.rcode || b.godown !== M2M.to || b.div !== M2M.div || b.dept !== M2M.dept || b.cost !== M2M.cost || b.st !== "R" || b.ref !== l.ref || b.batch !== l.ref || !near(b.aq, l.mt, 0.0005) || !near(b.q, l.mt, 0.0005)))
        bad.push(`received line ${i + 1} shows ${b.code} ${b.godown} ${b.div} ${b.dept} ${b.cost} ${b.batch} ${b.ref} ${b.aq} / ${b.q}`);
    });
    const ti = r3(iss.reduce((s, x) => s + x.q, 0)), trc = r3(rec.reduce((s, x) => s + x.q, 0));
    if (!near(ti, trc, 0.0005)) bad.push(`issued ${ti} MT, received ${trc} MT`);
    if (dmyOf(field("Voucher Date").inp.value) !== h.date) bad.push(`Voucher Date ${field("Voucher Date").inp.value}`);
    if (bad.length) throw new Error("check before saving failed - " + bad.join("; "));
    log(`   all lines re-checked ✓ (${ti.toFixed(3)} MT issued = received)`, "ok");
    if (window.MZF_DRY) { log("   (trial - not saved; press Back in the ERP to throw it away)", "h"); return "DRY RUN"; }
    return await save(/^Save$/);
  }

  /* ================= GRN - Multi Against WB Slip (17-Dec-2026) ================= */
  const GRN = { series: "GA", tran: "PD", godown: "SMS1", godownName: "BC SHED", cost: "CD002", costName: "RAW MATERIAL" };
  const GRN_DONE_KEY = "moltrixErpGrnDone";   // run time -> what was saved
  const onGrnListing = () => /^GRN - Against Multi WB Slip \[GP:GRNI\]/i.test(screenTitle()) && !formOpen() && !lov();
  async function backToGrnListing() {
    for (let i = 0; i < 4 && !onGrnListing(); i++) {
      const a = alertBox(); if (a) await closeAlert(a); if (lov()) await closeLov();
      // this form's Back is the ← arrow (ion-button title "Back Page"); the one on top of the page (Ionic keeps older pages behind)
      const bp = [...document.querySelectorAll('ion-button[title="Back Page"]')].filter(vis).find(x => { const r = x.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && (x === e || x.contains(e)); });
      if (bp && formOpen()) { click(bp); await sleep(2500); continue; }
      const b = btn(/^Back$/);
      if (!b && formOpen()) { try { await doAction(/^Back$/, "Back"); } catch (e) {} await sleep(2500); continue; }
      if (/\[GP:GRNI\]/.test(screenTitle()) && !formOpen()) { await sleep(1500); continue; }
      if (b) click(b);
      else { const t = [...document.querySelectorAll("*")].filter(vis).find(e => e.children.length === 0 && /^GRN - Against Multi WB Slip$/i.test(txt(e)) && e.getBoundingClientRect().top < 80); if (t) click(t); }
      await sleep(2500);
    }
    try { await waitFor(onGrnListing, 15000, "GRN - Against Multi WB Slip listing"); }
    catch (e) {
      if (e.message === "Stopped by user") throw e;
      if (await quickOpen("grnmulti", onGrnListing)) return;
      throw new Error(`the ERP is not on the GRN - Against Multi WB Slip screen (it shows "${screenTitle() || "(no screen title found)"}"). Open it (Quick Search → 03.03.03.05), wait for the list, then press Start again. [seen: ${seen()}]`);
    }
  }
  // a lookup whose column names are not known for sure: the first [column, value] pair whose column exists
  async function lovTry(label, pairs, expect, again = true) {
    const { inp, wrap } = field(label);
    if (lov()) await closeLov();
    click(wrap.querySelector("ion-icon[name=search]") || wrap.querySelector("ion-icon"));
    let last;
    for (const [col, val] of pairs) {
      try { await pickLov(col, val); last = null; break; }
      catch (e) { last = e; if (!/^Lookup column/.test(e.message)) throw e; }
    }
    if (last) { await closeLov(); throw new Error(`${label}: ${last.message}`); }
    // 17-Dec-2026: with the page slowed down (screen off / in the background) the picked value can show a moment later
    if (expect) for (let k = 0; k < 20 && !new RegExp(expect, "i").test(inp.value); k++) await sleep(200);
    if (expect && !new RegExp(expect, "i").test(inp.value) && again) { log(`   ${label} came up empty - picking it once more`, "h"); await sleep(800); return lovTry(label, pairs, expect, false); }
    if (expect && !new RegExp(expect, "i").test(inp.value)) throw new Error(`${label} shows "${inp.value}"`);
  }
  // the ion-checkbox that goes with a text ("Copy Reached Qty to Acc.Qty", "Select All")
  function checkOf(text, root = document) {
    const lab = [...root.querySelectorAll("*")].filter(e => vis(e) && e.children.length === 0 && !e.closest("#mzfPanel") && txt(e) === text)[0];
    if (!lab) throw new Error(`"${text}" not found`);
    for (let w = lab, i = 0; w && i < 6; i++, w = w.parentElement) { const c = w.querySelector("ion-checkbox, input[type=checkbox]"); if (c) return c; }
    throw new Error(`checkbox of "${text}" not found`);
  }
  const isChecked = c => c.checked === true || c.getAttribute("aria-checked") === "true" || c.classList.contains("checkbox-checked");
  async function tick(text, root) { const c = checkOf(text, root); if (!isChecked(c)) { click(c); await sleep(500); } if (!isChecked(c)) { c.click(); await sleep(500); } if (!isChecked(c)) throw new Error(`"${text}" could not be ticked`); }
  // the Weighbridge Details grid: one object per slip, by column heading
  function wbRows() {
    let fr; try { fr = grid("Weighbridge Details"); } catch (e) { return []; }
    const t = fr.querySelector("table"); if (!t) return [];
    const hr = [...t.querySelectorAll("thead tr")].find(tr => [...tr.children].some(c => txt(c)));
    const names = hr ? [...hr.children].map(c => txt(c).replace(/\*$/, "")) : [];
    const val = td => { const i = td && td.querySelector("input, textarea"); return ((i ? i.value : txt(td)) || "").trim(); };
    return [...t.querySelectorAll("tbody tr")].map(tr => { const o = { tr }; names.forEach((n, k) => { o[n] = val(tr.children[k]); }); return o; }).filter(o => o["Weight Slip No."]);
  }
  const num = v => +String(v || "").replace(/,/g, "") || 0;
  async function newGrn(d, log, only = null, listOnly = false) {
    await backToGrnListing();
    await newWithSeries(GRN.series, backToGrnListing); await seriesSet(GRN.series);
    await headerLov("Transaction Type", "Tran-Type", GRN.tran, "DOMESTIC PURCHASE");
    log(`   series ${GRN.series} · Domestic Purchase`, "h");
    await openTab("Filters");
    let unsure = false;
    for (const [label, dmy] of [["From Date", d.from], ["To Date", d.to]]) {
      if (!dmy) continue;
      const inp = field(label).inp; if (!dateOk(inp, dmy)) { const how = await setErpDate(inp, dmy, label); if (/dd-Mon/.test(how || "")) unsure = true; }
      if (!dateOk(inp, dmy)) throw new Error(`${label} shows "${inp.value}", not ${dmy}`);
    }
    log(`   pending weighbridge slips ${monDate(d.from)} to ${monDate(d.to)} - Show`, "h");
    await doAction(/^Show$/, "Show");
    let empty = false;
    const slipsIn = () => { if (wbRows().length) return true; const a = alertBox(); if (a) { if (/no (data|record)|not found/i.test(a.text)) { empty = true; return true; } throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); } return false; };
    const seeGrid = () => { try { grid("Weighbridge Details").scrollIntoView({ block: "center" }); } catch (e) {} };
    const diag = () => { let g = "grid NOT found", n = 0; try { const fr = grid("Weighbridge Details"), t = fr.querySelector("table"); n = t ? t.querySelectorAll("tbody tr").length : 0; g = `grid found, ${n} row(s)`; } catch (e) {} let fd = "?", td = "?"; try { fd = field("From Date").inp.value; td = field("To Date").inp.value; } catch (e) {} return `${g}; From Date "${fd}", To Date "${td}"`; };
    seeGrid();
    try { await waitFor(() => { seeGrid(); return slipsIn(); }, unsure ? 30000 : 90000, "the weighbridge slips"); }
    catch (e) {
      if (/^ERP said/.test(e.message) || !unsure) throw new Error(`${e.message} (${diag()})`);
      // 17-Dec-2026: in the phone app the calendar doesn't open and a typed date only shows in the box - the ERP doesn't read it,
      // so Show brings nothing. Hand the dates over to the user and go on once the slips show.
      log(`   ⚠ the ERP didn't take the typed dates (${diag()}).`, "err");
      log(`   👉 In the ERP's Filters tab pick From Date ${monDate(d.from)} and To Date ${monDate(d.to)} from the calendar yourself and press Show - waiting 3 min`, "err");
      try { await waitFor(slipsIn, 180000, "the weighbridge slips (dates picked by hand)"); }
      catch (e2) { throw new Error(`${e2.message} (${diag()})`); }
      log("   slips showing - carrying on", "ok");
    }
    if (empty) { const a = alertBox(); if (a) await closeAlert(a); }
    await sleep(1500);
    const rows0 = wbRows();
    if (!rows0.length) { log("   no weighbridge slip pending for a GRN in these dates", "h"); return { vr: "", nothing: true, n: 0 }; }
    // 17-Dec-2026: only raw material slips (item code R...) - the list also has store (S...) / F... slips of other departments
    const rmCode = r => /^R/i.test(r["Item Code"] || "");
    // 17-Dec-2026: one slip per GRN - all 5 together gave the ERP's "unique constraint ITEMTRAN_HEAD_PKEY violated" on Save
    const isRm = r => rmCode(r) && (!only || r["Weight Slip No."] === only);
    if (listOnly) {
      rows0.forEach(r => log(`   ${rmCode(r) ? "✔" : "–"} ${r["Weight Slip No."]} · ${r["Vehicle No."]} · ${r["Item Code"]} · net ${r["Netwt"]} · reached ${r["Reached Quantity"]}${rmCode(r) ? "" : " (not raw material - left alone)"}`));
      return { slips: rows0.filter(rmCode).map(r => r["Weight Slip No."]), others: rows0.length - rows0.filter(rmCode).length };
    }
    if (only && !rows0.some(isRm)) throw new Error(`slip ${only} is no longer in the list (already GRN'd?)`);
    if (!only) rows0.forEach(r => log(`   ${rmCode(r) ? "✔" : "–"} ${r["Weight Slip No."]} · ${r["Vehicle No."]} · ${r["Item Code"]} · net ${r["Netwt"]} · reached ${r["Reached Quantity"]}${rmCode(r) ? "" : " (not raw material - left alone)"}`));
    if (!rows0.some(isRm)) { log("   no raw material slip pending for a GRN in these dates", "h"); return { vr: "", nothing: true, n: 0 }; }
    await openTab("Assign Default Values");
    await lovTry("Godown Name", [["Godown Code", GRN.godown], ["Code", GRN.godown], ["Godown Name", GRN.godownName]], GRN.godownName);
    await lovTry("Cost Name", [["Cost Code", GRN.cost], ["Code", GRN.cost], ["Cost Name", GRN.costName], ["Name", GRN.costName]], GRN.costName);
    await tick("Copy Reached Qty to Acc.Qty");
    log(`   defaults: Godown ${GRN.godownName} (${GRN.godown}) · Cost ${GRN.costName} (${GRN.cost}) · Copy Reached Qty to Acc.Qty`, "h");
    // tick only the raw material rows (one by one; not Select All)
    for (const r of wbRows()) {
      const cb = r.tr.querySelector("ion-checkbox, input[type=checkbox]"); if (!cb) throw new Error(`no tick box on ${r["Weight Slip No."]}`);
      if (isChecked(cb) !== isRm(r)) { click(cb); await sleep(300); if (isChecked(cb) !== isRm(r)) { cb.click(); await sleep(300); } }
      if (isChecked(cb) !== isRm(r)) throw new Error(`${r["Weight Slip No."]} could not be ${isRm(r) ? "ticked" : "unticked"}`);
    }
    await doAction(/^Default$/, "Default"); await sleep(2500);
    { const a = alertBox(); if (a) { if (a.kind === "err") throw new Error("ERP said: " + a.text.replace(/Know More.*$/i, "").slice(0, 200)); await closeAlert(a); } }
    // every slip re-checked before Save
    const all = wbRows(), bad = [];
    if (all.length !== rows0.length) bad.push(`${rows0.length} slips shown, ${all.length} now`);
    all.forEach(r => { const cb = r.tr.querySelector("ion-checkbox, input[type=checkbox]"); if (cb && isChecked(cb) !== isRm(r)) bad.push(`${r["Weight Slip No."]} ${isRm(r) ? "not ticked" : "ticked (not raw material)"}`); });
    const rows = all.filter(isRm);
    rows.forEach(r => {
      if (r["Godown Code"] && r["Godown Code"] !== GRN.godown) bad.push(`${r["Weight Slip No."]} godown ${r["Godown Code"]}`);
      if (!near(num(r["Accepted Quantity"]), num(r["Reached Quantity"]), 0.0005)) bad.push(`${r["Weight Slip No."]} accepted ${r["Accepted Quantity"]} ≠ reached ${r["Reached Quantity"]}`);
      if (!(num(r["Accepted Quantity"]) > 0)) bad.push(`${r["Weight Slip No."]} accepted qty empty`);
    });
    if (bad.length) throw new Error("check before saving failed - " + bad.join("; "));
    const tot = r3(rows.reduce((x, r) => x + num(r["Accepted Quantity"]), 0));
    log(`   ${rows.length} raw material slip(s) ticked and re-checked ✓ · godown ${GRN.godown} · accepted = reached · total ${tot.toFixed(3)} MT${all.length > rows.length ? ` · ${all.length - rows.length} other slip(s) left alone` : ""}`, "ok");
    if (window.MZF_DRY) { log("   (trial - not saved)", "h"); return { vr: "DRY RUN", n: rows.length, mt: tot }; }
    await doAction(/^Save$/, "Save");
    const a = await waitFor(alertBox, 180000, "the ERP to answer Save");
    const text = a.text.replace(/Know More.*$/i, "").trim(); await closeAlert(a);
    for (let i = 0; i < 3; i++) { const b = alertBox(); if (b && b.kind === "ok") await closeAlert(b); else break; }
    if (a.kind !== "ok") throw new Error("ERP said: " + text.slice(0, 300));
    const vrs = [...new Set((text.match(/[A-Z]{2}\d{2}[A-Z]\d{2}-\d{3,5}/g) || []))];
    return { vr: vrs.join(", ") || "(number not shown)", text, n: rows.length, mt: tot };
  }
  async function startGrn() {
    const trialBox = panel().querySelector("#mzfTrial"), trial = !!(trialBox && trialBox.checked), dry0 = window.MZF_DRY;
    if (trial) window.MZF_DRY = true;
    keepAwake(true); MZF.busy = true; STOP = false; const t0 = Date.now(); let saved = 0;
    log(`Starting GRN - Multi Against WB Slip: pending slips ${data.from} to ${data.to}${trial ? " (trial)" : ""}`, "h");
    let total = 0;
    try {
      // 17-Dec-2026: back to ALL raw material slips in ONE Save (user's choice; one slip per GRN gave the same ERP error)
      const r = await newGrn(data, log);
      if (r.nothing) log("   nothing to enter", "ok");
      else if (r.vr === "DRY RUN") { total = r.n; log("   trial OK - press ← (Back) in the ERP to throw it away", "h"); }
      else { total = saved = r.n; remember(new Date().toISOString(), `${r.vr} · ${r.n} slip(s) · ${r.mt.toFixed(3)} MT`, GRN_DONE_KEY); mzfEvent("grnmulti", data.to, "", r.vr); log(`   saved ${r.vr} - ${r.n} slip(s), ${r.mt.toFixed(3)} MT`, "ok"); if (r.text) log(`   ERP: ${r.text.slice(0, 200)}`, "h"); }
      log(`Finished: ${saved} of ${total} slip(s) saved in ${Math.round((Date.now() - t0) / 1000)} s.`, "h");
    } catch (e) {
      log(`   ✗ ${e.message}${whereOf(e)} - NOT saved`, "err");
      if (/ITEMTRAN_HEAD_PKEY/i.test(e.message)) log("   The ERP gave this GRN a number it already has - this is inside the ERP (its GRN numbering), not the slip. Tell the ERP team; nothing was saved.", "err");
      log("   The half-filled GRN is still open - press ← (Back) in the ERP to throw it away, then try again.", "err");
      log(`Finished: ${saved} of ${total} slip(s) saved in ${Math.round((Date.now() - t0) / 1000)} s.`, "h");
    }
    window.MZF_DRY = dry0; keepAwake(false); MZF.busy = false; STOP = false; renderData();
  }

  /* ================= panel ================= */
  const store =(key = DONE_KEY) => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { return {}; } };
  const remember = (k, v, key = DONE_KEY) => { try { const s = store(key); s[k] = v; localStorage.setItem(key, JSON.stringify(s)); } catch (e) {} };
  let data = null, appWin = null;
  // 27-Nov-2026: ONE production voucher per date - the voucher already made for this date (this browser's record, else the
  // one Moltrix sent from OneDrive); later heats of the same date are added to it
  const dayVrOf = date => { const st = store(); let vr = "";
    Object.keys(st).forEach(k => { if (k.startsWith(date + "|") && st[k]) vr = st[k]; });   // the last one saved
    return vr || (data && data.date === date && data.dayVr) || ""; };
  function panel() {
    let p = document.getElementById("mzfPanel"); if (p) return p;
    p = document.createElement("div"); p.id = "mzfPanel"; p.dataset.v = VERSION;
    p.addEventListener("mouseenter", () => { over = true; dim(); }); p.addEventListener("mouseleave", () => { over = false; dim(); });
    p.addEventListener("touchstart", () => { peekT = Date.now() + 5000; dim(); setTimeout(dim, 5100); }, { passive: true });
    p.style.cssText = "transition:opacity .25s;position:fixed;right:8px;bottom:8px;width:min(420px, calc(100vw - 16px));max-height:70vh;display:flex;flex-direction:column;background:#0f1d33;color:#e8eef8;font:13px/1.4 system-ui,Segoe UI,sans-serif;border:2px solid #d4a017;border-radius:10px;z-index:2147483647;box-shadow:0 8px 28px rgba(0,0,0,.45)";
    p.innerHTML = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #2b3d5c">
        <b style="flex:1;color:#f2c94c">Moltrix → ERP <span style="font-weight:400;color:#8ea3c4;font-size:11px">v${VERSION}</span></b>
        <select id="mzfSpeed" title="How long the panel pauses between steps. Fast / Faster: a heat that fails is tried again at Normal speed." style="background:#1f3558;color:#fff;border:1px solid #3d5a86;border-radius:6px;padding:2px 4px">${Object.entries(SPEEDS).map(([v, n]) => `<option value="${v}" ${v === speedSaved() ? "selected" : ""}>${n}</option>`).join("")}</select><button data-a="open">Open Moltrix</button><button data-a="paste">Paste</button><button data-a="pcview" id="mzfPcBtn">PC view</button><button data-a="stop">Stop</button><button data-a="min" title="Make small / big">–</button><button data-a="x">✕</button></div>
      <div id="mzfPaste" style="display:none;padding:8px 10px;border-bottom:1px solid #2b3d5c">
        <div style="font-size:12px;color:#8ea3c4;margin-bottom:4px">Phone: in Moltrix press <b>Copy for ERP</b>, come back here, long-press the box below → Paste, then Load.</div>
        <textarea id="mzfPasteBox" rows="3" style="width:100%;box-sizing:border-box;font:12px Consolas,monospace;background:#0b1526;color:#e8eef8;border:1px solid #3d5a86;border-radius:6px" placeholder="Paste here"></textarea>
        <div style="margin-top:4px"><button data-a="load">Load</button></div></div>
      <div id="mzfBody" style="padding:8px 10px;overflow:auto"></div>
      <div id="mzfLog" style="padding:6px 10px;overflow:auto;max-height:36vh;border-top:1px solid #2b3d5c;font:12px/1.35 Consolas,monospace;white-space:pre-wrap"></div>`;
    p.querySelectorAll("button").forEach(b => b.style.cssText = "background:#1f3558;color:#fff;border:1px solid #3d5a86;border-radius:6px;padding:3px 8px;cursor:pointer");
    p.addEventListener("click", ev => { const a = ev.target.getAttribute && ev.target.getAttribute("data-a");
      if (a === "paste") { const z = p.querySelector("#mzfPaste"); z.style.display = z.style.display === "none" ? "" : "none"; if (z.style.display === "") p.querySelector("#mzfPasteBox").focus(); }
      else if (a === "load") loadPasted(p.querySelector("#mzfPasteBox").value);
      else if (a === "pcview") pcView(!pcViewOn());
      else if (a === "min") { const sm = p.dataset.min !== "1"; p.dataset.min = sm ? "1" : ""; ["#mzfBody", "#mzfLog", "#mzfPaste"].forEach(q => { const e = p.querySelector(q); if (e) e.style.display = sm ? "none" : (q === "#mzfPaste" ? "none" : ""); }); }
      else if (a === "open") openApp(); else if (a === "stop") { STOP = true; log("Stopping after the current step…", "err"); } else if (a === "x") { if (!MZF.busy) p.remove(); } else if (a === "start") start(); else if (a === "fix") { if (confirm("Put the differences right in the ERP now (the vouchers are updated)?")) startVerify(true); } });
    p.querySelector("#mzfSpeed").addEventListener("change", e => { try { localStorage.setItem("mzfSpeed", e.target.value); } catch (x) {} });
    document.body.appendChild(p); return p;
  }
  /* ---- phone: lay the ERP out like a PC (1366 px wide) - its Create New Record / Save / Back buttons only show on a wide screen ---- */
  const isPhone = () => (navigator.maxTouchPoints > 0 || "ontouchstart" in window) && Math.min(screen.width, screen.height) < 900;
  const vpMeta = () => { let m = document.querySelector('meta[name="viewport"]'); if (!m) { m = document.createElement("meta"); m.name = "viewport"; m.content = ""; document.head.appendChild(m); } if (m.dataset.mzfOrig === undefined) m.dataset.mzfOrig = m.content; return m; };
  const pcViewOn = () => /^width=1366/.test(vpMeta().content);
  // keep the panel readable and inside the screen whatever the page width
  function fitPanel() {
    const p = document.getElementById("mzfPanel"); if (!p) return;
    const z = Math.max(1, Math.min(4, window.innerWidth / (Math.min(screen.width, window.innerWidth) || window.innerWidth)));
    p.style.transformOrigin = "100% 100%"; p.style.transform = z > 1 ? `scale(${z})` : ""; p.style.width = `min(420px, ${Math.floor((window.innerWidth - 24) / z)}px)`; p.style.maxHeight = Math.floor(window.innerHeight * 0.7 / z) + "px";
    const L = p.querySelector("#mzfLog"); if (L) L.style.maxHeight = Math.floor(window.innerHeight * 0.36 / z) + "px";
    const b = p.querySelector("#mzfPcBtn"); if (b) b.textContent = pcViewOn() ? "Phone view" : "PC view";
  }
  // the phone's own width for one run (not remembered - the next load still opens in PC width)
  function phoneLayout() {
    const m = vpMeta(); m.content = (m.dataset.mzfOrig || "width=device-width, initial-scale=1") + (/user-scalable=no/.test(m.content) ? ", user-scalable=no" : "");
    window.dispatchEvent(new Event("resize")); setTimeout(() => { fitPanel(); window.dispatchEvent(new Event("resize")); }, 1200);
  }
  function pcView(on, auto) {
    const m = vpMeta(); m.content = on ? "width=1366" : m.dataset.mzfOrig;
    try { localStorage.setItem("mzfPcView", on ? "1" : "0"); } catch (e) {}
    window.dispatchEvent(new Event("resize"));
    setTimeout(() => {
      fitPanel(); window.dispatchEvent(new Event("resize"));
      if (on) log(`${auto ? "Phone found - " : ""}page set to PC width (${window.innerWidth} px) so the ERP shows its PC buttons. ` +
        (btn(/^Create New Record$/) ? "Create New Record shows ✓" : formOpen() ? "" : "Create New Record is still not showing - open the listing again (or reload the page) and tap the bookmark again; turn Chrome's Desktop site OFF if it is on."), btn(/^Create New Record$/) ? "ok" : "h");
      else log("Back to the phone layout.", "h");
    }, 1200);
  }
  window.addEventListener("resize", () => setTimeout(fitPanel, 300));
  // while a run is going on a phone: no on-screen keyboard (inputmode none on every box) and no zoom-in on a box
  let QUIET = null;
  function phoneQuiet(on) {
    if (!isPhone()) return;
    if (on && !QUIET) {
      const touched = new Map();
      const calm = root => (root.querySelectorAll ? root.querySelectorAll("input, textarea") : []).forEach(e => { if (!touched.has(e)) { touched.set(e, e.getAttribute("inputmode")); e.setAttribute("inputmode", "none"); } });
      calm(document);
      const mo = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (/^(INPUT|TEXTAREA)$/.test(n.tagName)) calm(n.parentNode || document); else calm(n); } })));
      mo.observe(document.body, { childList: true, subtree: true });
      const m = vpMeta(), vp = m.content; if (!/user-scalable=no/.test(vp)) m.content = (vp ? vp + ", " : "") + "user-scalable=no";
      QUIET = { touched, mo, vp };
    } else if (!on && QUIET) {
      QUIET.mo.disconnect();
      QUIET.touched.forEach((v, e) => { if (v === null) e.removeAttribute("inputmode"); else e.setAttribute("inputmode", v); });
      vpMeta().content = QUIET.vp; QUIET = null;
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    }
  }
  const AWAKE_SRC = "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAYWbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAD6AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAAmd0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAD6AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAA+gAAAAAAABAAAAAAHfbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAABAABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABim1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUpzdGJsAAAAtnN0c2QAAAAAAAAAAQAAAKZhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALGF2Y0MBQsAK/+EAFWdCwAraewEQAAADABAAAAMAIPEiagEABGjOD8gAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAFQAAABUAAAAAYc3R0cwAAAAAAAAABAAAABAAAQAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAkc3RzegAAAAAAAAAAAAAABAAAAoUAAAAJAAAACQAAAAkAAAAgc3RjbwAAAAAAAAAEAAAGWwAACQAAAAkpAAAJUgAAAtl0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAACAAAAAAAAD6AAAAAAAAAAAAAAAAEBAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAA+gAAAEAAABAAAAAAJRbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAfQAAAgQBVxAAAAAAALWhkbHIAAAAAAAAAAHNvdW4AAAAAAAAAAAAAAABTb3VuZEhhbmRsZXIAAAAB/G1pbmYAAAAQc21oZAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABwHN0YmwAAAB+c3RzZAAAAAAAAAABAAAAbm1wNGEAAAAAAAAAAQAAAAAAAAAAAAEAEAAAAAAfQAAAAAAANmVzZHMAAAAAA4CAgCUAAgAEgICAF0AVAAAAAAAfQAAAASAFgICABRWIVuUABoCAgAECAAAAFGJ0cnQAAAAAAAAfQAAAASAAAAAgc3R0cwAAAAAAAAACAAAAIAAABAAAAAABAAABAAAAAChzdHNjAAAAAAAAAAIAAAABAAAAAQAAAAEAAAACAAAACAAAAAEAAACYc3RzegAAAAAAAAAAAAAAIQAAABUAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAACRzdGNvAAAAAAAAAAUAAAZGAAAI4AAACQkAAAkyAAAJWwAAABpzZ3BkAQAAAHJvbGwAAAACAAAAAf//AAAAHHNiZ3AAAAAAcm9sbAAAAAEAAAAhAAAAAQAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjAuMTYuMTAwAAAACGZyZWUAAAM9bWRhdN4CAExhdmM2MC4zMS4xMDIAAjBADgAAAm8GBf//a9xF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0xIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTIgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MCBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTAgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9MCB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MCBrZXlpbnQ9MjUwIGtleWludF9taW49MSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTEwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAAA5liIQF////D0UAAVefgAEYIAcBGCAHARggBwEYIAcBGCAHARggBwEYIAcBGCAHAAAABUGaIBf1ARggBwEYIAcBGCAHARggBwEYIAcBGCAHARggBwEYIAcAAAAFQZpAFvUBGCAHARggBwEYIAcBGCAHARggBwEYIAcBGCAHARggBwAAAAVBmmAV9QEYIAcBGCAHARggBwEYIAcBGCAHARggBwEYIAcBGCAH";
  // the screen stays on while an entry runs (Screen Wake Lock - PC and phone); if it goes off anyway (power button,
  // Windows lock) the entry carries on: the pauses run in a worker (see sleep), the phone app keeps itself running
  let WL = null, hidNote = false;
  const wakeLock = on => {
    if (!on) { try { WL && WL.release(); } catch (e) {} WL = null; return; }
    try { if (!WL && navigator.wakeLock && document.visibilityState === "visible")
      navigator.wakeLock.request("screen").then(l => { WL = l; l.addEventListener("release", () => { WL = null; }); }).catch(() => {}); } catch (e) {}
  };
  document.addEventListener("visibilitychange", () => {
    if (!MZF.busy) return;
    if (document.visibilityState === "visible") wakeLock(true);
    else if (!hidNote) { hidNote = true; try { log("   (screen off / page in the background - the entry goes on)", "h"); } catch (e) {} }
  });
  // 29-Nov-2026 (Moltrix ERP app, power button pressed mid-run): with the display off the phone gives the page no
  // screen frames, so requestAnimationFrame never fires - and the ERP (Ionic) draws its new grid rows in those frame
  // callbacks: "Timed out waiting for new row". While an entry runs, every frame callback is also fired by the
  // worker's timer after 50 ms if no real frame came first (each callback still runs once).
  let rafSaved = null;
  function rafPatch(on) {
    const w = window;
    if (!on) { if (rafSaved) rafSaved.forEach(([r, R, c, C]) => { w[r] = R; if (C) w[c] = C; }); rafSaved = null; return; }
    if (rafSaved) return;
    rafSaved = [];
    [["requestAnimationFrame", "cancelAnimationFrame"], ["__zone_symbol__requestAnimationFrame", "__zone_symbol__cancelAnimationFrame"]].forEach(([r, c]) => {
      const R = w[r], C = w[c]; if (typeof R !== "function") return;
      rafSaved.push([r, R, c, typeof C === "function" ? C : null]);
      const real = new Map(), gone = new Set(); let n = 0;
      w[r] = function (cb) {
        const id = 1e9 + (++n);
        const fire = t => { if (gone.has(id)) return; gone.add(id); real.delete(id); cb(t); };
        try { real.set(id, R.call(w, fire)); } catch (e) {}
        later(50).then(() => { if (!gone.has(id)) { try { fire(performance.now()); } catch (e) { setTimeout(() => { throw e; }, 0); } } });
        return id;
      };
      if (typeof C === "function") w[c] = function (id) {
        if (real.has(id)) { gone.add(id); try { C.call(w, real.get(id)); } catch (e) {} real.delete(id); return; }
        return C.call(w, id);
      };
    });
  }
  function keepAwake(on) {
    wakeLock(on); rafPatch(on); if (on) hidNote = false;
    phoneQuiet(on);
    let v = document.getElementById("mzfAwake");
    if (!on) { if (v) { v.pause(); v.remove(); } return; }
    if (!isPhone()) return;
    if (!v) { v = document.createElement("video"); v.id = "mzfAwake"; v.src = AWAKE_SRC; v.loop = true; v.muted = true; v.playsInline = true; v.setAttribute("playsinline", "");
      v.style.cssText = "width:24px;height:24px;vertical-align:middle;border-radius:4px;background:#000;margin-left:6px";
      const h = panel().querySelector("b"); (h || panel()).appendChild(v); }
    const pr = v.play(); if (pr && pr.catch) pr.catch(e => log("Couldn't keep the screen on (" + e.message + ") - set the phone's screen time-out to 30 min while it runs.", "err"));
  }
  function log(m, cls) { const L = panel().querySelector("#mzfLog"); const d = document.createElement("div"); d.textContent = m; d.style.color = cls === "err" ? "#ff8a80" : cls === "ok" ? "#9be7a0" : cls === "h" ? "#f2c94c" : "#e8eef8"; L.appendChild(d); L.scrollTop = L.scrollHeight;
    try { if (appWin) appWin.postMessage({ type: "moltrix-erp-log", text: m, cls }, APP_ORIGIN); } catch (e) {} }
  function openApp() { const st = screenTitle(), sub = /\[IP:INDI\]/.test(st) ? "&erpsub=indent" : /\[NI:REQI\]/.test(st) ? "&erpsub=req" : /\[QM:M2M\]/.test(st) ? "&erpsub=m2m" : /\[GP:GRNI\]/.test(st) ? "&erpsub=grnmulti" : "";
    appWin = window.open(APP_URL + sub, "moltrixErpBridge", "width=520,height=760"); if (!appWin) log("Pop-up blocked - allow pop-ups for this ERP site, then press Open Moltrix again.", "err"); }
  function renderData() {
    if (!data) { panel().querySelector("#mzfBody").innerHTML = `<div>Press <b>Open Moltrix</b>, pick the date there and press <b>Send to ERP</b>.<br><span style="color:#8ea3c4;font-size:12px">On the phone: Moltrix app → <b>Copy for ERP</b> → here press <b>Paste</b>.</span></div>`; return; }
    const b = panel().querySelector("#mzfBody"), mode = data.mode, s = store(mode === "qc" ? QC_DONE_KEY : DONE_KEY);
    if (mode === "indent" || mode === "req") {
      const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");   // the data can be pasted: never as HTML
      const done = store(IRQ_DONE_KEY)[data.id], o = data.opts || {};
      b.innerHTML = `<div style="margin-bottom:6px"><b>${irqCfg(mode).name}</b> · ${data.items.length} item(s) · one voucher` +
        (mode === "indent" ? `<br><span style="color:#8ea3c4;font-size:11px">Series ${esc(o.series || "IR")} · QAD-SMS · cost ${esc(o.cost)} · Priority ${esc(o.priority)} · Required ${esc(o.reqDate)} · Purpose "${esc(o.purpose)}"</span>`
          : `<br><span style="color:#8ea3c4;font-size:11px">Series 3O · MATERIAL ISSUES · QAD-SMS · ${esc(o.godown)} · cost ${esc(o.cost)} · Remark "${esc(o.remark)}"</span>`) + `</div>` +
        data.items.map(it => `<div style="margin:1px 0">${esc(it.code)} · ${esc(it.name)} · <b>${esc(it.qty)}</b> ${esc(it.um || "")}${mode === "indent" ? " · rate: ERP's" + (it.rate ? ` (if none: ${esc(it.rate)})` : "") : ""}</div>`).join("") +
        (done ? `<div style="margin-top:6px;color:#9be7a0">Already saved as ${esc(done)} - Start would make a second voucher.</div>` : "") +
        `<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mzfTrial" ${Object.keys(store(IRQ_DONE_KEY)).length ? "" : "checked"}> Trial - fill everything but don't Save (look at it, then press Back in the ERP)</label>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
         <span style="color:#8ea3c4;font-size:11px"> Start on the ${irqCfg(mode).tab} screen. Keep this tab in front.</span></div>`;
      return;
    }
    if (mode === "grnmulti") {
      const sg = store(GRN_DONE_KEY), lastK = Object.keys(sg).sort().pop();
      b.innerHTML = `<div style="margin-bottom:6px"><b>GRN - Multi Against WB Slip</b> · every weighbridge slip pending for a GRN, ${data.from} to ${data.to}` +
        `<br><span style="color:#8ea3c4;font-size:11px">Series GA (GRN FOR RAW MATERIAL) · Domestic Purchase · Godown BC SHED (SMS1) · Cost RAW MATERIAL (CD002) · Accepted Qty = Reached Qty · only raw material slips (item code R…) ticked</span>` +
        (lastK ? `<br><span style="color:#9be7a0;font-size:11px">Last saved here: ${sg[lastK]}</span>` : "") + `</div>` +
        `<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mzfTrial" ${lastK ? "" : "checked"}> Trial - fill everything but don't Save (look at it, then press Back in the ERP)</label>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
         <span style="color:#8ea3c4;font-size:11px"> Start on the GRN - Against Multi WB Slip screen. Keep this tab in front.</span></div>`;
      return;
    }
    if (mode === "m2m") {
      const sm = store(M2M_DONE_KEY);
      b.innerHTML = `<div style="margin-bottom:6px"><b>${data.date}</b> · Billet transfer SMS2 → BLRM (M2M) · one voucher per heat and length` +
        `<br><span style="color:#8ea3c4;font-size:11px">Series BL · STOCK MATERIAL · SMS2 → BLRM (division RM) · Dept QAD03 · Cost INDF1 · voucher date ${data.date} · qty MT</span></div>` +
        data.heats.map((h, i) => { const done = sm[data.date + "|" + h.heat + "|" + h.lines[0].len];
          return `<label style="display:flex;gap:6px;align-items:flex-start;margin:2px 0"><input type="checkbox" data-i="${i}" ${done ? "" : "checked"}>
            <span>Heat ${h.heat} · ${h.lines.map(l => `${l.size} ${l.len} Mtr · ${l.code}→${l.rcode} · ${l.mt.toFixed(3)} MT`).join(", ")} · ${h.lines[0].ref}${done ? ` <span style="color:#9be7a0">(${done})</span>` : ""}</span></label>`; }).join("") +
        `<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mzfTrial" ${Object.keys(sm).length ? "" : "checked"}> Trial - fill everything but don't Save (look at it, then press Back in the ERP)</label>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
         <span style="color:#8ea3c4;font-size:11px"> Start on the Material to Material Transfer screen. Keep this tab in front.</span></div>`;
      return;
    }
    if (mode === "qc") {
      b.innerHTML = `<div style="margin-bottom:6px"><b>${data.date}</b> · Production QC (Final chemistry from BIS Doc)</div>` +
        data.heats.map((h, i) => { const k = qcKey(data.date, h), done = s[k], left = store(QC_LEFT_KEY)[k], v = h.qc.vals, old = done ? "" : qcOldVr(data.date, h);
          // saved QC with tests still empty (or saved before this was kept): ticked - Start fills the rest into the same QC
          const noEdit = (() => { try { return localStorage.getItem(QC_NOEDIT_KEY) === "1"; } catch (e) { return false; } })();
          const rest = done && (!Array.isArray(left) || left.length);
          return (h.qc.n === 1 ? `<div style="margin-top:6px"><b>Heat ${h.heat}</b> · ${h.qc.of} line(s) · ${QC_KEYS.filter(k => k !== "Length" && v[k] !== undefined && v[k] !== "").map(k => k + " " + v[k]).join(" ")}</div>` : "") + `<label style="display:flex;gap:6px;align-items:center;margin:2px 0 2px 10px"><input type="checkbox" data-i="${i}" ${!done || (rest && !noEdit && !qcShort(left)) ? "checked" : ""}>
            <span>${h.qc.size} · ${h.qc.code}${old ? ` <span style="color:#f2c94c">(${old} was made for one size - looked up in the ERP at Start)</span>` : ""}${done ? ` <span style="color:${rest ? "#f2c94c" : "#9be7a0"}">(${done}${!rest ? " · all tests" : qcShort(left) ? " · not in the ERP's test list of this size: " + left.join(", ") : Array.isArray(left) ? " · still empty: " + left.join(", ") + " → added to the same QC" : " · will check for empty tests"}${rest && noEdit ? " · ERP gave no Edit rights last time - tick to try again" : ""})</span>` : ""}</span></label>`; }).join("") +
        `<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mzfTrial"> Trial - fill but don't Save/Update (look at it, then press Back in the ERP)</label>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
         <span style="color:#8ea3c4;font-size:11px"> Start on the Production QC screen. Keep this tab in front.</span></div>`;
      return;
    }
    if (mode === "qcapprove") {
      const ap = store(QCAP_DONE_KEY);
      b.innerHTML = `<div style="margin-bottom:6px"><b>${data.date}</b> · Approve Production QC</div>` +
        data.heats.map((h, i) => { const v = ap[`${data.date}|${h.heat}`]; return `<label style="display:flex;gap:6px;align-items:center;margin:2px 0"><input type="checkbox" data-i="${i}" ${v ? "" : "checked"}><span>Heat ${h.heat} · ${(h.lines || []).length} line(s)${v ? ` <span style="color:#9be7a0">(approved)</span>` : ""}</span></label>`; }).join("") +
        `<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mzfTrial"> Trial - only open the first one, don't approve</label>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
         <span style="color:#8ea3c4;font-size:11px"> Start on the Production QC screen. Keep this tab in front.</span></div>`;
      return;
    }
    if (mode === "verify" || mode === "fix") {
      const dv = dayVrOf(data.date);
      b.innerHTML = `<div style="margin-bottom:6px"><b>${data.date}</b> · Check the production vouchers against the logsheet (billet lines)${mode === "fix" ? " and put them right" : " - only reads, nothing is changed"}</div>` +
        data.heats.map(h => `<div style="margin:1px 0">Heat ${h.heat} · ${h.lines.length} line(s) · ${h.lines.reduce((x, l) => x + l.pcs, 0)} pcs · ${h.mt.toFixed(3)} MT</div>`).join("") +
        `<div style="margin-top:8px;padding:6px 8px;border:1px solid #2b3d5c;border-radius:6px">Voucher of ${data.date}:
          <input id="mzfDayVr" value="${dv}" placeholder="blank - every voucher of the date" style="width:150px;background:#0a1526;color:#e8eef8;border:1px solid #3a4f73;border-radius:4px;padding:2px 6px"></div>` +
        `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">${mode === "fix" ? "✔ Correct" : "🔍 Check"}</button>` +
        (mode === "verify" && CAN_FIX ? ` <button data-a="fix" style="background:#2fae5f;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">✔ Correct (${CAN_FIX})</button>` : "") +
        `<span style="color:#8ea3c4;font-size:11px"> Start on Production Entry Listing. Approved vouchers are only checked, not changed.</span></div>`;
      return;
    }
    // 28-Nov-2026: ONE production voucher per date - production, Add RM (the day's total) and Approve all work on it
    const all = mode === "cons" || mode === "approve";
    b.innerHTML = `<div style="margin-bottom:6px"><b>${data.date}</b> · ${mode === "full" ? "ONE voucher per date: the ticked heats' billet lines (+ one RM line of 0.001 MT in a new voucher; the day's consumption with Add RM later)" : mode === "cons" ? "Add RM: the TOTAL consumption of all heats of the date into the date's voucher" : mode === "approve" ? "Approve the date's production voucher" : "Production only - ONE voucher per date"}</div>` +
      data.heats.map((h, i) => { const k = data.date + "|" + h.heat, done = s[k];
        return `<label style="display:flex;gap:6px;align-items:center;margin:2px 0"><input type="checkbox" data-i="${i}" ${all || !done ? "checked" : ""} ${all ? "disabled" : ""}>
          Heat ${h.heat} · ${h.lines.reduce((x, l) => x + l.pcs, 0)} pcs · ${h.mt.toFixed(3)} MT${done ? ` <span style="color:#9be7a0">(${done})</span>` : ""}</label>`; }).join("") +
      ((() => { const dv = dayVrOf(data.date);
        return `<div style="margin-top:8px;padding:6px 8px;border:1px solid #2b3d5c;border-radius:6px">Voucher of ${data.date}:
          <input id="mzfDayVr" value="${dv}" placeholder="none yet - a new one is made" style="width:150px;background:#0a1526;color:#e8eef8;border:1px solid #3a4f73;border-radius:4px;padding:2px 6px">
          <div style="color:#8ea3c4;font-size:11px;margin-top:3px">${dv ? `${all ? "Works on" : "The ticked heats are <b>added to"} ${dv}${all ? "" : "</b>"} (one voucher per date).` : `Blank: the panel looks for this date's voucher in the ERP${all ? "" : " (a new one only if there is none)"}.`}${all ? "" : " NEW = a new voucher anyway."}</div></div>`; })()) +
      `<div style="margin-top:8px"><button data-a="start" style="background:#d4a017;color:#10213a;border:0;border-radius:6px;padding:6px 14px;font-weight:700;cursor:pointer">Start</button>
       <span style="color:#8ea3c4;font-size:11px"> Keep this tab open and don't click in the ERP while it runs.</span></div>`;
  }
  async function startIrq() {
    const trialBox = panel().querySelector("#mzfTrial"), trial = !!(trialBox && trialBox.checked), dry0 = window.MZF_DRY;
    if (trial) window.MZF_DRY = true;
    keepAwake(true);
    MZF.busy = true; STOP = false; const t0 = Date.now();
    log(`Starting ${irqCfg(data.mode).name}: ${data.items.length} item(s)`, "h");
    // (14-Nov: a run in the phone layout was tried - the item form's buttons weren't reachable there; back to PC width)
    const wasPc = false;
    try {
      const vr = await newIrq(data, log);
      if (vr !== "DRY RUN") { remember(data.id, vr, IRQ_DONE_KEY); log(`   saved ${vr}`, "ok"); }
      try { if (appWin) appWin.postMessage({ type: "moltrix-erp-irq-done", id: data.id, vr }, APP_ORIGIN); } catch (e) {}
    } catch (e) {
      log(`   ✗ ${e.message}${whereOf(e)} - NOT saved`, "err");
      log(`   The half-filled voucher is still open - press Back in the ERP to throw it away, fix it in Moltrix and send again.`, "err");
    }
    log(`Finished in ${Math.round((Date.now() - t0) / 1000)} s.`, "h");
    if (wasPc) { const v = vpMeta(); v.content = "width=1366" + (/user-scalable=no/.test(v.content) ? ", user-scalable=no" : ""); window.dispatchEvent(new Event("resize")); setTimeout(fitPanel, 1200); }
    window.MZF_DRY = dry0; keepAwake(false);
    MZF.busy = false; STOP = false; renderData();
  }
  // several heats as one voucher: all billet lines (each keeps its heat in Batch / Ref), RM added up item by item
  function mergeHeats(all, ticked) {
    if (all.length === 1 && ticked.length === 1) return Object.assign({}, all[0], { members: ticked });
    const rm = {}, order = [];
    all.forEach(h => (h.rm || []).forEach(l => { const key = l.code || "?" + l.label;
      if (!rm[key]) { rm[key] = { code: l.code, label: l.label, qty: 0 }; order.push(key); } rm[key].qty = r3(rm[key].qty + (+l.qty || 0)); }));
    const names = all.map(h => h.heat), withPh = all.find(h => h.rmPh && h.rmPh.length);
    let remark = "Heats " + names.join(", ");
    if (remark.length > 180) remark = `Heats ${names[0]} ... ${names[names.length - 1]} (${names.length} heats)`;
    return { heat: names.join(", "), remark, date: all[0].date, mt: r3(all.reduce((x, h) => x + (+h.mt || 0), 0)),
      lines: [].concat(...all.map(h => h.lines || [])), rm: order.map(k => rm[k]).filter(l => l.qty > 0.0005),
      ...(withPh && !order.length ? { rmPh: withPh.rmPh, rmPhFrom: withPh.rmPhFrom } : {}), members: ticked };
  }
  async function start() {
    if (MZF.busy || !data) return;
    if (data.mode === "indent" || data.mode === "req") return startIrq();
    if (data.mode === "verify" || data.mode === "fix") return startVerify(data.mode === "fix");
    if (data.mode === "grnmulti") return startGrn();
    if (data.mode === "qcapprove") return startQcApprove();
    const m2m = data.mode === "m2m", trialBox = panel().querySelector("#mzfTrial"), trial = (m2m || data.mode === "qc") && !!(trialBox && trialBox.checked), dry0 = window.MZF_DRY;
    let picked = [...panel().querySelectorAll("#mzfBody input[type=checkbox][data-i]")].filter(c => c.checked).map(c => data.heats[+c.dataset.i]);
    if (!picked.length) { log("No heat selected.", "err"); return; }
    const qcMode = data.mode === "qc";      // QC: the first one that is still to do is known only after the look into the ERP
    if (trial) { if (!qcMode) picked = picked.slice(0, 1); window.MZF_DRY = true; log("Trial: only the first ticked line is filled and left open, not saved.", "h"); }
    keepAwake(true);
    MZF.busy = true; STOP = false; const t0 = Date.now(); let okN = 0; RUN_SKIP.clear();
    SPEED = +speedSaved(); const fast0 = SPEED < 1; COPY_OFF = false;
    log(`Starting ${data.mode === "qc" ? `${picked.length} QC (${new Set(picked.map(h => h.heat)).size} heat(s), one for every line)` : picked.length + " heat(s)"} for ${data.date}${fast0 ? ` - ${SPEEDS[String(SPEED)]} speed` : ""}`, "h");
    const qc = data.mode === "qc", back = qc ? backToQcListing : m2m ? backToM2mListing : backToListing;
    try { await back(); if (!qc && !m2m) await prodPeriod(data.date, log); }
    catch (e) { log(`✗ ${e.message}`, "err"); log("Nothing was entered.", "err"); window.MZF_DRY = dry0; keepAwake(false); MZF.busy = false; STOP = false; return; }
    // 27-Nov-2026: the ERP now takes ONE production voucher for the whole day - every heat's billet lines in it, the
    // RM consumption of all heats together - and the QC stays heat by heat. So Production makes one voucher of all
    // ticked heats; Add RM and Approve work once per saved voucher (with the consumption of every heat in it).
    // Vouchers saved earlier one per heat still work: they are simply groups of one.
    const dayMode = !qc && !m2m;   // production (any kind), Add RM, Approve
    const dvBox = panel().querySelector("#mzfDayVr"), dvIn = dvBox ? dvBox.value.trim().toUpperCase() : "";
    const forceNew = dvIn === "NEW" && (data.mode === "full" || data.mode === "prod"), dayVr = dvIn === "NEW" ? "" : dvIn;
    let dayHeats = null, dayVrGone = false;   // the heats in each voucher of the date (dateVoucherHeats); dayVrGone: the number given is not in the ERP
    let dayFind = null;                                  // no number known: the date's voucher is looked up in the ERP (in runOne)
    const findDay = dayMode && !dayVr && !forceNew;
    if (dayMode) {
      // one voucher per date: production = the ticked heats; Add RM = the TOTAL of all heats of the date; Approve = once
      const all = data.mode === "cons" || data.mode === "approve";
      picked = [mergeHeats(all ? data.heats : picked, all ? data.heats : picked)];
      log(`One voucher for ${data.date}: ${picked[0].members.length} heat(s) - ${picked[0].heat}`, "h");
      if (data.mode === "cons") log(`   total consumption: ${(picked[0].rm || []).map(l => `${l.label} ${l.qty.toFixed(3)}`).join(", ") || "none in the RM Report yet"}`, "h");
    }
    if (qc && picked.some(h => !store(QC_DONE_KEY)[qcKey(data.date, h)])) {
      try { await qcErpCheck(data.date, data.heats, log); await backToQcListing(); }
      catch (e) { log(`✗ ${e.message}${whereOf(e)}`, "err"); if (e.message !== "Stopped by user") log("The QC already in the ERP could not be read, so nothing was entered (no size gets two). Send me a screenshot of this.", "err"); window.MZF_DRY = dry0; keepAwake(false); SPEED = 1; MZF.busy = false; STOP = false; renderData(); return; }
      const all0 = picked.length; picked = picked.filter(h => { const k = qcKey(data.date, h), l = store(QC_LEFT_KEY)[k]; return !store(QC_DONE_KEY)[k] || !Array.isArray(l) || l.length; }); if (picked.length < all0) { log(`${all0 - picked.length} of ${all0} have their QC already, ${picked.length} to do`, "h"); renderData(); }
      data.heats.filter(h => h.qc.n === 1).forEach(h => { const v = qcHeatDone(data.date, h); if (v) mzfEvent("qc", data.date, h.heat, v); });
    }
    if (qc && trial) picked = picked.slice(0, 1);
    let lastErr = "";
    const again = [];                                     // heats that only timed out (slow internet) - tried once more at the end
    const runOne = async (h, second) => {
      const th = Date.now(); if (second) SPEED = 1;
      let members = h.members || [h];                    // the heats this voucher stands for
      const k = qc ? qcKey(data.date, h) : data.date + "|" + members[0].heat + (m2m ? "|" + h.lines[0].len : "");
      let keys = qc ? [k] : members.map(x => data.date + "|" + x.heat + (m2m ? "|" + h.lines[0].len : ""));
      log(`Heat ${h.heat}${m2m ? ` · ${h.lines[0].size} ${h.lines[0].len} Mtr` : ""}${qc ? ` · ${h.qc.size} (${h.qc.n} of ${h.qc.of})` : ""}${second ? " (2nd try)" : ""}`, "h");
      // the date's production voucher(s) looked up in the ERP itself (dateVoucherHeats); returns r, or { allIn } when every heat is there
      const prodByDate = async () => {
          if (!dayHeats) { log(`Looking for the vouchers of ${data.date} in the ERP ...`, "h"); dayHeats = await dateVoucherHeats(data.date, log, !forceNew); }
          const keyOf = m => heatKey(((m.lines || [])[0] || {}).batch);
          const inV = m => dayHeats.find(v => v.heats.some(t => sameHeat(t, keyOf(m))));
          const already = members.filter(inV), rest = members.filter(m => !inV(m));
          already.forEach(m => { const v = inV(m);
            remember(data.date + "|" + m.heat, v.vr, DONE_KEY); mzfEvent(data.mode, data.date, m.heat, v.vr);
            try { if (appWin) appWin.postMessage({ type: "moltrix-erp-done", mode: data.mode, date: data.date, heat: m.heat, vr: v.vr, missing: [] }, APP_ORIGIN); } catch (e) {}
            log(`   heat ${m.heat} is already in ${v.vr}${v.approved ? " (approved)" : ""} - not entered again`, "h"); });
          okN += already.length;
          if (!rest.length) { log(`   all ${members.length} heat(s) are already in the ERP ✓`, "ok"); return { allIn: true }; }
          if (already.length) { h = mergeHeats(rest, rest); members = rest; keys = rest.map(x => data.date + "|" + x.heat); }
          // this date's own heats (5/12/...) show which voucher is the date's
          const pre = (keyOf(members[0]).match(/^(.*\/)\d+$/) || [])[1] || "@";
          const mine = v => v.heats.some(t => hkDig(t).startsWith(hkDig(pre)));
          let r = null;
          if (forceNew) log(`   NEW typed - a new voucher for ${members.map(m => m.heat).join(", ")}`, "h");
          else {
            const cands = dayHeats.filter(v => !v.approved && (mine(v) || (!v.heats.length && v.date === data.date)));
            for (const c of cands) {
              try { r = await addProdToVoucher(h, c.vr, log); break; }
              catch (e) { if (!e.wrongDate) throw e; log(`   ${c.vr} is of another production date - not this one`, "h"); dayHeats = dayHeats.filter(x => x !== c); await backToListing(); }
            }
            const appr = dayHeats.filter(v => v.approved && mine(v));
            if (!r && appr.length) throw Object.assign(new Error(`${appr.map(v => v.vr).join(", ")} (this date's voucher) is already approved, so heats ${members.map(m => m.heat).join(", ")} can't be added to it. To make a 2nd voucher for them, type NEW in the "Voucher of" box and Start again`), { stopAll: true });
          }
          if (!r) r = await newVoucher(h, data.mode, log);
          if (r && r.vr && r.vr !== "DRY RUN") dayHeats.unshift({ vr: r.vr, date: data.date, approved: false, heats: members.map(keyOf) });
          return r;
      };
      try {
        let r;
        if (qc) { 
          const vr0 = store(QC_DONE_KEY)[k], left0 = store(QC_LEFT_KEY)[k]; r = vr0 && (Array.isArray(left0) && !left0.length) ? { vr: vr0, left: [], nothing: true } : vr0 ? await qcAddRest(h, vr0, log) : await newQc(h, log);
          if (r.vr !== "DRY RUN") remember(k, r.left, QC_LEFT_KEY);
          if (vr0 && !r.nothing) try { localStorage.removeItem(QC_NOEDIT_KEY); } catch (e) {}
          r.missing = r.left.length ? [`QC tests ${r.left.join(", ")} (${qcShort(r.left) ? "the ERP has no such tests for this size" : "Start again later - they are added to the same QC"})`] : [];
          if (r.nothing && !r.left.length) { r.nothing = false; r.complete = true; } }
        else if (m2m) r = { vr: await newM2m(h, log) };
        else if (data.mode === "cons" || data.mode === "approve") {
          const act = data.mode === "cons" ? vr => addConsumption(h, vr, log) : async vr => { await checkVoucherDate(vr, h.date); return approveVoucher(vr); };
          if (dayVr) r = await act(dayVr);
          else {
            if (!dayFind) { log(`Looking for the voucher of ${data.date} in the ERP ...`, "h"); dayFind = await findDayVoucher(data.date, log); }
            r = null;
            for (const c of dayFind.open) {
              try { r = await act(c.vr); break; }
              catch (e) { if (!e.wrongDate) throw e; log(`   ${c.vr} is of another production date - not this one`, "h"); await backToListing(); }
            }
            if (!r && data.mode === "approve" && dayFind.approved.length) r = { vr: dayFind.approved[0].vr, already: true };
            if (!r) throw Object.assign(new Error(dayFind.approved.length ? `${dayFind.approved.map(x => x.vr).join(", ")} dated ${data.date} is already approved - the ERP doesn't open an approved voucher in Edit, so the RM can't be added` : `no unapproved production voucher of ${data.date} found in the ERP - make the Production entry first (or type the voucher number in the "Voucher of" box)`), { stopAll: true });
          } }
        else if (dayVr && !dayVrGone) {
          if (Object.values(store(APPROVE_DONE_KEY)).includes(dayVr))
            throw Object.assign(new Error(`${dayVr} (the voucher of ${data.date}) is already approved - the ERP doesn't open an approved voucher in Edit, so the heats can't be added to it`), { stopAll: true });
          try { r = await addProdToVoucher(h, dayVr, log); }
          catch (e) {   // 07-Dec-2026: a remembered number that is not in the ERP's list - look at the date's real vouchers instead
            if (!/^Timed out waiting for voucher \S+ in the list/.test(e.message || "")) throw e;
            log(`   ${dayVr} is not in the ERP's Production Entry list - looking at the vouchers of ${data.date} in the ERP instead`, "err");
            dayVrGone = true; r = await prodByDate(); if (r && r.allIn) return;
          } }
        else if (findDay || forceNew || dayVrGone) { r = await prodByDate(); if (r && r.allIn) return; }
        else r = await newVoucher(h, data.mode, log);
        const rememberAll = (vr, key) => keys.forEach(kk => remember(kk, vr, key));
        if (r.already) { rememberAll(r.vr, APPROVE_DONE_KEY); okN += members.length; log(`   ${r.vr} was already approved ✓`, "ok"); }
        else if (r.complete) { if (qc) okN += members.length; log(`   ${r.vr} already has all its tests ✓`, "ok"); }
        else if (r.inVoucher) { rememberAll(r.vr, DONE_KEY); okN += members.length; log(`   these heats are already in ${r.vr} ✓`, "ok"); }
        else if (r.nothing) log(`   nothing added to ${r.vr}`, "err");
        else if (r.vr === "DRY RUN") log("   trial done - check the voucher in the ERP, then press Back to throw it away", "h");
        else if (data.mode === "approve") { rememberAll(r.vr, APPROVE_DONE_KEY); okN += members.length; log(`   approved ${r.vr}`, "ok"); }
        else if (data.mode === "cons") { okN += members.length; log(`   RM of all ${members.length} heats is in ${r.vr}`, "ok"); }   // the date's total - not a sign that every heat is in its production
        else { rememberAll(r.vr, qc ? QC_DONE_KEY : m2m ? M2M_DONE_KEY : DONE_KEY); okN += members.length; log(`   saved ${r.vr}${members.length > 1 ? ` (${members.length} heats)` : ""}`, "ok"); }
        if (r.missing && r.missing.length) log(`   NOT entered: ${r.missing.join("; ")}`, "err");
        log(`   (${Math.round((Date.now() - th) / 1000)} s)`, "h");
        lastErr = "";
        const qcAll = qc && r.vr !== "DRY RUN" ? qcHeatDone(data.date, h) : null, tell = !qc || !!qcAll;      // QC: Moltrix hears of the heat when its last size is in
        if (tell && r.vr && r.vr !== "DRY RUN" && !r.nothing && data.mode !== "cons") members.forEach(x => mzfEvent(data.mode, data.date, x.heat, qcAll || r.vr));
        try { if (appWin && tell) members.forEach(x => appWin.postMessage({ type: "moltrix-erp-done", mode: data.mode, date: data.date, heat: x.heat, vr: qcAll || r.vr, missing: r.missing || [] }, APP_ORIGIN)); } catch (e) {}
      } catch (e) {
        if (e.savedHeats && e.savedVr) {   // part of the voucher was saved (keepWhole)
          const sv = members.filter(x => e.savedHeats.includes(x.heat));
          sv.forEach(x => remember(data.date + "|" + x.heat, e.savedVr, DONE_KEY)); okN += sv.length;
          if (dayFind && !dayFind.open.some(x => x.vr === e.savedVr)) dayFind.open.unshift({ vr: e.savedVr, date: data.date });   // the retry adds to it
          if (dayHeats) { const kh = sv.map(x => heatKey(((x.lines || [])[0] || {}).batch)), v0 = dayHeats.find(x => x.vr === e.savedVr);
            if (v0) v0.heats = [...new Set(v0.heats.concat(kh))]; else dayHeats.unshift({ vr: e.savedVr, date: data.date, approved: false, heats: kh }); }
          log(`   saved ${e.savedVr}: ${sv.length} heat(s) - ${sv.map(x => x.heat).join(", ")}`, "ok");
          sv.forEach(x => mzfEvent(data.mode, data.date, x.heat, e.savedVr));
          try { if (appWin) sv.forEach(x => appWin.postMessage({ type: "moltrix-erp-done", mode: data.mode, date: data.date, heat: x.heat, vr: e.savedVr, missing: [] }, APP_ORIGIN)); } catch (x) {}
        }
        // fast speed: a heat that failed for another reason than the data (no stock, wrong date ...) may only have been too
        // quick for the ERP - from here on Normal speed, and that heat once more at the end
        const tooFast = SPEED < 1 && !e.stopAll && !e.noStock && !e.wrongDate && !e.noRights && e.message !== "Stopped by user";
        if (tooFast) { SPEED = 1; log("   (failed at fast speed - the rest goes on at Normal speed)", "h"); }
        const slow = (/^Timed out/.test(e.message) || tooFast) && !e.stopAll;
        if (e.noRights && qc) { try { localStorage.setItem(QC_NOEDIT_KEY, "1"); } catch (x) {}
          log("   A saved QC can't be changed from this login, so tests still empty can't be added to it. Ask the ERP admin for Edit rights on Production QC [NQ:QCPRO], then tick those heats and Start again. New heats (no QC yet) still go in as before.", "err"); }
        log(`   ✗ ${e.message}${whereOf(e)} - ${members.length > 1 ? `this voucher (${members.length} heats) was` : qc ? "this QC was" : "this heat was"} NOT saved${slow && !second && !trial ? " (will try it again at the end)" : ""}`, "err");
        if (trial) { log("   The half-filled voucher is left open - press Back in the ERP to throw it away.", "err"); return "stop"; }
        if (slow && !second) { again.push(h); try { await back(); } catch (e2) {} return; }
        const goOn = qc && e.noRights;      // only the QC made earlier can't be changed - the sizes without a QC still go in
        if (e.message === lastErr && !(slow && !second) && !goOn) { log("   Stopped - the same problem on two heats in a row; send me a screenshot of this.", "err"); try { await back(); } catch (e2) {} return "stop"; }
        lastErr = e.message;
        if (e.stopAll && !goOn) { log("   Stopped - the other heats would fail the same way.", "err"); try { await back(); } catch (e2) {} return "stop"; }
        try { await back(); } catch (e2) {}
      }
    };
    let halted = false;
    for (const h of picked) { if ((await runOne(h)) === "stop") { halted = true; break; } renderData(); if (STOP) break; }
    if (!halted && !STOP && again.length) {
      log(`Trying again ${again.length} heat(s) that timed out or were too quick for the ERP - at Normal speed...`, "h");
      for (const h of again) { if ((await runOne(h, true)) === "stop") break; renderData(); if (STOP) break; }
    }
    const heatN = picked.reduce((n, g) => n + (g.members ? g.members.length : 1), 0);
    log(`Finished: ${okN} of ${heatN} ${qc ? "QC" : "heat(s)"} done in ${Math.round((Date.now() - t0) / 60000)} min.`, "h");
    window.MZF_DRY = dry0; keepAwake(false); SPEED = 1;
    MZF.busy = false; STOP = false; renderData();
  }
  function takeData(d, how) {
    // 22-Dec-2026 security: the data (it can also be pasted) is shown in this panel inside the ERP page - refuse anything with HTML in it
    const html = x => typeof x === "string" ? /<[a-z!\/?]/i.test(x) : !!x && typeof x === "object" && Object.entries(x).some(([k, y]) => html(k) || html(y));
    if (html(d)) { log("This data has HTML code in it, so it was not loaded - press the button in Moltrix again.", "err"); return false; }
    if (MZF.busy) { log("Still busy - wait for the current run to finish.", "err"); return false; }
    data = d; if (data.mode === "qc" && Array.isArray(data.heats)) data = Object.assign({}, d, { heats: qcExpand(d.heats) });
    if (data.mode === "grnmulti") log(`Received GRN Multi (pending weighbridge slips ${data.from} to ${data.to}) from Moltrix${how}.`, "h");
    else if (data.items) log(`Received ${data.items.length} item(s) for ${irqCfg(data.mode).name} from Moltrix${how}.`, "h");
    else log(`Received ${data.heats.length} ${data.mode === "qc" ? `QC (${d.heats.length} heat(s), every billet line)` : data.mode === "m2m" ? "voucher(s)" : "heat(s)"} for ${data.date} from Moltrix${how}.`, "h");
    renderData(); return true;
  }
  window.addEventListener("message", ev => {
    if (ev.origin !== APP_ORIGIN || !ev.data || ev.data.type !== "moltrix-erp-data") return;
    appWin = ev.source || appWin; takeData(ev.data.payload, "");
  });
  // phone: Moltrix "Copy for ERP" puts  MOLTRIX-ERP1 {json}  on the clipboard; it is pasted into the panel
  const MODES = ["full", "prod", "cons", "approve", "qc", "m2m", "indent", "req", "verify", "fix", "grnmulti", "qcapprove"];
  function loadPasted(t) {
    t = String(t || "").trim();
    const m = t.match(/^MOLTRIX-ERP1\s+([\s\S]+)$/);
    if (!m) { log("That is not Moltrix data - in Moltrix press \"Copy for ERP\" again, then paste the whole text here.", "err"); return; }
    let d; try { d = JSON.parse(m[1]); } catch (e) { log("The pasted text is cut or changed - copy it again in Moltrix.", "err"); return; }
    if (!d || !MODES.includes(d.mode) || !(Array.isArray(d.heats) || Array.isArray(d.items))) { log("The pasted data is not complete - copy it again in Moltrix.", "err"); return; }
    if (takeData(d, " (pasted)")) { const p = panel(); p.querySelector("#mzfPasteBox").value = ""; p.querySelector("#mzfPaste").style.display = "none"; }
  }
  // 27-Nov-2026: while an entry runs the panel fades to 20% so the ERP behind it stays visible; mouse over it (PC) or
  // tap it (phone) to see it fully for a few seconds - the Stop button stays where it is
  let busy0 = false, peekT = 0, over = false;
  // 17-Dec-2026: the ERP's own browser box "Q#null" (it couldn't work out a line's quantity) stops the page until someone presses
  // OK. While an entry runs, note it in the log and go on - the line's MT is checked (and the pcs typed again) anyway.
  if (!window.__mzfAlertWrap) {
    window.__mzfAlertWrap = true;
    const alert0 = window.alert.bind(window);
    window.alert = function (msg) {
      if (busy0 && /^\s*Q#null\s*$/i.test(String(msg))) { try { log("   (the ERP's \"Q#null\" box - closed by itself; the line is checked)", "h"); } catch (e) {} return; }
      return alert0(msg);
    };
  }
  const dim = () => { const p = document.getElementById("mzfPanel"); if (!p) return;
    p.style.opacity = busy0 && !over && Date.now() > peekT ? "0.2" : "1"; };
  window.MZF = { VERSION, events: MZF_EVENTS, get canFix() { return CAN_FIX; }, get busy() { return busy0; }, set busy(v) { busy0 = !!v; dim(); }, show() { panel(); renderData(); }, _t: { pickFromCalendar, setErpDate, wbRows, newVoucher, listingRows, dateVoucherHeats, prodHiddenRows, waitFor, hasWorker: () => !!TW, rafPatch, lineRow, realRows, addConsumption, fillRm, backToListing, log, setData(d) { data = d; renderData(); }, debug(on) { DEBUG = on; dbgT = Date.now(); },
    grid, realRows, addRow, activate, fillProdLine, fillRmLine, alertBox, lov, pickLov, field, cell, newQc, qcFill, qcAddRest, qcErpCheck, qcExpand, listPeriod, prodPeriod, beforeWeek, backToQcListing, qcPickBatch, qcRowsNow, screenTitle,
    newIrq, irqAddItem, backToIrqListing, ngPick, irqGridRows, irqDefaults, loadPasted, doAction, formOpen, onListing, newM2m, backToM2mListing, m2mIssueLine, m2mRecvLine, m2mRowsNow, closeAlert } };
  panel(); renderData();
  // phone: the ERP shows Create New Record / Save only on a wide (PC) screen, so the page is laid out 1366 px wide
  if (isPhone() && (() => { try { return localStorage.getItem("mzfPcView") !== "0"; } catch (e) { return true; } })()) pcView(true, true); else fitPanel();
  if (!document.querySelector("ion-app") || !/Lighthouse/i.test(document.title + " " + (document.body.innerText || "").slice(0, 3000))) log("This doesn't look like the Lighthouse ERP page.", "err");
  else log(`ERP screen now: ${screenTitle() || "(unknown)"}`, onListing() || onQcListing() || onIrqListing("indent") || onIrqListing("req") || onM2mListing() || onGrnListing() ? "ok" : "");
})();
