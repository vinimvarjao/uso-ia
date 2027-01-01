package io.github.vinimvarjao.usoia

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Fundo = Color(0xFF141416)
val Cartao = Color(0xFF1E1E22)
val Trilho = Color(0xFF2E2E34)
val Texto = Color(0xFFEDEDEE)
val Fraco = Color(0xFFA0A0A8)
val Neutro = Color(0xFF8B8B95)
val Atencao = Color(0xFFFFB04A)
val Alerta = Color(0xFFFF7B72)
private val CoresDePlano = listOf(Color(0xFF5B9DFF), Color(0xFF5EEAD4), Color(0xFFC4A1FF), Color(0xFFFF8FC0), Color(0xFFB6D36B))

private fun corDe(nivel: Int, normal: Color = Texto) = when (nivel) {
    Limite.ALERTA -> Alerta
    Limite.ATENCAO -> Atencao
    else -> normal
}

@Composable
internal fun Agora(planos: List<Plano>, consultado: Long, aviso: String?, detalhes: () -> Unit) {
    val agora = System.currentTimeMillis()
    val topo = resumo(planos, agora)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(if (consultado == 0L) "Carregando…" else "Atualizado ${quando(consultado, agora)}", color = Fraco, fontSize = 13.sp)
        if (aviso != null) Text(aviso, color = Atencao, fontSize = 14.sp)
        if (consultado != 0L) {
            Text(topo.titulo, Modifier.padding(top = 8.dp), color = Texto, fontSize = 26.sp, lineHeight = 33.sp, fontWeight = FontWeight.Medium)
            topo.linhas.forEach { Text(it, color = Fraco, fontSize = 14.sp) }
            Text("Livre em cada limite", Modifier.padding(top = 16.dp), color = Texto, fontSize = 17.sp, fontWeight = FontWeight.Medium)
            planos.forEach { CartaoPlano(it, agora) }
            Grafico(planos, agora)
            TextButton(onClick = detalhes, Modifier.align(Alignment.CenterHorizontally)) { Text("Detalhes e alertas no painel") }
        }
    }
}

@Composable
private fun Caixa(conteudo: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Cartao).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp), content = conteudo)

@Composable
private fun CartaoPlano(p: Plano, agora: Long) = Caixa {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(p.nome, Modifier.weight(1f), color = Texto, fontSize = 16.sp, fontWeight = FontWeight.Medium)
        if (p.lido > 0 && agora - p.lido > 3 * 3_600_000L) Text("lido ${quando(p.lido, agora)}", color = Atencao, fontSize = 12.sp)
    }
    Barra("5 horas", p.cinco, agora)
    Barra("Semana", p.semana, agora)
}

@Composable
private fun Barra(nome: String, j: Janela?, agora: Long) {
    val l = j?.limite
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(nome, Modifier.width(60.dp), color = Fraco, fontSize = 13.sp)
            Box(Modifier.weight(1f).height(8.dp).clip(CircleShape).background(Trilho)) {
                if (l != null) Box(Modifier.fillMaxWidth((100 - l.usado) / 100f).fillMaxHeight().background(corDe(l.nivel, Neutro)))
            }
            Text(if (l == null) "–" else "${100 - l.usado}%", Modifier.width(48.dp), color = corDe(l?.nivel ?: Limite.NORMAL),
                fontSize = 15.sp, fontWeight = FontWeight.Medium, textAlign = androidx.compose.ui.text.style.TextAlign.End)
        }
        if (l != null && l.renova > 0 && (l.usado >= 50 || l.nivel != Limite.NORMAL))
            Text("renova ${quando(l.renova, agora)}", Modifier.padding(start = 72.dp, top = 2.dp), color = Fraco, fontSize = 12.sp)
    }
}

/** Quanto foi usado ao longo de cada janela; tracejado, para onde vai se o ritmo continuar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Grafico(planos: List<Plano>, agora: Long) = Caixa {
    var semana by rememberSaveable { mutableStateOf(true) }
    var escolhido by rememberSaveable { mutableStateOf<String?>(null) }
    Text("Ritmo de cada limite", color = Texto, fontSize = 17.sp, fontWeight = FontWeight.Medium)
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
        listOf(false to "5 horas", true to "Semana").forEachIndexed { i, (v, nome) ->
            SegmentedButton(semana == v, { semana = v }, SegmentedButtonDefaults.itemShape(i, 2)) { Text(nome) }
        }
    }
    val series = planos.mapIndexedNotNull { i, p ->
        val j = if (semana) p.semana else p.cinco
        if (j == null || j.limite.renova == 0L) null else Triple(p.nome, j, CoresDePlano[i % CoresDePlano.size])
    }
    if (series.isEmpty()) {
        Text("Nenhuma janela em andamento.", color = Fraco, fontSize = 14.sp)
        return@Caixa
    }
    Row(Modifier.height(190.dp)) {
        Column(Modifier.fillMaxHeight().padding(end = 8.dp), verticalArrangement = Arrangement.SpaceBetween, horizontalAlignment = Alignment.End) {
            listOf("100%", "50%", "0%").forEach { Text(it, color = Fraco, fontSize = 11.sp, lineHeight = 12.sp) }
        }
        Canvas(Modifier.weight(1f).fillMaxHeight().padding(vertical = 6.dp, horizontal = 4.dp)) {
            fun ponto(x: Float, usado: Float) = Offset(x.coerceIn(0f, 1f) * size.width, size.height * (1 - usado / 100f))
            listOf(0f, 50f, 100f).forEach { drawLine(Trilho, ponto(0f, it), ponto(1f, it), 1.dp.toPx()) }
            drawLine(Trilho, ponto(0f, 0f), ponto(1f, 100f), 1.dp.toPx()) // gasto igual ao tempo
            series.forEach { (nome, j, cor) ->
                val l = j.limite
                val inicio = l.renova - j.duracao
                fun fracao(t: Long) = ((t - inicio).toFloat() / j.duracao)
                val tinta = if (escolhido == null || escolhido == nome) cor else cor.copy(alpha = .2f)
                val fim = ponto(fracao(agora), l.usado.toFloat())
                var maior = 0
                val linha = Path()
                j.pontos.forEachIndexed { i, q ->
                    maior = maxOf(maior, q.usado)
                    val o = ponto(fracao(q.instante), maior.toFloat())
                    if (i == 0) linha.moveTo(o.x, o.y) else linha.lineTo(o.x, o.y)
                }
                if (j.pontos.isEmpty()) linha.moveTo(fim.x, fim.y) else linha.lineTo(fim.x, fim.y)
                drawPath(linha, tinta, style = Stroke(2.5.dp.toPx(), cap = StrokeCap.Round))
                if (l.acaba > 0) drawLine(tinta, fim, ponto(fracao(l.acaba), 100f), 2.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 5.dp.toPx())))
                drawCircle(tinta, 4.dp.toPx(), fim)
            }
        }
    }
    Row(Modifier.fillMaxWidth().padding(start = 36.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        listOf("começa", "metade", "renova").forEach { Text(it, color = Fraco, fontSize = 11.sp) }
    }
    Column {
        series.forEach { (nome, j, cor) ->
            Row(Modifier.fillMaxWidth().clickable { escolhido = if (escolhido == nome) null else nome }.heightIn(min = 36.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(cor))
                Text(nome, Modifier.weight(1f), color = Texto, fontSize = 14.sp)
                Text("${j.limite.usado}% usado", color = corDe(j.limite.nivel, Fraco), fontSize = 13.sp)
            }
        }
    }
}
