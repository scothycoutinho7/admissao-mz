package mz.co.admissaomz.app;

import java.io.*;
import java.util.*;

/** A short, offline exercise. Official attempts belong exclusively to the website. */
final class Practice {
    static final int LENGTH = 5;
    static final String MIX = "mix", RETRY = "erros";

    static final class Question {
        final String id, subject, text, explanation;
        final String[] choices;
        final int correct;

        Question(String subject, String[] fields) {
            if (subject == null || fields.length != 8) throw new IllegalArgumentException("Pergunta incompleta");
            this.subject = subject;
            id = fields[0];
            text = fields[1];
            choices = Arrays.copyOfRange(fields, 2, 6);
            correct = "ABCD".indexOf(fields[6]);
            explanation = fields[7];
            if (fields[6].length() != 1 || correct < 0 || new HashSet<>(Arrays.asList(choices)).size() != 4)
                throw new IllegalArgumentException("Alíneas de " + id);
            for (String f : fields) if (f.trim().isEmpty()) throw new IllegalArgumentException(id);
        }
    }

    static final class Score {
        int hits, total;
        int percent() { return total == 0 ? 0 : Math.round(hits * 100f / total); }
        void add(boolean right) { total++; if (right) hits++; }
    }

    final Map<String, String> subjects = new LinkedHashMap<>();
    final Map<String, Question> bank = new LinkedHashMap<>();
    final Map<String, Score> scores = new LinkedHashMap<>();
    final List<Question> round = new ArrayList<>();
    final List<Integer> answers = new ArrayList<>();
    String topic = MIX;
    int position, completed;

    Practice(InputStream input) throws IOException {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(input, "UTF-8"))) {
            String subject = null;
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.trim().isEmpty()) continue;
                String[] fields = line.split("\\|", -1);
                if (line.startsWith("@")) {
                    subject = fields[0].substring(1);
                    subjects.put(subject, fields[1]);
                    scores.put(subject, new Score());
                } else {
                    Question q = new Question(subject, fields);
                    if (bank.put(q.id, q) != null) throw new IllegalArgumentException("ID repetido " + q.id);
                }
            }
        }
    }

    List<Question> questions(String key) {
        List<Question> result = new ArrayList<>();
        for (Question q : bank.values()) if (q.subject.equals(key)) result.add(q);
        return result;
    }

    boolean active() { return position < round.size(); }
    boolean answered() { return position < answers.size(); }
    boolean finished() { return !round.isEmpty() && position == round.size(); }
    boolean right(int i) { return round.get(i).correct == answers.get(i); }
    int hits() {
        int n = 0;
        for (int i = 0; i < answers.size(); i++) if (right(i)) n++;
        return n;
    }
    Score overall() {
        Score s = new Score();
        for (Score part : scores.values()) { s.hits += part.hits; s.total += part.total; }
        return s;
    }

    void start(String key, Random random) {
        List<Question> next = new ArrayList<>();
        if (MIX.equals(key)) {
            List<String> groups = new ArrayList<>(subjects.keySet());
            Collections.shuffle(groups, random);
            for (String group : groups) {
                List<Question> pool = questions(group);
                next.add(pool.get(random.nextInt(pool.size())));
                if (next.size() == LENGTH) break;
            }
        } else if (RETRY.equals(key)) {
            if (!finished()) return;
            for (int i = 0; i < answers.size(); i++) if (!right(i)) next.add(round.get(i));
            Collections.shuffle(next, random);
        } else {
            next = questions(key);
            Collections.shuffle(next, random);
        }
        if (next.isEmpty()) return;
        round.clear();
        round.addAll(next.subList(0, Math.min(LENGTH, next.size())));
        answers.clear();
        position = 0;
        topic = key;
    }

    // The last recorded answer completes the round, even if the app closes before the summary.
    void answer(int value) {
        if (!active() || answered() || value < 0 || value > 3) return;
        answers.add(value);
        if (answers.size() == round.size()) {
            completed++;
            for (int i = 0; i < round.size(); i++) scores.get(round.get(i).subject).add(right(i));
        }
    }

    void advance() { if (active() && answered()) position++; }

    void reset() {
        for (Score score : scores.values()) score.hits = score.total = 0;
        answers.clear();
        round.clear();
        position = completed = 0;
        topic = MIX;
    }

    // Store a single atomic snapshot. IDs are stable across reordering of the content file.
    String save() {
        StringBuilder out = new StringBuilder("1 " + completed + " " + topic + " " + position);
        for (Map.Entry<String, Score> entry : scores.entrySet()) {
            Score s = entry.getValue();
            out.append(" ").append(entry.getKey()).append(":").append(s.hits).append(":").append(s.total);
        }
        for (int i = 0; i < round.size(); i++) {
            out.append(" #").append(round.get(i).id).append(":").append(i < answers.size() ? answers.get(i) : -1);
        }
        return out.toString();
    }

    void load(String value) {
        reset();
        if (value == null) return;
        try {
            String[] parts = value.split(" ");
            if (!"1".equals(parts[0])) return;
            completed = Integer.parseInt(parts[1]);
            topic = parts[2];
            position = Integer.parseInt(parts[3]);
            for (int i = 4; i < parts.length; i++) {
                String[] f = parts[i].split(":");
                if (f[0].startsWith("#")) {
                    Question q = bank.get(f[0].substring(1));
                    int a = Integer.parseInt(f[1]);
                    if (q == null || round.contains(q) || a < -1 || a > 3 ||
                            (a != -1 && answers.size() != round.size())) throw new IllegalArgumentException();
                    round.add(q);
                    if (a != -1) answers.add(a);
                } else if (scores.containsKey(f[0])) {
                    Score s = scores.get(f[0]);
                    s.hits = Integer.parseInt(f[1]);
                    s.total = Integer.parseInt(f[2]);
                    if (s.hits < 0 || s.total < s.hits) throw new IllegalArgumentException();
                }
            }
            if (position < 0 || position > answers.size() || answers.size() > position + 1 ||
                    round.size() > LENGTH || completed < 0) throw new IllegalArgumentException();
        } catch (RuntimeException invalidSnapshot) {
            reset();
        }
    }
}
