"use strict";
/* Kashvi, second part (28-Dec-2026, user): 1. notes she keeps on this phone ("yaad rakhna ..."), 2. F&O calls, paper robot and rules, 3. TAT, AOP, physical stock,
   4. what changed together with S / P / C / Mn / off-spec, 5. a morning brief made by the app itself, 6. long jobs.
   The figures are read by the app's own code BEFORE the question goes to the free AI and are sent along as short lines: the AI needs fewer rounds and works nothing
   out itself. What cannot be read is NOT FOUND. Google's script (the brain) is unchanged: further data is asked for through app_features ("DATA tat 2026-12-01 2026-12-27"). */
(function () {
  const K = () => window.__kv, f2 = v => (Math.round(v * 100) / 100).toLocaleString("en-IN"), f3 = v => (Math.round(v * 1000) / 1000).toFixed(3), pc = v => v == null || !isFinite(v) ? "NOT FOUND" : (Math.round(v * 10) / 10) + " %";
  const rs = v => (v < 0 ? "-₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN"), dm = iso => iso.split("-").reverse().join("-"), avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null, pad = n => String(n).padStart(2, "0");
  const who = () => { try { return accountEmail(account) || ""; } catch (e) { return ""; } }, get = (k, d) => { try { const x = JSON.parse(localStorage.getItem(k) || "null"); return x == null ? d : x; } catch (e) { return d; } }, set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const errT = e => String(e && e.message || e).slice(0, 160);

  /* ===================== 1. notes ===================== */
  const memKey = () => "kvNotes:" + who(), mem = () => get(memKey(), []);
  const SECRET = /pass\s*word|\bpin\b|\botp\b|\btotp\b|\btoken\b|api\s*key|\bcvv\b|card\s*(no|number)|पासवर्ड|पिन|ओटीपी|टोकन/i;
  const RE_KEEP = /^\s*(?:kashvi[\s,:-]*|काश्वी[\s,:-]*)?(?:(?:ye|yeh|isko|ise|यह|ये|इसे)\s+)?(?:yaa?d\s+rakh\w*|remember(?!\s+(?:me|when)\b)|note\s+kar(?:\s*(?:lo|lijiye|na))?|याद\s+रख\S*|नोट\s+कर\S*(?:\s+ली\S*)?)[\s,:;-]*(?:ki\s+|that\s+|कि\s+)?(.+)$/is;
  const RE_LIST = /^\s*(?:kashvi[\s,:-]*|काश्वी[\s,:-]*)?(?:(?:tumhe|tumhein|aapko|tujhe|तुम्हें|आपको)\s+)?(?:kya[\s-]*kya\s+yaa?d|kya\s+yaa?d|what do you remember|show (?:your |my )?notes|(?:meri|mere|my)\s+notes?|क्या[\s-]*क्या\s+याद|क्या\s+याद)[^\n]{0,20}$/i;
  const RE_ALL = /^\s*(?:kashvi[\s,:-]*|काश्वी[\s,:-]*)?(?:sab(?:\s+kuchh?)?\s+(?:bhool|bhul)\s*ja\w*|forget everything|delete all notes|सब(?:\s+कुछ)?\s+भूल\s*जा\S*)\s*[.!।]?\s*$/i;
  const RE_DEL = /^\s*(?:kashvi[\s,:-]*|काश्वी[\s,:-]*)?(?:(?:note\s*|नोट\s*)?(\d{1,2})\s*(?:no\.?|number|नंबर)?\s*(?:bhool|bhul|भूल)\s*(?:ja\w*|जा\S*)|(?:forget|delete)\s+(?:note\s*)?(\d{1,2})|(?:bhool|bhul)\s*ja\w*\s+(\d{1,2}))\s*[.!।]?\s*$/i;
  const list = (T, L) => L.length ? T("मुझे ये याद है:", "I keep these notes:") + "\n" + L.map((x, i) => `${i + 1}. ${x.x} (${dm(x.d)})`).join("\n") + "\n" + T("मिटाने के लिए लिखिए: भूल जाओ 1", "To delete one: forget 1") : T("अभी कोई नोट नहीं है। लिखिए: याद रखना, ...", "No notes yet. Write: remember that ...");

  // answered by the app itself, no AI: true = done
  async function local(q) {
    const k = K(), hi = hindi(q) || /\b(?:bho?ol|bhul|jao|jaana|rakh\w*|sab)\b/i.test(q) || typeof uiLang === "function" && uiLang() === "hi", T = (h, e) => hi ? h : e; let m;
    if (!who()) return false;
    if (/^\s*(?:(?:morning\s+)?brief|subah\s+(?:ki|wali)\s+(?:brief|report)|सुबह\s+(?:की|वाली)\s+(?:ब्रीफ|रिपोर्ट))\s*(band|off|stop|chalu|on|start|बंद|चालू)/i.test(q)) {
      const off = /band|off|stop|बंद/i.test(q); set("kvBriefOff", off ? 1 : 0); k.say(off ? T("सुबह की ब्रीफ बंद।", "Morning brief is off.") : T("सुबह की ब्रीफ चालू।", "Morning brief is on."), false); return true; }
    if (/^\s*(?:kashvi[\s,:-]*)?(?:(?:show |make |give )?(?:me )?(?:the |my |today'?s )?(?:morning\s+)?brief|(?:aaj|subah)\s+(?:ki|wali)\s+brief|(?:आज|सुबह)\s+की\s+ब्रीफ)(?:\s+(?:dikhao|dikhaiye|batao|bataiye|do|dijiye|दिखाओ|दिखाइए|बताओ|बताइए|दीजिए))?\s*[.?!।]?\s*$/i.test(q)) {
      const b = k.say("Thinking...", false), r = await brief(hi); b.remove(); quiet(r.text); return true; }
    if (RE_LIST.test(q)) { k.say(list(T, mem()), false); return true; }
    if (RE_ALL.test(q)) { const L = mem(); if (!L.length) { k.say(list(T, L), false); return true; }
      const v = await k.card(T(`${L.length} नोट मिटा दूँ?`, `Delete all ${L.length} notes?`), [[T("✅ हाँ", "✅ Yes"), "y"], [T("❌ नहीं", "❌ No"), "n"]]); if (v === "y") { set(memKey(), []); k.say(T("मिटा दिए।", "Deleted."), false); } else k.say(T("कुछ नहीं मिटाया।", "Nothing deleted."), false); return true; }
    if ((m = RE_DEL.exec(q))) { const L = mem(), n = +(m[1] || m[2] || m[3]); if (!(n >= 1 && n <= L.length)) { k.say(T(`नोट ${n} नहीं है।\n`, `There is no note ${n}.\n`) + list(T, L), false); return true; } const x = L.splice(n - 1, 1)[0]; set(memKey(), L); k.say(T("भूल गई: ", "Deleted: ") + x.x, false); return true; }
    if ((m = RE_KEEP.exec(q)) && !/\?\s*$/.test(q) && !/^(?:hai|है)\b/i.test(m[1].trim())) { const x = m[1].trim().replace(/\s+/g, " "), L = mem();
      if (x.length < 3) return false;
      if (SECRET.test(x)) { k.say(T("पासवर्ड, PIN, OTP या टोकन मैं नहीं रखती।", "I do not keep passwords, PINs, OTPs or tokens."), false); return true; }
      if (x.length > 300) { k.say(T("नोट 300 अक्षर तक का लिखिए।", "Please keep a note under 300 characters."), false); return true; }
      if (L.length >= 40) { k.say(T("40 नोट हो चुके हैं। पहले कोई पुराना मिटाइए।", "There are 40 notes already. Delete an old one first."), false); return true; }
      if (!L.some(y => y.x === x)) { L.push({ x, d: k.today() }); if (!set(memKey(), L)) { k.say("⚠️ " + T("फोन में सेव नहीं हुआ।", "Not saved: the phone's storage is full."), false); return true; } }
      k.say(T("याद रखूँगी: ", "Noted: ") + x, false); return true; }
    return false;
  }

  /* ===================== the dates in a question ===================== */
  const MN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }, MH = { "जनवरी": 1, "फरवरी": 2, "मार्च": 3, "अप्रैल": 4, "मई": 5, "जून": 6, "जुलाई": 7, "अगस्त": 8, "सितंबर": 9, "अक्टूबर": 10, "नवंबर": 11, "दिसंबर": 12 };
  const MRE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|May|" + Object.keys(MH).join("|") + ")";
  const mOf = s => MH[s] || MN[s.slice(0, 3).toLowerCase()], last = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function period(q) {      // null = none named; { from, to, by }
    const t = K().today(), y0 = +t.slice(0, 4), add = K().addDays, cap = p => { if (p.to > t && p.from <= t) p.to = t; return p; }; let m;
    const yr = (mo, y) => y ? +y : (y0 + "-" + pad(mo) > t.slice(0, 7) ? y0 - 1 : y0), mon = (y, mo) => cap({ from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(last(y, mo))}`, by: "month" });
    if ((m = new RegExp("(\\d{1,2})\\s*(?:se|to|till|-|–|से)\\s*(\\d{1,2})\\s*" + MRE + "\\.?(?:\\s*(20\\d\\d))?", "i").exec(q))) { const mo = mOf(m[3]), y = yr(mo, m[4]), a = Math.min(+m[1], last(y, mo)), b = Math.min(+m[2], last(y, mo)); if (a >= 1 && b >= a) return cap({ from: `${y}-${pad(mo)}-${pad(a)}`, to: `${y}-${pad(mo)}-${pad(b)}`, by: "range" }); }
    if ((m = /(?:last|past|pichh?le|pichh?la|पिछले)\s*(\d{1,3})\s*(?:din|days?|दिन)/i.exec(q))) return { from: add(t, -Math.max(1, +m[1])), to: add(t, -1), by: "range" };
    if (/(?:is|iss|this|current)\s+(?:mahin[ae]|month)|इस\s+मही/i.test(q)) return mon(y0, +t.slice(5, 7));
    if (/(?:pichh?l[ae]|last|previous|gaye)\s+(?:mahin[ae]|month)|पिछले\s+मही/i.test(q)) { const p = new Date(Date.UTC(y0, +t.slice(5, 7) - 2, 1)); return mon(p.getUTCFullYear(), p.getUTCMonth() + 1); }
    if (/(?:is|iss|this)\s+(?:haft[ae]|week)|इस\s+ह[फफ़]़?्?त/i.test(q)) return { from: add(t, -7), to: add(t, -1), by: "week" };
    if (/(?:pichh?l[ae]|last|previous)\s+(?:haft[ae]|week)|पिछले\s+ह[फफ़]़?्?त/i.test(q)) return { from: add(t, -14), to: add(t, -8), by: "week" };
    const one = K().dateIn(q); if (one) return { from: one, to: one, by: "day" };
    if ((m = new RegExp("(?:^|[^A-Za-z\\u0900-\\u097F])" + MRE + "(?![A-Za-z\\u0900-\\u097F])(?:[\\s,-]*(20\\d\\d))?", /\bmay\b/.test(q) ? "" : "i").exec(q))) { const mo = mOf(m[1]); return mon(yr(mo, m[2]), mo); }
    return null;
  }
  const span = p => p.from === p.to ? dm(p.from) : dm(p.from) + " to " + dm(p.to), days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

  /* ===================== the data, as short lines ===================== */
  const thisMonth = () => { const t = K().today(); return { from: t.slice(0, 8) + "01", to: t }; };
  async function tat(p) {
    if (!window.tatData) return "TAT: NOT FOUND (its page is not loaded)"; p = p || thisMonth(); const D = await tatData(); let V = D.list.filter(r => r.inIso >= p.from && r.inIso <= p.to), none = "";
    // 28-Dec-2026 (user's screenshot): the file ended before the month asked for: say up to which date it goes and give its newest month
    if (!V.length && D.last && p.from > D.last) { none = `NOT FOUND: the TAT Excel has no vehicle of ${span(p)}; its last vehicle came in on ${dm(D.last)}. Tell the user this first and that the newer weighbridge data must be added to the Excel. Then give the newest month in the file:`; const m = D.last.slice(0, 7); p = { from: m + "-01", to: D.last }; V = D.list.filter(r => r.inIso.slice(0, 7) === m); }
    const hd = `TAT, vehicles in ${span(p)}, file ${D.name} (vehicles from ${dm(D.first)} to ${dm(D.last)}). Target Lumps / Fines 8 h, Scrap 6 h. Every % is of all vehicles of the line.`;
    if (!V.length) return hd + "\nNOT FOUND: no vehicle of these dates in the file."; const row = (n, L) => { const s = D.stats(L); return `${n}: ${s.n} vehicles, within TAT ${s.within} (${pc(s.pWithin)}), over TAT ${s.over} (${pc(s.pOver)}); reasons of the over ones: came at night ${s.lNight}, breakdown / no space in yard ${s.lYard}, complaint (debit note) ${s.xdn}, quality issue (Scrap) ${s.lQual}; average TAT without complaint vehicles ${s.avg == null ? "NOT FOUND" : f2(s.avg) + " h"}`; };
    const M = [...new Set(V.map(r => r.mat))]; return (none ? [none] : []).concat([hd], D.warn ? ["⚠️ " + D.warn] : [], M.length > 1 ? [row("All", V)] : [], M.map(m => row(m, V.filter(r => r.mat === m)))).join("\n");
  }
  async function aop() {
    if (!window.aopAlertData) return "AOP: NOT FOUND (its page is not loaded)"; const D = await aopAlertData(); if (!D) return "AOP: NOT FOUND (no Next FY AOP (WIP) file in OneDrive)";
    const it = x => `${x.name} ${pc(D.pct(x))} (used ${f2(x.used)} of ${f2(x.bud)} ${x.um})`, few = (n, L, f) => `${n}: ${L.length}${L.length ? " - " + L.slice(0, 7).map(f || it).join("; ") + (L.length > 7 ? `; and ${L.length - 7} more` : "") : ""}`;
    return [`AOP budget of this FY, file ${D.name}, consumption till ${D.till ? D.till.label : "NOT FOUND"}, ${D.items.length} items.`, few("Used 100 % or more of the budget quantity", D.over), few("Used 80 to 100 %", D.warn), few("Will cross the budget by March", D.will, x => `${x.name} (used ${f2(x.used)} + expected ${f2(x.est)}, budget ${f2(x.bud)} ${x.um})`), `Used without any budget: ${D.noBud.length}`, few("To be indented till March", D.ind, x => `${x.name} ${f2(x.short)} ${x.um}`)].join("\n");
  }
  async function stock(p) {
    if (typeof psvGetRecord !== "function") return "Physical stock: NOT FOUND"; const tok = await getToken(); let ym = p ? p.to.slice(0, 7) : K().today().slice(0, 7), rec = null; const asked = ym;
    for (let i = 0; i < (p ? 1 : 3) && !rec; i++) { if (i) { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 2, 1)); ym = d.toISOString().slice(0, 7); } rec = await psvGetRecord(tok, ym); }
    if (!rec) return `Physical stock verification of ${asked}${p ? "" : " and the two months before"}: NOT FOUND (not saved in the app)`;
    const keep = psvState, out = [], L = []; try { psvState = psvApplyRecord(JSON.parse(JSON.stringify(rec)), ym);
      PSV_SECTIONS.forEach(sec => { let n = 0, D = 0, G = 0, un = 0; psvSectionItems(sec).forEach(item => { const r = psvCalc(sec, item, psvSt(sec, item)); if (r.F == null) { if (r.D) un++; return; } n++; D += r.D || 0; G += r.G; L.push({ n: psvLabel(item), D: r.D, G: r.G, H: r.H, F: r.F - r.E }); });
        out.push(`${sec.nature}: ${n} item(s) counted, ERP ${f3(D)} MT, gap ${f3(G)} MT${D ? ` (${pc(G / D * 100)})` : ""}${un ? `, ${un} item(s) with ERP stock but no physical entry` : ""}`); }); } finally { psvState = keep; }
    L.sort((a, b) => Math.abs(b.G) - Math.abs(a.G)); return [`Physical stock verification ${ym}, verified on ${rec.date ? dm(rec.date) : "NOT FOUND"}. Gap = physical - ERP (receipt / issue after the ERP report taken out).`].concat(out, ["Biggest gaps: " + (L.filter(x => Math.abs(x.G) >= 0.0005).slice(0, 6).map(x => `${x.n}: ERP ${x.D == null ? "NOT FOUND" : f3(x.D)}, physical ${f3(x.F)}, gap ${f3(x.G)} MT${x.H == null ? "" : " (" + pc(x.H * 100) + ")"}`).join("; ") || "none")]).join("\n");
  }
  const grn = async () => "GRN: the app keeps no GRN figures (they are only in the ERP), so any GRN quantity or count is NOT FOUND here. The app can start GRN Multi: ERP tile, GRN Multi (all pending raw material weighbridge slips of the last 30 days).";
  // ---- F&O: only calls that are shown and sent (⭐⭐⭐ stocks, 🎯 Nifty); options that passed only the first step are no calls
  const isCall = e => !!(e.ts || e.nx), hm = t => new Date(t * 1000 + 198e5).toISOString().slice(11, 16);
  async function fno(p) {
    const F = window.mzFno && mzFno._bt; if (!F) return "F&O: NOT FOUND (its page is not loaded)"; const t = K().today(); p = p || { from: t, to: t }; const A = F.logLoad().filter(e => e.day >= p.from && e.day <= p.to), C = A.filter(isCall).sort((a, b) => a.t - b.t), nat = F.native(), out = [`F&O calls ${span(p)} (paper trading only, no real order is ever sent).`];
    const res = e => { const n = F.netOf(e); return F.isDone(e) ? (n == null ? `${e.status}, result NOT FOUND` : `${e.status === "T2" ? "TARGET 1:2" : e.status}, ${rs(n)} for 1 lot after charges`) : (e.status || "NOT FOUND"); };
    if (!nat && !A.length) out.push("Calls: NOT FOUND on this device (the F&O log is kept by the Moltrix phone app)"); else { const nx = C.filter(e => e.nx), st = C.filter(e => e.ts), sum = (n, L) => { const V = L.filter(e => F.isDone(e)).map(F.netOf).filter(v => v != null), un = L.filter(e => F.isDone(e) && F.netOf(e) == null).length; return `${n}: ${L.length} call(s), closed ${V.length}, in profit ${V.filter(v => v > 0).length}, total ${V.length ? rs(V.reduce((a, v) => a + v, 0)) : "₹0"} for 1 lot each${un ? `, result NOT FOUND ${un}` : ""}`; };
      out.push(sum("⭐⭐⭐ Stocks", st), sum("🎯 Nifty", nx)); C.slice(-8).forEach(e => out.push(`- ${dm(e.day)} ${hm(e.t)} ${e.sym} ${e.strike} ${e.type}: entry ${f2(e.entry)}, SL ${f2(e.sl)}, target ${f2(e.t2)}; ${res(e)}${/^SL/.test(e.status || "") ? " (the premium fell to the SL; the app does not record why the market turned)" : ""}${e.nm != null && isFinite(e.nm) ? `; Nifty ${f2(e.nm)} % with the call at entry` : ""}`)); if (C.length > 8) out.push(`(the newest 8 of ${C.length} are listed)`);
      const pk = new Set(A.filter(e => !isCall(e) && !C.some(c => c.day === e.day && c.sym === e.sym && c.strike === e.strike && c.type === e.type)).map(e => e.day + e.sym + e.strike + e.type)).size; if (pk) out.push(`${pk} option(s) reached the log but failed the full check: these are NOT calls and were not sent or bought.`); }
    const T = window.mzPaper && mzPaper._test; if (nat && T) { const B = T.load(), P = B.p.filter(x => x.day >= p.from && x.day <= p.to), s = T.sums(P), O = P.filter(x => !x.done), S = B.s.filter(x => x.day >= p.from && x.day <= p.to && !x.h); out.push(`Paper robot (${B.c.on ? "ON" : "OFF"}, play money): ${P.length} trade(s), closed ${s.n}, in profit ${s.win}, result ${rs(s.tot)} after charges, open ${O.length}${s.nf ? `, selling price NOT FOUND ${s.nf}` : ""}`); if (S.length) out.push("Not bought: " + S.slice(-5).map(x => `${x.s || "NIFTY"} ${x.k} ${x.y}: ${x.why}`).join("; ")); } else out.push("Paper robot: NOT FOUND on this device (it runs in the phone app)");
    const M = F.MNY.get(); out.push(`My money: ₹${M.m.toLocaleString("en-IN")}, ${M.r > 0 ? `risk of one call ${M.r} %` : `up to ${M.s0 || M.s} % in one call, no risk % set`}.`);
    out.push(`Rules. Stocks: all 10 checks, Nifty 0.5 % or more with the call, the share's index not against it, only the first ${F.stDay} calls of a day, SL 10-15 %. Nifty: 7 of 8 checks, 10:00-14:00, SL 5-15 %. Both: SL is not moved, sold at 1:2, at the SL or at 15:15.`);
    try { const b = window.mzIxBt && mzIxBt.fixed("N", "1"), c = window.mzStBt && mzStBt.ready() && mzIxBt.fixed("S", "1"); [["Nifty", b], ["Stocks", c]].forEach(([n, x]) => { if (x) out.push(`Backtest 1 year, ${n}: ${x.n} calls, in profit ${x.win}, total ${rs(x.tot)}. A past result, no promise.`); }); } catch (e) {}
    out.push("Not proven yet: too few live paper calls. Give no advice to trade real money."); return out.join("\n");
  }
  async function production(p) { const y = K().addDays(K().today(), -1); p = p || { from: y, to: y }; const r = await K().getProduction(p.from, p.to), D = r.days; return [`Production ${span(p)} (Dashboard, Total row), MT: ${r.total_heats} heats, Total Prod ${f3(r.total_prod_mt)}.` + (r.files_not_found.length ? " Files NOT FOUND: " + r.files_not_found.join(", ") : "")].concat(D.length ? D.slice(-12).map(d => `${dm(d.date)}: ${d.heats} heats, prod ${d.total_prod_mt}, hot charging ${d.hot_charging_mt}, bypass ${d.bypass_mt}, RHF ${d.rhf_mt}, hot out ${d.hot_out_mt}${d.note ? " (" + d.note + ")" : ""}`) : ["NOT FOUND: no day of these dates"], D.length > 12 ? [`(the last 12 of ${D.length} days are listed)`] : []).join("\n"); }
  async function offspec(p) { const y = K().addDays(K().today(), -1); p = p || { from: y, to: y }; const r = await K().getOffspec(p.from, p.to); return `Off-spec ${span(p)}: ${r.offspec_count} of ${r.heats_scanned} heats.` + (r.offspec.length ? "\n" + r.offspec.slice(0, 15).map(h => `${h.heat} (${dm(h.date)}): ${h.issues}`).join("\n") + (r.offspec_count > 15 ? `\n(15 of ${r.offspec_count} are listed)` : "") : "") + (r.files_not_found.length ? "\nFiles NOT FOUND: " + r.files_not_found.join(", ") : ""); }
  const pending = async p => "Heats pending in the ERP:\n" + await K().pendingHeats(p && p.from === p.to ? p.from : "", false);

  // ---- 4. what changed together: these days against as many days before them
  const MET = [["s", "S %"], ["p", "P %"], ["c", "C %"], ["mn", "Mn %"]];
  function pearson(X, Y) { const n = X.length; if (n < 8) return null; const a = avg(X), b = avg(Y); let xy = 0, xx = 0, yy = 0; X.forEach((x, i) => { xy += (x - a) * (Y[i] - b); xx += (x - a) ** 2; yy += (Y[i] - b) ** 2; }); return xx < 1e-12 || yy < 1e-12 ? null : xy / Math.sqrt(xx * yy); }
  async function why(p) {
    const t = K().today(), add = K().addDays; p = p || { from: add(t, -7), to: add(t, -1) }; if (p.from === p.to) p = { from: add(p.to, -6), to: p.to, one: p.to }; const n = days(p.from, p.to), b = { from: add(p.from, -n), to: add(p.from, -1) }, H = await K().heatsIn(b.from, p.to), RM = {}, bad = [];
    for (let ym = b.from.slice(0, 7); ym <= p.to.slice(0, 7); ym = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1)).toISOString().slice(0, 7)) { try { if (!window.rmqDays) throw new Error("page not loaded"); (await rmqDays(ym)).forEach(d => { RM[d.date] = d; }); } catch (e) { bad.push(ym + ": " + errT(e)); } }
    const inP = (d, q) => d >= q.from && d <= q.to, num = v => typeof v === "number" && v > 0, side = q => { const h = H.heats.filter(x => inP(x.date, q)), R = Object.values(RM).filter(d => inP(d.date, q)), tot = R.reduce((a, d) => a + d.tot, 0), D = H.days.filter(d => inP(d.date, q) && d.heats), o = { n: h.length, off: h.filter(x => K().offOf(x)).length, rd: R.length, mix: {}, mt: D.reduce((a, d) => a + d.total_prod_mt, 0), pd: new Set(D.map(d => d.date)).size };
      MET.forEach(([m]) => { o[m] = avg(h.map(x => x[m]).filter(num)); }); HEAT_CONSUMPTION_ITEMS.forEach(it => { o.mix[it.key] = tot ? R.reduce((a, d) => a + d.mix[it.key] / 100 * d.tot, 0) / tot * 100 : null; }); return o; };
    const a = side(p), z = side(b), out = [`Comparison: A = ${span(p)} (${a.n} heats), B = the ${n} days before, ${span(b)} (${z.n} heats).`]; if (!a.n || !z.n) return out[0] + "\nNOT FOUND: one of the two has no heat with data, so nothing can be compared.";
    out.push("Average per heat, B to A: " + MET.map(([m, l]) => `${l} ${z[m] == null ? "NOT FOUND" : f3(z[m])} to ${a[m] == null ? "NOT FOUND" : f3(a[m])}`).join("; ") + `; off-spec ${z.off} (${pc(z.off / z.n * 100)}) to ${a.off} (${pc(a.off / a.n * 100)})`, `Production, B to A: ${f2(z.mt)} to ${f2(a.mt)} MT; per heat ${f2(z.mt / z.n)} to ${f2(a.mt / a.n)} MT; heats a day ${z.pd ? f2(z.n / z.pd) : "NOT FOUND"} to ${a.pd ? f2(a.n / a.pd) : "NOT FOUND"}`);
    if (a.rd && z.rd) { const C = HEAT_CONSUMPTION_ITEMS.map(it => ({ l: it.label, a: a.mix[it.key], b: z.mix[it.key] })).filter(x => Math.abs(x.a - x.b) >= 0.5).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 6); out.push(`Raw material share in the RM mix, B to A (${z.rd} and ${a.rd} days with consumption): ` + (C.length ? C.map(x => `${x.l} ${pc(x.b)} to ${pc(x.a)}`).join("; ") : "no share changed by 0.5 point or more"));
      const DQ = {}; H.heats.forEach(h => { (DQ[h.date] = DQ[h.date] || []).push(h); }); const R = []; HEAT_CONSUMPTION_ITEMS.forEach(it => MET.slice(0, 3).forEach(([m, l]) => { const X = [], Y = []; Object.keys(DQ).forEach(d => { const y = avg(DQ[d].map(h => h[m]).filter(num)); if (RM[d] && y != null) { X.push(RM[d].mix[it.key]); Y.push(y); } }); const r = pearson(X, Y); if (r != null && Math.abs(r) >= 0.5) R.push({ t: `on days with more ${it.label}, ${l} was ${r > 0 ? "higher" : "lower"} (r ${r.toFixed(2)}, ${X.length} days)`, r }); }));
      out.push("Day by day: " + (R.length ? R.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 4).map(x => x.t).join("; ") : "no raw material moved clearly with S, P or C (or fewer than 8 days)")); } else out.push("Raw material mix: NOT FOUND for " + (!a.rd ? "A" : "B") + (bad.length ? " (" + bad.join("; ").slice(0, 200) + ")" : ""));
    const W = m => H.heats.filter(x => inP(x.date, p) && num(x[m])).sort((x, y) => y[m] - x[m]).slice(0, 3).map(x => `${x.heat} ${f3(x[m])}`).join(", "); out.push(`Highest in A: S ${W("s") || "NOT FOUND"}; P ${W("p") || "NOT FOUND"}; C ${W("c") || "NOT FOUND"}`, "Things that changed together are a clue, not proof of the cause: say so. The user decides the cause."); return out.join("\n");
  }

  /* ===================== which data a question needs ===================== */
  const QUAL = /sulph?ur|phosph|carbon|mangan|chemis|off[\s-]*spec|quality|(?:^|[^A-Za-z&])(?:S|P|C|Mn)(?![A-Za-z&])|सल्फर|फॉस्फ|फास्फ|कार्बन|मैंगनीज|केमिस्ट|क्वालिटी|ऑफ[\s-]*स्पेक/, WHY = /\b(?:kyu|kyun|kyon|kyoon|why|reason|wajah|vajah|karan|cause)\b|क्यों|क्यूँ|वजह|कारण/i;
  const TOP = [
    ["tat", tat, q => /\btat\b|turn[\s-]*around|टीएटी|टैट/i.test(q)], ["aop", aop, q => /\baop\b|\bbudget\b|बजट|एओपी/i.test(q)],
    ["stock", stock, q => /physical\s*stock|stock\s*verif|\bpsv\b|फ[़]?िज[़]?िकल\s*स्टॉक|भौतिक\s*स्टॉक/i.test(q)], ["grn", grn, q => /\bgrn\b|जीआरएन/i.test(q)],
    ["fno", fno, q => /f\s*&\s*o\b|\bf\s*(?:and|n)\s*o\b|\bfno\b|\boptions?\b(?!\s+(?:hai|dijiye|do)\b)|paper\s*(?:robot|trad)|\bnifty\b|\bbacktest|stocks?\s+strategy|\b(?:trading|trades?)\b|\bcalls?\b(?=.*\b(?:aa?yi|bani|bane|today|aaj|kal|profit|loss|sl|kitn|month|mahin|result))|\bsl\b|एफ\s*एंड\s*ओ|निफ्टी|ऑप्शन|ट्रेड|पेपर\s*रोबोट/i.test(q)],
    ["why", why, q => WHY.test(q) && (QUAL.test(q) || /\b(?:s|p|mn)\b.{0,12}(?:badh|kam|high|low|zyada|jyada|up|down)|production|utpadan|उत्पादन|प्रोडक्शन/i.test(q)) && !/\btat\b/i.test(q)],
    ["production", production, q => /\bproduction\b|\butpadan\b|उत्पादन|प्रोडक्शन/i.test(q)], ["offspec", offspec, q => /off[\s-]*spec|ऑफ[\s-]*स्पेक/i.test(q)], ["pending", pending, q => /(?:baa?ki|bachi|bache|pending|remaining|बाकी|बची|बचे)/i.test(q) && /(?:erp|ईआरपी|heats?|हीट)/i.test(q)]];
  const topics = q => { let L = TOP.filter(x => x[2](q)).map(x => x[0]); if (L.includes("why")) L = L.filter(x => x !== "production" && x !== "offspec"); return L; };
  // the app has its own tools for these; they are read in advance only in a question with several parts (fewer rounds for the free AI)
  const OWN = ["production", "offspec", "pending"], run = async (n, p) => { const x = TOP.find(y => y[0] === n); try { return await x[1](p); } catch (e) { return n + ": could not be read (" + errT(e) + "), so NOT FOUND"; } };
  // Hindi typed in Roman letters; "do", "me", "is", "the" ... are English words too and do not count
  const hindi = q => /[\u0900-\u097F]/.test(q) || /\b(?:kya|kyu|kyun|kyon|kitn[aei]|kaun\w*|kais[aei]|kahan|kab|hai|hain|hua|hui|hue|tha|thi|mahin[ae]|haft[ae]|aaj|kal|parso|raha|rahi|rahe|gaya|gayi|gaye|batao|bataiye|bata|dikha\w*|kholo|khol\w*|kar[oie]\w*|kijiye|dijiye|nahi|nahin|aur|mer[aei]|andar|upar|baa?ki|bachi|bache|zyada|jyada|badh\w*|ghat\w*|subah|wal[aei]|yaa?d|bhool|mein|ka|ki|ke)\b/i.test(q);
  const MARK = "\n\n[From the app, not typed by the user]\n";
  async function context(q, attached) {
    let L = topics(q); if (L.every(x => OWN.includes(x)) && L.length < 2) L = []; if (attached) L = []; const p = period(q), N = mem(), data = []; for (const n of L.slice(0, 5)) data.push([n, await run(n, p)]);
    let room = 4850 - Math.min(q.length, 1500) - MARK.length; const note = N.length ? "Notes the user asked you to keep: " + N.map(x => x.x).join(" | ").slice(0, attached ? 300 : 900) + "\n" : "", how = (hindi(q) ? "Reply in Hindi, in Devanagari script. " : "") + "For you only, never write this to the user or tell him to do it: when you need more figures, yourself call app_features with the query 'DATA <what> <from> <to>' (dates YYYY-MM-DD); what = tat, aop, stock (physical stock verification), fno (calls, paper robot, rules), why (S / P / C / off-spec / RM mix against the days before), production, offspec, pending (ERP).";
    if (attached) return { text: note || hindi(q) ? MARK + note + (hindi(q) ? "Reply in Hindi, in Devanagari script." : "") : "", data }; room -= note.length + how.length + 90; const each = data.length ? Math.floor(room / data.length) : 0, body = data.map(([n, t]) => t.length > each ? t.slice(0, each - 60) + " …(cut: ask DATA " + n + " alone for the rest)" : t).join("\n\n");
    return { text: MARK + note + (body ? "Figures read just now, answer from them:\n" + body + "\n" : "") + how, data };
  }
  async function dataQuery(s) { const m = /^\s*data\s+([a-z]+)(?:\s+(\d{4}-\d{2}-\d{2}))?(?:\s*(?:to|\s|-)\s*(\d{4}-\d{2}-\d{2}))?/i.exec(s); if (!m) return null; const n = m[1].toLowerCase(); if (!TOP.some(x => x[0] === n)) return { error: "what must be one of: " + TOP.map(x => x[0]).join(", ") }; let p = m[2] ? { from: m[2], to: m[3] || m[2] } : null; if (p && p.from > p.to) p = { from: p.to, to: p.from }; return { data: await run(n, p) }; }

  /* ===================== 6. long jobs: the brain reads only the last 24 messages of 5,000 characters ===================== */
  function forBrain(H) {
    let u = H.length - 1; while (u >= 0 && H[u].role !== "user") u--; if (u < 0) return H; const T = H.slice(u); if (T.length <= 16) { let i = Math.max(0, H.length - 22); while (i < u && H[i].role !== "user") i++; return H.slice(i); }
    let c = T.length - 12; while (c < T.length && !(T[c].role === "assistant" && T[c].tool_calls)) c++; if (c >= T.length) return T.slice(0, 1).concat(T.slice(-1)); const done = [], name = {}; T.slice(1, c).forEach(m => { (m.tool_calls || []).forEach(x => { name[x.id] = x.function.name + " " + String(x.function.arguments || "").slice(0, 80); }); if (m.role === "tool") done.push((name[m.tool_call_id] || "tool") + " → " + m.content.slice(0, 160)); });
    const txt = "\n\n[Steps already done for this request]\n" + done.join("\n").slice(-1500); return [{ role: "user", content: T[0].content.slice(0, 4950 - txt.length) + txt }].concat(T.slice(c));
  }
  // a finished question keeps only its own words; its figures are read again when asked again
  const bare = s => { const i = s.indexOf(MARK); return i < 0 ? s : s.slice(0, i); };
  const histKey = () => "kvTalk:" + who();
  const keepTalk = H => { if (who()) set(histKey(), { d: K().today(), h: H.filter(m => (m.role === "user" || m.role === "assistant") && !m.tool_calls && m.content).map(m => ({ role: m.role, content: bare(m.content).slice(0, 500) })).slice(-6) }); };
  const lastTalk = () => { const x = get(histKey(), null); let h = who() && x && x.d === K().today() && Array.isArray(x.h) ? x.h : []; while (h.length && h[0].role !== "user") h = h.slice(1); return h; };

  /* ===================== 5. the morning brief (no AI) ===================== */
  async function brief(hi) {
    const k = K(), T = (h, e) => hi ? h : e, t = k.today(), y = k.addDays(t, -1), out = [], miss = []; let H = null, D = null, err = "";
    try { H = await k.heatsIn(y, y); D = (await k.getProduction(y, y)).days[0] || null; } catch (e) { err = errT(e); }
    out.push(T(`☀️ ${dm(y)} की ब्रीफ`, `☀️ Brief of ${dm(y)}`));
    if (err) { out.push("⚠️ " + T("Reports फ़ाइल नहीं पढ़ी गई: ", "Reports file not read: ") + err); return { text: out.join("\n"), ok: false, err }; }
    if (!D || !D.heats) { out.push(T("उत्पादन: NOT FOUND (अभी कोई हीट भरी नहीं है)", "Production: NOT FOUND (no heat filled yet)")); return { text: out.join("\n"), ok: false }; }
    out.push(T(`उत्पादन: ${f3(D.total_prod_mt)} MT, ${D.heats} हीट`, `Production: ${f3(D.total_prod_mt)} MT, ${D.heats} heats`), T("हॉट चार्जिंग", "Hot charging") + ` ${f3(D.hot_charging_mt)} · RHF ${f3(D.rhf_mt)} · ` + T("हॉट आउट", "Hot out") + ` ${f3(D.hot_out_mt)} MT`);
    const h = H.heats, off = h.filter(x => k.offOf(x)), noChem = h.filter(x => !(x.c > 0) || !(x.s > 0) || !(x.p > 0)); out.push(off.length ? T("ऑफ-स्पेक: ", "Off-spec: ") + off.length + " - " + off.slice(0, 6).map(x => `${x.heat} ${k.offOf(x).replace(/ \(max [\d.]+\)/g, "")}`).join("; ") + (off.length > 6 ? ` +${off.length - 6}` : "") : T("ऑफ-स्पेक: कोई नहीं", "Off-spec: none") + (noChem.length ? T(" (भरी हुई हीट में)", " (of the heats filled)") : ""));
    if (noChem.length) miss.push(T("केमिस्ट्री: ", "Chemistry: ") + noChem.slice(0, 8).map(x => x.heat).join(", ") + (noChem.length > 8 ? ` +${noChem.length - 8}` : "")); if (!(D.total_prod_mt > 0)) miss.push(T("पीस / उत्पादन", "Pieces / production")); if (!(D.hot_out_mt > 0)) miss.push(T("हॉट आउट", "Hot out"));
    try { if (window.rmqDays && !(await rmqDays(y.slice(0, 7))).some(d => d.date === y)) miss.push(T("RM खपत", "RM consumption")); } catch (e) { out.push("⚠️ " + T("RM खपत नहीं पढ़ी गई", "RM consumption not read")); }
    out.push(miss.length ? T("⚠️ खाली है: ", "⚠️ Empty: ") + miss.join(" · ") : T("✓ केमिस्ट्री, उत्पादन, हॉट आउट और RM खपत भरे हैं", "✓ Chemistry, production, hot out and RM consumption are filled"));
    try { out.push(T("ERP में बाकी:", "Pending in the ERP:"), await k.pendingHeats(y, hi)); } catch (e) { out.push(T("ERP में बाकी: NOT FOUND", "Pending in the ERP: NOT FOUND")); }
    return { text: out.join("\n"), ok: !miss.length };
  }
  function quiet(text) { const b = K().say(text.split("\n")[0], false); if (b) { b.textContent = text; const c = document.getElementById("kashviChat"); if (c) c.scrollTop = c.scrollHeight; } }
  // once a day at the first opening after 06:00; when something was still empty, once more after 11:00 (the day's report is complete by then)
  let running = false;
  async function morning() {
    try { if (running || !K() || !who() || accountRole(account) !== "owner" || document.body.classList.contains("userMode") || get("kvBriefOff", 0) || document.visibilityState !== "visible") return; } catch (e) { return; }
    const now = new Date(Date.now() + 198e5), hr = now.getUTCHours(), t = K().today(), S = get("kvBrief:" + who(), {}); if (hr < 6 || S.d === t && (S.ok || S.late || hr < 11)) return; if (S.tryAt && Date.now() - S.tryAt < 30 * 6e4) return; running = true;
    try { set("kvBrief:" + who(), Object.assign({}, S, { tryAt: Date.now() })); const hi = typeof uiLang === "function" && uiLang() === "hi", r = await brief(hi); if (r.err) return; const same = S.d === t && S.text === r.text; set("kvBrief:" + who(), { d: t, ok: r.ok, late: hr >= 11, text: r.text, seen: same ? S.seen : 0 }); if (same) return;
      const L = r.text.split("\n"); addNotification(L.slice(0, 6).join(" · ").slice(0, 400), "☀️"); if (typeof phoneNotify === "function") phoneNotify(L[0], L.slice(1, 7).join("\n")); if (document.body.classList.contains("kashviOpen")) show(); } catch (e) { try { if (window.mzErr) mzErr("Kashvi brief", errT(e)); } catch (x) {} } finally { running = false; }
  }
  function show() { const S = get("kvBrief:" + who(), {}); if (!who() || S.d !== K().today() || S.seen || !S.text || get("kvBriefOff", 0)) return; S.seen = 1; set("kvBrief:" + who(), S); quiet(S.text); }
  setTimeout(morning, 25000); setInterval(morning, 10 * 6e4); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(morning, 8000); });
  window.kashviMore = { local, topics, context, dataQuery, forBrain, bare, keepTalk, lastTalk, show, MARK, _test: { hindi, period, brief, morning, mem, isCall, run, pearson } };
})();
