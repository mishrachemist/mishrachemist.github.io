/* ===================== RISK REVIEW TICKER (Market screen, 03-Dec-2026) =====================
   A running news line in Hindi between the header and the four Market tiles: the daily global risk review of the
   V5 PRO sheet (12 factors, score, assessment, evidence) and the Event Gate. The text comes from the India
   dashboard's web app (same link and key the Market tile already uses), ?api=risknews - put into Hindi there.
   Shown only while the four tiles are shown; read again every 30 minutes; the last copy is kept for a quick start. */
(function riskTicker() {
  const $ = id => document.getElementById(id);
  const box = $("rkTicker"), run = $("rkRun"), nav = $("marketSubNav"), sec = $("section-marketdash");
  if (!box || !run || !nav || !sec) return;
  const LS = "rkTickerData", EVERY = 30 * 60000;
  let data = null, at = 0, busy = false, lastSig = "";
  try { const c = JSON.parse(localStorage.getItem(LS) || "null"); if (c && c.d && c.d.items) { data = c.d; at = c.at || 0; } } catch (e) {}
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  function link() {   // the India dashboard link this device already uses for the Market tile
    let u = "";
    try { u = localStorage.getItem("marketDashUrl") || ""; } catch (e) {}
    if (!u) { try { u = (JSON.parse(localStorage.getItem("mktDashShared") || "{}") || {}).ind || ""; } catch (e) {} }
    return /^https:\/\/script\.google(usercontent)?\.com\/.+\/exec\?/.test(u) ? u : "";
  }
  const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso.split("-").reverse().join("-") : (iso || "");
  function gateHi(g) {
    if (!g) return "";
    if (/shock|freeze/i.test(g)) return "🔴 इवेंट गेट: भू-राजनीतिक / नीति झटका (फ़्रीज़ - नई खरीद नहीं)";
    if (/clear|normal/i.test(g)) return "🟢 इवेंट गेट: सामान्य";
    return "🟡 इवेंट गेट: " + g;
  }
  function draw() {
    const shown = !!(data && data.items && data.items.length);
    box.classList.toggle("hidden", !shown || nav.classList.contains("hidden"));
    if (!shown) return;
    const sig = JSON.stringify([data.date, data.gate, data.items.map(x => x.evHi)]);
    if (sig === lastSig) { requestAnimationFrame(speed); return; }
    lastSig = sig;
    const parts = [`🌐 वैश्विक जोखिम समीक्षा · ${esc(dmy(data.date))}` + (data.pillar != null ? ` · जोखिम स्कोर ${esc(data.pillar)}/100` : "")];
    const g = gateHi(data.gate); if (g) parts.push(esc(g));
    data.items.forEach(x => parts.push(`<b>${esc(x.icon)} ${esc(x.nameHi)}</b>: ${esc(x.wordHi)} (${esc(x.score)}/10)` +
      (x.changed ? ` <span class="rkChg">⚠️ बदला ${esc(x.changed)}</span>` : "") + ` - ${esc(x.evHi)}`));
    const one = parts.map(p => `<span class="rkItem">${p}</span>`).join('<span class="rkSep" aria-hidden="true">✦</span>');
    run.innerHTML = `<span class="rkSet">${one}<span class="rkSep" aria-hidden="true">✦</span></span><span class="rkSet" aria-hidden="true">${one}<span class="rkSep">✦</span></span>`;
    requestAnimationFrame(speed);
  }
  // speed: about 15 px per second, whatever the length (03-Dec-2026: 70, 28 and 16 were too fast to read, 9 and 12 a little slow). The width can
  // only be measured while the line is on screen - in the phone app it was first drawn hidden (width 0), which gave
  // the 150 s minimum for the whole long line, i.e. a fast run; so it is measured again each time it is shown.
  let lastW = 0;
  function speed() {
    if (box.classList.contains("hidden")) return;
    const w = run.firstElementChild ? run.firstElementChild.scrollWidth : 0;
    if (!w || Math.abs(w - lastW) < 2) return;
    lastW = w;
    run.style.animationDuration = Math.max(60, Math.round(w / 15)) + "s";
  }
  if (window.ResizeObserver) new ResizeObserver(() => speed()).observe(run);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) requestAnimationFrame(speed); });
  async function load(force) {
    if (busy) return;
    const u = link();
    if (!u) { draw(); return; }
    if (!force && data && Date.now() - at < EVERY) { draw(); return; }
    busy = true;
    try {
      const r = await fetch(u + "&api=risknews", { cache: "no-store" });
      const d = await r.json();
      if (d && Array.isArray(d.items) && d.items.length) {
        data = d; at = Date.now();
        try { localStorage.setItem(LS, JSON.stringify({ d, at })); } catch (e) {}
      }
    } catch (e) { /* no network / no access: the last copy (if any) keeps running */ }
    busy = false; draw();
  }
  // shown with the four tiles only; read when the Market screen opens and every 30 min while it is open
  const visible = () => !sec.classList.contains("hidden") && !nav.classList.contains("hidden");
  new MutationObserver(() => { draw(); if (visible()) load(false); }).observe(nav, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(() => { if (visible()) load(false); }).observe(sec, { attributes: true, attributeFilter: ["class"] });
  setInterval(() => { if (visible() && !document.hidden) load(true); }, EVERY);
  // touch / mouse pauses the line so it can be read
  const pause = on => run.classList.toggle("rkPaused", on);
  box.addEventListener("pointerdown", () => pause(true));
  ["pointerup", "pointercancel", "pointerleave"].forEach(ev => box.addEventListener(ev, () => pause(false)));
  draw();
  if (visible()) load(false);
  window.mzRiskTicker = { load, draw };
})();
