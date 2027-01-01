"""Testa o MCP local com pasta pessoal, claude, codex e Z.ai de mentira. Não toca nas contas reais."""
import http.server, json, os, shutil, subprocess, sys, tempfile, threading, time
os.environ["USOIA_IDIOMA"] = "pt"  # os testes conferem os textos em português

AQUI = os.path.dirname(os.path.abspath(__file__))
CASA = tempfile.mkdtemp(prefix="uso ia é ")  # espaço e acento, como um nome de usuário do Windows pode ter
for nome in [n for n in os.environ if n.upper().startswith(("ANTHROPIC_", "ZAI_", "CLAUDE_CONFIG"))]:
    del os.environ[nome]
os.environ["HOME"] = os.environ["USERPROFILE"] = CASA
sys.path.insert(0, AQUI)
import limites

FUTURO = int(time.time()) + 3600
CHAVE = "chave-falsa-do-teste"


def grava(caminho, texto):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "w", encoding="utf-8") as f:
        f.write(texto)


def falso(nome, codigo):
    """Um programa de mentira: .cmd no Windows (como os instalados pelo npm), script no Linux."""
    script = os.path.join(CASA, "bin", nome + ".py")
    grava(script, codigo)
    if os.name == "nt":
        caminho = os.path.join(CASA, "bin", nome + ".cmd")
        grava(caminho, f'@echo off\nchcp 65001 >nul\n"{sys.executable}" "%~dp0{nome}.py" %*\n')
    else:
        caminho = os.path.join(CASA, "bin", nome)
        grava(caminho, f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n')
        os.chmod(caminho, 0o755)
    return caminho


falso("claude", f"""
import json, os, sys, time
if "ANTHROPIC_BASE_URL" in os.environ: sys.exit(3)
if os.path.exists(os.path.join(os.path.expanduser("~"), "claude-falha")): sys.exit(1)
if os.path.exists(os.path.join(os.path.expanduser("~"), "claude-parado")): sys.exit(0)
if sys.argv[1:2] == ["-p"]:
    cache = {{"fetchedAtMs": time.time() * 1000, "utilization": {{"five_hour": {{"utilization": 12.4, "resets_at": "2999-01-01T00:00:00Z"}},
             "seven_day": {{"utilization": 90, "resets_at": "2999-01-02T00:00:00+00:00"}}}}}}
    with open(os.path.join(os.path.expanduser("~"), ".claude.json"), "w", encoding="utf-8") as f:
        json.dump({{"cachedUsageUtilization": cache, "outro": "é"}}, f, ensure_ascii=False)
else:
    print("9.9.9 (falso)")
""")
falso("codex", f"""
import json, sys
for linha in sys.stdin:
    if json.loads(linha).get("id") == 2:
        print(json.dumps({{"method": "aviso"}}))
        print(json.dumps({{"id": 2, "result": {{"rateLimits": {{"primary": {{"usedPercent": 40, "windowDurationMins": 300, "resetsAt": {FUTURO}}},
              "secondary": {{"usedPercent": 7, "windowDurationMins": 10080, "resetsAt": {FUTURO}}}}}}}}}), flush=True)
""")
os.environ["PATH"] = os.path.join(CASA, "bin") + os.pathsep + os.environ["PATH"]
os.environ["ANTHROPIC_BASE_URL"] = "https://exemplo.invalid"  # o claude de mentira falha se isto vazar para ele


class Zai(http.server.BaseHTTPRequestHandler):
    pedidos = []

    def do_GET(self):
        self.pedidos.append((self.path, self.headers.get("Authorization")))
        if self.path.startswith("/desvio"):
            self.send_response(200)
        elif Zai.modo == "desvio":
            self.send_response(302)
            self.send_header("Location", "/desvio")
        else:
            self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps({"success": True, "data": {"level": "lite", "limits": [
            {"type": "TOKENS_LIMIT", "unit": 3, "number": 5, "percentage": 33, "nextResetTime": FUTURO * 1000},
            {"type": "CREDIT_LIMIT", "unit": 6, "number": 1, "percentage": 5},
            {"type": "TIME_LIMIT", "unit": 5, "number": 1, "percentage": 99}]}}).encode())

    def log_message(self, *args):
        pass


