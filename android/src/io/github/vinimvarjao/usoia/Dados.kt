package io.github.vinimvarjao.usoia

import org.json.JSONObject
import java.util.Locale

internal class Ponto(val instante: Long, val usado: Int)
internal class Janela(val semana: Boolean, val limite: Limite, val pontos: List<Ponto>) {
    val duracao get() = if (semana) Limite.SEMANA else Limite.CINCO_HORAS
}
internal class Plano(val nome: String, val lido: Long, val cinco: Janela?, val semana: Janela?)
internal class Resumo(val titulo: String, val linhas: List<String>, val nivel: Int)

private val BR = Locale("pt", "BR")

/** Os painéis mandam as datas em UTC; 0 se não houver. */
fun instante(iso: String): Long {
    if (iso.length < 19) return 0
    val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT)
    f.timeZone = java.util.TimeZone.getTimeZone("UTC")
    return f.parse(iso.substring(0, 19))?.time ?: 0
}

private fun formata(padrao: String, t: Long) = java.text.SimpleDateFormat(padrao, BR).format(java.util.Date(t)).replace(".", "")

/** "16:40" se for hoje, "sáb 05:00" na mesma semana, senão "03/01". */
fun quando(t: Long, agora: Long): String = formata(
    when {
        formata("yyyyMMdd", t) == formata("yyyyMMdd", agora) -> "HH:mm"
        Math.abs(t - agora) < Limite.SEMANA -> "EEE HH:mm"
        else -> "dd/MM"
    }, t
)

private fun dura(ms: Long) = when {
    ms >= 86_400_000 -> Math.round(ms / 86_400_000.0).let { "$it ${if (it > 1) "dias" else "dia"}" }
    ms >= 3_600_000 -> "%dh%02d".format(ms / 3_600_000, ms % 3_600_000 / 60_000)
    else -> "${maxOf(1, ms / 60_000)} min"
}

/** Lê a resposta de /data/app.json. */
internal fun planos(corpo: String, agora: Long): List<Plano> {
    val lista = JSONObject(corpo).getJSONArray("planos")
    return (0 until lista.length()).map { i ->
        val p = lista.getJSONObject(i)
        fun janela(chave: String, semana: Boolean): Janela? {
            val w = p.optJSONObject(chave) ?: return null
            val limite = Limite(w.optInt("usado"), instante(w.optString("renova")), if (semana) Limite.SEMANA else Limite.CINCO_HORAS, agora)
            val pontos = w.optJSONArray("pontos")
            return Janela(semana, limite, (0 until (pontos?.length() ?: 0)).map {
                val par = pontos!!.getJSONArray(it)
                Ponto(par.getLong(0) * 1000, par.getInt(1))
            })
        }
        Plano(p.getString("plano"), instante(p.optString("lido")), janela("five_hour", false), janela("seven_day", true))
    }
}

/** A frase do topo: mesma regra do painel (resumo, em www/app.js). */
internal fun resumo(planos: List<Plano>, agora: Long): Resumo {
    if (planos.isEmpty()) return Resumo("Sem leitura de limites ainda.", emptyList(), Limite.NORMAL)
    val todas = planos.flatMap { p -> listOfNotNull(p.cinco, p.semana).map { p to it } }
    fun parado(j: Janela) = j.limite.renova - if (j.limite.usado >= 100) agora else j.limite.acaba
    val riscos = todas.filter { (p, j) ->
        (j.limite.usado >= 100 || j.limite.acaba > 0) && (j.semana || (p.semana?.limite?.usado ?: 0) < 100)
    }.sortedWith(compareByDescending<Pair<Plano, Janela>> { it.second.semana }.thenByDescending { parado(it.second) })
    if (riscos.isEmpty()) {
        val (p, j) = todas.filter { it.second.limite.usado >= 90 }
            .sortedWith(compareByDescending<Pair<Plano, Janela>> { it.second.semana }.thenByDescending { it.second.limite.usado })
            .firstOrNull() ?: return Resumo("Pode trabalhar.", listOf("Nenhum limite preocupa."), Limite.NORMAL)
        return Resumo("${p.nome} está perto do limite.",
            listOf("Restam ${100 - j.limite.usado}% ${if (j.semana) "da semana" else "das 5 horas"}, que renova ${quando(j.limite.renova, agora)}."), Limite.ATENCAO)
    }
    fun frase(nome: String, j: Janela) = if (j.limite.usado >= 100) "$nome está parado até ${quando(j.limite.renova, agora)}."
        else "$nome pode ficar ${dura(parado(j))} parado."
    val (p, a) = riscos.first()
    val explica = if (a.limite.usado >= 100) (if (a.semana) "O limite da semana esgotou." else "A janela de 5 horas esgotou.")
        else "${if (a.semana) "A semana" else "A janela de 5 horas"} acaba ${quando(a.limite.acaba, agora)} e só renova ${quando(a.limite.renova, agora)}."
    return Resumo(frase(p.nome, a), listOf(explica) + riscos.drop(1).take(3).map { frase(it.first.nome, it.second) },
        if (a.limite.usado >= 100) Limite.ALERTA else Limite.ATENCAO)
}
