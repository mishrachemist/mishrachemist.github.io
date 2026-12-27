package com.mishrachemist.moltrixerp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

/**
 * 27-Dec-2026 (user): renewing the Dhan token - the rules only (no Android in here, so it can be tested). Dhan: GET /v2/RenewToken with the token that still works
 * gives a new one for 24 hours, and the old one stops at once. An expired token cannot be renewed. No PIN, no TOTP, no order address.
 */
final class DhanRenew {
    static final long LOW = 16 * 3600;                       // renewed when no more than this is left (Dhan's users: at most about twice a day)
    static final int SAVE = 15 * 60 + 36;                    // right after the market: only a token that is about to end (06:00 did not work)
    static final int[] SLOTS = {6 * 60, SAVE, 16 * 60, 21 * 60};   // 21:00 only when 16:00 did not work (then less than LOW is left)
    static final int SHUT_FROM = 9 * 60, SHUT_TO = 15 * 60 + 35;   // never while the market runs: the live prices use the old token

    interface Http { /** {status, text}; an exception = no answer */ Object[] get(String token, String client) throws Exception; }
    /** ok = token is the new one; dead = only a new token typed in helps; else try again later */
    static final class Out { String token = "", err = ""; boolean ok, dead; }

    static JSONObject claims(String t) {
        try { String[] p = t.split("\\."); if (p.length != 3) return new JSONObject(); return new JSONObject(new String(b64(p[1]), StandardCharsets.UTF_8)); } catch (Exception e) { return new JSONObject(); }
    }
    private static byte[] b64(String s) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); int v = 0, n = 0; String A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        for (char c : s.toCharArray()) { if (c == '=') break; int i = A.indexOf(c == '+' ? '-' : c == '/' ? '_' : c); if (i < 0) throw new IllegalArgumentException(); v = v << 6 | i; n += 6; if (n >= 8) { n -= 8; o.write(v >> n & 255); } } return o.toByteArray();
    }
    static long exp(String t) { return claims(t).optLong("exp", 0); }
    static boolean due(long left, int min) { return left > 30 && left <= (min >= SHUT_TO && min < SAVE + 14 ? 2 * 3600 : LOW) && (min < SHUT_FROM || min >= SHUT_TO); }
    /** minutes to the next try after the n-th one that did not work: 10 minutes for an hour, then every 30; in market hours it waits for the slot after them */
    static int again(int n, int min) { int d = n < 6 ? 10 : 30, x = (min + d) % 1440; return x >= SHUT_FROM && x < SHUT_TO ? toNext(min) : Math.min(d, toNext(min)); }
    /** minutes from min (of the day) to the next slot, always more than 0 */
    static int toNext(int min) { for (int s : SLOTS) if (s > min) return s - min; return 1440 - min + SLOTS[0]; }

    static Out renew(String old, String client, long now, Http h) {
        Out o = new Out(); long was = exp(old); if (was > 0 && was <= now) { o.dead = true; o.err = "token expired"; return o; }
        int code; String text; try { Object[] r = h.get(old, client); code = (Integer) r[0]; text = String.valueOf(r[1]); } catch (Exception e) { o.err = "no answer from Dhan"; return o; }
        if (code == 200) { String t = find(text, old, now); if (!t.isEmpty()) { o.ok = true; o.token = t; } else o.err = "no new token in Dhan's answer"; return o; }
        String dh = ""; java.util.regex.Matcher m = java.util.regex.Pattern.compile("DH-\\d{3}").matcher(text); if (m.find()) dh = m.group();
        o.err = "Dhan: HTTP " + code + (dh.isEmpty() ? "" : " " + dh); o.dead = code == 401 || code == 403 || dh.equals("DH-901"); return o;
    }
    /** the new token: a JWT in the answer that is not the old one and lives at least 20 more hours (Dhan's guides name the field "token" and "accessToken") */
    private static String find(String text, String old, long now) { try { return walk(new JSONObject(text), old, now); } catch (Exception e) { return ""; } }
    private static String walk(Object x, String old, long now) {
        if (x instanceof JSONObject) { JSONObject j = (JSONObject) x; for (Iterator<String> i = j.keys(); i.hasNext(); ) { String t = walk(j.opt(i.next()), old, now); if (!t.isEmpty()) return t; } }
        else if (x instanceof JSONArray) { JSONArray a = (JSONArray) x; for (int i = 0; i < a.length(); i++) { String t = walk(a.opt(i), old, now); if (!t.isEmpty()) return t; } }
        else if (x instanceof String) { String s = ((String) x).trim(); if (!s.equals(old) && exp(s) > now + 20 * 3600) return s; }
        return "";
    }
}
