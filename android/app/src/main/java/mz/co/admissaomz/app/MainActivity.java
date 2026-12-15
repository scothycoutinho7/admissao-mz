package mz.co.admissaomz.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.*;
import android.text.style.ForegroundColorSpan;
import android.view.*;
import android.widget.*;

import java.io.IOException;
import java.util.*;

public final class MainActivity extends Screen {
    private static final int HOME = 0, SUBJECTS = 1, PROGRESS = 2, QUESTION = 3, SUMMARY = 4;
    private static final int[] ICONS = {R.drawable.ic_paper, R.drawable.ic_bolt, R.drawable.ic_book,
        R.drawable.ic_chart, R.drawable.ic_school, R.drawable.ic_medal};
    private static final int[] COLORS = {BLUE, 0xffa15a09, TEAL, 0xff7054ae, 0xff146590, 0xffa53d60};
    private static final int[] PASTELS = {0xffe4efff, 0xfffff2d8, MINT, 0xfff0eaff, 0xffe6f6fc, 0xffffe9ee};
    private final Random random = new Random();
    private Practice game;
    private SharedPreferences prefs;
    private int page, origin;
    private LinearLayout content;
    private ScrollView scroll;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            game = new Practice(getAssets().open("treino.txt"));
        } catch (IOException e) {
            throw new IllegalStateException("Conteúdo em falta", e);
        }
        prefs = getSharedPreferences("practice", MODE_PRIVATE);
        game.load(prefs.getString("session", null));
        int target = HOME;
        if (state != null) {
            origin = state.getInt("origin", HOME);
            target = state.getInt("page", HOME);
            if ((target == QUESTION && !game.active()) || (target == SUMMARY && !game.finished())) target = HOME;
        }
        show(target);
        if (state != null) {
            int y = state.getInt("y");
            scroll.post(() -> scroll.scrollTo(0, y));
        }
    }
    @Override protected void onSaveInstanceState(Bundle out) {
        out.putInt("page", page);
        out.putInt("origin", origin);
        out.putInt("y", scroll.getScrollY());
        super.onSaveInstanceState(out);
    }
    private void save() { prefs.edit().putString("session", game.save()).apply(); }
    private void online(Portal item) {
        startActivity(new Intent(this, PortalActivity.class).putExtra("section", item.ordinal()));
    }

    private void show(int target) {
        page = target;
        root.removeAllViews();
        boolean study = page == QUESTION || page == SUMMARY;
        if (study) {
            String title = page == SUMMARY ? "Correcção do treino" : "Treino no aparelho";
            LinearLayout head = bar(title, this::back);
            if (page == QUESTION) {
                TextView mark = label((game.position + 1) + " / " + game.round.size(), 15, TEAL, true);
                pad(mark, 12, 5);
                head.addView(mark);
            }
            add(root, head);
        }
        scroll = new ScrollView(this);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setFillViewport(true);
        root.addView(scroll, new LinearLayout.LayoutParams(MATCH, 0, 1f));
        content = column();
        int side = Math.max(width() < 350 ? 14 : 20, (width() - (study ? 620 : 780)) / 2);
        content.setPadding(dp(side), dp(study ? 18 : 8), dp(side), dp(24));
        scroll.addView(content, MATCH, WRAP);
        if (!study) header();
        switch (page) {
            case SUBJECTS: subjects(); break;
            case PROGRESS: progress(); break;
            case QUESTION: question(); break;
            case SUMMARY: summary(); break;
            default: home();
        }
        if (!study) nav();
        scroll.scrollTo(0, 0);
    }

    private void header() {
        LinearLayout top = row();
        add(content, top);
        top.addView(icon(R.drawable.launcher, 0), dp(44), dp(44));
        gap(top, 9);
        SpannableString branding = new SpannableString("Admissão MZ");
        branding.setSpan(new ForegroundColorSpan(TEAL), 9, 11, 0);
        flex(top, label(branding, width() < 350 ? 20 : 22, NAVY, true));
        ImageView profile = action(R.drawable.ic_user, "Abrir a minha conta online", () -> online(Portal.ACCOUNT));
        profile.setBackground(rect(WHITE, 24, LINE));
        top.addView(profile, dp(48), dp(48));
        gap(content, 14);
    }

    private void nav() {
        View line = new View(this);
        line.setBackgroundColor(LINE);
        root.addView(line, MATCH, dp(1));
        LinearLayout nav = row();
        nav.setBackgroundColor(WHITE);
        pad(nav, Math.max(5, (width() - 640) / 2), 6);
        add(root, nav);
        int[] icons = { R.drawable.ic_home, R.drawable.ic_target, R.drawable.ic_chart };
        String[] labels = {"Início", "Praticar", "Progresso"};
        for (int i = 0; i < icons.length; i++) {
            final int dest = i;
            boolean selected = page == i;
            int tint = selected ? TEAL : MUTED;
            LinearLayout b = column();
            b.setGravity(Gravity.CENTER);
            pad(b, 2, 5);
            b.setMinimumHeight(dp(52));
            flex(nav, b);
            ImageView glyph = icon(icons[i], tint);
            glyph.setPadding(dp(12), dp(3), dp(12), dp(3));
            if (selected) glyph.setBackground(rect(MINT, 18, 0));
            b.addView(glyph, dp(52), dp(28));
            gap(b, 2);
            TextView caption = label(labels[i], 12, tint, selected);
            caption.setGravity(Gravity.CENTER);
            b.addView(caption);
            b.setSelected(selected);
            tap(b, WHITE, 12, 0, () -> show(dest));
        }
    }

    private LinearLayout card(int horizontal, int vertical) {
        LinearLayout box = column();
        box.setBackground(rect(WHITE, 18, LINE));
        pad(box, horizontal, vertical);
        add(content, box);
        return box;
    }
    private void heading(String name, String desc) {
        add(content, label(name, 25, NAVY, true));
        gap(content, 6);
        add(content, label(desc, 15, MUTED, false));
        gap(content, 18);
    }
    private void tag(LinearLayout parent, String title, int color) {
        TextView tag = label(title, 11.5f, color, true);
        tag.setLetterSpacing(0.09f);
        parent.addView(tag);
    }
    private void hero() {
        boolean resume = game.active();
        LinearLayout tile = row();
        GradientDrawable shade = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xff123655, 0xff0c5668, 0xff057c78});
        shade.setCornerRadius(dp(22));
        tile.setBackground(shade);
        int edge = width() < 355 ? 15 : 20;
        tile.setPadding(dp(edge), dp(17), dp(5), dp(17));
        add(content, tile);
        LinearLayout copy = column();
        flex(tile, copy);
        tag(copy, "SEM INTERNET", 0xff85ead3);
        gap(copy, 8);
        add(copy, label(resume ? "Treino em curso" : "Treino rápido", width() < 380 ? 23 : 26, WHITE, true));
        gap(copy, 5);
        String detail = resume ? game.answers.size() + " de " + game.round.size() + " respondidas" : "5 perguntas · 5 disciplinas";
        add(copy, label(detail, 14, 0xffe1f6fb, false));
        gap(copy, 15);
        LinearLayout go = row();
        go.setMinimumHeight(dp(48));
        pad(go, 16, 10);
        go.addView(label(resume ? "Continuar" : "Começar", 15, NAVY, true));
        gap(go, 9);
        go.addView(icon(R.drawable.ic_right, NAVY), dp(20), dp(20));
        copy.addView(go, WRAP, WRAP);
        tap(go, WHITE, 14, 0, () -> {
            if (resume) openRound(); else begin(Practice.MIX);
        });
        if (!largeText() || width() >= 500) {
            int size = Math.max(80, Math.min(166, Math.round(width() * 0.33f)));
            if (width() < 350) size = 88;
            tile.addView(icon(R.drawable.hero, 0), dp(size), dp(Math.round(size * 1.07f)));
        }
    }

    private void home() {
        hero();
        gap(content, 21);
        LinearLayout heading = row();
        flex(heading, label("Área do estudante", 19, NAVY, true));
        TextView network = label("Com Internet", 12, TEAL, true);
        network.setBackground(rect(MINT, 14, 0));
        pad(network, 10, 5);
        heading.addView(network);
        add(content, heading);
        gap(content, 12);
        int columns = width() >= 680 && !largeText() ? 3 : (width() < 310 || largeText() ? 1 : 2);
        for (int start = 0; start < ICONS.length; start += columns) {
            LinearLayout line = row();
            line.setBaselineAligned(false);
            add(content, line);
            for (int i = start; i < start + columns; i++) {
                if (i > start) gap(line, 10);
                Portal item = Portal.values()[i];
                LinearLayout tile = column();
                tile.setGravity(Gravity.CENTER_VERTICAL);
                tile.setMinimumHeight(dp(83));
                pad(tile, 11, 9);
                ImageView glyph = icon(ICONS[i], COLORS[i]);
                glyph.setBackground(rect(PASTELS[i], 10, 0));
                pad(glyph, 7, 7);
                tile.addView(glyph, dp(34), dp(34));
                gap(tile, 8);
                add(tile, label(item.label, width() < 376 ? 14 : 15, NAVY, true));
                tap(tile, WHITE, 16, LINE, () -> online(item));
                flex(line, tile);
            }
            gap(content, 10);
        }
        gap(content, 5);
        LinearLayout more = row();
        pad(more, 13, 12);
        more.addView(icon(R.drawable.ic_globe, TEAL), dp(21), dp(21));
        gap(more, 10);
        flex(more, label("Abrir o portal Admissão MZ", 14, TEAL, true));
        more.addView(icon(R.drawable.ic_forward, TEAL), dp(19), dp(19));
        more.setMinimumHeight(dp(48));
        tap(more, 0xffe8f5f3, 14, 0, () -> online(Portal.SITE));
        add(content, more);
    }

    private void subjects() {
        heading("Escolha o seu treino", "Exercícios originais com explicação. Pode praticar sem Internet. As provas oficiais estão em Exames.");
        if (game.active()) {
            add(content, button("Continuar o treino", true, this::openRound));
            gap(content, 10);
        }
        add(content, button("Misturar 5 disciplinas", !game.active(), () -> begin(Practice.MIX)));
        gap(content, 22);
        add(content, label("Por disciplina", 19, NAVY, true));
        gap(content, 12);
        int index = 0;
        for (String key : game.subjects.keySet()) {
            int tone = index++ % COLORS.length;
            String subject = game.subjects.get(key);
            LinearLayout line = row();
            pad(line, 14, 12);
            TextView badge = label(subject.substring(0, 2), 16, COLORS[tone], true);
            badge.setBackground(rect(PASTELS[tone], 12, 0));
            badge.setGravity(Gravity.CENTER);
            line.addView(badge, dp(40), dp(40));
            gap(line, 12);
            LinearLayout body = column();
            flex(line, body);
            add(body, label(subject, 16, NAVY, true));
            gap(body, 3);
            add(body, label("5 perguntas", 13, MUTED, false));
            line.addView(icon(R.drawable.ic_forward, MUTED), dp(20), dp(20));
            tap(line, WHITE, 14, LINE, () -> begin(key));
            add(content, line);
            gap(content, 8);
        }
    }

    private void begin(String topic) {
        if (game.active() && game.answers.size() < game.round.size()) {
            new AlertDialog.Builder(this).setTitle("Começar outro treino?")
                .setMessage("Ao começar, perde as respostas do treino em curso. Os treinos já concluídos ficam guardados.")
                .setPositiveButton("Começar outro", (d, w) -> start(topic))
                .setNegativeButton("Cancelar", null).show();
        } else start(topic);
    }
    private void start(String topic) {
        game.start(topic, random);
        save();
        openRound();
    }
    private void openRound() {
        if (page < QUESTION) origin = page;
        show(QUESTION);
    }

    private View meter(int value, int total) {
        LinearLayout track = row();
        track.setBackground(rect(LINE, 5, 0));
        track.setWeightSum(Math.max(1, total));
        if (value > 0) {
            View fill = new View(this);
            fill.setBackground(rect(TEAL, 5, 0));
            track.addView(fill, new LinearLayout.LayoutParams(0, MATCH, value));
        }
        return track;
    }

    private String choice(Practice.Question item, int index) {
        return "ABCD".substring(index, index + 1) + ". " + item.choices[index];
    }
    private void question() {
        final int at = game.position;
        Practice.Question q = game.round.get(at);
        boolean answered = game.answered();
        content.addView(meter(game.answers.size(), game.round.size()), MATCH, dp(6));
        gap(content, 20);
        tag(content, game.subjects.get(q.subject).toUpperCase(Locale.ROOT), TEAL);
        gap(content, 10);
        add(content, label(q.text, 20, NAVY, true));
        gap(content, 20);
        for (int i = 0; i < q.choices.length; i++) {
            int selectedIndex = i;
            boolean correct = answered && i == q.correct;
            boolean wrong = answered && game.answers.get(at) == i && !correct;
            int tint = correct ? TEAL : wrong ? RED : NAVY;
            LinearLayout tile = row();
            tile.setMinimumHeight(dp(58));
            pad(tile, 12, 11);
            TextView letter = label("ABCD".substring(i, i + 1), 15, (correct || wrong) ? WHITE : NAVY, true);
            letter.setGravity(Gravity.CENTER);
            letter.setBackground(rect((correct || wrong) ? tint : BG, 10, 0));
            tile.addView(letter, dp(34), dp(34));
            gap(tile, 12);
            flex(tile, label(q.choices[i], 16, tint, correct || wrong));
            if (answered) {
                tile.setBackground(rect(correct ? MINT : wrong ? 0xffffeeee : WHITE, 15, correct || wrong ? tint : LINE));
                if (correct || wrong) {
                    gap(tile, 6);
                    tile.addView(icon(correct ? R.drawable.ic_check : R.drawable.ic_close, tint), dp(22), dp(22));
                }
            } else {
                tap(tile, WHITE, 15, LINE, () -> {
                    if (game.position != at || game.answered()) return;
                    game.answer(selectedIndex);
                    save();
                    show(QUESTION);
                });
            }
            add(content, tile);
            gap(content, 10);
        }
        if (answered) {
            gap(content, 6);
            boolean right = game.right(at);
            LinearLayout tip = card(16, 16);
            add(tip, label(right ? "Resposta certa!" : "Resposta correcta", 17, right ? TEAL : NAVY, true));
            if (!right) {
                gap(tip, 5);
                add(tip, label(choice(q, q.correct), 16, TEAL, true));
            }
            gap(tip, 9);
            add(tip, label(q.explanation, 16, NAVY, false));
            gap(content, 15);
            add(content, button(at + 1 == game.round.size() ? "Ver resultado" : "Pergunta seguinte", true, () -> {
                if (game.position != at) return;
                game.advance();
                save();
                show(game.finished() ? SUMMARY : QUESTION);
            }));
            ScrollView current = scroll;
            current.post(() -> {
                if (scroll == current) current.scrollTo(0, Math.min(tip.getTop() - dp(12),
                        Math.max(0, content.getHeight() - current.getHeight())));
            });
        } else {
            gap(content, 6);
            add(content, label("Toque numa alínea para ver a explicação.", 14, MUTED, false));
        }
    }

    private void summary() {
        LinearLayout block = card(18, 18);
        tag(block, "TREINO CONCLUÍDO", TEAL);
        gap(block, 8);
        int hits = game.hits(), size = game.round.size();
        add(block, label("Acertou " + hits + " em " + size, 28, NAVY, true));
        gap(block, 12);
        block.addView(meter(hits, size), MATCH, dp(7));
        gap(block, 12);
        add(block, label("Resultado guardado neste aparelho.", 14, MUTED, false));
        gap(content, 15);
        if (hits < size) {
            add(content, button("Repetir as que errei", true, () -> start(Practice.RETRY)));
            gap(content, 10);
        }
        add(content, button("Escolher outro treino", hits == size, () -> show(SUBJECTS)));
        gap(content, 20);
        add(content, label("Rever as respostas", 20, NAVY, true));
        gap(content, 12);
        for (int i = 0; i < size; i++) {
            Practice.Question q = game.round.get(i);
            LinearLayout review = card(16, 16);
            boolean right = game.right(i);
            tag(review, (i + 1) + "  ·  " + (right ? "CERTA" : "ERRADA"), right ? TEAL : RED);
            gap(review, 8);
            add(review, label(q.text, 16, NAVY, true));
            gap(review, 9);
            if (!right) {
                add(review, label("Escolheu " + choice(q, game.answers.get(i)), 15, RED, false));
                gap(review, 6);
            }
            add(review, label(choice(q, q.correct), 16, TEAL, true));
            gap(review, 8);
            add(review, label(q.explanation, 15, MUTED, false));
            gap(content, 12);
        }
        add(content, button("Ver progresso", true, () -> show(PROGRESS)));
    }

    private void progress() {
        heading("O meu progresso", "Só os treinos concluídos neste aparelho entram nestas contas. Os resultados do portal ficam na sua conta.");
        Practice.Score score = game.overall();
        if (score.total == 0) {
            LinearLayout empty = card(18, 20);
            add(empty, label("Ainda sem treinos concluídos", 18, NAVY, true));
            gap(empty, 9);
            add(empty, label("Responda a um treino para descobrir que disciplinas precisa de rever.", 15, MUTED, false));
            gap(empty, 16);
            add(empty, button(game.active() ? "Continuar o treino" : "Escolher um treino", true, () -> {
                if (game.active()) openRound(); else show(SUBJECTS);
            }));
        } else {
            LinearLayout summary = card(17, 18);
            tag(summary, game.completed == 1 ? "1 TREINO" : game.completed + " TREINOS", TEAL);
            gap(summary, 8);
            add(summary, label(score.percent() + "% de acertos", 26, NAVY, true));
            gap(summary, 6);
            add(summary, label(score.hits + " em " + score.total + " perguntas, incluindo repetições", 14, MUTED, false));
            gap(summary, 16);
            String lowest = null;
            for (String key : game.subjects.keySet()) {
                Practice.Score s = game.scores.get(key);
                if (s.total == 0) continue;
                LinearLayout line = row();
                flex(line, label(game.subjects.get(key), 15, NAVY, true));
                line.addView(label(s.hits + " / " + s.total, 14, MUTED, false));
                add(summary, line);
                gap(summary, 7);
                summary.addView(meter(s.hits, s.total), MATCH, dp(6));
                gap(summary, 13);
                if (s.hits < s.total && (lowest == null || s.percent() < game.scores.get(lowest).percent())) lowest = key;
            }
            final String next = lowest;
            if (next != null) {
                add(summary, label("Sugestão de revisão", 14, MUTED, true));
                gap(summary, 7);
                add(summary, button("Praticar " + game.subjects.get(next), true, () -> begin(next)));
                gap(summary, 7);
                add(summary, button("Abrir guião de estudo online", false, () -> online(Portal.STUDY)));
            }
            if (game.finished()) {
                gap(content, 12);
                add(content, button("Rever o último treino", false, () -> { origin = PROGRESS; show(SUMMARY); }));
            } else if (game.active()) {
                gap(content, 12);
                add(content, button("Continuar o treino", true, this::openRound));
            }
        }
        gap(content, 12);
        add(content, button("Ver resultados do portal", false, () -> online(Portal.RESULTS)));
        if (game.active() || score.total > 0) {
            gap(content, 12);
            TextView clear = button("Apagar progresso local", false, this::clear);
            clear.setTextColor(RED);
            add(content, clear);
        }
    }

    private void clear() {
        new AlertDialog.Builder(this).setTitle("Apagar os treinos deste aparelho?")
            .setMessage("Perderá as respostas locais e as estatísticas de treino. A sua conta e os resultados do portal serão preservados.")
            .setNegativeButton("Cancelar", null).setPositiveButton("Apagar", (d, w) -> {
                game.reset();
                save();
                show(PROGRESS);
            }).show();
    }
    @Override void back() {
        if (page == HOME) finish();
        else {
            if (page == QUESTION && game.answers.size() == game.round.size()) {
                game.advance();
                save();
            }
            show(page == QUESTION || page == SUMMARY ? origin : HOME);
        }
    }
}
