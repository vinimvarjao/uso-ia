"""Servidor da página (login próprio e arquivos estáticos) e do MCP (token).

No servidor a senha vem do senha.sh (crypt, até o Python 3.12); no painel local, em PBKDF2, que roda em qualquer sistema.
"""
import hashlib, hmac, json, os, sys, time, warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from urllib.parse import parse_qs

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mcp, limites_widget

warnings.filterwarnings("ignore", category=DeprecationWarning)
WWW = os.environ.get("WWW", "/srv/www")
SENHAS = os.environ.get("SENHAS", "/srv/auth/htpasswd")
TOKEN_MCP = os.environ.get("TOKEN_MCP", "/srv/auth/mcp_token")
DADOS = os.environ.get("DADOS") or os.path.join(WWW, "data")
DURA = 30 * 86400
TIPOS = {"html": "text/html", "css": "text/css", "js": "text/javascript", "json": "application/json"}
ABERTOS = {"/login": "login.html", "/login.js": "login.js", "/estilo.css": "estilo.css"}
FECHADOS = {"/": "index.html", "/app.js": "app.js", "/data/agentes.json": "data/agentes.json", "/data/pc.json": "data/pc.json", "/data/historico.json": "data/historico.json", "/data/leituras_pc.json": "data/leituras_pc.json"}
falhas = {}  # ip -> instantes das últimas tentativas erradas

def usuarios():
    try:
        with open(SENHAS) as f:
            return dict(l.strip().split(":", 1) for l in f if ":" in l)
    except OSError:
        return {}

def confere(senha, hash_):
    if hash_.startswith("pbkdf2$"):
        try:
            _, voltas, sal, certo = hash_.split("$")
            feito = hashlib.pbkdf2_hmac("sha256", senha.encode(), bytes.fromhex(sal), int(voltas)).hex()
        except ValueError:
            return False
        return hmac.compare_digest(feito, certo)
    import crypt  # só existe no Linux e saiu no Python 3.13
    return hmac.compare_digest(crypt.crypt(senha, hash_) or "", hash_)

def assina(usuario, expira, hash_):
    # A chave é o próprio hash: trocar a senha derruba as sessões abertas.
    return hmac.new(hash_.encode(), f"{usuario}|{expira}".encode(), hashlib.sha256).hexdigest()

def sessao_vale(cookie):
    try:
        usuario, expira, marca = SimpleCookie(cookie or "")["sessao"].value.split("|")
        hash_ = usuarios()[usuario]
        return int(expira) > time.time() and hmac.compare_digest(marca, assina(usuario, expira, hash_))
    except (KeyError, ValueError):
        return False

def token_vale(cabecalho):
    try:
        with open(TOKEN_MCP) as f:
            token = f.read().strip()
    except OSError:
        return False
    return len(token) >= 32 and hmac.compare_digest((cabecalho or "").encode(), f"Bearer {token}".encode())

class Pagina(BaseHTTPRequestHandler):
    server_version, sys_version = "uso", ""
    timeout = 15

    def responde(self, codigo, corpo=b"", tipo="text/plain", extra=()):
        self.send_response(codigo)
        cab = [("Content-Type", tipo + "; charset=utf-8"), ("Content-Length", str(len(corpo))),
               ("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer"),
               ("X-Robots-Tag", "noindex, nofollow"), ("X-Content-Type-Options", "nosniff"),
               ("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")]
        for nome, valor in cab + list(extra):
            self.send_header(nome, valor)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corpo)

    def vai(self, onde, cookie=None):
        extra = [("Location", onde)]
        if cookie is not None:
            extra.append(("Set-Cookie", cookie))
        self.responde(303, extra=extra)

    def cookie(self, valor, idade):
        return f"sessao={valor}; Path=/; Max-Age={idade}; HttpOnly; Secure; SameSite=Lax"

    def ip(self):
        # O Traefik acrescenta o IP real no fim do cabeçalho.
        return (self.headers.get("X-Forwarded-For") or self.client_address[0]).split(",")[-1].strip()

    def mcp(self):
        """MCP por HTTP, sem sessão: cada POST leva o token e recebe a resposta em JSON."""
        if not token_vale(self.headers.get("Authorization")):
            return self.responde(401, extra=[("WWW-Authenticate", "Bearer")])
        try:
            tamanho = int(self.headers.get("Content-Length", 0))
        except ValueError:
            return self.responde(400)
        if not 0 < tamanho <= 65536:
            return self.responde(400)
        try:
            pedido = json.loads(self.rfile.read(tamanho))
        except ValueError:
            return self.responde(400)
        resposta = mcp.responde(DADOS, pedido)
        if resposta is None:
            return self.responde(202)
        self.responde(200, json.dumps(resposta, ensure_ascii=False).encode(), "application/json")

    def do_GET(self):
        caminho = self.path.split("?")[0]
        if caminho == "/mcp":  # não há fluxo de avisos do servidor
            return self.responde(405, extra=[("Allow", "POST")])
        logado = sessao_vale(self.headers.get("Cookie"))
        if caminho == "/login" and logado:
            return self.vai("/")
        if caminho in ("/data/limites.json", "/data/app.json"):  # montados na hora, para o widget e o app Android
            if not logado:
                return self.responde(401)
            dados = limites_widget.junta(DADOS, ritmo=caminho == "/data/app.json")
            return self.responde(200, json.dumps(dados, ensure_ascii=False).encode(), TIPOS["json"])
        arquivo = ABERTOS.get(caminho)
        if not arquivo and caminho in FECHADOS:
            if not logado:
                return self.vai("/login") if caminho == "/" else self.responde(401)
            arquivo = FECHADOS[caminho]
        if not arquivo:
            return self.responde(404, b"Nada aqui.")
        try:
            caminho_real = os.path.join(DADOS, arquivo[5:]) if arquivo.startswith("data/") else os.path.join(WWW, arquivo)
            with open(caminho_real, "rb") as f:
                self.responde(200, f.read(), TIPOS[arquivo.rsplit(".", 1)[1]])
        except OSError:
            self.responde(404, b"Nada aqui.")

    do_HEAD = do_GET

    def do_POST(self):
        if self.path == "/mcp":
            return self.mcp()
        if self.path == "/sair":
            return self.vai("/login", self.cookie("", 0))
        if self.path != "/login":
            return self.responde(404)
        ip = self.ip()
        recentes = [t for t in falhas.get(ip, []) if t > time.time() - 900]
        if len(recentes) >= 8:
            return self.vai("/login#espera")
        try:
            tamanho = int(self.headers.get("Content-Length", 0))
        except ValueError:
            return self.responde(400)
        if not 0 < tamanho <= 4096:
            return self.responde(400)
        dados = parse_qs(self.rfile.read(tamanho).decode("utf-8", "replace"))
        usuario, senha = dados.get("usuario", [""])[0], dados.get("senha", [""])[0]
        hash_ = usuarios().get(usuario)
        if hash_ and senha and confere(senha, hash_):
            falhas.pop(ip, None)
            expira = str(int(time.time()) + DURA)
            return self.vai("/", self.cookie(f"{usuario}|{expira}|{assina(usuario, expira, hash_)}", DURA))
        falhas[ip] = recentes + [time.time()]
        time.sleep(1)
        self.vai("/login#senha")

    def log_message(self, *args):
        pass

ThreadingHTTPServer((os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORTA", 80))), Pagina).serve_forever()
