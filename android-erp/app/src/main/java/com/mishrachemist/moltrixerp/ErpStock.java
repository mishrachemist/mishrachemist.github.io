package com.mishrachemist.moltrixerp;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * 04-Dec-2026 ERP Stock inside Moltrix: the ERP page in a WebView that sits BEHIND the Moltrix page (same screen, so
 * it keeps working - a separate ERP screen sent to the back stopped moving). It logs in with the ID / password kept
 * on this phone (Creds), and assets/driver.js (fresh from the website) opens Stock Sheet Engine (Matrix), sets Custom
 * Date From - To, presses Show and reads the ERP's reply. Nothing is saved in the ERP.
 * Progress and the result go where Moltrix reads them (MainActivity.stockSave → bridge erpStock()).
 * "Show" brings the ERP page to the front (with a bar: what it is doing, Hide, Stop) to see where it is stuck.
 */
final class ErpStock {
    private final MoltrixActivity act;
    private final FrameLayout root;
    private final View moltrixWeb, cover;
    private final Handler h = new Handler(Looper.getMainLooper());
    // 14-Dec-2026: the ERP says "Duplicate tab not allowed" when two ERP pages are open at once (this hidden one and the
    // ERP screen's). Only one at a time: the ERP screen parks this page (about:blank) while it is open / running.
    static java.lang.ref.WeakReference<ErpStock> CURRENT = new java.lang.ref.WeakReference<>(null);
    private LinearLayout box;
    private MainActivity.KeepAliveWebView web;
    private TextView bar;
    private String driverJs, json, mode = "stock";
    private boolean running, shown;
    private int loginTries, blankReloads, progress, pageErrors;
    private long pageStartAt, pageDoneAt;
    private String lastPageError = "";
    private boolean warming;   // 05-Dec-2026: the ERP is opened (and logged in) ahead, when Moltrix opens - Fetch is then quick
    private long lastLoginAt, startAt;

    ErpStock(MoltrixActivity a, FrameLayout root, View moltrixWeb, View cover) {
        CURRENT = new java.lang.ref.WeakReference<>(this);
        this.act = a; this.root = root; this.moltrixWeb = moltrixWeb; this.cover = cover;
    }

    private String erpUrl() { return act.getSharedPreferences("erp", android.content.Context.MODE_PRIVATE).getString("erpUrl", ""); }
    private boolean onErp(String u) {
        try { Uri e = Uri.parse(erpUrl()); String host = e.getScheme() + "://" + e.getHost(); return u != null && u.startsWith(host); } catch (Exception x) { return false; }
    }

    /** "ok", or why it can't run here (then Moltrix uses the separate ERP screen, which can ask for the login / address). */
    String check() {
        if (running) return "busy";
        if (erpUrl().isEmpty()) return "nourl";
        if (!new Creds(act).has()) return "nocreds";
        return "ok";
    }

    /** the ERP screen opened: close this hidden ERP page unless it is in the middle of a job */
    static void parkAll() { ErpStock e = CURRENT.get(); if (e != null) e.park(); }
    void park() {
        if (running) return;
        warming = false; h.removeCallbacks(warmTick);
        if (web != null && onErp(web.getUrl())) web.loadUrl("about:blank");
    }

    boolean isShown() { return shown; }
    boolean isRunning() { return running; }

    private int dp(int v) { return Math.round(v * act.getResources().getDisplayMetrics().density); }

