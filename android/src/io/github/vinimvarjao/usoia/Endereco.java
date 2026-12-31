package io.github.vinimvarjao.usoia;

import java.net.IDN;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Endereço do painel, escrito do jeito que o WebView escreve: só https, host em ASCII e sem a porta 443. */
final class Endereco {
    private static final Pattern PARTES = Pattern.compile("(?i)(?:https://)?([^/?#@:\\s\\\\\\[\\]]+|\\[[0-9a-f:.]+\\])(?::(\\d{1,5}))?/?");

    /** "https://host[:porta]/", ou null: sem https, com caminho (o painel precisa da raiz) ou com usuário. */
    static String normaliza(String texto) {
        Matcher m = PARTES.matcher(texto.trim());
        if (!m.matches()) return null;
        String host = m.group(1);
        try {
            if (!host.startsWith("[")) host = IDN.toASCII(host);
        } catch (IllegalArgumentException invalido) {
            return null;
        }
        if (!host.startsWith("[") && !host.matches("[A-Za-z0-9._-]+")) return null;
        int porta = m.group(2) == null ? 443 : Integer.parseInt(m.group(2));
        if (porta < 1 || porta > 65535) return null;
        return "https://" + host.toLowerCase(Locale.ROOT) + (porta == 443 ? "" : ":" + porta) + "/";
    }

    /** true quando a URL é do mesmo painel. */
    static boolean mesmo(String painel, String url) {
        int fim = url.indexOf('/', 8);
        if (fim < 0) fim = url.length();
        return url.regionMatches(true, 0, "https://", 0, 8) && painel.equals(normaliza(url.substring(0, fim)));
    }
}
