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

    boolean resumeAfterLogin() { return this != ACCOUNT && url.startsWith(ORIGIN + "/client/"); }
}
