"""Teste do MCP com um token descartável, sobre www/data. Python 3.12: no container python:3.12-alpine ou na imagem do Dockerfile, como o teste_login.py."""
import json, os, secrets, subprocess, sys, time, urllib.request, urllib.error
os.environ["USOIA_IDIOMA"] = "pt"  # os testes conferem os textos em português

token = secrets.token_hex(32)
open("/tmp/tk", "w").write(token + "\n")
srv = subprocess.Popen([sys.executable, "/srv/app/server.py"], env=dict(os.environ, TOKEN_MCP="/tmp/tk", PORTA="8098", HOST="127.0.0.1"))
time.sleep(1)
falhas = 0

def pede(corpo, chave=token, metodo="POST"):
    req = urllib.request.Request("http://127.0.0.1:8098/mcp", json.dumps(corpo).encode() if corpo else None, method=metodo)
    if chave:
        req.add_header("Authorization", "Bearer " + chave)
    try:
        r = urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        r = e
    dados = r.read()
    return r.code, json.loads(dados) if r.code == 200 else None

def confere(nome, ok):
    global falhas
    falhas += not ok
    print(("ok   " if ok else "FALHA ") + nome)

def chama(nome, args={}):
    return pede({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": nome, "arguments": args}})[1]["result"]

ping = {"jsonrpc": "2.0", "id": 1, "method": "ping"}
confere("sem token não entra", pede(ping, None)[0] == 401)
confere("token errado não entra", pede(ping, "x" * 64)[0] == 401)
confere("GET não é aceito", pede(None, metodo="GET")[0] == 405)
r = pede({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})[1]["result"]
confere("initialize", r["protocolVersion"] == "2025-06-18" and "tools" in r["capabilities"])
confere("aviso responde 202", pede({"jsonrpc": "2.0", "method": "notifications/initialized"})[0] == 202)
nomes = [t["name"] for t in pede({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})[1]["result"]["tools"]]
for nome in nomes:
    if nome != "uso_chat":
        r = chama(nome)
        confere(f"{nome} ({len(r['content'][0]['text'])} letras)", not r["isError"])
maiores = json.loads(chama("uso_contextos", {"dias": 90})["content"][0]["text"])["maiores"]
if maiores:
    confere("uso_chat", not chama("uso_chat", {"id": maiores[0]["id"]})["isError"])
for por in ("tarefa", "modelo", "dia"):
    confere("ranking por " + por, not chama("uso_ranking", {"agrupar": por, "dias": 30})["isError"])
confere("argumento errado vira erro legível", chama("uso_ranking", {"agrupar": "x"})["isError"] and chama("uso_resumo", {"de": "ontem"})["isError"])
srv.kill()
sys.exit(1 if falhas else 0)
