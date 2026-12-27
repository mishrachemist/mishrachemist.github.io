package com.mishrachemist.moltrixerp;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;

/**
 * 27-Dec-2026 (user): the Dhan token renews itself every day (DhanRenew: 06:00 and 16:00, 15:36 and 21:00 as a reserve; also at the weekend). It is read from and written to
 * the app's encrypted store only (Creds), is never logged or given to the page, and goes to api.dhan.co alone. When it cannot be renewed any more, a notification asks for one.
 */
public class DhanToken extends BroadcastReceiver {
    private static final String STORE = "dhan_token", ERR = "dhTokErr", OK = "dhTokOk", TRY = "dhTokTry", TOLD = "dhTokTold";

    private static PendingIntent pi(Context c) { return PendingIntent.getBroadcast(c, 83, new Intent(c, DhanToken.class).setAction("com.mishrachemist.moltrixerp.DHTOKEN"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static int nowMin() { Calendar k = Calendar.getInstance(GammaService.IST); return k.get(Calendar.HOUR_OF_DAY) * 60 + k.get(Calendar.MINUTE); }
    private static long now() { return System.currentTimeMillis() / 1000; }

    static void schedule(Context c) { at(c, DhanRenew.toNext(nowMin()) * 60_000L); }
    private static void at(Context c, long ms) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (am == null) return; if (new Creds(c, STORE).pw().isEmpty()) { am.cancel(pi(c)); return; }
        long t = System.currentTimeMillis() + ms; if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi(c)); else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi(c));
    }
    /** a token was typed in or removed */
    static void changed(Context c) { MoltrixActivity.prefs(c).edit().remove(ERR).remove(OK).remove(TRY).remove(TOLD).apply(); schedule(c); }
    /** when Moltrix is opened: books the alarm again, and renews when the last times did not work */
    static void opened(Context c) { Context a = c.getApplicationContext(); schedule(a); new Thread(() -> work(a)).start(); }
    static void state(Context c, JSONObject j) throws org.json.JSONException { SharedPreferences p = MoltrixActivity.prefs(c); j.put("rn", p.getLong(OK, 0)).put("re", p.getString(ERR, "")); }

    @Override public void onReceive(Context c, Intent i) {
        final Context a = c.getApplicationContext(); schedule(a); final PendingResult r = goAsync();
        new Thread(() -> { try { work(a); } finally { r.finish(); } }).start();
    }

    private static synchronized void work(Context c) {
        try {
            Creds s = new Creds(c, STORE); String old = s.pw(); if (old.isEmpty()) return; SharedPreferences p = MoltrixActivity.prefs(c); long exp = DhanRenew.exp(old), left = exp - now(); if (exp == 0) return;
            if (left <= 30) { tell(c, exp, "It has expired. F&O → Log → 🤖 Paper robot → 🔑 Token"); return; }
            if (!DhanRenew.due(left, nowMin())) return;
            DhanRenew.Out o = DhanRenew.renew(old, DhanRenew.claims(old).optString("dhanClientId", ""), now(), DhanToken::ask);
            if (o.ok) {
                if (!s.replace(old, o.token)) { p.edit().putString(ERR, "could not be saved").apply(); tell(c, exp, "The new one could not be saved. Please enter one: 🔑 Token"); return; }
                p.edit().putLong(OK, System.currentTimeMillis()).remove(ERR).remove(TRY).remove(TOLD).apply(); return;
            }
            int n = p.getInt(TRY, 0) + 1; p.edit().putString(ERR, o.err).putInt(TRY, o.dead ? 0 : n).apply();
            if (o.dead) tell(c, exp, "Dhan did not renew it (" + o.err + "). Please enter a new one: 🔑 Token");
            else { at(c, DhanRenew.again(n, nowMin()) * 60_000L); if (n >= 6 && left < 11 * 3600) tell(c, exp, "Not renewed yet (" + o.err + "). It ends in " + left / 3600 + " h, it goes on trying. Is the internet on?"); }
        } catch (Exception e) { MoltrixActivity.prefs(c).edit().putString(ERR, "error").apply(); }
    }
    /** once for every token */
    private static void tell(Context c, long exp, String x) {
        SharedPreferences p = MoltrixActivity.prefs(c); if (p.getLong(TOLD, 0) == exp) return; p.edit().putLong(TOLD, exp).apply();
        MoltrixActivity.notifyNow(c, "app", "Moltrix", 84, "🔑 Dhan token needed", x, null);
    }
    private static Object[] ask(String token, String client) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL("https://api.dhan.co/v2/RenewToken").openConnection();
        try {
            h.setConnectTimeout(12_000); h.setReadTimeout(25_000); h.setInstanceFollowRedirects(false); h.setUseCaches(false); h.setRequestProperty("Accept", "application/json"); h.setRequestProperty("access-token", token); if (!client.isEmpty()) h.setRequestProperty("dhanClientId", client);
            int code = h.getResponseCode(); try (InputStream in = code >= 400 ? h.getErrorStream() : h.getInputStream()) { return new Object[]{code, in == null ? "" : new String(LiveFeed.all(in), StandardCharsets.UTF_8)}; }
        } finally { h.disconnect(); }
    }
}
