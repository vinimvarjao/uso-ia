"""O painel do uso-ia neste computador: a mesma página e o mesmo coletor, sem servidor.

    python local/painel.py            abre em http://127.0.0.1:8790 e atualiza a cada 5 minutos
    python local/painel.py --senha    troca o usuário e a senha
    python local/painel.py --uma-vez  só coleta os dados e sai
"""
import datetime, getpass, hashlib, json, os, re, runpy, secrets, socket, subprocess, sys, threading, time, webbrowser
import limites

RAIZ = os.path.dirname(limites.AQUI)
PASTA = limites.PASTA_DADOS
DADOS = os.path.join(PASTA, "painel")
SENHAS = os.path.join(PASTA, "htpasswd")
PORTA = 8790
INTERVALO = 300
FUSO = datetime.timezone(datetime.timedelta(hours=-3))  # o mesmo da página e do mcp.py
VOLTAS = 600_000


def grava(arquivo, dados, ascii_=False):
    temporario = f"{arquivo}.{os.getpid()}.tmp"
    with open(temporario, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=ascii_)
    for tentativa in range(5):  # no Windows a troca falha enquanto alguém lê o arquivo
        try:
            return os.replace(temporario, arquivo)
        except PermissionError:
            time.sleep(.2 * (tentativa + 1))


