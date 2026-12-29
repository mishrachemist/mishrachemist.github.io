/* Moltrix ERP app - steps on the Lighthouse ERP page. The app runs tick(mode) every 1.5 s; each tick looks at
   what the ERP shows now and does the next step:
     login page          -> {s:"login"}   (the app then calls login(id, pw))
     Log In Parameters   -> presses OK (Company / Division / Role / Year are already filled by the ERP)
     any other screen    -> Quick Search (🔍) -> search text -> "Open" on the row with the menu code
     the right listing   -> loads erpfill.js -> {s:"need-data"} (the app calls load(json)) -> Start, no Trial
     running / finished  -> {s:"running"} / {s:"done"} with erpfill's own log lines
   If the screen can't be opened within 2 minutes it asks to open it by hand and carries on once it is open. */
(function () {
  if (window.MOLTRIX_DRIVER) return;
  var FILLER = "https://mishrachemist.github.io/erpfill.js";
  var PROD = { search: "production entry", code: "05.02.01.31", name: "Production Entry", title: /^Production Entry Listing/i, loose: /^Production Entry( Listing)?\b/i };
  var T = {
    full: PROD,
    cons: PROD,
    approve: PROD,
    verify: PROD,
    fix: PROD,
    qc: { search: "production qc", code: "07.01.02.01", name: "Production QC", title: /^Production QC \[NQ:QCPRO\]/i, loose: /^Production QC( Listing)?\b/i },
    qcapprove: { search: "production qc", code: "07.01.02.01", name: "Production QC", title: /^Production QC \[NQ:QCPRO\]/i, loose: /^Production QC( Listing)?\b/i },
    m2m: { search: "material transfer", code: "03.03.04.06", name: "Material to Material Transfer", title: /^Material to Material Transfer \[QM:M2M\]/i, loose: /^Material to Material Transfer\b/i },
    req: { search: "store requisition", code: "03.04.02.01", name: "Store Issue Requisition", title: /^Requisition - Store Issue \[NI:REQI\]/i, loose: /^Requisition - Store Issue\b/i },
    // 17-Dec-2026: GRN - Multi Against WB Slip (entry, erpfill mode "grnmulti")
    grnmulti: { search: "03.03.03.05", code: "03.03.03.05", name: "GRN - Multi Against WB Slip", title: /^GRN - Against Multi WB Slip \[GP:GRNI\]/i, loose: /^GRN - Against Multi WB Slip\b/i },
    indent: { search: "purchase requisition", code: "", name: "Purchase Requisition Entry", title: /^Purchase Requisition Listing \[IP:INDI\]/i, loose: /^Purchase Requisition Listing\b/i },
    // 04-Dec-2026: ERP Stock (read only) - the stock report for a From-To period, read from the ERP's own reply
    stock: { search: "stock sheet matrix", code: "03.03.09.11", name: "Stock Sheet Engine (Matrix)", title: /^Stock Sheet Engine Matrix\b/i, loose: /^Stock Sheet Engine Matrix\b/i },
    // 05-Dec-2026: M2M report (read only) - its columns come from the saved report S0024, then From - To, Process Data
    m2mrep: { search: "03.03.04.62", code: "03.03.04.62", name: "Material to Material Transfer Engine", title: /^Material to Material Transfer Engine \[QM:M2M\]/i, loose: /^Material to Material Transfer Engine\b/i },
    // 05-Dec-2026: more read-only ERP "Engine" reports (same screen layout: Date Filter, Saved Reports / Add Column, Process Data)
    prodeng: { search: "05.02.01.61", code: "05.02.01.61", name: "Production Engine", title: /^Production Engine \[QP:/i, loose: /^Production Engine\b/i },
    rmcons: { search: "05.02.01.61", code: "05.02.01.61", name: "Production Engine", title: /^Production Engine \[QP:/i, loose: /^Production Engine\b/i },
    grn: { search: "03.03.03.61", code: "03.03.03.61", name: "GRN Engine", title: /^GRN Engine \[GP:/i, loose: /^GRN Engine\b/i },
    issue: { search: "03.04.03.61", code: "03.04.03.61", name: "Store Issue Engine", title: /^Issue Engine \[QI:/i, loose: /^Issue Engine\b/i }
  };
  // the read-only reports (ERP tile → ERP Stock / M2M report): how each one is made ready and run
  var REP = {
    stock: { label: "ERP Stock", run: /^Show$/i },
    m2mrep: { label: "M2M report", saved: "S0024", run: /^Process Data$/i },   // ("m2m" is the M2M transfer entry)
    prodeng: { label: "ERP Production", saved: "S0026", run: /^Process Data$/i },
    rmcons: { label: "RM Consumption", saved: "S0020", run: /^Process Data$/i },
    // no saved report for these two: the columns are chosen in "+ Add Column" (cleared first, then ticked, Apply this)
    grn: { label: "GRN", run: /^Process Data$/i, cols: ["Voucher Date", "Voucher Number", "Vendor Name", "Item Name", "Vehicle Number", "Challan Number",
      "Party Quantity (UM)", "Accepted Qty (UM)", "Rejected Qty (UM)", "Shortage Qty(UM)", "WB Net Weight"] },
    issue: { label: "Store Issue", run: /^Process Data$/i, cols: ["Voucher Date", "Voucher Number", "Department Name", "Cost/Project Name", "Item Name",
      "Requisition Qty", "Issued Qty (UM)"] }
  };
  var S, SK;
  // true: the app clears the ERP login before every job and logs in again. OFF: the app clears it with
  // WebStorage.deleteAllData() + removeAllCookies(), which wipe the whole APP - also Moltrix's own sign-in, access
  // and settings (29-Nov-2026: on for an hour -> "Access denied" in Moltrix). Not again without a per-site wipe.
  var FRESH_LOGIN = false;
  function reset() { SK = { args: null, phase: "period", t: 0, tries: 0, unlock: 0, savedOk: false, savedClicked: 0, colsOk: false, colsErr: "", colsNote: "", busy: false, showT: 0, n0: 0, res: null, dt: 0 }; S = { loadErr: "", navT0: 0, lastAct: 0, tries: 0, fillerT: 0, loadT: 0, started: false, startT: 0, sawBusy: false, logN: 0, paramsT: 0, paramsT0: 0, divT: 0, divTry: 0, openT: 0, loadingT: 0 }; }
  reset();

  function vis(e) {
    if (!e || !e.getBoundingClientRect) return false;
    var r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    var cs = getComputedStyle(e);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  }
  function onTop(e) {   // really the top thing on the screen (Ionic keeps old pages, e.g. the login page, behind the new one)
    if (!vis(e)) return false;
    var r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    var x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
    var t = document.elementFromPoint(x, y);
    return !!t && (t === e || e.contains(t) || t.contains(e));
  }
  function txt(e) { return String((e && (e.innerText || e.textContent)) || "").replace(/\s+/g, " ").trim(); }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function inPanel(e) { return !!(e && e.closest && e.closest("#mzfPanel")); }
  function click(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: "center" }); } catch (e) {}
    ["pointerdown", "mousedown", "pointerup", "mouseup"].forEach(function (t) {
      try { el.dispatchEvent(new (t.indexOf("pointer") === 0 ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window })); } catch (e) {}
    });
    el.click();
    return true;
  }
  function setVal(inp, v) {
    inp.focus();
    var proto = inp.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(inp, v);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
  }
  function buttons() {
    return Array.prototype.slice.call(document.querySelectorAll("ion-button, button, [role=button], a"))
      .filter(function (b) { return vis(b) && !inPanel(b); });
  }
  function findBtn(re) { return buttons().filter(function (b) { return re.test(txt(b)); })[0] || null; }
  function screenTitle() {   // the shortest text with "[XX:" in it that is really on screen, e.g. "Production QC [NQ:QCPRO]"
    // (Ionic keeps old pages in the page behind the new one - their titles must not count; erpfill's own check once it is loaded)
    if (window.MZF && window.MZF._t && window.MZF._t.screenTitle) { try { return window.MZF._t.screenTitle() || ""; } catch (e) {} }
    var c = Array.prototype.slice.call(document.querySelectorAll("body *")).filter(function (x) {
      if (inPanel(x)) return false;
      var tc = x.textContent || "";
      return tc.length <= 120 && /\[[A-Z]{2}:/.test(tc) && onTop(x);
    });
    c.sort(function (a, b) { return txt(a).length - txt(b).length; });
    return c.length ? txt(c[0]) : "";
  }

  // ---- login ----
  function pwInput() { return Array.prototype.slice.call(document.querySelectorAll("input[type=password]")).filter(onTop)[0] || null; }
  function topBtn(re) { return buttons().filter(function (b) { return re.test(txt(b)) && onTop(b); })[0] || null; }
  function isLogin() { return !!pwInput() && !!topBtn(/^log\s?in$/i); }
  function divListOpen() { return leaves().some(function (e) { return /^(RM|SM)\s*-\s*\(/i.test(txt(e)) && onTop(e); }); }   // the Division list is open
  // 03-Dec-2026: a see-through cover (dropdown backdrop, a "Loading" layer) can lie over the page after the fields are
  // filled - then OK / the heading were not "on top", the page wasn't seen as Log In Parameters and OK was never pressed.
  function coverAt(e) {   // the thing covering e, when it is only a cover (not another ERP page)
    if (!vis(e)) return null;
    var r = e.getBoundingClientRect();
    var t = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1));
    if (!t || t === e || e.contains(t) || t.contains(e)) return null;
    var c = String(t.className && t.className.baseVal !== undefined ? t.className.baseVal : t.className || "") + " " + t.tagName;
    return /backdrop|overlay|loading|spinner|mask|ion-backdrop|ion-loading/i.test(c) ? t : null;
  }
  function okBtn() {
    var b = topBtn(/^OK$/i);
    if (b) return b;
    return buttons().filter(function (x) { return /^OK$/i.test(txt(x)) && coverAt(x); })[0] || null;
  }
  function isParams() {
    if (!!topBtn(/^OK$/i) && leaves().some(function (e) { return /^Log In Parameters$/i.test(txt(e)) && onTop(e); })) return true;
    var cov = okBtn();
    if (cov && !onTop(cov) && leaves().some(function (e) { return /^Log In Parameters$/i.test(txt(e)) && (onTop(e) || coverAt(e)); })) return true;
    // an open dropdown lays a see-through cover over the whole page - then nothing else counts as "on top"
    return divListOpen() && !!findBtn(/^OK$/i) && leaves().some(function (e) { return /^Log In Parameters$/i.test(txt(e)); });
  }
  function leaves() { return Array.prototype.slice.call(document.querySelectorAll("body *")).filter(function (e) { return e.children.length === 0 && vis(e) && !inPanel(e); }); }

  // ---- Log In Parameters: Division must be SM-(STEEL MELTING SHOP (SMS)) before OK ----
  var DIV_RE = /^SM\s*-\s*\(?\s*STEEL MELTING SHOP/i;
  function fieldAfter(labelRe, stopRe) {
    var all = Array.prototype.slice.call(document.querySelectorAll("body *")).filter(function (e) { return vis(e) && !inPanel(e); });
    var lab = all.filter(function (e) { return e.children.length === 0 && labelRe.test(txt(e)); })[0];
    if (!lab) return null;
    var stop = all.filter(function (e) { return e.children.length === 0 && stopRe.test(txt(e)) && (lab.compareDocumentPosition(e) & 4); })[0];
    return all.filter(function (e) {
      if (!(lab.compareDocumentPosition(e) & 4) || e.contains(lab)) return false;               // after the label
      if (stop && !(e.compareDocumentPosition(stop) & 4)) return false;                        // before the next label
      var tag = e.tagName.toLowerCase(), cls = String(e.className || "");
      return /^(select|ion-select|ng-select|mat-select|p-dropdown|input|ion-item)$/.test(tag) || e.getAttribute("role") === "combobox" || /select|dropdown|combo/i.test(cls);
    })[0] || null;
  }
  function fieldText(f) {
    if (!f) return "";
    if (f.tagName === "SELECT") return f.selectedOptions && f.selectedOptions[0] ? f.selectedOptions[0].text : "";
    return txt(f) || (f.shadowRoot ? String(f.shadowRoot.textContent || "").trim() : "") || String(f.value || "");
  }
  // Account Year must show its value (e.g. "26-27") before OK - an OK pressed while it is still loading leaves the
  // ERP without its year globals (later: "Cannot read properties of null (reading 'G_YRBEGDATE')")
  var YR_RE = /\b(\d{2}|\d{4})\s*-\s*\d{2}\b/;   // "26-27" or "2026-27"
  function yearReady() {
    var lab = leaves().filter(function (e) { return /^Account Year$/i.test(txt(e)) && onTop(e); })[0];
    if (!lab) return true;                                       // no such label seen - don't block
    var f = fieldAfter(/^Account Year$/i, /^(OK|Cancel)$/i);
    if (f && YR_RE.test(fieldText(f))) return true;
    return leaves().some(function (e) { return (lab.compareDocumentPosition(e) & 4) && onTop(e) && YR_RE.test(txt(e)) && txt(e).length <= 12; });
  }
  function paramsOk(now) {     // "" when OK was pressed, else why not yet
    var d = divisionStep();
    if (d) { S.divT = now; return "Division: choosing SM… (" + d + ")"; }
    if (!yearReady()) return "Loading the Account Year…";
    if (S.divT && now - S.divT < 4000) return "Division set - waiting, then OK…";
    var ok = okBtn();
    if (!ok) return "OK button not found on the screen";
    if (ok.disabled || ok.getAttribute("disabled") !== null || ok.getAttribute("aria-disabled") === "true")
      return "OK is greyed out - a field is still empty";
    S.okN = (S.okN || 0) + 1;
    // every 2nd press the button inside the ERP's button (an Ionic button keeps a real <button> in its shadow root);
    // every 3rd press also an Enter on the OK - one of them reaches the ERP's own handler
    var inner = ok.shadowRoot && ok.shadowRoot.querySelector("button");
    if (S.okN % 2 === 0 && inner) inner.click(); else click(ok);
    if (S.okN % 3 === 0) ["keydown", "keyup"].forEach(function (k) { try { ok.dispatchEvent(new KeyboardEvent(k, { bubbles: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); } catch (e) {} });
    return "OK pressed (" + S.okN + ")";
  }
  function divisionStep() {   // "" when Division is already SM, else what was done now
    var f = fieldAfter(/^Division$/i, /^Select Role$/i);
    if (!f) return "";                                        // no Division field seen - just press OK
    if (DIV_RE.test(fieldText(f).replace(/^\s+/, ""))) return "";
    // 29-Nov-2026: the box itself can show "SM-(STEEL MELTING SHOP (SMS))" while f is only its arrow / an inner part
    // (empty text) - then it kept opening the list ("opened 5"). Division counts as set when its box shows SM (text
    // between the Division label and the next field, not inside the open list); an open list is closed by picking SM.
    var inList = function (e) { return !!e.closest("[role=listbox], [role=option], .ng-dropdown-panel, .mat-mdc-select-panel, .mat-select-panel, .cdk-overlay-pane, ion-popover, ion-alert, ion-select-popover, .dropdown-menu, ul, li, mat-option, .ng-option"); };
    var lab = leaves().filter(function (e) { return /^Division$/i.test(txt(e)); })[0];
    var shows = lab && leaves().some(function (e) {
      if (!(lab.compareDocumentPosition(e) & 4) || inList(e) || !DIV_RE.test(txt(e))) return false;
      var lr = lab.getBoundingClientRect(), er = e.getBoundingClientRect();
      return er.top >= lr.top - 2 && er.top - lr.bottom < 40;            // right under the label = the box's own text
    });
    if (shows) {
      if (divListOpen()) {                                     // the list is still open over the page - pick SM to close it
        var o2 = leaves().filter(function (e) { return DIV_RE.test(txt(e)) && inList(e); })[0];
        if (o2) { click(o2.closest("li, [role=option], mat-option, .ng-option, ion-item, button") || o2); return "closed the list"; }
      }
      return "";
    }
    if (f.tagName === "SELECT") {
      var o = Array.prototype.slice.call(f.options).filter(function (x) { return DIV_RE.test(x.text.trim()); })[0];
      if (o) { f.value = o.value; f.dispatchEvent(new Event("change", { bubbles: true })); return "select"; }
      return "no-option";
    }
    var opt = leaves().filter(function (e) { return DIV_RE.test(txt(e)) && !f.contains(e) && onTop(e); })[0];   // the open list
    if (opt) {
      click(opt.closest("button, ion-item, li, [role=option], [role=radio], .alert-radio-button, ion-radio, mat-option, .ng-option, .p-dropdown-item") || opt);
      setTimeout(function () {                                   // an Ionic alert needs its own OK
        var box = document.querySelector("ion-alert, .alert-wrapper, ion-picker, ion-popover, ion-modal");
        if (box) { var ok = Array.prototype.slice.call(box.querySelectorAll("button, ion-button")).filter(function (b) { return vis(b) && /^(ok|done|select)$/i.test(txt(b)); })[0]; if (ok) click(ok); }
      }, 600);
      return "picked";
    }
    // open it the way a finger does: the thing really at the field's middle (Angular dropdowns open from an inner
    // trigger, not from the outer box); every 2nd try the inner trigger / arrow itself
    S.divTry = (S.divTry || 0) + 1;
    var r = f.getBoundingClientRect(), hit = null;
    if (S.divTry % 2) {
      try { f.scrollIntoView({ block: "center" }); r = f.getBoundingClientRect(); } catch (e) {}
      hit = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1));
      if (hit && !(f.contains(hit) || hit.contains(f))) hit = null;
    } else {
      hit = f.querySelector(".mat-mdc-select-trigger, .mat-select-trigger, .ng-select-container, .mat-mdc-select-arrow-wrapper, .ng-arrow-wrapper, [role=combobox], .select-trigger, .dropdown-toggle");
    }
    click(hit || f);
    return "opened " + S.divTry;
  }
  function login(id, pw) {
    var p = pwInput();
    var others = Array.prototype.slice.call(document.querySelectorAll("input")).filter(function (i) {
      return vis(i) && ["password", "checkbox", "radio", "hidden", "submit", "button"].indexOf((i.type || "").toLowerCase()) < 0;
    });
    var u = others.filter(function (i) { return /user/i.test([i.placeholder, i.name, i.id, i.getAttribute("aria-label")].join(" ")); })[0] || others[0];
    if (!p || !u) return "no-fields";
    setVal(u, id);
    setVal(p, pw);
    [u, p].forEach(function (i) { i.dispatchEvent(new Event("blur", { bubbles: true })); });
    // 03-Dec-2026: the Log In button is pressed the same three ways as OK, one after the other, until the page goes
    setTimeout(function () {
      var b = topBtn(/^log\s?in$/i) || findBtn(/^log\s?in$/i);
      if (b) click(b);
      setTimeout(function () {
        if (!isLogin()) return;
        var b2 = topBtn(/^log\s?in$/i) || findBtn(/^log\s?in$/i), in2 = b2 && b2.shadowRoot && b2.shadowRoot.querySelector("button");
        if (in2) in2.click();
        ["keydown", "keypress", "keyup"].forEach(function (k) { try { p.dispatchEvent(new KeyboardEvent(k, { bubbles: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); } catch (e) {} });
      }, 2500);
    }, 700);
    return "ok";
  }

  // ---- Quick Search -> Open ----
  function searchBox() {
    var w = Array.prototype.slice.call(document.querySelectorAll("input")).filter(function (i) { return vis(i) && !inPanel(i) && /what to search/i.test(i.placeholder || ""); })[0];
    if (w) return w;                                           // the Quick Search box (in PC width it sits lower than 300 px)
    return Array.prototype.slice.call(document.querySelectorAll("input")).filter(function (i) {
      var t = (i.type || "text").toLowerCase();
      return vis(i) && !inPanel(i) && (t === "text" || t === "search") && !/where to search/i.test(i.placeholder || "") && i.getBoundingClientRect().top < 300;
    })[0] || null;
  }
  function searchOpen() { return !!findBtn(/^search menu$/i) || !!findBtn(/^search all$/i); }
  function searchIcon() {
    var c = Array.prototype.slice.call(document.querySelectorAll("ion-icon, ion-button, button, a, svg, img, i, span")).filter(function (e) {
      if (!vis(e) || inPanel(e) || e.getBoundingClientRect().top > 140) return false;
      var a = [e.getAttribute("name"), e.getAttribute("icon"), e.getAttribute("class"), e.getAttribute("aria-label"),
        e.getAttribute("title"), e.getAttribute("src"), e.getAttribute("ios"), e.getAttribute("md")].join(" ");
      return /search|magnif/i.test(a);
    });
    if (!c.length) return null;
    return c[0].closest("ion-button, button, a, [role=button]") || c[0];
  }
  function openButtonFor(t) {
    var leaves = Array.prototype.slice.call(document.querySelectorAll("body *")).filter(function (e) {
      return e.children.length === 0 && vis(e) && !inPanel(e);
    });
    var hit = leaves.filter(function (e) { return t.code ? txt(e) === t.code : norm(txt(e)) === norm(t.name); })[0];
    if (!hit && t.code) hit = leaves.filter(function (e) { return norm(txt(e)) === norm(t.name); })[0];
    for (var row = hit, i = 0; row && i < 7; i++, row = row.parentElement) {   // the first parent that has an "Open" button is the row
      var ob = Array.prototype.slice.call(row.querySelectorAll("ion-button, button, a, [role=button]")).filter(function (b) {
        return vis(b) && /^open$/i.test(txt(b)) && onTop(b);   // not the Open of an old search page kept behind
      })[0];
      if (ob) return ob;
    }
    return null;
  }
  function nav(t) {
    var ob = openButtonFor(t);
    if (ob) { click(ob); S.tries = 0; S.openT = Date.now(); return "open"; }
    var box = searchBox();
    if (searchOpen() && box) {
      if (norm(box.value) !== norm(t.search)) {
        setVal(box, t.search);
        ["keydown", "keyup"].forEach(function (k) { box.dispatchEvent(new KeyboardEvent(k, { bubbles: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); });
        return "typed";
      }
      S.tries++;
      var b = findBtn(S.tries % 2 ? /^search menu$/i : /^search all$/i);
      if (b) click(b);
      return "search";
    }
    // 04-Dec-2026: Quick Search did not open from its icon (inside Moltrix, with the ERP's "Loading" up) - the three
    // ways a person has are tried in turn: the 🔍 icon, the words "Quick Search", and the ERP's own key Alt + Q
    S.qsTry = (S.qsTry || 0) + 1;
    var way = S.qsTry % 3;
    if (way === 2) {
      ["keydown", "keyup"].forEach(function (t) {
        var o = { bubbles: true, cancelable: true, key: "q", code: "KeyQ", keyCode: 81, which: 81, altKey: true };
        try { document.dispatchEvent(new KeyboardEvent(t, o)); document.body.dispatchEvent(new KeyboardEvent(t, o)); } catch (e) {}
      });
      return "Alt+Q";
    }
    if (way === 0) {
      var qs = leaves().filter(function (e) { return /^Quick Search$/i.test(txt(e)) && vis(e) && e.getBoundingClientRect().top < 140; })[0];
      if (qs) { click(qs.closest("ion-button, button, a, [role=button]") || qs.parentElement || qs); return "Quick Search words"; }
    }
    var ic = searchIcon();
    if (ic) { click(ic); return "icon"; }
    return "no-icon";
  }

  // ---- erpfill: data + Start ----
  function panelLog() {
    var p = document.getElementById("mzfPanel");
    return p ? Array.prototype.slice.call(p.querySelectorAll("#mzfLog > div")).map(function (d) { return { t: d.textContent || "", c: d.style.color || "" }; }) : [];
  }
  function load(json) {
    S.loadT = Date.now();
    if (!window.MZF) { S.loadErr = "erpfill.js did not load"; return "no-filler"; }
    try { window.MZF.show(); window.MZF._t.loadPasted("MOLTRIX-ERP1 " + json); } catch (e) { S.loadErr = "Data did not load: " + e.message; return "err"; }
    setTimeout(function () {
      var p = document.getElementById("mzfPanel");
      if (!p) return;
      var tr = p.querySelector("#mzfTrial");
      if (tr && tr.checked) tr.click();                                // straight Save - no Trial
      var sb = p.querySelector('[data-a="start"]');
      if (sb) { S.logN = panelLog().length; S.evN = window.MZF && window.MZF.events ? window.MZF.events.length : 0; S.started = true; S.startT = Date.now(); sb.click(); }
    }, 1500);
    return "ok";
  }
  function runState() {
    var lines = panelLog().slice(S.logN), last = lines.length ? lines[lines.length - 1].t : "";
    if (window.MZF && window.MZF.busy) { S.sawBusy = true; return { s: "running", msg: last || "Entry running…" }; }
    if (!S.sawBusy && Date.now() - S.startT < 6000) return { s: "running", msg: last || "Start…" };
    var isErr = function (l) { return /255,\s*138,\s*128|#ff8a80/i.test(l.c); }, isOk = function (l) { return /155,\s*231,\s*160|#9be7a0/i.test(l.c); };
    var fin = null;
    lines.forEach(function (l) { var m = /Finished:\s*(\d+)\s+of\s+(\d+)/i.exec(l.t); if (m) fin = { saved: +m[1], total: +m[2] }; });
    // 03-Dec-2026: the heats that went into the ERP in this run - the app keeps them for Moltrix (Kashvi's pending check)
    var ev = window.MZF && window.MZF.events ? window.MZF.events.slice(S.evN || 0) : [];
    return { s: "done", ev: ev, fix: (window.MZF && window.MZF.canFix) || 0, ok: lines.filter(isOk).length, err: lines.filter(isErr).length, saved: fin ? fin.saved : -1, total: fin ? fin.total : -1,
      msg: lines.slice(-10).map(function (l) { return l.t; }).join("\n") || "Nothing happened - check the ERP screen." };
  }


  // ================= ERP Stock (04-Dec-2026, read only) =================
  // Stock Sheet Engine Matrix: Period Type -> "Custom Date" (its lookup list), From / To in the date pickers
  // (ngb-datepicker: month + year lists, then the day), Show, then the ERP's own reply is read (rows + column names).
  // Nothing is saved in the ERP. Seen on 04-Dec-2026: the reply is {responseStatus, responseData:[[column names],[rows]]}.
  var MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  var MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function stockArgs(json) {
    try { var a = JSON.parse(json); if (/^\d{4}-\d{2}-\d{2}$/.test(a.from) && /^\d{4}-\d{2}-\d{2}$/.test(a.to)) { SK.args = { from: a.from, to: a.to }; return "ok"; } } catch (e) {}
    return "bad";
  }
  function erpDate(iso) { var p = iso.split("-"); return p[2] + "-" + MON[+p[1] - 1] + "-" + p[0]; }
  function stkHook() {   // every ERP reply is kept (this screen only) - the report's rows come in one of them
    if (window.__mzStk) return window.__mzStk;
    var H = window.__mzStk = { cap: [], pend: 0, last: 0 };
    var sd = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      var x = this; if (H.pend === 0) H.pendT = Date.now(); H.pend++;
      x.addEventListener("loadend", function () {
        H.pend = Math.max(0, H.pend - 1); H.last = Date.now();   // (the open/send of the ERP page itself are not changed)
        try { var t = String(x.responseText || ""); if (t.length < 20000000 && /responseData/.test(t)) { H.cap.push(t); if (H.cap.length > 40) H.cap.shift(); } } catch (e) {}
      });
      return sd.apply(this, arguments);
    };
    return H;
  }
  // 05-Dec-2026: the ERP keeps earlier screens open as tabs, each with its own F_FROM_DATE / F_TO_DATE / F_PERIOD_TYPE -
  // always the one on the screen in front
  function byIdVis(id) { var a = Array.prototype.slice.call(document.querySelectorAll("[id='" + id + "']")); return a.filter(vis)[0] || null; }
  function dateHost(id) { return byIdVis(id); }
  function dateInput(id) { var h = dateHost(id); return h ? h.querySelector("input") : null; }
  function periodBox() {   // the Period Type field: the box after its label
    var pt = byIdVis("F_PERIOD_TYPE");
    if (pt && vis(pt)) { for (var bb = pt.parentElement, kk = 0; bb && kk < 3; kk++, bb = bb.parentElement) if (bb.querySelector("ion-icon, i, svg, img")) return { box: bb, input: pt }; return { box: pt.parentElement, input: pt }; }
    var lab = leaves().filter(function (e) { return /^Period Type\*?$/i.test(txt(e)) && vis(e); })[0];
    for (var b = lab, k = 0; b && k < 5; k++, b = b.parentElement) {
      var ins = Array.prototype.slice.call(b.querySelectorAll("input")).filter(function (i) { return !i.closest("#F_FROM_DATE, #F_TO_DATE") && vis(i); });
      if (ins.length) return { box: b, input: ins[0] };
    }
    return null;
  }
  function periodIcon(pb) {
    var c = Array.prototype.slice.call(pb.box.querySelectorAll("ion-icon, i, span, svg, img, button, ion-button")).filter(function (e) {
      var a = [e.getAttribute("name"), e.getAttribute("icon"), e.getAttribute("class"), e.getAttribute("title"), e.getAttribute("src")].join(" ");
      return vis(e) && /search|magnif/i.test(a) && !e.closest("#F_FROM_DATE, #F_TO_DATE");
    });
    return c.length ? (c[0].closest("ion-button, button, [role=button]") || c[0]) : null;
  }
  function lookupRow(re) {
    return Array.prototype.slice.call(document.querySelectorAll("td")).filter(function (td) { return re.test(txt(td)) && vis(td); })[0] || null;
  }
  function calIcon(host) {   // the small calendar sign next to a date box (not its × clear sign)
    for (var b = host.parentElement, k = 0; b && k < 3; k++, b = b.parentElement) {
      var c = Array.prototype.slice.call(b.querySelectorAll("ion-icon, i, img, svg, span, button, ion-button")).filter(function (e) {
        if (!vis(e) || e === host || host.contains(e) && e.tagName !== "ION-ICON") return false;
        var other = e.closest("#F_FROM_DATE, #F_TO_DATE"); if (other && other !== host) return false;
        var a = [e.getAttribute("name"), e.getAttribute("icon"), e.getAttribute("class"), e.getAttribute("title"), e.getAttribute("src"), e.getAttribute("aria-label")].join(" ");
        return /calendar|date|event|today/i.test(a) && !/close|clear|cross|remove/i.test(a);
      });
      if (c.length) return c[0].closest("ion-button, button, [role=button]") || c[0];
    }
    return null;
  }
  function clearSign(host) {   // the × next to a date box (it empties the box; then a date can be typed - 04-Dec-2026, phone)
    for (var b = host.parentElement, k = 0; b && k < 3; k++, b = b.parentElement) {
      var c = Array.prototype.slice.call(b.querySelectorAll("ion-icon, i, img, svg, span, button, ion-button, a")).filter(function (e) {
        if (!vis(e) || e === host) return false;
        var other = e.closest("#F_FROM_DATE, #F_TO_DATE"); if (other && other !== host) return false;
        var a = [e.getAttribute("name"), e.getAttribute("icon"), e.getAttribute("class"), e.getAttribute("title"), e.getAttribute("aria-label")].join(" ");
        return (/close|clear|cross|remove/i.test(a) || (e.children.length === 0 && /^[×✕xX]$/.test(txt(e)))) && !/calendar/i.test(a);
      });
      // the nearest one after the box
      c = c.filter(function (e) { return host.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING || host.contains(e); });
      if (c.length) return c[0].closest("ion-button, button, [role=button]") || c[0];
    }
    return null;
  }
  function typeDate(inp, shown) {   // as a person types it: the text, then leaves the box
    try { inp.focus(); } catch (e) {}
    setVal(inp, shown);
    try { inp.dispatchEvent(new CustomEvent("ionInput", { bubbles: true, detail: { value: shown } })); } catch (e) {}
    try { inp.dispatchEvent(new CustomEvent("ionChange", { bubbles: true, detail: { value: shown } })); } catch (e) {}
    ["blur", "focusout"].forEach(function (t) { try { inp.dispatchEvent(new FocusEvent(t, { bubbles: t === "focusout" })); } catch (e) {} });
    try { inp.blur(); } catch (e) {}
  }
  function openPicker() { return Array.prototype.slice.call(document.querySelectorAll("ngb-datepicker")).filter(vis)[0] || null; }
  // opens the date picker of From / To and chooses the day. 04-Dec-2026 (phone): a plain tap did not open it, so
  // several ways are tried in turn, each given 2.5 s: tap, the calendar sign, focus, Enter, double tap
  function pickDate(id, iso, done) {
    var host = dateHost(id), inp = dateInput(id), p = iso.split("-");
    if (!host || !inp) { done("no " + id); return; }
    try { inp.scrollIntoView({ block: "center" }); } catch (e) {}
    var shown = p[2] + "-" + MONL[+p[1] - 1].slice(0, 3) + "-" + p[0];   // 01-Dec-2026, as the ERP shows dates
    var names = ["× then type", "tap", "calendar sign", "focus", "Enter", "double tap"], tried = [], k = 0;
    var ways = [
      function () {   // what works by hand on the phone: × empties the box, then the date is typed
        var x = clearSign(host);
        if (x) click(x); else tried[tried.length - 1] += " (no ×)";
        setTimeout(function () {
          if (openPicker()) return;                       // the × opened the calendar: it is used below
          var i2 = dateInput(id) || inp;
          i2.disabled = false;
          typeDate(i2, shown);
        }, 500);
      },
      function () { click(inp); try { inp.focus(); } catch (e) {} },
      function () { var ic = calIcon(host); if (ic) click(ic); else { tried[tried.length - 1] += " (none)"; click(host); } },
      function () { try { inp.blur(); } catch (e) {} setTimeout(function () { try { inp.focus(); } catch (e) {} ["focus", "focusin"].forEach(function (t) { inp.dispatchEvent(new FocusEvent(t, { bubbles: t === "focusin" })); }); }, 60); },
      function () { ["keydown", "keyup"].forEach(function (t) { inp.dispatchEvent(new KeyboardEvent(t, { bubbles: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 })); }); },
      function () { inp.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window })); click(host.querySelector("label") || host); }
    ];
    function choose(dp) {
      var sel = dp.querySelectorAll("select");
      if (sel.length < 2) { done("the date picker has no month / year list"); return; }
      var m = sel[0], y = sel[1];
      y.value = String(+p[0]); y.dispatchEvent(new Event("change", { bubbles: true }));
      setTimeout(function () {
        m.value = String(+p[1]); m.dispatchEvent(new Event("change", { bubbles: true }));
        setTimeout(function () {
          var want = MONL[+p[1] - 1] + " " + (+p[2]) + ", " + (+p[0]);
          var cell = Array.prototype.slice.call(dp.querySelectorAll("[role=gridcell]")).filter(function (c) { return String(c.getAttribute("aria-label") || "").slice(-want.length) === want; })[0];
          if (!cell) { done("day " + want + " not in the date picker"); return; }
          click(cell.querySelector("div") || cell);
          setTimeout(function () { done(""); }, 500);
        }, 400);
      }, 250);
    }
    (function next() {
      if (k >= ways.length) { done("the date picker did not open (tried: " + tried.join(", ") + ")"); return; }
      tried.push(names[k]); ways[k++]();
      var t0 = Date.now();
      (function wait() {
        var dp = openPicker();
        if (dp) { SK.pickWay = tried[tried.length - 1]; choose(dp); return; }
        var cur = dateInput(id);
        if (cur && norm(cur.value) === norm(shown) && Date.now() - t0 > 1200) { SK.pickWay = tried[tried.length - 1]; done(""); return; }
        if (Date.now() - t0 > 2500) { next(); return; }
        setTimeout(wait, 250);
      })();
    })();
  }
  function colDialog() {   // the "+ Add Column" dialog: the box around its "Apply this" button and "Available Column"
    var ap = findBtn(/^Apply this$/i); if (!ap) return null;
    for (var b = ap; b && b !== document.body; b = b.parentElement) if (/Available Column/.test(b.textContent || "")) return b;
    return null;
  }
  function pickCols(names, done) {   // clear the chosen columns, tick each name, Apply
    var root = colDialog(); if (!root) { done("the Add Column list did not open"); return; }
    var clr = Array.prototype.slice.call(root.querySelectorAll("button, ion-button")).filter(function (b) { return /^Clear All$/i.test(txt(b)) && vis(b); })[0];
    if (clr) click(clr);
    var k = 0, miss = [];
    function search(q) {
      var inp = Array.prototype.slice.call(root.querySelectorAll("input")).filter(function (i) { return /Search Here/i.test(i.placeholder || "") && vis(i); })[0];
      if (!inp) return false;
      setVal(inp, q); try { inp.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" })); } catch (e) {}
      return true;
    }
    function next() {
      if (k >= names.length) {
        search("");
        setTimeout(function () { var ap = findBtn(/^Apply this$/i); if (ap) click(ap); setTimeout(function () { done(miss.length ? "column(s) not found: " + miss.join(", ") : ""); }, 2500); }, 500);
        return;
      }
      var n = names[k++], tries = 0;
      if (!search(n)) { done("no column search box"); return; }
      var clicks = 0;
      function find() {
        return Array.prototype.slice.call(root.querySelectorAll("ion-checkbox, input[type=checkbox]")).filter(vis).filter(function (c) {
          var row = c.closest("ion-item, li, div"); return row && (row.textContent || "").replace(/\s+/g, " ").trim() === n;
        })[0];
      }
      // the truth is the dialog's "Selected Column" side, not the tick on the box (the list is drawn again while it filters)
      function chosen() {
        var h = Array.prototype.slice.call(root.querySelectorAll("*")).filter(function (e) { return e.children.length === 0 && /^Selected Column$/i.test(txt(e)) && vis(e); })[0];
        var b = h; for (var q = 0; q < 3 && b; q++) b = b.parentElement;
        return b ? Array.prototype.slice.call(b.querySelectorAll("*")).filter(function (e) { return e.children.length === 0 && vis(e); }).map(txt) : [];
      }
      (function look() {
        if (chosen().indexOf(n) >= 0) { setTimeout(next, 300); return; }
        var cb = find();
        if (!cb) { if (++tries < 6) { if (tries === 3) search(n); setTimeout(look, 600); return; } miss.push(n); setTimeout(next, 200); return; }
        if (++clicks > 3) { miss.push(n); setTimeout(next, 200); return; }
        try { cb.click(); } catch (e) {}   // one plain click (a full tap ticked and unticked some)
        setTimeout(look, 900);
      })();
    }
    // after Clear All the list shows only the BASIC group (the search then looks in it alone) - back to "All COLUMN" first
    setTimeout(function () {
      var all = Array.prototype.slice.call(root.querySelectorAll("*")).filter(function (e) { return e.children.length === 0 && /^All COLUMN$/i.test(txt(e)) && vis(e); })[0];
      if (all) click(all);
      setTimeout(next, 900);
    }, 1200);
  }
  function stockParse(texts) {   // the ERP replies after Show -> the report's column names + rows
    var best = null;
    texts.forEach(function (t) {
      var j; try { j = JSON.parse(t); } catch (e) { return; }
      var d = j && j.responseData;
      if (!Array.isArray(d) || d.length < 2 || !Array.isArray(d[0]) || !Array.isArray(d[1])) return;
      var h = d[0].map(function (x) { return String(x); });
      if (h.indexOf("para_name") >= 0 || h.indexOf("para_value") >= 0) return;     // the screen's own parameter replies
      if (!best || d[1].length >= best.rows.length) best = { cols: h, rows: d[1], status: String(j.responseStatus || "") };
    });
    return best;
  }
  function stockGrid() {   // what the screen shows under "Stock Flow Summary" (first page only) - kept as a second source
    var hd = leaves().filter(function (e) { return /^Stock Flow Summary$/i.test(txt(e)); })[0];
    var box = hd; for (var k = 0; box && k < 6 && !box.querySelector("table"); k++) box = box.parentElement;
    var tb = box && box.querySelector("table");
    var rec = (function () { var r = leaves().filter(function (e) { return /^Records\s*:/i.test(txt(e)); })[0]; var m = r && /\/\s*(\d+)/.exec(txt(r)); return m ? +m[1] : null; })();
    if (!tb) return { cols: [], rows: [], records: rec };
    var trs = Array.prototype.slice.call(tb.querySelectorAll("tr"));
    var head = trs.filter(function (r) { return r.querySelector("th"); })[0];
    var cols = head ? Array.prototype.slice.call(head.children).map(txt) : [];
    var rows = trs.filter(function (r) { return r !== head && r.querySelector("td"); }).map(function (r) { return Array.prototype.slice.call(r.children).map(txt); });
    return { cols: cols, rows: rows, records: rec };
  }
  function savedReport(code) {   // the screen's "Saved Reports" list → the row with this code → its "Show Report"
    var td = Array.prototype.slice.call(document.querySelectorAll("td")).filter(function (t) { return txt(t) === code && vis(t); })[0];
    if (td) {
      var b = Array.prototype.slice.call(td.closest("tr").querySelectorAll("ion-button, button, [role=button]")).filter(function (x) { return /Show\s*Report/i.test(txt(x)); })[0];
      if (b) { click(b); return "show"; }
      return "no-show-button";
    }
    var sr = findBtn(/^Saved Reports?$/i);
    if (sr) { click(sr); return "list"; }
    return "no-saved-reports-button";
  }
  function stockStep(now, mode) {
    mode = mode || "stock";
    var R = REP[mode] || REP.stock, L = R.label;
    if (!SK.args) return { s: "need-data" };
    var H = stkHook();
    if (SK.res) return SK.res;
    if (SK.busy) return { s: "stock", msg: L + ": " + SK.busy };
    var A = SK.args, fromI = dateInput("F_FROM_DATE"), toI = dateInput("F_TO_DATE");
    if (!fromI || !toI) {
      if (!SK.noScr) SK.noScr = now;
      if (now - SK.noScr > 20000) { SK.here = false; SK.noScr = 0; S.openT = 0; S.navT0 = 0; }
      return { s: "stock", msg: L + ": waiting for the screen…" };
    }
    SK.noScr = 0;
    if (SK.phase === "period" && R.saved && !SK.savedOk) {   // M2M: the saved report gives the columns (it also sets its own dates - ours come after)
      if (SK.savedClicked && !Array.prototype.slice.call(document.querySelectorAll("td")).some(function (t) { return txt(t) === R.saved && vis(t); })) {
        if (now - SK.savedClicked < 3000) return { s: "stock", msg: L + ": loading saved report " + R.saved + "…" };
        SK.savedOk = true; SK.t = 0; SK.tries = 0;
        return { s: "stock", msg: L + ": saved report " + R.saved + " loaded" };
      }
      if (now - SK.t < 2500) return { s: "stock", msg: L + ": saved report " + R.saved + "…" };
      SK.t = now;
      if (++SK.tries > 10) return { s: "error", msg: "Could not open the saved report " + R.saved + "." };
      var how = savedReport(R.saved);
      if (how === "show") SK.savedClicked = now;
      return { s: "stock", msg: L + ": saved report " + R.saved + " (" + how + ")" };
    }
    if (SK.phase === "period" && R.cols && !SK.colsOk) {   // GRN / Store Issue: choose the columns
      if (SK.colsErr) return { s: "error", msg: SK.colsErr };
      if (colDialog()) {
        SK.busy = "choosing " + R.cols.length + " columns…";
        pickCols(R.cols, function (err) { SK.busy = false; if (err && /did not open|no column/.test(err)) SK.colsErr = "Columns: " + err; else { SK.colsOk = true; SK.colsNote = err; SK.t = 0; SK.tries = 0; } });
        return { s: "stock", msg: L + ": " + SK.busy };
      }
      if (now - SK.t < 3000) return { s: "stock", msg: L + ": opening + Add Column…" };
      SK.t = now;
      if (++SK.tries > 8) return { s: "error", msg: "Could not open \"+ Add Column\"." };
      var ac = leaves().filter(function (e) { return /^\+?\s*Add Column$/i.test(txt(e)) && vis(e); })[0];
      if (ac) click(ac.closest("ion-button, button, a, [role=button]") || ac);
      return { s: "stock", msg: L + ": + Add Column" };
    }
    if (SK.phase === "period") {
      var pb = periodBox();
      if (pb && /custom/i.test(pb.input.value || "")) { SK.phase = "dates"; SK.tries = 0; return { s: "stock", msg: L + ": Custom Date chosen" }; }
      if (now - SK.t < 2500) return { s: "stock", msg: L + ": Period Type…" };
      SK.t = now;
      if (++SK.tries > 8) return { s: "error", msg: "Could not choose \"Custom Date\" in Period Type." };
      var row = lookupRow(/^Custom Date$/i);
      if (row) { try { row.scrollIntoView({ block: "center" }); } catch (e) {} click(row); return { s: "stock", msg: L + ": Period Type → Custom Date" }; }
      if (!pb) return { s: "stock", msg: L + ": Period Type field not found yet" };
      var ic = periodIcon(pb); click(ic || pb.input);
      return { s: "stock", msg: L + ": Period Type list…" };
    }
    if (SK.phase === "dates") {
      var wf = erpDate(A.from), wt = erpDate(A.to);
      if (norm(fromI.value) === norm(wf) && norm(toI.value) === norm(wt)) { SK.phase = "show"; SK.tries = 0; return { s: "stock", msg: L + ": " + wf + " to " + wt }; }
      // 04-Dec-2026 (phone): after "Custom Date" the From / To boxes stay greyed until the Period Type box is left
      // (on the PC a tap elsewhere did it) - leave it the way a person does, then wait for the boxes to open
      if (fromI.disabled || toI.disabled) {
        if (now - SK.t < 1500) return { s: "stock", msg: L + ": waiting for the date boxes…" };
        SK.t = now;
        if (++SK.unlock > 10) return { s: "error", msg: "The From / To boxes stayed greyed after \"Custom Date\" (Period Type shows \"" + ((periodBox() || {}).input || {}).value + "\")." };
        var pb2 = periodBox(), pi = pb2 && pb2.input;
        if (pi) {
          ["change", "ionChange", "blur", "ionBlur", "focusout"].forEach(function (k) { try { pi.dispatchEvent(new Event(k, { bubbles: k !== "blur" })); } catch (e) {} });
          try { pi.blur(); } catch (e) {}
        }
        var hd = leaves().filter(function (e) { return /^Stock Sheet Engine Matrix$/i.test(txt(e)) && vis(e); })[0];
        if (hd) click(hd);
        if (SK.unlock % 3 === 0) click(fromI.disabled ? (dateHost("F_FROM_DATE").querySelector("label") || dateHost("F_FROM_DATE")) : fromI);
        if (SK.unlock >= 7) [fromI, toI].forEach(function (i) {   // last try: open the boxes directly
          i.disabled = false; i.removeAttribute("disabled");
          var hh = i.closest("ion-input"); if (hh) { hh.removeAttribute("disabled"); try { hh.disabled = false; } catch (e) {} }
        });
        return { s: "stock", msg: L + ": opening the date boxes… (" + SK.unlock + ")" };
      }
      if (++SK.tries > 6) return { s: "error", msg: "The dates did not go in (From " + fromI.value + ", To " + toI.value + ")" + (SK.dateErr ? " - " + SK.dateErr : "") + "." };
      var id = norm(fromI.value) !== norm(wf) ? "F_FROM_DATE" : "F_TO_DATE", iso = id === "F_FROM_DATE" ? A.from : A.to;
      SK.busy = (id === "F_FROM_DATE" ? "From" : "To") + " date…" + (SK.pickWay ? " (" + SK.pickWay + ")" : "");
      pickDate(id, iso, function (err) { SK.busy = false; if (err) SK.dateErr = err; });
      return { s: "stock", msg: L + ": " + SK.busy + (SK.dateErr ? " (" + SK.dateErr + ")" : "") };
    }
    if (SK.phase === "show") {
      var b = findBtn(R.run);
      if (!b) return { s: "stock", msg: L + ": " + String(R.run).replace(/[\/^$i]/g, "") + " button not found yet" };
      SK.n0 = H.cap.length; H.cap.length = 0; SK.showT = now; SK.phase = "wait";
      click(b);
      return { s: "stock", msg: L + ": " + txt(b) + " pressed - the ERP is making the report…" };
    }
    if (SK.phase === "wait") {
      var secs = Math.round((now - SK.showT) / 1000);
      // done when the ERP has gone quiet: no reply pending for 3 s and the report's reply is in - or 15 s of quiet
      // when no report reply came (an empty report). The ERP's "Loading" box is not waited for: it can stay up for ever.
      var quietFor = H.pend === 0 && H.cap.length > 0 ? now - H.last : 0;
      var gotRep = !!stockParse(H.cap);
      if (now - SK.showT < 5000 || !(quietFor > 3000 && gotRep || quietFor > 15000)) {
        if (secs > 300) return { s: "error", msg: "The ERP did not finish the report in 5 minutes." };
        return { s: "stock", msg: L + ": the ERP is making the report… " + secs + " s" };
      }
      var P = stockParse(H.cap), G = stockGrid();
      SK.res = { s: "stock-done", msg: L + ": " + (P ? P.rows.length : G.rows.length) + " row(s)",
        data: { v: 1, mode: mode, at: Date.now(), from: A.from, to: A.to, note: SK.colsNote || "", cols: P ? P.cols : [], rows: P ? P.rows : [], status: P ? P.status : "",
          gridCols: G.cols, gridRows: G.rows.slice(0, 500), records: G.records } };
      return SK.res;
    }
    return { s: "stock", msg: "ERP Stock…" };
  }

  // the ERP opens in PC width from the very first page (login included): when it was started in the phone layout and
  // switched to PC width only later, its Indent screens missed their year data ("G_YRBEGDATE") - a login in PC width sets it up
  function pcWide() {
    var m = document.querySelector('meta[name="viewport"]');
    if (!m) { m = document.createElement("meta"); m.name = "viewport"; m.content = ""; document.head.appendChild(m); }
    if (m.dataset.mzfOrig === undefined) m.dataset.mzfOrig = m.content;
    if (!/width=1366/.test(m.content)) { m.content = "width=1366"; try { localStorage.setItem("mzfPcView", "1"); } catch (e) {} window.dispatchEvent(new Event("resize")); }
  }
  // 05-Dec-2026: which file the ERP page is still waiting for (a script / style in its head that does not come holds
  // the whole page empty) - shown in the waiting line, e.g. "loading: cdn.example.com/x.js"
  function pendingRes() {
    try {
      var done = {}; (performance.getEntriesByType("resource") || []).forEach(function (e) { done[e.name] = 1; });
      var urls = Array.prototype.slice.call(document.querySelectorAll("script[src], link[rel=stylesheet][href], link[rel=preload][href]"))
        .map(function (e) { return e.src || e.href || ""; }).filter(function (u) { return /^https?:/.test(u) && !done[u]; });
      if (!urls.length) return "";
      return ": " + urls.slice(0, 2).map(function (u) { var a = document.createElement("a"); a.href = u; var f = a.pathname.split("/").pop() || a.pathname; return (a.host === location.host ? "" : a.host + "/") + f.slice(0, 40); }).join(", ") + (urls.length > 2 ? " +" + (urls.length - 2) : "");
    } catch (e) { return ""; }
  }
  function pageBusy(now) {   // why the ERP page is not ready yet ("" = ready)
    var H = stkHook(), why = "";
    if (document.readyState !== "complete") why = "loading" + pendingRes();
    else if (!document.body || (document.body.innerText || "").replace(/\s+/g, "").length < 15 && !document.querySelector("input")) why = "empty";
    else {
      var ld = leaves().some(function (e) { return /^Loading\.*$/i.test(txt(e)) && vis(e); }) ||
        Array.prototype.slice.call(document.querySelectorAll("ion-loading, ion-spinner, .loading-overlay, .spinner-border")).some(vis);
      if (ld) {
        if (!S.ldSeen) S.ldSeen = now;
        if (H.pend > 0) S.ldPendT = now;   // the ERP is still fetching something
        if (now - S.ldSeen < 15000 || now - (S.ldPendT || 0) < 15000) why = "Loading";
        if (now - S.ldSeen > 180000) why = "";   // 3 minutes: stuck whatever it says
      } else { S.ldSeen = 0; S.ldPendT = 0; }
      if (!why && H.pend > 0 && now - (H.pendT || now) < 20000) why = "ERP reply";   // a reply that never ends (a live feed) is not waited for
    }
    if (why) { if (!S.busyT) S.busyT = now; S.readyT = 0; return why; }
    S.busyT = 0;
    if (!S.readyT) S.readyT = now;
    return now - S.readyT < 1500 ? "settling" : "";
  }
  function tick(mode) {
    var t = T[mode], now = Date.now();
    try { pcWide(); } catch (e) {}
    if (!t) return { s: "error", msg: "unknown mode " + mode };
    if (S.started && !REP[mode]) {   // the ERP can log out in the middle of a run: log in again (erpfill then reopens its screen by itself)
      if (isParams()) { var pm = ""; if (now - S.paramsT > 2000) { S.paramsT = now; pm = paramsOk(now); } return { s: "running", msg: "ERP logged out - Log In Parameters… " + pm }; }
      if (isLogin()) return { s: "login" };
      return runState();
    }
    if (S.loadErr) return { s: "error", msg: S.loadErr };
    // 05-Dec-2026 (owner's rule): while the ERP page is not fully loaded the app only WAITS - no tap, no typing, no
    // reload. Fully loaded = the page finished, it shows something, no ERP "Loading" box / spinner and no ERP reply
    // pending, then 1.5 s quiet. (A "Loading" box still up after 3 minutes is taken as stuck - only then is it closed.)
    if (!(REP[mode] && SK.phase === "wait")) {
      var busy = pageBusy(now);
      if (busy) { if (S.navT0) S.navT0 += now - (S.lastBusyTick || now); S.lastBusyTick = now; }
      else S.lastBusyTick = 0;
      if (busy) return { s: "blank", secs: 0, msg: "waiting for the ERP page (" + busy + ")" + (S.busyT ? " " + Math.round((now - S.busyT) / 1000) + " s" : "") };
    }
    if (S.loadT) {
      if (now - S.loadT > 20000) {
        var l = panelLog();
        return { s: "error", msg: "Data did not load" + (l.length ? ": " + l[l.length - 1].t : "") };
      }
      return { s: "loading-data", msg: "data load…" };
    }
    if (isParams()) {
      if (!S.paramsT0) S.paramsT0 = now;
      if (now - S.paramsT0 > 45000) return { s: "manual", msg: "Choose SM-(STEEL MELTING SHOP (SMS)) in Division and press OK - it then carries on by itself." };
      if (now - S.paramsT < 2000) return { s: "params", msg: "Log In Parameters…" };
      S.paramsT = now;
      var pm = paramsOk(now);
      return { s: "params", msg: "Log In Parameters: " + (pm || "OK") };
    }
    if (isLogin()) { SK.here = false; SK.phase = "period"; SK.tries = 0; return { s: "login" }; }
    if (mode === "warm") return { s: "ready" };   // 05-Dec-2026: the ERP opened ahead behind Moltrix - logged in, nothing more to do
    // on the phone layout (before erpfill sets PC width) the screen's heading can come without its "[XX:YYY]" code -
    // then its plain name on top counts too, once Open was pressed and the search page is gone
    var here = t.title.test(screenTitle()) ||
      (S.openT && now - S.openT > 3000 && !searchOpen() && leaves().some(function (e) { return t.loose.test(txt(e)) && txt(e).length <= 60 && onTop(e); }));
    // ERP Stock: once its screen was reached, stay on it (the Period Type list covers part of it); back to the
    // Quick Search only when the screen is gone for 20 s (e.g. after a new login)
    if (REP[mode] && (here || SK.here)) { SK.here = true; return stockStep(now, mode); }
    if (here) {
      if (!window.MZF) {
        if (!S.fillerT || now - S.fillerT > 20000) {
          S.fillerT = now;
          var sc = document.createElement("script");
          sc.src = FILLER + "?t=" + now;
          document.body.appendChild(sc);
        }
        return { s: "loading-filler", msg: "erpfill.js load…" };
      }
      if (window.MZF.busy) return { s: "error", msg: "The ERP panel is already running something - let it finish." };
      return { s: "need-data" };
    }
    // the ERP's "Loading ×" box can stay up forever and cover the page (nothing can be tapped) - close it after 15 s
    var ld = leaves().filter(function (e) { return /^Loading$/i.test(txt(e)); })[0];
    if (ld) {
      if (!S.loadingT) S.loadingT = now;
      if (now - S.loadingT > 15000) {
        var box = ld.parentElement, x = null;
        for (var k = 0; k < 4 && box && !x; k++, box = box.parentElement)
          x = Array.prototype.slice.call(box.querySelectorAll("ion-icon, button, ion-button, span, div")).filter(function (e) {
            return vis(e) && (/close/i.test((e.getAttribute("name") || "") + " " + (e.getAttribute("class") || "")) || /^[×✕xX]$/.test(txt(e)));
          })[0] || null;
        if (!x) for (box = ld.parentElement, k = 0; k < 4 && box && !x; k++, box = box.parentElement)   // wider: i / svg / img / a, "times" / "cancel" / "dismiss"
          x = Array.prototype.slice.call(box.querySelectorAll("*")).filter(function (e) {
            if (!vis(e) || e === ld) return false;
            var a = [e.getAttribute("name"), e.getAttribute("class"), e.getAttribute("title"), e.getAttribute("aria-label"), e.getAttribute("icon")].join(" ");
            return /close|times|cancel|dismiss/i.test(a) || (e.children.length === 0 && /^[×✕✖xX]$/.test(txt(e)));
          })[0] || null;
        if (x) { click(x.closest("ion-button, button, a, [role=button]") || x); S.loadingT = now; S.ldClicks = (S.ldClicks || 0) + 1;
          if (S.ldClicks < 4) return { s: "nav", msg: t.name + " - closed the ERP's stuck Loading box" }; }
        if (now - S.loadingT > 25000 || (S.ldClicks || 0) >= 4) {   // no × that works: the box (and a dark layer over the page) is put away
          var fx = ld; for (var q = 0; q < 6 && fx && fx !== document.body; q++, fx = fx.parentElement) if (getComputedStyle(fx).position === "fixed") break;
          if (fx && fx !== document.body) fx.style.display = "none";
          Array.prototype.slice.call(document.querySelectorAll("ion-backdrop, .loading-backdrop, .backdrop, [class*=overlay]")).forEach(function (o) {
            if (vis(o) && !txt(o) && o.getBoundingClientRect().width > innerWidth * 0.8) o.style.pointerEvents = "none";
          });
          S.loadingT = now; S.ldClicks = 0;
          return { s: "nav", msg: t.name + " - put away the ERP's stuck Loading box" };
        }
      }
    } else S.loadingT = 0;
    if (!S.navT0) S.navT0 = now;
    if (now - S.navT0 > 120000) return { s: "manual", msg: "Open the \"" + t.name + "\" screen yourself - " + (REP[mode] ? "the report is read" : "the entry starts") + " as soon as it is open." };
    if (now - S.lastAct < 2500) return { s: "nav", msg: t.name + ": opening…" };
    if (S.openT && now - S.openT < 20000 && !searchOpen()) return { s: "nav", msg: t.name + ": opening…" };   // Open pressed - let the page come up
    S.lastAct = now;
    // 03-Dec-2026: no automatic ERP Logout / fresh login when the Quick Search icon is late - the ERP page sometimes
    // just opens slowly, and the Logout then broke a login that was fine. The app waits (2 min, then asks to open by hand).
    var did = nav(t);
    if (did === "no-icon") return { s: "blank", secs: 0, msg: "waiting for the ERP page (no Quick Search yet)" };
    if (/^(icon|Quick Search words|Alt\+Q)$/.test(did)) S.lastAct = now + 2000;   // give Quick Search 4.5 s to open (a 2nd tap would close it)
    return { s: "nav", msg: t.name + ": opening… (" + did + ")" };
  }

  window.MOLTRIX_DRIVER = { tick: tick, login: login, load: load, reset: reset, stockArgs: stockArgs, _stockParse: stockParse, _screenTitle: screenTitle };
})();
