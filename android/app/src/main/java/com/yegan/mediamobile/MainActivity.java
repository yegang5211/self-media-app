package com.yegan.mediamobile;

import android.app.ActionBar;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Menu;
import android.view.MenuItem;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 「运营手机版」外壳：内嵌前端 dist + 本机代理（LocalServer）。
 * 数据固定走腾讯云公网 HTTPS 入口，不依赖本机电脑，也不需要手机开 VPN。
 */
public class MainActivity extends Activity {
    private static final String PUBLIC_UPSTREAM = "https://orca-cloud.tail98b882.ts.net";

    private static final int MENU_REFRESH = 1;
    private static final int MENU_CHECK = 2;
    private static final int MENU_UPDATE = 3;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 60000;

    private WebView webView;
    private LocalServer server;
    private String appBaseUrl;
    private String accessToken;
    private boolean waitingForInstallPermission = false;
    private boolean pageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ActionBar bar = getActionBar();
        if (bar != null) {
            bar.setTitle(R.string.app_name);
        }

        try {
            accessToken = getString(R.string.access_token);
            server = new LocalServer(getAssets(), "dist", this::currentUpstream, accessToken);
            int port = server.start();
            appBaseUrl = "http://127.0.0.1:" + port;
        } catch (Exception e) {
            TextView error = new TextView(this);
            int pad = dp(24);
            error.setPadding(pad, pad, pad, pad);
            error.setText("本地页面服务启动失败：" + e.getMessage());
            setContentView(error);
            return;
        }

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) {
                    return false;
                }
                return handleNavigation(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
            }
        });
        webView.addJavascriptInterface(new UpdateBridge(), "SelfMediaApp");
        setContentView(webView);
        webView.loadUrl(appBaseUrl + "/");
    }

    private String installedVersionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    private int installedVersionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (waitingForInstallPermission && getPackageManager().canRequestPackageInstalls()) {
            waitingForInstallPermission = false;
            startSelfUpdate();
        }
        if (pageReady && webView != null) {
            webView.postDelayed(() -> triggerWebUpdateCheck(false), 600);
        }
    }

    private void triggerWebUpdateCheck(boolean manual) {
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
                "(function(){ if (window.__smCheckUpdate) return window.__smCheckUpdate(" + manual + "); return 'not-ready'; })()",
                value -> {
                    if (manual && (value == null || value.contains("not-ready") || value.equalsIgnoreCase("null"))) {
                        Toast.makeText(this, "页面还在加载，请稍后再试", Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void startSelfUpdate() {
        if (!getPackageManager().canRequestPackageInstalls()) {
            waitingForInstallPermission = true;
            new AlertDialog.Builder(this)
                    .setTitle("需要允许安装未知应用")
                    .setMessage("请允许「" + getString(R.string.app_name) + "」安装应用，授权后会自动开始下载新版本。")
                    .setPositiveButton("去设置", (dialog, which) -> {
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    })
                    .setNegativeButton("取消", (dialog, which) -> waitingForInstallPermission = false)
                    .show();
            return;
        }

        final ProgressDialog progress = new ProgressDialog(this);
        progress.setTitle("正在下载新版本");
        progress.setMessage("连接云端…");
        progress.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);
        progress.setMax(100);
        progress.setCancelable(false);
        progress.show();

        new Thread(() -> {
            HttpURLConnection conn = null;
            File apkFile = new File(new File(getFilesDir(), "updates"), "self-media-update.apk");
            try {
                File dir = apkFile.getParentFile();
                if (dir != null && !dir.exists()) {
                    dir.mkdirs();
                }
                String url = PUBLIC_UPSTREAM + "/api/update/apk";
                if (accessToken != null && !accessToken.isEmpty()) {
                    url += "?k=" + Uri.encode(accessToken);
                }
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(120000);
                conn.setRequestProperty("Accept", "application/vnd.android.package-archive");
                int code = conn.getResponseCode();
                if (code != 200) {
                    throw new IOException("云端返回 HTTP " + code);
                }
                long total = conn.getContentLengthLong();
                long done = 0;
                int lastBucket = -1;
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) Math.min(100, done * 100 / total);
                            int bucket = pct / 5;
                            if (bucket != lastBucket) {
                                lastBucket = bucket;
                                final int shown = pct;
                                runOnUiThread(() -> {
                                    if (progress.isShowing()) {
                                        progress.setMessage("已下载 " + shown + "%");
                                        progress.setProgress(shown);
                                    }
                                });
                            }
                        }
                    }
                }
                if (apkFile.length() < 1024) {
                    throw new IOException("安装包内容异常");
                }
                try (FileInputStream fis = new FileInputStream(apkFile)) {
                    int b1 = fis.read();
                    int b2 = fis.read();
                    if (b1 != 'P' || b2 != 'K') {
                        throw new IOException("下载内容不是有效的 APK");
                    }
                }
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    progress.dismiss();
                    installApk(apkFile);
                });
            } catch (Exception e) {
                String msg = e.getMessage();
                final String message = msg == null || msg.isEmpty() ? e.getClass().getSimpleName() : msg;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    progress.dismiss();
                    new AlertDialog.Builder(this)
                            .setTitle("更新失败")
                            .setMessage("下载新版本失败：" + message)
                            .setPositiveButton("知道了", null)
                            .show();
                });
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }, "apk-update-download").start();
    }

    private void installApk(File apkFile) {
        try {
            Uri uri = new Uri.Builder()
                    .scheme("content")
                    .authority(getPackageName() + ".fileprovider")
                    .appendPath(apkFile.getName())
                    .build();
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.setClipData(ClipData.newRawUri("apk", uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            String msg = e.getMessage();
            Toast.makeText(this, "无法打开安装界面：" + (msg == null ? e.getClass().getSimpleName() : msg),
                    Toast.LENGTH_LONG).show();
        }
    }

    public class UpdateBridge {
        @JavascriptInterface
        public String getVersionName() {
            return installedVersionName();
        }

        @JavascriptInterface
        public int getVersionCode() {
            return installedVersionCode();
        }

        @JavascriptInterface
        public void downloadAndInstall() {
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    startSelfUpdate();
                }
            });
        }
    }

    private boolean handleNavigation(Uri uri) {
        String host = uri.getHost();
        boolean local = "127.0.0.1".equals(host) || "localhost".equals(host);
        if (!local) {
            openExternal(uri.toString());
            return true;
        }
        String path = uri.getPath() == null ? "/" : uri.getPath();
        if (path.startsWith("/files/")) {
            // 原文件交给系统浏览器/下载器，WebView 不能直接预览 docx、视频等
            StringBuilder external = new StringBuilder(PUBLIC_UPSTREAM).append(path);
            if (uri.getEncodedQuery() != null) {
                external.append('?').append(uri.getEncodedQuery());
            }
            if (accessToken != null && !accessToken.isEmpty()) {
                String sep = external.indexOf("?") >= 0 ? "&" : "?";
                external.append(sep).append("k=").append(Uri.encode(accessToken));
            }
            openExternal(external.toString());
            return true;
        }
        return false;
    }

    private void openExternal(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开链接：" + url, Toast.LENGTH_SHORT).show();
        }
    }

    private String currentUpstream() {
        return PUBLIC_UPSTREAM;
    }

    private void checkConnection() {
        new Thread(() -> {
            long started = System.currentTimeMillis();
            String result;
            HttpURLConnection conn = null;
            try {
                String url = PUBLIC_UPSTREAM + "/api/health";
                if (accessToken != null && !accessToken.isEmpty()) {
                    url += "?k=" + Uri.encode(accessToken);
                }
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setRequestProperty("Accept", "application/json");
                int code = conn.getResponseCode();
                long ms = System.currentTimeMillis() - started;
                if (code == 200) {
                    result = "云端连接正常（HTTP 200，" + ms + "ms）";
                } else {
                    result = "云端返回 HTTP " + code + "（" + ms + "ms）";
                }
            } catch (Exception e) {
                String msg = e.getMessage();
                result = "连不上云端：" + (msg == null || msg.isEmpty() ? e.getClass().getSimpleName() : msg);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
            final String message = result;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                new AlertDialog.Builder(this)
                        .setTitle("连接自检")
                        .setMessage("数据服务器：" + PUBLIC_UPSTREAM + "\n\n" + message)
                        .setPositiveButton("知道了", null)
                        .show();
            });
        }, "connection-check").start();
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(Menu.NONE, MENU_REFRESH, 1, "刷新");
        menu.add(Menu.NONE, MENU_CHECK, 2, "连接自检");
        menu.add(Menu.NONE, MENU_UPDATE, 3, "检查更新");
        return super.onCreateOptionsMenu(menu);
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        switch (item.getItemId()) {
            case MENU_REFRESH:
                if (webView != null) {
                    webView.reload();
                }
                return true;
            case MENU_CHECK:
                checkConnection();
                return true;
            case MENU_UPDATE:
                triggerWebUpdateCheck(true);
                return true;
            default:
                return super.onOptionsItemSelected(item);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (server != null) {
            server.close();
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
