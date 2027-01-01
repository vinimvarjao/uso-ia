package io.github.vinimvarjao.usoia;

/** Um limite (5 horas ou semana) como o painel o lê: quanto sobra e se merece atenção. */
final class Limite {
    static final long CINCO_HORAS = 5 * 3600_000L, SEMANA = 7 * 86400_000L;
    static final int NORMAL = 0, ATENCAO = 1, ALERTA = 2;

    final int usado, nivel;
    /** Quando renova, em ms; 0 se a janela não começou ou já renovou depois da leitura. */
    final long renova;
    /** Quando o limite acaba se o ritmo médio continuar, em ms; 0 se chega até a renovação. */
    final long acaba;

    Limite(int lido, long fim, long duracao, long agora) {
        boolean venceu = fim > 0 && fim <= agora;
        usado = venceu ? 0 : Math.max(0, Math.min(100, lido));
        renova = venceu ? 0 : fim;
        double passou = renova == 0 ? 0 : Math.min(1, Math.max(0, 1 - (double) (renova - agora) / duracao));
        // acaba antes de renovar se o ritmo médio da janela continuar (mesma conta do www/app.js)
        boolean cedo = passou > .1 && usado > 20 && usado < 100 && usado / 100.0 > passou;
        acaba = cedo ? renova - duracao + (long) (passou * duracao * 100 / usado) : 0;
        nivel = usado >= 100 ? ALERTA : cedo || usado >= 90 ? ATENCAO : NORMAL;
    }
}
