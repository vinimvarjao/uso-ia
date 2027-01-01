"""Lê limite e renovação dos planos neste computador, sem servidor: Claude, ChatGPT (Codex), GLM e Gemini (agy).

Só biblioteca padrão; Windows e Linux. Nada é gravado além do percentual, da hora de renovação e da linha de comando.
"""
import datetime, glob, json, os, queue, re, shutil, subprocess, sys, tempfile, threading, urllib.error, urllib.request
from urllib.parse import urlsplit

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(AQUI), "app"))  # o -I tira as pastas do caminho
from idioma import T
PASTA_DADOS = os.path.join(os.path.expanduser("~"), ".uso-ia-local")
HOSTS_GLM = ("api.z.ai", "open.bigmodel.cn")  # a chave do GLM só é enviada a estes
ESQUEMAS_GLM = ("https",)
PRAZO = 60
VALIDADE = 300  # segundos que uma leitura vale


def casa(caminho):
    return os.path.normpath(os.path.expanduser(os.path.expandvars(caminho)))


def sem_casa(caminho):
    """Para mostrar na tela sem o nome do usuário."""
    inicio = os.path.expanduser("~")
    return "~" + caminho[len(inicio):] if caminho and caminho.startswith(inicio) else caminho


def programa_agy(configurado=None):
    achado = programa("agy", configurado)
    if achado:
        return achado
    local = os.environ.get("LOCALAPPDATA")  # onde o instalador do Windows põe
    caminho = os.path.join(local, "agy", "bin", "agy.exe") if local else ""
    return caminho if os.path.isfile(caminho) else None


def agy(conta, binario):
    """`agy usage --json`, o comando de consumo da Antigravity CLI."""
    if not binario:
        raise LookupError(T('o comando agy não foi encontrado'))
    try:
        codigo, texto = roda([binario, "--version"], 30, cwd=AQUI)
        versao = re.fullmatch(r"\s*(\d+)\.(\d+)\.(\d+)\s*", texto)
        # Em versão antiga o pedido de consumo vira um prompt e gasta cota. Como o OpenBot, só aceita
        # a saída que é a versão pura; na dúvida (erro, texto a mais, sufixo), não roda.
        if codigo or not versao or tuple(map(int, versao.groups())) < (1, 5, 22):
            raise LookupError(T('atualize o agy para 1.5.22 ou mais novo (versão antiga não é consultada)'))
        _, texto = roda([binario, "usage", "--json"], cwd=AQUI)
        resposta, _ = json.JSONDecoder().raw_decode(texto[max(0, texto.find("{")):])
        grupos = resposta["command"]["data"]["groups"]
        piores = {}
        # A agy também tem cota de outros modelos (ids "3p-..."): conta só o item que é do Gemini.
        for balde in (b for g in grupos for b in g.get("buckets") or []):
            if not str(balde.get("id", "")).startswith("gemini-"):
                continue
            kind = {"5h": "five_hour", "weekly": "seven_day"}.get(balde.get("window"))
            resta = balde.get("remaining_fraction")
            if not kind or balde.get("disabled") or not isinstance(resta, (int, float)):
                continue
            usado = round((1 - min(1, max(0, resta))) * 100)
            if kind not in piores or usado > piores[kind]["usedPercent"]:
                piores[kind] = {"kind": kind, "usedPercent": usado, "resetsAt": balde.get("reset_time") if usado else None}
    except (OSError, subprocess.SubprocessError) as e:
        raise LookupError(T('o agy não respondeu ({0})').format(type(e).__name__)) from None
    except (ValueError, KeyError, TypeError, AttributeError):
        raise LookupError(T('o agy não informou o limite; confira se está logado (rode agy e /usage)')) from None
    if not piores:
        raise LookupError(T('o agy não informou as janelas de 5 horas nem da semana'))
    return leitura(conta, agora(), list(piores.values()))


def texto_de(caminho):
    """Lê também o UTF-16 que o Windows PowerShell 5.1 grava por padrão."""
    with open(caminho, "rb") as f:
        dados = f.read()
    codificacao = "utf-16" if dados.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    return dados.decode(codificacao, errors="replace")


def config():
    try:
        return json.loads(texto_de(os.path.join(AQUI, "config.json")))
    except FileNotFoundError:
        return {}


