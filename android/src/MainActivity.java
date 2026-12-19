package io.github.stdll00.remotebrowser.preview;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private WebView viewer;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            getWindow().getDecorView().setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        showAddress();
    }

    private int dp(int size) {
        return Math.round(getResources().getDisplayMetrics().density * size);
    }

    private void showAddress() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.rgb(16, 17, 22));
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setGravity(Gravity.CENTER_VERTICAL);
        form.setPadding(dp(28), dp(24), dp(28), dp(24));
        scroll.addView(form);
        TextView title = new TextView(this);
        title.setText("Remote Browser");
        title.setTextSize(30);
        title.setTextColor(Color.WHITE);
        form.addView(title);
        TextView help = new TextView(this);
        help.setText("Enter your trusted server address. Sign in on the server page. Use Back to change servers.");
        help.setPadding(0, dp(12), 0, dp(18));
        help.setTextSize(16);
        form.addView(help);
        EditText address = new EditText(this);
        address.setSingleLine();
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setHint("https://browser.example.org");
        address.setText(getPreferences(MODE_PRIVATE).getString("origin", ""));
        form.addView(address);
        Button connect = new Button(this);
        connect.setText("Connect");
        connect.setBackgroundColor(Color.rgb(188, 163, 255));
        connect.setTextColor(Color.rgb(28, 18, 56));
        connect.setOnClickListener(view -> {
            final String origin;
            try {
                origin = Gateway.origin(address.getText().toString());
            } catch (IllegalArgumentException invalid) {
                address.setError("Use https://host or https://host:port with no path or credentials");
                return;
            }
            getPreferences(MODE_PRIVATE).edit().putString("origin", origin).apply();
            open(origin);
        });
        form.addView(connect);
        setContentView(scroll);
    }

    private void open(String origin) {
        WebView web = new WebView(this);
        viewer = web;
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                return !origin.equals(url.getScheme() + "://" + url.getEncodedAuthority());
            }
        });
        setContentView(web);
        web.loadUrl(origin + "/");
    }

    private void closeViewer() {
        if (viewer == null) return;
        ((ViewGroup) viewer.getParent()).removeView(viewer);
        viewer.destroy();
        viewer = null;
    }

    @Override public void onBackPressed() {
        if (viewer == null) {
            super.onBackPressed();
            return;
        }
        closeViewer();
        showAddress();
    }

    @Override protected void onDestroy() {
        closeViewer();
        super.onDestroy();
    }
}
