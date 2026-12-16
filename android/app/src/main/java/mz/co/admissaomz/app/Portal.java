package mz.co.admissaomz.app;

import java.net.URI;

/** Only these intent keys can choose a start page. No URLs from the calling intent. */
enum Portal {
    EXAMS("Exames", "/client/exams"),
    MOCK("Simulados", "/client/exams?painel=simulados"),
    STUDY("Guião de estudo", "/client/guiao-de-estudo"),
    RESULTS("Resultados", "/client/results"),
    SCHOOLS("Universidades", "/universidades"),
    GRANTS("Bolsas", "/client/bolsas"),
    ACCOUNT("Área do estudante", "/client/dashboard"),
    SITE("Admissão MZ", "/");

    static final String ORIGIN = "https://admissaomz.co.mz";
    final String label, url;
    Portal(String label, String path) { this.label = label; this.url = ORIGIN + path; }

    static String path(String address) {
        try {
            URI u = URI.create(address);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getRawUserInfo() != null ||
                    (u.getPort() != -1 && u.getPort() != 443)) return null;
            String host = u.getHost();
            if (!"admissaomz.co.mz".equalsIgnoreCase(host) && !"www.admissaomz.co.mz".equalsIgnoreCase(host)) return null;
            return u.getRawPath();
        } catch (IllegalArgumentException | NullPointerException invalid) {
            return null;
        }
    }

    String heading(String address) {
        String path = path(address);
        if (path == null) return label;
        if (path.equals("/client/exams")) {
            String query = URI.create(address).getRawQuery();
            if (query != null && ("&" + query + "&").contains("&painel=simulados&")) return MOCK.label;
            return EXAMS.label;
        }
        if (path.startsWith("/client/university/")) return SCHOOLS.label;
        if (path.startsWith("/client/faculty/")) return "Cursos";
        if (path.startsWith("/client/course/") || path.startsWith("/client/subject/")) return "Disciplinas";
        if (path.startsWith("/client/exam/")) return path.endsWith("/result") ? RESULTS.label : "Prova";
        switch (path) {
            case "/client/dashboard": return "Área de estudo";
            case "/client/cv": return "Currículo";
            case "/client/profile": return "Meu perfil";
            case "/client/subscription": return "Plano";
            case "/client/exames-resolvidos": return "Exames resolvidos";
            case "/client/perguntas-frequentes": return "Perguntas frequentes";
            case "/client/assistente": return "Assistente";
            case "/login": return "Entrar";
            default:
                for (Portal page : values()) if (path.equals(path(page.url))) return page.label;
                return SITE.label;
        }
    }

    boolean resumeAfterLogin() { return this != ACCOUNT && url.startsWith(ORIGIN + "/client/"); }
}
