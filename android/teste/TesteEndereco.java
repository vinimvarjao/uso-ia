package io.github.vinimvarjao.usoia;

public class TesteEndereco {
    static void igual(Object a, Object b) {
        if (a == null ? b != null : !a.equals(b)) throw new AssertionError(a + " != " + b);
    }

    public static void main(String[] args) {
        igual(Endereco.normaliza(" Uso.Exemplo.com "), "https://uso.exemplo.com/");
        igual(Endereco.normaliza("https://uso.exemplo.com:443/"), "https://uso.exemplo.com/");
        igual(Endereco.normaliza("HTTPS://pc.rede.ts.net:8443"), "https://pc.rede.ts.net:8443/");
        igual(Endereco.normaliza("painéis.exemplo.com"), "https://xn--painis-eva.exemplo.com/");
        igual(Endereco.normaliza("[fd7a::1]:8443"), "https://[fd7a::1]:8443/");
        for (String ruim : new String[] {"", "http://a.com", "a.com/uso-ia/", "u@a.com", "https://a.com@b.com", "a b.com", "a.com:99999", "file:///x", "a.com\\x"}) {
            igual(Endereco.normaliza(ruim), null);
        }
        String p = "https://uso.exemplo.com/";
        igual(Endereco.mesmo(p, "https://uso.exemplo.com/login"), true);
        igual(Endereco.mesmo(p, "https://USO.exemplo.com:443"), true);
        igual(Endereco.mesmo(p, "https://uso.exemplo.com.mal.com/"), false);
        igual(Endereco.mesmo(p, "https://mal.com@uso.exemplo.com/"), false);
        igual(Endereco.mesmo(p, "http://uso.exemplo.com/"), false);
        System.out.println("ok");
    }
}
