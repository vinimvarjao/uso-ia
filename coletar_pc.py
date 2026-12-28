#!/usr/bin/env python3
"""Roda no PC. Junta o uso local (ccusage) e envia só números, projeto e título à VPS."""
import datetime, glob, json, os, subprocess, sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # o -I tira a pasta do script do caminho
import contexto

DIAS = 90
AQUI = os.path.dirname(os.path.abspath(__file__))
CCUSAGE = os.path.expanduser("~/.local/share/uso-ia/node_modules/.bin/ccusage")
FUSO = "America/Fortaleza"
def le_config():
    try:
        with open(os.path.join(AQUI, "config.json")) as f:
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

def projeto_de(cwd):
    if not cwd:
        return "sem projeto"
    if "scratch-workspaces" in cwd:
        return "conversas sem pasta"
    casa = os.path.expanduser("~")
    resto = cwd[len(casa):].strip("/") if cwd.startswith(casa) else cwd.strip("/")
    partes = resto.split("/")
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
    for arq in glob.glob(os.path.expanduser("~/.codex/sessions/*/*/*/*.jsonl")):
        with open(arq, errors="ignore") as f:
            try:
                cwd = json.loads(f.readline()).get("payload", {}).get("cwd")
            except ValueError:
                cwd = None
        chave = os.path.relpath(arq, os.path.expanduser("~/.codex/sessions"))[:-6]
        meta[chave] = (projeto_de(cwd), None)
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

def claude(app, primeiro_dia):
    """Uso do Claude Code por sessão, dia e modelo.

    Uma ramificação copia as mensagens do chat de origem para o arquivo dela. Cada mensagem conta
    uma vez só, na sessão de origem. (O ccusage também conta uma vez, mas podia dar à ramificação.)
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
    saida = subprocess.run(["stat", "-c", "%W\t%n", "--", *arquivos], capture_output=True, text=True).stdout
    nascimento = {}
    for linha in saida.splitlines():
        quando, arq = linha.split("\t", 1)
        if len(partes_de(arq)) == 2:
            nascimento[sessao_de(arq)] = int(quando)

    def geracoes(sid):
        n, vistos = 0, set()
        while sid in app and app[sid][2] and sid not in vistos:
            vistos.add(sid)
            sid, n = app[sid][2], n + 1
        return n

    mensagens = {}  # id -> [ordem, conta, sessão, dia, modelo, entrada, saída, gravado, lido]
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
                    dia = datetime.datetime.fromisoformat(d["timestamp"]).astimezone(fuso).date().isoformat()
                except (ValueError, KeyError, TypeError):
                    continue
                if not m.get("id") or m.get("model") == "<synthetic>":
                    continue
                valores = [u.get(k) or 0 for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")]
                antes = mensagens.get(m["id"])
                if antes is None or ordem < antes[0]:
                    mensagens[m["id"]] = [ordem, conta_de[arq][1], sid, dia, m.get("model"), *valores]
                elif ordem == antes[0]:  # a mesma resposta aparece várias vezes enquanto é gerada
                    antes[5:] = map(max, antes[5:], valores)
    total = {}
    for _, conta, sid, dia, modelo, entrada, saiu, gravado, lido in mensagens.values():
        if dia >= primeiro_dia:
            t = total.setdefault((conta, sid, dia, modelo), [0, 0])
            t[0] += entrada + saiu + gravado
            t[1] += lido
    return [(conta, sid, dia, modelo, n, c) for (conta, sid, dia, modelo), (n, c) in total.items() if n or c]

def ccusage(dia):
    # O serviço do systemd não herda o PATH do terminal: com Node por fnm ou nvm, informe a pasta em "node".
    node = os.path.expanduser(CONFIG.get("node") or "")
    env = dict(os.environ, DO_NOT_TRACK="1", PATH=os.pathsep.join(filter(None, [node, os.environ.get("PATH", "")])))
    out = subprocess.run([CCUSAGE, "session", "--json", "--offline", "--since", dia, "--until", dia, "--timezone", FUSO],
                         capture_output=True, text=True, check=True, env=env, cwd=AQUI).stdout
    return json.loads(out).get("session", [])

def atividade():
    """Trechos em que o Claude Code ou o Codex deste PC estavam gerando (últimos 8 dias)."""
    corte = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=8)).timestamp()
    fontes = [(conta, base + "/projects/**/*.jsonl", '"usage"') for base, conta in CLAUDES.items()]
    fontes.append((CONTAS["codex"], os.path.expanduser("~/.codex/sessions/**/*.jsonl"), '"timestamp"'))
    trechos = []
    for conta, padrao, marca in fontes:
        instantes = []
        for arq in glob.glob(padrao, recursive=True):
            if os.path.getmtime(arq) < corte:
                continue
            with open(arq, errors="ignore") as f:
                for linha in f:
                    if marca not in linha:
                        continue
                    try:
                        t = datetime.datetime.fromisoformat(json.loads(linha)["timestamp"]).timestamp()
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

def contextos(meta, app):
    corte = (datetime.datetime.now() - datetime.timedelta(days=DIAS)).timestamp()
    principais = {os.path.basename(a)[:-6]: a for a in registros("*", "*.jsonl")}
    codex = os.path.expanduser("~/.codex/sessions")
    saida = []
    fontes = [(sid, arq, contexto.claude, "claude") for sid, arq in principais.items()]
    fontes += [(os.path.relpath(a, codex)[:-6], a, contexto.codex, "codex") for a in glob.glob(codex + "/**/*.jsonl", recursive=True)]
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

def main():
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

    for conta, sid, dia, modelo, novo, cache in claude(app, (hoje - datetime.timedelta(days=DIAS - 1)).isoformat()):
        linha("claude", sid, dia, modelo, novo, cache, conta)
    for i in range(DIAS):
        dia = (hoje - datetime.timedelta(days=i)).isoformat()
        for s in ccusage(dia):
            if s["agent"] == "claude":
                continue
            for m in s.get("modelBreakdowns") or []:
                linha(s["agent"], s["period"], dia, m["modelName"],
                      m.get("inputTokens", 0) + m.get("outputTokens", 0) + m.get("cacheCreationTokens", 0),
                      m.get("cacheReadTokens", 0))
    dados = {"raiz": RAIZ, "linhas": linhas, "atividade": atividade(), "contextos": contextos(meta, app), "geradoEm": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    texto = json.dumps(dados, ensure_ascii=False)
    if len(sys.argv) > 1:
        open(sys.argv[1], "w").write(texto)
        return
    alvo = "/opt/uso-ia/www/data/pc.json"
    subprocess.run(["ssh", "-o", "BatchMode=yes", CONFIG["servidor"],
                    f"cat > {alvo}.tmp && chmod 644 {alvo}.tmp && mv {alvo}.tmp {alvo}"],
                   input=texto, text=True, check=True)

main()