def le(arquivo, padrao):
    try:
        with open(arquivo, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return padrao


def define_senha(usuario=None, senha=None):
    if usuario is None:
        print("Crie o usuário e a senha do painel (ficam só neste computador).")
        usuario = input("Usuário: ").strip()
        senha = getpass.getpass("Senha (12 ou mais caracteres): ")
        if senha != getpass.getpass("Repita a senha: "):
            sys.exit("As senhas não são iguais. Nada mudou.")
    # O usuário vai no cookie da sessão, que não aceita espaço nem acento.
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,32}", usuario):
        sys.exit("Usuário: só letras sem acento, números, ponto, traço e sublinhado. Nada mudou.")
    if len(senha) < 12:
        sys.exit("Senha com menos de 12 caracteres. Nada mudou.")
    sal = secrets.token_bytes(16)
    feito = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal, VOLTAS).hex()
    os.makedirs(PASTA, exist_ok=True)
    with open(os.open(SENHAS, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write(f"{usuario}:pbkdf2${VOLTAS}${sal.hex()}${feito}\n")


def config_do_coletor(cfg):
    pastas = {p: f"{c} (PC)" for p, c in cfg.get("pastas_claude", {}).items()}
    achada = limites.chave_glm(cfg)
    perfil = limites.casa(achada[2]) if achada else limites.casa((cfg.get("glm") or {}).get("perfil") or "~/.claude-glm")
    if os.path.isdir(perfil) and perfil != limites.casa("~/.claude"):
        pastas[perfil] = "GLM (PC)"  # o gasto do perfil do GLM não entra na conta do Claude
    return {"pasta_projetos": cfg.get("pasta_projetos", "Developer"), "pastas_claude": pastas,
            "contas_pc": {"claude": "Claude (PC)", "codex": "ChatGPT (PC)"},
            "reserva_percent": cfg.get("reserva_percent", 20), "reservas": cfg.get("reservas", {}),
            "sem_ccusage": True, "sem_limites": True}


def linhas_do_codex(blocos):
    """Sem o ccusage, o gasto diário do Codex sai dos mesmos trechos de 15 minutos."""
    dias = {}
    for b in blocos:
        if b["conta"] != "ChatGPT (PC)":
            continue
        dia = datetime.datetime.fromisoformat(b["at"]).astimezone(FUSO).date().isoformat()
        chave = (dia, b["id"], b["modelo"])
        linha = dias.setdefault(chave, {**b, "at": dia + "T12:00:00-03:00", "ferramenta": "codex", "novo": 0, "cache": 0})
        linha["novo"] += b["novo"]
        linha["cache"] += b["cache"]
    return list(dias.values())


def anota_historico(contas):
    """Mesmo formato do exportar_vps.py: é com ele que a página desenha o ritmo de cada janela."""
    arquivo = os.path.join(DADOS, "historico.json")
    historico = le(arquivo, [])
    vistas = {(h["conta"], h["janela"], h["at"]) for h in historico}
    for c in contas:
        for w in c["uso"]["windows"]:
            if w.get("resetsAt") and (c["conta"], w["kind"], c["uso"]["at"]) not in vistas:
                historico.append({"conta": c["conta"], "janela": w["kind"], "at": c["uso"]["at"],
                                  "usado": w["usedPercent"], "renova": w["resetsAt"]})
    corte = (limites.agora() - datetime.timedelta(days=30)).isoformat()
    grava(arquivo, [h for h in historico if h["at"] > corte])


def coleta():
    os.makedirs(DADOS, mode=0o700, exist_ok=True)
    cfg = limites.config()
    arquivo_cfg, saida = os.path.join(PASTA, "coletor.json"), os.path.join(PASTA, "coleta.json")
    grava(arquivo_cfg, config_do_coletor(cfg))
    env = {**os.environ, "USOIA_CONFIG": arquivo_cfg, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"}
    subprocess.run([sys.executable, os.path.join(RAIZ, "coletar_pc.py"), saida], env=env, check=True, timeout=600,
                   stdin=subprocess.DEVNULL)
    dados = le(saida, None)
    lido = limites.coleta(le(os.path.join(DADOS, "pc.json"), None), cfg)
    dados.update(contas=lido["contas"], executores=lido["executores"], falhas=lido["falhas"],
                 planos=[e["conta"] for e in lido["executores"]] or ["Claude"])  # a página só conhece estes nomes
    dados["linhas"] += linhas_do_codex(dados["blocos"])
    grava(os.path.join(DADOS, "pc.json"), dados, ascii_=True)  # o mcp.py lê sem informar a codificação
    anota_historico(lido["contas"])
    return lido["falhas"]


def atualiza():
    try:
        for conta, motivo in coleta().items():
            print(f"{conta}: sem leitura nova. {motivo}")
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        print(f"A coleta falhou ({type(e).__name__}); o painel mostra a anterior.", file=sys.stderr)


def main():
    argumentos = sys.argv[1:]
    os.umask(0o077)  # tudo o que o painel e o coletor gravam fica só para este usuário
    os.makedirs(PASTA, mode=0o700, exist_ok=True)
    os.chmod(PASTA, 0o700)
    if argumentos == ["--senha"]:
        return define_senha()
    if argumentos == ["--uma-vez"]:
        coleta()
        return
    porta = int(os.environ.get("PORTA", PORTA))
    endereco = f"http://127.0.0.1:{porta}/"
    abre = not os.environ.get("USOIA_SEM_NAVEGADOR")
    with socket.socket() as s:  # no Windows dois servidores abririam a mesma porta sem erro
        if not s.connect_ex(("127.0.0.1", porta)):
            if abre:
                webbrowser.open(endereco)
            sys.exit(f"Já há algo na porta {porta}. Se for o painel, ele está em {endereco}")
    if not os.path.exists(SENHAS):
        define_senha()
    print("Lendo os dados deste computador...")
    atualiza()

    def repete():
        while True:
            time.sleep(INTERVALO)
            atualiza()

    threading.Thread(target=repete, daemon=True).start()
    # O mesmo servidor do painel, só neste computador e neste processo.
    os.environ.update(HOST="127.0.0.1", PORTA=str(porta), WWW=os.path.join(RAIZ, "www"), DADOS=DADOS,
                      SENHAS=SENHAS, TOKEN_MCP=os.path.join(PASTA, "sem_token"))
    print(f"Painel em {endereco} (só neste computador). Ctrl+C para fechar.")
    if abre:
        threading.Timer(1, webbrowser.open, [endereco]).start()
    sys.dont_write_bytecode = True
    try:
        runpy.run_path(os.path.join(RAIZ, "app", "server.py"), run_name="__main__")
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
