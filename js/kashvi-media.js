/* Kashvi - photos and videos (11-Dec-2026)
   Everything here runs on the phone (canvas + MediaRecorder), free:
     edit_photo     crop, rotate, flip, resize, compress, brightness / contrast / colour, auto-enhance, sharpen,
                    grey, blur an area, and marks: text, arrow, circle, box
     make_poster    poster / notice / certificate from a template (company name, date, optional photo, signature)
     edit_video     trim, mute, make smaller (compress), join clips, speed
     make_slideshow photos + captions -> a short video
   AI (Cloudflare Workers AI through the Moltrix relay Worker, which checks that the token belongs to an owner account):
     generate_image (free daily quota), ai_edit_photo (free daily quota), generate_video (costs money - the user
     confirms each time).
   Files are kept by name for this session: what the user attaches with 📎 and what Kashvi makes, so one result
   can be edited again ("make it smaller", "add a title"). */
(function () {
  "use strict";
  const AI_URL = "https://moltrix-relay.mishrachemist.workers.dev/ai";
  const media = {};          // name -> { blob, kind: "image" | "video", w, h, dur }
  const order = [];          // names, newest last
  let made = 0;
  const $ = id => document.getElementById(id);

  // ---------- the session's files ----------
  function put(name, blob, info) {
    let n = name, i = 2;
    while (media[n] && media[n].blob !== blob) { n = name.replace(/(\.\w+)?$/, "-" + i++ + "$1"); }
    media[n] = Object.assign({ blob, kind: /^video\//.test(blob.type) ? "video" : "image" }, info || {});
    const k = order.indexOf(n); if (k >= 0) order.splice(k, 1); order.push(n);
    return n;
  }
  function find(name, kind) {
    const n = String(name || "").trim().toLowerCase();
    const list = order.slice().reverse().filter(k => !kind || media[k].kind === kind);
    if (!n) return list[0] || null;
    const base = k => k.toLowerCase().replace(/\.\w+$/, "");
    return list.find(k => k.toLowerCase() === n) || list.find(k => base(k) === n.replace(/\.\w+$/, ""))
      || list.find(k => k.toLowerCase().includes(n)) || null;
  }
  const newName = (base, ext) => base + "-" + (++made) + "." + ext;
  function list() { return order.map(n => ({ name: n, kind: media[n].kind, width: media[n].w, height: media[n].h, seconds: media[n].dur ? Math.round(media[n].dur * 10) / 10 : undefined, kb: Math.round(media[n].blob.size / 1024) })); }

  // ---------- loading pictures and videos ----------
  function loadImage(blob) {
    return new Promise((res, rej) => {
      const img = new Image(), u = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error("picture could not be opened")); };
      img.src = u;
    });
  }
  function loadVideo(blob) {
    return new Promise((res, rej) => {
      const v = document.createElement("video"); v.preload = "auto"; v.playsInline = true; v.crossOrigin = "anonymous";
      v.onloadedmetadata = () => {
        if (v.duration === Infinity || isNaN(v.duration)) {   // MediaRecorder files: seek far to learn the length
          v.ontimeupdate = () => { v.ontimeupdate = null; v.currentTime = 0; res(v); };
          v.currentTime = 1e7;
        } else res(v);
      };
      v.onerror = () => rej(new Error("video could not be opened"));
      v.src = URL.createObjectURL(blob);
    });
  }
  async function register(file) {   // a file the user attached
    const kind = /^video\//.test(file.type) || /\.(mp4|webm|mov|3gp|mkv)$/i.test(file.name) ? "video" : "image";
    let info = {};
    try {
      if (kind === "image") { const img = await loadImage(file); info = { w: img.naturalWidth, h: img.naturalHeight }; }
      else { const v = await loadVideo(file); info = { w: v.videoWidth, h: v.videoHeight, dur: v.duration }; URL.revokeObjectURL(v.src); }
    } catch (e) {}
    const blob = file.type ? file : new Blob([file], { type: kind === "video" ? "video/mp4" : "image/jpeg" });
    const name = put(file.name || (kind + ".bin"), blob, info);
    return Object.assign({ name, kind }, info);
  }

  // ---------- showing a result in the chat ----------
  function show(name, note) {
    const m = media[name]; if (!m) return;
    const bubble = typeof askDataAppendMessage === "function" ? (window._askChatTarget = "kashviChat", askDataAppendMessage(note || name, false)) : null;
    if (!bubble) return;
    const url = URL.createObjectURL(m.blob);
    const el = document.createElement(m.kind === "video" ? "video" : "img");
    el.src = url; el.style.cssText = "display:block;max-width:100%;max-height:320px;border-radius:8px;margin-top:8px;background:#000";
    if (m.kind === "video") { el.controls = true; el.playsInline = true; }
    bubble.appendChild(el);
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:8px";
    const btn = (label, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.className = "secondary"; b.style.cssText = "flex:1;min-width:110px;margin:0"; b.onclick = fn; row.appendChild(b); return b; };
    btn("⬇️ Download", () => { const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); });
    if (navigator.canShare) {
      btn("📤 Share", async () => {
        const f = new File([m.blob], name, { type: m.blob.type });
        try { if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: name }); else throw new Error("x"); }
        catch (e) { if (e && e.name !== "AbortError") alert("Sharing is not available here - use Download."); }
      });
    }
    if (m.pdf) btn("📄 PDF", () => { const a = document.createElement("a"); a.href = URL.createObjectURL(m.pdf); a.download = name.replace(/\.\w+$/, ".pdf"); document.body.appendChild(a); a.click(); a.remove(); });
    bubble.appendChild(row);
    const chat = $("kashviChat"); if (chat) chat.scrollTop = chat.scrollHeight;
  }
  function status(text) {
    if (typeof askDataAppendMessage !== "function") return { set() {}, done() {} };
    window._askChatTarget = "kashviChat";
    const b = askDataAppendMessage(text, false);
    return { set(t) { b.textContent = t; }, done() { b.remove(); } };
  }
  const canvasBlob = (cv, type, q) => new Promise(res => cv.toBlob(b => res(b), type, q));
  const pct = (v, total, dflt) => { const n = parseFloat(v); return (isNaN(n) ? dflt : n) / 100 * total; };
  const r1 = x => Math.round(x * 10) / 10;

  // =================== edit_photo ===================
  async function editPhoto(a) {
    const src = find(a.name, "image"); if (!src) return { error: "NOT FOUND - attach a photo with 📎 first (or make one)" };
    let cv = document.createElement("canvas"), img = await loadImage(media[src].blob);
    cv.width = img.naturalWidth; cv.height = img.naturalHeight; cv.getContext("2d").drawImage(img, 0, 0);
    const steps = Array.isArray(a.steps) ? a.steps.slice(0, 30) : [];
    if (!steps.length) return { error: "no steps given" };
    const done = [];
    const fresh = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
    for (const s of steps) {
      const op = String(s.op || "").toLowerCase(), W = cv.width, H = cv.height;
      if (op === "crop") {
        const x = pct(s.x, W, 0), y = pct(s.y, H, 0), w = pct(s.w, W, 100) || W - x, h = pct(s.h, H, 100) || H - y;
        const c = fresh(Math.min(w, W - x), Math.min(h, H - y)); c.getContext("2d").drawImage(cv, x, y, c.width, c.height, 0, 0, c.width, c.height); cv = c;
      } else if (op === "crop_ratio") {
        const m = /^(\d+(?:\.\d+)?)\s*[:x\/]\s*(\d+(?:\.\d+)?)$/.exec(String(s.ratio || "1:1")); if (!m) throw new Error("ratio like 1:1, 4:3, 16:9");
        const want = +m[1] / +m[2]; let w = W, h = W / want; if (h > H) { h = H; w = H * want; }
        const c = fresh(w, h); c.getContext("2d").drawImage(cv, (W - w) / 2, (H - h) / 2, w, h, 0, 0, c.width, c.height); cv = c;
      } else if (op === "rotate") {
        const d = ((Math.round((+s.deg || 90) / 90) * 90) % 360 + 360) % 360; if (!d) continue;
        const c = d === 180 ? fresh(W, H) : fresh(H, W), g = c.getContext("2d");
        g.translate(c.width / 2, c.height / 2); g.rotate(d * Math.PI / 180); g.drawImage(cv, -W / 2, -H / 2); cv = c;
      } else if (op === "flip") {
        const c = fresh(W, H), g = c.getContext("2d"), v = /^v/i.test(s.dir || "h");
        g.translate(v ? 0 : W, v ? H : 0); g.scale(v ? 1 : -1, v ? -1 : 1); g.drawImage(cv, 0, 0); cv = c;
      } else if (op === "resize") {
        let w = +s.width || 0, h = +s.height || 0; const max = +s.max_side || 0;
        if (max) { const k = max / Math.max(W, H); w = W * k; h = H * k; }
        else if (w && !h) h = H * w / W; else if (h && !w) w = W * h / H;
        if (!w || !h) throw new Error("resize needs width, height or max_side");
        if (w > 6000 || h > 6000) throw new Error("max 6000 px");
        const c = fresh(w, h), g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(cv, 0, 0, c.width, c.height); cv = c;
      } else if (op === "adjust" || op === "grayscale" || op === "auto_enhance") {
        const c = fresh(W, H), g = c.getContext("2d");
        let f = "";
        if (op === "adjust") f = `brightness(${+s.brightness || 100}%) contrast(${+s.contrast || 100}%) saturate(${s.saturation == null ? 100 : +s.saturation}%)`;
        if (op === "grayscale") f = "grayscale(100%)";
        if (op === "auto_enhance") {   // stretch the levels: the darkest 1% becomes black, the brightest 1% white
          const gc = cv.getContext("2d"), id = gc.getImageData(0, 0, W, H), d = id.data, hist = new Uint32Array(256);
          const stride = Math.max(1, Math.floor(d.length / 4 / 200000)) * 4;
          let n = 0; for (let i = 0; i < d.length; i += stride) { hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++; n++; }
          let lo = 0, hi = 255, acc = 0; while (lo < 254 && (acc += hist[lo]) < n * 0.01) lo++; acc = 0; while (hi > lo + 1 && (acc += hist[hi]) < n * 0.01) hi--;
          const k = 255 / (hi - lo), lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = (v - lo) * k;
          for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
          gc.putImageData(id, 0, 0); done.push(op); continue;
        }
        g.filter = f; g.drawImage(cv, 0, 0); cv = c;
      } else if (op === "sharpen") {
        const g = cv.getContext("2d"), id = g.getImageData(0, 0, W, H), d = id.data, o = new Uint8ClampedArray(d), amt = Math.min(2, Math.max(0.2, +s.amount || 0.6));
        if (W * H > 12e6) throw new Error("photo too large to sharpen - resize first");
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const i = (y * W + x) * 4;
          for (let c = 0; c < 3; c++) { const v = o[i + c] * (1 + 4 * amt) - amt * (o[i - 4 + c] + o[i + 4 + c] + o[i - W * 4 + c] + o[i + W * 4 + c]); d[i + c] = v; }
        }
        g.putImageData(id, 0, 0);
      } else if (op === "blur_area") {
        const x = pct(s.x, W, 0), y = pct(s.y, H, 0), w = pct(s.w, W, 20), h = pct(s.h, H, 20), g = cv.getContext("2d");
        const c = fresh(w, h), gc = c.getContext("2d"); gc.filter = `blur(${Math.max(6, Math.round(Math.max(W, H) / 80))}px)`; gc.drawImage(cv, x, y, w, h, 0, 0, w, h);
        g.drawImage(c, x, y);
      } else if (op === "text" || op === "arrow" || op === "circle" || op === "rect" || op === "box") {
        const g = cv.getContext("2d"), color = String(s.color || (op === "text" ? "#ffffff" : "#ff1744")).slice(0, 30), lw = Math.max(3, Math.round(Math.max(W, H) / 250) * (+s.thickness || 1));
        g.strokeStyle = color; g.fillStyle = color; g.lineWidth = lw; g.lineCap = "round"; g.lineJoin = "round";
        if (op === "text") {
          const size = Math.max(10, pct(s.size, W, 5)), x = pct(s.x, W, 5), y = pct(s.y, H, 8), text = String(s.text || "").slice(0, 300);
          g.font = `bold ${Math.round(size)}px system-ui, "Noto Sans Devanagari", sans-serif`; g.textBaseline = "top";
          const lines = text.split("\n"), lh = size * 1.25, tw = Math.max(...lines.map(l => g.measureText(l).width));
          if (s.bg !== false && s.bg !== "none") { g.fillStyle = typeof s.bg === "string" ? s.bg : "rgba(0,0,0,.55)"; g.fillRect(x - size * 0.3, y - size * 0.2, tw + size * 0.6, lh * lines.length + size * 0.2); }
          g.fillStyle = color; lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
        } else if (op === "arrow") {
          const x1 = pct(s.x1, W, 10), y1 = pct(s.y1, H, 10), x2 = pct(s.x2, W, 50), y2 = pct(s.y2, H, 50), ang = Math.atan2(y2 - y1, x2 - x1), hl = lw * 5;
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
          g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - hl * Math.cos(ang - 0.45), y2 - hl * Math.sin(ang - 0.45)); g.lineTo(x2 - hl * Math.cos(ang + 0.45), y2 - hl * Math.sin(ang + 0.45)); g.closePath(); g.fill();
        } else if (op === "circle") {
          g.beginPath(); g.arc(pct(s.x, W, 50), pct(s.y, H, 50), Math.max(lw * 2, pct(s.r, Math.min(W, H), 10)), 0, Math.PI * 2); g.stroke();
        } else {
          g.strokeRect(pct(s.x, W, 10), pct(s.y, H, 10), pct(s.w, W, 30), pct(s.h, H, 30));
        }
      } else throw new Error("unknown step: " + op + " (crop, crop_ratio, rotate, flip, resize, adjust, auto_enhance, sharpen, grayscale, blur_area, text, arrow, circle, rect)");
      done.push(op);
    }
    // save: JPEG by default; max_kb lowers the quality (and size if needed) until it fits
    const png = /png/i.test(a.format || ""), maxKb = +a.max_kb || 0;
    let q = Math.min(0.95, Math.max(0.3, +a.quality ? +a.quality / (+a.quality > 1 ? 100 : 1) : 0.88)), blob = await canvasBlob(cv, png ? "image/png" : "image/jpeg", q);
    if (maxKb && !png) {
      let tries = 0;
      while (blob.size / 1024 > maxKb && tries++ < 12) {
        if (q > 0.45) q -= 0.08; else { const c = fresh(cv.width * 0.85, cv.height * 0.85); c.getContext("2d").drawImage(cv, 0, 0, c.width, c.height); cv = c; }
        blob = await canvasBlob(cv, "image/jpeg", q);
      }
    }
    const name = put(newName(src.replace(/\.\w+$/, "").slice(0, 30) + "-edit", png ? "png" : "jpg"), blob, { w: cv.width, h: cv.height });
    show(name, "🖼️ " + name + " - " + done.join(", "));
    return { created: name, from: src, width: cv.width, height: cv.height, kb: Math.round(blob.size / 1024), steps_done: done };
  }

  // =================== make_poster ===================
  function wrap(g, text, maxW) {
    const out = [];
    String(text || "").split("\n").forEach(par => {
      const words = par.split(/\s+/); let line = "";
      words.forEach(w => { const t = line ? line + " " + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; });
      out.push(line);
    });
    return out;
  }
  async function makePoster(a) {
    const kind = /cert/i.test(a.kind) ? "certificate" : /notice/i.test(a.kind) ? "notice" : "poster";
    const size = String(a.size || (kind === "certificate" ? "a4_landscape" : "a4")).toLowerCase();
    const dims = { a4: [1240, 1754], a4_landscape: [1754, 1240], square: [1080, 1080], story: [1080, 1920] }[size] || [1240, 1754];
    const [W, H] = dims, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d"), col = /^#[0-9a-f]{3,8}$/i.test(a.color || "") ? a.color : "#0d3b66";
    const F = (px, bold) => `${bold ? "bold " : ""}${Math.round(px)}px system-ui, "Noto Sans Devanagari", Georgia, serif`;
    const co = typeof COMPANY !== "undefined" ? COMPANY : {};
    const logoOn = a.logo !== false && co.logo;
    const imgOf = async src => { try { return await loadImage(await (await fetch(src)).blob()); } catch (e) { return null; } };
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
    const today = new Date(), dateTxt = a.date || [String(today.getDate()).padStart(2, "0"), String(today.getMonth() + 1).padStart(2, "0"), today.getFullYear()].join("-");
    if (kind === "certificate") {
      g.strokeStyle = col; g.lineWidth = 18; g.strokeRect(40, 40, W - 80, H - 80); g.lineWidth = 4; g.strokeRect(78, 78, W - 156, H - 156);
      let y = 150;
      if (logoOn) { const im = await imgOf(co.logo); if (im) { const h = 110, w = im.naturalWidth * h / im.naturalHeight; g.drawImage(im, (W - w) / 2, y, w, h); y += h + 30; } }
      g.textAlign = "center"; g.fillStyle = "#333"; g.font = F(34); if (co.name) { g.fillText(co.name, W / 2, y + 30); y += 60; }
      g.fillStyle = col; g.font = F(86, true); g.fillText(String(a.title || "Certificate").slice(0, 60), W / 2, y + 90); y += 150;
      g.fillStyle = "#444"; g.font = F(34); g.fillText(String(a.subtitle || "This is to certify that").slice(0, 90), W / 2, y + 20); y += 90;
      g.fillStyle = "#111"; g.font = F(72, true); g.fillText(String(a.name || "").slice(0, 60), W / 2, y + 40);
      g.strokeStyle = "#999"; g.lineWidth = 2; g.beginPath(); g.moveTo(W / 2 - 420, y + 62); g.lineTo(W / 2 + 420, y + 62); g.stroke(); y += 130;
      g.fillStyle = "#333"; g.font = F(34); wrap(g, a.body || "", W - 420).slice(0, 6).forEach((l, i) => g.fillText(l, W / 2, y + i * 50));
      g.textAlign = "left"; g.font = F(30); g.fillStyle = "#333"; g.fillText("Date: " + dateTxt, 200, H - 200);
      g.textAlign = "right";
      if (a.signature !== false && typeof SIGNATURE_IMG !== "undefined" && SIGNATURE_IMG) { const im = await imgOf(SIGNATURE_IMG); if (im) { const h = 90, w = im.naturalWidth * h / im.naturalHeight; g.drawImage(im, W - 200 - w, H - 330, w, h); } }
      g.beginPath(); g.moveTo(W - 520, H - 230); g.lineTo(W - 200, H - 230); g.stroke();
      g.fillText(String(a.footer || "Authorised signatory").slice(0, 60), W - 200, H - 200);
    } else {
      const band = kind === "notice" ? H * 0.12 : H * 0.2;
      g.fillStyle = col; g.fillRect(0, 0, W, band);
      let lx = 60;
      if (logoOn) { const im = await imgOf(co.logo); if (im) { const h = band * 0.55, w = im.naturalWidth * h / im.naturalHeight; g.fillStyle = "#fff"; g.fillRect(50, (band - h) / 2 - 10, w + 20, h + 20); g.drawImage(im, 60, (band - h) / 2, w, h); lx = 100 + w; } }
      g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "middle";
      g.font = F(kind === "notice" ? W / 26 : W / 18, true);
      const tl = wrap(g, kind === "notice" ? (a.title || "NOTICE").toUpperCase() : (a.title || ""), W - lx - 60).slice(0, 2);
      tl.forEach((l, i) => g.fillText(l, lx, band / 2 + (i - (tl.length - 1) / 2) * W / 16));
      g.textBaseline = "alphabetic";
      let y = band + 80;
      if (a.subtitle) { g.fillStyle = col; g.font = F(W / 30, true); wrap(g, a.subtitle, W - 120).slice(0, 3).forEach(l => { g.fillText(l, 60, y); y += W / 24; }); y += 20; }
      const ph = a.photo ? find(a.photo, "image") : null;   // only when a photo is asked for
      if (ph) {
        const im = await loadImage(media[ph].blob), maxH = H * 0.32, w = Math.min(W - 120, im.naturalWidth * maxH / im.naturalHeight), h = im.naturalHeight * w / im.naturalWidth;
        g.drawImage(im, (W - w) / 2, y, w, h); y += h + 50;
      }
      if (kind === "poster" && String(a.body || "").length < 160) {   // a short poster text: big, in the middle of the free space
        g.font = F(W / 15, true); g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle";
        const ls = wrap(g, a.body || "", W - 140).slice(0, 4), lh2 = W / 12, top = y + (H - 140 - y - ls.length * lh2) / 2 + lh2 / 2;
        ls.forEach((l, i) => g.fillText(l, W / 2, top + i * lh2)); g.textAlign = "left"; g.textBaseline = "alphabetic";
      } else {
        g.fillStyle = "#222"; g.font = F(W / 32);
        const lh = W / 22;
        wrap(g, a.body || "", W - 120).forEach(l => { if (y < H - 220) { g.fillText(l, 60, y); y += lh; } });
      }
      g.fillStyle = col; g.fillRect(0, H - 120, W, 120);
      g.fillStyle = "#fff"; g.font = F(W / 50); g.textBaseline = "middle";
      g.fillText(String(a.footer || co.name || "").slice(0, 90), 60, H - 60);
      g.textAlign = "right"; g.fillText(dateTxt, W - 60, H - 60);
    }
    const blob = await canvasBlob(cv, "image/png");
    let pdf = null;
    try {
      const { jsPDF } = window.jspdf, land = W > H, doc = new jsPDF({ orientation: land ? "landscape" : "portrait", unit: "pt", format: size.startsWith("a4") ? "a4" : [W * 0.75, H * 0.75] });
      const pw = doc.internal.pageSize.getWidth(), phh = doc.internal.pageSize.getHeight();
      doc.addImage(cv.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, phh); pdf = doc.output("blob");
    } catch (e) {}
    const name = put(newName(kind, "png"), blob, { w: W, h: H, pdf });
    if (pdf) media[name].pdf = pdf;
    show(name, (kind === "certificate" ? "🎖️ " : kind === "notice" ? "📢 " : "🖼️ ") + name);
    return { created: name, kind, size, width: W, height: H, pdf: !!pdf };
  }

  // =================== video: recording a canvas (+ sound) ===================
  function pickMime() {
    const c = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    return c.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
  }
  function recorder(canvas, audioStream, bitrate) {
    const tracks = canvas.captureStream(30).getVideoTracks().concat(audioStream ? audioStream.getAudioTracks() : []);
    const mime = pickMime(); if (!window.MediaRecorder) throw new Error("this phone cannot record video");
    const rec = new MediaRecorder(new MediaStream(tracks), Object.assign({ videoBitsPerSecond: bitrate }, mime ? { mimeType: mime } : {}));
    const parts = []; rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = () => res(new Blob(parts, { type: (rec.mimeType || mime || "video/webm").split(";")[0] })); });
    return { rec, stopped };
  }
  const extOf = t => /mp4/.test(t) ? "mp4" : "webm";
  const fitSize = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2]; };

  // =================== edit_video ===================
  async function editVideo(a) {
    const names = (Array.isArray(a.names) && a.names.length ? a.names : [a.name || ""]).map(n => find(n, "video")).filter(Boolean);
    if (!names.length) return { error: "NOT FOUND - attach a video with 📎 first" };
    const uniq = names.filter((n, i) => names.indexOf(n) === i).slice(0, 6);
    const vids = []; for (const n of uniq) vids.push(await loadVideo(media[n].blob));
    const maxSide = Math.min(1920, Math.max(240, +a.max_side || 1280)), speed = Math.min(4, Math.max(0.25, +a.speed || 1));
    const [W, H] = fitSize(vids[0].videoWidth || 1280, vids[0].videoHeight || 720, maxSide);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
    const mute = !!a.mute;
    let actx = null, dest = null;
    if (!mute) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); dest = actx.createMediaStreamDestination(); vids.forEach(v => actx.createMediaElementSource(v).connect(dest)); } catch (e) { actx = null; dest = null; } }
    const bitrate = Math.round((+a.bitrate_kbps || (W * H > 900000 ? 2500 : W * H > 400000 ? 1500 : 800)) * 1000);
    const { rec, stopped } = recorder(cv, dest && dest.stream, bitrate);
    // pieces: first clip from trim_start, last clip to trim_end (one clip: both)
    const pieces = vids.map((v, i) => ({ v, from: i === 0 ? Math.max(0, +a.trim_start || 0) : 0, to: i === vids.length - 1 && +a.trim_end > 0 ? Math.min(+a.trim_end, v.duration) : v.duration }));
    const total = pieces.reduce((s, p) => s + Math.max(0, p.to - p.from), 0) / speed;
    if (total <= 0.2) return { error: "nothing left after trimming (video is " + r1(vids[0].duration) + " s)" };
    if (total > 600) return { error: "max 10 minutes of output at a time" };
    const st = status("🎬 Making the video... 0%");
    if (actx && actx.state === "suspended") await actx.resume();
    rec.start(500);
    let doneSec = 0;
    for (const p of pieces) {
      const v = p.v; v.muted = mute || !dest; v.playbackRate = speed;
      v.style.cssText = "position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none"; document.body.appendChild(v);
      v.currentTime = p.from; await new Promise(r => { v.onseeked = () => r(); setTimeout(r, 1500); });
      try { await v.play(); } catch (e) { v.muted = true; await v.play(); }
      const limit = Date.now() + ((p.to - p.from) / speed * 1.5 + 15) * 1000;
      await new Promise(res => {
        let last = -1, still = Date.now();
        const tick = () => {
          const vw = v.videoWidth, vh = v.videoHeight, k = Math.min(W / vw, H / vh);
          g.fillStyle = "#000"; g.fillRect(0, 0, W, H); if (vw) g.drawImage(v, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);
          st.set("🎬 Making the video... " + Math.min(99, Math.round((doneSec + (v.currentTime - p.from) / speed) / total * 100)) + "%");
          if (v.currentTime !== last) { last = v.currentTime; still = Date.now(); }
          if (v.currentTime >= p.to - 0.04 || v.ended || Date.now() > limit || Date.now() - still > 6000) { v.pause(); res(); return; }
          if (document.hidden) setTimeout(tick, 33); else requestAnimationFrame(tick);
        };
        tick();
      });
      v.remove();
      doneSec += (p.to - p.from) / speed;
    }
    rec.stop(); const blob = await stopped; st.done();
    vids.forEach(v => URL.revokeObjectURL(v.src)); if (actx) actx.close().catch(() => {});
    const what = [uniq.length > 1 ? "joined " + uniq.length : "", +a.trim_start || +a.trim_end ? "trimmed" : "", mute ? "muted" : "", speed !== 1 ? speed + "x" : "", W + "x" + H].filter(Boolean).join(", ");
    const name = put(newName("video", extOf(blob.type)), blob, { w: W, h: H, dur: total });
    show(name, "🎬 " + name + " - " + what + ", " + r1(total) + " s, " + (blob.size / 1048576).toFixed(1) + " MB");
    return { created: name, from: uniq, seconds: r1(total), width: W, height: H, mb: +(blob.size / 1048576).toFixed(2), format: blob.type };
  }

  // =================== make_slideshow ===================
  async function makeSlideshow(a) {
    let names = (Array.isArray(a.names) && a.names.length ? a.names.map(n => find(n, "image")) : order.filter(n => media[n].kind === "image")).filter(Boolean);
    names = names.filter((n, i) => names.indexOf(n) === i).slice(0, 30);
    if (!names.length) return { error: "NOT FOUND - attach photos with 📎 first (you can pick several at once)" };
    const imgs = []; for (const n of names) imgs.push(await loadImage(media[n].blob));
    const shape = String(a.size || "landscape").toLowerCase(), [W, H] = shape === "portrait" ? [720, 1280] : shape === "square" ? [1080, 1080] : [1280, 720];
    const per = Math.min(15, Math.max(1, +a.seconds_per_photo || 3)), fade = a.transition === "none" ? 0 : 0.6;
    const caps = Array.isArray(a.captions) ? a.captions : [];
    const title = String(a.title || "").slice(0, 80), titleSec = title ? 2.5 : 0, total = titleSec + per * imgs.length;
    if (total > 300) return { error: "max 5 minutes" };
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
    const F = (px, b) => `${b ? "bold " : ""}${px}px system-ui, "Noto Sans Devanagari", sans-serif`;
    const drawImg = (im, t, alpha) => {   // cover the frame with a slow zoom
      const z = 1 + 0.06 * Math.min(1, t / per), k = Math.max(W / im.naturalWidth, H / im.naturalHeight) * z, w = im.naturalWidth * k, h = im.naturalHeight * k;
      g.globalAlpha = alpha; g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); g.globalAlpha = 1;
    };
    const drawCap = (txt, alpha) => {
      if (!txt) return; g.globalAlpha = alpha; g.font = F(Math.round(W / 28), true);
      const lines = wrap(g, String(txt).slice(0, 160), W - 80).slice(0, 3), lh = W / 22, bh = lines.length * lh + 30;
      g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(0, H - bh - 30, W, bh);
      g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; lines.forEach((l, i) => g.fillText(l, W / 2, H - bh - 30 + 15 + lh / 2 + i * lh));
      g.globalAlpha = 1;
    };
    const frame = t => {
      g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      if (t < titleSec) {
        g.fillStyle = /^#[0-9a-f]{3,8}$/i.test(a.color || "") ? a.color : "#0d3b66"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = F(Math.round(W / 16), true);
        const ls = wrap(g, title, W - 120).slice(0, 3); ls.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (ls.length - 1) / 2) * W / 13));
        return;
      }
      const tt = t - titleSec, i = Math.min(imgs.length - 1, Math.floor(tt / per)), local = tt - i * per;
      drawImg(imgs[i], local, 1); drawCap(caps[i], 1);
      if (fade && local > per - fade && i + 1 < imgs.length) { const al = (local - (per - fade)) / fade; drawImg(imgs[i + 1], 0, al); drawCap(caps[i + 1], al); }
    };
    const { rec, stopped } = recorder(cv, null, 2500000);
    const st = status("🎞️ Making the slideshow... 0%");
    frame(0); rec.start(500);
    const t0 = performance.now();
    await new Promise(res => {
      const tick = () => { const t = (performance.now() - t0) / 1000; if (t >= total) { res(); return; } frame(t); st.set("🎞️ Making the slideshow... " + Math.round(t / total * 100) + "%"); requestAnimationFrame(tick); };
      tick();
    });
    rec.stop(); const blob = await stopped; st.done();
    const name = put(newName("slideshow", extOf(blob.type)), blob, { w: W, h: H, dur: total });
    show(name, "🎞️ " + name + " - " + imgs.length + " photo(s), " + r1(total) + " s");
    return { created: name, photos: names, seconds: r1(total), width: W, height: H, mb: +(blob.size / 1048576).toFixed(2), format: blob.type };
  }

  // =================== AI (Cloudflare Workers AI through the relay Worker) ===================
  async function aiCall(body, wantVideo) {
    const token = await getToken();
    const r = await fetch(AI_URL, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const ct = r.headers.get("content-type") || "";
    if (wantVideo && r.ok && /^video\//.test(ct)) return { video: await r.blob() };
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || "AI service error " + r.status);
    return j;
  }
  const dataUrlBlob = u => { const m = /^data:([^;]+);base64,(.*)$/.exec(u); const b = atob(m[2]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: m[1] }); };
  async function generateImage(a) {
    const prompt = String(a.prompt || "").trim().slice(0, 1500); if (!prompt) return { error: "prompt needed" };
    const st = status("🎨 Making the picture...");
    try {
      const j = await aiCall({ op: "image", prompt, size: String(a.size || "square") });
      const blob = dataUrlBlob(j.image), img = await loadImage(blob);
      const name = put(newName("ai-picture", /png/.test(blob.type) ? "png" : "jpg"), blob, { w: img.naturalWidth, h: img.naturalHeight });
      st.done(); show(name, "🎨 " + name + " (AI-made picture)");
      return { created: name, width: img.naturalWidth, height: img.naturalHeight, note: "made by AI (Cloudflare " + (j.model || "FLUX") + ")" };
    } catch (e) { st.done(); return { error: String(e.message || e) }; }
  }
  async function aiEditPhoto(a) {
    const src = find(a.name, "image"); if (!src) return { error: "NOT FOUND - attach a photo with 📎 first" };
    const instruction = String(a.instruction || "").trim().slice(0, 1000); if (!instruction) return { error: "instruction needed" };
    const st = status("🪄 AI is changing the photo...");
    try {
      const img = await loadImage(media[src].blob), k = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));   // the model takes pictures up to 512 px
      const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const j = await aiCall({ op: "edit", prompt: instruction, image: c.toDataURL("image/png"), aspect: c.width / c.height });
      const blob = dataUrlBlob(j.image), out = await loadImage(blob);
      const name = put(newName(src.replace(/\.\w+$/, "").slice(0, 30) + "-ai", /png/.test(blob.type) ? "png" : "jpg"), blob, { w: out.naturalWidth, h: out.naturalHeight });
      st.done(); show(name, "🪄 " + name + " (changed by AI)");
      return { created: name, from: src, width: out.naturalWidth, height: out.naturalHeight, note: "changed by AI; the AI redraws the picture, so small details can differ from the original" };
    } catch (e) { st.done(); return { error: String(e.message || e) }; }
  }
  function confirmCard(text) {   // Yes / No in the chat; resolves true / false
    return new Promise(res => {
      window._askChatTarget = "kashviChat";
      const b = askDataAppendMessage(text, false), row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;margin-top:8px";
      const mk = (l, v, cls) => { const x = document.createElement("button"); x.type = "button"; x.textContent = l; x.className = cls; x.style.cssText = "flex:1;margin:0"; x.onclick = () => { row.remove(); b.appendChild(document.createTextNode(v ? "\n✅ Yes" : "\n❌ No")); res(v); }; row.appendChild(x); };
      mk("✅ Yes, make it", true, "primary"); mk("❌ No", false, "secondary"); b.appendChild(row);
      const chat = $("kashviChat"); if (chat) chat.scrollTop = chat.scrollHeight;
    });
  }
  async function generateVideo(a) {
    const prompt = String(a.prompt || "").trim().slice(0, 2000); if (!prompt) return { error: "prompt needed" };
    const sec = 6, portrait = /portrait|vertical|story|reel/i.test(String(a.shape || ""));
    const ok = await confirmCard("🎥 An AI video is not free: Cloudflare charges about $0.03 per second for 720p (its price list, Dec 2026) - about $0.18 for this " + sec + "-second video, on your Cloudflare account (needs the Workers Paid plan).\nMake it?");
    if (!ok) return { cancelled: true, note: "the user said No - nothing was made or charged" };
    const st = status("🎥 Making the AI video (can take a few minutes)...");
    try {
      const j = await aiCall({ op: "video", prompt, duration: sec, portrait, audio: !!a.sound, confirm: true }, true);
      if (!j.video) throw new Error("no video came back");
      const name = put(newName("ai-video", "mp4"), j.video, { w: portrait ? 720 : 1280, h: portrait ? 1280 : 720, dur: sec });
      st.done(); show(name, "🎥 " + name + " (AI-made video)");
      return { created: name, seconds: sec, note: "made by AI (Cloudflare, paid)" };
    } catch (e) { st.done(); return { error: String(e.message || e) }; }
  }

  window.kashviMedia = { register, find, list, editPhoto, makePoster, editVideo, makeSlideshow, generateImage, aiEditPhoto, generateVideo, _media: media };
})();
