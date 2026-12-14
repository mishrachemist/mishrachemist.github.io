package com.mishrachemist.moltrixerp;

import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** a Firebase message from the WhatsApp sync = "news is ready": read and show it now (NotifyWorker.run) */
public class MzMessaging extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage m) {
        MoltrixActivity.prefs(getApplicationContext()).edit().putLong("fcmMsgAt", System.currentTimeMillis()).apply();
        if (!NotifyWorker.run(getApplicationContext())) NotifyWorker.checkNow(getApplicationContext());   // network hiccup: WorkManager tries again
    }

    @Override
    public void onNewToken(@NonNull String token) { Push.sync(getApplicationContext()); }   // topics: no token to keep anywhere
}
