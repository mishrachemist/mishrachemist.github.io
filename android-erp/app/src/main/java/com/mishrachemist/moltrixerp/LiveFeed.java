package com.mishrachemist.moltrixerp;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * 26-Dec-2026 (user): Nifty's option prices second by second from Dhan's live market feed (wss://api-feed.dhan.co, read-only: this class can only subscribe to
 * prices, there is no order call in it). Plain Java without Android parts, so that it can be tested on a PC.
 *  - Nifty 50 itself, and the options of the expiry the INDEX calls use (on the expiry day also the ones of that day): 6 strikes each side as last price,
 *    the 3 at the money with the best bid and ask; once followed, a strike is followed till the close;
 *  - kept a second: last, highest, lowest price, bid, ask (12 bytes; only seconds with a change), a file per option and day, one zip a day;
 *  - "alive" = the seconds in which the connection was surely there: a quiet option is not the same as a lost connection.
 */
final class LiveFeed {
    interface Host { void state(String s); void fatal(String s); long now(); }

    static final int STEP = 50, WIDE = 6, NEAR = 1, OPEN = 9 * 3600 + 15 * 60, SHUT = 15 * 3600 + 30 * 60, BASE_SEC = 9 * 3600, IDX = 13;
    private static final long IST_MS = 19_800_000L;

    /** one contract of the day */
    static final class Opt { int id; String exp; int k; String y; Opt(int id, String exp, int k, String y) { this.id = id; this.exp = exp; this.k = k; this.y = y; } String name() { return exp + "_" + k + y; } }