Zai.modo = "ok"
servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Zai)
threading.Thread(target=servidor.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{servidor.server_port}/api/anthropic"
limites.HOSTS_GLM, limites.ESQUEMAS_GLM = ("127.0.0.1",), ("http",)
grava(os.path.join(CASA, ".claude-glm", "settings.json"),
      json.dumps({"env": {"ANTHROPIC_AUTH_TOKEN": CHAVE, "ANTHROPIC_BASE_URL": BASE}}))

try:
    # Os três planos, lidos de uma vez.
    d = limites.coleta(cfg={})
    assert not d["falhas"], d["falhas"]
    lidas = {c["conta"]: {w["kind"]: w for w in c["uso"]["windows"]} for c in d["contas"]}
    assert set(lidas) == {"Claude", "ChatGPT", "GLM"}, lidas
    assert lidas["Claude"]["five_hour"]["usedPercent"] == 12 and lidas["Claude"]["seven_day"]["usedPercent"] == 90
    assert lidas["ChatGPT"]["five_hour"]["usedPercent"] == 40
    assert lidas["GLM"]["five_hour"]["usedPercent"] == 33 and lidas["GLM"]["seven_day"]["resetsAt"] is None
    assert Zai.pedidos[-1] == ("/api/monitor/usage/quota/limit", CHAVE)
    assert CHAVE not in json.dumps(d), "a chave não pode ir para o arquivo"

    # Um redirecionamento não é seguido (levaria a chave) e a leitura anterior fica.
    Zai.modo, antes = "desvio", len(Zai.pedidos)
    d2 = limites.coleta(d, cfg={})
    assert "302" in d2["falhas"]["GLM"], d2["falhas"]
    assert [p for p, _ in Zai.pedidos[antes:]] == ["/api/monitor/usage/quota/limit"]
    assert [c for c in d2["contas"] if c["conta"] == "GLM"], "deveria manter a última leitura"
    Zai.modo = "ok"

    # Chave escrita num script, nos três formatos de terminal.
    for i, texto in enumerate(('$env:ANTHROPIC_AUTH_TOKEN = "{c}"\n$env:ANTHROPIC_BASE_URL="{b}"\n',
                               'set "ANTHROPIC_AUTH_TOKEN={c}"\nset ANTHROPIC_BASE_URL={b}\n',
                               "export ANTHROPIC_AUTH_TOKEN='{c}'\nexport ANTHROPIC_BASE_URL={b}\n")):
        script = os.path.join(CASA, f"glm{i}.txt")
        grava(script, texto.format(c=CHAVE, b=BASE))
        assert limites.do_script(script) == {"ANTHROPIC_AUTH_TOKEN": CHAVE, "ANTHROPIC_BASE_URL": BASE}, i

    # Script em UTF-16, como o Out-File do PowerShell 5.1 grava.
    with open(os.path.join(CASA, "glm16.ps1"), "w", encoding="utf-16") as f:
        f.write(f'$env:ANTHROPIC_AUTH_TOKEN="{CHAVE}"\r\n$env:ANTHROPIC_BASE_URL="{BASE}"\r\n')
    assert limites.do_script(os.path.join(CASA, "glm16.ps1"))["ANTHROPIC_AUTH_TOKEN"] == CHAVE

    # /usage falhou: o número antigo aparece, mas o plano não é recomendado.
    grava(os.path.join(CASA, "claude-falha"), "1")
    d3 = limites.coleta(d, cfg={})
    os.remove(os.path.join(CASA, "claude-falha"))
    assert "código 1" in d3["falhas"]["Claude"] and "aviso" not in json.dumps(d3["contas"]), d3["falhas"]

    # /usage "deu certo" mas não atualizou: cache velho não passa por atual.
    arquivo = os.path.join(CASA, ".claude.json")
    with open(arquivo, encoding="utf-8") as f:
        parado = json.load(f)
    parado["cachedUsageUtilization"]["fetchedAtMs"] -= 12 * 60_000
    grava(arquivo, json.dumps(parado))
    grava(os.path.join(CASA, "claude-parado"), "1")
    assert "não atualizou" in limites.coleta(d, cfg={})["falhas"]["Claude"]
    os.remove(os.path.join(CASA, "claude-parado"))

    # Leitura de quase 5 minutos não ganha mais 5 só porque o arquivo é novo.
    quase = json.loads(json.dumps(d))
    assert not limites.envelheceu(quase)
    quase["contas"][0]["uso"]["at"] = "2000-01-01T00:00:00+00:00"
    assert limites.envelheceu(quase)
    quase["falhas"] = {quase["contas"][0]["conta"]: "já marcada"}
    assert not limites.envelheceu(quase)

    # Plano com falha ou com janela vencida sai da recomendação.
    import mcp_local
    pasta_falha = os.path.join(CASA, "falha")
    velho = json.loads(json.dumps(d))
    for c in velho["contas"]:
        if c["conta"] == "GLM":
            c["uso"]["windows"][0]["resetsAt"] = "2000-01-01T00:00:00+00:00"
    assert limites.renovou(velho) and not limites.renovou(d)
    grava(os.path.join(pasta_falha, "pc.json"), json.dumps(velho))
    lido = mcp_local.mcp.Dados(pasta_falha)
    o = mcp_local.mcp.orcamento(lido, {})
    mcp_local.desconfia(o, lido, {"ChatGPT": "caiu"})
    contas = {c["plano"]: c for c in o["contas"]}
    assert contas["GLM"]["situacao"] == contas["ChatGPT"]["situacao"] == "evitar", contas
    assert o["recomendacao"] is None, o["recomendacao"]
    assert contas["GLM"]["usado_percent"] is None and contas["GLM"]["pode_gastar_mais_percent"] == 0, contas["GLM"]

    # A resposta sai de uma coleta só, mesmo que outra sessão regrave o arquivo no meio.
    real, mcp_local.limites.dados = mcp_local.limites.dados, lambda: {**d, "falhas": {"ChatGPT": "caiu"}}
    grava(os.path.join(limites.PASTA_DADOS, "pc.json"), json.dumps({"contas": []}))
    r = json.loads(mcp_local.chama("uso_orcamento", {})["content"][0]["text"])
    mcp_local.limites.dados = real
    assert {c["plano"] for c in r["contas"]} == {"Claude", "ChatGPT", "GLM"}, r
    assert r["sem_leitura"] == {"ChatGPT": "caiu"} and r["recomendacao"]["plano"] != "ChatGPT", r

    # Uma leitura que venceu enquanto as outras terminavam sai marcada, mesmo vinda de uma coleta nova.
    lenta = json.loads(json.dumps(d))
    for c in lenta["contas"]:
        if c["conta"] == "GLM":
            c["uso"]["at"] = "2000-01-01T00:00:00+00:00"
    mcp_local.limites.dados = lambda: lenta
    r = json.loads(mcp_local.chama("uso_orcamento", {})["content"][0]["text"])
    mcp_local.limites.dados = real
    glm = next(c for c in r["contas"] if c["plano"] == "GLM")
    assert "GLM" in r["sem_leitura"] and glm["situacao"] == "evitar" and r["recomendacao"]["plano"] != "GLM", r

    # Um filho que continua vivo segurando a saída não trava a leitura do codex.
    preso = falso("codex-preso", "import subprocess, sys\nsubprocess.Popen([sys.executable, '-c', 'import time; time.sleep(8)'])\n")
    limites.PRAZO, inicio = 2, time.time()
    try:
        limites.codex("ChatGPT", preso)
        raise AssertionError("deveria falhar")
    except LookupError:
        pass
    assert time.time() - inicio < 7, time.time() - inicio
    limites.PRAZO = 60

    # Gemini pela agy: só o grupo do Gemini, a pior cota de cada janela; versão antiga não é consultada.
    baldes = lambda resta, outro: [{"name": "Gemini", "buckets": [
        {"id": "gemini-5h", "window": "5h", "remaining_fraction": resta, "reset_time": "2999-01-01T00:00:00Z"},
        {"id": "gemini-argon-5h", "window": "5h", "remaining_fraction": 0.9, "reset_time": "2999-01-01T00:00:00Z"},
        {"id": "3p-5h", "window": "5h", "remaining_fraction": outro},  # de outro modelo, no mesmo grupo
        {"id": "gemini-weekly", "window": "weekly", "remaining_fraction": 1, "reset_time": "2999-01-02T00:00:00Z"},
        {"id": "gemini-velho", "window": "weekly", "remaining_fraction": 0.1, "disabled": True}]},
        {"name": "Claude e GPT", "buckets": [{"id": "3p-weekly", "window": "weekly", "remaining_fraction": outro}]}]
    resposta = json.dumps({"status": "SUCCESS", "command": {"name": "usage", "data": {"groups": baldes(0.25, 0)}}})
    marca = os.path.join(CASA, "agy-consultado")

    def agy_falso(nome, versao):
        return falso(nome, f"""
import sys
if sys.argv[1:] == ["--version"]:
    print({versao!r})
else:
    open({marca!r}, "w").close()
    print("aviso qualquer")
    print({resposta!r})
""")

    a = limites.coleta(cfg={"agy": agy_falso("agy-novo", "1.5.22")})
    gemini = {w["kind"]: w for c in a["contas"] if c["conta"] == "Gemini" for w in c["uso"]["windows"]}
    assert gemini["five_hour"]["usedPercent"] == 75 and gemini["seven_day"]["usedPercent"] == 0, (gemini, a["falhas"])
    assert gemini["seven_day"]["resetsAt"] is None  # janela que nem começou
    os.remove(marca)
    a = limites.coleta(cfg={"agy": agy_falso("agy-velho", "1.5.15")})
    assert "atualize" in a["falhas"]["Gemini"] and not os.path.exists(marca), a["falhas"]
    for i, ruim in enumerate(("erro: precisa da 9.0.0\\nagy 1.5.15", "1.5.22 disponivel, instalado 1.5.15",
                              "1.5.22-rc.1", "Update available: 1.5.22")):
        a = limites.coleta(cfg={"agy": agy_falso(f"agy-duvida{i}", ruim)})
        assert "atualize" in a["falhas"]["Gemini"] and not os.path.exists(marca), (ruim, a["falhas"])
    resposta = json.dumps({"command": {"data": {"groups": baldes(0.2, 0.2)[1:]}}})
    a = limites.coleta(cfg={"agy": agy_falso("agy-sem-gemini", "1.5.22")})
    assert "Gemini" in a["falhas"] and not [c for c in a["contas"] if c["conta"] == "Gemini"], a
    assert "Gemini" not in [e["conta"] for e in limites.coleta(cfg={})["executores"]]  # sem agy, nada muda

    # Endereço fora da lista nunca recebe a chave.
    limites.HOSTS_GLM = ("api.z.ai",)
    assert limites.chave_glm({}) is None

    # O MCP de verdade, por stdio, com o GLM já guardado.
    pasta = os.path.join(CASA, ".uso-ia-local")
    grava(os.path.join(pasta, "pc.json"), json.dumps(d))
    pedidos = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
               {"jsonrpc": "2.0", "method": "notifications/initialized"},
               {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
               {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "uso_orcamento", "arguments": {}}},
               {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "uso_planos", "arguments": {"conta": "glm"}}},
               {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "uso_orcamento", "arguments": {"x": 1}}}]

    def conversa():
        r = subprocess.run([sys.executable, os.path.join(AQUI, "mcp_local.py")], capture_output=True, timeout=120,
                           input="".join(json.dumps(p) + "\n" for p in pedidos).encode())
        assert r.returncode == 0, r.stderr.decode(errors="replace")
        return {m["id"]: m["result"] for m in map(json.loads, r.stdout.decode("utf-8").splitlines())}

    r = conversa()
    assert r[1]["protocolVersion"] == "2025-06-18"
    assert [f["name"] for f in r[2]["tools"]] == ["uso_orcamento", "uso_planos"]
    o = json.loads(r[3]["content"][0]["text"])
    contas = {c["plano"]: c for c in o["contas"]}
    assert contas["Claude"]["situacao"] == "parar", contas["Claude"]  # semana em 90%, acima do teto de 80%
    assert contas["ChatGPT"]["situacao"] == "pode" and contas["ChatGPT"]["pode_gastar_mais_percent"] == 40
    assert contas["GLM"]["executores"] == [{"ferramenta": "Claude Code com GLM", "como": "claude glm"}]
    assert o["recomendacao"]["plano"] == "GLM", o["recomendacao"]
    g = json.loads(r[4]["content"][0]["text"])["planos"]
    assert [p["plano"] for p in g] == ["GLM"] and g[0]["janelas"][0]["livre_percent"] == 67
    assert r[5]["isError"]

    # Sem nada guardado, o MCP coleta sozinho (o GLM de mentira não está na lista dele, então fica de fora).
    os.remove(os.path.join(pasta, "pc.json"))
    r = conversa()
    assert {c["plano"] for c in json.loads(r[3]["content"][0]["text"])["contas"]} == {"Claude", "ChatGPT"}

    # O diagnóstico mostra os planos e nunca a chave.
    r = subprocess.run([sys.executable, os.path.join(AQUI, "mcp_local.py"), "--diagnostico"], capture_output=True, timeout=120)
    saida = r.stdout.decode("utf-8")
    assert r.returncode == 0, saida + r.stderr.decode(errors="replace")
    assert "ChatGPT" in saida and "40% usado" in saida and CHAVE not in saida, saida
    print("ok")
finally:
    servidor.shutdown()
    shutil.rmtree(CASA, ignore_errors=True)
