package io.github.vinimvarjao.usoia;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Abre o painel uso-ia de quem usa: o endereço é digitado no aparelho, nada vem embutido. */
public class MainActivity extends Activity {
    private static final int FUNDO = Color.rgb(22, 27, 38);
    private WebView web;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        String endereco = getPreferences(MODE_PRIVATE).getString("endereco", null);
        if (endereco == null) {
            pedeEndereco(null);
        } else {
            abre(endereco, estado);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle estado) {
        super.onSaveInstanceState(estado);
        if (web != null) web.saveState(estado); // volta à mesma aba se o sistema encerrar o app
    }

    /** Versão do motor do WebView (a do Chrome), ou 0 se não der para saber. */
    private int chromium() {
        Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(WebSettings.getDefaultUserAgent(this));
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    private LinearLayout coluna() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackgroundColor(FUNDO);
        return c;
    }

    private TextView texto(String t, int tamanho) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(tamanho);
        v.setTextColor(Color.WHITE);
        v.setPadding(0, dp(8), 0, dp(8));
        return v;
    }

    private int dp(int n) {
        return Math.round(n * getResources().getDisplayMetrics().density);
    }

    private Button botao(String t, View.OnClickListener acao) {
        Button b = new Button(this);
        b.setText(t);
        b.setOnClickListener(acao);
        return b;
    }

    private void descarta() {
        if (web != null) {
            web.destroy();
            web = null;
        }
    }

    private void pedeEndereco(String aviso) {
        descarta();
        LinearLayout c = coluna();
        c.setPadding(dp(24), dp(32), dp(24), dp(24));
        c.addView(texto("Endereço do seu painel uso-ia", 20));
        c.addView(texto("É o painel que você mesmo hospeda, com https e senha.", 14));
        final EditText campo = new EditText(this);
        campo.setHint("uso.seudominio.com");
        campo.setSingleLine();
        campo.setTextColor(Color.WHITE);
        campo.setHintTextColor(Color.GRAY);
        campo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        campo.setImeOptions(EditorInfo.IME_ACTION_GO);
        campo.setText(getPreferences(MODE_PRIVATE).getString("endereco", ""));
        c.addView(campo);
        final TextView erro = texto(aviso == null ? "" : aviso, 14);
        erro.setTextColor(Color.rgb(255, 170, 120));
        View.OnClickListener entrar = v -> {
            String endereco = Endereco.normaliza(campo.getText().toString());
            if (endereco == null) {
                erro.setText("Digite um endereço https sem pasta no fim, como uso.seudominio.com");
                return;
            }
            // outro painel: o que o widget guardou do anterior sai
            getPreferences(MODE_PRIVATE).edit().putString("endereco", endereco).remove("limites").remove("lidoEm").apply();
            abre(endereco, null);
        };
        campo.setOnEditorActionListener((v, acao, evento) -> {
            entrar.onClick(v);
            return true;
        });
        c.addView(botao("Abrir", entrar));
        c.addView(erro);
        setContentView(c);
    }

    private void falha(final String endereco, String motivo) {
        descarta();
        LinearLayout c = coluna();
        c.setGravity(Gravity.CENTER_VERTICAL);
        c.setPadding(dp(24), dp(24), dp(24), dp(24));
        c.addView(texto("Não deu para abrir o painel", 20));
        c.addView(texto(endereco + "\n" + motivo, 14));
        c.addView(botao("Tentar de novo", v -> abre(endereco, null)));
        c.addView(botao("Trocar endereço", v -> pedeEndereco(null)));
        setContentView(c);
    }

    private void abre(final String endereco, Bundle estado) {
        descarta();
        web = new WebView(this);
        web.setBackgroundColor(FUNDO);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
                Uri u = pedido.getUrl();
                if (Endereco.mesmo(endereco, u.toString())) return false;
                // Só um toque na página principal abre o navegador; quadro ou redirecionamento não.
                if ("https".equals(u.getScheme()) && pedido.isForMainFrame() && pedido.hasGesture()) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, u));
                    } catch (ActivityNotFoundException semNavegador) {
                        // sem navegador no aparelho: o link fica sem efeito
                    }
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
                if (pedido.isForMainFrame() && v == web) {
                    String motivo = String.valueOf(erro.getDescription());
                    v.post(() -> falha(endereco, motivo));
                }
            }

            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler decisao, SslError erro) {
                decisao.cancel(); // certificado inválido nunca é aceito
                if (v == web && Endereco.mesmo(endereco, erro.getUrl())) {
                    v.post(() -> falha(endereco, "O certificado https deste endereço não é válido."));
                }
            }
        });

        LinearLayout c = coluna();
        LinearLayout topo = new LinearLayout(this);
        topo.setGravity(Gravity.CENTER_VERTICAL);
        topo.setPadding(dp(16), 0, dp(8), 0);
        topo.addView(texto("uso-ia", 16), new LinearLayout.LayoutParams(0, -2, 1));
        topo.addView(botao("Endereço", v -> pedeEndereco(null)), new LinearLayout.LayoutParams(-2, -2));
        c.addView(topo, new LinearLayout.LayoutParams(-1, -2));
        int versao = chromium();
        if (versao > 0 && versao < 92) {
            TextView aviso = texto("Atualize o \"Android System WebView\" (ou o Chrome): com a versão " + versao
                    + " o painel pode aparecer vazio.", 13);
            aviso.setTextColor(Color.rgb(255, 170, 120));
            aviso.setPadding(dp(16), dp(4), dp(16), dp(8));
            c.addView(aviso);
        }
        c.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(c);
        if (estado == null || web.restoreState(estado) == null) web.loadUrl(endereco);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush(); // mantém o login se o sistema encerrar o app
        WidgetLimites.pede(this); // acabou de entrar ou de olhar o painel
    }

    @Override
    protected void onDestroy() {
        descarta();
        super.onDestroy();
    }
}
