/*
 * Moltrix Calls — 3 Telegram bots: Moltrix Orbit (Swing), Moltrix Edge (F&O), Moltrix Index (Nifty 50)  (17-Dec-2026)
 *  22-Dec-2026: Moltrix Pulse (Intraday) removed; its bot gets no messages and gives no answers any more.
 *  20-Dec-2026: every call / update / Swing alert carries a "📈 Chart" button (Telegram Mini App tg-chart.html; candles via doGet);
 *  21-Dec-2026: a 📈 link after the share name instead, once the bot's Main Mini App is switched on in BotFather.
 *
 *  Moltrix Edge (F&O)       : ⭐ and ⭐⭐ F&O Screener option calls (BUY CE / PE) + T1 / T2 / SL / close updates
 *  Moltrix Orbit (Swing)    : stocks newly in the V5 PRO "V&T breakout screen" list with CAR Rating "Buy…" (alert only, no SL / target)
 *
 *  26-Dec-2026: Nifty (ag5) and ⭐⭐⭐ share calls (ag3) that are booked at 1:2 with an SL that is never moved (e.bx = 2): "Book full at" one price instead of the levels 1:2 / 1:3 / 1:4.
 *  25-Dec-2026 (7): 📊 INDEX calls (ag5) in a bot of their own, Moltrix Index (user): NIFTY 50 weekly options, the rule tested on 5 years; SL and targets like ⭐⭐⭐;
 *    own summary (callsum_fno5.jpg). New bot: put its token in TG_INDEX, then run addIndexBot once (never setup again: that would make a new link code and stop the instant replies).
 *  25-Dec-2026 (6): ⭐⭐⭐ calls: already at 1:1 the SL goes up to 1:1 (calls with the price l1); ⭐⭐⭐½ calls as before, from 1:2 on.
 *  25-Dec-2026 (5): a call that reaches the bot late says so; one that has already ended gets its result at once; what was sent is saved after every message.
 *  25-Dec-2026 (4): Moltrix Orbit: every Swing share with its cap group and market cap (Screener.in): small 5,000-30,000, mid 30,000-1,00,000, large from 1,00,000 Cr.
 *  25-Dec-2026 (3): 3.5⭐ calls (ag4): a ⭐⭐⭐ call that did not fall below its price in 5 minutes, bought at the price then; own messages, own summary.
 *  25-Dec-2026 (2): ⭐⭐⭐ calls (ag3): the best half of the ⭐ calls, trailing SL (1:2 → SL 1:2, 1:3 → SL 1:3, all booked at 1:4); own messages, own summary.
 *  25-Dec-2026: SL also in % of the premium; the day-end summary's net is after charges.
 *  23-Dec-2026 (evening): one exit for every call (e.bx) - "Book full at" one price (⭐ 1:2, ⭐⭐ 1:3), SL stays till then; no T1 message any more.
 *  23-Dec-2026: ⭐⭐ calls (⭐ shares without the low-volatility ones, T1 1:2, T2 1:3) beside the ⭐ calls; two day-end summaries.
 *  18-Dec-2026: Edge = ⭐ Pick F&O calls (shares + indices); after the market (about 15:45) it also gets a day-end
 *  summary JPG (made on the phone: callsum_fno.jpg in the OneDrive app folder).
 *  Calls come from the phone: after every Moltrix scan the phone saves scr_relay.json in OneDrive (Moltrix app folder).
 *  This script reads it every 5 minutes (weekdays 09:10–16:30 IST), and at once when the phone pings the web app (18-Dec-2026:
 *  the phone watches the ⭐ calls every minute and pings on a new call or any T1 / T2 / SL / square-off). The only file
 *  written to OneDrive is calls_ping.json (this web app's address + the ping key, for the phone).
 *  Anyone can ask to join a bot (/start); the owner gets Approve / Reject buttons in that bot. Each bot is approved separately.
 *  Approved users cannot forward or save the calls (protect_content).
 *
 *  Script properties (Project Settings → Script properties):
 *    TG_SWING, TG_FNO, TG_INDEX  = the BotFather tokens
 *  Everything else (owner, Microsoft sign-in, users) is saved by the script itself.
 *
 *  Setup: 1) paste this file, Save   2) add the 2 tokens   3) run setup once (allow permissions)
 *         4) send  /link CODE  (code from the setup log) to each of the 2 bots
 *         5) send  /login  to any one bot and sign in with the Moltrix Microsoft account
 */

const V5_ID = "1yZdTAuMLV0zgOc6hfrQnxGPY7cv54h_AsFzhQ8G1XGk";          // Swing_Market_Health_Dashboard_V5_PRO
const V5_SHEET = "VT_JSON";
const MS_CLIENT = "0602bf34-628d-4364-97a9-ae6f0f2327ce";             // Moltrix's own Microsoft app
const MS_SCOPE = "offline_access https://graph.microsoft.com/Files.ReadWrite https://graph.microsoft.com/User.Read";
const MS_AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0/";
const RELAY_URL = "https://graph.microsoft.com/v1.0/me/drive/special/approot:/scr_relay.json:/content";
// instant replies (17-Dec-2026): Telegram -> Cloudflare Worker "moltrix-calls" -> this script's web app (doPost).
// The Worker keeps no token; it passes on Telegram's secret header, which doPost checks against HOOK_SECRET.
const HOOK_BASE = "https://moltrix-calls.mishrachemist.workers.dev/";
const FOOT = "\n<i>Educational only · not investment advice</i>";

// ---------- disclaimer (17-Dec-2026): shown on /start and /disclaimer; a new user must tap "I agree" before the request goes to the owner
const DISC_EN = "⚠️ <b>Disclaimer</b>\n" +
  "Moltrix Orbit, Moltrix Edge and Moltrix Index are for educational and study purposes only.\n" +
  "• The owner of these bots is not registered with SEBI as an Investment Adviser or Research Analyst.\n" +
  "• Calls are made automatically by a screener (software). They are not investment advice and not a recommendation to buy or sell any share or option.\n" +
  "• Trading in shares, futures and options is risky. You can lose part or all of your money, and F&amp;O losses can be bigger than the amount invested.\n" +
  "• Past results of any call do not guarantee future results.\n" +
  "• No fee is charged and there is no paid or VIP service. Anyone asking for money in the name of these bots is not from us.\n" +
  "• Do your own research and consult a SEBI-registered adviser before any trade.\n" +
  "• The owner is not responsible for any profit or loss from the use of these calls.\n" +
  "By using this bot, you accept these terms.";
const DISC_HI = "⚠️ <b>अस्वीकरण (Disclaimer)</b>\n" +
  "Moltrix Orbit, Moltrix Edge और Moltrix Index केवल शैक्षिक और अध्ययन के उद्देश्य से हैं।\n" +
  "• इन बॉट्स के मालिक SEBI में Investment Adviser या Research Analyst के रूप में पंजीकृत नहीं हैं।\n" +
  "• कॉल एक स्क्रीनर (सॉफ़्टवेयर) द्वारा अपने-आप बनते हैं। ये निवेश सलाह नहीं हैं और किसी शेयर या ऑप्शन को खरीदने या बेचने की सिफ़ारिश नहीं हैं।\n" +
  "• शेयर, फ़्यूचर्स और ऑप्शंस में ट्रेडिंग जोखिम भरी है। आपका कुछ या पूरा पैसा डूब सकता है। F&amp;O में नुकसान लगाई गई रक़म से भी ज़्यादा हो सकता है।\n" +
  "• किसी कॉल के पिछले नतीजे आगे के नतीजों की गारंटी नहीं हैं।\n" +
  "• कोई फ़ीस नहीं ली जाती और कोई पेड या VIP सेवा नहीं है। इन बॉट्स के नाम पर पैसे माँगने वाला व्यक्ति हमारा नहीं है।\n" +
  "• कोई भी ट्रेड करने से पहले खुद रिसर्च करें और SEBI-पंजीकृत सलाहकार से राय लें।\n" +
  "• इन कॉल्स के इस्तेमाल से हुए किसी भी लाभ या हानि के लिए मालिक ज़िम्मेदार नहीं है।\n" +
  "इस बॉट का उपयोग करके आप इन शर्तों को स्वीकार करते हैं।";
