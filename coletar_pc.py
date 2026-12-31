#!/usr/bin/env python3
"""Roda no PC. Junta o uso local (ccusage) e envia só números, projeto e título à VPS."""
import datetime, glob, json, os, shutil, sqlite3, subprocess, sys, threading

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # o -I tira a pasta do script do caminho
import contexto

DIAS = 90
DIAS_BLOCOS = 15  # cobre a janela semanal atual e a anterior
BLOCO = 15 * 60  # o uso dentro das janelas vai em trechos de 15 minutos
AQUI = os.path.dirname(os.path.abspath(__file__))
CCUSAGE = os.path.expanduser("~/.local/share/uso-ia/node_modules/.bin/ccusage")
FUSO = "America/Fortaleza"
def instante_de(texto):
    if not isinstance(texto, str):  # quem chama pula o registro ruim com TypeError, como antes
        raise TypeError("horário que não é texto")
    return datetime.datetime.fromisoformat(texto.replace("Z", "+00:00"))  # antes do Python 3.11 o "Z" não era aceito

def le_config():
    try:
        with open(os.environ.get("USOIA_CONFIG") or os.path.join(AQUI, "config.json"), encoding="utf-8") as f:
            return json.load(f)
    except OSError:
        sys.exit("Falta o config.json: copie o config.exemplo.json e preencha.")

CONFIG = le_config()
RAIZ = CONFIG.get("pasta_projetos", "Developer")  # pasta que junta os projetos, dentro da pasta pessoal
# Conta de cada ferramenta neste PC, no formato "Nome do plano (PC)".
CONTAS = {f: f"{f} (PC)" for f in ("claude", "codex", "opencode", "gemini", "antigravity")} | CONFIG.get("contas_pc", {})

# Pastas do Claude Code e a conta de cada uma. Quem usa outra conta com CLAUDE_CONFIG_DIR acrescenta em "pastas_claude".
CLAUDES = {os.path.expanduser(p): c for p, c in ({"~/.claude": CONTAS["claude"]} | CONFIG.get("pastas_claude", {})).items()}

def registros(*partes):
    """Arquivos de todas as pastas do Claude Code."""
    return [a for base in CLAUDES for a in glob.glob(os.path.join(base, "projects", *partes), recursive=True)]

def registros_codex():
    """(id, arquivo) das sessões do Codex, inclusive as arquivadas. O id é o mesmo "period" do ccusage."""
    for pasta in ("~/.codex/sessions", "~/.codex/archived_sessions"):
        raiz = os.path.expanduser(pasta)
        for arq in glob.glob(raiz + "/**/*.jsonl", recursive=True):
            yield os.path.relpath(arq, raiz)[:-6], arq

def titulos_t3():
    """id da sessão do Codex -> título no T3 Code. O banco é interno do T3: se mudar, fica sem título."""
    banco = os.path.expanduser("~/.t3/userdata/statev2.sqlite")
    if not os.path.exists(banco):
        return {}
    try:
        con = sqlite3.connect(f"file:{banco}?mode=ro", uri=True, timeout=5)
        try:
            linhas = con.execute("select p.payload_json, t.title from orchestration_v2_projection_provider_threads p "
                                 "join orchestration_v2_projection_threads t using (thread_id) where p.driver = 'codex'").fetchall()
        finally:
            con.close()
        return {(json.loads(p).get("nativeThreadRef") or {}).get("nativeId"): titulo for p, titulo in linhas}
    except (sqlite3.Error, ValueError, AttributeError) as e:
        print(f"Sem os títulos do T3 Code: {type(e).__name__}", file=sys.stderr)
        return {}

