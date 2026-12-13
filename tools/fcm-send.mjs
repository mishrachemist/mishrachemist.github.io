// 13-Dec-2026: tells the Moltrix Android app "news is ready" through Firebase Cloud Messaging (FCM HTTP v1).
// Usage: FCM_SA_JSON='<service account key JSON>' node tools/fcm-send.mjs <topic>
// The message has no content (data {k:"news"}); the app then reads the encrypted news file itself.
import { createSign } from "node:crypto";

const topic = process.argv[2] || "";
const raw = process.env.FCM_SA_JSON || "";
if (!raw) { console.log("No FCM_SA_JSON secret - Firebase message skipped (the app still checks every 15 minutes)."); process.exit(0); }
if (!/^mz_[0-9a-f]{32}$/.test(topic)) { console.log("No topic - Firebase message skipped."); process.exit(0); }
let sa;
try { sa = JSON.parse(raw); } catch (e) { console.log("::error::FCM_SA_JSON is not valid JSON"); process.exit(1); }
const b64u = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const head = b64u({ alg: "RS256", typ: "JWT" });
const claim = b64u({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
const sig = createSign("RSA-SHA256").update(head + "." + claim).sign(sa.private_key).toString("base64url");
const tr = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + sig })
});
const tj = await tr.json().catch(() => ({}));
if (!tr.ok || !tj.access_token) { console.log("::warning::Firebase sign-in failed: " + tr.status + " " + (tj.error_description || tj.error || "")); process.exit(0); }
const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
  method: "POST", headers: { Authorization: "Bearer " + tj.access_token, "Content-Type": "application/json" },
  body: JSON.stringify({ message: { topic, data: { k: "news" }, android: { priority: "HIGH", ttl: "21600s" } } })
});
if (r.ok) console.log("🔔 Firebase: the Moltrix app was told at once.");
else console.log("::warning::Firebase message failed: " + r.status + " " + (await r.text()).slice(0, 300));
