package com.hicomu.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

public class InboxPushService extends Service {

    public static volatile boolean isAppInForeground = false;

    private static final String CHANNEL_SERVICE = "hicomu_service";
    private static final String CHANNEL_MESSAGES = "hicomu_messages";
    private static final int SERVICE_NOTIF_ID = 10001;
    private static final String PREFS_NAME = "hicomu_push_state";
    private static final String KEY_KNOWN_LAST_AT = "known_last_at";

    private volatile boolean running = false;
    private Thread workerThread;
    private HttpURLConnection activeConnection;
    private final Map<String, Long> knownLastAt = new HashMap<>();
    private boolean seeded = false;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels();
        loadKnownState();
        startAsForeground();
        startWorker();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (workerThread == null || !workerThread.isAlive()) {
            startWorker();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (activeConnection != null) {
            try {
                activeConnection.disconnect();
            } catch (Exception ignored) {
            }
        }
        if (workerThread != null) {
            workerThread.interrupt();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm == null) return;

            NotificationChannel serviceChannel = new NotificationChannel(
                    CHANNEL_SERVICE,
                    getString(R.string.notif_channel_service),
                    NotificationManager.IMPORTANCE_MIN
            );
            serviceChannel.setShowBadge(false);
            nm.createNotificationChannel(serviceChannel);

            NotificationChannel msgChannel = new NotificationChannel(
                    CHANNEL_MESSAGES,
                    getString(R.string.notif_channel_messages),
                    NotificationManager.IMPORTANCE_HIGH
            );
            msgChannel.enableVibration(true);
            nm.createNotificationChannel(msgChannel);
        }
    }

    private void startAsForeground() {
        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_SERVICE)
                : new Notification.Builder(this);

        Notification notification = builder
                .setSmallIcon(R.drawable.ic_stat_hicomu)
                .setColor(0xFF2563EB)
                .setContentTitle(getString(R.string.notif_service_title))
                .setContentText(getString(R.string.notif_service_text))
                .setContentIntent(pi)
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                    SERVICE_NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            );
        } else {
            startForeground(SERVICE_NOTIF_ID, notification);
        }
    }

    private void startWorker() {
        running = true;
        workerThread = new Thread(() -> {
            long backoffMs = 3000;
            while (running) {
                try {
                    String streamUrl = BuildConfig.TARGET_URL + "/api/inbox/stream";
                    String cookie = CookieManager.getInstance().getCookie(BuildConfig.TARGET_URL);
                    if (cookie == null || cookie.isEmpty()) {
                        Thread.sleep(5000);
                        continue;
                    }

                    URL url = new URL(streamUrl);
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    activeConnection = conn;
                    conn.setRequestMethod("GET");
                    conn.setRequestProperty("Accept", "text/event-stream");
                    conn.setRequestProperty("Cache-Control", "no-cache");
                    conn.setRequestProperty("Cookie", cookie);
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(45000);

                    int code = conn.getResponseCode();
                    if (code != HttpURLConnection.HTTP_OK) {
                        conn.disconnect();
                        Thread.sleep(backoffMs);
                        backoffMs = Math.min(backoffMs * 2, 30000);
                        continue;
                    }

                    backoffMs = 3000;
                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        String currentEvent = null;
                        StringBuilder dataBuf = new StringBuilder();

                        while (running && (line = reader.readLine()) != null) {
                            if (line.isEmpty()) {
                                if ("inbox".equals(currentEvent) && dataBuf.length() > 0) {
                                    handleInboxSnapshot(dataBuf.toString());
                                }
                                currentEvent = null;
                                dataBuf.setLength(0);
                            } else if (line.startsWith("event:")) {
                                currentEvent = line.substring(6).trim();
                            } else if (line.startsWith("data:")) {
                                if (dataBuf.length() > 0) {
                                    dataBuf.append('\n');
                                }
                                dataBuf.append(line.substring(5).trim());
                            }
                        }
                    } finally {
                        conn.disconnect();
                        activeConnection = null;
                    }
                } catch (InterruptedException ignored) {
                    break;
                } catch (Exception ignored) {
                }

                if (!running) break;
                try {
                    Thread.sleep(backoffMs);
                    backoffMs = Math.min(backoffMs * 2, 30000);
                } catch (InterruptedException ignored) {
                    break;
                }
            }
        }, "HiComuInboxSSE");
        workerThread.start();
    }

    private void handleInboxSnapshot(String jsonText) {
        try {
            JSONObject root = new JSONObject(jsonText);
            JSONArray conversations = root.optJSONArray("conversations");
            if (conversations == null) return;

            boolean isInitialSeed = !seeded && knownLastAt.isEmpty();
            boolean changed = false;

            for (int i = 0; i < conversations.length(); i++) {
                JSONObject c = conversations.optJSONObject(i);
                if (c == null) continue;

                String id = c.optString("id", "");
                if (id.isEmpty()) continue;

                long lastAt = c.optLong("lastAt", 0);
                int unread = c.optInt("unread", 0);
                boolean muted = c.optBoolean("muted", false);
                Long prev = knownLastAt.get(id);

                if (prev == null || lastAt > prev) {
                    knownLastAt.put(id, lastAt);
                    changed = true;

                    if (!isInitialSeed && !isAppInForeground && unread > 0 && !muted && lastAt > 0) {
                        postMessageNotification(c);
                    }
                }
            }

            seeded = true;
            if (changed) {
                saveKnownState();
            }
        } catch (Exception ignored) {
        }
    }

    private void postMessageNotification(JSONObject c) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        String id = c.optString("id", "hicomu");
        String kind = c.optString("kind", "");
        String title = c.optString("title", "HiComu");
        String body = c.optString("lastBody", "收到一条新消息");
        if (body.isEmpty()) {
            body = "收到一条新消息";
        }

        String targetPath = "/messages";
        if ("dm".equals(kind)) {
            String threadId = c.optString("threadId", "");
            if (!threadId.isEmpty()) {
                targetPath = "/messages/" + threadId;
            }
        } else if ("group".equals(kind)) {
            String slug = c.optString("slug", "");
            if (!slug.isEmpty()) {
                targetPath = "/c/" + slug + "/chat";
            }
            String sender = c.optString("lastFromName", c.optString("lastFrom", ""));
            if (!sender.isEmpty()) {
                body = sender + ": " + body;
            }
        }

        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra("target_url", BuildConfig.TARGET_URL + targetPath);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int notifId = id.hashCode();
        PendingIntent pi = PendingIntent.getActivity(
                this,
                notifId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_MESSAGES)
                : new Notification.Builder(this);

        Notification notification = builder
                .setSmallIcon(R.drawable.ic_stat_hicomu)
                .setColor(0xFF2563EB)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();

        nm.notify(notifId, notification);
    }

    private void loadKnownState() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String raw = prefs.getString(KEY_KNOWN_LAST_AT, "");
            if (raw.isEmpty()) return;
            JSONObject obj = new JSONObject(raw);
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                knownLastAt.put(k, obj.optLong(k, 0));
            }
            if (!knownLastAt.isEmpty()) {
                seeded = true;
            }
        } catch (Exception ignored) {
        }
    }

    private void saveKnownState() {
        try {
            JSONObject obj = new JSONObject();
            for (Map.Entry<String, Long> e : knownLastAt.entrySet()) {
                obj.put(e.getKey(), e.getValue());
            }
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_KNOWN_LAST_AT, obj.toString())
                    .apply();
        } catch (Exception ignored) {
        }
    }
}
