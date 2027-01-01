package io.github.vinimvarjao.usoia

import org.junit.Assert.assertEquals
import org.junit.Test

class ResumoTest {
    private val agora = 1_000_000_000_000L
    private val h = 3_600_000L
    private fun plano(nome: String, cinco: Int, semana: Int, resta: Long = 24 * h) = Plano(nome, agora,
        Janela(false, Limite(cinco, agora + h, Limite.CINCO_HORAS, agora), emptyList()),
        Janela(true, Limite(semana, agora + resta, Limite.SEMANA, agora), emptyList()))

    @Test fun semRisco() = assertEquals("Pode trabalhar.", resumo(listOf(plano("A", 10, 20)), agora).titulo)

    @Test fun semanaEsgotadaCalaAsCincoHoras() {
        val r = resumo(listOf(plano("A", 100, 100)), agora)
        assertEquals(1, r.linhas.size)
        assertEquals(Limite.ALERTA, r.nivel)
    }

    @Test fun pertoDoLimite() = assertEquals("A está perto do limite.", resumo(listOf(plano("A", 10, 92, h)), agora).titulo)
}
