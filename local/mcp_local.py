"""MCP local (stdio) com o limite dos planos deste computador. `--diagnostico` mostra o que foi achado.

Usa as mesmas contas do MCP do painel (app/mcp.py).
"""
import json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))
os.environ["USOIA_FUSO"] = "local"
import limites
from idioma import T, rotulos
import mcp

INSTRUCOES = """Limite dos planos de IA do usuário neste computador. Antes de delegar trabalho a outra IA ou a subagentes,
chame uso_orcamento, e de novo a cada lote. Use a linha de comando que vier em "executores" e só contas com
situação "pode". Conta em "sem_leitura" está com número velho ou ausente: avise o usuário."""

RESERVA = {"type": "integer", "minimum": 0, "maximum": 90, "description": T('Quanto deixar livre em cada conta. Padrão: 20.')}
CONTA = {"type": "string", "description": T('Parte do nome do plano. Padrão: todos.')}
FERRAMENTAS = [
    {"name": "uso_orcamento", "description": T('Antes de delegar: qual plano usar, com qual comando, quanto ainda pode gastar e quais evitar.'),
     "inputSchema": {"type": "object", "properties": {"conta": CONTA, "reserva_percent": RESERVA}, "additionalProperties": False},
     "annotations": {"readOnlyHint": True}},
    {"name": "uso_planos", "description": T('Janelas de 5 horas e da semana de cada plano: usado, livre e quando renova.'),
     "inputSchema": {"type": "object", "properties": {"conta": CONTA}, "additionalProperties": False},
     "annotations": {"readOnlyHint": True}},
]


def planos(d, a):
    filtro = (a.get("conta") or "").casefold()
    saida = []
    for plano, x in mcp.estado_dos_planos(d).items():
        if filtro not in plano.casefold():
            continue
        janelas = [{"janela": "5 horas" if kind == "five_hour" else "semana", "usado_percent": None if j["venceu"] else j["usado"],
                    "livre_percent": None if j["venceu"] else max(0, 100 - j["usado"]), "renova": mcp.local(j["fim"]) if j["aberta"] else None,
                    "ja_renovou_sem_nova_leitura": j["venceu"]} for kind, j in x["janelas"].items()]
        saida.append({"plano": plano, "lido_em": x["lido"], "janelas": janelas})
    return {"planos": saida, "dados_gerados_em": d.gerado["pc"]}


def desconfia(resultado, d, falhas):
    """Sem número atual não se recomenda: leitura que falhou ou janela que renovou sem leitura nova."""
    estado = mcp.estado_dos_planos(d)
    for c in resultado["contas"]:
        motivo = falhas.get(c["plano"])
        if any(j["venceu"] for j in estado[c["plano"]]["janelas"].values()):
            motivo = motivo or T('uma janela já passou da hora de renovar e não há leitura depois disso')
            c["usado_percent"] = c["renova"] = None  # o zero seria suposição
        if motivo:
            c["situacao"] = "parar" if c["situacao"] == "parar" else "evitar"
            c["motivo"], c["pode_gastar_mais_percent"] = f"Sem leitura atual: {motivo}.", 0
    melhor = max((c for c in resultado["contas"] if c["situacao"] == "pode" and c["executores"]),
                 key=lambda c: c["pode_gastar_mais_percent"], default=None)
    resultado["recomendacao"] = melhor and {k: melhor[k] for k in ("plano", "executores", "pode_gastar_mais_percent")}


def retrato(coletado):
    """Os dados de uma coleta só: outra sessão pode regravar o arquivo guardado enquanto esta responde."""
    with tempfile.TemporaryDirectory() as pasta:
        with open(os.path.join(pasta, "pc.json"), "w", encoding="ascii") as f:
            json.dump(coletado, f)  # só ASCII: o mcp.py lê sem informar a codificação
        return mcp.Dados(pasta)


def chama(nome, argumentos):
    funcao = {"uso_orcamento": mcp.orcamento, "uso_planos": planos}.get(nome)
    if not funcao:
        return None
    try:
        aceitos = next(f for f in FERRAMENTAS if f["name"] == nome)["inputSchema"]["properties"]
        if set(argumentos) - set(aceitos):
            raise ValueError(T("Argumento desconhecido. Aceitos: {0}.").format(', '.join(aceitos)))
        coletado = limites.dados()
        velhas = {c["conta"]: T('a leitura tem mais de 5 minutos') for c in coletado["contas"] if limites.idade(c) > limites.VALIDADE}
        falhas, d = velhas | coletado["falhas"], retrato(coletado)
        resultado = funcao(d, argumentos)
        if nome == "uso_orcamento":
            desconfia(resultado, d, falhas)
        if falhas:
            resultado["sem_leitura"] = falhas
        texto, erro = json.dumps(rotulos(resultado), ensure_ascii=False, separators=(",", ":")), False
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
        texto, erro = T("Erro: {0}").format(f"{type(e).__name__}: {e}"), True
    return {"content": [{"type": "text", "text": texto}], "isError": erro}


def responde(pedido):
    if not isinstance(pedido, dict) or not isinstance(pedido.get("method"), str):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": T('Pedido inválido')}}
    if "id" not in pedido:
        return None
    metodo, p = pedido["method"], pedido.get("params") or {}
    base = {"jsonrpc": "2.0", "id": pedido["id"]}
    if metodo == "initialize":
        v = p.get("protocolVersion")
        return {**base, "result": {"protocolVersion": v if v in mcp.VERSOES else mcp.VERSOES[0], "capabilities": {"tools": {}},
                                   "serverInfo": {"name": "uso-ia", "version": "1.0.0"}, "instructions": T(INSTRUCOES)}}
    if metodo == "ping":
        return {**base, "result": {}}
    if metodo == "tools/list":
        return {**base, "result": {"tools": FERRAMENTAS}}
    if metodo == "tools/call":
        r = chama(p.get("name"), p.get("arguments") or {})
        if r is None:
            return {**base, "error": {"code": -32602, "message": T('Ferramenta desconhecida')}}
        return {**base, "result": r}
    return {**base, "error": {"code": -32601, "message": T('Método não suportado')}}


def main():
    if "--diagnostico" in sys.argv[1:]:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        return limites.diagnostico()
    # Em bytes: no Windows a entrada e a saída de texto não são UTF-8 e trocariam o fim de linha.
    for linha in sys.stdin.buffer:
        if not linha.strip():
            continue
        try:
            resposta = responde(json.loads(linha.decode("utf-8")))
        except ValueError:
            resposta = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": T('JSON inválido')}}
        if resposta is not None:
            sys.stdout.buffer.write(json.dumps(resposta, ensure_ascii=False).encode("utf-8") + b"\n")
            sys.stdout.buffer.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
