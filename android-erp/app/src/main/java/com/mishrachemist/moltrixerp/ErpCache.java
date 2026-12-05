package com.mishrachemist.moltrixerp;

import android.content.Context;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Keeps the ERP page's own program files (about 20 MB of .js / .css / fonts, sent by the ERP
 * without compression and without cache rules) on the phone, so the ERP page opens like it
 * does in Chrome instead of downloading everything again. Only the page's static files are
 * kept - never the ERP's data, login or the page itself (index.html).
 */
final class ErpCache {
    private static final Pattern STATIC = Pattern.compile("\\.(js|mjs|css|woff2?|ttf|otf|eot|svg|png|jpe?g|gif|ico|webp)$", Pattern.CASE_INSENSITIVE);
    // Angular build files carry their content code in the name (main-4W2TTYFF.js): same name = same file
    private static final Pattern HASHED = Pattern.compile("-[A-Z0-9]{8}\\.(js|css)$");
    private static final long RECHECK_MS = 12L * 3600 * 1000;      // other files: ask the ERP again after 12 h
    private static final long MAX_BYTES = 120L * 1024 * 1024;

    private ErpCache() { }

    static WebResourceResponse get(Context c, WebResourceRequest r, String erpUrl) {
        try {
            if (!"GET".equalsIgnoreCase(r.getMethod())) return null;
            Map<String, String> rh = r.getRequestHeaders();
            if (rh != null && (rh.containsKey("Range") || rh.containsKey("range"))) return null;
            Uri u = r.getUrl();
            String path = u.getPath() == null ? "" : u.getPath();
            if (!STATIC.matcher(path).find()) return null;
            Uri e = Uri.parse(erpUrl);
            boolean erp = e.getHost() != null && e.getHost().equalsIgnoreCase(u.getHost()) && e.getPort() == u.getPort();
            if (!erp && !"fonts.gstatic.com".equalsIgnoreCase(u.getHost())) return null;

            String url = u.toString();
            File dir = new File(c.getFilesDir(), "erpcache");
            if (!dir.isDirectory() && !dir.mkdirs()) return null;
            String key = sha1(url);
            File body = new File(dir, key), meta = new File(dir, key + ".m");
            synchronized (key.intern()) {
                if (!body.isFile()) {
                    if (!download(url, rh, body, meta, null)) return null;   // let the WebView try itself
                    trim(dir);
                } else if (!HASHED.matcher(path).find() && System.currentTimeMillis() - meta.lastModified() > RECHECK_MS) {
                    final Map<String, String> h = rh;
                    new Thread(() -> { synchronized (key.intern()) { download(url, h, body, meta, read(meta)); } }).start();
                }
                body.setLastModified(System.currentTimeMillis());
                return response(path, new FileInputStream(body));
            }
        } catch (Throwable t) {
            return null;
        }
    }

    /** 200 → saved; 304 → only the check time renewed; anything else → false (old copy kept). */
    private static boolean download(String url, Map<String, String> rh, File body, File meta, String[] old) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(url).openConnection();
            h.setConnectTimeout(20000);
            h.setReadTimeout(60000);
            if (rh != null) for (Map.Entry<String, String> x : rh.entrySet()) h.setRequestProperty(x.getKey(), x.getValue());
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null && !ck.isEmpty()) h.setRequestProperty("Cookie", ck);
            if (old != null) {
                if (!old[0].isEmpty()) h.setRequestProperty("If-None-Match", old[0]);
                if (!old[1].isEmpty()) h.setRequestProperty("If-Modified-Since", old[1]);
            }
            int code = h.getResponseCode();
            if (code == 304 && old != null) { meta.setLastModified(System.currentTimeMillis()); return true; }
            if (code != 200) return false;
            File tmp = new File(body.getPath() + ".t");
            try (InputStream in = h.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            if (h.getContentLength() > 0 && tmp.length() != h.getContentLength()) { tmp.delete(); return false; }   // cut off
            String et = h.getHeaderField("ETag"), lm = h.getHeaderField("Last-Modified");
            try (FileOutputStream m = new FileOutputStream(meta)) {
                m.write(((et == null ? "" : et) + "\n" + (lm == null ? "" : lm)).getBytes("UTF-8"));
            }
            return tmp.renameTo(body);
        } catch (Throwable t) {
            return false;
        } finally {
            if (h != null) h.disconnect();
        }
    }

    private static String[] read(File meta) {
        try (FileInputStream in = new FileInputStream(meta)) {
            byte[] b = new byte[(int) Math.min(meta.length(), 4096)];
            int n = in.read(b);
            String[] p = new String(b, 0, Math.max(n, 0), "UTF-8").split("\n", -1);
            return new String[] { p.length > 0 ? p[0] : "", p.length > 1 ? p[1] : "" };
        } catch (Throwable t) {
            return new String[] { "", "" };
        }
    }

    private static WebResourceResponse response(String path, InputStream in) {
        String p = path.toLowerCase(), mime, enc = null;
        if (p.endsWith(".js") || p.endsWith(".mjs")) { mime = "text/javascript"; enc = "UTF-8"; }
        else if (p.endsWith(".css")) { mime = "text/css"; enc = "UTF-8"; }
        else if (p.endsWith(".svg")) { mime = "image/svg+xml"; enc = "UTF-8"; }
        else if (p.endsWith(".woff2")) mime = "font/woff2";
        else if (p.endsWith(".woff")) mime = "font/woff";
        else if (p.endsWith(".ttf")) mime = "font/ttf";
        else if (p.endsWith(".otf")) mime = "font/otf";
        else if (p.endsWith(".eot")) mime = "application/vnd.ms-fontobject";
        else if (p.endsWith(".png")) mime = "image/png";
        else if (p.endsWith(".gif")) mime = "image/gif";
        else if (p.endsWith(".ico")) mime = "image/x-icon";
        else if (p.endsWith(".webp")) mime = "image/webp";
        else mime = "image/jpeg";
        Map<String, String> hd = new HashMap<>();
        hd.put("Access-Control-Allow-Origin", "*");      // fonts are fetched in CORS mode
        return new WebResourceResponse(mime, enc, 200, "OK", hd, in);
    }

    /** Oldest-used files go first once the folder passes MAX_BYTES. */
    private static void trim(File dir) {
        File[] f = dir.listFiles((d, n) -> !n.endsWith(".m") && !n.endsWith(".t"));
        if (f == null) return;
        long sum = 0;
        for (File x : f) sum += x.length();
        if (sum <= MAX_BYTES) return;
        Arrays.sort(f, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File x : f) {
            if (sum <= MAX_BYTES * 3 / 4) break;
            sum -= x.length();
            x.delete();
            new File(x.getPath() + ".m").delete();
        }
    }

    private static String sha1(String s) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"));
        StringBuilder b = new StringBuilder();
        for (byte x : d) b.append(String.format("%02x", x));
        return b.toString();
    }
}
