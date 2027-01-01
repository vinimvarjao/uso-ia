package io.github.vinimvarjao.usoia

import android.webkit.CookieManager
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class Recusado(val codigo: Int) : IOException()

private fun conexao(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = 6000
    readTimeout = 8000
    instanceFollowRedirects = false // o login não vai para outro endereço
}

/** O app.json do painel, com o mesmo login do WebView e do widget. Fora da thread principal. */
fun baixa(endereco: String): String {
    val http = conexao(endereco + "data/app.json")
    CookieManager.getInstance().getCookie(endereco)?.let { http.setRequestProperty("Cookie", it) }
    try {
        if (http.responseCode != 200) throw Recusado(http.responseCode)
        val tudo = ByteArrayOutputStream()
        http.inputStream.use { entrada ->
            val parte = ByteArray(4096)
            while (true) {
                val n = entrada.read(parte)
                if (n < 0) break
                tudo.write(parte, 0, n)
                if (tudo.size() > 1_000_000) throw IOException("resposta grande demais")
            }
        }
        return tudo.toString("UTF-8")
    } finally {
        http.disconnect()
    }
}

/** null se entrou; senão o motivo. Guarda o cookie de sessão; a senha não fica no aparelho. */
fun entra(endereco: String, usuario: String, senha: String): String? {
    val corpo = "usuario=${URLEncoder.encode(usuario, "UTF-8")}&senha=${URLEncoder.encode(senha, "UTF-8")}".toByteArray()
    val http = conexao(endereco + "login")
    try {
        http.requestMethod = "POST"
        http.doOutput = true
        http.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
        http.setFixedLengthStreamingMode(corpo.size)
        http.outputStream.use { it.write(corpo) }
        val codigo = http.responseCode
        val destino = http.getHeaderField("Location") ?: ""
        val sessao = http.headerFields.entries.firstOrNull { it.key.equals("Set-Cookie", true) }
            ?.value?.firstOrNull { it.startsWith("sessao=") }
        return when {
            destino.endsWith("#senha") -> "Usuário ou senha não conferem."
            destino.endsWith("#espera") -> "Muitas tentativas. Espere 15 minutos."
            codigo == 303 && sessao != null -> {
                CookieManager.getInstance().setCookie(endereco, sessao)
                CookieManager.getInstance().flush()
                null
            }
            else -> "O painel respondeu $codigo."
        }
    } finally {
        http.disconnect()
    }
}
