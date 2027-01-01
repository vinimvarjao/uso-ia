package io.github.vinimvarjao.usoia

import android.content.Context
import android.content.SharedPreferences
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONException
import java.io.IOException
import kotlin.concurrent.thread

/** O app do painel de quem usa: o endereço é digitado no aparelho, nada vem embutido. */
class MainActivity : ComponentActivity() {
    // Mesmo arquivo que o widget lê.
    private val guarda: SharedPreferences by lazy { getSharedPreferences("MainActivity", Context.MODE_PRIVATE) }

    private var endereco by mutableStateOf<String?>(null)
    private var entrar by mutableStateOf(false)
    private var corpo by mutableStateOf<String?>(null)
    private var consultado by mutableLongStateOf(0L)
    private var aviso by mutableStateOf<String?>(null)
    private var carregando by mutableStateOf(false)

    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        enableEdgeToEdge(SystemBarStyle.auto(0, 0), SystemBarStyle.auto(0, 0))
        endereco = guarda.getString("endereco", null)
        corpo = guarda.getString("app", null)
        consultado = guarda.getLong("consultado", 0)
        setContent {
            Tema.escuro = isSystemInDarkTheme()
            val base = if (Tema.escuro) darkColorScheme() else lightColorScheme()
            MaterialTheme(colorScheme = base.copy(
                background = Fundo, surface = Fundo, onBackground = Texto, onSurface = Texto, onSurfaceVariant = Fraco,
                primary = Azul, onPrimary = androidx.compose.ui.graphics.Color.White, secondaryContainer = Suave,
                onSecondaryContainer = Texto, surfaceContainer = Cartao, outline = Linha, outlineVariant = Linha
            )) {
                Surface(Modifier.fillMaxSize(), color = Fundo) {
                    val atual = endereco
                    when {
                        atual == null -> PedeEndereco()
                        entrar -> Entrada(atual)
                        else -> Principal(atual)
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        atualiza()
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush() // mantém o login se o sistema encerrar o app
        WidgetLimites.pede(this)
    }

    private fun atualiza() {
        val alvo = endereco ?: return
        if (carregando) return
        carregando = true
        thread {
            var novo: String? = null
            var motivo: String? = null
            var recusado = false
            try {
                novo = baixa(alvo).also { planos(it, System.currentTimeMillis()) } // só guarda o que dá para ler
            } catch (r: Recusado) {
                if (r.codigo == 401) recusado = true
                else motivo = if (r.codigo == 404) "Atualize o painel para usar esta versão do app." else "O painel respondeu ${r.codigo}."
            } catch (e: IOException) {
                motivo = "Sem acesso ao painel."
            } catch (e: JSONException) {
                motivo = "O painel respondeu algo que o app não entende."
            }
            runOnUiThread {
                carregando = false
                if (alvo != endereco) return@runOnUiThread
                entrar = recusado
                aviso = motivo
                if (novo != null) {
                    corpo = novo
                    consultado = System.currentTimeMillis()
                    guarda.edit().putString("app", novo).putLong("consultado", consultado).apply()
                }
            }
        }
    }

    private fun esquece() {
        CookieManager.getInstance().removeAllCookies(null)
        guarda.edit().remove("app").remove("consultado").remove("limites").remove("lidoEm").apply()
        corpo = null
        consultado = 0
        aviso = null
        WidgetLimites.pede(this)
    }

    private fun trocaEndereco() {
        esquece()
        endereco = null
        entrar = false
    }

    @Composable
    private fun Formulario(titulo: String, sobre: String, conteudo: @Composable ColumnScope.() -> Unit) =
        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
            Text(titulo, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
            Text(sobre, color = Fraco, fontSize = 14.sp)
            conteudo()
        }

    @Composable
    private fun PedeEndereco() {
        var texto by rememberSaveable { mutableStateOf(guarda.getString("endereco", "") ?: "") }
        var erro by rememberSaveable { mutableStateOf("") }
        fun abrir() {
            val novo = Endereco.normaliza(texto)
            if (novo == null) {
                erro = "Digite um endereço https sem pasta no fim, como uso.seudominio.com"
                return
            }
            guarda.edit().putString("endereco", novo).apply()
            endereco = novo
            atualiza()
        }
        Formulario("Seu painel uso-ia", "É o painel que você mesmo hospeda, com https e senha.") {
            OutlinedTextField(texto, { texto = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Endereço") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { abrir() }))
            Button(::abrir, Modifier.fillMaxWidth(), shape = RoundedCornerShape(6.dp)) { Text("Continuar") }
            if (erro.isNotEmpty()) Text(erro, color = Atencao, fontSize = 14.sp)
        }
    }

    @Composable
    private fun Entrada(alvo: String) {
        var usuario by rememberSaveable { mutableStateOf("") }
        var senha by remember { mutableStateOf("") } // não vai para o estado salvo
        var erro by rememberSaveable { mutableStateOf("") }
        var indo by remember { mutableStateOf(false) }
        fun enviar() {
            if (indo || usuario.isBlank() || senha.isEmpty()) return
            indo = true
            erro = ""
            val u = usuario.trim()
            val s = senha
            thread {
                val motivo = try { entra(alvo, u, s) } catch (e: IOException) { "Sem acesso ao painel." }
                runOnUiThread {
                    indo = false
                    erro = motivo ?: ""
                    if (motivo == null) {
                        entrar = false
                        atualiza()
                    }
                }
            }
        }
        Formulario("Entrar", alvo.removePrefix("https://").removeSuffix("/")) {
            OutlinedTextField(usuario, { usuario = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Usuário") },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next, autoCorrectEnabled = false))
            OutlinedTextField(senha, { senha = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Senha") },
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { enviar() }))
            Button(::enviar, Modifier.fillMaxWidth(), enabled = !indo, shape = RoundedCornerShape(6.dp)) { Text(if (indo) "Entrando…" else "Entrar") }
            if (erro.isNotEmpty()) Text(erro, color = Atencao, fontSize = 14.sp)
            TextButton(::trocaEndereco) { Text("Trocar endereço") }
        }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun Principal(alvo: String) {
        var aba by rememberSaveable { mutableStateOf("agora") }
        var noSite by rememberSaveable { mutableStateOf(false) } // detalhes do Agora, ainda no site
        var menu by remember { mutableStateOf(false) }
        Scaffold(
            containerColor = Fundo,
            topBar = {
                TopAppBar(title = {
                    Column {
                        Text("uso-ia", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        if (aba == "agora" && !noSite && consultado > 0)
                            Text("Atualizado ${quando(consultado, System.currentTimeMillis())}", color = Fraco, fontSize = 12.sp)
                    }
                }, actions = {
                    TextButton({ menu = true }) { Text("⋮", fontSize = 22.sp, color = Fraco) }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text("Sair") }, { menu = false; esquece(); entrar = true })
                        DropdownMenuItem({ Text("Trocar endereço") }, { menu = false; trocaEndereco() })
                    }
                }, colors = TopAppBarDefaults.topAppBarColors(containerColor = Fundo))
            },
            bottomBar = {
                Column { HorizontalDivider(color = Linha); NavigationBar(containerColor = Cartao) {
                    listOf(Triple("agora", "Agora", R.drawable.aba_agora), Triple("gastos", "Gastos", R.drawable.aba_gastos),
                        Triple("chats", "Chats", R.drawable.aba_chats)).forEach { (id, nome, icone) ->
                        NavigationBarItem(aba == id, { aba = id; noSite = false }, { Icon(painterResource(icone), null) }, label = { Text(nome) })
                    }
                } }
            }
        ) { margem ->
            Box(Modifier.fillMaxSize().padding(margem)) {
                if (aba == "agora" && !noSite) {
                    val lista = remember(corpo, consultado) { corpo?.let { planos(it, System.currentTimeMillis()) } ?: emptyList() }
                    PullToRefreshBox(carregando, ::atualiza) {
                        Agora(lista, if (corpo == null) 0 else consultado, aviso) { noSite = true }
                    }
                } else key(aba) {
                    Site(alvo, aba) { noSite = false }
                }
            }
        }
    }

    @Composable
    private fun Site(alvo: String, aba: String, voltaAoApp: () -> Unit) {
        var erro by remember { mutableStateOf<String?>(null) }
        var web by remember { mutableStateOf<WebView?>(null) }
        BackHandler(aba == "agora") { voltaAoApp() }
        if (erro != null) Formulario("Não deu para abrir", erro!!) {
            Button({ erro = null }) { Text("Tentar de novo") }
        } else AndroidView(
            factory = { painelWeb(it, alvo) { motivo -> erro = motivo }.also { v -> web = v; v.loadUrl("$alvo#$aba") } },
            modifier = Modifier.fillMaxSize(),
            onRelease = { it.destroy(); web = null }
        )
    }
}