const ABOUT_SHORT = "Educational screener alerts only. Not SEBI registered. Not investment advice. Trade at your own risk.";
const descOf = b => BOTS[b].name + " - " + BOTS[b].about + "\n\n⚠️ For educational purposes only. The owner is not SEBI registered. Calls are made by a screener and are not investment advice. Trading is risky - you can lose money. No fee, no paid service.\n\nAccess only after the owner approves. Press Start.";

const BOTS = {
  swing: { prop: "TG_SWING", name: "Moltrix Orbit", about: "Swing: new CAR Rating 'Buy' stocks of the V&T breakout screen." },
  fno:   { prop: "TG_FNO",   name: "Moltrix Edge", about: "F&O: ⭐⭐⭐ and ⭐⭐⭐½ option calls (BUY CE / PE) with live updates and day-end summaries." },
  // poll: asked every 5 minutes for /start, /stop, approvals (not through the Cloudflare Worker); calls still go out at once
  index: { prop: "TG_INDEX", name: "Moltrix Index", poll: true, about: "Nifty 50 weekly option calls (BUY CE / PE) with live updates and a day-end summary." }
};

const P = PropertiesService.getScriptProperties();
const pGet = (k, d) => { const v = P.getProperty(k); if (v === null || v === "") return d; try { return JSON.parse(v); } catch (e) { return v; } };
const pSet = (k, v) => P.setProperty(k, typeof v === "string" ? v : JSON.stringify(v));
const pDel = k => P.deleteProperty(k);

// ================= time (IST) =================
function ist(d) {
  const p = Utilities.formatDate(d || new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm u").split(" ");
  return { date: p[0], hm: p[1], dow: Number(p[2]) };   // dow 1 = Monday … 7 = Sunday
}
const hmOfUnix = t => t ? ist(new Date(t * 1000)).hm : "";
const marketWindow = () => { const n = ist(); return n.dow <= 5 && n.hm >= "09:10" && n.hm <= "16:30"; };

// ================= Telegram =================
function tok(b) { return String(P.getProperty(BOTS[b].prop) || "").trim(); }
function tg(b, method, payload) {
  const r = UrlFetchApp.fetch("https://api.telegram.org/bot" + tok(b) + "/" + method,
    { method: "post", contentType: "application/json", payload: JSON.stringify(payload || {}), muteHttpExceptions: true });
  try { return JSON.parse(r.getContentText()); } catch (e) { return { ok: false, description: "HTTP " + r.getResponseCode() }; }
}
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const owner = () => String(pGet("OWNER_ID", ""));
const users = b => pGet("U_" + b, {});
const saveUsers = (b, U) => pSet("U_" + b, U);
function say(b, chat, text, extra) {
  return tg(b, "sendMessage", Object.assign({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }, extra || {}));
}

// the owner + every approved user of bot b
function recipients(b) {
  const U = users(b), own = owner();
  const ids = Object.keys(U).filter(id => U[id].s === "a" && id !== own);
  if (own && U[own] && U[own].s === "a") ids.unshift(own);
  return ids;
}
// to the owner + every approved user of bot b (users: forward / save blocked)
function broadcast(b, text, kb) {
  if (!tok(b)) return 0;
  const U = users(b), own = owner(), ids = recipients(b);
  if (!ids.length) return 0;
  const url = "https://api.telegram.org/bot" + tok(b) + "/sendMessage";
  const reqs = ids.map(id => ({ url, method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify(Object.assign({ chat_id: id, text, parse_mode: "HTML", disable_web_page_preview: true, protect_content: id !== own }, kb ? { reply_markup: kb } : {})) }));
  const res = UrlFetchApp.fetchAll(reqs);
  let sent = 0, gone = false;
  res.forEach((r, i) => {
    if (r.getResponseCode() === 200) { sent++; return; }
    if (r.getResponseCode() === 403 && ids[i] !== own) { delete U[ids[i]]; gone = true; }   // user blocked / deleted the bot
  });
  if (gone) saveUsers(b, U);
  return sent;
}

// a photo (JPG blob) to the owner + every approved user of bot b (18-Dec-2026, day-end summary)
function broadcastPhoto(b, blob, caption) {
  if (!tok(b)) return 0;
  const own = owner(), ids = recipients(b);
  if (!ids.length) return 0;
  const url = "https://api.telegram.org/bot" + tok(b) + "/sendPhoto";
  const res = UrlFetchApp.fetchAll(ids.map(id => ({ url, method: "post", muteHttpExceptions: true,
    payload: { chat_id: id, photo: blob, caption, parse_mode: "HTML", protect_content: id !== own ? "true" : "false" } })));
  return res.filter(r => r.getResponseCode() === 200).length;
}

// ================= setup (run once from the editor) =================
function setup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "tick").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("tick").timeBased().everyMinutes(5).create();
  const code = String(Math.floor(100000 + Math.random() * 900000));
  pSet("LINK_CODE", code);
  const out = [];
  Object.keys(BOTS).forEach(b => {
    if (!tok(b)) { out.push(BOTS[b].name + ": token missing (" + BOTS[b].prop + ")"); return; }
    const me = tg(b, "getMe");
    if (!me.ok) { out.push(BOTS[b].name + ": token not accepted - " + me.description); return; }
    tg(b, "deleteWebhook", { drop_pending_updates: false });
    tg(b, "setMyCommands", { commands: [{ command: "start", description: "Join (needs approval)" }, { command: "stop", description: "Stop getting calls" }, { command: "help", description: "Help" }, { command: "disclaimer", description: "Disclaimer" }] });
    tg(b, "setMyDescription", { description: descOf(b) });          // shown before Start (max 512)
    tg(b, "setMyShortDescription", { short_description: ABOUT_SHORT });   // the bot's About (max 120)
    out.push(BOTS[b].name + ": OK  @" + me.result.username);
  });
  // so the first read posts nothing old
  pDel("SENT_fno"); pDel("SENT_index"); pDel("RELAY_T"); pDel("SWING_LAST"); pDel("SWING_AT");
  out.push("", "Now send this to EACH of the 2 bots:   /link " + code, "Then send  /login  to any one bot.");
  Logger.log(out.join("\n"));
  return out.join("\n");
}

// ================= the third bot, Moltrix Index (25-Dec-2026): run once after its token is in TG_INDEX =================
// The other two bots are not touched. The owner is the one linked before, so no /link is needed; he only presses Start in the new bot.
function addIndexBot() {
  const b = "index", done = t => { Logger.log(t); return t; };
  if (!tok(b)) return done("Token missing: Project Settings → Script properties → " + BOTS[b].prop);
  if (["swing", "fno"].some(x => tok(x) === tok(b))) return done("This is the token of another Moltrix bot - make a new bot in BotFather and use its token");
  if (!owner()) return done("No owner yet: the first two bots must be linked first");
  const me = tg(b, "getMe"); if (!me.ok) return done("Token not accepted - " + me.description);
  tg(b, "deleteWebhook", { drop_pending_updates: false });
  tg(b, "setMyCommands", { commands: [{ command: "start", description: "Join (needs approval)" }, { command: "stop", description: "Stop getting calls" }, { command: "help", description: "Help" }, { command: "disclaimer", description: "Disclaimer" }] });
  tg(b, "setMyDescription", { description: descOf(b) }); tg(b, "setMyShortDescription", { short_description: ABOUT_SHORT });
  const own = owner(), U = users(b); if (!U[own]) { U[own] = Object.assign({ n: "Owner" }, users("fno")[own] || {}, { s: "a", at: Date.now() }); saveUsers(b, U); }
  if (P.getProperty("SENT_" + b) === null) pSet("SENT_" + b, {});
  const hi = say(b, own, "✅ <b>" + esc(BOTS[b].name) + "</b> is ready. Nifty 50 📊 INDEX calls will come here.\nOwner commands: /users  /status" + FOOT);
  return done(BOTS[b].name + ": OK  @" + me.result.username + (hi.ok ? " - test message sent" : "\nNow open the bot in Telegram, press Start, and run addIndexBot again for the test message"));
}