def programa(nome, configurado=None):
    if configurado:
        return casa(configurado)
    achado = shutil.which(nome)
    if achado:
        return achado
    for fim in (".exe", ".cmd", ""):
        caminho = casa(os.path.join("~", ".local", "bin", nome + fim))
        if os.path.isfile(caminho):
            return caminho
    return None


def agora():
    return datetime.datetime.now(datetime.timezone.utc)


def iso(segundos):
    return datetime.datetime.fromtimestamp(segundos, datetime.timezone.utc).isoformat()


def leitura(conta, lido, janelas):
    return {"conta": conta, "uso": {"at": lido.isoformat(timespec="seconds"), "windows": janelas}}


def encerra(p):
    """No Windows o codex instalado pelo npm é um .cmd: matar só ele deixaria o Node vivo, segurando a saída."""
    if p.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
    else:
        p.kill()


def roda(comando, prazo=PRAZO, **opcoes):
    """(código, saída) sem pipe: um neto que sobreviva ao prazo não segura a leitura."""
    with tempfile.TemporaryFile() as saida:
        p = subprocess.Popen(comando, stdin=subprocess.DEVNULL, stdout=saida, stderr=subprocess.DEVNULL, **opcoes)
        try:
            codigo = p.wait(prazo)
        except subprocess.TimeoutExpired:
            encerra(p)
            raise
        saida.seek(0)
        return codigo, saida.read().decode("utf-8", errors="replace")


def ambiente_limpo():
    """Sem as variáveis que apontariam o Claude Code para outro fornecedor (GLM, por exemplo)."""
    return {k: v for k, v in os.environ.items() if not k.upper().startswith("ANTHROPIC_") and k.upper() != "CLAUDE_CONFIG_DIR"}


def claude(pasta, conta, binario):
    """`/usage` não chama o modelo: busca o percentual, que o Claude Code guarda no .claude.json."""
    if not binario:
        raise LookupError(T('o comando claude não foi encontrado'))
    padrao = casa("~/.claude")
    env = ambiente_limpo()
    if pasta != padrao:  # na pasta padrão o .claude.json fica fora dela, e definir a variável mudaria isso
        env["CLAUDE_CONFIG_DIR"] = pasta
    arquivo = casa("~/.claude.json") if pasta == padrao else os.path.join(pasta, ".claude.json")
    falha = None
    try:
        codigo, _ = roda([binario, "-p", "/usage", "--no-session-persistence"], env=env, cwd=AQUI)
        if codigo:
            falha = T('claude /usage terminou com o código {0}').format(codigo)
    except (OSError, subprocess.SubprocessError) as e:
        falha = f"claude /usage falhou ({type(e).__name__})"
    try:
        with open(arquivo, encoding="utf-8") as f:
            guardado = json.load(f)["cachedUsageUtilization"]
        lido = datetime.datetime.fromtimestamp(guardado["fetchedAtMs"] / 1000, datetime.timezone.utc)
        janelas = [{"kind": k, "usedPercent": round(w["utilization"]), "resetsAt": w.get("resets_at")}
                   for k in ("five_hour", "seven_day") if (w := guardado["utilization"].get(k))]
    except (OSError, ValueError, KeyError, TypeError):
        raise LookupError(falha or T('o Claude Code não guardou o percentual; abra o claude e rode /usage uma vez')) from None
    if not janelas:
        raise LookupError(T('o Claude Code não informou nenhuma janela de limite'))
    resultado = leitura(conta, lido, janelas)
    if not falha and (agora() - lido).total_seconds() > VALIDADE:
        falha = T('o claude /usage não atualizou o percentual')
    if falha:  # o número é o da última vez que deu certo
        resultado["aviso"] = falha
    return resultado