def projeto_de(cwd):
    if not cwd:
        return "sem projeto"
    if "scratch-workspaces" in cwd or "/.t3/scratch/" in cwd:
        return "conversas sem pasta"
    casa = os.path.expanduser("~").replace("\\", "/")
    cwd = cwd.replace("\\", "/")  # no Windows os registros trazem barra invertida
    resto = cwd[len(casa):].strip("/") if cwd.startswith(casa) else cwd.strip("/")
    partes = resto.split("/")
    if partes[:2] == [".t3", "worktrees"] and len(partes) > 2:  # .t3/worktrees/<repositório>/<branch>
        return partes[2]
    if partes[0] == RAIZ and len(partes) > 1:
        return partes[1]
    return partes[-1] or "pasta pessoal"

def metadados():
    """id de sessão -> (projeto, título)."""
    meta = {}
    for arq in registros("*", "*.jsonl"):
        cwd = titulo = None
        with open(arq, errors="ignore") as f:
            for linha in f:
                if '"cwd"' not in linha and "-title" not in linha:
                    continue
                try:
                    d = json.loads(linha)
                except ValueError:
                    continue
                cwd = cwd or d.get("cwd")
                if d.get("type") == "custom-title":
                    titulo = d.get("customTitle")
                elif d.get("type") == "ai-title":
                    titulo = titulo or d.get("aiTitle")
        meta[os.path.basename(arq)[:-6]] = (projeto_de(cwd), titulo)
    titulos = titulos_t3()
    for chave, arq in registros_codex():
        with open(arq, errors="ignore") as f:
            try:
                cwd = json.loads(f.readline()).get("payload", {}).get("cwd")
            except ValueError:
                cwd = None
        meta[chave] = (projeto_de(cwd), titulos.get(chave[-36:]))  # o nome do arquivo termina no id
    return meta

def do_app():
    """O app do Claude sabe o título de cada sessão e de qual ela foi ramificada."""
    sessoes = {}
    for arq in glob.glob(os.path.expanduser("~/.config/Claude*/claude-code-sessions/*/*/local_*.json")):
        try:
            with open(arq) as f:
                d = json.load(f)
        except (OSError, ValueError):
            continue
        sessoes[d.get("sessionId")] = d
    saida = {}
    for d in sessoes.values():
        pai = sessoes.get(d.get("forkedFromSessionId")) or {}
        saida[d.get("cliSessionId")] = (d.get("title"), pai.get("title"), pai.get("cliSessionId"))
    return saida

def criacao(arquivos):
    """[(quando o arquivo nasceu, arquivo)]."""
    if os.name == "nt":  # st_birthtime a partir do Python 3.12; antes, no Windows, st_ctime é a criação
        return [(int(getattr(s := os.stat(a), "st_birthtime", s.st_ctime)), a) for a in arquivos]
    if not arquivos:
        return []
    saida = subprocess.run(["stat", "-c", "%W\t%n", "--", *arquivos], capture_output=True, text=True).stdout
    return [(int(quando), arq) for quando, arq in (linha.split("\t", 1) for linha in saida.splitlines())]

