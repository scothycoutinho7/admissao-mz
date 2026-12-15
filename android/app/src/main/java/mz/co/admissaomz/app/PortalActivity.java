package mz.co.admissaomz.app;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import android.widget.*;

import java.io.ByteArrayInputStream;

/** The only screen that needs a connection. Credentials stay in the first-party website. */
public final class PortalActivity extends Screen {
    private WebView web;
    private ProgressBar progress;
    private FrameLayout viewport;
    private LinearLayout error;
    private TextView message;
    private Portal section;
    private String retry;
    private boolean loginSeen;
    private boolean failed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int index = getIntent().getIntExtra("section", -1);
        if (index < 0 || index >= Portal.values().length) { finish(); return; }
        section = Portal.values()[index];
        retry = section.url;
        LinearLayout title = bar(section.label, this::back);
        title.addView(action(R.drawable.ic_globe, "Abrir esta secção no navegador",
                () -> external(Uri.parse(section.url))), dp(48), dp(48));
        title.addView(action(R.drawable.ic_home, "Voltar ao início da aplicação", this::leave), dp(48), dp(48));
        add(root, title);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, MATCH, dp(3));
        viewport = new FrameLayout(this);
        root.addView(viewport, new LinearLayout.LayoutParams(MATCH, 0, 1f));
        error = column();
        pad(error, 22, 24);
        add(error, label("Área online", 24, NAVY, true));
        gap(error, 14);
        message = label("", 16, MUTED, false);
        add(error, message);
        gap(error, 20);
        add(error, button("Tentar de novo", true, this::connect));
        gap(error, 10);
        add(error, button("Abrir no navegador", false, () -> external(Uri.parse(section.url))));
        gap(error, 10);
        add(error, button("Voltar à aplicação", false, this::finish));
        ScrollView container = new ScrollView(this);
        container.addView(error);
        viewport.addView(container);
        connect();
    }

    @SuppressWarnings("deprecation")
    private void connect() {
        failed = false;
        try {
            if (web == null) {
                web = new WebView(this);
                WebSettings s = web.getSettings();
                s.setAllowFileAccess(false);
                s.setAllowContentAccess(false);
                s.setAllowFileAccessFromFileURLs(false);
                s.setAllowUniversalAccessFromFileURLs(false);
                s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setJavaScriptCanOpenWindowsAutomatically(false);
                s.setSupportMultipleWindows(false);
                s.setBuiltInZoomControls(true);
                s.setDisplayZoomControls(false);
                CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
                web.setWebViewClient(new Site());
                web.setWebChromeClient(new WebChromeClient() {
                    @Override public void onProgressChanged(WebView view, int value) {
                        progress.setProgress(value);
                        progress.setVisibility(value < 100 && !failed ? View.VISIBLE : View.INVISIBLE);
                    }
                });
                web.setDownloadListener((address, agent, disposition, mime, length) -> {
                    Uri uri = Uri.parse(address);
                    if ("https".equalsIgnoreCase(uri.getScheme())) external(uri);
                    else Toast.makeText(this, "Para transferir este ficheiro, entre no portal pelo navegador.", Toast.LENGTH_LONG).show();
                });
                viewport.addView(web, MATCH, MATCH);
            }
            error.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            web.loadUrl(retry);
        } catch (RuntimeException providerError) {
            showError("Não foi possível iniciar o leitor do portal. Actualize o Android System WebView ou abra o site no navegador.");
        }
    }

    private void showError(String reason) {
        if (isFinishing() || isDestroyed()) return;
        failed = true;
        progress.setVisibility(View.INVISIBLE);
        if (web != null) web.setVisibility(View.GONE);
        message.setText(reason);
        error.setVisibility(View.VISIBLE);
    }

    private void external(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, "Nenhuma aplicação disponível para abrir a ligação.", Toast.LENGTH_LONG).show();
        }
    }

    private final class Site extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView page, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (Portal.path(uri.toString()) != null) return false;
            String scheme = uri.getScheme();
            if (request.isForMainFrame() && request.hasGesture() &&
                    ("https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme))) external(uri);
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            if (req.isForMainFrame() && Portal.path(req.getUrl().toString()) == null) {
                return new WebResourceResponse("text/plain","UTF-8", new ByteArrayInputStream(new byte[0]));
            }
            return null;
        }

        @Override public void onPageStarted(WebView page, String url, Bitmap icon) {
            if (Portal.path(url) == null) {
                page.stopLoading();
                showError("Esta página está fora da Admissão MZ.");
                return;
            }
            retry = url;
        }

        @Override public void doUpdateVisitedHistory(WebView page, String url, boolean reload) {
            String path = Portal.path(url);
            if ("/login".equals(path)) loginSeen = true;
            if (loginSeen && section.resumeAfterLogin() && "/client/dashboard".equals(path)) {
                loginSeen = false;
                page.post(() -> {
                    if (page == web && !failed && "/client/dashboard".equals(Portal.path(page.getUrl())))
                        page.loadUrl(section.url);
                });
            }
        }

        @Override public void onReceivedError(WebView page, WebResourceRequest req, WebResourceError issue) {
            if (req.isForMainFrame()) showError("Não foi possível abrir a Admissão MZ. Verifique a ligação à Internet. O treino no aparelho continua disponível.");
        }
        @Override public void onReceivedHttpError(WebView page, WebResourceRequest req, WebResourceResponse error) {
            if (req.isForMainFrame()) showError("O portal não conseguiu servir esta página. Tente novamente dentro de alguns instantes.");
        }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (web == view) {
                viewport.removeView(view);
                web = null;
                view.destroy();
                showError("O leitor foi interrompido. Volte a abrir a página.");
            }
            return true;
        }
    }

    private boolean inExam() {
        String path = web == null ? null : Portal.path(web.getUrl());
        return path != null && path.matches("/client/exam/[^/]+/?");
    }
    private void leave() {
        if (inExam()) {
            new AlertDialog.Builder(this).setTitle("Sair da prova?")
                .setMessage("O tempo da prova pode continuar a contar no portal.")
                .setNegativeButton("Continuar a prova", null)
                .setPositiveButton("Sair", (d, w) -> finish()).show();
        } else finish();
    }
    @Override void back() {
        if (!failed && !inExam() && web != null && web.canGoBack()) web.goBack();
        else leave();
    }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onPause() { if (web != null) web.onPause(); super.onPause(); }
    @Override protected void onDestroy() {
        if (web != null) {
            viewport.removeView(web);
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
