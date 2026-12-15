/* 13-Dec-2026: Share → Moltrix (Android app). A photo / Excel / PDF shared from WhatsApp, Gallery or Files comes here
   (MoltrixApp.takeShared); a sheet asks where it goes, opens that screen and hands the file to its own upload box -
   the same as choosing the file there. Also ☰ → "📲 App update" (MoltrixApp.checkUpdate). */
(function () {
  if (!window.MZ_NATIVE) return;
  const $ = id => document.getElementById(id);
  const signedIn = () => { try { return typeof account !== "undefined" && !!account; } catch (e) { return false; } };
  const click = el => { if (el) { el.click(); return true; } return false; };
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // where a shared file can go: kind, label, tile, inner tile, the upload box (input) there
  const T = [
    { k: "img", l: "🔬 SPECTRO - read the burn values from the photo", sec: "reports", sub: ["subreport", "crm"], inp: "crmPhotoA" },
    { k: "img", l: "🚛 Raw Material / Scrap Entry - fill from the photo", sec: "whatsapp", sub: ["subwhatsapp", "rawmaterial"], inp: "rmPhotoInput" },
    { k: "img", l: "🛒 Indent / Requisition - read from the photo", sec: "erpprod", sub: ["suberp", "indreq"], inp: "irqFile" },
    { k: "img", l: "🧪 Party Test Reports - add", sec: "partyreports", inp: "prtAddFile" },
    { k: "xls", l: "⏱️ TAT - upload the weighbridge Excel", sec: "reports", sub: ["subreport", "tat"], inp: "tatFile" },
    { k: "xls", l: "📑 AOP - import the AOP", sec: "aop", sub: ["subaop", "app"], inp: "aopImportFile" },
    { k: "xls", l: "🛠️ Next FY AOP - import", sec: "aop", sub: ["subaop", "next"], inp: "aopwImportFile" },
    { k: "xls", l: "📊 AOP vs Indent - indent file", sec: "aop", sub: ["subaop", "vs"], inp: "aovIndFile" },
    { k: "xls", l: "📊 AOP vs Indent - consumption file", sec: "aop", sub: ["subaop", "vs"], inp: "aovConsFile" },
    { k: "xls", l: "📊 AOP vs Indent - Minimax list", sec: "aop", sub: ["subaop", "vs"], inp: "aovMmFile" },
    { k: "xls", l: "📝 Physical Stock Verification - import", sec: "stock", sub: ["substock", "psv"], inp: "psvImportFile" },
    { k: "xls", l: "⬆️ ERP Upload - Durgesh", sec: "whatsapp", sub: ["subwhatsapp", "erpupload"], inp: "erpFileInput", pre: () => window._erpTarget && _erpTarget("Durgesh") },
    { k: "xls", l: "⬆️ ERP Upload - M2M", sec: "whatsapp", sub: ["subwhatsapp", "erpupload"], inp: "erpFileInput", pre: () => window._erpTarget && _erpTarget("M2M") },
    { k: "xls", l: "📗 Moltrix Sheet - open the file", sec: "msheet", inp: "msFile" },
    { k: "pdf", l: "📏 Equipment Calibration Log - certificate", sec: "iso9001", sub: ["subiso", "calibration"], inp: "calUploadFile" }
  ];
  function kind(f) {
    const n = (f.name || "").toLowerCase(), t = (f.type || "").toLowerCase();
    if (/^image\//.test(t) || /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/.test(n)) return "img";
    if (/pdf/.test(t) || /\.pdf$/.test(n)) return "pdf";
    if (/sheet|excel|csv/.test(t) || /\.(xlsx|xlsm|xls|csv|ods)$/.test(n)) return "xls";
    return "";
  }
  function toFile(f) {
    const bin = atob(f.b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    let type = f.type || "";
    if (!type || type === "application/octet-stream") {
      const n = (f.name || "").toLowerCase();
      type = /\.xlsx$/.test(n) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : /\.xls$/.test(n) ? "application/vnd.ms-excel" : /\.pdf$/.test(n) ? "application/pdf" : /\.png$/.test(n) ? "image/png" : /\.jpe?g$/.test(n) ? "image/jpeg" : type;
    }
    return new File([u8], f.name || "file", { type });
  }
  let queue = [];
  function sheet() {
    let ov = $("mzShareIn");
    if (!ov) {
      ov = document.createElement("div"); ov.id = "mzShareIn";
      ov.addEventListener("click", e => { if (e.target === ov) next(); });
      document.body.appendChild(ov);
    }
    return ov;
  }
  function next() { queue.shift(); show(); }
  function show() {
    const ov = sheet();
    if (!queue.length) { ov.classList.remove("on"); ov.innerHTML = ""; return; }
    const f = queue[0], k = f.error ? "" : kind(f), list = T.filter(t => t.k === k);
    const more = queue.length > 1 ? ` <span class="mzsiN">(+${queue.length - 1} more)</span>` : "";
    ov.innerHTML = `<div class="mzsiBox"><div class="mzsiHead">📥 Shared to Moltrix${more}</div><div class="mzsiFile">${esc(f.name)}</div>` +
      (f.error ? `<div class="mzsiMsg">Could not read this file: ${esc(f.error)}</div>`
        : list.length ? `<div class="mzsiMsg">Where should it go?</div>` + list.map((t, i) => `<button type="button" class="mzsiBtn" data-i="${T.indexOf(t)}">${esc(t.l)}</button>`).join("")
        : `<div class="mzsiMsg">Moltrix has no place for this kind of file (photos, Excel and PDF only).</div>`) +
      `<button type="button" class="mzsiCancel">${queue.length > 1 ? "Skip this file" : "Cancel"}</button></div>`;
    ov.classList.add("on");
    ov.querySelector(".mzsiCancel").onclick = next;
    ov.querySelectorAll(".mzsiBtn").forEach(b => b.onclick = () => use(T[+b.dataset.i], f));
  }
  function use(t, f) {
    const file = toFile(f);
    sheet().classList.remove("on");
    try { if (typeof closeKashvi === "function") closeKashvi(); } catch (e) {}
    click(document.querySelector('.bottomTabItem[data-tab-action="home"]'));
    click(document.querySelector(`#mainSidebar > .navItem[data-section="${t.sec}"]`) || document.querySelector(`.navItem[data-section="${t.sec}"]`));
    setTimeout(() => {
      if (t.sub) { const p = $("section-" + t.sec); click(p && p.querySelector(`[data-${t.sub[0]}="${t.sub[1]}"]`)); }
      setTimeout(() => {
        const inp = $(t.inp);
        if (!inp) { alert("That screen could not be opened - choose the file there yourself."); next(); return; }
        try { if (t.pre) t.pre(); } catch (e) {}
        try {
          const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files;
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        } catch (e) { alert("Could not hand the file over: " + (e && e.message || e)); }
        setTimeout(next, 1200);   // the next shared file (if any)
      }, 500);
    }, 250);
  }
  window.mzShareIn = function () {
    let s = ""; try { s = (window.MoltrixApp && MoltrixApp.takeShared && MoltrixApp.takeShared()) || ""; } catch (e) {}
    if (!s) return;
    let arr = []; try { arr = JSON.parse(s) || []; } catch (e) {}
    if (!arr.length) return;
    let n = 0;
    const go = () => {   // after sign-in (the uploads need OneDrive)
      const app = $("app");
      if (signedIn() && app && !app.classList.contains("hidden")) { const was = queue.length; queue = queue.concat(arr); if (!was) show(); return; }
      if (++n < 120) setTimeout(go, 500);
    };
    go();
  };
  mzAfterLoad(() => {
    setTimeout(window.mzShareIn, 300);
    // ☰ → 📲 App update (the app also checks by itself every 6 hours) - a menu line like Error Log
    const ref = document.querySelector('.navDrawerItem[data-drawer-action="errlog"]');
    if (ref && window.MoltrixApp && MoltrixApp.checkUpdate && !$("mzAppUpd")) {
      let code = ""; try { code = MoltrixApp.appVersion ? MoltrixApp.appVersion() : ""; } catch (e) {}
      const b = document.createElement("button"); b.type = "button"; b.id = "mzAppUpd"; b.className = "navDrawerItem";
      b.innerHTML = `<span class="navDrawerIcon">📲</span><span>Check for app update${code ? ` <small style="opacity:.6">(app ${esc(code)})</small>` : ""}</span>`;
      b.onclick = () => { try { MoltrixApp.checkUpdate(); } catch (e) {} };
      ref.insertAdjacentElement("afterend", b);
      // 🔔 Instant notifications (Firebase): set up / listening / last message - tap to refresh
      if (MoltrixApp.pushStatus) {
        const st = document.createElement("button"); st.type = "button"; st.id = "mzPushSt"; st.className = "navDrawerItem";
        const t = ms => ms ? new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
        const show = () => {
          let j = {}; try { j = JSON.parse(MoltrixApp.pushStatus() || "{}"); } catch (e) {}
          st._off = !!j.setup && (!j.notify || !j.key);
          const s = !j.setup ? "off (not set up)" : st._off ? "off - tap to turn on" : j.listening ? "on ✅" : "connecting… (tap to check again)";
          st.innerHTML = `<span class="navDrawerIcon">🔔</span><span>Instant notifications: ${esc(s)}<br><small style="opacity:.65">last message: ${esc(t(j.msgAt))}${j.err ? " · " + esc(String(j.err).slice(0, 90)) : ""}</small></span>`;
        };
        show();
        st.onclick = async () => {
          if (st._off && typeof pushEnable === "function") {      // the same as WhatsApp → settings → "🔔 Notify this device…"
            try { await pushEnable(); try { pushShowInfo(); } catch (e) {} }
            catch (e) { alert("Could not turn notifications on: " + (e && e.message || e)); }
          }
          show(); setTimeout(show, 4000);
        };
        b.insertAdjacentElement("afterend", st);
      }
    }
  });
})();