// ================= every 5 minutes =================
function tick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return;
  try {
    Object.keys(BOTS).forEach(b => { if (tok(b)) { try { pollBot(b); } catch (e) { Logger.log(b + ": " + e); } } });
    try { msPollLogin(); } catch (e) { Logger.log("login: " + e); }
    if (marketWindow()) { try { relayCalls(); } catch (e) { problem("Calls from the phone could not be read: " + e.message); } }
    // 18-Dec-2026: after 16:30 the calls file is still read until 21:00 on weekdays, only for a late day-end summary JPG
    else { const n = ist(); if (n.dow <= 5 && n.hm >= "16:30" && n.hm < "21:00" && P.getProperty("MS_RT")) { try { const r = graphGet(RELAY_URL); if (r.getResponseCode() === 200) sendSummaries(JSON.parse(r.getContentText())); } catch (e) { Logger.log("late summary: " + e); } } }
    try { pingFile(); } catch (e) { Logger.log("ping file: " + e); }
    try { swingCheck(); } catch (e) { problem("Swing list could not be read: " + e.message); }
    try { fundDaily(); } catch (e) { problem("Fundamentals list could not be read: " + e.message); }
  } finally { lock.releaseLock(); }
}

// ================= instant replies: webhook (run hookOn once after the web app is deployed) =================
function hookOn() {
  let sec = String(pGet("HOOK_SECRET", ""));
  if (!sec) { sec = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, ""); pSet("HOOK_SECRET", sec); }
  const out = [];
  Object.keys(BOTS).forEach(b => {
    if (!tok(b) || BOTS[b].poll) return;
    const r = tg(b, "setWebhook", { url: HOOK_BASE + b, secret_token: sec, allowed_updates: ["message", "callback_query"], max_connections: 5 });
    out.push(BOTS[b].name + ": " + (r.ok ? "webhook ON" : "FAILED - " + r.description));
  });
  if (out.every(x => /webhook ON/.test(x))) P.setProperty("HOOK_ON", "1");
  Logger.log(out.join("\n")); return out.join("\n");
}
function hookOff() {   // back to checking every 5 minutes
  Object.keys(BOTS).forEach(b => { if (tok(b)) tg(b, "deleteWebhook", { drop_pending_updates: false }); });
  pDel("HOOK_ON"); Logger.log("webhook OFF - bots are checked every 5 minutes again");
}
function doPost(e) {
  const out = t => ContentService.createTextOutput(t);
  try {
    const q = (e && e.parameter) || {}, b = q.b, sec = String(pGet("HOOK_SECRET", ""));
    // 18-Dec-2026: the phone's ping (?ping=KEY): read the calls file now instead of waiting for the 5-minute run
    if (q.ping) {
      const key = String(pGet("PING_KEY", ""));
      if (!key || q.ping !== key) return out("no");
      const lk = LockService.getScriptLock();
      if (!lk.tryLock(25000)) return out("busy");
      try { relayCalls(); } catch (x) { problem("Calls from the phone could not be read: " + x.message); } finally { lk.releaseLock(); }
      return out("ok");
    }
    if (!BOTS[b] || !sec || q.s !== sec || !e.postData) return out("no");
    const u = JSON.parse(e.postData.contents || "{}");
    if (u.update_id == null) return out("no");
    const c = CacheService.getScriptCache(), k = "u" + b + u.update_id;
    if (c.get(k)) return out("ok");                    // Telegram sent it again
    c.put(k, "1", 21600);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) return out("busy");
    try { if (u.callback_query) onButton(b, u.callback_query); else if (u.message) onMessage(b, u.message); }
    finally { lock.releaseLock(); }
    if (P.getProperty("MS_DEV")) { try { msPollLogin(); } catch (x) {} }
    return out("ok");
  } catch (x) { Logger.log("doPost: " + x); return out("err"); }
}

// one message to the owner per problem per day
function problem(msg) {
  Logger.log(msg);
  const k = ist().date + "|" + msg.slice(0, 60), last = pGet("PROBLEM", "");
  if (last === k || !owner()) return;
  pSet("PROBLEM", k);
  const b = Object.keys(BOTS).find(x => tok(x));
  if (b) say(b, owner(), "⚠️ " + esc(msg));
}

// ================= updates of one bot: join requests, approvals, owner commands =================
function pollBot(b) {
  if (P.getProperty("HOOK_ON") === "1" && !BOTS[b].poll) return;      // webhook mode: updates come to doPost at once
  const off = Number(pGet("OFF_" + b, 0)) || 0;
  const r = tg(b, "getUpdates", { offset: off, timeout: 0, allowed_updates: ["message", "callback_query"] });
  if (!r.ok || !r.result || !r.result.length) return;
  let next = off;
  r.result.forEach(u => {
    next = Math.max(next, u.update_id + 1);
    try { if (u.callback_query) onButton(b, u.callback_query); else if (u.message) onMessage(b, u.message); } catch (e) { Logger.log(b + " update: " + e); }
  });
  pSet("OFF_" + b, String(next));
}

const whoText = f => esc(((f.first_name || "") + " " + (f.last_name || "")).trim() || "—") + (f.username ? " @" + esc(f.username) : "") + " (id " + f.id + ")";

function onMessage(b, m) {
  if (!m.chat || m.chat.type !== "private" || !m.from) return;
  const id = String(m.from.id), text = String(m.text || "").trim(), cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
  const U = users(b), isOwner = id === owner();

  if (cmd === "/link") {
    const code = String(pGet("LINK_CODE", ""));
    if (code && text.split(/\s+/)[1] === code && (!owner() || isOwner)) {
      pSet("OWNER_ID", id);
      U[id] = { n: whoText(m.from), s: "a", at: Date.now() }; saveUsers(b, U);
      say(b, id, "✅ You are the owner of " + esc(BOTS[b].name) + ".\nOwner commands: /users  /status  /login");
    } else say(b, id, "Not accepted.");
    return;
  }
  if (isOwner) {
    if (cmd === "/users") return ownerUsers(b, id);
    if (cmd === "/status") return say(b, id, statusText());
    if (cmd === "/login") return msStartLogin(b, id);
  }
  if (cmd === "/stop") {
    if (U[id] && !isOwner) { delete U[id]; saveUsers(b, U); }
    return say(b, id, "You will not get calls from " + esc(BOTS[b].name) + " now. Send /start to ask again.");
  }
  if (cmd === "/help") return say(b, id, esc(BOTS[b].about) + "\n/start – join (owner approval needed)\n/stop – stop getting calls\n/disclaimer – disclaimer");
  if (cmd === "/disclaimer") return say(b, id, DISC_EN + "\n\n" + DISC_HI);
  if (cmd === "/start" || !U[id]) {
    if (isOwner) return say(b, id, "You are the owner. Owner commands: /users  /status  /login");
    const u = U[id];
    if (u && u.s === "a") return say(b, id, "✅ You are already approved. Calls will come here.");
    if (u && u.s === "p") return say(b, id, "⏳ Your request is waiting for the owner's approval.");
    if (u && u.s === "r") return say(b, id, "Your request was not approved.");
    // the disclaimer first: the request goes to the owner only after "I agree"
    return say(b, id, DISC_EN + "\n\n" + DISC_HI, { reply_markup: { inline_keyboard: [[{ text: "✅ I agree / मैं सहमत हूँ", callback_data: "ok" }]] } });
  }
  const u = U[id];
  say(b, id, u.s === "a" ? "✅ Approved. Calls will come here." : u.s === "p" ? "⏳ Waiting for the owner's approval." : "Your request was not approved.");
}

