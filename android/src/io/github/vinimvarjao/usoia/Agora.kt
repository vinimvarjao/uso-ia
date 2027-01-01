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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Fundo = Color(0xFF111A22)
val Cartao = Color(0xFF1A2631)
val Trilho = Color(0xFF2A3947)
val Texto = Color(0xFFE8EEF2)
val Fraco = Color(0xFF93A4B3)
val Nivel = Color(0xFF6FA8CC)
val Atencao = Color(0xFFF2A93B)
val Alerta = Color(0xFFF0655B)
private val CoresDePlano = listOf(Nivel, Color(0xFFE3C78A), Color(0xFFB9A6E8), Color(0xFFE89AB0), Color(0xFF9CC9A0))

/** Títulos e números: a condensada do próprio Android, sem arquivo de fonte no APK. */
val Condensada = FontFamily(Font(DeviceFontFamilyName("sans-serif-condensed"), FontWeight.Medium))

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
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 4.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (aviso != null) Text(aviso, color = Atencao, fontSize = 14.sp)
        if (consultado == 0L) Text("Carregando…", color = Fraco, fontSize = 14.sp)
        else {
            Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(topo.titulo, color = corDe(topo.nivel), fontSize = 32.sp, lineHeight = 36.sp, fontFamily = Condensada)
                topo.linhas.forEach { Text(it, color = Fraco, fontSize = 14.sp, lineHeight = 20.sp) }
            }
            Text("O nível é o que sobra. O traço é o tempo que falta.", Modifier.padding(top = 12.dp), color = Fraco, fontSize = 13.sp)
            planos.chunked(2).forEach { par ->
                // Se um nome quebrar, o vizinho reserva as duas linhas: os medidores ficam alinhados.
                var linhas by remember(par.map { it.nome }) { mutableIntStateOf(1) }
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(28.dp)) {
                    par.forEach { Conta(it, agora, Modifier.weight(1f), linhas) { n -> linhas = maxOf(linhas, n) } }
                    if (par.size == 1) Spacer(Modifier.weight(1f))
                }
            }
            Grafico(planos, agora)
            TextButton(onClick = detalhes, Modifier.align(Alignment.CenterHorizontally)) { Text("Ver detalhes e alertas") }
        }
    }
}

@Composable
private fun Conta(p: Plano, agora: Long, modificador: Modifier, linhas: Int, mediu: (Int) -> Unit) =
    Column(modificador, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(p.nome, color = Texto, fontSize = 17.sp, lineHeight = 20.sp, fontFamily = Condensada,
            minLines = linhas, maxLines = 2, onTextLayout = { mediu(it.lineCount) })
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Medidor("5 horas", p.cinco, agora, Modifier.weight(1f))
            Medidor("semana", p.semana, agora, Modifier.weight(1f))
        }
        if (p.lido > 0 && agora - p.lido > 3 * 3_600_000L)
            Text("Lido ${quando(p.lido, agora)}", color = Atencao, fontSize = 12.sp)
    }

/** Nível = quanto sobra; o traço = quanto da janela ainda falta. Nível abaixo do traço é gasto adiantado. */
@Composable
private fun Medidor(nome: String, j: Janela?, agora: Long, modificador: Modifier) {
    val l = j?.limite
    val falta = if (l == null || l.renova == 0L) null else ((l.renova - agora).toFloat() / j.duracao).coerceIn(0f, 1f)
    val descricao = if (l == null) "$nome: sem leitura" else "$nome: ${100 - l.usado}% livre" +
        (falta?.let { ", falta ${Math.round(it * 100)}% do tempo" } ?: "")
    Column(modificador.semantics(mergeDescendants = true) { contentDescription = descricao }) {
        Canvas(Modifier.fillMaxWidth().height(80.dp)) {
            val canto = CornerRadius(10.dp.toPx())
            val forma = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, canto)) }
            clipPath(forma) {
                drawRect(Cartao)
                if (l != null) {
                    val alto = size.height * (100 - l.usado) / 100f
                    drawRect(corDe(l.nivel, Nivel), Offset(0f, size.height - alto), Size(size.width, alto))
                }
            }
            if (falta != null) {
                val y = (size.height * (1 - falta)).coerceIn(1.dp.toPx(), size.height - 1.dp.toPx())
                // Contorno escuro para o traço aparecer sobre o nível e sobre o vazio.
                drawLine(Fundo, Offset(-4.dp.toPx(), y), Offset(size.width + 4.dp.toPx(), y), 5.dp.toPx())
                drawLine(Texto, Offset(-4.dp.toPx(), y), Offset(size.width + 4.dp.toPx(), y), 2.dp.toPx())
            }
        }
        Text(if (l == null) "–" else "${100 - l.usado}%", Modifier.padding(top = 6.dp), color = corDe(l?.nivel ?: Limite.NORMAL),
            fontSize = 30.sp, lineHeight = 32.sp, fontFamily = Condensada, maxLines = 1, softWrap = false)
        Text(nome, color = Fraco, fontSize = 13.sp)
        if (l != null && l.renova > 0 && (l.usado >= 50 || l.nivel != Limite.NORMAL))
            Text("↻ ${quando(l.renova, agora)}", color = Fraco, fontSize = 12.sp, maxLines = 1)
    }
}

/** Quanto foi usado ao longo de cada janela; tracejado, para onde vai se o ritmo continuar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Grafico(planos: List<Plano>, agora: Long) = Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
    var semana by rememberSaveable { mutableStateOf(true) }
    var escolhido by rememberSaveable { mutableStateOf<String?>(null) }
    Text("Ritmo de cada limite", color = Texto, fontSize = 22.sp, fontFamily = Condensada)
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
        return@Column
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
