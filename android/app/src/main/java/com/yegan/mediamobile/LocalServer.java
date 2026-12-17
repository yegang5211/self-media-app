package com.yegan.mediamobile;

import android.content.res.AssetManager;
import android.net.Uri;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

/**
 * 仅监听 127.0.0.1 的本地 HTTP 服务：
 * - 静态资源来自 APK 内 assets/dist（与 server/index.mjs 的路由规则一致）
 * - /api/ 与 /files/ 透传到当前配置的数据服务器
 */
public final class LocalServer {
    private static final int PREFERRED_PORT = 47831;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 120000;
    private static final Map<String, String> MIME = new HashMap<>();

    static {
        MIME.put("html", "text/html; charset=utf-8");
        MIME.put("js", "text/javascript; charset=utf-8");
        MIME.put("mjs", "text/javascript; charset=utf-8");
        MIME.put("css", "text/css; charset=utf-8");
        MIME.put("json", "application/json; charset=utf-8");
        MIME.put("webmanifest", "application/manifest+json; charset=utf-8");
        MIME.put("svg", "image/svg+xml; charset=utf-8");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff2", "font/woff2");
        MIME.put("txt", "text/plain; charset=utf-8");
    }

    private final AssetManager assets;
    private final String distDir;
    private final Supplier<String> upstream;
    private final String accessToken;
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "local-http-worker");
        t.setDaemon(true);
        return t;
    });
    private ServerSocket serverSocket;
    private volatile boolean running;

    public LocalServer(AssetManager assets, String distDir, Supplier<String> upstream, String accessToken) {
        this.assets = assets;
        this.distDir = distDir;
        this.upstream = upstream;
        this.accessToken = accessToken;
    }

    private String withTokenIfNeeded(String target) {
        if (accessToken == null || accessToken.isEmpty()) {
            return target;
        }
        return target + (target.indexOf('?') >= 0 ? "&" : "?") + "k=" + Uri.encode(accessToken);
    }

    public int start() throws IOException {
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        ServerSocket socket = null;
        try {
            socket = new ServerSocket();
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(loopback, PREFERRED_PORT), 64);
        } catch (IOException e) {
            closeQuietly(socket);
            socket = new ServerSocket(0, 64, loopback);
        }
        serverSocket = socket;
        running = true;
        Thread accept = new Thread(this::acceptLoop, "local-http-accept");
        accept.setDaemon(true);
        accept.start();
        return socket.getLocalPort();
    }

    public void close() {
        running = false;
        closeQuietly(serverSocket);
        pool.shutdownNow();
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = serverSocket.accept();
                pool.execute(() -> handle(client));
            } catch (IOException e) {
                if (!running) {
                    break;
                }
            } catch (RuntimeException e) {
                if (!running) {
                    break;
                }
            }
        }
    }

    private void handle(Socket socket) {
        try (Socket client = socket) {
            client.setSoTimeout(READ_TIMEOUT_MS);
            BufferedInputStream in = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }
            String[] parts = requestLine.split(" ");
            if (parts.length < 3) {
                sendText(out, 400, "Bad Request", "text/plain; charset=utf-8", "bad request", false, "");
                return;
            }
            String method = parts[0].toUpperCase(Locale.ROOT);
            String target = parts[1];

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int idx = line.indexOf(':');
                if (idx > 0) {
                    headers.put(line.substring(0, idx).trim().toLowerCase(Locale.ROOT),
                            line.substring(idx + 1).trim());
                }
            }

            byte[] body = null;
            String contentLength = headers.get("content-length");
            String transferEncoding = headers.get("transfer-encoding");
            if (contentLength != null) {
                int length = Integer.parseInt(contentLength);
                if (length > 0) {
                    body = readN(in, length);
                }
            } else if (transferEncoding != null
                    && transferEncoding.toLowerCase(Locale.ROOT).contains("chunked")) {
                body = readChunked(in);
            }

            String pathOnly = target;
            int query = target.indexOf('?');
            if (query >= 0) {
                pathOnly = target.substring(0, query);
            }

            if (pathOnly.startsWith("/api/") || pathOnly.startsWith("/files/")) {
                proxy(method, target, headers, body, out);
                return;
            }

            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendText(out, 405, "Method Not Allowed", "text/plain; charset=utf-8",
                        "method not allowed", false, "Allow: GET, HEAD\r\n");
                return;
            }
            serveStatic(method, pathOnly, out);
        } catch (Exception e) {
            // 连接级异常（对端关闭、请求格式错误）：直接结束这条连接
        }
    }

    private void serveStatic(String method, String rawPath, OutputStream out) throws IOException {
        String rel;
        try {
            rel = Uri.decode(rawPath);
        } catch (Exception e) {
            rel = null;
        }
        if (rel == null || rel.isEmpty()) {
            rel = "/";
        }
        if (rel.contains("..")) {
            sendText(out, 403, "Forbidden", "text/plain; charset=utf-8", "forbidden", false, "");
            return;
        }

        String assetPath = rel.startsWith("/") ? rel.substring(1) : rel;
        if (assetPath.isEmpty()) {
            assetPath = "index.html";
        }
        boolean hasExt = hasExtension(assetPath);
        if (!hasExt) {
            // SPA 路由回退到 index.html
            assetPath = "index.html";
        }

        byte[] data;
        try (InputStream input = assets.open(distDir + "/" + assetPath)) {
            data = readAll(input);
        } catch (IOException e) {
            sendText(out, 404, "Not Found", "text/plain; charset=utf-8", "not found",
                    "HEAD".equals(method), "");
            return;
        }

        String ext = extensionOf(assetPath);
        String mime = MIME.getOrDefault(ext, "application/octet-stream");
        String cache;
        if (assetPath.equals("sw.js") || assetPath.equals("index.html") || ext.equals("webmanifest")) {
            cache = "no-cache";
        } else if (assetPath.startsWith("assets/")) {
            cache = "public, max-age=31536000, immutable";
        } else {
            cache = "public, max-age=3600";
        }

        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 200 OK\r\n");
        head.append("Content-Type: ").append(mime).append("\r\n");
        head.append("Content-Length: ").append(data.length).append("\r\n");
        head.append("Cache-Control: ").append(cache).append("\r\n");
        head.append("X-Content-Type-Options: nosniff\r\n");
        head.append("Connection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        if (!"HEAD".equals(method)) {
            out.write(data);
        }
        out.flush();
    }

    private void proxy(String method, String target, Map<String, String> headers,
                       byte[] body, OutputStream out) throws IOException {
        String base = upstream.get();
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        HttpURLConnection conn = null;
        boolean responseStarted = false;
        try {
            conn = (HttpURLConnection) new URL(base + withTokenIfNeeded(target)).openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept-Encoding", "identity");
            String contentType = headers.get("content-type");
            if (contentType != null) {
                conn.setRequestProperty("Content-Type", contentType);
            }
            String accept = headers.get("accept");
            if (accept != null) {
                conn.setRequestProperty("Accept", accept);
            }
            if (body != null && !"GET".equals(method) && !"HEAD".equals(method)) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                try (OutputStream upOut = conn.getOutputStream()) {
                    upOut.write(body);
                }
            }

            int code = conn.getResponseCode();
            InputStream resp = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String upType = conn.getContentType();
            String upLength = conn.getHeaderField("Content-Length");
            String disposition = conn.getHeaderField("Content-Disposition");
            String reason = conn.getResponseMessage();
            if (reason == null || reason.isEmpty()) {
                reason = defaultReason(code);
            }

            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 ").append(code).append(' ').append(sanitize(reason)).append("\r\n");
            head.append("Content-Type: ")
                    .append(sanitize(upType != null ? upType : "application/octet-stream"))
                    .append("\r\n");
            if (upLength != null && !upLength.isEmpty()) {
                head.append("Content-Length: ").append(sanitize(upLength)).append("\r\n");
            }
            if (disposition != null && !disposition.isEmpty()) {
                head.append("Content-Disposition: ").append(sanitize(disposition)).append("\r\n");
            }
            head.append("Cache-Control: no-store\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            out.flush();
            responseStarted = true;

            if (!"HEAD".equals(method) && resp != null) {
                try (InputStream input = resp) {
                    copy(input, out);
                }
            }
            out.flush();
        } catch (Exception e) {
            if (!responseStarted) {
                String message = "{\"error\":\"数据服务器连不上：" + escapeJson(describe(e))
                        + "\",\"upstream\":\"" + escapeJson(base) + "\"}";
                sendText(out, 502, "Bad Gateway", "application/json; charset=utf-8",
                        message, "HEAD".equals(method), "");
            }
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String describe(Exception e) {
        String msg = e.getMessage();
        return msg == null || msg.isEmpty() ? e.getClass().getSimpleName() : msg;
    }

    private static void sendText(OutputStream out, int code, String reason, String type,
                                 String text, boolean head, String extraHeaders) {
        try {
            byte[] data = text.getBytes(StandardCharsets.UTF_8);
            StringBuilder headBuf = new StringBuilder();
            headBuf.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
            headBuf.append("Content-Type: ").append(type).append("\r\n");
            headBuf.append("Content-Length: ").append(data.length).append("\r\n");
            headBuf.append(extraHeaders);
            headBuf.append("Cache-Control: no-store\r\n");
            headBuf.append("Connection: close\r\n\r\n");
            out.write(headBuf.toString().getBytes(StandardCharsets.US_ASCII));
            if (!head) {
                out.write(data);
            }
            out.flush();
        } catch (IOException ignored) {
            // 对端已断开
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        while (true) {
            int b = in.read();
            if (b == -1) {
                return buf.size() == 0 ? null : buf.toString(StandardCharsets.ISO_8859_1);
            }
            if (b == '\n') {
                String line = buf.toString(StandardCharsets.ISO_8859_1);
                if (line.endsWith("\r")) {
                    line = line.substring(0, line.length() - 1);
                }
                return line;
            }
            buf.write(b);
        }
    }

    private static byte[] readN(InputStream in, int length) throws IOException {
        byte[] data = new byte[length];
        int offset = 0;
        while (offset < length) {
            int n = in.read(data, offset, length - offset);
            if (n < 0) {
                throw new IOException("unexpected end of stream");
            }
            offset += n;
        }
        return data;
    }

    private static byte[] readChunked(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        while (true) {
            String line = readLine(in);
            if (line == null) {
                break;
            }
            int semicolon = line.indexOf(';');
            if (semicolon >= 0) {
                line = line.substring(0, semicolon);
            }
            int size = Integer.parseInt(line.trim(), 16);
            if (size == 0) {
                while (true) {
                    String trailer = readLine(in);
                    if (trailer == null || trailer.isEmpty()) {
                        break;
                    }
                }
                break;
            }
            byte[] chunk = readN(in, size);
            out.write(chunk);
            readLine(in);
        }
        return out.toByteArray();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(in, out);
        return out.toByteArray();
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        int n;
        while ((n = in.read(buffer)) >= 0) {
            if (n > 0) {
                out.write(buffer, 0, n);
            }
        }
    }

    private static boolean hasExtension(String path) {
        int slash = path.lastIndexOf('/');
        String name = slash >= 0 ? path.substring(slash + 1) : path;
        return name.lastIndexOf('.') > 0;
    }

    private static String extensionOf(String path) {
        int dot = path.lastIndexOf('.');
        return dot >= 0 ? path.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
    }

    private static String sanitize(String value) {
        return value.replace("\r", " ").replace("\n", " ");
    }

    private static String escapeJson(String value) {
        StringBuilder sb = new StringBuilder(value.length() + 8);
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                    break;
            }
        }
        return sb.toString();
    }

    private static String defaultReason(int code) {
        switch (code) {
            case 200:
                return "OK";
            case 201:
                return "Created";
            case 204:
                return "No Content";
            case 301:
                return "Moved Permanently";
            case 302:
                return "Found";
            case 304:
                return "Not Modified";
            case 400:
                return "Bad Request";
            case 401:
                return "Unauthorized";
            case 403:
                return "Forbidden";
            case 404:
                return "Not Found";
            case 405:
                return "Method Not Allowed";
            case 500:
                return "Internal Server Error";
            case 502:
                return "Bad Gateway";
            case 503:
                return "Service Unavailable";
            default:
                return "Response";
        }
    }

    private static void closeQuietly(ServerSocket socket) {
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // 已关闭
            }
        }
    }
}