function onButton(b, q) {
  const from = String(q.from.id);
  if (q.data === "ok") return onAgree(b, q);
  if (from !== owner()) { tg(b, "answerCallbackQuery", { callback_query_id: q.id, text: "Only the owner can do this." }); return; }
  const [act, id] = String(q.data || "").split(":");
  const U = users(b), u = U[id];
  let note = "";
  if (!u) note = "This user is not in the list.";
  else if (act === "ap") { u.s = "a"; u.at = Date.now(); note = "✅ Approved"; say(b, id, "✅ You are approved for <b>" + esc(BOTS[b].name) + "</b>. Calls will come here."); }
  else if (act === "rj") { u.s = "r"; u.at = Date.now(); note = "❌ Rejected"; say(b, id, "Your request was not approved."); }
  else if (act === "rm") { delete U[id]; note = "🗑 Removed"; say(b, id, "Your access to " + esc(BOTS[b].name) + " has been removed."); }
  saveUsers(b, U);
  tg(b, "answerCallbackQuery", { callback_query_id: q.id, text: note.replace(/<[^>]+>/g, "") });
  if (q.message) tg(b, "editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, parse_mode: "HTML",
    text: (q.message.text ? esc(q.message.text) + "\n\n" : "") + note });
}

// a new user tapped "I agree" under the disclaimer -> request to the owner
function onAgree(b, q) {
  const id = String(q.from.id), U = users(b);
  tg(b, "answerCallbackQuery", { callback_query_id: q.id, text: "✅" });
  if (q.message) tg(b, "editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (id === owner()) return;
  if (U[id]) return say(b, id, U[id].s === "a" ? "✅ You are already approved." : U[id].s === "p" ? "⏳ Your request is waiting for the owner's approval." : "Your request was not approved.");
  U[id] = { n: whoText(q.from), s: "p", at: Date.now(), ok: Date.now() }; saveUsers(b, U);
  say(b, id, "✅ Disclaimer accepted.\n⏳ Request sent. You will get calls after the owner approves.");
  if (owner()) say(b, owner(), "🙋 New request for <b>" + esc(BOTS[b].name) + "</b> (disclaimer accepted):\n" + U[id].n,
    { reply_markup: { inline_keyboard: [[{ text: "✅ Approve", callback_data: "ap:" + id }, { text: "❌ Reject", callback_data: "rj:" + id }]] } });
}

function ownerUsers(b, chat) {
  const U = users(b), own = owner(), ids = Object.keys(U).filter(id => id !== own);
  if (!ids.length) return say(b, chat, "No users yet in " + esc(BOTS[b].name) + ".");
  const lab = { a: "✅", p: "⏳", r: "❌" };
  ids.slice(0, 40).forEach(id => {
    const u = U[id], btn = u.s === "p" ? [{ text: "✅ Approve", callback_data: "ap:" + id }, { text: "❌ Reject", callback_data: "rj:" + id }] : [{ text: "🗑 Remove", callback_data: "rm:" + id }];
    say(b, chat, lab[u.s] + " " + u.n, { reply_markup: { inline_keyboard: [btn] } });
  });
  if (ids.length > 40) say(b, chat, "…and " + (ids.length - 40) + " more.");
}

function statusText() {
  const n = b => { const U = users(b); const a = Object.keys(U).filter(id => U[id].s === "a" && id !== owner()).length, p = Object.keys(U).filter(id => U[id].s === "p").length; return BOTS[b].name + ": " + a + " approved, " + p + " waiting"; };
  const rt = Number(pGet("RELAY_T", 0)), sw = pGet("SWING_LAST", null);
  return ["<b>Moltrix Calls</b>", ...Object.keys(BOTS).filter(tok).map(n),
    "Microsoft sign-in: " + (P.getProperty("MS_RT") ? "linked" : "NOT linked (send /login)"),
    "Phone scan file: " + (rt ? Utilities.formatDate(new Date(rt), "Asia/Kolkata", "dd-MMM HH:mm") + " IST" : "not read yet"),
    "Swing list: " + (sw && sw.date ? sw.date + " (" + sw.codes.length + " Buy stocks)" : "not read yet")].map(s => s.startsWith("<b>") ? s : esc(s)).join("\n");
}

// ================= Microsoft sign-in (device code, started by /login) =================
function msStartLogin(b, chat) {
  const r = JSON.parse(UrlFetchApp.fetch(MS_AUTH + "devicecode", { method: "post", payload: { client_id: MS_CLIENT, scope: MS_SCOPE }, muteHttpExceptions: true }).getContentText());
  if (!r.device_code) return say(b, chat, "⚠️ Microsoft did not give a code: " + esc(r.error_description || r.error || "no reply"));
  pSet("MS_DEV", { dc: r.device_code, exp: Date.now() + (Number(r.expires_in) || 900) * 1000, b, chat });
  say(b, chat, "1) Open " + esc(r.verification_uri) + "\n2) Enter code: <code>" + esc(r.user_code) + "</code>\n3) Sign in with the Moltrix account (the one signed in on the Moltrix phone app).\nThe bot confirms here within 5 minutes.");
}
function msPollLogin() {
  const d = pGet("MS_DEV", null); if (!d) return;
  if (Date.now() > d.exp) { pDel("MS_DEV"); say(d.b, d.chat, "⌛ The Microsoft code expired. Send /login again."); return; }
  const r = JSON.parse(UrlFetchApp.fetch(MS_AUTH + "token", { method: "post", muteHttpExceptions: true,
    payload: { client_id: MS_CLIENT, grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: d.dc } }).getContentText());
  if (r.access_token) {
    pSet("MS_RT", r.refresh_token || ""); CacheService.getScriptCache().put("MS_AT", r.access_token, 3000); pDel("MS_DEV");
    say(d.b, d.chat, "✅ Microsoft linked. Calls from the phone scans will now be posted.");
  } else if (r.error && r.error !== "authorization_pending" && r.error !== "slow_down") {
    pDel("MS_DEV"); say(d.b, d.chat, "⚠️ Sign-in failed: " + esc(r.error_description || r.error));
  }
}
function msToken() {
  const c = CacheService.getScriptCache(), at = c.get("MS_AT"); if (at) return at;
  const rt = P.getProperty("MS_RT"); if (!rt) throw new Error("Microsoft not linked - send /login to a bot");
  const r = JSON.parse(UrlFetchApp.fetch(MS_AUTH + "token", { method: "post", muteHttpExceptions: true,
    payload: { client_id: MS_CLIENT, grant_type: "refresh_token", refresh_token: rt, scope: MS_SCOPE } }).getContentText());
  if (!r.access_token) throw new Error("Microsoft sign-in expired - send /login to a bot");
  if (r.refresh_token) P.setProperty("MS_RT", r.refresh_token);
  c.put("MS_AT", r.access_token, Math.min(3000, (Number(r.expires_in) || 3600) - 300));
  return r.access_token;
}

// ================= F&O calls from the phone's scan file =================
function n2(v) {   // 2 decimals with Indian commas (no Intl - not sure in every Apps Script runtime)
  if (v == null || v === "" || isNaN(v)) return "NOT FOUND";
  const neg = Number(v) < 0, s = Math.abs(Number(v)).toFixed(2), i = s.split(".")[0], d = s.split(".")[1];
  const last3 = i.slice(-3), rest = i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (neg ? "-" : "") + (rest ? rest + "," : "") + last3 + "." + d;
}
// 25-Dec-2026: how far the SL is below the premium, in % of the premium
const slPct = e => e.entry > 0 && e.sl > 0 ? " (-" + ((e.entry - e.sl) / e.entry * 100).toFixed(1) + "%)" : "";
const callTitle = e => "BUY " + e.sym + " " + e.strike + " " + e.type;
// 23-Dec-2026: ag = ⭐ call, ag2 = ⭐⭐ call (the same option with T1 1:2, T2 1:3); two = the ⭐⭐ twin when one message covers both
const stars = (e, two) => e.ag5 ? "🎯 " : e.ag4 ? "⭐⭐⭐½ " : e.ag3 ? "⭐⭐⭐ " : two ? "⭐ + ⭐⭐ " : e.ag2 ? "⭐⭐ " : "⭐ ";
function newCallText(e, b, two) {
  if ((e.ag3 || e.ag4 || e.ag5) && e.bx !== 2) return "📋 " + stars(e) + "<b>" + esc(callTitle(e)) + "</b>" + (b ? chartIcon(b, callChart(b, e)) : "") + (e.exp ? " · exp " + esc(e.exp) : "") +
    "\nPremium: " + n2(e.entry) + (e.ag4 ? " (⭐⭐⭐ call at " + n2(e.ref) + ", no fall below it in 5 minutes)" : "") + "\nSL: " + n2(e.sl) + slPct(e) + (e.l1 ? "\n🎯 1:1 at " + n2(e.l1) + " → SL up to " + n2(e.l1) : "") + "\n🎯 1:2 at " + n2(e.l2) + " → SL up to " + n2(e.l2) + "\n🎯 1:3 at " + n2(e.l3) + " → SL up to " + n2(e.l3) +
    "\n🎯 1:4 at <b>" + n2(e.t2) + "</b> → book full\nElse square-off 15:15\n🕒 " + hmOfUnix(e.t) + " IST" + FOOT;
  const ic = b ? chartIcon(b, callChart(b, e)) : "", t = x => "T1: " + n2(x.t1) + " · T2: " + n2(x.t2);
  return "📋 " + stars(two || e) + "<b>" + esc(callTitle(e)) + "</b>" + ic + (e.exp ? " · exp " + esc(e.exp) : "") +
    "\nPremium: " + n2(e.entry) + "\nSL: " + n2(e.sl) + slPct(e) + (e.bx ? (two ? "\n🎯 ⭐ Book full at: <b>" + n2(e.t2) + "</b> (1:" + e.bx + ")\n🎯 ⭐⭐ Book full at: <b>" + n2(two.t2) + "</b> (1:" + two.bx + ")\nTake one of the two." : "\n🎯 Book full at: <b>" + n2(e.t2) + "</b> (1:" + e.bx + ")") + "\nSL stays there till then · else square-off 15:15" : two ? "\n⭐ " + t(e) + "\n⭐⭐ " + t(two) : "\n" + t(e)) +
    "\n🕒 " + hmOfUnix(e.t) + " IST" + FOOT;
}
// what each new status means; null = no message
function updateText(e, prev, b, two) {
  const st = e.status, at = e.endAt ? " · " + esc(e.endAt) : "", r = e.r != null ? " (" + (e.r >= 0 ? "+" : "") + e.r + "R)" : "";
  const head = stars(e, two) + "<b>" + esc(callTitle(e)) + "</b>" + (b ? chartIcon(b, callChart(b, e)) : "");
  if ((e.ag3 || e.ag4 || e.ag5) && /^ACTIVE · 1:[123]$/.test(st)) return "🎯 " + head + " · " + st.slice(9) + " reached – SL up to <b>" + n2(e.tsl) + "</b>";
  if (st === "TRAIL") return "✅ " + head + " · trailing SL " + n2(e.tsl) + " hit – closed at 1:" + (e.tk || e.r) + at + r;
  if (e.bx && st === "T2") return "🎯 " + head + " · target " + n2(e.t2) + " hit (1:" + e.bx + ") – book full" + at + r;
  if (st === "ACTIVE · T1") return "🎯 " + head + " · T1 " + n2(e.t1) + " hit – book profit / move SL to entry (T2 " + n2(e.t2) + " next)";
  if (st === "T2") return "🎯🎯 " + head + " · T2 " + n2(e.t2) + " hit" + at + r;
  if (st === "T1") return "✅ " + head + " · closed after T1" + at + r;
  if (st === "SL") return "❌ " + head + " · SL " + n2(e.sl) + slPct(e) + " hit" + at + r;
  if (st === "SQ OFF") return "⏹ " + head + " · squared off" + (e.lastP != null ? " at " + n2(e.lastP) : "") + r;
  if (st === "NOT WATCHED") return "ℹ️ " + head + " · premium not tracked after the call - closed without result";
  return null;
}

// 18-Dec-2026: OneDrive sometimes answers 429 / 5xx (busy) for a moment - try again twice before reporting it
function graphGet(url) {
  let r = null;
  for (let i = 0; i < 3; i++) {
    r = UrlFetchApp.fetch(url, { headers: { Authorization: "Bearer " + msToken() }, muteHttpExceptions: true });
    const c = r.getResponseCode();
    if (c !== 429 && c < 500) return r;
    if (i < 2) Utilities.sleep(i ? 5000 : 2000);
  }
  return r;
}
function relayCalls() {
  if (!P.getProperty("MS_RT")) return;
  const r = graphGet(RELAY_URL);
  if (r.getResponseCode() === 404) return;
  if (r.getResponseCode() !== 200) throw new Error("OneDrive HTTP " + r.getResponseCode());
  const j = JSON.parse(r.getContentText());
  try { sendSummaries(j); } catch (e) { problem("Day-end summary could not be sent: " + e.message); }
  if (j && Array.isArray(j.holidays) && j.holidays.length) pSet("NSE_HOL", j.holidays);   // NSE trading holidays, read on the phone
  if (!j || !j.logs || Number(pGet("RELAY_T", 0)) === j.t) return;
  const today = ist().date;
  ["fno", "index"].forEach(w => {      // 📊 INDEX calls (ag5) only to their own bot, all others to Edge
    if (w === "index" && !tok(w)) return;
    const b = w, keep = Utilities.formatDate(new Date(Date.now() - 1 * 86400000), "Asia/Kolkata", "yyyy-MM-dd");      // only today and yesterday: a script property holds 9 KB
    const L = (j.logs.fno || []).filter(e => e && e.key && e.day >= keep && (w === "index" ? e.ag5 === true : e.ag === true || e.ag2 === true || e.ag3 === true || e.ag4 === true) && e.kind === "opt");
    const first = P.getProperty("SENT_" + w) === null, S = pGet("SENT_" + w, {});
    const by = {}; L.forEach(e => { by[e.key] = e; });
    const isNew = e => S[e.key] === undefined, moved = e => !isNew(e) && S[e.key] !== e.status, done = {};
    L.forEach(e => {
      if (done[e.key]) return;
      const tw = e.ag2 || e.ag3 || e.ag4 || e.ag5 ? null : by[e.key + "|2"], nw = isNew(e);   // the ⭐⭐ twin of a ⭐ call
      if (!nw && !moved(e)) return;
      // one message for both when both are new, or both ended the same way
      const both = tw && (nw ? isNew(tw) : moved(tw) && tw.status === e.status && /^(SL|SQ OFF|NOT WATCHED)$/.test(e.status)) ? tw : null;
      const prev = S[e.key]; S[e.key] = e.status; done[e.key] = 1;
      if (both) { S[both.key] = both.status; done[both.key] = 1; }
      let t = nw ? (!first && e.day === today ? newCallText(e, b, both) : null) : updateText(e, prev, b, both);
      if (nw && t) {      // 25-Dec-2026: the phone was offline for a while - an old price must not look like a new call
        const min = Math.round((Date.now() / 1000 - e.t) / 60), end = e.status === "ACTIVE" ? null : updateText(e, "", b, both);
        if (end) t = "⏰ <b>Late, do not buy</b> - this call is already over or further on:\n\n" + t + "\n\n" + end; else if (min > 5) t = "⏰ <b>" + min + " minutes late</b> - the price below is old, check it first:\n\n" + t;
      }
      if (t && tok(b)) pSet("SENT_" + w, S);      // before the message: a stop in the middle must not send everything again
      if (t && tok(b)) broadcast(b, t, chartBtn(b, [callChart(b, e)]));
    });
    Object.keys(S).forEach(k => { if (k.slice(0, 10) < keep) delete S[k]; });
    pSet("SENT_" + w, S);
  });
  pSet("RELAY_T", String(j.t));
}

// ================= phone ping (18-Dec-2026) =================
// Saves this web app's address + a random key as calls_ping.json in the OneDrive app folder (once, and again if either changes);
// the phone reads it and pings doPost (?ping=KEY) the moment a ⭐ call is new or changes.
function pingFile() {
  if (!P.getProperty("MS_RT")) return;
  // the web app's /exec address (Deploy → Manage deployments → Web app URL), kept as script property WEBAPP_URL;
  // ScriptApp.getService().getUrl() gives the /dev address (owner only), which the phone cannot use
  let url = String(pGet("WEBAPP_URL", ""));
  if (!/\/exec$/.test(url)) { const u = ScriptApp.getService().getUrl() || ""; url = /\/exec$/.test(u) ? u : ""; }
  if (!url) { Logger.log("ping file: set script property WEBAPP_URL to the web app's /exec address"); return; }
  let key = String(pGet("PING_KEY", ""));
  if (!key) { key = "k" + Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, ""); pSet("PING_KEY", key); }   // "k": never read back as a number
  if (String(pGet("PING_FILE", "")) === url + "|" + key) return;
  const r = UrlFetchApp.fetch("https://graph.microsoft.com/v1.0/me/drive/special/approot:/calls_ping.json:/content", { method: "put",
    contentType: "application/json", payload: JSON.stringify({ url, key }), headers: { Authorization: "Bearer " + msToken() }, muteHttpExceptions: true });
  if (r.getResponseCode() < 300) pSet("PING_FILE", url + "|" + key);
  else Logger.log("ping file: OneDrive HTTP " + r.getResponseCode());
}

