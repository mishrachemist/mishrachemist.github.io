package com.mishrachemist.moltrixerp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebStorage;
import android.content.SharedPreferences;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * Moltrix ERP: the Lighthouse ERP in a WebView that does the whole entry by itself.
 * Moltrix sends the data (same JSON as "Copy for ERP"); this app logs in with the ID / password kept
 * on this phone, opens the right screen through the ERP's Quick Search, loads erpfill.js (the same
 * filler as the bookmark), loads the data and presses Start (no Trial - straight Save).
 * The steps on the ERP page are in assets/driver.js; this class only runs it every 1.5 s.
 */
public class MainActivity extends Activity {
    // The ERP address comes from Moltrix with the first job (the user confirms it once) and is kept on the phone.
    static final String ERP_URL_DEFAULT = "";
    private String erpUrl() { return getSharedPreferences("erp", MODE_PRIVATE).getString("erpUrl", ERP_URL_DEFAULT); }
    private String erpHost() { try { Uri u = Uri.parse(erpUrl()); return u.getScheme() + "://" + u.getHost(); } catch (Exception e) { return "\u0000"; } }
    private boolean onErp(String u) { String h = erpHost(); return u != null && !h.isEmpty() && u.startsWith(h); }
    static final String TAG = "MOLTRIX-ERP1 ";

    private final Handler h = new Handler(Looper.getMainLooper());
    private KeepAliveWebView web;
    private TextView status;
    private Creds creds;
    private String driverJs;

