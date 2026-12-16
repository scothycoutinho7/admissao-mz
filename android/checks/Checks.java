package mz.co.admissaomz.app;

import java.io.*;
import java.util.*;

public final class Checks {
    private static int checks;
    private static void require(boolean ok) {
        checks++;
        if (!ok) throw new AssertionError("Falhou a verificação " + checks);
    }

    public static void main(String[] args) throws IOException {
        String file = "app/src/main/assets/treino.txt";
        Practice p = new Practice(new FileInputStream(file));
        require(p.bank.size() == 60 && p.subjects.size() == 10);
        Random rand = new Random(52);
        for (String topic : p.subjects.keySet()) {
            require(p.questions(topic).size() >= Practice.LENGTH);
            p.start(topic, rand);
            require(p.round.size() == Practice.LENGTH && p.active());
            for (Practice.Question q : p.round) {
                require(q.subject.equals(topic) && q.explanation.length() > 40);
                p.answer(q.correct);
                p.advance();
            }
            require(p.finished() && p.hits() == 5 && p.scores.get(topic).hits == 5);
        }
        require(p.overall().total == 50 && p.overall().percent() == 100);
        p.reset();
        require(p.overall().total == 0 && !p.active());
        p.start(Practice.MIX, rand);
        Set<String> subjects = new HashSet<>();
        for (Practice.Question q : p.round) subjects.add(q.subject);
        require(subjects.size() == 5);
        p.advance();
        p.answer(-1);
        p.answer(4);
        require(p.position == 0 && !p.answered());
        String first = p.round.get(0).id;
        p.answer((p.round.get(0).correct + 1) % 4);
        p.answer(p.round.get(0).correct);
        require(!p.right(0) && p.answers.size() == 1 && p.completed == 0);
        Practice reloaded = new Practice(new FileInputStream(file));
        reloaded.load(p.save());
        p = reloaded;
        require(p.answered() && !p.right(0) && p.round.get(0).id.equals(first));
        for (int i = 1; i < 5; i++) {
            p.advance();
            require(p.position == i);
            p.answer(p.round.get(i).correct);
            p.load(p.save());
        }
        p.answer(0);
        require(p.completed == 1 && p.overall().total == 5 && p.overall().percent() == 80);
        p.advance();
        p.load(p.save());
        require(p.finished() && p.hits() == 4);
        p.start(Practice.RETRY, rand);
        require(p.active() && p.round.size() == 1 && p.round.get(0).id.equals(first));
        p.answer(p.round.get(0).correct);
        p.advance();
        require(p.overall().hits == 5 && p.completed == 2);
        p.load("1 1 mix 1 #missing:3");
        require(p.overall().total == 0 && !p.active());
        p.load("1 broken");
        require(p.completed == 0);
        for (Portal page : Portal.values()) require(Portal.path(page.url) != null);
        require("/client/exams".equals(Portal.path(Portal.MOCK.url)));
        require("https://admissaomz.co.mz/client/exams?painel=simulados".equals(Portal.MOCK.url));
        require(Portal.STUDY.resumeAfterLogin() && !Portal.ACCOUNT.resumeAfterLogin());
        require(Portal.EXAMS.heading(Portal.ACCOUNT.url).equals("Área de estudo"));
        require(Portal.EXAMS.heading(Portal.ORIGIN + "/client/university/1").equals("Universidades"));
        require(Portal.EXAMS.heading(Portal.MOCK.url).equals("Simulados"));
        require(Portal.MOCK.heading(Portal.EXAMS.url).equals("Exames"));
        require(Portal.EXAMS.heading(Portal.ORIGIN + "/client/exams?outro=painel=simulados").equals("Exames"));
        require(Portal.ACCOUNT.heading(Portal.GRANTS.url).equals("Bolsas"));
        require(Portal.EXAMS.heading(Portal.ORIGIN + "/client/exam/75/result").equals("Resultados"));
        require(Portal.STUDY.heading("https://exemplo.org/client/dashboard").equals(Portal.STUDY.label));
        require("/".equals(Portal.path("https://www.admissaomz.co.mz:443/")));
        String[] untrusted = {null, "http://admissaomz.co.mz", "https://admissaomz.co.mz.exemplo.org/",
            "https://admissaomz.co.mz@exemplo.org", "https://outro@admissaomz.co.mz/",
            "javascript:alert(1)", "https://admissaomz.co.mz:5555/", "file:///storage/teste", "https://exemplo.org"};
        for (String url : untrusted) require(Portal.path(url) == null);
        System.out.println(checks + " verificações concluídas.");
    }
}
