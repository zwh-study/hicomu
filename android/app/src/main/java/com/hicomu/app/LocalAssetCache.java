package com.hicomu.app;

import android.content.Context;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;

public final class LocalAssetCache {

    private static final long MAX_CACHE_BYTES = 100L * 1024 * 1024;
    private static final long TARGET_AFTER_EVICT_BYTES = 80L * 1024 * 1024;
    private static final int MAX_SINGLE_FILE_BYTES = 15 * 1024 * 1024;

    private final File cacheDir;
    private final String targetHost;
    private final Object lock = new Object();

    public LocalAssetCache(Context context, String targetHost) {
        this.cacheDir = new File(context.getCacheDir(), "web_assets");
        if (!this.cacheDir.exists()) {
            this.cacheDir.mkdirs();
        }
        this.targetHost = targetHost;
    }

    public boolean isCacheable(WebResourceRequest request) {
        if (request == null || !"GET".equalsIgnoreCase(request.getMethod())) {
            return false;
        }
        Map<String, String> headers = request.getRequestHeaders();
        if (headers != null && (headers.containsKey("Range") || headers.containsKey("range"))) {
            return false;
        }
        Uri uri = request.getUrl();
        if (uri == null) {
            return false;
        }
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            return false;
        }
        String host = uri.getHost();
        if (host == null || !host.equalsIgnoreCase(targetHost)) {
            return false;
        }
        String path = uri.getPath();
        if (path == null) {
            return false;
        }
        return path.startsWith("/_next/static/")
                || path.startsWith("/plugin-libs/")
                || path.startsWith("/api/avatars/")
                || path.startsWith("/api/media/")
                || path.startsWith("/api/dm-media/")
                || "/icon-192.png".equals(path)
                || "/icon-512.png".equals(path)
                || "/apple-icon.png".equals(path)
                || "/favicon.ico".equals(path)
                || "/icon.svg".equals(path);
    }

    public WebResourceResponse intercept(WebResourceRequest request) {
        if (!isCacheable(request)) {
            return null;
        }
        String urlStr = request.getUrl().toString();
        String key = sha256(urlStr);
        File metaFile = new File(cacheDir, key + ".meta");
        File bodyFile = new File(cacheDir, key + ".body");

        synchronized (lock) {
            if (metaFile.exists() && bodyFile.exists() && bodyFile.length() > 0) {
                try {
                    String meta = readTextFile(metaFile);
                    String[] parts = meta.split("\n", 2);
                    String mime = parts.length > 0 && !parts[0].isEmpty() ? parts[0] : "application/octet-stream";
                    String encoding = parts.length > 1 && !parts[1].isEmpty() ? parts[1] : null;
                    long now = System.currentTimeMillis();
                    bodyFile.setLastModified(now);
                    metaFile.setLastModified(now);
                    return buildResponse(mime, encoding, new FileInputStream(bodyFile));
                } catch (Exception ignored) {
                }
            }
        }

        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(15000);
            conn.setInstanceFollowRedirects(true);

            String cookie = CookieManager.getInstance().getCookie(urlStr);
            if (cookie != null && !cookie.isEmpty()) {
                conn.setRequestProperty("Cookie", cookie);
            }
            Map<String, String> reqHeaders = request.getRequestHeaders();
            if (reqHeaders != null) {
                String accept = reqHeaders.get("Accept");
                if (accept != null) {
                    conn.setRequestProperty("Accept", accept);
                }
            }

            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                return null;
            }

            String contentType = conn.getContentType();
            String mime = parseMime(contentType, request.getUrl().getPath());
            String encoding = parseCharset(contentType);

            int contentLength = conn.getContentLength();
            if (contentLength > MAX_SINGLE_FILE_BYTES) {
                return null;
            }

            byte[] data;
            try (InputStream in = conn.getInputStream();
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int n;
                int total = 0;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > MAX_SINGLE_FILE_BYTES) {
                        return null;
                    }
                    out.write(buf, 0, n);
                }
                data = out.toByteArray();
            }

            if (data.length > 0) {
                synchronized (lock) {
                    writeToCache(metaFile, bodyFile, mime, encoding, data);
                    evictIfNeeded();
                }
            }
            return buildResponse(mime, encoding, new ByteArrayInputStream(data));
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private WebResourceResponse buildResponse(String mime, String encoding, InputStream stream) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "public, max-age=31536000, immutable");
        return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
    }

    private void writeToCache(File metaFile, File bodyFile, String mime, String encoding, byte[] data) {
        File tmpBody = new File(cacheDir, bodyFile.getName() + ".tmp");
        File tmpMeta = new File(cacheDir, metaFile.getName() + ".tmp");
        try {
            try (FileOutputStream fos = new FileOutputStream(tmpBody)) {
                fos.write(data);
            }
            try (FileOutputStream fos = new FileOutputStream(tmpMeta)) {
                String meta = mime + "\n" + (encoding != null ? encoding : "");
                fos.write(meta.getBytes(StandardCharsets.UTF_8));
            }
            if (!tmpBody.renameTo(bodyFile)) {
                tmpBody.delete();
                tmpMeta.delete();
                return;
            }
            if (!tmpMeta.renameTo(metaFile)) {
                bodyFile.delete();
                tmpMeta.delete();
            }
        } catch (Exception ignored) {
            tmpBody.delete();
            tmpMeta.delete();
        }
    }

    private void evictIfNeeded() {
        File[] files = cacheDir.listFiles();
        if (files == null) {
            return;
        }
        long totalSize = 0;
        for (File f : files) {
            totalSize += f.length();
        }
        if (totalSize <= MAX_CACHE_BYTES) {
            return;
        }
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        for (File f : files) {
            if (totalSize <= TARGET_AFTER_EVICT_BYTES) {
                break;
            }
            String name = f.getName();
            if (name.endsWith(".body")) {
                long len = f.length();
                File meta = new File(cacheDir, name.substring(0, name.length() - 5) + ".meta");
                long metaLen = meta.exists() ? meta.length() : 0;
                if (f.delete()) {
                    totalSize -= len;
                }
                if (meta.exists() && meta.delete()) {
                    totalSize -= metaLen;
                }
            }
        }
    }

    private static String readTextFile(File file) throws Exception {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[256];
            int n;
            while ((n = fis.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toString("UTF-8");
        }
    }

    private static String parseMime(String contentType, String path) {
        if (contentType != null && !contentType.isEmpty()) {
            int semi = contentType.indexOf(';');
            String raw = (semi >= 0 ? contentType.substring(0, semi) : contentType).trim();
            if (!raw.isEmpty()) {
                return raw;
            }
        }
        if (path != null) {
            if (path.endsWith(".js")) return "application/javascript";
            if (path.endsWith(".css")) return "text/css";
            if (path.endsWith(".svg")) return "image/svg+xml";
            if (path.endsWith(".png")) return "image/png";
            if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
            if (path.endsWith(".webp")) return "image/webp";
            if (path.endsWith(".woff2")) return "font/woff2";
        }
        return "application/octet-stream";
    }

    private static String parseCharset(String contentType) {
        if (contentType == null) {
            return null;
        }
        String lower = contentType.toLowerCase();
        int idx = lower.indexOf("charset=");
        if (idx < 0) {
            return null;
        }
        String rest = contentType.substring(idx + 8).trim();
        int semi = rest.indexOf(';');
        if (semi >= 0) {
            rest = rest.substring(0, semi).trim();
        }
        return rest.replace("\"", "").trim();
    }

    private static String sha256(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(input.hashCode());
        }
    }
}
