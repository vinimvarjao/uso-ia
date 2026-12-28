"""Teste do login: sobe o servidor com uma senha de teste descartável. Rode no container python:3.12-alpine."""
import crypt, os, secrets, subprocess, sys, time, urllib.request, urllib.parse, urllib.error

senha = secrets.token_urlsafe(16)
open("/tmp/ht", "w").write("teste:" + crypt.crypt(senha, crypt.mksalt(crypt.METHOD_SHA512)) + "\n")
srv = subprocess.Popen([sys.executable, "/srv/app/server.py"], env=dict(os.environ, SENHAS="/tmp/ht", PORTA="8099", HOST="127.0.0.1"))
time.sleep(1)

class Parado(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None
abrir = urllib.request.build_opener(Parado).open

def pede(caminho, dados=None, cookie=None):
    req = urllib.request.Request("http://127.0.0.1:8099" + caminho, urllib.parse.urlencode(dados).encode() if dados else None)
    if cookie:
        req.add_header("Cookie", cookie)
    try:
        r = abrir(req)
    except urllib.error.HTTPError as e:
        r = e
    return r.status if hasattr(r, "status") else r.code, r.headers, r.read()

def confere(nome, ok):
    print(("ok   " if ok else "FALHA ") + nome)

s, h, _ = pede("/"); confere("sem login vai para /login", s == 303 and h["Location"] == "/login")
confere("dados fechados", pede("/data/agentes.json")[0] == 401)
confere("tela de login abre", pede("/login")[0] == 200 and pede("/estilo.css")[0] == 200)
s, h, _ = pede("/login", {"usuario": "teste", "senha": "errada"}); confere("senha errada", h["Location"] == "/login#senha" and not h["Set-Cookie"])
s, h, _ = pede("/login", {"usuario": "teste", "senha": senha}); c = (h["Set-Cookie"] or "").split(";")[0]
confere("senha certa cria sessão protegida", h["Location"] == "/" and all(x in h["Set-Cookie"] for x in ("HttpOnly", "Secure", "SameSite")))
confere("com sessão abre página e dados", pede("/", cookie=c)[0] == 200 and pede("/data/agentes.json", cookie=c)[0] == 200 and pede("/app.js", cookie=c)[0] == 200)
confere("cookie adulterado não entra", pede("/data/agentes.json", cookie=c[:-1] + ("0" if c[-1] != "0" else "1"))[0] == 401)
confere("fora da lista não serve", pede("/data/../../auth/htpasswd", cookie=c)[0] == 404)
for _ in range(8):
    pede("/login", {"usuario": "teste", "senha": "errada"})
confere("bloqueia após muitas tentativas", pede("/login", {"usuario": "teste", "senha": senha})[1]["Location"] == "/login#espera")
srv.kill()
