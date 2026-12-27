package com.mishrachemist.moltrixerp;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

/**
 * One background Screener scan (F&O → Screener → Background scan), started by ScrAlarm every 15 minutes.
 * A hidden WebView opens Moltrix's own scr-bg.html, which runs the SAME screener code as the F&O screen
 * (js/fno.js): it adds every BUY to the signal log (same phone storage as the app) and sends the BUY
 * notification. NSE / Yahoo data come through MarketFetch, exactly as on the F&O screen. Stops when the
 * page reports it is done, or after 8 minutes.
 * 18-Dec-2026 - live watch: when the scan reports ⭐ calls of today still open (watch > 0), the service stays on and
 * calls the page's mzWatch() every minute (entry / T1 / T2 / SL / square-off go to the Telegram bots at once);
 * at the next 15-minute alarm the same page scans again (mzBgRun). Ends when no ⭐ call is open, or at 15:35.
 */
public class ScrService extends Service {
    static final String CH_RUN = "scr_run";
    static final int ID_RUN = 32;
    static final String PAGE = MoltrixActivity.HOME + "scr-bg.html";
    static volatile boolean running = false;
    static final int WATCH_END_MIN = 15 * 60 + 35;
    static final long WATCH_EVERY = 60_000L;
    private boolean watching = false, scanning = false, watchWait = false;
    private final Runnable scanGuard = () -> { scanning = false; if (watching) watchNext(); else finish("did not finish in 8 min"); };

    private final Handler h = new Handler(Looper.getMainLooper());
    private WebView wv;
    private MarketFetch market;
    private DhanData dhan;      // Nifty candles for the call strategy
    private PowerManager.WakeLock wl;