def codex(conta, binario):
    """Pergunta ao app-server do próprio Codex, sem chamar o modelo."""
    if not binario:
        raise LookupError(T('o comando codex não foi encontrado'))
    pedidos = [{"id": 1, "method": "initialize", "params": {"clientInfo": {"name": "uso-ia", "version": "1"}}},
               {"method": "initialized"}, {"id": 2, "method": "account/rateLimits/read"}]
    p = subprocess.Popen([binario, "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, cwd=AQUI)
    respostas = queue.Queue()

    def escuta():
        for linha in p.stdout:
            try:
                d = json.loads(linha)
            except ValueError:
                continue
            if isinstance(d, dict) and d.get("id") == 2:
                respostas.put(d)
                return
        respostas.put({})

    # Lê em outra linha: o prazo vale mesmo que um processo filho continue segurando a saída.
    threading.Thread(target=escuta, daemon=True).start()
    resposta = {}
    try:
        p.stdin.write("".join(json.dumps(m) + "\n" for m in pedidos).encode())
        p.stdin.flush()
        resposta = respostas.get(timeout=PRAZO)
    except (queue.Empty, OSError):
        pass
    finally:
        encerra(p)
        try:
            p.stdin.close()
            p.wait(5)
        except (OSError, subprocess.TimeoutExpired):
            pass
    try:
        limites = resposta["result"]["rateLimits"]
        tipos = {300: "five_hour", 10080: "seven_day"}
        janelas = [{"kind": tipos[w["windowDurationMins"]], "usedPercent": round(w["usedPercent"]),
                    "resetsAt": iso(w["resetsAt"]) if w.get("resetsAt") else None}
                   for w in (limites.get("primary"), limites.get("secondary")) if w and w.get("windowDurationMins") in tipos]
    except (KeyError, TypeError):
        raise LookupError(T('o codex não informou o limite; confira se está logado com a conta do ChatGPT')) from None
    if not janelas:
        raise LookupError(T('o codex não informou nenhuma janela de limite'))
    return leitura(conta, agora(), janelas)


def do_script(caminho):
    """Valores ANTHROPIC_* escritos num script (PowerShell, cmd ou sh)."""
    texto = texto_de(caminho)
    achados = {}
    for nome in ("ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"):
        m = re.search(nome + r"""["']?\s*=\s*["']?([^\s"'&;%$]+)""", texto)
        if m:
            achados[nome] = m.group(1)
    return achados


def do_perfil(pasta):
    env = {}
    for nome in ("settings.json", "settings.local.json"):
        try:
            with open(os.path.join(pasta, nome), encoding="utf-8-sig") as f:
                env.update(json.load(f).get("env") or {})
        except (OSError, ValueError, AttributeError, TypeError):
            continue
    return env


def chave_glm(cfg):
    """(chave, endereço base, de onde veio). A chave não é gravada nem mostrada."""
    glm = cfg.get("glm") or {}
    fontes = []
    if glm.get("perfil"):
        fontes.append(casa(glm["perfil"]))
    if glm.get("script"):
        fontes.append(casa(glm["script"]))
    fontes += sorted(p for p in glob.glob(os.path.join(glob.escape(os.path.expanduser("~")), ".claude*")) if os.path.isdir(p))
    for fonte in fontes:
        try:
            env = do_perfil(fonte) if os.path.isdir(fonte) else do_script(fonte)
        except OSError:
            continue
        chave, base = env.get("ANTHROPIC_AUTH_TOKEN"), env.get("ANTHROPIC_BASE_URL")
        if chave and base and urlsplit(str(base)).hostname in HOSTS_GLM:
            return str(chave), str(base), sem_casa(fonte)
    if os.environ.get("ZAI_API_KEY"):
        return os.environ["ZAI_API_KEY"], "https://api.z.ai/api/anthropic", T('variável ZAI_API_KEY')
    base = os.environ.get("ANTHROPIC_BASE_URL", "")
    if os.environ.get("ANTHROPIC_AUTH_TOKEN") and urlsplit(base).hostname in HOSTS_GLM:
        return os.environ["ANTHROPIC_AUTH_TOKEN"], base, T('variáveis ANTHROPIC_*')
    return None


class SemRedirecionar(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # um redirecionamento levaria a chave junto


def janelas_glm(resposta):
    dados = resposta.get("data") if isinstance(resposta.get("data"), dict) else resposta
    janelas = []
    for item in dados.get("limits") or []:
        # Planos por token mandam TOKENS_LIMIT; os novos, por créditos, CREDIT_LIMIT.
        if not isinstance(item, dict) or item.get("type") not in ("TOKENS_LIMIT", "CREDIT_LIMIT"):
            continue
        kind = {(3, 5): "five_hour", (6, 1): "seven_day"}.get((item.get("unit"), item.get("number")))
        usado = item.get("percentage")
        if not kind or not isinstance(usado, (int, float)):
            continue
        volta = item.get("nextResetTime")
        janelas.append({"kind": kind, "usedPercent": round(usado),
                        "resetsAt": iso(volta / 1000) if isinstance(volta, (int, float)) and volta > 0 else None})
    return janelas


def glm(conta, cfg):
    """Consulta o mesmo endereço do plugin oficial glm-plan-usage, da Z.ai. Não é uma API documentada."""
    achada = chave_glm(cfg)
    if not achada:
        raise LookupError(T('chave do GLM não encontrada; em config.json, informe glm.perfil ou glm.script'))
    chave, base, _ = achada
    partes = urlsplit(base)
    if partes.scheme not in ESQUEMAS_GLM or partes.hostname not in HOSTS_GLM:
        raise LookupError(T('endereço do GLM fora da lista permitida (tem de ser https na Z.ai ou na Zhipu)'))
    pedido = urllib.request.Request(f"{partes.scheme}://{partes.netloc}/api/monitor/usage/quota/limit",
                                    headers={"Authorization": chave, "Accept-Language": "en-US,en",
                                             "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(SemRedirecionar).open(pedido, timeout=20) as r:
            janelas = janelas_glm(json.load(r))
    except urllib.error.HTTPError as e:
        raise LookupError(T("a Z.ai respondeu HTTP {0}").format(e.code)) from None
    except (OSError, ValueError, AttributeError, TypeError) as e:
        raise LookupError(T('não deu para ler a resposta da Z.ai ({0})').format(type(e).__name__)) from None
    if not janelas:
        raise LookupError(T('a Z.ai não informou as janelas de 5 horas nem da semana (o formato pode ter mudado)'))
    return leitura(conta, agora(), janelas)


def fontes(cfg):
    """[(conta, linha de comando, função que lê)]. Só entram os planos que este computador tem."""
    saida = []
    binario_claude = programa("claude", cfg.get("claude"))
    pastas = {"~/.claude": "Claude"} | cfg.get("pastas_claude", {})
    for pasta, conta in pastas.items():
        pasta = casa(pasta)
        if not (binario_claude or os.path.isdir(pasta)):
            continue
        como = "claude" if pasta == casa("~/.claude") else T('claude com CLAUDE_CONFIG_DIR={0}').format(sem_casa(pasta))
        saida.append((conta, "Claude Code", como, lambda p=pasta, c=conta: claude(p, c, binario_claude)))
    binario_codex = programa("codex", cfg.get("codex"))
    if binario_codex or os.path.isdir(casa("~/.codex")):
        saida.append(("ChatGPT", "Codex", "codex", lambda: codex("ChatGPT", binario_codex)))
    binario_agy = programa_agy(cfg.get("agy"))
    if binario_agy:
        saida.append(("Gemini", "Antigravity CLI", "agy", lambda: agy("Gemini", binario_agy)))
    if cfg.get("glm") or chave_glm(cfg):
        saida.append(("GLM", T('Claude Code com GLM'), (cfg.get("glm") or {}).get("comando", "claude glm"), lambda: glm("GLM", cfg)))
    return saida


def coleta(anterior=None, cfg=None):
    """Lê tudo ao mesmo tempo. Se uma leitura falhar, fica a anterior (com a hora dela) e o motivo."""
    cfg = config() if cfg is None else cfg
    lidas, falhas = {}, {}

    def le(conta, funcao):
        try:
            lidas[conta] = funcao()
            if aviso := lidas[conta].pop("aviso", None):
                falhas[conta] = aviso
        except LookupError as e:
            falhas[conta] = str(e)
        except Exception as e:  # uma fonte com problema não pode derrubar as outras
            falhas[conta] = f"erro inesperado ({type(e).__name__})"

    lista = fontes(cfg)
    linhas = [threading.Thread(target=le, args=(conta, funcao)) for conta, _, _, funcao in lista]
    for t in linhas:
        t.start()
    for t in linhas:
        t.join()
    antes = {c["conta"]: c for c in (anterior or {}).get("contas", [])}
    return {"contas": [c for conta, *_ in lista if (c := lidas.get(conta) or antes.get(conta))],
            "executores": [{"conta": conta, "ferramenta": ferramenta, "como": como} for conta, ferramenta, como, _ in lista],
            "reserva_percent": cfg.get("reserva_percent", 20), "reservas": cfg.get("reservas", {}),
            "falhas": falhas, "geradoEm": agora().isoformat()}


def renovou(guardado):
    """Alguma janela guardada já passou da hora de renovar: o número dela não vale mais."""
    try:
        return any(datetime.datetime.fromisoformat(w["resetsAt"].replace("Z", "+00:00")) <= agora()
                   for c in guardado["contas"] for w in c["uso"]["windows"] if w.get("resetsAt"))
    except (KeyError, TypeError, ValueError, AttributeError):
        return True


def idade(conta):
    return (agora() - datetime.datetime.fromisoformat(conta["uso"]["at"])).total_seconds()


def envelheceu(guardado, validade=VALIDADE):
    """A validade conta da hora de cada leitura, não da hora em que o arquivo foi gravado.
    Conta que falhou fica de fora: já sai marcada, e reler a cada consulta só atrasaria."""
    try:
        return any(idade(c) >= validade
                   for c in guardado["contas"] if c["conta"] not in guardado["falhas"])
    except (KeyError, TypeError, ValueError):
        return True


def dados(validade=VALIDADE):
    """O que está guardado, ou uma coleta nova se tiver mais de `validade` segundos."""
    arquivo = os.path.join(PASTA_DADOS, "pc.json")
    try:
        with open(arquivo, encoding="utf-8") as f:
            guardado = json.load(f)
        idade = (agora() - datetime.datetime.fromisoformat(guardado["geradoEm"])).total_seconds()
    except (OSError, ValueError, KeyError, TypeError):
        guardado, idade = None, None
    if idade is not None and 0 <= idade < validade and not renovou(guardado) and not envelheceu(guardado, validade):
        return guardado
    novo = coleta(guardado)
    try:
        os.makedirs(PASTA_DADOS, exist_ok=True)
        temporario = f"{arquivo}.{os.getpid()}.tmp"
        with open(temporario, "w", encoding="ascii") as f:
            json.dump(novo, f)
        os.replace(temporario, arquivo)
    except OSError:  # no Windows, outra sessão lendo o arquivo impede a troca; a resposta não depende dela
        pass
    return novo


def versao(binario):
    if not binario:
        return T('não encontrado')
    try:
        _, saida = roda([binario, "--version"], 30, env=ambiente_limpo())
        return f"{sem_casa(binario)} ({saida.strip()[:60] or T('sem versão')})"
    except (OSError, subprocess.SubprocessError) as e:
        return T('{0} (não abriu: {1})').format(sem_casa(binario), type(e).__name__)


def diagnostico():
    """O que foi achado neste computador. Não mostra chave, senha, token nem texto de conversa."""
    cfg = config()
    print(T("Python {0} em {1}").format(sys.version.split()[0], sys.platform))
    print("claude:", versao(programa("claude", cfg.get("claude"))))
    print("codex: ", versao(programa("codex", cfg.get("codex"))))
    print("agy:   ", versao(programa_agy(cfg.get("agy"))))
    achada = chave_glm(cfg)
    print("GLM:   ", T('chave encontrada em {0} ({1})').format(achada[2], urlsplit(achada[1]).hostname) if achada else
          T('chave não encontrada (em config.json, informe glm.perfil ou glm.script)'))
    d = coleta(cfg=cfg)
    for c in d["contas"]:
        print(T('\n{0} (lido em {1})').format(c['conta'], c['uso']['at']))
        for w in c["uso"]["windows"]:
            nome = T("5 horas") if w["kind"] == "five_hour" else T("semana")
            volta = datetime.datetime.fromisoformat(w["resetsAt"].replace("Z", "+00:00")).astimezone() if w["resetsAt"] else None
            print(T("  {0}: {1}% usado, renova {2}").format(nome, w['usedPercent'], volta.strftime(T('%d/%m %H:%M')) if volta else T('sem data')))
    for conta, motivo in d["falhas"].items():
        print(T("\n{0}: SEM LEITURA. {1}").format(conta, motivo))
    if not d["executores"]:
        print(T("\nNenhum plano encontrado neste computador."))
    return 0 if d["contas"] and not d["falhas"] else 1
