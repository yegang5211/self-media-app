package com.yegan.mediamobile;

import android.app.ActionBar;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Menu;
import android.view.MenuItem;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 「运营手机版」外壳：直接加载腾讯云公网网页版。
 * 页面功能更新部署到云端后在 App 内刷新即可生效，不需要重新安装 APK。
 * 数据与页面都固定走腾讯云公网 HTTPS 入口，不依赖本机电脑，也不需要手机开 VPN。
 */
public class MainActivity extends Activity {
    private static final String PUBLIC_UPSTREAM = "https://orca-cloud.tail98b882.ts.net";

    private static final int MENU_REFRESH = 1;
    private static final int MENU_CHECK = 2;
    private static final int MENU_UPDATE = 3;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 60000;

    private WebView webView;
    private String accessToken;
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
        } catch (Exception e) {
            accessToken = "";
        }
        if (accessToken == null || accessToken.isEmpty()) {
            showFatal("缺少访问口令，无法打开云端网页版。");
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
        CookieManager.getInstance().setAcceptCookie(true);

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
        setContentView(webView);
        webView.loadUrl(entryUrl());
    }

    private void showFatal(String message) {
        TextView error = new TextView(this);
        int pad = dp(24);
        error.setPadding(pad, pad, pad, pad);
        error.setText(message);
        setContentView(error);
    }

    private String entryUrl() {
        return PUBLIC_UPSTREAM + "/?k=" + Uri.encode(accessToken);
    }

    private boolean handleNavigation(Uri uri) {
        String host = uri.getHost();
        String upstreamHost = Uri.parse(PUBLIC_UPSTREAM).getHost();
        if (host != null && upstreamHost != null && host.equalsIgnoreCase(upstreamHost)) {
            String path = uri.getPath() == null ? "/" : uri.getPath();
            if (path.startsWith("/files/")) {
                // 原文件交给系统浏览器/下载器，WebView 不能直接预览 docx、视频等
                openExternal(withToken(uri));
                return true;
            }
            return false;
        }
        openExternal(uri.toString());
        return true;
    }

    private String withToken(Uri uri) {
        Uri.Builder builder = uri.buildUpon();
        if (accessToken != null && !accessToken.isEmpty() && uri.getQueryParameter("k") == null) {
            builder.appendQueryParameter("k", accessToken);
        }
        return builder.build().toString();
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

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady && webView != null) {
            webView.postDelayed(this::triggerWebResumeTasks, 600);
        }
    }

    private void triggerWebResumeTasks() {
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
                "(function(){ if (window.__smRefreshIfDue) window.__smRefreshIfDue(); if (window.__smCheckUpdate) window.__smCheckUpdate(false); return 'ok'; })()",
                null);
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

    private void checkConnection() {
        new Thread(() -> {
            long started = System.currentTimeMillis();
            String result;
            HttpURLConnection conn = null;
            try {
                String url = PUBLIC_UPSTREAM + "/api/health?k=" + Uri.encode(accessToken);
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
                        .setMessage("网页地址：" + PUBLIC_UPSTREAM + "\n\n" + message)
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
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
