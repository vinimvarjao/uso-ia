package io.github.vinimvarjao.usoia;

public class TesteLimite {
    private static void confere(Limite l, int usado, int nivel, long renova) {
        if (l.usado != usado || l.nivel != nivel || l.renova != renova) {
            throw new AssertionError(l.usado + " " + l.nivel + " " + l.renova);
        }
    }

    public static void main(String[] args) {
        long agora = 1_000_000_000L, h = 3600_000L, cinco = Limite.CINCO_HORAS;
        confere(new Limite(30, agora + h, cinco, agora), 30, Limite.NORMAL, agora + h);
        confere(new Limite(60, agora + 4 * h, cinco, agora), 60, Limite.ATENCAO, agora + 4 * h); // ritmo alto
        confere(new Limite(90, agora + h / 10, cinco, agora), 90, Limite.ATENCAO, agora + h / 10);
        confere(new Limite(100, agora + h, cinco, agora), 100, Limite.ALERTA, agora + h);
        confere(new Limite(100, agora - 1, cinco, agora), 0, Limite.NORMAL, 0); // já renovou
        confere(new Limite(0, 0, cinco, agora), 0, Limite.NORMAL, 0); // janela não começou
        System.out.println("limites: ok");
    }
}