def claude(app, primeiro_dia):
    """Uso do Claude Code por sessão, dia e modelo.

    Uma ramificação copia as mensagens do chat de origem para o arquivo dela. Cada mensagem conta
    uma vez só, na sessão de origem. (O ccusage também conta uma vez, mas podia dar à ramificação.)

    Devolve (por dia, em trechos de 15 minutos).
    """
    conta_de = {arq: (base, conta) for base, conta in CLAUDES.items()
                for arq in glob.glob(base + "/projects/**/*.jsonl", recursive=True)}
    arquivos = list(conta_de)
    partes_de = lambda arq: os.path.relpath(arq, conta_de[arq][0] + "/projects").split(os.sep)
    sessao_de = lambda arq: partes_de(arq)[1].removesuffix(".jsonl")
    # O arquivo da origem é o mais antigo (subagentes seguem a data da sessão deles).
    nasceu = {}
    for arq in arquivos:
        sid = sessao_de(arq)
        hora = os.stat(arq).st_mtime
        nasceu.setdefault(sid, hora)
    nascimento = {}
    for quando, arq in criacao(arquivos):
        if len(partes_de(arq)) == 2:
            nascimento[sessao_de(arq)] = int(quando)

    def geracoes(sid):
        n, vistos = 0, set()
        while sid in app and app[sid][2] and sid not in vistos:
            vistos.add(sid)
            sid, n = app[sid][2], n + 1
        return n

    mensagens = {}  # id -> [ordem, conta, sessão, dia, instante, modelo, entrada, saída, gravado, lido]
    fuso = datetime.timezone(datetime.timedelta(hours=-3))
    for arq in arquivos:
        sid = sessao_de(arq)
        ordem = (geracoes(sid), nascimento.get(sid) or nasceu[sid])
        with open(arq, errors="ignore") as f:
            for linha in f:
                if '"usage"' not in linha:
                    continue
                try:
                    d = json.loads(linha)
                    m = d["message"]
                    u = m["usage"]
                    hora = instante_de(d["timestamp"])
                    dia = hora.astimezone(fuso).date().isoformat()
                except (ValueError, KeyError, TypeError):
                    continue
                if not m.get("id") or m.get("model") == "<synthetic>":
                    continue
                valores = [u.get(k) or 0 for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")]
                antes = mensagens.get(m["id"])
                if antes is None or ordem < antes[0]:
                    mensagens[m["id"]] = [ordem, conta_de[arq][1], sid, dia, hora.timestamp(), m.get("model"), *valores]
                elif ordem == antes[0]:  # a mesma resposta aparece várias vezes enquanto é gerada
                    antes[6:] = map(max, antes[6:], valores)
    total, trechos = {}, {}
    corte = datetime.datetime.now().timestamp() - DIAS_BLOCOS * 86400
    for _, conta, sid, dia, instante, modelo, entrada, saiu, gravado, lido in mensagens.values():
        novo = entrada + saiu + gravado
        if dia >= primeiro_dia:
            t = total.setdefault((conta, sid, dia, modelo), [0, 0])
            t[0] += novo
            t[1] += lido
        if instante >= corte:
            t = trechos.setdefault((conta, sid, int(instante // BLOCO) * BLOCO, modelo), [0, 0])
            t[0] += novo
            t[1] += lido
    lista = lambda d: [(*chave, n, c) for chave, (n, c) in d.items() if n or c]
    return lista(total), lista(trechos)

def blocos_codex(corte):
    """Uso do Codex em trechos de 15 minutos, pelos registros de sessão (o ccusage só dá o dia)."""
    trechos = {}
    for sid, arq in registros_codex():
        if os.path.getmtime(arq) < corte:
            continue
        modelo, anterior = None, None
        with open(arq, errors="ignore") as f:
            for linha in f:
                if '"token_count"' not in linha and '"turn_context"' not in linha:
                    continue
                try:
                    d = json.loads(linha)
                    p = d.get("payload") or {}
                    if d.get("type") == "turn_context":
                        modelo = p.get("model") or modelo
                        continue
                    info = p.get("info") or {}
                    u = info.get("last_token_usage")
                    if not u or info.get("total_token_usage") == anterior:  # o mesmo evento, repetido
                        continue
                    anterior = info.get("total_token_usage")
                    instante = instante_de(d["timestamp"]).timestamp()
                except (ValueError, KeyError, TypeError, AttributeError):
                    continue
                if instante < corte:
                    continue
                lido = u.get("cached_input_tokens") or 0
                t = trechos.setdefault((CONTAS["codex"], sid, int(instante // BLOCO) * BLOCO, modelo), [0, 0])
                t[0] += max(0, (u.get("input_tokens") or 0) - lido) + (u.get("output_tokens") or 0)
                t[1] += lido
    return [(*chave, n, c) for chave, (n, c) in trechos.items() if n or c]

def ccusage(dia):
    if CONFIG.get("sem_ccusage"):
        return []
    # O serviço do systemd não herda o PATH do terminal: com Node por fnm ou nvm, informe a pasta em "node".
    node = os.path.expanduser(CONFIG.get("node") or "")
    env = dict(os.environ, DO_NOT_TRACK="1", PATH=os.pathsep.join(filter(None, [node, os.environ.get("PATH", "")])))
    out = subprocess.run([CCUSAGE, "session", "--json", "--offline", "--since", dia, "--until", dia, "--timezone", FUSO],
                         capture_output=True, text=True, check=True, env=env, cwd=AQUI).stdout
    return json.loads(out).get("session", [])

def atividade():
    """Trechos em que o Claude Code ou o Codex deste PC estavam gerando (últimos 15 dias)."""
    corte = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=DIAS_BLOCOS)).timestamp()
    fontes = [(conta, glob.glob(base + "/projects/**/*.jsonl", recursive=True), '"usage"') for base, conta in CLAUDES.items()]
    fontes.append((CONTAS["codex"], [arq for _, arq in registros_codex()], '"timestamp"'))
    trechos = []
    for conta, arquivos, marca in fontes:
        instantes = []
        for arq in arquivos:
            if os.path.getmtime(arq) < corte:
                continue
            with open(arq, errors="ignore") as f:
                for linha in f:
                    if marca not in linha:
                        continue
                    try:
                        t = instante_de(json.loads(linha)["timestamp"]).timestamp()
                    except (ValueError, KeyError, TypeError):
                        continue
                    if t > corte:
                        instantes.append(t)
        juntos = []
        for t in sorted(instantes):
            if juntos and t - juntos[-1][1] < 300:
                juntos[-1][1] = t
            else:
                juntos.append([t, t])
        iso = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat()
        trechos += [{"conta": conta, "de": iso(a), "ate": iso(b)} for a, b in juntos]
    return trechos

def leitura(conta, lido, janelas):
    # Mesmo formato de hora do agentes.chat: a página compara as duas como texto.
    return {"conta": conta, "uso": {"at": lido.isoformat(timespec="milliseconds").replace("+00:00", "Z"), "windows": janelas}}

def limites_codex():
    """Percentual do plano no Codex, pelo app-server dele: uma consulta, sem chamar o modelo."""
    binario = os.path.expanduser(CONFIG.get("codex") or shutil.which("codex") or "/usr/lib/chatgpt/resources/codex")
    if not os.path.exists(binario):
        return []
    pedidos = [{"id": 1, "method": "initialize", "params": {"clientInfo": {"name": "uso-ia", "version": "1"}}},
               {"method": "initialized"}, {"id": 2, "method": "account/rateLimits/read"}]
    try:
        with subprocess.Popen([binario, "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, text=True, cwd=AQUI) as p:
            prazo = threading.Timer(60, p.kill)
            prazo.start()
            try:
                p.stdin.write("".join(json.dumps(m) + "\n" for m in pedidos))
                p.stdin.flush()
                resposta = next((d for d in map(json.loads, p.stdout) if d.get("id") == 2), {})
            finally:
                prazo.cancel()
                p.kill()
        limites = resposta["result"]["rateLimits"]
        tipos = {300: "five_hour", 10080: "seven_day"}
        janelas = [{"kind": tipos[w["windowDurationMins"]], "usedPercent": round(w["usedPercent"]),
                    "resetsAt": datetime.datetime.fromtimestamp(w["resetsAt"], datetime.timezone.utc).isoformat() if w.get("resetsAt") else None}
                   for w in (limites.get("primary"), limites.get("secondary")) if w and w.get("windowDurationMins") in tipos]
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"Sem leitura nova de {CONTAS['codex']}: {type(e).__name__}", file=sys.stderr)
        return []
    return [leitura(CONTAS["codex"], datetime.datetime.now(datetime.timezone.utc), janelas)] if janelas else []

def limites():
    """Percentual do plano de cada pasta do Claude Code.

    O /usage não chama o modelo: só busca o percentual e o Claude Code o guarda no .claude.json. Sobem daqui
    apenas percentual, renovação e hora da leitura. Se o comando falhar, vale a última leitura guardada.
    """
    binario = os.path.expanduser(CONFIG.get("claude") or "~/.local/bin/claude")
    padrao = os.path.expanduser("~/.claude")
    saida = []
    for base, conta in CLAUDES.items():
        env = {k: v for k, v in os.environ.items() if k != "CLAUDE_CONFIG_DIR"}
        if base != padrao:  # na pasta padrão o .claude.json fica fora dela, e definir a variável mudaria isso
            env["CLAUDE_CONFIG_DIR"] = base
        try:
            subprocess.run([binario, "-p", "/usage", "--no-session-persistence"], env=env, cwd=AQUI,
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=60, check=True)
        except (OSError, subprocess.SubprocessError) as e:
            print(f"Sem leitura nova de {conta}: {type(e).__name__}", file=sys.stderr)
        try:
            with open(os.path.expanduser("~/.claude.json") if base == padrao else os.path.join(base, ".claude.json")) as f:
                cache = json.load(f)["cachedUsageUtilization"]
            lido = datetime.datetime.fromtimestamp(cache["fetchedAtMs"] / 1000, datetime.timezone.utc)
            janelas = [{"kind": k, "usedPercent": round(w["utilization"]), "resetsAt": w.get("resets_at")}
                       for k in ("five_hour", "seven_day") if (w := cache["utilization"].get(k))]
        except (OSError, ValueError, KeyError, TypeError):
            continue
        saida.append(leitura(conta, lido, janelas))
    return saida + limites_codex()

def contextos(meta, app):
    corte = (datetime.datetime.now() - datetime.timedelta(days=DIAS)).timestamp()
    principais = {os.path.basename(a)[:-6]: a for a in registros("*", "*.jsonl")}
    saida = []
    fontes = [(sid, arq, contexto.claude, "claude") for sid, arq in principais.items()]
    fontes += [(sid, arq, contexto.codex, "codex") for sid, arq in registros_codex()]
    for sid, arq, ler, ferramenta in fontes:
        if os.path.getmtime(arq) < corte:
            continue
        nome, origem, pai = app.get(sid, (None, None, None))
        herdados = {u for u, _ in contexto.claude(principais[pai])[1]} if pai in principais else ()
        r = contexto.resumo(*ler(arq), herdados=herdados)
        if r:
            r["partes"] = contexto.partes(arq, ferramenta, r["agora"])
            projeto, titulo = meta.get(sid, (None, None))
            saida.append({"id": sid, "quem": projeto or ferramenta, "tarefa": nome or titulo, "ramoDe": origem, **r})
    return saida

def executores():
    """As linhas de comando deste PC e de qual conta cada uma gasta, para qualquer orquestrador usar.

    Só a ferramenta, a pasta de configuração e o nome da conta, nada de chaves.
    """
    padrao, casa = os.path.expanduser("~/.claude"), os.path.expanduser("~")
    saida = [{"ferramenta": "Claude Code", "conta": conta,
              "como": "claude" if base == padrao else "CLAUDE_CONFIG_DIR=" + base.replace(casa, "~", 1) + " claude"}
             for base, conta in CLAUDES.items() if os.path.isdir(base)]
    if os.path.isdir(os.path.expanduser("~/.codex")):
        saida.append({"ferramenta": "Codex", "conta": CONTAS["codex"], "como": "codex"})
    return saida

def envia(nome, texto):
    alvo = "/opt/uso-ia/www/data/" + nome
    subprocess.run(["ssh", "-o", "BatchMode=yes", CONFIG["servidor"],
                    f"cat > {alvo}.tmp && chmod 644 {alvo}.tmp && mv {alvo}.tmp {alvo}"],
                   input=texto, text=True, check=True, timeout=60)

def do_orcamento():
    """O que o MCP precisa para dizer onde dá para trabalhar: executores e a reserva que o usuário quer em cada conta."""
    return {"executores": executores(), "reserva_percent": CONFIG.get("reserva_percent", 20), "reservas": CONFIG.get("reservas", {})}

def anota_leituras():
    """Só o percentual de cada conta: leve o bastante para rodar de poucos em poucos minutos.

    Guarda num arquivo local (para medir a precisão depois) e envia a última leitura ao painel.
    """
    arquivo = os.path.expanduser("~/.local/share/uso-ia/leituras.jsonl")
    os.makedirs(os.path.dirname(arquivo), exist_ok=True)
    lidas = limites()
    with open(arquivo, "a") as f:
        for l in lidas:
            f.write(json.dumps(l, ensure_ascii=False) + "\n")
    envia("leituras_pc.json", json.dumps({"contas": lidas, **do_orcamento()}, ensure_ascii=False))

def main():
    if sys.argv[1:] == ["--leituras"]:
        return anota_leituras()
    meta = metadados()
    hoje = datetime.date.today()
    linhas = []
    app = do_app()

    def linha(ferramenta, sid, dia, modelo, novo, cache, conta=None):
        projeto, titulo = meta.get(sid, (None, None))
        nome, origem, _ = app.get(sid, (None, None, None))
        linhas.append({"at": dia + "T12:00:00-03:00", "conta": conta or CONTAS.get(ferramenta, ferramenta + " (PC)"),
                       "ferramenta": ferramenta, "quem": projeto or ferramenta, "tarefa": nome or titulo,
                       "ramoDe": origem, "id": sid, "modelo": modelo, "novo": novo, "cache": cache})

    por_dia, do_claude = claude(app, (hoje - datetime.timedelta(days=DIAS - 1)).isoformat())
    for conta, sid, dia, modelo, novo, cache in por_dia:
        linha("claude", sid, dia, modelo, novo, cache, conta)

    blocos = []
    # Sem o ccusage, o gasto diário do Codex sai destes trechos: precisa do período inteiro.
    corte_codex = datetime.datetime.now().timestamp() - (DIAS if CONFIG.get("sem_ccusage") else DIAS_BLOCOS) * 86400
    for ferramenta, lista in (("claude", do_claude), ("codex", blocos_codex(corte_codex))):
        for conta, sid, inicio, modelo, novo, cache in lista:
            projeto, titulo = meta.get(sid, (None, None))
            nome, origem, _ = app.get(sid, (None, None, None))
            blocos.append({"at": datetime.datetime.fromtimestamp(inicio, datetime.timezone.utc).isoformat(), "conta": conta,
                           "quem": projeto or ferramenta, "tarefa": nome or titulo, "ramoDe": origem, "id": sid,
                           "modelo": modelo, "novo": novo, "cache": cache})
    for i in range(DIAS):
        dia = (hoje - datetime.timedelta(days=i)).isoformat()
        for s in ccusage(dia):
            if s["agent"] == "claude":
                continue
            for m in s.get("modelBreakdowns") or []:
                linha(s["agent"], s["period"], dia, m["modelName"],
                      m.get("inputTokens", 0) + m.get("outputTokens", 0) + m.get("cacheCreationTokens", 0),
                      m.get("cacheReadTokens", 0))
    dados = {"raiz": RAIZ, "linhas": linhas, "blocos": blocos, "atividade": atividade(), "contextos": contextos(meta, app), "contas": [] if CONFIG.get("sem_limites") else limites(), **do_orcamento(), "geradoEm": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    texto = json.dumps(dados, ensure_ascii=False)
    if len(sys.argv) > 1:
        open(sys.argv[1], "w").write(texto)
        return
    envia("pc.json", texto)

main()
