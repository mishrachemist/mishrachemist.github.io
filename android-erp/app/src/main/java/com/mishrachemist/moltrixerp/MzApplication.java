package com.mishrachemist.moltrixerp;

import android.app.Application;

/** starts Firebase (when it is set up) before anything else - also when only a Firebase message wakes the app */
public class MzApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Push.init(this);
        Push.sync(this);
    }
}