    static void start(Context c) {
        Intent i = new Intent(c, ScrService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }
    static void stop(Context c) { c.stopService(new Intent(c, ScrService.class)); }

    private Notification ongoing() { return ongoing("🔎 Screener", "Scanning F&O stocks…"); }
    private Notification ongoing(String title, String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH_RUN, "Screener scanning", NotificationManager.IMPORTANCE_LOW));
        return new NotificationCompat.Builder(this, CH_RUN).setSmallIcon(R.drawable.ic_stat_moltrix).setColor(Color.parseColor("#1F3864"))
            .setContentTitle(title).setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW).build();
    }
    private void show(String title, String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(ID_RUN, ongoing(title, text));
    }
    private static int nowMin() { java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Kolkata")); return c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE); }
    private void keepAwake() { if (wl != null) wl.acquire(10 * 60 * 1000L); }
    /** next watch check in a minute (a check that gets no answer in 3 minutes does not stop the watch) */
    private void watchNext() {
        h.removeCallbacks(watchTick); h.removeCallbacks(watchLost);
        if (nowMin() >= WATCH_END_MIN) { finish("live watch ended (market close)"); return; }
        h.postDelayed(watchTick, WATCH_EVERY);
    }
    private final Runnable watchLost = () -> { watchWait = false; watchNext(); };
    private final Runnable watchTick = () -> {
        if (!watching || wv == null) return;
        if (scanning) { watchNext(); return; }
        keepAwake();
        watchWait = true;
        wv.evaluateJavascript("window.mzWatch&&window.mzWatch()", null);
        h.postDelayed(watchLost, 3 * 60_000L);
    };

    private void status(String s) {
        MoltrixActivity.prefs(this).edit().putString("scrStatus", GammaService.hm(System.currentTimeMillis()) + " · " + s).apply();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = ongoing();
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID_RUN, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID_RUN, n);
        if (running) {   // 18-Dec-2026: the next 15-minute slot while the live watch is on: scan again in the same page
            if (watching && !scanning && wv != null) {
                scanning = true; keepAwake(); show("🔎 Screener", "Scanning F&O stocks… (live watch on)");
                h.removeCallbacks(scanGuard); h.postDelayed(scanGuard, 8 * 60_000L);
                wv.evaluateJavascript("window.mzBgRun&&window.mzBgRun()", null);
            }
            return START_NOT_STICKY;
        }
        running = true;
        LiveService.ensure(this);      // 📡 should be running by now: start it again if Android ended it
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Moltrix:scr");
        wl.setReferenceCounted(false);
        wl.acquire(9 * 60 * 1000L);
        Context app = getApplicationContext();
        market = new MarketFetch(app, null, id -> h.post(() -> {
            if (wv != null) wv.evaluateJavascript("window.mzMkDone&&window.mzMkDone(" + JSONObject.quote(id) + ")", null);
        }));
        dhan = new DhanData(app, market::finish);
        wv = new WebView(app);
        WebSettings st = wv.getSettings();
        st.setJavaScriptEnabled(true); st.setDomStorageEnabled(true); st.setBlockNetworkImage(true);
        st.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        wv.addJavascriptInterface(new Bridge(), "MoltrixApp");
        wv.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                return !("https".equals(r.getUrl().getScheme()) && MoltrixActivity.HOST.equals(r.getUrl().getHost()));
            }
        });
        status("scanning…");
        scanning = true;
        wv.loadUrl(PAGE + "?t=" + System.currentTimeMillis());
        h.postDelayed(scanGuard, 8 * 60_000L);
        return START_NOT_STICKY;
    }

    /** window.MoltrixApp of scr-bg.html: only what the screener needs */
    final class Bridge {
        @JavascriptInterface public String version() { return "5"; }
        @JavascriptInterface public void mkGet(String id, String page, String path) { market.site(id, page, path); }
        @JavascriptInterface public void httpGet(String id, String url) { market.yahoo(id, url); }
        /** 18-Dec-2026: plain https download (NSE's F&O lot-size file for the day-end summary) */
        @JavascriptInterface public void webGet(String id, String url) { market.web(id, url); }
        /** 📡 live seconds of Nifty and its options (LiveService): the state and the recorded prices, nothing else */
        @JavascriptInterface public String liveInfo(String day) { return LiveService.json(ScrService.this, day); }
        @JavascriptInterface public String liveSecs(String day, String exp, int k, String y, int from) { return LiveService.secs(ScrService.this, day, exp, k, y, from); }
        /** 27-Dec-2026: Nifty's 15-minute candles of today from Dhan (read-only); nothing else can be asked from here, and the token never comes to the page */
        @JavascriptInterface public void dhanGet(String id, String what, String body) { if ("intraday".equals(what)) dhan.get(id, what, body); else market.finish(id, 0, "not allowed"); }
        @JavascriptInterface public String mkTake(String id) { return market.take(id); }
        @JavascriptInterface public void notify(String title, String body) {
            MoltrixActivity.notifyNow(ScrService.this, "app", "Moltrix", (int) (System.currentTimeMillis() & 0xffffff), title, body, null);
        }
        /** one live-watch check is over: r = {left, moved, at, err} */
        @JavascriptInterface public void watchDone(String r) {
            int left; String at, err;
            try { JSONObject j = new JSONObject(r == null ? "{}" : r); left = j.optInt("left", 0); at = j.optString("at", ""); err = j.optString("err", ""); }
            catch (Exception e) { left = 1; at = ""; err = "bad answer"; }
            final int fl = left; final String fat = at, ferr = err;
            h.post(() -> {
                watchWait = false; h.removeCallbacks(watchLost);
                if (!watching) return;
                if (fl <= 0) { finish("live watch: no ⭐ call open"); return; }
                show("👁 Live watch", fl + " ⭐ call(s) open" + (fat.isEmpty() ? "" : " · checked " + fat) + (ferr.isEmpty() ? "" : " · ⚠️ " + ferr));
                watchNext();
            });
        }
        /** the scan is over: r = {checked, buy, skip, err, watch} */
        @JavascriptInterface public void scrDone(String r) {
            String s; int watch = 0;
            try {
                JSONObject j = new JSONObject(r == null ? "{}" : r);
                watch = j.optInt("watch", 0);
                if (!j.optString("err", "").isEmpty()) s = "⚠️ " + j.optString("err");
                else if (!j.optString("skip", "").isEmpty()) s = j.optString("skip");
                else s = j.optInt("checked", 0) + " checked · " + j.optInt("buy", 0) + " BUY";
            } catch (Exception e) { s = "done"; }
            final String fs = s; final int fw = watch;
            h.post(() -> {
                scanning = false; h.removeCallbacks(scanGuard);
                if (fw > 0 && nowMin() < WATCH_END_MIN) {   // ⭐ calls open: stay on and watch them every minute
                    watching = true; status(fs + " · live watch: " + fw + " ⭐");
                    show("👁 Live watch", fw + " ⭐ call(s) open");
                    keepAwake(); watchNext();
                } else finish(fs);
            });
        }
    }

    private void finish(String why) {
        if (!running) return;
        running = false; watching = false; scanning = false;
        status(why);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        h.removeCallbacksAndMessages(null);
        if (wv != null) { wv.destroy(); wv = null; }
        if (dhan != null) { dhan.destroy(); dhan = null; }
        if (market != null) { market.destroy(); market = null; }
        if (wl != null && wl.isHeld()) wl.release();
        stopForeground(true);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
