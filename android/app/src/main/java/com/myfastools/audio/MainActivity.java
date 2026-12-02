package com.myfastools.audio;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.stream.Collectors;

public final class MainActivity extends Activity {
    private static final String HOME = "https://audio.myfastools.com/";
    private static final int MICROPHONE = 1, PICK_FILE = 2, SAVE_FILE = 3;
    private static final int MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;
    private WebView web;
    private LinearLayout errorPanel;
    private PermissionRequest microphoneRequest;
    private ValueCallback<Uri[]> fileCallback;
    private WebMessagePort downloadPort;
    private byte[] pendingDownload;
    private String shellScript;

    private static boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
            && "audio.myfastools.com".equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443)
            && uri.getUserInfo() == null;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                getAssets().open("webview.js"), StandardCharsets.UTF_8))) {
            shellScript = reader.lines().collect(Collectors.joining("\n"));
        } catch (java.io.IOException error) {
            throw new IllegalStateException("Missing WebView integration", error);
        }
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16, 24, 39));
        // Target 36 is edge-to-edge; keep controls clear of status, navigation and keyboard insets.
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new FrameLayout.LayoutParams(-1, 6));
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(android.view.Gravity.CENTER);
        errorPanel.setPadding(32, 32, 32, 32);
        errorPanel.setBackgroundColor(Color.rgb(16, 24, 39));
        TextView message = new TextView(this);
        message.setText("暂时无法打开 Audio Science\n请检查网络后重试");
        message.setTextColor(Color.WHITE);
        message.setGravity(android.view.Gravity.CENTER);
        errorPanel.addView(message);
        Button retry = new Button(this);
        retry.setText("重新加载");
        retry.setOnClickListener(view -> web.loadUrl(HOME));
        errorPanel.addView(retry);
        errorPanel.setVisibility(View.GONE);
        root.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // The native file picker does not preserve the WebView's transient user gesture.
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (trusted(request.getUrl())) return false;
                if (request.isForMainFrame()) openExternal(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                closeDownloadPort();
                denyPendingMicrophone();
                errorPanel.setVisibility(View.GONE);
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!trusted(Uri.parse(url)) || errorPanel.getVisibility() == View.VISIBLE) return;
                view.evaluateJavascript(shellScript, ignored -> {
                    if (isDestroyed() || !trusted(Uri.parse(web.getUrl()))) return;
                    closeDownloadPort();
                    WebMessagePort[] ports = web.createWebMessageChannel();
                    downloadPort = ports[0];
                    downloadPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                        @Override public void onMessage(WebMessagePort port, WebMessage message) {
                            if (port == downloadPort) saveBlob(message.getData());
                        }
                    });
                    web.postWebMessage(new WebMessage("audio-science-download-port",
                        new WebMessagePort[]{ports[1]}), Uri.parse(HOME));
                });
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) errorPanel.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) errorPanel.setVisibility(View.VISIBLE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value == 100 ? View.GONE : View.VISIBLE);
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!trusted(request.getOrigin()) || !trusted(Uri.parse(web.getUrl()))
                        || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    request.deny();
                    return;
                }
                denyPendingMicrophone();
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    microphoneRequest = request;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MICROPHONE);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (microphoneRequest == request) microphoneRequest = null;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(intent, PICK_FILE);
                } catch (ActivityNotFoundException error) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                    toast("没有可用的文件选择器");
                }
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            if (url.startsWith("blob:")) toast("请重新点击页面中的下载按钮");
            else openExternal(Uri.parse(url));
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::goBack);
        }
        web.loadUrl(HOME);
    }

    private void saveBlob(String payload) {
        if (pendingDownload != null) { toast("请先完成当前文件的保存"); return; }
        try {
            if (payload == null || payload.length() > MAX_DOWNLOAD_BYTES * 4 / 3 + 4096) {
                throw new IllegalArgumentException("文件过大");
            }
            JSONObject file = new JSONObject(payload);
            byte[] bytes = Base64.decode(file.getString("data"), Base64.DEFAULT);
            if (bytes.length > MAX_DOWNLOAD_BYTES) throw new IllegalArgumentException("文件过大");
            String name = file.optString("name", "audio-science-download")
                .replaceAll("[\\\\/\\p{Cntrl}]", "_");
            if (name.length() > 128) name = name.substring(0, 128);
            String mime = file.optString("type", "application/octet-stream").split(";", 2)[0];
            if (!mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) mime = "application/octet-stream";
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mime);
            intent.putExtra(Intent.EXTRA_TITLE, name);
            pendingDownload = bytes;
            startActivityForResult(intent, SAVE_FILE);
        } catch (Exception error) {
            pendingDownload = null;
            toast("无法保存文件，请重试");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != MICROPHONE || microphoneRequest == null) return;
        PermissionRequest request = microphoneRequest;
        microphoneRequest = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED
                && trusted(Uri.parse(web.getUrl())) && trusted(request.getOrigin())) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            request.deny();
            toast("麦克风权限未开启，可以重新开始采集后授权");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK_FILE && fileCallback != null) {
            Uri[] files = WebChromeClient.FileChooserParams.parseResult(result, data);
            if (files != null && Arrays.stream(files).anyMatch(uri -> !"content".equals(uri.getScheme()))) files = null;
            fileCallback.onReceiveValue(files);
            fileCallback = null;
        } else if (code == SAVE_FILE) {
            byte[] bytes = pendingDownload;
            pendingDownload = null;
            Uri uri = data == null ? null : data.getData();
            if (result != RESULT_OK || bytes == null || uri == null || !"content".equals(uri.getScheme())) return;
            new Thread(() -> {
                try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
                    if (output == null) throw new java.io.IOException("No output stream");
                    output.write(bytes);
                    runOnUiThread(() -> toast("文件已保存"));
                } catch (java.io.IOException error) {
                    runOnUiThread(() -> toast("保存失败，请重试"));
                }
            }, "audio-science-save").start();
        }
    }

    private void openExternal(Uri uri) {
        if (!"https".equals(uri.getScheme())) { toast("不支持此链接"); return; }
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (ActivityNotFoundException error) { toast("没有可用的浏览器"); }
    }

    private void denyPendingMicrophone() {
        if (microphoneRequest != null) { microphoneRequest.deny(); microphoneRequest = null; }
    }

    private void closeDownloadPort() {
        if (downloadPort != null) { downloadPort.close(); downloadPort = null; }
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }
    private void goBack() { if (web.canGoBack()) web.goBack(); else finish(); }
    // API 33+ uses OnBackInvokedDispatcher above; this fallback serves API 26–32 only.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { goBack(); }

    @Override protected void onPause() {
        web.evaluateJavascript("window.__audioSciencePause?.()", null);
        web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            web.evaluateJavascript("window.__audioScienceResume?.()", null);
        }
    }

    @Override protected void onDestroy() {
        denyPendingMicrophone();
        closeDownloadPort();
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        pendingDownload = null;
        web.stopLoading();
        web.destroy();
        super.onDestroy();
    }
}