// ================= day-end summary JPG (18-Dec-2026) =================
// The phone makes it after the market (Android app wakes at 15:45) only on a day with ⭐ calls; sent once a day per bot.
const SUM_URL = w => "https://graph.microsoft.com/v1.0/me/drive/special/approot:/callsum_" + w + ".jpg:/content";
function sendSummaries(j) {
  const S = (j && j.sum) || {}, today = ist().date;
  // 23-Dec-2026: two summaries - ⭐ calls (fno) and ⭐⭐ calls (fno2); a problem with one does not hold back the other
  const bad = [];
  [["fno", "⭐ Single star"], ["fno2", "⭐⭐ Double star"], ["fno3", "⭐⭐⭐ Triple star"], ["fno4", "⭐⭐⭐½ after 5 minutes"], ["fno5", "📊 INDEX"]].forEach(([w, nm]) => {
    const s = S[w], b = w === "fno5" ? "index" : "fno";
    // 18-Dec-2026: sent once per making - the phone's "📊 Send now" makes it again (new time "at"), which is sent again
    const sk = today + "|" + (s && s.at || "");
    if (!s || s.day !== today || !(s.n > 0) || !tok(b) || String(pGet("SUM_" + w, "")) === sk || (!s.at && pGet("SUM_" + w, "") === today)) return;
    try {
      const r = graphGet(SUM_URL(w));
      if (r.getResponseCode() !== 200) throw new Error("OneDrive HTTP " + r.getResponseCode());
      const blob = r.getBlob().setContentType("image/jpeg").setName(w + "_summary_" + today + ".jpg");
      const net = s.net != null, pl = Number(net ? s.net : s.pl), none2 = w === "fno" && S.fno2 && S.fno2.day === today && !(S.fno2.n > 0);
      broadcastPhoto(b, blob, "📊 <b>" + esc(BOTS[b].name) + "</b> · " + nm + " · day-end summary · " + esc(today.split("-").reverse().join("-")) +
        "\n" + s.n + " call(s) · net " + (pl > 0 ? "+" : "") + "₹" + n2(pl) + " on 1 lot each" + (net ? " · after charges" : " · charges not included") + (none2 ? "\n⭐⭐: no call today" : "") + FOOT);
      pSet("SUM_" + w, sk);
    } catch (e) { bad.push(nm + ": " + e.message); }
  });
  if (bad.length) throw new Error(bad.join(" | "));
}