    /** one price series: records of 6 unsigned shorts = second after 09:00, last, high, low, bid, ask in 5 paise above base (0 = not known) */
    static final class Series {
        final String name; int base, sub = -1, mode = 0, id, seg; short[] a = new short[6 * 256]; int n = 0, saved = 0;
        int t = -1, last, hi, lo, bid, ask;      // the second that is being filled
        Series(String name, int id, int seg) { this.name = name; this.id = id; this.seg = seg; }
        private int u(int i) { return a[i] & 0xffff; }
        private int in(int v) { int x = v <= 0 ? 0 : v - base; return x < 1 || x > 65535 ? 0 : x; }
        void close() {
            if (t < 0) return; int l = in(last);
            if (l > 0) { if (n * 6 + 6 > a.length) a = java.util.Arrays.copyOf(a, a.length * 2); int i = n * 6; a[i] = (short) (t - BASE_SEC); a[i + 1] = (short) l; a[i + 2] = (short) in(hi); a[i + 3] = (short) in(lo); a[i + 4] = (short) in(bid); a[i + 5] = (short) in(ask); n++; }
            t = -1;
        }
        /** p, b, s in 5 paise; b / s = -1: this packet says nothing about bid and ask */
        void put(int sec, int p, int b, int s) {
            if (n > 0 && sec - BASE_SEC < u((n - 1) * 6) || t > sec) return;      // the phone's clock went back
            if (t != sec) { close(); if (n > 0 && u((n - 1) * 6) == sec - BASE_SEC) return; t = sec; hi = lo = p; }
            last = p; if (p > hi) hi = p; if (p < lo) lo = p; if (b >= 0) { bid = b; ask = s; }
        }
        /** "t,last,high,low,bid,ask;…" from second `from` on, the running second too; prices in 5 paise, 0 = not known */
        void text(StringBuilder o, int from) {
            int x = 0, y = n; while (x < y) { int m = (x + y) / 2; if (u(m * 6) + BASE_SEC < from) x = m + 1; else y = m; }
            for (int i = x; i < n; i++) { int q = i * 6; o.append(u(q) + BASE_SEC); for (int j = 1; j < 6; j++) { int v = u(q + j); o.append(',').append(v == 0 ? 0 : v + base); } o.append(';'); }
            if (t >= from) o.append(t).append(',').append(last).append(',').append(hi).append(',').append(lo).append(',').append(bid).append(',').append(ask).append(';');
        }
        byte[] bytes(int from) { ByteBuffer b = ByteBuffer.allocate((n - from) * 12).order(ByteOrder.LITTLE_ENDIAN); for (int i = from * 6; i < n * 6; i++) b.putShort(a[i]); return b.array(); }
        void load(InputStream in) throws IOException {
            byte[] h = full(in, 12); if (h == null || h[0] != 'M' || h[1] != 'Z' || h[2] != 'L' || h[3] != '1') throw new IOException("bad file"); ByteBuffer b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN); base = b.getInt(4); sub = b.getInt(8);
            byte[] r; n = 0; while ((r = full(in, 12)) != null) { if (n * 6 + 6 > a.length) a = java.util.Arrays.copyOf(a, a.length * 2); ByteBuffer q = ByteBuffer.wrap(r).order(ByteOrder.LITTLE_ENDIAN); for (int j = 0; j < 6; j++) a[n * 6 + j] = q.getShort(); n++; } saved = n;
        }
        byte[] head() { return ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN).put(new byte[]{'M', 'Z', 'L', '1'}).putInt(base).putInt(sub).array(); }
    }
    private static byte[] full(InputStream in, int n) throws IOException { byte[] b = new byte[n]; int k = 0; while (k < n) { int r = in.read(b, k, n - k); if (r < 0) return null; k += r; } return b; }

    private final Host host; private final File root; private final String client, token, address; private final int port; private final boolean tls;
    private final Map<String, Series> by = new HashMap<>(); private final Map<Integer, Series> byId = new HashMap<>(); private final Map<String, Opt> opts = new HashMap<>();
    private final Map<Integer, Series> eq = new HashMap<>();      // shares by their number: a share and an index can have the same one (13 is Nifty and a share)
    private final List<int[]> alive = new ArrayList<>(); final List<String> exps = new ArrayList<>(); final String day;
    private volatile Ws ws; private volatile boolean stop = false; private int atm = 0; long bytes = 0, lastData = 0; int spot5 = 0; private long lastAny = 0;

    LiveFeed(Host host, File root, String day, String client, String token) { this(host, root, day, client, token, "api-feed.dhan.co", 443, true); }
    LiveFeed(Host host, File root, String day, String client, String token, String address, int port, boolean tls) { this.host = host; this.root = root; this.day = day; this.client = client; this.token = token; this.address = address; this.port = port; this.tls = tls; }

    static String dayOf(long ms) { java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")); c.setTimeInMillis(ms + IST_MS); return String.format(java.util.Locale.US, "%04d-%02d-%02d", c.get(java.util.Calendar.YEAR), c.get(java.util.Calendar.MONTH) + 1, c.get(java.util.Calendar.DAY_OF_MONTH)); }
    static int secOf(long ms) { return (int) (((ms + IST_MS) / 1000) % 86400); }
    static int days(String a, String b) { return (int) (java.time.LocalDate.parse(b).toEpochDay() - java.time.LocalDate.parse(a).toEpochDay()); }

    /** Dhan's public instrument list → Nifty's options; the expiries that are needed: the one of the INDEX calls (the next one when it expires today or tomorrow), and today's */
    static List<Opt> master(BufferedReader r) throws IOException {
        String l = r.readLine(); if (l == null) throw new IOException("Dhan's list is empty"); String[] h = l.split(",", -1); Map<String, Integer> c = new HashMap<>(); for (int i = 0; i < h.length; i++) c.put(h[i].trim(), i);
        for (String k : new String[]{"SEM_SMST_SECURITY_ID", "SEM_TRADING_SYMBOL", "SEM_EXPIRY_DATE", "SEM_STRIKE_PRICE", "SEM_OPTION_TYPE", "SEM_INSTRUMENT_NAME"}) if (!c.containsKey(k)) throw new IOException("Dhan's list has a new layout");
        int id = c.get("SEM_SMST_SECURITY_ID"), ts = c.get("SEM_TRADING_SYMBOL"), ex = c.get("SEM_EXPIRY_DATE"), st = c.get("SEM_STRIKE_PRICE"), ty = c.get("SEM_OPTION_TYPE"), in = c.get("SEM_INSTRUMENT_NAME"); List<Opt> o = new ArrayList<>();
        while ((l = r.readLine()) != null) { if (!l.startsWith("NSE,D,")) continue; String[] f = l.split(",", -1); if (f.length < h.length - 1 || !"OPTIDX".equals(f[in]) || !f[ts].startsWith("NIFTY-") || !("CE".equals(f[ty]) || "PE".equals(f[ty])) || f[ex].length() < 10) continue;
            try { double k = Double.parseDouble(f[st]); if (k % STEP == 0) o.add(new Opt(Integer.parseInt(f[id].trim()), f[ex].substring(0, 10), (int) k, f[ty])); } catch (NumberFormatException e) { /* not a contract */ } }
        if (o.isEmpty()) throw new IOException("No Nifty options in Dhan's list"); return o;
    }
    static List<String> need(List<Opt> all, String day) {
        TreeSet<String> e = new TreeSet<>(); for (Opt x : all) if (x.exp.compareTo(day) >= 0) e.add(x.exp); List<String> s = new ArrayList<>(e), o = new ArrayList<>(); if (s.isEmpty()) return o;
        boolean near = days(day, s.get(0)) <= 1 && s.size() > 1; if (s.get(0).equals(day)) o.add(s.get(0)); String u = near ? s.get(1) : s.get(0); if (!o.contains(u)) o.add(u); return o;
    }

    File dir() { return new File(root, day); }
    void contracts(List<Opt> all) { for (String e : need(all, day)) exps.add(e); for (Opt x : all) if (exps.contains(x.exp)) opts.put(x.name(), x); }

    /** what a run of the same day has saved before (the phone was started again) */
    synchronized void restore() {
        File[] L = dir().listFiles(); if (L == null) return;
        for (File f : L) { String n = f.getName(); try (InputStream in = new BufferedInputStream(new FileInputStream(f))) { if (n.endsWith(".sec")) { Series s = new Series(n.substring(0, n.length() - 4), 0, 2); s.load(in); by.put(s.name, s); } else if (n.equals("alive.txt")) alive.addAll(ranges(new String(all(in), StandardCharsets.US_ASCII))); } catch (IOException e) { /* a broken file is left out */ } }
    }
    static byte[] all(InputStream in) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); return o.toByteArray(); }
    static List<int[]> ranges(String s) { List<int[]> o = new ArrayList<>(); for (String x : s.trim().split(";")) { String[] q = x.split("-"); if (q.length == 2) o.add(new int[]{Integer.parseInt(q[0]), Integer.parseInt(q[1])}); } return o; }
    synchronized String aliveText() { StringBuilder s = new StringBuilder(); for (int[] a : alive) s.append(a[0]).append('-').append(a[1]).append(';'); return s.toString(); }

    synchronized void save() {
        File d = dir(); if (!d.exists() && !d.mkdirs()) return;
        int sec = secOf(host.now()); for (Series s : by.values()) if (s.t >= 0 && s.t < sec) s.close();      // a finished second is kept even when nothing came after it
        for (Series s : by.values()) { if (s.n == s.saved && new File(d, s.name + ".sec").exists()) continue; if (s.n == 0) continue; File f = new File(d, s.name + ".sec"); boolean neu = !f.exists(); int from = neu ? 0 : s.saved;
            try (OutputStream o = new FileOutputStream(f, true)) { if (neu) o.write(s.head()); o.write(s.bytes(from)); s.saved = s.n; } catch (IOException e) { /* tried again in 10 seconds */ } }
        try (OutputStream o = new FileOutputStream(new File(d, "alive.txt"))) { o.write(aliveText().getBytes(StandardCharsets.US_ASCII)); } catch (IOException e) { /* again later */ }
    }
    /** the finished day as one zip; the single files go only when the zip is complete */
    static boolean pack(File root, String day) {
        File d = new File(root, day), z = new File(root, day + ".zip"), t = new File(root, day + ".tmp"); File[] L = d.listFiles(); if (L == null || L.length == 0) { d.delete(); return false; }
        try (ZipOutputStream o = new ZipOutputStream(new FileOutputStream(t))) { for (File f : L) { o.putNextEntry(new ZipEntry(f.getName())); try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); } o.closeEntry(); } } catch (IOException e) { t.delete(); return false; }
        if (!t.renameTo(z)) return false; for (File f : L) f.delete(); d.delete(); return true;
    }

    /** "sub|records" of one option (y = CE / PE) or Nifty itself (k = 0); "" = not recorded */
    String read(String exp, int k, String y, int from) { return readName(k == 0 ? "NIFTY" : exp + "_" + k + y, from); }
    synchronized String readName(String name, int from) { Series s = by.get(name); if (s == null) return ""; StringBuilder o = new StringBuilder(); o.append(s.sub).append('|'); s.text(o, from); return o.toString(); }
    /** the same for a day that is over, from its zip or its folder */
    static String readOld(File root, String day, String exp, int k, String y, int from) { return readOldName(root, day, k == 0 ? "NIFTY" : exp + "_" + k + y, from); }
    static String readOldName(File root, String day, String n, int from) {
        Series s = new Series(n, 0, 2);
        try { File f = new File(new File(root, day), n + ".sec"); if (f.exists()) { try (InputStream in = new BufferedInputStream(new FileInputStream(f))) { s.load(in); } } else { File zf = new File(root, day + ".zip"); if (!zf.exists()) return ""; try (ZipFile z = new ZipFile(zf)) { ZipEntry e = z.getEntry(n + ".sec"); if (e == null) return ""; try (InputStream in = new BufferedInputStream(z.getInputStream(e))) { s.load(in); } } } } catch (IOException e) { return ""; }
        StringBuilder o = new StringBuilder(); o.append(s.sub).append('|'); s.text(o, from); return o.toString();
    }
    static String aliveOld(File root, String day) {
        try { File f = new File(new File(root, day), "alive.txt"); if (f.exists()) { try (InputStream in = new FileInputStream(f)) { return new String(all(in), StandardCharsets.US_ASCII); } } File zf = new File(root, day + ".zip"); if (!zf.exists()) return ""; try (ZipFile z = new ZipFile(zf)) { ZipEntry e = z.getEntry("alive.txt"); return e == null ? "" : new String(all(z.getInputStream(e)), StandardCharsets.US_ASCII); } } catch (IOException e) { return ""; }
    }
    synchronized int count(boolean full) { int n = 0; for (Series s : byId.values()) if (s.id != IDX && (!full || s.mode == 21)) n++; return n; }

    // ---------------------------------------------------------------- packets
    private static int p5(float f) { return !(f > 0) || f > 1e6 ? 0 : Math.round(f * 20f); }
    /** one binary message can hold more than one packet */
    void packets(byte[] d) {
        ByteBuffer b = ByteBuffer.wrap(d).order(ByteOrder.LITTLE_ENDIAN); int at = 0;
        while (at + 8 <= d.length) { int code = d[at] & 0xff, id = b.getInt(at + 4), len = size(code); if (len == 0 || at + len > d.length) return; one(code, id, b, at); at += len; }
    }
    private static int size(int c) { return c == 2 ? 16 : c == 4 ? 50 : c == 5 ? 12 : c == 6 ? 16 : c == 8 ? 162 : c == 7 ? 8 : c == 50 ? 10 : 0; }
    private void one(int code, int id, ByteBuffer b, int at) {
        if (code == 50) { refused(b.getShort(at + 8) & 0xffff); return; } if (code != 2 && code != 4 && code != 8) return;
        int p = p5(b.getFloat(at + 8)), bid = -1, ask = -1, sec = secOf(host.now()); if (p == 0) return; if (code == 8) { bid = p5(b.getFloat(at + 62 + 12)); ask = p5(b.getFloat(at + 62 + 16)); }
        boolean move = false;
        boolean share = b.get(at + 3) == 1;
        synchronized (this) { Series s = share ? eq.get(id) : byId.get(id); if (s == null) return; lastData = host.now(); if (!share && id == IDX) { spot5 = p; move = true; }
            if (sec >= OPEN && sec < SHUT) { if (s.n == 0 && s.t < 0 && (share || id == IDX)) s.base = p - 32768; s.put(sec, p, bid, ask); } }
        if (move) strikes();
    }
    private void refused(int why) {
        if (why == 805) host.state("Dhan: too many connections"); else if (why == 806) fatal("Dhan's Data API plan is not active"); else if (why == 807) fatal("Token expired"); else if (why >= 808 && why <= 810) fatal("Token or client id refused (" + why + ")"); else host.state("Dhan closed the connection (" + why + ")");
    }
    private void fatal(String s) { stop = true; host.fatal(s); Ws w = ws; if (w != null) w.close(); }

    // ---------------------------------------------------------------- which options
    private void strikes() {
        int a = Math.round(spot5 / 20f / STEP) * STEP; List<Series> tick = new ArrayList<>(), full = new ArrayList<>(), off = new ArrayList<>(); if (a <= 0) return;
        synchronized (this) { if (a == atm) return; atm = a; int sec = secOf(host.now());
            for (String e : exps) for (int i = -WIDE; i <= WIDE; i++) for (String y : new String[]{"CE", "PE"}) { Opt o = opts.get(e + "_" + (a + i * STEP) + y); if (o == null) continue; boolean near = Math.abs(i) <= NEAR; Series s = by.get(o.name());
                if (s == null) { s = new Series(o.name(), o.id, 2); by.put(s.name, s); } s.id = o.id; byId.put(o.id, s); if (s.sub < 0) s.sub = sec;
                if (near && s.mode != 21) { if (s.mode == 15) off.add(s); s.mode = 21; full.add(s); } else if (s.mode == 0) { s.mode = 15; tick.add(s); } } }
        send(16, off); send(21, full); send(15, tick);
    }
    /** a share: last price only, from now till the close (its prices are kept in 5 paise like the others) */
    void share(int id, String sym) {
        List<Series> q = new ArrayList<>(); synchronized (this) { String n = "EQ_" + sym; Series s = by.get(n); if (s != null && s.id == id && s.seg == 1) return; if (s == null) { s = new Series(n, id, 1); by.put(n, s); } s.id = id; s.seg = 1; s.mode = 15; if (s.sub < 0) s.sub = secOf(host.now()); eq.put(id, s); q.add(s); } send(15, q);
    }
    private void send(int code, List<Series> L) {
        Ws w = ws; if (w == null) return; for (int i = 0; i < L.size(); i += 100) { List<Series> q = L.subList(i, Math.min(L.size(), i + 100)); StringBuilder s = new StringBuilder("{\"RequestCode\":" + code + ",\"InstrumentCount\":" + q.size() + ",\"InstrumentList\":[");
            for (int j = 0; j < q.size(); j++) s.append(j > 0 ? "," : "").append("{\"ExchangeSegment\":\"").append(q.get(j).seg == 0 ? "IDX_I" : q.get(j).seg == 1 ? "NSE_EQ" : "NSE_FNO").append("\",\"SecurityId\":\"").append(q.get(j).id).append("\"}"); w.text(s.append("]}").toString()); }
    }
    /** after every new connection: the index and all options followed so far */
    private void again() {
        List<Series> tick = new ArrayList<>(), full = new ArrayList<>(); synchronized (this) { Series n = by.get("NIFTY"); if (n == null) { n = new Series("NIFTY", IDX, 0); by.put("NIFTY", n); } n.id = IDX; n.seg = 0; n.mode = 15; if (n.sub < 0) n.sub = secOf(host.now()); byId.put(IDX, n);
            for (Series s : by.values()) if (s != n) { if (s.id == 0) { Opt o = opts.get(s.name); if (o == null) continue; s.id = o.id; byId.put(o.id, s); if (s.mode == 0) s.mode = 21; } (s.mode == 21 ? full : tick).add(s); } tick.add(0, n); }
        send(15, tick); send(21, full);
    }

    // ---------------------------------------------------------------- the connection
    void close() { stop = true; Ws w = ws; if (w != null) { w.text("{\"RequestCode\":12}"); w.close(); } }
    private synchronized void beat() { int s = secOf(host.now()); lastAny = host.now(); int[] a = alive.isEmpty() ? null : alive.get(alive.size() - 1); if (a != null && s >= a[1] && s - a[1] <= 15 && linked) a[1] = s; else if (a == null || s > a[1]) { alive.add(new int[]{s, s}); linked = true; } }
    private boolean linked = false;
    /** runs till close(): connects, reads, connects again */
    void run() {
        int[] wait = {1, 2, 5, 10, 20, 30}; int k = 0;
        while (!stop) {
            try { host.state("Connecting…"); Ws w = new Ws(address, port, tls); w.open("/?version=2&token=" + token + "&clientId=" + client + "&authType=2"); ws = w; synchronized (this) { linked = false; } beat(); again(); host.state("Live"); long t0 = host.now();
                byte[] m; while (!stop && (m = w.next()) != null) { bytes += m.length; beat(); if (w.binary) packets(m); } if (host.now() - t0 > 60_000) k = 0; }
            catch (Refused e) { if (e.code == 401 || e.code == 403) { fatal("Token refused (" + e.code + ")"); return; } host.state("Dhan answered " + e.code); if (e.code == 429) k = 5; }
            catch (IOException e) { host.state("Connection lost"); }
            Ws w = ws; ws = null; if (w != null) w.close(); synchronized (this) { linked = false; } if (stop) return; long until = System.currentTimeMillis() + wait[Math.min(k++, 5)] * 1000L; while (!stop && System.currentTimeMillis() < until) try { Thread.sleep(200); } catch (InterruptedException e) { return; }
        }
    }
    static final class Refused extends IOException { final int code; Refused(int c) { super("HTTP " + c); code = c; } }

    /** a small WebSocket client (RFC 6455): text out, binary in, answers pings; no message in 40 seconds = lost. Errors never carry the address (the token is in it) */
    static final class Ws {
        private final String h; private final int p; private final boolean tls; private Socket s; private InputStream in; private OutputStream out; private final SecureRandom rnd = new SecureRandom(); boolean binary;
        Ws(String h, int p, boolean tls) { this.h = h; this.p = p; this.tls = tls; }
        void open(String path) throws IOException {
            Socket q = new Socket(); q.connect(new InetSocketAddress(h, p), 15_000); q.setTcpNoDelay(true); q.setSoTimeout(40_000); s = q;
            if (tls) { SSLSocket t = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(q, h, p, true); SSLParameters z = t.getSSLParameters(); z.setEndpointIdentificationAlgorithm("HTTPS"); z.setServerNames(java.util.Collections.singletonList(new SNIHostName(h))); t.setSSLParameters(z); t.startHandshake(); s = t; }
            in = new BufferedInputStream(s.getInputStream(), 65536); out = s.getOutputStream(); byte[] k = new byte[16]; rnd.nextBytes(k); String key = java.util.Base64.getEncoder().encodeToString(k);
            out.write(("GET " + path + " HTTP/1.1\r\nHost: " + h + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII)); out.flush();
            String l = line(); int code = 0; try { code = Integer.parseInt(l.split(" ")[1]); } catch (RuntimeException e) { throw new IOException("bad answer"); } String acc = ""; while (!(l = line()).isEmpty()) { int c = l.indexOf(':'); if (c > 0 && l.substring(0, c).trim().equalsIgnoreCase("Sec-WebSocket-Accept")) acc = l.substring(c + 1).trim(); }
            if (code != 101) { close(); throw new Refused(code); }
            try { String w = java.util.Base64.getEncoder().encodeToString(java.security.MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII))); if (!w.equals(acc)) throw new IOException("not a WebSocket"); } catch (java.security.NoSuchAlgorithmException e) { throw new IOException("no SHA-1"); }
        }
        private String line() throws IOException { StringBuilder b = new StringBuilder(); int c; while ((c = in.read()) != '\n') { if (c < 0 || b.length() > 8192) throw new IOException("bad answer"); if (c != '\r') b.append((char) c); } return b.toString(); }
        private byte[] get(long n) throws IOException { if (n > 4_000_000) throw new IOException("message too big"); byte[] b = full(in, (int) n); if (b == null) throw new IOException("closed"); return b; }
        /** the next message; a ping counts as one (empty, not binary); null = closed by the other side */
        byte[] next() throws IOException {
            ByteArrayOutputStream part = null; boolean bin = false;
            while (true) { byte[] h2 = get(2); boolean fin = (h2[0] & 0x80) != 0; int op = h2[0] & 15; long n = h2[1] & 127; if (n == 126) { byte[] x = get(2); n = (x[0] & 0xff) << 8 | (x[1] & 0xff); } else if (n == 127) n = ByteBuffer.wrap(get(8)).getLong(); byte[] mask = (h2[1] & 0x80) != 0 ? get(4) : null, d = get(n); if (mask != null) for (int i = 0; i < d.length; i++) d[i] ^= mask[i & 3];
                if (op == 8) { frame(8, d); return null; } if (op == 9) { frame(10, d); binary = false; if (part == null) return new byte[0]; continue; } if (op == 10) { binary = false; if (part == null) return new byte[0]; continue; }
                if (op != 0) { bin = op == 2; part = new ByteArrayOutputStream(); } if (part == null) throw new IOException("bad frame"); part.write(d, 0, d.length); if (part.size() > 4_000_000) throw new IOException("message too big"); if (fin) { binary = bin; return part.toByteArray(); } }
        }
        void text(String t) { try { frame(1, t.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { close(); } }
        private synchronized void frame(int op, byte[] d) throws IOException { if (out == null) return; ByteArrayOutputStream o = new ByteArrayOutputStream(); o.write(0x80 | op); if (d.length < 126) o.write(0x80 | d.length); else if (d.length < 65536) { o.write(0x80 | 126); o.write(d.length >> 8); o.write(d.length); } else throw new IOException("too long"); byte[] m = new byte[4]; rnd.nextBytes(m); o.write(m, 0, 4); for (int i = 0; i < d.length; i++) o.write(d[i] ^ m[i & 3]); out.write(o.toByteArray()); out.flush(); }
        void close() { try { if (s != null) s.close(); } catch (IOException e) { /* closed */ } }
    }
}
