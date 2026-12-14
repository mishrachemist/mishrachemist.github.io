package com.mishrachemist.moltrixerp;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * 13-Dec-2026: Firebase (FCM) - the WhatsApp sync says "news is ready" the moment it has some, instead of the phone
 * looking every 15 minutes. The message carries nothing readable: the app then reads the encrypted news file as before.
 * The phone listens on a topic made from its notification key (sha-256, so the topic name gives nothing away).
 * The Firebase settings come in at build time (GitHub secret GOOGLE_SERVICES_JSON); without them FCM is simply off.
 */
final class Push {
    private static final String TAG = "MoltrixPush";

    static boolean init(Context c) {
        if (BuildConfig.FCM_APP_ID.isEmpty()) return false;
        try {
            if (FirebaseApp.getApps(c).isEmpty()) {
                FirebaseApp.initializeApp(c, new FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FCM_APP_ID).setApiKey(BuildConfig.FCM_API_KEY)
                    .setProjectId(BuildConfig.FCM_PROJECT_ID).setGcmSenderId(BuildConfig.FCM_SENDER_ID).build());
            }
            return true;
        } catch (Exception e) { Log.w(TAG, "init", e); return false; }
    }

    static String topic(String key) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder("mz_");
            for (int i = 0; i < 16; i++) b.append(String.format("%02x", d[i]));
            return b.toString();
        } catch (Exception e) { return ""; }
    }

    /** listen on the topic of the current key while notifications are on (and stop listening on an old one) */
    static void sync(Context c) {
        if (!init(c)) return;
        try {
            SharedPreferences p = MoltrixActivity.prefs(c);
            String key = p.getString("nkey", "");
            String want = p.getBoolean("notify", false) && !key.isEmpty() ? topic(key) : "";
            String had = p.getString("fcmTopic", "");
            FirebaseMessaging fm = FirebaseMessaging.getInstance();
            if (!had.isEmpty() && !had.equals(want)) fm.unsubscribeFromTopic(had);
            if (!want.isEmpty()) fm.subscribeToTopic(want).addOnCompleteListener(t -> {
                if (t.isSuccessful()) p.edit().putString("fcmTopic", want).putLong("fcmAt", System.currentTimeMillis()).remove("fcmErr").apply();
                else { Log.w(TAG, "subscribe", t.getException()); p.edit().putString("fcmErr", "subscribe: " + t.getException()).apply(); }
            });
            else p.edit().remove("fcmTopic").apply();
        } catch (Exception e) { Log.w(TAG, "sync", e); MoltrixActivity.prefs(c).edit().putString("fcmErr", "sync: " + e).apply(); }
    }

    /** for ☰ → Settings: is Firebase set up, listening, when did the last message come, any error */
    static String status(Context c) {
        SharedPreferences p = MoltrixActivity.prefs(c);
        try {
            return new org.json.JSONObject()
                .put("setup", !BuildConfig.FCM_APP_ID.isEmpty())
                .put("notify", p.getBoolean("notify", false))
                .put("key", !p.getString("nkey", "").isEmpty())
                .put("listening", !p.getString("fcmTopic", "").isEmpty())
                .put("at", p.getLong("fcmAt", 0))
                .put("msgAt", p.getLong("fcmMsgAt", 0))
                .put("err", p.getString("fcmErr", "")).toString();
        } catch (Exception e) { return "{}"; }
    }
}
