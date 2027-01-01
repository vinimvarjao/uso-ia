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
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.border
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Cores de github.com/yasirnoori/unslop-dashboard (MIT); o escuro é a mesma regra invertida. */
object Tema { var escuro by mutableStateOf(true) }
private fun cor(claro: Long, escuro: Long) = Color(if (Tema.escuro) escuro else claro)
val Fundo get() = cor(0xFFFFFFFF, 0xFF111113)
val Cartao get() = cor(0xFFFFFFFF, 0xFF18191C)
val Linha get() = cor(0xFFE5E7EB, 0xFF2B2C31)
val Suave get() = cor(0xFFF5F5F7, 0xFF202126)
val Trilho get() = cor(0xFFF2F4F7, 0xFF26272D)
val Texto get() = cor(0xFF111111, 0xFFF4F4F5)
val Fraco get() = cor(0xFF5E5E60, 0xFFA1A1A8)
val Azul get() = cor(0xFF194AFB, 0xFF5D78F8)
val Atencao get() = cor(0xFFA15600, 0xFFF0A94A)
val Alerta get() = cor(0xFFC4262E, 0xFFFF7B72)
private val AtencaoFundo get() = cor(0xFFFEF3C7, 0xFF3A2A10)
private val AlertaFundo get() = cor(0xFFFFE9EA, 0xFF3D1A1C)
private val CoresDePlano get() = listOf(Azul, Color(0xFFFE6E15), Color(0xFF7C3AED), Color(0xFF16A34A), Color(0xFF9CA3AF))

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
            Column(Modifier.padding(top = 8.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (topo.nivel != Limite.NORMAL) Selo(if (topo.nivel == Limite.ALERTA) "Esgotado" else "Atenção", topo.nivel)
                Text(topo.titulo, color = Texto, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold)
                topo.linhas.forEach { Text(it, color = Fraco, fontSize = 14.sp, lineHeight = 20.sp) }
            }
            Text("Livre em cada limite. O traço é o tempo que falta.", color = Fraco, fontSize = 12.sp)
            planos.chunked(2).forEach { par ->
                // Se um nome quebrar, o vizinho reserva as duas linhas: os números ficam alinhados.
                var linhas by remember(par.map { it.nome }) { mutableIntStateOf(1) }
                Row(Modifier.height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    par.forEach { Conta(it, agora, Modifier.weight(1f).fillMaxHeight(), linhas) { n -> linhas = maxOf(linhas, n) } }
                    if (par.size == 1) Spacer(Modifier.weight(1f))
                }
            }
            Grafico(planos, agora)
            TextButton(onClick = detalhes, Modifier.align(Alignment.CenterHorizontally)) { Text("Ver detalhes e alertas", color = Texto) }
        }
    }
}

@Composable
private fun Selo(texto: String, nivel: Int) = Text(
    texto, Modifier.clip(RoundedCornerShape(4.dp)).background(if (nivel == Limite.ALERTA) AlertaFundo else AtencaoFundo)
        .padding(horizontal = 6.dp, vertical = 2.dp),
    color = corDe(nivel), fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Medium
)

@Composable
private fun Caixa(modificador: Modifier = Modifier, conteudo: @Composable ColumnScope.() -> Unit) =
    Column(modificador.fillMaxWidth().border(1.dp, Linha, RoundedCornerShape(16.dp)).background(Cartao, RoundedCornerShape(16.dp))
        .padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = conteudo)

@Composable
private fun Conta(p: Plano, agora: Long, modificador: Modifier, linhas: Int, mediu: (Int) -> Unit) = Caixa(modificador) {
    Text(p.nome, color = Texto, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium,
        minLines = linhas, maxLines = 2, onTextLayout = { mediu(it.lineCount) })
    Medida("5 horas", p.cinco, agora)
    HorizontalDivider(color = Linha)
    Medida("Semana", p.semana, agora)
    if (p.lido > 0 && agora - p.lido > 3 * 3_600_000L) Selo("Lido ${quando(p.lido, agora)}", Limite.ATENCAO)
}

/** Barra = quanto sobra; marcador = quanto da janela ainda falta. */
@Composable
private fun Medida(nome: String, j: Janela?, agora: Long) {
    val l = j?.limite
    val falta = if (l == null || l.renova == 0L) null else ((l.renova - agora).toFloat() / j.duracao).coerceIn(0f, 1f)
    val descricao = if (l == null) "$nome: sem leitura" else "$nome: ${100 - l.usado}% livre" +
        (falta?.let { ", falta ${Math.round(it * 100)}% do tempo" } ?: "")
    Column(Modifier.semantics(mergeDescendants = true) { contentDescription = descricao },
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(nome, color = Fraco, fontSize = 14.sp)
        Text(if (l == null) "–" else "${100 - l.usado}%", color = corDe(l?.nivel ?: Limite.NORMAL),
            fontSize = 38.sp, lineHeight = 42.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
        val fundo = Trilho
        val tinta = corDe(l?.nivel ?: Limite.NORMAL, Azul)
        val contorno = Texto
        Canvas(Modifier.fillMaxWidth().height(16.dp)) {
            val alto = 12.dp.toPx()
            val topo = (size.height - alto) / 2
            val canto = CornerRadius(4.dp.toPx())
            drawRoundRect(fundo, Offset(0f, topo), Size(size.width, alto), canto)
            if (l != null) drawRoundRect(tinta, Offset(0f, topo), Size(size.width * (100 - l.usado) / 100f, alto), canto)
            if (falta != null) {
                val x = (size.width * falta).coerceIn(3.dp.toPx(), size.width - 3.dp.toPx())
                drawRoundRect(contorno, Offset(x - 3.dp.toPx(), 0f), Size(6.dp.toPx(), size.height), CornerRadius(3.dp.toPx()))
                drawRoundRect(Color.White, Offset(x - 2.dp.toPx(), 1.dp.toPx()), Size(4.dp.toPx(), size.height - 2.dp.toPx()), CornerRadius(2.dp.toPx()))
            }
        }
        if (l != null && l.renova > 0 && (l.usado >= 50 || l.nivel != Limite.NORMAL))
            Text("Renova ${quando(l.renova, agora)}", color = Fraco, fontSize = 12.sp, lineHeight = 16.sp)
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
            SegmentedButton(semana == v, { semana = v }, SegmentedButtonDefaults.itemShape(i, 2, RoundedCornerShape(6.dp))) { Text(nome) }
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
