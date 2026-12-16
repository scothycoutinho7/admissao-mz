package mz.co.admissaomz.app;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.*;
import android.widget.*;

@SuppressWarnings("deprecation")
abstract class Screen extends Activity {
    static final int MATCH = -1, WRAP = -2;
    static final int NAVY = 0xff12344b, TEAL = 0xff00776e, MUTED = 0xff536d7c,
            MINT = 0xffdff6ef, BG = 0xfff5f8fb, WHITE = Color.WHITE,
            LINE = 0xffdce7ed, BLUE = 0xff225b98, RED = 0xffab343b;
    LinearLayout root;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = column();
        root.setBackgroundColor(BG);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            root.post(() -> {
                WindowInsetsController bars = root.getWindowInsetsController();
                int light = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                if (bars != null) bars.setSystemBarsAppearance(light, light);
            });
            root.setOnApplyWindowInsetsListener((v, window) -> {
                android.graphics.Insets i = window.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
    }

    abstract void back();
    @Override public void onBackPressed() { back(); }
    int dp(int value) { return Math.round(getResources().getDisplayMetrics().density * value); }
    int width() { return getResources().getConfiguration().screenWidthDp; }
    boolean largeText() { return getResources().getConfiguration().fontScale > 1.24f; }

    LinearLayout column() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }
    LinearLayout row() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        return box;
    }
    void pad(View v, int h, int y) { v.setPadding(dp(h), dp(y), dp(h), dp(y)); }
    void add(LinearLayout box, View v) { box.addView(v, MATCH, WRAP); }
    void flex(LinearLayout box, View v) {
        box.addView(v, new LinearLayout.LayoutParams(0, WRAP, 1f));
    }
    void gap(LinearLayout box, int n) { box.addView(new Space(this), dp(n), dp(n)); }
    GradientDrawable rect(int color, int radius, int border) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(radius));
        d.setColor(color);
        if (border != 0) d.setStroke(Math.max(1, dp(1)), border);
        return d;
    }
    void tap(View view, int color, int radius, int border, Runnable task) {
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(0x291c8b91),
                rect(color, radius, border), rect(WHITE, radius, 0)));
        view.setFocusable(true);
        view.setOnClickListener(v -> task.run());
    }
    TextView label(CharSequence value, float size, int color, boolean bold) {
        TextView text = new TextView(this);
        text.setText(value);
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        text.setTextColor(color);
        text.setIncludeFontPadding(false);
        text.setLineSpacing(dp(1), 1.02f);
        if (bold) text.setTypeface(Typeface.DEFAULT_BOLD);
        return text;
    }
    ImageView icon(int id, int color) {
        ImageView image = new ImageView(this);
        image.setImageResource(id);
        if (color != 0) image.setColorFilter(color);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return image;
    }
    ImageView action(int id, String description, Runnable task) {
        ImageView v = icon(id, NAVY);
        v.setContentDescription(description);
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        pad(v, 12, 12);
        tap(v, Color.TRANSPARENT, 24, 0, task);
        return v;
    }
    TextView button(String text, boolean primary, Runnable clicked) {
        TextView b = label(text, 16, primary ? WHITE : TEAL, true);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(50));
        pad(b, 16, 13);
        tap(b, primary ? TEAL : WHITE, 14, primary ? 0 : LINE, clicked);
        return b;
    }
    LinearLayout bar(String title, Runnable back) {
        return bar(label(title, 18, NAVY, true), back);
    }
    LinearLayout bar(TextView title, Runnable back) {
        LinearLayout line = row();
        line.setBackgroundColor(WHITE);
        pad(line, 6, 4);
        line.addView(action(R.drawable.ic_back, "Voltar", back), dp(48), dp(48));
        gap(line, 4);
        flex(line, title);
        return line;
    }
}
