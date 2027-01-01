package com.mishrachemist.moltrixerp;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * 01-Jan-2027: on a festival the greeting card of the day as a picture notification (also with Moltrix closed), once, between 06:00 and 22:00.
 * Looks every 30 minutes; the list (greetings.json) and the pictures come from the Moltrix site. A tap opens the card, where it can be
 * downloaded or shared. Its own notification channel: "Festival greetings" can be switched off in the phone's settings.
 */
public class GreetWorker extends Worker {
    static final String NAME = "moltrix-greet", CHANNEL = "greet";

    public GreetWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    static void schedule(Context c) {
        Constraints k = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager w = WorkManager.getInstance(c);
        w.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(GreetWorker.class, 30, TimeUnit.MINUTES).setConstraints(k).build());
        w.enqueueUniqueWork(NAME + "-now", ExistingWorkPolicy.KEEP, new OneTimeWorkRequest.Builder(GreetWorker.class).setConstraints(k).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        int h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (h < 6 || h >= 22 || !NotificationManagerCompat.from(c).areNotificationsEnabled()) return Result.success();
        SharedPreferences p = MoltrixActivity.prefs(c);
        String day = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (day.equals(p.getString("greetDay", ""))) return Result.success();
        try {
            JSONArray a = new JSONArray(new String(get(MoltrixActivity.HOME + "greetings.json?d=" + day), StandardCharsets.UTF_8));
            for (int i = 0; i < a.length(); i++) {
                JSONObject g = a.getJSONObject(i);
                JSONArray d = g.getJSONArray("dates");
                String id = g.getString("id");
                for (int j = 0; j < d.length(); j++) if (day.equals(d.getString(j)) && id.matches("[a-z0-9-]{1,40}")) {
                    byte[] b = get(MoltrixActivity.HOME + "img/greet/" + id + "-n.jpg");
                    show(c, id, g.getString("title"), g.getString("body"), BitmapFactory.decodeByteArray(b, 0, b.length));
                }
            }
            p.edit().putString("greetDay", day).apply();
            return Result.success();
        } catch (Exception e) { return Result.success(); }      // no network now: the next look, in 30 minutes
    }

    private static void show(Context c, String id, String title, String body, Bitmap pic) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Festival greetings", NotificationManager.IMPORTANCE_HIGH));
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(MoltrixActivity.HOME + "?greet=" + id), c, MoltrixActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 7301, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder nb = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_moltrix).setColor(Color.parseColor("#1F3864"))
            .setContentTitle(title).setContentText(body).setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(tap);
        if (pic != null) nb.setLargeIcon(pic).setStyle(new NotificationCompat.BigPictureStyle().bigPicture(pic).bigLargeIcon((Bitmap) null).setSummaryText(body));
        else nb.setStyle(new NotificationCompat.BigTextStyle().bigText(body));
        try { NotificationManagerCompat.from(c).notify(7301, nb.build()); } catch (SecurityException ignored) { }
    }

    private static byte[] get(String u) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(u).openConnection();
        h.setConnectTimeout(20000); h.setReadTimeout(20000); h.setUseCaches(false);
        try {
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); }
            return o.toByteArray();
        } finally { h.disconnect(); }
    }
}
