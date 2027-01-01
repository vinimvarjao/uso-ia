package io.github.vinimvarjao.usoia;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.webkit.CookieManager;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.StringJoiner;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Widget com o que sobra de cada plano. Usa o endereço e o login do próprio app. */
public class WidgetLimites extends AppWidgetProvider {
    private static final Locale BR = new Locale("pt", "BR");
    private static final int[] CORES = {Color.rgb(244, 244, 245), Color.rgb(240, 169, 74), Color.rgb(255, 123, 114)};

    /** Pede uma atualização dos widgets que houver na tela. */
    static void pede(Context c) {
        int[] ids = AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, WidgetLimites.class));
        if (ids.length > 0) c.sendBroadcast(intencao(c, ids));
    }

    private static Intent intencao(Context c, int[] ids) {
        return new Intent(c, WidgetLimites.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager gerente, int[] ids) {
        // A mesma preferência que a MainActivity usa em getPreferences().
        SharedPreferences guarda = c.getSharedPreferences("MainActivity", Context.MODE_PRIVATE);
        String endereco = guarda.getString("endereco", null);
        mostra(c, gerente, ids, guarda, endereco == null ? "Abra o app para informar o endereço" : "atualizando…");
        if (endereco == null) return;
        String cookie = CookieManager.getInstance().getCookie(endereco);
        PendingResult pendente = goAsync();
        new Thread(() -> {
            String aviso = null;
            try {
                String corpo = baixa(endereco + "data/limites.json", cookie);
                new JSONObject(corpo).getJSONArray("planos"); // só guarda o que dá para ler
                guarda.edit().putString("limites", corpo).putLong("lidoEm", System.currentTimeMillis()).apply();
            } catch (Recusado r) {
                aviso = r.codigo == 401 ? "Abra o app e entre de novo"
                        : r.codigo == 404 ? "Atualize o painel para usar o widget" : "Painel respondeu " + r.codigo;
            } catch (IOException | JSONException e) {
                aviso = "Sem acesso ao painel";
            }
            mostra(c, gerente, ids, guarda, aviso);
            pendente.finish();
        }).start();
    }

    private static final class Recusado extends IOException {
        final int codigo;
        Recusado(int codigo) { this.codigo = codigo; }
    }

    private static String baixa(String url, String cookie) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
        http.setConnectTimeout(4000);
        http.setReadTimeout(4000);
        http.setInstanceFollowRedirects(false); // o login não vai para outro endereço
        if (cookie != null) http.setRequestProperty("Cookie", cookie);
        try {
            if (http.getResponseCode() != 200) throw new Recusado(http.getResponseCode());
            ByteArrayOutputStream tudo = new ByteArrayOutputStream();
            try (InputStream entrada = http.getInputStream()) {
                byte[] parte = new byte[4096];
                for (int n; (n = entrada.read(parte)) > 0; ) {
                    tudo.write(parte, 0, n);
                    if (tudo.size() > 65536) throw new IOException("resposta grande demais");
                }
            }
            return tudo.toString("UTF-8");
        } finally {
            http.disconnect();
        }
    }

    private static void mostra(Context c, AppWidgetManager gerente, int[] ids, SharedPreferences guarda, String aviso) {
        gerente.updateAppWidget(ids, tela(c, ids, guarda, aviso));
    }

    static RemoteViews tela(Context c, int[] ids, SharedPreferences guarda, String aviso) {
        long agora = System.currentTimeMillis(), lidoEm = guarda.getLong("lidoEm", 0);
        RemoteViews tela = new RemoteViews(c.getPackageName(), R.layout.widget);
        tela.setTextViewText(R.id.hora, (lidoEm == 0 ? "Livre " : "Livre às " + quando(lidoEm, agora) + " ") + "⟳");
        tela.setTextViewText(R.id.aviso, aviso == null ? "" : aviso);
        tela.setViewVisibility(R.id.aviso, aviso == null ? View.GONE : View.VISIBLE);
        tela.removeAllViews(R.id.planos);
        try {
            JSONArray planos = new JSONObject(guarda.getString("limites", "{\"planos\":[]}")).getJSONArray("planos");
            for (int i = 0; i < planos.length(); i++) {
                JSONObject p = planos.getJSONObject(i);
                RemoteViews linha = new RemoteViews(c.getPackageName(), R.layout.widget_plano);
                // a hora do topo é a da consulta; leitura velha do plano aparece ao lado do nome
                long lido = instante(p.optString("lido"));
                linha.setTextViewText(R.id.nome, p.getString("plano"));
                StringJoiner detalhe = new StringJoiner(" · ");
                janela(linha, p.optJSONObject("five_hour"), Limite.CINCO_HORAS, agora, R.id.curto, "5h renova ", detalhe);
                janela(linha, p.optJSONObject("seven_day"), Limite.SEMANA, agora, R.id.semana, "renova ", detalhe);
                if (lido > 0 && agora - lido > 3 * 3600_000L) detalhe.add("lido " + quando(lido, agora));
                if (detalhe.length() > 0) {
                    linha.setTextViewText(R.id.detalhe, detalhe.toString());
                    linha.setViewVisibility(R.id.detalhe, View.VISIBLE);
                }
                tela.addView(R.id.planos, linha);
            }
        } catch (JSONException corrompido) {
            guarda.edit().remove("limites").remove("lidoEm").apply();
        }
        tela.setOnClickPendingIntent(R.id.raiz, PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        tela.setOnClickPendingIntent(R.id.hora, PendingIntent.getBroadcast(c, 0, intencao(c, ids),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return tela;
    }

    /** O número na coluna; a renovação vai sob o nome quando já se gastou metade ou o limite preocupa. */
    private static void janela(RemoteViews linha, JSONObject w, long duracao, long agora, int numero,
                               String rotulo, StringJoiner detalhe) {
        if (w == null) {
            linha.setTextViewText(numero, "–");
            return;
        }
        Limite l = new Limite(w.optInt("usado"), instante(w.optString("renova")), duracao, agora);
        linha.setTextViewText(numero, (100 - l.usado) + "%");
        linha.setTextColor(numero, CORES[l.nivel]);
        if (l.renova > 0 && (l.usado >= 50 || l.nivel != Limite.NORMAL)) detalhe.add(rotulo + quando(l.renova, agora));
    }

    /** "2027-01-02T08:00:00.000Z" ou "...+00:00" em ms; 0 se não houver. Os painéis mandam sempre em UTC. */
    private static long instante(String iso) {
        if (iso.length() < 19) return 0;
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        try {
            return f.parse(iso.substring(0, 19)).getTime();
        } catch (ParseException e) {
            return 0;
        }
    }

    /** "16:40" se for hoje; senão "sáb 05:00". */
    private static String quando(long instante, long agora) {
        SimpleDateFormat dia = new SimpleDateFormat("yyyyMMdd", BR);
        boolean hoje = dia.format(new Date(instante)).equals(dia.format(new Date(agora)));
        return new SimpleDateFormat(hoje ? "HH:mm" : Math.abs(instante - agora) < 7 * 86400_000L ? "EEE HH:mm" : "dd/MM", BR).format(new Date(instante)).replace(".", "");
    }
}
