package com.mishrachemist.moltrixerp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.TypedValue;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * 13-Dec-2026: the app updates itself. The APK workflow puts version.json ({"code": versionCode}) next to MoltrixERP.apk
 * on the release; when it is newer than this app, Moltrix asks "Update now?", downloads the APK and opens Android's installer
 * (the person still taps Install there - Android always asks).
 */
final class AppUpdate {
    static final String BASE = "https://github.com/mishrachemist/mishrachemist.github.io/releases/download/moltrix-erp-apk/";
    private static final long EVERY = 6 * 3600_000L, LATER = 24 * 3600_000L;
    private final Activity a;
    private boolean busy = false, waitSettings = false;

    AppUpdate(Activity a) { this.a = a; }

    private SharedPreferences sp() { return a.getSharedPreferences("moltrix", Activity.MODE_PRIVATE); }

    static long installed(Activity a) {
        try {
            PackageInfo pi = a.getPackageManager().getPackageInfo(a.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    private void toast(String t) { a.runOnUiThread(() -> Toast.makeText(a, t, Toast.LENGTH_LONG).show()); }

    /** manual = the person asked (☰ → App update): also says "up to date" / errors */
    void check(boolean manual) {
        if (busy) return;
        long now = System.currentTimeMillis();
        if (!manual && now - sp().getLong("updAt", 0) < EVERY) return;
        busy = true;
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(BASE + "version.json?t=" + now).openConnection();
                c.setUseCaches(false); c.setConnectTimeout(15000); c.setReadTimeout(15000);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); }
                long code = new JSONObject(b.toString("UTF-8")).getLong("code");
                sp().edit().putLong("updAt", now).apply();
                if (code > installed(a)) {
                    if (!manual && sp().getLong("updLater", 0) == code && now - sp().getLong("updLaterAt", 0) < LATER) return;
                    a.runOnUiThread(() -> ask(code));
                } else if (manual) toast("Moltrix app is up to date");
            } catch (Exception e) {
                if (manual) toast("Could not check for an update: " + e.getMessage());
            } finally { busy = false; }
        }).start();
    }

    private void ask(long code) {
        if (a.isFinishing() || a.isDestroyed()) return;
        new AlertDialog.Builder(a)
            .setTitle("Moltrix update")
            .setMessage("A new version of the Moltrix app is ready. Update now?")
            .setPositiveButton("Update", (d, w) -> download())
            .setNegativeButton("Later", (d, w) -> sp().edit().putLong("updLater", code).putLong("updLaterAt", System.currentTimeMillis()).apply())
            .show();
    }

    /** back from Android's "Install unknown apps" page: carry on if it was allowed */
    void resume() {
        if (!waitSettings) return;
        waitSettings = false;
        if (Build.VERSION.SDK_INT < 26 || a.getPackageManager().canRequestPackageInstalls()) download();
    }

    private void download() {
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            toast("Allow \"Install unknown apps\" for Moltrix, then come back");
            waitSettings = true;
            try { a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName()))); }
            catch (Exception e) { waitSettings = false; toast("Open Settings → Apps → Moltrix → Install unknown apps → Allow"); }
            return;
        }
        TextView tv = new TextView(a);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        int p = (int) (22 * a.getResources().getDisplayMetrics().density);
        tv.setPadding(p, p / 2, p, 0);
        tv.setText("Downloading…");
        AlertDialog dlg = new AlertDialog.Builder(a).setTitle("Moltrix update").setView(tv).setCancelable(false)
            .setNegativeButton("Hide", null).show();
        new Thread(() -> {
            try {
                File dir = new File(a.getCacheDir(), "share"); dir.mkdirs();
                File f = new File(dir, "MoltrixERP-update.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(BASE + "MoltrixERP.apk?t=" + System.currentTimeMillis()).openConnection();
                c.setUseCaches(false); c.setConnectTimeout(20000); c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong(), got = 0; int last = -1;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(f)) {
                    byte[] buf = new byte[65536]; int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n); got += n;
                        int pc = total > 0 ? (int) (got * 100 / total) : -1;
                        if (pc != last) { last = pc; final String t = pc >= 0 ? "Downloading… " + pc + "%" : "Downloading… " + (got / 1048576) + " MB"; a.runOnUiThread(() -> tv.setText(t)); }
                    }
                }
                if (total > 0 && got != total) throw new Exception("download cut off");
                a.runOnUiThread(() -> {
                    try { dlg.dismiss(); } catch (Exception e) {}
                    try {
                        Uri u = FileProvider.getUriForFile(a, a.getPackageName() + ".files", f);
                        a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception e) { toast("Could not open the installer: " + e.getMessage()); }
                });
            } catch (Exception e) {
                a.runOnUiThread(() -> { try { dlg.dismiss(); } catch (Exception x) {} });
                toast("Update download failed: " + e.getMessage());
            }
        }).start();
    }
}
