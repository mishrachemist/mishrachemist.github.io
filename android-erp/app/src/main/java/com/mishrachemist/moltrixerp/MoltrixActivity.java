package com.mishrachemist.moltrixerp;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.database.Cursor;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.fragment.app.FragmentActivity;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Moltrix in this app's own WebView - no Chrome needed. Sign-in, data and notifications belong to this app.
 * The page talks to the app through window.MoltrixApp (files, sharing, fingerprint lock, notifications).
 */
public class MoltrixActivity extends FragmentActivity {
    static final String HOME = "https://mishrachemist.github.io/";
    static final String HOST = "mishrachemist.github.io";
    static final long LOCK_GRACE_MS = 60_000;
    private static final int REQ_FILE = 41, REQ_NOTIF = 42;

    private WebView web;
    private ErpStock erp;          // 04-Dec-2026: ERP Stock runs on an ERP page behind this one
    private FrameLayout cover;                // 13-Dec-2026: the Moltrix logo over the page - while it loads and while locked
    private View sheet;                       // "Unlock Moltrix - Verification failed - Try Again" at the bottom of the cover
    private boolean pageReady = false;        // the page has loaded once (the logo stays till then)
    private AppUpdate upd;                    // 13-Dec-2026: "Moltrix update ready - Update"
    private volatile String shared = null;    // files shared to Moltrix (Share → Moltrix), JSON for the page
    private ValueCallback<Uri[]> fileCb;
    private boolean signIn = false;           // inside a Microsoft sign-in: every page of it stays in the app
    private long stoppedAt = 0;               // elapsedRealtime when the app went to the background
    private boolean unlocked = false, prompting = false;
    private MarketFetch market;               // F&O screen: NSE / Yahoo data fetched on the phone
    private DhanData dhan;                    // F&O Backtest: past prices from Dhan (read-only)