    private void ensureView() {
        if (box != null) return;
        box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.WHITE);
        LinearLayout top = new LinearLayout(act);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setBackgroundColor(0xFF0B2545);
        top.setPadding(dp(10), dp(6), dp(6), dp(6));
        bar = new TextView(act);
        bar.setTextColor(Color.WHITE);
        bar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        bar.setMaxLines(3);
        bar.setText("ERP Stock");
        top.addView(bar, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        top.addView(button("■", v -> stop("Stopped")));
        top.addView(button("Hide", v -> show(false)));
        box.addView(top);

        web = new MainActivity.KeepAliveWebView(act);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        box.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString().replace("; wv", "").replaceAll(" Version/\\d+(\\.\\d+)*", ""));   // same as the ERP screen
        try {
            if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST))
                androidx.webkit.WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, java.util.Collections.emptySet());
        } catch (Throwable ignored) { }
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) { progress = p; }
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {   // the ERP page's own errors - shown while it stays empty
                if (m.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR) { pageErrors++; lastPageError = m.message(); }
                return false;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) { pageStartAt = System.currentTimeMillis(); pageDoneAt = 0; pageErrors = 0; lastPageError = ""; }
            @Override public void onPageFinished(WebView v, String url) { pageDoneAt = System.currentTimeMillis(); }
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return ErpCache.get(act, r, erpUrl());      // the ERP's program files from the phone after the first time
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String sc = r.getUrl().getScheme();
                return !("http".equals(sc) || "https".equals(sc));   // only web pages inside
            }
        });
        // behind the Moltrix page (index 0): on the screen, so the ERP page runs at full speed, but not seen
        root.addView(box, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private Button button(String t, View.OnClickListener l) {
        Button b = new Button(act);
        b.setText(t);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(10), 0, dp(10), 0);
        b.setOnClickListener(l);
        return b;
    }

    void show(boolean on) {
        if (box == null) return;
        shown = on;
        if (on) box.bringToFront();
        else { moltrixWeb.bringToFront(); cover.bringToFront(); }
        root.requestLayout();
        root.invalidate();
    }

    /** what the ERP page itself is doing (for the "waiting" line): still loading / loaded N s ago / its errors */
    private String pageDiag() {
        long now = System.currentTimeMillis();
        String d = pageDoneAt == 0 ? " · page loading " + progress + "% (" + (pageStartAt > 0 ? (now - pageStartAt) / 1000 : 0) + " s)"
                : " · page loaded " + (now - pageDoneAt) / 1000 + " s ago";
        // the ERP page's own errors matter only while it is still loading (a loaded ERP page always has a few harmless ones)
        if (pageErrors > 0 && pageDoneAt == 0) d += " · " + pageErrors + " page error(s): " + (lastPageError.length() > 70 ? lastPageError.substring(0, 70) + "…" : lastPageError);
        return d;
    }

    /** Moltrix just opened: load the ERP (and log in) behind it, so a Fetch later does not wait for the ERP page */
    void warm() {
        if (running || warming || !"ok".equals(check()) || MainActivity.isOpen()) return;   // the ERP screen has its own ERP page
        ensureView();
        warming = true; loginTries = 0; lastLoginAt = 0; startAt = System.currentTimeMillis();
        loadDriver(() -> {
            if (!warming || running) return;
            if (!onErp(web.getUrl())) web.loadUrl(erpUrl());
            h.postDelayed(warmTick, 2000);
        });
    }
    private final Runnable warmTick = new Runnable() {
        @Override public void run() {
            if (!warming || running) return;
            if (System.currentTimeMillis() - startAt > 4 * 60000) { warming = false; return; }
            web.evaluateJavascript(driverJs + "\n;JSON.stringify(window.MOLTRIX_DRIVER.tick(\"warm\"))", v -> {
                if (!warming || running) return;
                JSONObject st = null;
                try { Object o = new JSONTokener(v).nextValue(); if (o instanceof String) st = new JSONObject((String) o); } catch (Exception ignored) { }
                String s = st == null ? "blank" : st.optString("s");
                if ("login".equals(s)) {
                    if (System.currentTimeMillis() - lastLoginAt > 8000 && ++loginTries <= 2) {
                        lastLoginAt = System.currentTimeMillis();
                        Creds c = new Creds(act);
                        web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.login(" + JSONObject.quote(c.id()) + "," + JSONObject.quote(c.pw()) + ")", null);
                    }
                } else if (!"blank".equals(s) && !"params".equals(s)) { warming = false; return; }   // logged in and ready - nothing more
                h.postDelayed(warmTick, 1500);
            });
        }
    };

    void start(String j) {
        if (!"ok".equals(check())) return;
        MainActivity.parkIfIdle();    // the ERP screen's page (if open and idle) closes, so this is the only ERP page
        warming = false; h.removeCallbacks(warmTick);
        ensureView();
        json = j; running = true; blankReloads = 0;
        try { String m = new JSONObject(j).optString("mode", "stock"); mode = MainActivity.isRep(m) ? m : "stock"; } catch (Exception e) { mode = "stock"; } loginTries = 0; lastLoginAt = 0; startAt = System.currentTimeMillis();
        web.keepAlive = true;
        act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        status("Starting…");
        loadDriver(() -> {
            if (!running) return;
            web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER && window.MOLTRIX_DRIVER.reset();", null);
            if (!onErp(web.getUrl())) web.loadUrl(erpUrl());
            h.removeCallbacks(tick);
            h.postDelayed(tick, 1500);
        });
    }

    void stop(String why) {
        if (!running) return;
        running = false;
        h.removeCallbacks(tick);
        if (web != null) web.keepAlive = false;
        act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        status("✗ " + why);
        act.erpStockChanged();
    }

    private void status(String s) {
        MainActivity.stockSave(act, mode, null, s);
        if (bar != null) bar.setText(MainActivity.repLabel(mode) + ": " + s);
    }

    /** driver.js fresh from the website (the same file the ERP screen uses), else the copy inside the app */
    private void loadDriver(Runnable then) {
        new Thread(() -> {
            String js = null;
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(MainActivity.DRIVER_URL + "?t=" + System.currentTimeMillis()).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setUseCaches(false);
                if (c.getResponseCode() == 200) try (InputStream in = c.getInputStream()) { js = read(in); }
            } catch (Exception ignored) { }
            if (js == null || !js.contains("window.MOLTRIX_DRIVER = {")) {
                try (InputStream in = act.getAssets().open("driver.js")) { js = read(in); } catch (Exception e) { js = ""; }
            }
            final String f = js;
            h.post(() -> { driverJs = f; then.run(); });
        }).start();
    }

    private static String read(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
        return o.toString(StandardCharsets.UTF_8.name());
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            if (System.currentTimeMillis() - startAt > 8 * 60000) { stop("Took more than 8 minutes - press 👁 ERP to see where it stopped"); return; }
            web.evaluateJavascript(driverJs + "\n;JSON.stringify(window.MOLTRIX_DRIVER.tick(" + JSONObject.quote(mode) + "))", ErpStock.this::onTick);
        }
    };

    private void onTick(String val) {
        if (!running) return;
        JSONObject st = null;
        try { Object o = new JSONTokener(val).nextValue(); if (o instanceof String) st = new JSONObject((String) o); } catch (Exception ignored) { }
        if (st == null) { status("opening the ERP…"); h.postDelayed(tick, 1500); return; }
        String s = st.optString("s"), msg = st.optString("msg");
        switch (s) {
            case "blank": {   // 05-Dec-2026: the ERP page stays empty - reload it (3 times), then give up with the reason
                int secs = st.optInt("secs", 0);
                if (secs >= 25) {
                    if (++blankReloads > 3) { stop("The ERP page did not open (empty after 3 reloads) - check the phone's internet / the ERP"); return; }
                    status("the ERP page was empty - loading it again (" + blankReloads + ")");
                    web.loadUrl(erpUrl());
                    h.postDelayed(tick, 3000);
                    return;
                }
                status(msg + pageDiag());
                break;
            }
            case "login": {
                if (System.currentTimeMillis() - lastLoginAt < 8000) { status("ERP login…"); break; }
                if (++loginTries > 3) { stop("ERP login failed - check the ID / password in the ERP app (⚙)"); return; }
                lastLoginAt = System.currentTimeMillis();
                status("ERP login…");
                Creds c = new Creds(act);
                web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.login(" + JSONObject.quote(c.id()) + "," + JSONObject.quote(c.pw()) + ")", null);
                break;
            }
            case "need-data":
                web.evaluateJavascript(driverJs + "\n;window.MOLTRIX_DRIVER.stockArgs(" + JSONObject.quote(json) + ")", null);
                break;
            case "stock-done": {
                JSONObject data = st.optJSONObject("data");
                running = false;
                h.removeCallbacks(tick);
                web.keepAlive = false;
                act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                MainActivity.stockSave(act, mode, data == null ? null : data.toString(), data == null ? "✗ No result" : "");
                if (bar != null) bar.setText(MainActivity.repLabel(mode) + ": done");
                if (shown) show(false);
                act.erpStockChanged();
                return;
            }
            case "error":
                stop(msg.isEmpty() ? "stopped" : msg);
                return;
            default:   // nav, params, manual, stock
                status(msg.isEmpty() ? s + "…" : msg.replaceFirst("^(ERP Stock|M2M report|ERP Production|RM Consumption|GRN|Store Issue): ", ""));
        }
        h.postDelayed(tick, 1500);
    }
}
