"""Testa o painel local com uma pasta pessoal de mentira: coleta, senha, login e dados. Não toca nas contas reais."""
import datetime, http.client, json, os, shutil, subprocess, sys, tempfile, time, urllib.parse

AQUI = os.path.dirname(os.path.abspath(__file__))
CASA = tempfile.mkdtemp(prefix="uso ia é ")
for nome in [n for n in os.environ if n.upper().startswith(("ANTHROPIC_", "ZAI_", "CLAUDE_CONFIG"))]:
    del os.environ[nome]
os.environ.update(HOME=CASA, USERPROFILE=CASA, PATH=os.path.join(CASA, "vazio") + os.pathsep + os.path.dirname(sys.executable)
                  + os.pathsep + ("/usr/bin" if os.name != "nt" else os.path.join(os.environ["SystemRoot"], "System32")),
                  PORTA="8791", USOIA_SEM_NAVEGADOR="1", PYTHONDONTWRITEBYTECODE="1")
sys.path.insert(0, AQUI)
import limites, painel

AGORA = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=30)


def registro(perfil, sessao, modelo, tokens):
    pasta = os.path.join(CASA, perfil, "projects", "p")
    os.makedirs(pasta, exist_ok=True)
    cwd = os.path.join(CASA, "Developer", "meu-projeto")
    with open(os.path.join(pasta, sessao + ".jsonl"), "w", encoding="utf-8") as f:
        f.write(json.dumps({"type": "custom-title", "customTitle": "Ajuste é ação"}, ensure_ascii=False) + "\n")
        f.write(json.dumps({"cwd": cwd, "timestamp": AGORA.isoformat().replace("+00:00", "Z"), "uuid": sessao,
                            "message": {"id": "m" + sessao, "model": modelo,
                                        "usage": {"input_tokens": tokens, "output_tokens": 1}}}) + "\n")


def pede(metodo, caminho, corpo=None, cabecalhos={}):
    c = http.client.HTTPConnection("127.0.0.1", 8791, timeout=10)
    c.request(metodo, caminho, corpo, cabecalhos)
    r = c.getresponse()
    return r.status, dict(r.getheaders()), r.read()


registro(".claude", "aaa", "claude-x", 100)
registro(".claude-glm", "bbb", "glm-x", 200)
servidor = None
try:
    painel.define_senha("ana", "uma senha bem comprida")
    with open(painel.SENHAS, encoding="utf-8") as f:
        assert "uma senha" not in f.read()
    servidor = subprocess.Popen([sys.executable, os.path.join(AQUI, "painel.py")], stdin=subprocess.DEVNULL)
    for _ in range(120):
        try:
            pede("GET", "/login")
            break
        except OSError:
            assert servidor.poll() is None, "o painel fechou"
            time.sleep(.5)
    assert pede("GET", "/data/pc.json")[0] == 401
    assert pede("GET", "/")[0] == 303
    form = {"Content-Type": "application/x-www-form-urlencoded"}
    _, cab, _ = pede("POST", "/login", urllib.parse.urlencode({"usuario": "ana", "senha": "errada"}), form)
    assert cab["Location"] == "/login#senha" and "Set-Cookie" not in cab
    _, cab, _ = pede("POST", "/login", urllib.parse.urlencode({"usuario": "ana", "senha": "uma senha bem comprida"}), form)
    cookie = {"Cookie": cab["Set-Cookie"].split(";")[0]}
    status, _, corpo = pede("GET", "/data/pc.json", cabecalhos=cookie)
    assert status == 200
    dados = json.loads(corpo)
    assert dados["planos"] and all(c["conta"] in dados["planos"] for c in dados["contas"]), dados["planos"]
    linhas = {l["conta"]: l for l in dados["linhas"]}
    assert linhas["Claude (PC)"]["novo"] == 101 and linhas["GLM (PC)"]["novo"] == 201, dados["linhas"]
    assert linhas["Claude (PC)"]["quem"] == "meu-projeto" and linhas["Claude (PC)"]["tarefa"] == "Ajuste é ação", linhas
    assert pede("GET", "/app.js", cabecalhos=cookie)[0] == 200
    assert pede("POST", "/mcp", "{}")[0] == 401  # sem token, o MCP por HTTP fica fechado
    print("ok")
finally:
    if servidor:
        servidor.terminate()
        servidor.wait(10)
    shutil.rmtree(CASA, ignore_errors=True)
