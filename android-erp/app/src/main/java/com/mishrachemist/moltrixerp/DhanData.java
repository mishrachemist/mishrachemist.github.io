package com.mishrachemist.moltrixerp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.EditText;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 23-Dec-2026 F&O Backtest: past candles and past option premiums from Dhan's Data API (the owner's own paid plan).
 * The Access Token is typed into this app's own box and kept encrypted on the phone (Creds, Android Keystore): the Moltrix page never gets it.
 * It renews itself (DhanToken).
 * A Dhan token could also place orders, so only the read-only addresses below can be called - nothing else.
 */
final class DhanData {
    interface Out { void put(String id, int status, String text); }

    private static final String API = "https://api.dhan.co/v2/", LIST = "https://images.dhan.co/api-data/api-scrip-master.csv";
    private final Creds store; private final Context ctx;
    private final Out out;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    DhanData(Context a, Out out) { ctx = a.getApplicationContext(); store = new Creds(a, "dhan_token"); this.out = out; }

    /** {"has":true,"exp":seconds} - when the token stops working (Dhan: 24 hours after it was made); never the token itself */
    String status() {
        try {
            String t = store.pw();
            JSONObject j = new JSONObject().put("has", !t.isEmpty());
            String[] p = t.split("\\.");
            if (p.length == 3) j.put("exp", new JSONObject(new String(Base64.decode(p[1], Base64.URL_SAFE), StandardCharsets.UTF_8)).optLong("exp", 0));
            DhanToken.state(ctx, j);
            return j.toString();
        } catch (Exception e) { return "{\"has\":true}"; }
    }

    /** the app's own box for the token (screenshots off while it is open) */
    void ask(Activity a, Runnable done) {
        EditText e = new EditText(a);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        e.setHint("Access Token");
        AlertDialog d = new AlertDialog.Builder(a).setTitle("Dhan Access Token")
            .setMessage("Kept encrypted on this phone only. Used only to read prices. It renews itself every day; Remove stops that.").setView(e)
            .setPositiveButton("Save", (x, w) -> { String t = e.getText().toString().trim(); if (!t.isEmpty()) { store.save("dhan", t); DhanToken.changed(ctx); } done.run(); })
            .setNeutralButton("Remove", (x, w) -> { store.clear(); DhanToken.changed(ctx); done.run(); })
            .setNegativeButton("Cancel", null).create();
        if (d.getWindow() != null) d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.show();
    }

    /** 27-Dec-2026 (user): the live prices too (all read-only): option chain, quotes, daily candles. what → address; nothing that is not in here can be asked */
    private static final java.util.Map<String, String> READ = new java.util.HashMap<>();
    static { READ.put("intraday", "charts/intraday"); READ.put("rollingoption", "charts/rollingoption"); READ.put("historical", "charts/historical"); READ.put("optionchain", "optionchain"); READ.put("quote", "marketfeed/quote"); }
    /** what = profile | list | one of READ */
    void get(String id, String what, String body) {
        try { pool.execute(() -> { if ("list".equals(what)) list(id); else call(id, what, body); }); }
        catch (Exception e) { out.put(id, 0, "closed"); }
    }

    private void call(String id, String what, String body) {
        boolean post = READ.containsKey(what);
        if (!post && !"profile".equals(what)) { out.put(id, 0, "not allowed"); return; }
        String token = store.pw();
        if (token.isEmpty()) { out.put(id, 0, "no token"); return; }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(API + (post ? READ.get(what) : what)).openConnection();
            c.setConnectTimeout(12_000); c.setReadTimeout(18_000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("access-token", token);
            String client = DhanRenew.claims(token).optString("dhanClientId", ""); if (!client.isEmpty()) c.setRequestProperty("client-id", client);
            if (post) {
                c.setRequestMethod("POST"); c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.getOutputStream().write((body == null ? "{}" : body).getBytes(StandardCharsets.UTF_8));
            }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            if (in != null) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); in.close(); }
            out.put(id, code, o.toString("UTF-8"));
        } catch (Exception e) {
            out.put(id, 0, String.valueOf(e.getMessage()));
        } finally { if (c != null) c.disconnect(); }
    }

    /** Dhan's public instrument list is very big: only the heading and the NSE shares are passed on (no token is sent) */
    private void list(String id) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(LIST).openConnection();
            c.setConnectTimeout(12_000); c.setReadTimeout(30_000);
            int code = c.getResponseCode();
            if (code != 200) { out.put(id, code, ""); return; }
            StringBuilder s = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                String l = r.readLine(); if (l != null) s.append(l).append('\n');
                while ((l = r.readLine()) != null) if (l.startsWith("NSE,E,") && l.contains(",EQUITY,")) { s.append(l).append('\n'); if (s.length() > 5_000_000) break; }
            }
            out.put(id, 200, s.toString());
        } catch (Exception e) {
            out.put(id, 0, String.valueOf(e.getMessage()));
        } finally { if (c != null) c.disconnect(); }
    }

    void destroy() { pool.shutdownNow(); }
}
