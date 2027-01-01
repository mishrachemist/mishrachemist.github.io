/* ===================== FESTIVAL GREETING CARDS =====================
   01-Jan-2027 (user): on every festival a greeting card like the New Year one, as a notification, and it can be downloaded.
   Pictures: img/greet/<id>.jpg (card) and <id>-n.jpg (wide, for the notification), made by tools/greet. The list is written by tools/greet/json.mjs.
   Who shows the notification: the Android app itself (GreetWorker), browsers with notifications on (cloud: moltrix-wa-sync), and this page when it is opened on the day.
   Opens from: the notification (/?greet=<id>), the festival chip or sticker on Home, and the side menu. */
(function () {
  const LIST = /* LIST */[
    {"id":"newyear-2028","name":"New Year 2028","title":"Happy New Year","body":"May you reach every peak you aim for in 2028, with good health, happiness and success.","dates":["2028-01-01"]},
    {"id":"newyear-2027","name":"New Year 2027","title":"Happy New Year","body":"May you reach every peak you aim for in 2027, with good health, happiness and success.","dates":["2027-01-01"]},
    {"id":"sankranti","name":"Makar Sankranti","title":"Happy Makar Sankranti","body":"May your hopes rise as high as the kites, and may the new sun bring warmth and plenty to your home.","dates":["2027-01-15","2028-01-14"]},
    {"id":"republic","name":"Republic Day","title":"Happy Republic Day","body":"Let us carry the promise of our Constitution forward with honest work, unity and pride.","dates":["2027-01-26","2028-01-26"]},
    {"id":"vasant","name":"Vasant Panchami","title":"Happy Vasant Panchami","body":"May Maa Saraswati bless you with knowledge, wisdom and a voice that is always true.","dates":["2027-02-11","2028-01-31"]},
    {"id":"shivratri","name":"Maha Shivratri","title":"Happy Maha Shivratri","body":"May Lord Shiva bless you with strength, peace and the courage to overcome every difficulty.","dates":["2027-03-06","2028-02-22"]},
    {"id":"eid","name":"Eid Mubarak","title":"Eid Mubarak","body":"May this Eid bring peace to your home, joy to your family and blessings to all you do.","dates":["2027-03-10"]},
    {"id":"holi","name":"Holi","title":"Happy Holi","body":"May your life be filled with the colours of joy, friendship, good health and success.","dates":["2027-03-22","2028-03-10"]},
    {"id":"ugadi","name":"Ugadi","title":"Happy Ugadi","body":"May the new year bring a good share of sweetness, new beginnings and prosperity to your family.","dates":["2027-04-07","2028-03-26"]},
    {"id":"baisakhi","name":"Baisakhi","title":"Happy Baisakhi","body":"May every effort you have sown return to you as a golden harvest of happiness and success.","dates":["2027-04-14"]},
    {"id":"ramnavami","name":"Ram Navami","title":"Happy Ram Navami","body":"May Lord Ram guide you on the path of truth, duty and kindness, today and always.","dates":["2027-04-15","2028-04-03"]},
    {"id":"hanuman","name":"Hanuman Jayanti","title":"Happy Hanuman Jayanti","body":"May Lord Hanuman bless you with strength, courage and devotion in everything you do.","dates":["2027-04-20","2028-04-08"]},
    {"id":"eid-adha","name":"Eid al-Adha Mubarak","title":"Eid al-Adha Mubarak","body":"May your prayers be accepted and your home be filled with peace, kindness and plenty.","dates":["2027-05-17"]},
    {"id":"buddha","name":"Buddha Purnima","title":"Happy Buddha Purnima","body":"May the light of wisdom and compassion bring calm to your mind and peace to your life.","dates":["2027-05-20","2028-05-08"]},
    {"id":"guru","name":"Guru Purnima","title":"Happy Guru Purnima","body":"With gratitude to every teacher who showed us the way. May their light always guide you.","dates":["2027-07-18","2028-07-06"]},
    {"id":"independence","name":"Independence Day","title":"Happy Independence Day","body":"Freedom was their gift to us. Our best work is our gift to the nation. Jai Hind!","dates":["2027-08-15","2028-08-15"]},
    {"id":"rakhi","name":"Raksha Bandhan","title":"Happy Raksha Bandhan","body":"May the thread of love and trust between brothers and sisters grow stronger every year.","dates":["2027-08-17","2028-08-04"]},
    {"id":"janmashtami","name":"Janmashtami","title":"Happy Janmashtami","body":"May Lord Krishna fill your life with love, laughter and the sweet music of happiness.","dates":["2027-08-25","2028-08-13"]},
    {"id":"ganesh","name":"Ganesh Chaturthi","title":"Happy Ganesh Chaturthi","body":"May Lord Ganesha remove every obstacle and bless your new beginnings with success.","dates":["2027-09-04","2028-08-23"]},
    {"id":"onam","name":"Onam","title":"Happy Onam","body":"May the colours of Onam bring harmony, happiness and a rich harvest to your home.","dates":["2027-09-12","2028-09-01"]},
    {"id":"navratri","name":"Navratri","title":"Happy Navratri","body":"May Maa Durga bless you with strength, good health and joy through these nine nights.","dates":["2027-09-30","2028-09-19"]},
    {"id":"dussehra","name":"Dussehra","title":"Happy Dussehra","body":"May truth win over every wrong, and may courage light the way ahead for you.","dates":["2027-10-09","2028-09-27"]},
    {"id":"dhanteras","name":"Dhanteras","title":"Happy Dhanteras","body":"May your home be blessed with good health, good fortune and lasting prosperity.","dates":["2027-10-27","2028-10-15"]},
    {"id":"diwali","name":"Diwali","title":"Happy Diwali","body":"May the lights of Diwali fill your life with happiness, good health and success.","dates":["2027-10-29","2028-10-17"]},
    {"id":"bhaidooj","name":"Bhai Dooj","title":"Happy Bhai Dooj","body":"May the bond of love between brothers and sisters stay as bright as this lamp, always.","dates":["2027-10-31","2028-10-19"]},
    {"id":"chhath","name":"Chhath Puja","title":"Happy Chhath Puja","body":"May Surya Dev and Chhathi Maiya bless your family with good health, happiness and plenty.","dates":["2027-11-04","2028-10-23"]},
    {"id":"gurunanak","name":"Guru Nanak Jayanti","title":"Happy Gurpurab","body":"May the teachings of Guru Nanak Dev Ji fill your life with light, service and peace.","dates":["2027-11-14"]},
    {"id":"christmas","name":"Christmas","title":"Merry Christmas","body":"May your home be filled with warmth, laughter and the quiet joy of Christmas.","dates":["2027-12-25","2028-12-25"]}
  ]/* END */;
  const pad = n => String(n).padStart(2, "0"), isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => { const t = isoOf(new Date()); return LIST.find(g => g.dates.includes(t)) || null; };
  const nextDate = g => { const t = isoOf(new Date()); return g.dates.find(d => d >= t) || ""; };
  const nice = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
  const pic = (g, n) => `img/greet/${g.id}${n ? "-n" : ""}.jpg`, fileName = g => "Moltrix " + g.title.replace(/[^\w ]/g, " ") + " " + (nextDate(g) || g.dates[g.dates.length - 1]).slice(0, 4) + ".jpg";
  const say = (t, c) => { const s = ov && ov.querySelector(".gcMsg"); if (s) { s.textContent = t; s.className = "gcMsg" + (c ? " " + c : ""); } };
  const blobOf = async g => { const r = await fetch(pic(g)); if (!r.ok) throw new Error("picture not loaded"); return r.blob(); };
  const b64 = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1]); f.onerror = no; f.readAsDataURL(b); });
  let ov = null, at = 0;
  const order = () => LIST.filter(nextDate).sort((a, b) => nextDate(a) < nextDate(b) ? -1 : 1);

  async function download(g) {
    try {
      const b = await blobOf(g);
      if (window.MoltrixApp && MoltrixApp.saveFile) { MoltrixApp.saveFile(fileName(g), "image/jpeg", await b64(b)); return; }
      const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = fileName(g); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); say("Downloaded");
    } catch (e) { say("Not downloaded: " + e.message, "bad"); }
  }
  async function share(g) {
    try {
      const b = await blobOf(g);
      if (window.MoltrixApp && MoltrixApp.shareFile) { MoltrixApp.shareFile(fileName(g), "image/jpeg", await b64(b), g.title); return; }
      const f = new File([b], fileName(g), { type: "image/jpeg" });
      if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: g.title }); else { say("This browser cannot share a picture - use Download", "bad"); }
    } catch (e) { if (e && e.name !== "AbortError") say("Not shared: " + e.message, "bad"); }
  }
  function close() { if (!ov) return; ov.remove(); ov = null; document.removeEventListener("keydown", key); document.documentElement.classList.remove("gcOpen"); }
  const key = e => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
  const step = d => { const L = order(); if (!ov || ov.dataset.v !== "card") return; at = (at + d + L.length) % L.length; card(L[at]); };
  function shell(v, html) {
    if (!ov) { ov = document.createElement("div"); ov.className = "gcOv"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Greeting cards"); document.body.appendChild(ov); document.addEventListener("keydown", key); document.documentElement.classList.add("gcOpen");
      let x0 = null; ov.addEventListener("touchstart", e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true }); ov.addEventListener("touchend", e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 60) step(d < 0 ? 1 : -1); });
      ov.addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (!b) { if (e.target === ov) close(); return; } const a = b.dataset.g, L = order(), g = L[at] || LIST[0];
        if (a === "x") close(); else if (a === "all") grid(); else if (a === "prev") step(-1); else if (a === "next") step(1); else if (a === "dl") download(ov._g || g); else if (a === "sh") share(ov._g || g); else if (a === "open") open(b.dataset.id); }); }
    ov.dataset.v = v; ov.innerHTML = html; ov.scrollTop = 0;
  }
  function card(g) {
    shell("card", `<div class="gcTop"><button type="button" data-g="all">All cards</button><span>${nice(nextDate(g) || g.dates[g.dates.length - 1])}</span><button type="button" data-g="x" aria-label="Close">✕</button></div>
      <div class="gcMid"><button type="button" class="gcArr" data-g="prev" aria-label="Previous card">‹</button><img src="${pic(g)}" alt="${g.title}. ${g.body}" width="1080" height="1350"><button type="button" class="gcArr" data-g="next" aria-label="Next card">›</button></div>
      <div class="gcBtns"><button type="button" class="gcGo" data-g="dl">⬇ Download</button><button type="button" data-g="sh">Share</button></div><div class="gcMsg" role="status"></div>`);
    ov._g = g;
  }
  function grid() { shell("grid", `<div class="gcTop"><b>Greeting cards</b><button type="button" data-g="x" aria-label="Close">✕</button></div><div class="gcGrid">${order().map(g => `<button type="button" data-g="open" data-id="${g.id}"><img src="${pic(g, 1)}" alt="" width="1000" height="500" loading="lazy"><b>${g.name}</b><span>${nice(nextDate(g))}</span></button>`).join("")}</div>`); }
  function open(id) { const g = LIST.find(x => x.id === id); if (!g) { grid(); return; } at = Math.max(0, order().indexOf(g)); card(g); }

  /* the page is open on the day: one notification per day (the same tag as the cloud's, so it never shows twice) */
  async function notifyToday() {
    const g = today(); if (!g || window.MoltrixApp) return;
    const k = isoOf(new Date()); try { if (localStorage.getItem("greetShown") === k) return; } catch (e) { return; }
    try {
      if (!("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker) return;
      const reg = await navigator.serviceWorker.getRegistration(); if (!reg || !reg.showNotification) return;
      localStorage.setItem("greetShown", k);
      if ((await reg.getNotifications({ tag: "moltrix-greet" })).length) return;
      await reg.showNotification(g.title, { body: g.body, tag: "moltrix-greet", icon: "icons/icon-192.png", image: pic(g, 1), data: { url: "./?greet=" + g.id } });
    } catch (e) {}
  }
  function start() {
    const id = new URLSearchParams(location.search).get("greet");
    if (id) { open(/^[\w-]{1,40}$/.test(id) ? id : ""); try { const u = new URL(location.href); u.searchParams.delete("greet"); history.replaceState(history.state, "", u); } catch (e) {} }
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.greet) open(String(e.data.greet)); });
    document.addEventListener("click", e => {
      if (e.target.closest("#navGreetItem")) { const nd = document.getElementById("navDrawerBackdrop"); if (nd) nd.click(); grid(); return; }
      const g = today(); if (!g) return;
      if (e.target.closest(".fxChip.fest") || e.target.closest("#dayStickerWrap .daySticker, #dayStickerWrap .dcFest")) open(g.id);
    });
    const tick = () => { if (!document.hidden) notifyToday(); }; setTimeout(tick, 6000); document.addEventListener("visibilitychange", tick);
  }
  window.mzGreet = { list: LIST, today, open, all: grid, close, notifyToday, fileName };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