// ================= Orbit: cap group of a share (25-Dec-2026, user's limits in ₹ Cr) =================
const capName = c => c >= 100000 ? "Large cap" : c >= 30000 ? "Mid cap" : c >= 5000 ? "Small cap" : "Below small cap";
const capText = c => typeof c === "number" && c > 0 ? capName(c) + " · ₹" + Math.round(c).toLocaleString("en-IN") + " Cr" : "Cap: NOT FOUND";
/** Market cap (₹ Cr) in the page of a share on Screener.in, null when it is not there. */
function capRead(html) {
  const ul = (String(html).match(/<ul[^>]*id="top-ratios"[\s\S]*?<\/ul>/) || [""])[0];
  const li = (ul.match(/<li[\s\S]*?<\/li>/g) || []).find(x => /<span class="name">\s*Market Cap\s*<\/span>/.test(x)) || "";
  const v = Number(((li.match(/<span class="number">([\s\S]*?)<\/span>/) || ["", ""])[1]).replace(/[,\s]/g, "")); return v > 0 ? v : null;
}
/** { symbol: market cap }: a share that could not be read is left out, so a message never waits or fails for it. */
function capGet(syms) {
  const out = {}, cache = CacheService.getScriptCache(), t0 = Date.now(); let need = [...new Set(syms)];
  need = need.filter(s => { const h = cache.get("CAP_" + s); if (h) out[s] = Number(h); return !h; });
  for (let k = 0; k < 2 && need.length; k++) {
    const miss = [];
    for (let i = 0; i < need.length; i += 5) {
      const part = need.slice(i, i + 5); if (Date.now() - t0 > 90000) { miss.push(...part); continue; }
      let R = []; try { R = UrlFetchApp.fetchAll(part.map(s => ({ url: "https://www.screener.in/company/" + encodeURIComponent(s) + "/", muteHttpExceptions: true, headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" } }))); } catch (e) {}
      part.forEach((s, j) => { let c = null; try { if (R[j] && R[j].getResponseCode() === 200) c = capRead(R[j].getContentText()); } catch (e) {} if (c) { out[s] = c; try { cache.put("CAP_" + s, String(c), 21600); } catch (e) {} } else miss.push(s); });
      Utilities.sleep(1200);
    }
    need = miss;
  }
  return out;
}

// ================= Swing: V5 PRO V&T breakout screen, CAR Rating "Buy…" =================
function swingCheck() {
  if (!tok("swing")) return;
  const n = ist(); if (n.hm < "06:00" || n.hm > "22:00") return;
  if (Date.now() - Number(pGet("SWING_AT", 0)) < 25 * 60000) return;      // the list changes once a day: read every 30 min
  pSet("SWING_AT", String(Date.now()));
  const sh = SpreadsheetApp.openById(V5_ID).getSheetByName(V5_SHEET);
  if (!sh) throw new Error("sheet " + V5_SHEET + " not found");
  const j = JSON.parse(String(sh.getRange("A1").getValue() || "{}"));
  if (!j.date || !Array.isArray(j.final)) return;
  const buy = j.final.filter(x => x && x.code && /^buy/i.test(String(x.car || "").trim()));
  const last = pGet("SWING_LAST", null);
  if (last && last.date === j.date) return;
  const before = last ? last.codes : null;
  pSet("SWING_LAST", { date: j.date, codes: buy.map(x => x.code) });
  if (!before) return;                                                       // first read: nothing old is posted
  const fresh = buy.filter(x => before.indexOf(x.code) < 0);
  const dd = esc(String(j.dataDate || j.date).replace(/\s*\|.*$/, "").replace(/^Data Date:\s*/i, ""));
  const CP = fresh.length ? capGet(fresh.map(x => x.code)) : {};
  const one = x => "📈 <b>" + esc(x.code) + "</b>" + chartIcon("swing", { s: x.code, tf: "1d" }) + " · Swing watch" + (x.fo === "F&O" ? " · F&O" : "") + "\n🏷️ " + capText(CP[x.code]) +
    "\nCMP: " + n2(x.cmp) + "\nCAR Rating: " + esc(x.car) + "\nDiff from 200 DMA: " + (x.diff == null ? "NOT FOUND" : Number(x.diff).toFixed(2)) +
    "\nRSI D / W / M: " + [x.d, x.w, x.m].map(v => v == null ? "NOT FOUND" : Number(v).toFixed(1)).join(" / ");
  if (!fresh.length) return;
  const sw = x => ({ t: x.code, s: x.code, tf: "1d" });
  if (fresh.length <= 8) fresh.forEach(x => broadcast("swing", one(x) + "\n🗓️ Data: " + dd + FOOT, chartBtn("swing", [sw(x)])));
  else for (let i = 0; i < fresh.length; i += 30) broadcast("swing", "📈 <b>" + fresh.length + " new Swing watch stocks</b> (CAR Rating Buy)\n🗓️ Data: " + dd + "\n\n" +
    fresh.slice(i, i + 30).map(x => "• <b>" + esc(x.code) + "</b>" + chartIcon("swing", { s: x.code, tf: "1d" }) + " " + n2(x.cmp) + " · " + esc(x.car) + (x.fo === "F&O" ? " · F&O" : "") + "\n    🏷️ " + capText(CP[x.code])).join("\n") + FOOT, chartBtn("swing", fresh.slice(i, i + 30).map(sw)));
}

// ================= Orbit: daily Fundamentals list (17-Dec-2026) =================
// The V5 PRO sheet's own script (Moltrix_Orbit_Fund.gs) scores the Fundamentals tab's "Volume + Turnover" shares every day
// at 09:00 IST and saves them in ORBIT_FUND!A1. Posted to Moltrix Orbit once a day - every day, even if the shares are the
// same as yesterday. From 09:15 IST when today's list is ready; from 10:30 IST the newest list there is, whatever its date.
function fundDaily() {
  if (!tok("swing")) return;
  const n = ist(); if (n.hm < "09:15") return;
  if (pGet("FUND_SENT", "") === n.date) return;
  // 18-Dec-2026 (user): no message on Saturday / Sunday or an NSE trading holiday (NSE's list comes from the phone)
  if (n.dow >= 6 || (pGet("NSE_HOL", []) || []).indexOf(n.date) >= 0) return;
  const sh = SpreadsheetApp.openById(V5_ID).getSheetByName("ORBIT_FUND");
  if (!sh) { if (n.hm >= "10:30") throw new Error("sheet ORBIT_FUND not found in V5 PRO (run ORBIT_FUND_SETUP there)"); return; }
  const j = JSON.parse(String(sh.getRange("A1").getValue() || "{}"));
  if (!j.built || !Array.isArray(j.list)) return;
  const builtDay = ist(new Date(j.built)).date;
  if (builtDay !== n.date && n.hm < "10:30") return;          // wait for today's run
  pSet("FUND_SENT", n.date);
  const T = fundTexts(j, builtDay !== n.date, capGet(j.list.filter(x => x && x.sym).map(x => x.sym))), kb = chartBtn("swing", j.list.filter(x => x && x.sym && !x.err).map(x => ({ t: x.sym, s: x.sym, tf: "1d" })));
  T.forEach((t, i) => broadcast("swing", t, i === T.length - 1 ? kb : null));
}
function fundTexts(j, old, cp) {
  cp = cp || {};
  const dd = esc(String(j.dataDate || "").replace(/\s*\|.*$/, "").replace(/^Data Date:\s*/i, "") || "NOT FOUND");
  const head = "🔬 <b>Fundamentals · Volume + Turnover</b>\n🗓️ Data: " + dd + " · " + j.list.length + " shares" +
    (old ? "\n⚠️ Today's list is not ready - this is the list of " + Utilities.formatDate(new Date(j.built), "Asia/Kolkata", "dd-MMM-yyyy") : "") + "\n";
  if (!j.list.length) return [head + "\nNo share is in both Volume and Turnover lists today." + FOOT];
  const line = (x, i) => (i + 1) + ". <b>" + esc(x.sym) + "</b>" + (x.err ? "" : chartIcon("swing", { s: x.sym, tf: "1d" })) + (x.name ? " <i>" + esc(String(x.name).slice(0, 28)) + "</i>" : "") + "\n    🏷️ " + capText(cp[x.sym]) +
    (x.err ? "\n    NOT FOUND (" + esc(x.err) + ")" :
      "\n    ₹" + n2(x.price) + " · Score " + (typeof x.score === "number" ? x.score.toFixed(1) : "NOT FOUND") +
      " · Coverage " + (typeof x.coverage === "number" ? x.coverage + "%" : "NOT FOUND") + "\n    " + esc(x.verdict || "NOT FOUND"));
  const out = []; let cur = head;
  j.list.forEach((x, i) => { const l = "\n" + line(x, i); if ((cur + l + FOOT).length > 3900) { out.push(cur); cur = "🔬 <b>Fundamentals (contd.)</b>"; } cur += l; });
  out.push(cur + "\n" + FOOT);
  return out;
}

// ================= 📈 Chart button (20-Dec-2026) =================
// Every call / update / Swing alert gets a "📈 Chart" button. It opens the Moltrix chart (the V5 dashboards' chart popup with
// its indicators and drawing tools) inside Telegram as a Mini App: mishrachemist.github.io/tg-chart.html. The page asks doGet
// below for the candles; doGet answers only when Telegram's signed launch data shows an approved user (or the owner) of that bot.
// Option calls: the chart is the underlying share / index (no free premium candles), with the strike as a line.
const CHART_PAGE = "https://mishrachemist.github.io/tg-chart.html";
const CHART_IX = { NIFTY: "^NSEI", NIFTY50: "^NSEI", BANKNIFTY: "^NSEBANK", NIFTYBANK: "^NSEBANK", FINNIFTY: "NIFTY_FIN_SERVICE.NS", MIDCPNIFTY: "NIFTY_MID_SELECT.NS", SENSEX: "^BSESN" };
function chartExecId() { const m = /\/s\/([A-Za-z0-9_-]+)\/exec$/.exec(String(pGet("WEBAPP_URL", ""))); return m ? m[1] : ""; }
// one chart button: { t: button text, s: symbol (index → "@NIFTY"), tf, lv: [entry, sl, t1, t2], k: strike, ty: "CE" / "PE" }
function chartUrl(b, o) {
  const x = chartExecId(); if (!x || !o || !o.s) return "";
  const q = { b, s: o.s, m: "in", tf: o.tf || "15m", x };
  if (o.lv) q.lv = o.lv.map(v => v == null || isNaN(v) ? "" : String(Math.round(Number(v) * 100) / 100)).join(",");
  if (o.k) { q.k = String(o.k); q.ty = String(o.ty || ""); }
  return CHART_PAGE + "?" + Object.keys(q).map(k => k + "=" + encodeURIComponent(q[k])).join("&");
}
function callChart(b, e) {
  const s = e.idx || CHART_IX[String(e.sym).toUpperCase()] ? "@" + e.sym : e.sym;
  return { t: "📈 Chart · " + e.sym, s, tf: "15m", k: e.strike, ty: e.type };
}
// the buttons (Telegram: at most 100; here 3 a row, 60 at most); null when the web app address is not known
function chartKb(b, list) {
  const btn = list.slice(0, 60).map(o => { const u = chartUrl(b, o); return u ? { text: list.length > 1 ? o.t.replace(/^📈 Chart · /, "") : (o.t.indexOf("📈") === 0 ? o.t : "📈 Chart · " + o.t), web_app: { url: u } } : null; }).filter(Boolean);
  if (!btn.length) return null;
  const rows = []; for (let i = 0; i < btn.length; i += list.length > 1 ? 3 : 1) rows.push(btn.slice(i, i + (list.length > 1 ? 3 : 1)));
  return { inline_keyboard: rows };
}
// Telegram Mini App launch data → the user's id, only if the data is signed by bot b and that user may use bot b
function tgWho(b, initData) {
  if (!BOTS[b] || !tok(b) || !initData) return "";
  const pairs = String(initData).split("&").map(x => { const i = x.indexOf("="); return [decodeURIComponent(x.slice(0, i)), decodeURIComponent(x.slice(i + 1).replace(/\+/g, "%20"))]; });
  const hash = (pairs.find(x => x[0] === "hash") || [])[1]; if (!hash) return "";
  const hex = by => by.map(v => ((v + 256) % 256).toString(16).padStart(2, "0")).join("");
  const secret = Utilities.computeHmacSha256Signature(tok(b), "WebAppData");
  // every field but hash, sorted, "key=value" per line (tried with and without the newer "signature" field)
  const ok = skip => { const dcs = pairs.filter(x => x[0] !== "hash" && x[0] !== skip).sort((a, c) => a[0] < c[0] ? -1 : a[0] > c[0] ? 1 : 0).map(x => x[0] + "=" + x[1]).join("\n");
    return hex(Utilities.computeHmacSha256Signature(Utilities.newBlob(dcs).getBytes(), secret)) === String(hash).toLowerCase(); };
  if (!ok("") && !(pairs.some(x => x[0] === "signature") && ok("signature"))) return "";
  const ad = Number((pairs.find(x => x[0] === "auth_date") || [])[1] || 0);
  if (!ad || Date.now() / 1000 - ad > 2 * 86400) return "";
  let u = null; try { u = JSON.parse((pairs.find(x => x[0] === "user") || [])[1] || "null"); } catch (x) { u = null; }
  const id = u && u.id ? String(u.id) : ""; if (!id) return "";
  const U = users(b); return id === owner() || (U[id] && U[id].s === "a") ? id : "";
}
function doGet(e) {
  const q = (e && e.parameter) || {}, out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  if (!q.chart) return out({ err: "no" });
  try {
    const who = tgWho(q.b, q.a);
    if (!who) return out({ err: "Open the chart from the Moltrix bot (only approved users)", sym: q.s, tf: q.tf });
    const rc = CacheService.getScriptCache(), rk = "RL" + who + "_" + Math.floor(Date.now() / 60000), rn = Number(rc.get(rk) || 0);   // 22-Dec-2026: at most 90 chart calls a minute per user
    if (rn >= 90) return out({ err: "Too many requests - wait a minute", sym: q.s, tf: q.tf });
    rc.put(rk, String(rn + 1), 120);
    return out(chartData(q.s, q.m, q.tf));
  } catch (x) { return out({ err: String(x && x.message || x), sym: q.s, tf: q.tf }); }
}
// candles from Yahoo, same as the V5 dashboards' chart popup (3m / 10m / 2h / 3h / 4h made by merging smaller candles of a day)
const CHART_TF = {
  "1m": ["1m", "7d", 1], "2m": ["2m", "30d", 1], "3m": ["1m", "7d", 3], "5m": ["5m", "60d", 1], "10m": ["5m", "60d", 2],
  "15m": ["15m", "60d", 1], "30m": ["30m", "60d", 1], "1h": ["60m", "1y", 1], "2h": ["60m", "2y", 2], "3h": ["60m", "2y", 3],
  "4h": ["60m", "2y", 4], "1d": ["1d", "10y", 1], "1wk": ["1wk", "max", 1], "1mo": ["1mo", "max", 1]
};
function chartData(sym, m, tf) {
  sym = String(sym || "").trim();
  if (!sym || sym.length > 40 || !/^@?[A-Za-z0-9&.\-^=_ ]+$/.test(sym)) return { err: "bad symbol" };
  const asked = sym;
  if (sym.charAt(0) === "@") { const k = sym.slice(1).toUpperCase().replace(/[^A-Z0-9]/g, ""); sym = CHART_IX[k] || ""; if (!sym) return { err: "no Yahoo symbol for " + asked.slice(1), sym: asked, tf }; }
  if (!CHART_TF[tf]) tf = "1d";
  const T = CHART_TF[tf];
  const ysym = /^[\^]|=|\.(NS|BO)$/.test(sym) ? sym : m === "us" ? sym.replace(/\./g, "-") : sym.replace(/\.NS$/i, "") + ".NS";
  const ck = "CH2_" + ysym + "_" + tf, cache = CacheService.getScriptCache();
  try { const hit = cache.get(ck); if (hit) { const o = JSON.parse(hit); o.sym = asked; return o; } } catch (x) {}
  const H = { muteHttpExceptions: true, headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" } };
  let r = null, txt = "";
  for (const host of ["query1", "query2"]) {
    try { r = UrlFetchApp.fetch("https://" + host + ".finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(ysym) + "?interval=" + T[0] + "&range=" + T[1] + "&includePrePost=false", H); } catch (x) { r = null; }
    if (r && r.getResponseCode() === 200) { txt = r.getContentText(); break; }
  }
  if (!txt) return { err: "Yahoo " + (r ? "HTTP " + r.getResponseCode() : "not reachable") + " for " + ysym, sym: asked, tf };
  let x; try { x = JSON.parse(txt).chart.result[0]; } catch (y) { return { err: "no data for " + ysym, sym: asked, tf }; }
  const q = (x.indicators && x.indicators.quote && x.indicators.quote[0]) || {}, ts = x.timestamp || [];
  const rd = v => typeof v === "number" && isFinite(v) ? Math.round(v * 10000) / 10000 : null;
  const gmt = (x.meta && x.meta.gmtoffset) || 0;
  const o = { sym: asked, tf, ysym, name: (x.meta && (x.meta.longName || x.meta.shortName)) || "", gmtoff: gmt, intra: !/^1(d|wk|mo)$/.test(tf), t: [], o: [], h: [], l: [], c: [], v: [] };
  const n = T[2], span = n * ({ "1m": 60, "5m": 300, "60m": 3600 }[T[0]] || 60);
  let day = null, first = 0, bucket = -1;
  ts.forEach((t, i) => {
    const O = rd(q.open && q.open[i]), Hh = rd(q.high && q.high[i]), L = rd(q.low && q.low[i]), C = rd(q.close && q.close[i]), V = q.volume ? q.volume[i] || 0 : 0;
    if (C === null || O === null || Hh === null || L === null) return;
    if (n > 1) {
      const d = Math.floor((t + gmt) / 86400);
      if (d !== day) { day = d; first = t; bucket = -1; }
      const bk = Math.floor((t - first) / span);
      if (bk === bucket && o.t.length) { const j = o.t.length - 1; o.h[j] = Math.max(o.h[j], Hh); o.l[j] = Math.min(o.l[j], L); o.c[j] = C; o.v[j] += V; return; }
      bucket = bk; t = first + bk * span;
    }
    o.t.push(t); o.o.push(O); o.h.push(Hh); o.l.push(L); o.c.push(C); o.v.push(V);
  });
  if (!o.t.length) return { err: "no candles for " + ysym, sym: asked, tf };
  try { const st = JSON.stringify(o); if (st.length < 95000) cache.put(ck, st, o.intra ? 60 : 300); } catch (y) {}
  return o;
}

// 21-Dec-2026: a 📈 link right after the share name opens the chart (instead of a separate button under the message).
// It is a Telegram "Main Mini App" link (t.me/<bot>?startapp=…), so each bot needs its Mini App switched on once in BotFather
// (Bot Settings → Configure Mini App → URL https://mishrachemist.github.io/tg-chart.html). Until Telegram reports that
// (getMe: has_main_web_app), the old "📈 Chart" button is sent instead.
function botInfo(b) {
  const c = CacheService.getScriptCache(), ck = "BOTME2_" + b, hit = c.get(ck);
  if (hit) { try { return JSON.parse(hit); } catch (x) {} }
  let o = { u: "", main: false };
  try { const r = UrlFetchApp.fetch("https://api.telegram.org/bot" + tok(b) + "/getMe", { muteHttpExceptions: true });
    const j = JSON.parse(r.getContentText()); if (j && j.ok && j.result) o = { u: j.result.username || "", main: !!j.result.has_main_web_app }; } catch (x) {}
  try { c.put(ck, JSON.stringify(o), o.main ? 21600 : 600); } catch (x) {}
  return o;
}
function chartLink(b, o) {
  const x = chartExecId(); if (!x || !o || !o.s || !tok(b)) return "";
  const me = botInfo(b); if (!me.main || !me.u) return "";
  const q = { b, s: o.s, f: o.tf || "15m", x };
  if (o.lv) q.l = o.lv.map(v => v == null || isNaN(v) ? null : Math.round(Number(v) * 100) / 100);
  if (o.k) { q.k = Number(o.k); q.y = String(o.ty || ""); }
  const p = Utilities.base64EncodeWebSafe(Utilities.newBlob(JSON.stringify(q)).getBytes()).replace(/=+$/, "");
  return p.length <= 512 ? "https://t.me/" + me.u + "?startapp=" + p : "";
}
function chartIcon(b, o) { const u = chartLink(b, o); return u ? ' <a href="' + u + '">📈</a>' : ""; }
// the buttons only when the 📈 link cannot be made (Mini App not switched on yet)
function chartBtn(b, list) { return list.length && chartLink(b, list[0]) ? null : chartKb(b, list); }