    // the job now running
    private boolean running;
    private String jobMode, jobJson, jobLabel;
    private boolean dataSent;
    private int loginTries, blankReloads;
    private long lastLoginAt;
    private String keepJs;          // Moltrix's own keys (done lists etc.) to put back after a fresh ERP login

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ME = new java.lang.ref.WeakReference<>(this);
        ErpStock.parkAll();      // 14-Dec-2026: one ERP page at a time ("Duplicate tab not allowed")
        creds = new Creds(this);
        driverJs = asset("driver.js");
        fetchDriver();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(0xFF0B2545);
        bar.setPadding(dp(10), dp(6), dp(6), dp(6));
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        status.setMaxLines(3);
        status.setText("Moltrix ERP");
        bar.addView(status, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(barButton("📋", v -> runFromClipboard()));
        bar.addView(barButton("■", v -> stopJob("Stopped.")));
        bar.addView(barButton("⚙", v -> askLogin(null)));
        root.addView(bar);

        web = new KeepAliveWebView(this);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);   // the page isn't slowed down when it's not on screen
        root.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUseWideViewPort(true);          // erpfill sets the page 1366 px wide on a phone (the ERP shows its PC buttons only then)
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);   // erpfill keeps the screen on with a tiny muted video
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        // look like plain Chrome to the ERP (14-Nov: the same Indent saved in phone Chrome but gave "Problem in Approval"
        // from this app): no "; wv" / "Version/4.0" in the user agent, no "X-Requested-With: <this app>" header
        s.setUserAgentString(s.getUserAgentString().replace("; wv", "").replaceAll(" Version/\\d+(\\.\\d+)*", ""));
        try {
            if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST))
                androidx.webkit.WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, java.util.Collections.emptySet());
        } catch (Throwable ignored) { }
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return ErpCache.get(MainActivity.this, r, erpUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String sc = u.getScheme();
                if ("http".equals(sc) || "https".equals(sc)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        { String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu); }

        if (!creds.has()) askLogin(null);
        handleIntent(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        ErpStock.parkAll();      // one ERP page at a time: the hidden one behind Moltrix closes (unless it is in a job)
        // back on the ERP screen after ErpStock used the ERP (this page was parked): the ERP page again
        if (!running && web != null && "about:blank".equals(web.getUrl())) { String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu); }
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handleIntent(i);
    }

    @Override
    protected void onDestroy() {
        if (ME.get() == this) ME = new java.lang.ref.WeakReference<>(null);
        if (running && isRep(jobMode) && !stockDone) stockSave(this, jobMode, null, "✗ Stopped - the ERP screen was closed");
        RunService.stop(this);
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (running) { Toast.makeText(this, "An entry is running - press ■ to stop it.", Toast.LENGTH_SHORT).show(); return; }
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    // ---------------- data from Moltrix ----------------
    private void handleIntent(Intent i) {
        if (i == null) return;
        String p = i.getStringExtra("payload");
        if (p == null && i.getData() != null) p = i.getData().getQueryParameter("p");
        if (p == null) return;
        setIntent(new Intent(this, MainActivity.class));   // don't run it again after a rotation / restart
        offer(p, "Moltrix");
    }

    private void runFromClipboard() {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData cd = cm == null ? null : cm.getPrimaryClip();
        CharSequence t = cd != null && cd.getItemCount() > 0 ? cd.getItemAt(0).coerceToText(this) : null;
        if (t == null || !t.toString().trim().startsWith(TAG.trim())) {
            alert("No Moltrix data on the clipboard", "Press a 📲 button (or \"Copy for ERP\") in Moltrix.");
            return;
        }
        offer(t.toString(), "clipboard");
    }

    private static final String[][] MODES = {
            {"full", "Production + RM"}, {"cons", "RM add (saved vouchers)"}, {"approve", "Approve production"}, {"qc", "Production QC"}, {"qcapprove", "Approve Production QC"},
            {"m2m", "M2M SMS2 → BLRM"}, {"indent", "Indent"}, {"req", "Requisition (store issue)"},
            {"verify", "Check production (logsheet)"}, {"fix", "Correct production"}, {"stock", "ERP Stock"}, {"m2mrep", "M2M report"},
            {"prodeng", "ERP Production"}, {"rmcons", "RM Consumption"}, {"grn", "GRN"}, {"issue", "Store Issue"},
            {"grnmulti", "GRN Multi (against WB slip)"}};

    /** Shows what will go in and asks once (a link on any website could open this app, so nothing starts unseen). */
    private void offer(String raw, String from) {
        if (running) { alert("The previous entry is still running", "Let it finish, or press ■ to stop it."); return; }
        String json = raw.trim();
        if (json.startsWith(TAG.trim())) json = json.substring(TAG.trim().length()).trim();
        JSONObject d;
        try { d = new JSONObject(json); } catch (Exception e) { alert("The data is incomplete", "Press the button in Moltrix again."); return; }
        String eu = d.optString("erpUrl", "");
        if (!eu.isEmpty() && !eu.equals(erpUrl())) {
            Uri pu = Uri.parse(eu);
            if (!("http".equals(pu.getScheme()) || "https".equals(pu.getScheme())) || pu.getHost() == null) { alert("ERP address is not valid", eu); return; }
            final String fr = raw, ff = from;
            new AlertDialog.Builder(this).setTitle("Save the ERP address?")
                    .setMessage(eu + "\n\nIs this your ERP? With Yes the app logs in here.")
                    .setPositiveButton("Yes", (x, y) -> { getSharedPreferences("erp", MODE_PRIVATE).edit().putString("erpUrl", eu).apply(); web.loadUrl(eu); offer(fr, ff); })
                    .setNegativeButton("No", null).show();
            return;
        }
        if (erpUrl().isEmpty()) { alert("No ERP address", "Open the latest Moltrix and press the 📲 button again."); return; }
        String mode = d.optString("mode", ""), label = null;
        for (String[] m : MODES) if (m[0].equals(mode)) label = m[1];
        if (label == null) { alert("Unknown task", "mode: " + mode); return; }
        // 04-Dec-2026 ERP Stock: only reads the stock report (nothing is saved in the ERP) - starts without asking and
        // runs behind Moltrix; Moltrix reads the progress and the result (bridge erpStock())
        if (isRep(mode)) {
            final String sj = json, sm = mode;
            stockSave(this, mode, null, "Starting…");
            if (!creds.has()) askLogin(() -> startStock(sm, sj)); else startStock(sm, sj);
            return;
        }
        JSONArray heats = d.optJSONArray("heats"), items = d.optJSONArray("items");
        String what = mode.equals("grnmulti") ? "Every raw material weighbridge slip (item code R...) pending for a GRN, " + d.optString("from", "") + " to " + d.optString("to", "")
                + "\nGodown BC SHED · Cost RAW MATERIAL · Accepted Qty = Reached Qty"
                : heats != null ? heats.length() + (mode.equals("m2m") ? " voucher" : " heat") + " · " + d.optString("date", "")
                : items != null ? items.length() + " item" : "";
        final String fj = json, fm = mode, fl = label;
        new AlertDialog.Builder(this)
                .setTitle(label)
                .setMessage(what + (fm.equals("approve") || fm.equals("qcapprove") ? "\n\nIt is approved in the ERP straight away."
                        : fm.equals("verify") ? "\n\nOnly checks the date's production vouchers against the logsheet - nothing is changed. You then choose whether to correct."
                        : fm.equals("fix") ? "\n\nThe differences are put right in the ERP (vouchers updated)." : "\n\nIt is saved in the ERP straight away (no Trial)."))
                .setPositiveButton("Start", (x, y) -> {
                    if (!creds.has()) askLogin(() -> startJob(fm, fj, fl)); else startJob(fm, fj, fl);
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private boolean stockDone = false;

    /** the read-only ERP reports (ERP tile → ERP Stock, M2M report) */
    // ("m2m" is the M2M transfer ENTRY - the report is "m2mrep")
    static final java.util.Map<String, String> REPS = new java.util.LinkedHashMap<>();
    static {
        REPS.put("stock", "ERP Stock"); REPS.put("m2mrep", "M2M report"); REPS.put("prodeng", "ERP Production");
        REPS.put("rmcons", "RM Consumption"); REPS.put("grn", "GRN"); REPS.put("issue", "Store Issue");
    }
    static boolean isRep(String m) { return m != null && REPS.containsKey(m); }
    static String repLabel(String m) { String l = REPS.get(m); return l == null ? "ERP Stock" : l; }

    private void startStock(String mode, String json) {
        stockDone = false;
        // 04-Dec-2026: stays in front while it works - sent behind Moltrix the ERP page stopped moving between its screens
        // (the screen was never opened); Moltrix comes back by itself when the stock is read
        startJob(mode, json, repLabel(mode));
    }

    /** ERP Stock: progress / result for Moltrix (SharedPreferences "erpStock": data = the last result, status = what is going on now) */
    static String repPrefs(String mode) { return isRep(mode) && !"stock".equals(mode) ? "erpRep_" + mode : "erpStock"; }
    static void stockSave(Context c, String mode, String data, String status) {
        SharedPreferences.Editor e = c.getSharedPreferences(repPrefs(mode), MODE_PRIVATE).edit();
        if (data != null) e.putString("data", data);
        e.putString("status", status == null ? "" : status).putLong("statusAt", System.currentTimeMillis()).apply();
    }
    static String stockRead(Context c, String mode) {
        SharedPreferences p = c.getSharedPreferences(repPrefs(mode), MODE_PRIVATE);
        try {
            JSONObject o = new JSONObject();
            o.put("status", p.getString("status", "")).put("statusAt", p.getLong("statusAt", 0));
            String d = p.getString("data", null);
            if (d != null) o.put("data", new JSONObject(d));
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    // ---------------- the job ----------------
    // 14-Dec-2026: the ERP allows one ERP page at a time - this screen and ErpStock (behind Moltrix) take turns
    static java.lang.ref.WeakReference<MainActivity> ME = new java.lang.ref.WeakReference<>(null);
    static boolean isOpen() { MainActivity m = ME.get(); return m != null && !m.isFinishing() && !m.isDestroyed(); }
    static void parkIfIdle() {
        MainActivity m = ME.get();
        if (m == null || m.running || m.web == null) return;
        String u = m.web.getUrl();
        if (m.onErp(u)) m.web.loadUrl("about:blank");
    }

    private void startJob(String mode, String json, String label) {
        ErpStock.parkAll();
        running = true; jobMode = mode; jobJson = json; jobLabel = label;
        dataSent = false; loginTries = 0; lastLoginAt = 0; blankReloads = 0;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web.keepAlive = true;                       // page stays "visible" for the ERP / erpfill with the screen locked
        try { RunService.start(this, label + ": starting…"); } catch (Exception ignored) { }
        askBackgroundOnce();
        setStatus(label + ": starting…");
        h.removeCallbacks(tick);
        if (!driverJs.contains("var FRESH_LOGIN = true")) {      // fresh ERP login per job: off (the ERP then forgot Division / its series lists)
            keepJs = getSharedPreferences("erp", MODE_PRIVATE).getString("keep", null);   // put back anything an earlier wipe left
            web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER && window.MOLTRIX_DRIVER.reset();", null);
            String u = web.getUrl();
            if (!onErp(u)) { String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu); }
            h.postDelayed(tick, 1500);
            return;
        }
        freshSession(() -> {
            web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER && window.MOLTRIX_DRIVER.reset();", null);
            h.removeCallbacks(tick);
            h.postDelayed(tick, 2500);
        });
    }

    // Every job starts from a clean ERP login: a session the ERP restores by itself after a page reload can lack its
    // globals (e.g. "Cannot read properties of null (reading 'G_YRBEGDATE')" on Indent). Moltrix's own keys
    // (moltrix* / mzf*: what is already saved, PC view) are kept and put back.
    private void freshSession(Runnable then) {
        SharedPreferences sp = getSharedPreferences("erp", MODE_PRIVATE);
        String u = web.getUrl();
        if (!onErp(u)) {      // ERP page not open - nothing to read, don't wipe
            keepJs = sp.getString("keep", null);
            { String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu); }
            then.run();
            return;
        }
        String js = "(function(){try{var o={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(/^(moltrix|mzf)/i.test(k))o[k]=localStorage.getItem(k);}return JSON.stringify(o);}catch(e){return null;}})()";
        web.evaluateJavascript(js, v -> {
            String keep = null;
            try { Object o = new JSONTokener(v).nextValue(); if (o instanceof String) { new JSONObject((String) o); keep = (String) o; } } catch (Exception ignored) { }
            if (keep == null) { setStatus(jobLabel + ": starting… (existing ERP login)"); then.run(); return; }   // couldn't read - keep the session rather than lose the done lists
            sp.edit().putString("keep", keep).apply();                        // survives the app being killed before it is put back
            keepJs = keep;
            setStatus(jobLabel + ": fresh ERP login…");
            WebStorage.getInstance().deleteAllData();
            web.clearCache(false);
            CookieManager.getInstance().removeAllCookies(ok -> {
                CookieManager.getInstance().flush();
                { String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu); }
                then.run();
            });
        });
    }

    private void restoreKeep() {
        if (keepJs == null) return;
        String js = "(function(o){try{for(var k in o)localStorage.setItem(k,o[k]);return 'ok';}catch(e){return 'x';}})(" + keepJs + ")";
        keepJs = null;
        web.evaluateJavascript(js, v -> { if (v != null && v.contains("ok")) getSharedPreferences("erp", MODE_PRIVATE).edit().remove("keep").apply(); });
    }

    private void stopJob(String msg) {
        boolean was = running;
        // ERP Stock stopped without a result (■, an error, the screen closed): Moltrix must not keep showing "opening…"
        if (was && isRep(jobMode) && !stockDone) stockSave(this, jobMode, null, "✗ Stopped: " + msg.replaceFirst("^(ERP Stock|M2M report|ERP Production|RM Consumption|GRN|Store Issue): ?", "").replaceFirst("^✗ ?", ""));
        running = false;
        h.removeCallbacks(tick);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web.keepAlive = false;
        RunService.stop(this);
        if (was) setStatus(msg);
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            String js = driverJs + "\n;JSON.stringify(window.MOLTRIX_DRIVER.tick(" + JSONObject.quote(jobMode) + "))";
            web.evaluateJavascript(js, MainActivity.this::onTick);
        }
    };

    private void onTick(String val) {
        if (!running) return;
        JSONObject st = null;
        try {
            Object o = new JSONTokener(val).nextValue();          // evaluateJavascript gives the result JSON-encoded
            if (o instanceof String) st = new JSONObject((String) o);
        } catch (Exception ignored) { }
        long next = 1500;
        if (st == null) { setStatus(jobLabel + ": opening the ERP…"); h.postDelayed(tick, next); return; }
        String u = web.getUrl();
        if (keepJs != null && onErp(u)) restoreKeep();   // before data is loaded / erpfill reads its lists
        String s = st.optString("s"), msg = st.optString("msg");
        switch (s) {
            case "blank": {   // 05-Dec-2026: the ERP page stays empty - reload it (3 times)
                if (st.optInt("secs", 0) >= 25) {
                    if (++blankReloads > 3) { if (isRep(jobMode)) stockSave(this, jobMode, null, "✗ The ERP page did not open"); stopJob(jobLabel + ": ✗ The ERP page did not open (empty after 3 reloads) - check the internet / the ERP"); return; }
                    setStatus(jobLabel + ": the ERP page was empty - loading it again (" + blankReloads + ")");
                    if (isRep(jobMode)) stockSave(this, jobMode, null, "the ERP page was empty - loading it again (" + blankReloads + ")");
                    String eu = erpUrl(); if (!eu.isEmpty()) web.loadUrl(eu);
                    break;
                }
                setStatus(jobLabel + ": " + msg);
                if (isRep(jobMode)) stockSave(this, jobMode, null, msg);
                break;
            }
            case "login":
                if (isRep(jobMode)) stockSave(this, jobMode, null, "ERP login…");
                if (System.currentTimeMillis() - lastLoginAt < 8000) { setStatus(jobLabel + ": logging in…"); break; }
                if (++loginTries > 3) { if (isRep(jobMode)) stockSave(this, jobMode, null, "✗ ERP login failed - check the ID / password in the ERP app (⚙)"); stopJob("Login failed - check the ERP ID / password in ⚙."); alert("Login failed", "Check the ERP ID / password (⚙)."); return; }
                lastLoginAt = System.currentTimeMillis();
                setStatus(jobLabel + ": login…");
                web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.login(" + JSONObject.quote(creds.id()) + "," + JSONObject.quote(creds.pw()) + ")", null);
                break;
            case "need-data":
                if (isRep(jobMode)) {      // the From / To dates (asked again after a new ERP login - the page forgot them)
                    web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.stockArgs(" + JSONObject.quote(jobJson) + ")", null);
                    break;
                }
                if (!dataSent) {
                    dataSent = true;
                    setStatus(jobLabel + ": data load…");
                    web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.load(" + JSONObject.quote(jobJson) + ")", null);
                }
                break;
            case "done": {
                keepEvents(this, st.optJSONArray("ev"));
                int ok = st.optInt("ok"), err = st.optInt("err"), saved = st.optInt("saved", -1), total = st.optInt("total", -1);
                stopJob(jobLabel + ": finished - " + (saved >= 0 ? saved + " of " + total + " saved" : ok + " ✓" + (err > 0 ? ", " + err + " ✗" : "")));
                // erpfill's "Finished: X of N" decides (red lines from a first try that worked the 2nd time don't count)
                boolean allDone = saved >= 0 ? saved == total : err == 0;
                // 03-Dec-2026 Check: the differences are shown; Correct only when the user says so
                if ("verify".equals(jobMode)) {
                    int fix = st.optInt("fix");
                    String vh = jobLabel + (fix > 0 ? " - " + fix + " difference(s)" : err == 0 ? " - all right" : " - see the list");
                    RunService.done(this, vh, msg);
                    if (fix > 0) {
                        String fj;
                        try { fj = new JSONObject(jobJson).put("mode", "fix").toString(); } catch (Exception e) { alert(vh, msg); return; }
                        final String fixJson = fj;
                        new AlertDialog.Builder(this).setTitle(vh).setMessage(msg + "\n\nPut these right in the ERP now?")
                                .setPositiveButton("✔ Correct", (x, y) -> { if (!creds.has()) askLogin(() -> startJob("fix", fixJson, "Correct production")); else startJob("fix", fixJson, "Correct production"); })
                                .setNegativeButton("Not now", null).show();
                    } else alert(vh, msg);
                    return;
                }
                String head = jobLabel + (allDone ? " - done" : " - some entries did not go in");
                RunService.done(this, head, msg);
                alert(head, msg);
                return;
            }
            case "stock-done": {
                JSONObject data = st.optJSONObject("data");
                stockDone = true;
                stockSave(this, jobMode, data == null ? null : data.toString(), data == null ? "✗ No result" : "");
                int n = data != null && data.optJSONArray("rows") != null ? data.optJSONArray("rows").length() : 0;
                stopJob(jobLabel + ": done - " + n + " row(s)");
                RunService.done(this, "ERP Stock ready", n + " row(s)");
                try { startActivity(new Intent(this, MoltrixActivity.class).putExtra("open", "erp" + jobMode).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
                return;
            }
            case "error":
                if (isRep(jobMode)) stockSave(this, jobMode, null, "✗ " + msg);
                stopJob(jobLabel + ": ✗ " + msg);
                RunService.done(this, jobLabel + " - stopped", msg);
                alert(jobLabel + " - stopped", msg);
                return;
            default:   // params, nav, manual, loading-filler, loading-data, running, stock
                setStatus(jobLabel + (msg.isEmpty() ? ": " + s + "…" : ": " + msg));
                if (isRep(jobMode)) stockSave(this, jobMode, null, msg.isEmpty() ? s + "…" : msg.replaceFirst("^(ERP Stock|M2M report|ERP Production|RM Consumption|GRN|Store Issue): ", ""));
                if ("running".equals(s)) next = 2500;
        }
        h.postDelayed(tick, next);
    }

    /** 03-Dec-2026: the heats that went into the ERP (from erpfill: {mode, date, heat, vr}) - kept until Moltrix reads them
     *  (MoltrixActivity's bridge erpEvents()), so Kashvi can say which heats are still pending in the ERP. */
    static void keepEvents(Context c, org.json.JSONArray ev) {
        if (ev == null || ev.length() == 0) return;
        try {
            SharedPreferences p = c.getSharedPreferences("erpEvents", MODE_PRIVATE);
            org.json.JSONArray all = new org.json.JSONArray(p.getString("list", "[]"));
            for (int i = 0; i < ev.length(); i++) all.put(ev.get(i));
            org.json.JSONArray keep = new org.json.JSONArray();
            for (int i = Math.max(0, all.length() - 500); i < all.length(); i++) keep.put(all.get(i));
            p.edit().putString("list", keep.toString()).apply();
        } catch (Exception ignored) { }
    }
    static String takeEvents(Context c) {
        SharedPreferences p = c.getSharedPreferences("erpEvents", MODE_PRIVATE);
        String s = p.getString("list", "[]");
        p.edit().remove("list").apply();
        return s;
    }

    // ---------------- ERP login (kept on this phone only) ----------------
    private void askLogin(Runnable after) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        EditText id = new EditText(this);
        id.setHint("ERP User ID");
        id.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        id.setText(creds.id());
        EditText pw = new EditText(this);
        pw.setHint("Password");
        pw.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(id);
        box.addView(pw);
        TextView note = new TextView(this);
        note.setText("Kept only on this phone, encrypted.");
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        box.addView(note);
        new AlertDialog.Builder(this)
                .setTitle("ERP login")
                .setView(box)
                .setPositiveButton("Save", (x, y) -> {
                    String i = id.getText().toString().trim(), p = pw.getText().toString();
                    if (i.isEmpty() || p.isEmpty()) { Toast.makeText(this, "Both the ID and the password are needed", Toast.LENGTH_SHORT).show(); return; }
                    if (!creds.save(i, p)) { alert("Not saved", "The phone's secure storage is not working."); return; }
                    Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show();
                    if (after != null) after.run();
                })
                .setNeutralButton("Delete", (x, y) -> { creds.clear(); Toast.makeText(this, "Login removed", Toast.LENGTH_SHORT).show(); })
                .setNegativeButton("Cancel", null)
                .show();
    }

    // ---------------- helpers ----------------
    /** the newest driver.js from the website (fixes without a new APK); the copy inside the APK if that fails */
    static final String DRIVER_URL = "https://mishrachemist.github.io/android-erp/app/src/main/assets/driver.js";
    private void fetchDriver() {
        new Thread(() -> {
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(DRIVER_URL + "?t=" + System.currentTimeMillis()).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setUseCaches(false);
                if (c.getResponseCode() == 200) {
                    try (InputStream in = c.getInputStream()) {
                        ByteArrayOutputStream o = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192]; int n;
                        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                        String js = o.toString(StandardCharsets.UTF_8.name());
                        if (js.contains("window.MOLTRIX_DRIVER = {")) h.post(() -> { if (!running) driverJs = js; });
                    }
                }
            } catch (Exception ignored) { }
        }).start();
    }

    private String lastNote = "";
    private void setStatus(String t) {
        status.setText(t);
        if (running && !t.equals(lastNote)) { lastNote = t; RunService.update(this, t); }
    }

    /** once: notification permission (Android 13+) and "don't optimise battery" so a long run isn't cut off */
    private void askBackgroundOnce() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName()) && !getPreferences(MODE_PRIVATE).getBoolean("askedBattery", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("askedBattery", true).apply();
            try {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) { }
        }
    }

    /** A WebView that tells the page it is still on screen while an entry runs (screen locked / other app in front). */
    static final class KeepAliveWebView extends WebView {
        boolean keepAlive;
        KeepAliveWebView(Context c) { super(c); }
        @Override
        protected void onWindowVisibilityChanged(int v) { super.onWindowVisibilityChanged(keepAlive ? View.VISIBLE : v); }   // a locked screen sends GONE
    }

    private void alert(String title, String msg) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(title).setMessage(msg).setPositiveButton("OK", null).show();
    }

    private Button barButton(String t, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(t);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(10), 0, dp(10), 0);
        b.setOnClickListener(l);
        return b;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            return o.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) { return ""; }
    }
}