    private volatile String widgetOpen;   // the screen a widget button asked for; the page takes it (takeOpen)
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("moltrix", MODE_PRIVATE); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        applyBars(prefs(this).getString("barTop", "#F6F0E6"), prefs(this).getString("barBottom", "#F6F0E6"));

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        cover = new FrameLayout(this);
        cover.setBackgroundColor(Color.parseColor("#F6F0E6"));
        cover.setClickable(true);
        cover.setOnClickListener(v -> askFingerprint());
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.moltrix_splash);
        logo.setAdjustViewBounds(true);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int lw = Math.min((int) (getResources().getDisplayMetrics().widthPixels * 0.8f), dp(440));
        cover.addView(logo, new FrameLayout.LayoutParams(lw, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        sheet = makeSheet();
        sheet.setVisibility(View.GONE);
        cover.addView(sheet, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        root.addView(cover, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        cover.setVisibility(View.VISIBLE);      // the logo shows till the page has loaded (and the fingerprint is given, lock on)
        setContentView(root);
        erp = new ErpStock(this, root, web, cover);
        upd = new AppUpdate(this);
        takeShare(getIntent());
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (erp != null) erp.warm(); }, 6000);   // the ERP ready behind Moltrix

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);     // Microsoft token renewal (hidden frame) needs its cookies

        web.addJavascriptInterface(new Bridge(), "MoltrixApp");
        market = new MarketFetch(this, root, id -> jsCall("mzMkDone", org.json.JSONObject.quote(id)));
        dhan = new DhanData(this, market::finish);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                return route(r.getUrl());
            }
            @Override
            public void onPageFinished(WebView v, String url) {
                CookieManager.getInstance().flush();
                Uri u = Uri.parse(url);
                if (HOST.equalsIgnoreCase(u.getHost())) signIn = false;
                if (!pageReady) { pageReady = true; maybeHideCover(); }
                if (shared != null) jsCall("mzShareIn", "");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    Intent i = p.createIntent();
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                    if (i.getType() == null || i.getType().isEmpty()) i.setType("*/*");
                    startActivityForResult(Intent.createChooser(i, null), REQ_FILE);
                } catch (Exception e) { fileCb = null; return false; }
                return true;
            }
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                Uri o = req.getOrigin();
                if (o != null && HOST.equalsIgnoreCase(o.getHost())) runOnUiThread(() -> req.grant(req.getResources()));
                else req.deny();
            }
        });
        web.setDownloadListener((url, ua, cd, mime, len) -> {      // a plain https download: the phone's browser / download app
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
        });

        if (b != null) web.restoreState(b);
        widgetOpen = getIntent() != null ? getIntent().getStringExtra("open") : null;   // a home-screen widget button
        if (web.getUrl() == null) web.loadUrl(startUrl(getIntent())); else pageReady = true;
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (!pageReady) { pageReady = true; maybeHideCover(); } }, 25_000);   // a very slow / no network: the page itself (it says what is wrong)
        if (prefs(this).getBoolean("notify", false)) NotifyWorker.schedule(this);
        GreetWorker.schedule(this);      // 🎉 festival greeting cards
        if (!prefs(this).getBoolean("greetAsked", false)) { prefs(this).edit().putBoolean("greetAsked", true).apply(); askNotifyPermission(); }   // asked once
        if (LiveService.on(this)) { LiveService.Alarm.schedule(this); LiveService.ensure(this); }      // 📡 live seconds
        if (GammaAlarm.on(this)) GammaAlarm.schedule(this);   // keep the gamma watch's alarm booked
        DhanToken.opened(this);      // 🔑 the Dhan token renews itself
        if (ScrAlarm.on(this)) ScrAlarm.schedule(this);       // and the background Screener's
        if (lockOn()) cover.post(this::askFingerprint);
        else maybeHideCover();
    }

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    /** the cover goes when the page has loaded and (lock on) the fingerprint was given */
    private void maybeHideCover() {
        if (pageReady && (unlocked || !lockOn())) { sheet.setVisibility(View.GONE); cover.setVisibility(View.GONE); if (upd != null) upd.check(false); }
    }

    /** Share → Moltrix (one or more photos / Excel / PDF): read them here, the page asks what to do with them (window.mzShareIn) */
    private void takeShare(Intent i) {
        if (i == null) return;
        String act = i.getAction();
        if (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act)) return;
        ArrayList<Uri> us = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(act)) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) us.add(u); }
            else { ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) us.addAll(l); }
        } catch (Exception e) {}
        if (us.isEmpty()) { Toast.makeText(this, "Moltrix takes photos, Excel and PDF files", Toast.LENGTH_LONG).show(); return; }
        final String type0 = i.getType();
        new Thread(() -> {
            org.json.JSONArray arr = new org.json.JSONArray();
            long total = 0;
            for (Uri u : us) {
                try {
                    String name = null;
                    try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                        if (c != null && c.moveToFirst()) name = c.getString(0);
                    } catch (Exception e) {}
                    if (name == null) name = u.getLastPathSegment() != null ? u.getLastPathSegment() : "file";
                    String type = getContentResolver().getType(u); if (type == null) type = type0 != null ? type0 : "";
                    ByteArrayOutputStream b = new ByteArrayOutputStream();
                    try (InputStream in = getContentResolver().openInputStream(u)) {
                        byte[] buf = new byte[65536]; int n;
                        while ((n = in.read(buf)) > 0) { b.write(buf, 0, n); if (b.size() > 30 * 1048576) throw new Exception("more than 30 MB"); }
                    }
                    total += b.size(); if (total > 60L * 1048576) break;
                    arr.put(new org.json.JSONObject().put("name", name).put("type", type).put("b64", Base64.encodeToString(b.toByteArray(), Base64.NO_WRAP)));
                } catch (Exception e) {
                    try { arr.put(new org.json.JSONObject().put("name", String.valueOf(u.getLastPathSegment())).put("error", String.valueOf(e.getMessage()))); } catch (Exception x) {}
                }
            }
            shared = arr.toString();
            runOnUiThread(() -> { if (pageReady) jsCall("mzShareIn", ""); });
        }).start();
    }

    /** bottom sheet shown when the fingerprint check failed or was cancelled */
    private View makeSheet() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(24), dp(26), dp(24), dp(30));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.WHITE);
        float r = dp(26);
        bg.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        box.setBackground(bg);
        box.setElevation(dp(12));
        box.setClickable(true);      // a tap on the sheet itself does not ask again; the button does
        TextView t = new TextView(this);
        t.setText("Unlock Moltrix");
        t.setTextColor(Color.parseColor("#1F3864"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER);
        box.addView(t);
        TextView m = new TextView(this);
        m.setText("Verification failed. Please try again");
        m.setTextColor(Color.parseColor("#333333"));
        m.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        m.setGravity(Gravity.CENTER);
        m.setPadding(0, dp(10), 0, dp(18));
        box.addView(m);
        TextView btn = new TextView(this);
        btn.setText("Try Again");
        btn.setTextColor(Color.parseColor("#E8720C"));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(dp(30), dp(12), dp(30), dp(12));
        btn.setClickable(true);
        btn.setOnClickListener(v -> { sheet.setVisibility(View.GONE); askFingerprint(); });
        box.addView(btn);
        return box;
    }

    /** phone's status bar (top) and navigation bar (bottom) in the theme's colours; dark icons on light colours */
    void applyBars(String top, String bottom) {
        try {
            int t = Color.parseColor(top), b = Color.parseColor(bottom);
            getWindow().setStatusBarColor(t);
            getWindow().setNavigationBarColor(b);
            WindowInsetsControllerCompat w = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            w.setAppearanceLightStatusBars(light(t));
            w.setAppearanceLightNavigationBars(light(b));
        } catch (Exception ignored) { }
    }
    static boolean light(int c) { return (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)) > 160; }

    private String startUrl(Intent i) {
        Uri d = i != null ? i.getData() : null;
        if (d != null && "https".equals(d.getScheme()) && HOST.equalsIgnoreCase(d.getHost())) return d.toString();
        return HOME;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String w = i.getStringExtra("open");
        if (w != null) { widgetOpen = w; jsCall("mzWidgetOpen", ""); }
        Uri d = i.getData();
        if (d != null && "https".equals(d.getScheme()) && HOST.equalsIgnoreCase(d.getHost())) web.loadUrl(d.toString());
        takeShare(i);
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }

    /** where a link of the page goes: Moltrix and Microsoft sign-in stay here, ERP / WhatsApp / other sites open outside */
    private boolean route(Uri u) {
        String sc = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        String h = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        if (sc.equals("intent")) {
            try {
                Intent i = Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME);
                if (getPackageName().equals(i.getPackage())) i.setPackage(getPackageName());
                startActivity(i);
            } catch (Exception e) {
                String fb = u.getQueryParameter("browser_fallback_url");
                if (fb != null) open(Uri.parse(fb)); else Toast.makeText(this, "Cannot open this link", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
        if (!sc.equals("http") && !sc.equals("https")) { open(u); return true; }
        if (h.equals(HOST)) { signIn = false; return false; }
        if (isMicrosoftSignIn(h)) { signIn = true; return false; }
        if (signIn && sc.equals("https")) return false;      // the company's own sign-in page during a Microsoft sign-in
        open(u);
        return true;
    }

    static boolean isMicrosoftSignIn(String h) {
        return h.equals("login.microsoftonline.com") || h.endsWith(".microsoftonline.com") || h.equals("login.live.com")
            || h.equals("login.microsoft.com") || h.equals("account.live.com") || h.equals("account.microsoft.com")
            || h.endsWith(".msauth.net") || h.endsWith(".msftauth.net") || h.equals("login.windows.net");
    }

    private void open(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show(); }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE && fileCb != null) {
            Uri[] out = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    out = new Uri[data.getClipData().getItemCount()];
                    for (int k = 0; k < out.length; k++) out[k] = data.getClipData().getItemAt(k).getUri();
                } else if (data.getData() != null) out = new Uri[]{data.getData()};
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (cover.getVisibility() == View.VISIBLE) { moveTaskToBack(true); return; }
        if (erp != null && erp.isShown()) { erp.show(false); return; }
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    // ---------------- fingerprint lock (the phone's own fingerprint / screen lock) ----------------
    boolean lockOn() { return prefs(this).getBoolean("lock", false); }

    @Override
    protected void onStart() {
        super.onStart();
        if (lockOn() && stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt > LOCK_GRACE_MS) {
            unlocked = false;
            sheet.setVisibility(View.GONE);
            cover.setVisibility(View.VISIBLE);
            askFingerprint();
        }
        if (upd != null) { upd.resume(); if (cover.getVisibility() != View.VISIBLE) upd.check(false); }
    }

    @Override
    protected void onDestroy() {
        if (market != null) market.destroy();
        if (dhan != null) dhan.destroy();
        super.onDestroy();
    }

    @Override
    protected void onStop() {
        super.onStop();
        stoppedAt = SystemClock.elapsedRealtime();
        CookieManager.getInstance().flush();
    }

    private int authenticators() {
        return Build.VERSION.SDK_INT >= 30
            ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    }

    private boolean canCheck() {
        return BiometricManager.from(this).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    /** checks the fingerprint; then = what to do after a good check (null = just open the page) */
    private void checkFingerprint(String title, Runnable then, Runnable fail) {
        if (prompting) return;
        if (!canCheck()) { if (fail != null) fail.run(); return; }
        prompting = true;
        BiometricPrompt p = new BiometricPrompt(this, ContextCompat.getMainExecutor(this), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult r) { prompting = false; then.run(); }
            @Override public void onAuthenticationError(int code, @NonNull CharSequence msg) { prompting = false; if (fail != null) fail.run(); }
        });
        BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder().setTitle(title).setAllowedAuthenticators(authenticators());
        p.authenticate(info.build());
    }

    private void askFingerprint() {
        if (!lockOn()) { maybeHideCover(); return; }
        if (unlocked) { maybeHideCover(); return; }
        if (!canCheck()) { unlocked = true; maybeHideCover(); return; }   // no fingerprint / screen lock on the phone any more
        sheet.setVisibility(View.GONE);
        checkFingerprint("Moltrix", () -> { unlocked = true; maybeHideCover(); },
            () -> { if (!unlocked && cover.getVisibility() == View.VISIBLE) sheet.setVisibility(View.VISIBLE); });
    }

    /** ERP Stock finished / stopped: the tile reads the result now */
    void erpStockChanged() { jsCall("mzErpStockChanged", ""); }

    private void jsCall(String fn, String arg) {
        runOnUiThread(() -> web.evaluateJavascript("window." + fn + " && window." + fn + "(" + arg + ")", null));
    }

    // ---------------- files ----------------
    private void saveFile(String name, String mime, byte[] data) throws Exception {
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        if (mime == null || mime.isEmpty() || mime.equals("application/octet-stream")) {
            String ext = MimeTypeMap.getFileExtensionFromUrl(name.replace(' ', '_'));
            String m = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase(Locale.ROOT));
            if (m != null) mime = m;
        }
        Uri uri;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
            cv.put(MediaStore.Downloads.MIME_TYPE, mime);
            cv.put(MediaStore.Downloads.IS_PENDING, 1);
            uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) throw new Exception("Downloads folder not available");
            try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(data); }
            cv.clear(); cv.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(uri, cv, null, null);
        } else {
            File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            File f = new File(dir, name);
            try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
            uri = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
        }
        final Uri fu = uri; final String fm = mime, fn = name;
        runOnUiThread(() -> {
            Toast.makeText(this, "⬇ " + fn, Toast.LENGTH_SHORT).show();
            Intent v = new Intent(Intent.ACTION_VIEW).setDataAndType(fu, fm).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(this, fn.hashCode(), v, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            notifyNow(this, "downloads", "Downloads", fn.hashCode(), fn, "Saved in Downloads - tap to open", pi);
        });
    }

    private void shareFile(String name, String mime, byte[] data, String title) throws Exception {
        File dir = new File(getCacheDir(), "share");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File f = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "_"));
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
        Uri u = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
        Intent s = new Intent(Intent.ACTION_SEND).setType(mime == null || mime.isEmpty() ? "*/*" : mime)
            .putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (title != null && !title.isEmpty()) s.putExtra(Intent.EXTRA_SUBJECT, title);
        runOnUiThread(() -> startActivity(Intent.createChooser(s, title)));
    }

    // ---------------- notifications ----------------
    static void notifyNow(Context c, String channel, String channelName, int id, String title, String body, PendingIntent tap) {
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(channel) == null)
            nm.createNotificationChannel(new NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_HIGH));
        if (tap == null) {
            Intent i = new Intent(c, MoltrixActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            tap = PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        }
        NotificationCompat.Builder nb = new NotificationCompat.Builder(c, channel)
            .setSmallIcon(R.drawable.ic_stat_moltrix).setColor(Color.parseColor("#1F3864"))
            .setContentTitle(title).setContentText(body).setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(tap);
        try { NotificationManagerCompat.from(c).notify(id, nb.build()); } catch (SecurityException ignored) { }
    }

    private void askNotifyPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
    }

    /** window.MoltrixApp - what the Moltrix page may ask this app to do */
    final class Bridge {
        @JavascriptInterface public String version() { return "9"; }
        /** 05-Dec-2026 any read-only ERP report ("stock", "m2mrep"): {status, statusAt, data} */
        @JavascriptInterface public String erpReport(String mode) { return MainActivity.stockRead(getApplicationContext(), MainActivity.isRep(mode) ? mode : "stock"); }
        /** ERP Stock inside Moltrix: "ok" (started), or busy / nourl / nocreds (then the separate ERP screen is used) */
        @JavascriptInterface public String erpStockStart(String json) {
            String c = erp == null ? "noview" : erp.check();
            if ("ok".equals(c)) runOnUiThread(() -> erp.start(json));
            return c;
        }
        @JavascriptInterface public void erpStockStop() { runOnUiThread(() -> { if (erp != null) erp.stop("Stopped"); }); }
        @JavascriptInterface public void erpStockShow(boolean on) { runOnUiThread(() -> { if (erp != null) erp.show(on); }); }
        /** 04-Dec-2026 ERP Stock: {status, statusAt, data:{from, to, cols, rows, …}} - the last result and what the ERP job is doing now */
        @JavascriptInterface public String erpStock() { return MainActivity.stockRead(getApplicationContext(), "stock"); }
        /** heats the Moltrix ERP app put into the ERP since the last call (JSON array of {mode, date, heat, vr}); read once */
        @JavascriptInterface public String erpEvents() { return MainActivity.takeEvents(getApplicationContext()); }
        @JavascriptInterface public void widgetSet(String kind, String json) { Widgets.set(getApplicationContext(), kind, json); }
        @JavascriptInterface public String takeShared() { String x = shared; shared = null; return x == null ? "" : x; }
        @JavascriptInterface public String appVersion() { return String.valueOf(AppUpdate.installed(MoltrixActivity.this)); }
        @JavascriptInterface public void checkUpdate() { runOnUiThread(() -> upd.check(true)); }
        @JavascriptInterface public String takeOpen() { String w = widgetOpen; widgetOpen = null; return w == null ? "" : w; }
        /** expiry-day gamma watch in the background (GammaService); cfg = {syms, base, from, jump, win, minPrem} */
        @JavascriptInterface public boolean gammaWatchOn() { return GammaAlarm.on(MoltrixActivity.this); }
        @JavascriptInterface public String gammaWatchStatus() { return prefs(MoltrixActivity.this).getString("gwStatus", ""); }
        @JavascriptInterface public void gammaWatch(boolean on, String cfg) {
            Context c = MoltrixActivity.this;
            prefs(c).edit().putBoolean("gwOn", on).putString("gwCfg", cfg == null ? "{}" : cfg).apply();
            if (on) {
                runOnUiThread(MoltrixActivity.this::askNotifyPermission);
                GammaAlarm.schedule(c);
                if (GammaService.inWindowNow() && !GammaService.running) runOnUiThread(() -> { try { GammaService.start(c); } catch (Exception ignored) { } });
            } else { GammaAlarm.cancel(c); GammaService.stop(c); prefs(c).edit().putString("gwStatus", "").apply(); }
        }
        /** background Screener (ScrService every 15 min, 09:30-14:45 on weekdays) */
        @JavascriptInterface public boolean scrBgOn() { return ScrAlarm.on(MoltrixActivity.this); }
        @JavascriptInterface public String scrBgStatus() { return prefs(MoltrixActivity.this).getString("scrStatus", ""); }
        @JavascriptInterface public void scrBg(boolean on) {
            Context c = MoltrixActivity.this;
            prefs(c).edit().putBoolean("scrBgOn", on).apply();
            if (on) { runOnUiThread(MoltrixActivity.this::askNotifyPermission); ScrAlarm.schedule(c); }
            else { ScrAlarm.cancel(c); ScrService.stop(c); prefs(c).edit().putString("scrStatus", "").apply(); }
        }
        /** F&O screen: NSE / BSE data through the exchange's own page; Yahoo candles; answer = mkTake(id) after window.mzMkDone(id) */
        @JavascriptInterface public void mkGet(String id, String page, String path) { market.site(id, page, path); }
        @JavascriptInterface public void httpGet(String id, String url) { market.yahoo(id, url); }
        @JavascriptInterface public void webGet(String id, String url) { market.web(id, url); }
        /** F&O Backtest: Dhan Data API, read-only (DhanData); answer like httpGet. The token never comes to the page. */
        @JavascriptInterface public void dhanGet(String id, String what, String body) { dhan.get(id, what, body); }
        @JavascriptInterface public String dhanVer() { return "2"; }
        /** 📡 a share of the chart: its seconds are recorded from now on, also on the next days (the newest 30) */
        @JavascriptInterface public boolean liveEqAdd(int id, String sym) { return LiveService.eqAdd(MoltrixActivity.this, id, sym); }
        @JavascriptInterface public String liveEq(String day, String sym, int from) { return LiveService.eqSecs(MoltrixActivity.this, day, sym, from); }
        @JavascriptInterface public String dhanStatus() { return dhan.status(); }
        @JavascriptInterface public void dhanAsk() { runOnUiThread(() -> { if (!isFinishing()) dhan.ask(MoltrixActivity.this, () -> { jsCall("mzDhanSet", "1"); LiveService.err = ""; LiveService.ensure(MoltrixActivity.this); }); }); }
        /** 📡 live seconds of Nifty and its options (LiveService): the state and the recorded prices, nothing else */
        @JavascriptInterface public String liveInfo(String day) { return LiveService.json(MoltrixActivity.this, day); }
        @JavascriptInterface public String liveSecs(String day, String exp, int k, String y, int from) { return LiveService.secs(MoltrixActivity.this, day, exp, k, y, from); }
        @JavascriptInterface public void liveSet(boolean on) { runOnUiThread(() -> { if (on) askNotifyPermission(); LiveService.set(MoltrixActivity.this, on); }); }
        @JavascriptInterface public String mkTake(String id) { return market.take(id); }
        @JavascriptInterface public void saveFile(String name, String mime, String b64) {
            try { MoltrixActivity.this.saveFile(name, mime, Base64.decode(b64, Base64.DEFAULT)); }
            catch (Exception e) { runOnUiThread(() -> Toast.makeText(MoltrixActivity.this, "Not saved: " + e.getMessage(), Toast.LENGTH_LONG).show()); }
        }
        @JavascriptInterface public void shareFile(String name, String mime, String b64, String title) {
            try { MoltrixActivity.this.shareFile(name, mime, Base64.decode(b64, Base64.DEFAULT), title); }
            catch (Exception e) { runOnUiThread(() -> Toast.makeText(MoltrixActivity.this, "Not shared: " + e.getMessage(), Toast.LENGTH_LONG).show()); }
        }
        @JavascriptInterface public void shareText(String text, String title) {
            Intent s = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(s, title)));
        }
        @JavascriptInterface public boolean lockOn() { return MoltrixActivity.this.lockOn(); }
        @JavascriptInterface public boolean lockPossible() { return canCheck(); }
        /** switch the lock on / off - both only after a good fingerprint; the page hears back through window.mzNativeLock(on) */
        @JavascriptInterface public void setLock(boolean on) {
            runOnUiThread(() -> checkFingerprint(on ? "Switch the lock on" : "Switch the lock off", () -> {
                prefs(MoltrixActivity.this).edit().putBoolean("lock", on).apply();
                unlocked = true;
                jsCall("mzNativeLock", on ? "true" : "false");
            }, () -> jsCall("mzNativeLock", MoltrixActivity.this.lockOn() ? "true" : "false")));
        }
        @JavascriptInterface public boolean notifyOn() { return prefs(MoltrixActivity.this).getBoolean("notify", false) && !prefs(MoltrixActivity.this).getString("nkey", "").isEmpty(); }
        @JavascriptInterface public boolean notifyAllowed() { return NotificationManagerCompat.from(MoltrixActivity.this).areNotificationsEnabled(); }
        /** hourly check of the cloud sync's news (key = AES-256 key in base64, the same one the cloud sync uses) */
        @JavascriptInterface public void setNotify(boolean on, String key) {
            SharedPreferences.Editor e = prefs(MoltrixActivity.this).edit().putBoolean("notify", on);
            if (key != null && !key.isEmpty()) e.putString("nkey", key);
            e.apply();
            if (on) { runOnUiThread(MoltrixActivity.this::askNotifyPermission); NotifyWorker.schedule(MoltrixActivity.this); NotifyWorker.checkNow(MoltrixActivity.this); }
            else NotifyWorker.cancel(MoltrixActivity.this);
            Push.sync(MoltrixActivity.this);      // Firebase: instant "news is ready" (the 15-minute check stays as the spare)
        }
        @JavascriptInterface public String pushStatus() { Push.sync(MoltrixActivity.this); return Push.status(MoltrixActivity.this); }
        @JavascriptInterface public void notify(String title, String body) {
            notifyNow(MoltrixActivity.this, "app", "Moltrix", (int) (System.currentTimeMillis() & 0xffffff), title, body, null);
        }
        @JavascriptInterface public void setBars(String top, String bottom) {
            if (top == null || bottom == null || !top.matches("#[0-9a-fA-F]{6}") || !bottom.matches("#[0-9a-fA-F]{6}")) return;
            prefs(MoltrixActivity.this).edit().putString("barTop", top).putString("barBottom", bottom).apply();
            runOnUiThread(() -> applyBars(top, bottom));
        }
        /** games: landscape (either side) and full screen; false = back to normal */
        @JavascriptInterface public void gameMode(boolean on) {
            runOnUiThread(() -> {
                setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                WindowInsetsControllerCompat w = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                if (on) {
                    w.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    w.hide(WindowInsetsCompat.Type.systemBars());
                } else w.show(WindowInsetsCompat.Type.systemBars());
            });
        }
        @JavascriptInterface public void askNotify() { runOnUiThread(MoltrixActivity.this::askNotifyPermission); }
    }
}
