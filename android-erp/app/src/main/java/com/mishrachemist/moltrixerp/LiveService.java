package com.mishrachemist.moltrixerp;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.List;

/**
 * 26-Dec-2026 (user): 📡 Live seconds - keeps LiveFeed (Nifty and its options from Dhan, read-only) running from 09:08 to 15:31 on weekdays, for the paper
 * robot of the F&O Log. The Dhan token stays in the app's encrypted store (Creds); it goes only to api-feed.dhan.co and, for the client number, to api.dhan.co/v2/profile.
 * The page can only read prices and the state (json, secs). Days are kept as zips in files/live (KEEP of them).
 */
public class LiveService extends Service {
    static final String CH = "live_sec"; static final int ID = 36, START_MIN = 9 * 60 + 8, END_MIN = 15 * 60 + 31, KEEP = 130; static final long MIN_FREE = 700L << 20;
    static volatile boolean running = false; static volatile LiveFeed feed; static volatile String state = "", err = "";
    private final Handler h = new Handler(Looper.getMainLooper()); private PowerManager.WakeLock wl; private volatile boolean over = false; private Thread work;

    static File root(Context c) { return new File(c.getFilesDir(), "live"); }
    static boolean on(Context c) { return MoltrixActivity.prefs(c).getBoolean("liveOn", false); }
    static int nowMin() { Calendar c = Calendar.getInstance(GammaService.IST); return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE); }
    static boolean inWindow() { int d = Calendar.getInstance(GammaService.IST).get(Calendar.DAY_OF_WEEK), m = nowMin(); return d != Calendar.SATURDAY && d != Calendar.SUNDAY && m >= START_MIN && m < END_MIN; }
    /** the token's own fields (never the token itself): {exp, dhanClientId} */
    private static JSONObject claims(String t) { try { String[] p = t.split("\\."); return new JSONObject(new String(Base64.decode(p[1], Base64.URL_SAFE), StandardCharsets.UTF_8)); } catch (Exception e) { return new JSONObject(); } }
    static boolean tokenOk(Context c) { String t = new Creds(c, "dhan_token").pw(); if (t.isEmpty()) return false; long e = claims(t).optLong("exp", 0); return e == 0 || e > System.currentTimeMillis() / 1000 + 60; }

    /** starts it when it should be running now; quiet when there is no (valid) token */
    static void ensure(Context c) {
        if (running || !on(c) || !inWindow() || !tokenOk(c)) return; Intent i = new Intent(c, LiveService.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); } catch (Exception e) { err = "Android did not allow the start - open Moltrix once"; }
    }
    static void set(Context c, boolean on) { MoltrixActivity.prefs(c).edit().putBoolean("liveOn", on).apply(); err = ""; if (on) { Alarm.schedule(c); ensure(c); } else { Alarm.cancel(c); c.stopService(new Intent(c, LiveService.class)); } }

    static String json(Context c, String day) {
        try { JSONObject j = new JSONObject(); String today = LiveFeed.dayOf(System.currentTimeMillis()), d = day == null || day.isEmpty() ? today : day; if (!d.matches("\\d{4}-\\d\\d-\\d\\d")) return "{}"; LiveFeed f = feed; boolean mine = f != null && f.day.equals(d);
            j.put("on", on(c)).put("run", running).put("state", running ? state : "").put("err", err).put("day", d).put("alive", mine ? f.aliveText() : LiveFeed.aliveOld(root(c), d)).put("tok", tokenOk(c));
            if (mine) j.put("n", f.count(false)).put("full", f.count(true)).put("mb", Math.round(f.bytes / 104857.6) / 10.0).put("spot", f.spot5 / 20.0).put("at", f.lastData).put("exps", String.join(",", f.exps));
            String[] L = root(c).list(); int z = 0; long kb = 0; if (L != null) for (String n : L) if (n.endsWith(".zip")) { z++; kb += new File(root(c), n).length() / 1024; } j.put("days", z).put("kb", kb); return j.toString(); } catch (Exception e) { return "{}"; }
    }
    static String secs(Context c, String day, String exp, int k, String y, int from) {
        if (day == null || exp == null || y == null || !day.matches("\\d{4}-\\d\\d-\\d\\d") || !(k == 0 || exp.matches("\\d{4}-\\d\\d-\\d\\d") && y.matches("CE|PE"))) return "";
        LiveFeed f = feed; return f != null && f.day.equals(day) ? f.read(exp, k, y, from) : LiveFeed.readOld(root(c), day, exp, k, y, from);
    }

    // ---------- shares whose chart was opened (27-Dec-2026, user): "id:SYMBOL,…", the newest first ----------
    static final int EQ_MAX = 30;
    static java.util.List<String> eqList(Context c) { java.util.List<String> o = new java.util.ArrayList<>(); for (String x : MoltrixActivity.prefs(c).getString("liveEq", "").split(",")) if (x.matches("\\d{1,9}:[A-Z0-9&-]{1,30}")) o.add(x); return o; }
    static boolean eqAdd(Context c, int id, String sym) {
        String x = id + ":" + sym; if (id <= 0 || sym == null || !x.matches("\\d{1,9}:[A-Z0-9&-]{1,30}")) return false; java.util.List<String> L = eqList(c); L.removeIf(y -> y.endsWith(":" + sym)); L.add(0, x); while (L.size() > EQ_MAX) L.remove(L.size() - 1);
        MoltrixActivity.prefs(c).edit().putString("liveEq", String.join(",", L)).apply(); LiveFeed f = feed; if (f == null || !running) return false; f.share(id, sym); return true;
    }
    static String eqSecs(Context c, String day, String sym, int from) {
        if (day == null || sym == null || !day.matches("\\d{4}-\\d\\d-\\d\\d") || !sym.matches("[A-Z0-9&-]{1,30}")) return "";
        LiveFeed f = feed; return f != null && f.day.equals(day) ? f.readName("EQ_" + sym, from) : LiveFeed.readOldName(root(c), day, "EQ_" + sym, from);
    }

    private Notification note(String t) {
        NotificationManager nm = getSystemService(NotificationManager.class); if (nm != null && Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH, "Live seconds", NotificationManager.IMPORTANCE_LOW));
        return new NotificationCompat.Builder(this, CH).setSmallIcon(R.drawable.ic_stat_moltrix).setColor(Color.parseColor("#1F3864")).setContentTitle("📡 Live seconds · Nifty").setContentText(t).setOngoing(true).setOnlyAlertOnce(true).setPriority(NotificationCompat.PRIORITY_LOW).build();
    }
    private final Runnable tick = new Runnable() { @Override public void run() {
        if (over) return; if (!inWindow()) { stopSelf(); return; } if (wl != null) wl.acquire(10 * 60_000L); LiveFeed f = feed; NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(ID, note(f == null || f.lastData == 0 ? state : state + " · " + String.format(java.util.Locale.US, "%.2f", f.spot5 / 20.0) + " · " + f.count(false) + " options")); h.postDelayed(this, 60_000L); } };

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = note("Starting…"); if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); else startForeground(ID, n);
        if (running) return START_NOT_STICKY; if (!on(this) || !inWindow() || !tokenOk(this)) { stopSelf(); return START_NOT_STICKY; }
        running = true; over = false; err = ""; state = "Starting…"; PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE); wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Moltrix:live"); wl.setReferenceCounted(false); wl.acquire(10 * 60_000L);
        h.post(tick); work = new Thread(this::work, "live-seconds"); work.start(); return START_NOT_STICKY;
    }

    private void work() {
        final android.content.Context app = getApplicationContext(); File root = root(app); LiveFeed f = null; Thread saver = null;
        try {
            if (!root.exists() && !root.mkdirs()) throw new Exception("no room on the phone"); String day = LiveFeed.dayOf(System.currentTimeMillis()); tidy(root, day); if (root.getUsableSpace() < MIN_FREE) throw new Exception("Less than 700 MB free on the phone");
            String token = new Creds(app, "dhan_token").pw(), client = claims(token).optString("dhanClientId", ""); if (client.isEmpty()) client = profile(token); if (!client.matches("\\d{5,15}")) throw new Exception("Dhan client number NOT FOUND");
            state = "Dhan's list of options…"; List<LiveFeed.Opt> all = null; for (int i = 0; all == null && !over; i++) try { all = list(); } catch (Exception e) { if (i >= 5) throw new Exception("Dhan's list: " + e.getMessage()); Thread.sleep(15_000L * (i + 1)); } if (over) return;
            f = new LiveFeed(new LiveFeed.Host() { @Override public void state(String s) { state = s; } @Override public long now() { return System.currentTimeMillis(); }
                @Override public void fatal(String s) { err = s; MoltrixActivity.notifyNow(app, "app", "Moltrix", ID + 1, "📡 Live seconds stopped", s, null); } }, root, day, client, token);
            f.contracts(all); f.restore(); for (String x : eqList(app)) f.share(Integer.parseInt(x.substring(0, x.indexOf(':'))), x.substring(x.indexOf(':') + 1)); feed = f; if (over) return; final LiveFeed g = f; saver = new Thread(() -> { while (!over) { try { Thread.sleep(10_000L); } catch (InterruptedException e) { return; } g.save(); } }, "live-save"); saver.start(); f.run();
        } catch (InterruptedException e) { /* stopped */ } catch (Exception e) { err = String.valueOf(e.getMessage()); }
        finally { if (saver != null) saver.interrupt(); if (f != null) f.save(); if (!over) h.post(this::stopSelf); }
    }
    /** older days: into a zip; more than KEEP zips: the oldest go */
    static void tidy(File root, String today) {
        File[] L = root.listFiles(); if (L == null) return; for (File f : L) { if (f.isDirectory() && f.getName().compareTo(today) < 0) LiveFeed.pack(root, f.getName()); else if (f.getName().endsWith(".tmp")) f.delete(); }
        String[] z = root.list((d, n) -> n.endsWith(".zip")); if (z == null) return; java.util.Arrays.sort(z); for (int i = 0; i < z.length - KEEP; i++) new File(root, z[i]).delete();
    }
    private static HttpURLConnection get(String u) throws Exception { HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(); c.setConnectTimeout(15_000); c.setReadTimeout(40_000); c.setInstanceFollowRedirects(false); return c; }
    private static String profile(String token) throws Exception { HttpURLConnection c = get("https://api.dhan.co/v2/profile"); try { c.setRequestProperty("access-token", token); int code = c.getResponseCode(); if (code != 200) throw new Exception("Dhan refused the token (HTTP " + code + ")"); try (InputStream in = c.getInputStream()) { return new JSONObject(new String(LiveFeed.all(in), StandardCharsets.UTF_8)).optString("dhanClientId", ""); } } finally { c.disconnect(); } }
    private static List<LiveFeed.Opt> list() throws Exception { HttpURLConnection c = get("https://images.dhan.co/api-data/api-scrip-master.csv"); try { int code = c.getResponseCode(); if (code != 200) throw new Exception("HTTP " + code); try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8), 65536)) { return LiveFeed.master(r); } } finally { c.disconnect(); } }

    @Override public void onDestroy() {
        over = true; running = false; state = ""; h.removeCallbacksAndMessages(null); final LiveFeed f = feed; final Thread w = work; if (f != null) new Thread(() -> { f.close(); f.save(); }).start(); if (w != null) w.interrupt(); if (wl != null && wl.isHeld()) wl.release(); stopForeground(true); super.onDestroy();
    }
    @Override public IBinder onBind(Intent i) { return null; }

    /** weekdays 09:08: start; without a valid token a notification asks for it. Booked again after a restart of the phone */
    public static class Alarm extends BroadcastReceiver {
        private static PendingIntent pi(Context c) { return PendingIntent.getBroadcast(c, 81, new Intent(c, Alarm.class).setAction("com.mishrachemist.moltrixerp.LIVE"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
        static void cancel(Context c) { AlarmManager am = (AlarmManager) c.getSystemService(ALARM_SERVICE); if (am != null) am.cancel(pi(c)); }
        static void schedule(Context c) {
            AlarmManager am = (AlarmManager) c.getSystemService(ALARM_SERVICE); if (am == null) return; if (!on(c)) { am.cancel(pi(c)); return; } Calendar n = Calendar.getInstance(GammaService.IST), t = (Calendar) n.clone(); t.set(Calendar.HOUR_OF_DAY, START_MIN / 60); t.set(Calendar.MINUTE, START_MIN % 60); t.set(Calendar.SECOND, 5); t.set(Calendar.MILLISECOND, 0);
            if (!t.after(n)) t.add(Calendar.DAY_OF_MONTH, 1); while (t.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || t.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) t.add(Calendar.DAY_OF_MONTH, 1);
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi(c)); else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi(c));
        }
        @Override public void onReceive(Context c, Intent i) {
            schedule(c); if (!on(c)) return; if (inWindow() && !tokenOk(c)) MoltrixActivity.notifyNow(c, "app", "Moltrix", ID + 1, "📡 Dhan token needed", "Live seconds: F&O → Log → 🤖 Paper robot → 🔑 Token. Without it the paper robot reads once a minute.", null); else ensure(c);
        }
    }
}
