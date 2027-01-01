package io.github.vinimvarjao.usoia

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.http.SslError
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/** As telas que ainda são do site. O cabeçalho dele sai: a navegação é a do app. */
fun painelWeb(context: Context, endereco: String, falhou: (String) -> Unit) = WebView(context).apply {
    setBackgroundColor(if (Tema.escuro) 0xFF111113.toInt() else 0xFFFFFFFF.toInt())
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
    webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, pedido: WebResourceRequest): Boolean {
            val u = pedido.url
            if (Endereco.mesmo(endereco, u.toString())) return false
            // Só um toque na página principal abre o navegador; quadro ou redirecionamento não.
            if (u.scheme == "https" && pedido.isForMainFrame && pedido.hasGesture()) {
                try {
                    v.context.startActivity(Intent(Intent.ACTION_VIEW, u))
                } catch (semNavegador: ActivityNotFoundException) {
                    // o link fica sem efeito
                }
            }
            return true
        }

        override fun onPageFinished(v: WebView, url: String) {
            v.evaluateJavascript("document.querySelector('header')?.style.setProperty('display','none')", null)
        }

        override fun onReceivedError(v: WebView, pedido: WebResourceRequest, erro: WebResourceError) {
            if (pedido.isForMainFrame) falhou(erro.description.toString())
        }

        override fun onReceivedSslError(v: WebView, decisao: SslErrorHandler, erro: SslError) {
            decisao.cancel() // certificado inválido nunca é aceito
            if (Endereco.mesmo(endereco, erro.url)) falhou("O certificado https deste endereço não é válido.")
        }
    }
}
