"""Só os limites de cada plano, em poucos bytes, para o widget do Android (os arquivos do painel passam de 1 MB)."""
import datetime, json, os, re

def junta(pasta, ritmo=False):
    arquivos = []
    for nome in ("agentes.json", "pc.json", "leituras_pc.json"):
        try:
            with open(os.path.join(pasta, nome), encoding="utf-8") as f:
                arquivos.append(json.load(f))
        except (OSError, ValueError):
            arquivos.append({})
    ag, pc, _ = arquivos
    sem_origem = lambda conta: re.sub(r" \((VPS|PC)\)$", "", conta or "")
    # Mesma ordem e mesmo agrupamento do painel (www/app.js).
    nomes = list(dict.fromkeys([*(ag.get("planos") or []), *(pc.get("planos") or []),
                                *(sem_origem(c.get("conta")) for c in ag.get("contas") or [])]))[:7] + ["Outros"]
    lidos = {}
    for c in (c for d in arquivos for c in d.get("contas") or []):
        uso = c.get("uso") or {}
        if not uso.get("windows"):
            continue
        plano = sem_origem(c.get("conta"))
        plano = plano if plano in nomes else "Outros"
        if plano not in lidos or (uso.get("at") or "") > (lidos[plano].get("at") or ""):
            lidos[plano] = uso
    planos = []
    for plano in (p for p in nomes if p in lidos):
        janelas = {w["kind"]: {"usado": w.get("usedPercent") or 0, "renova": w.get("resetsAt")}
                   for w in lidos[plano]["windows"] if w.get("kind") in ("five_hour", "seven_day")}
        planos.append({"plano": plano, "lido": lidos[plano].get("at"), **janelas})
    if ritmo:  # para o gráfico do app: as leituras guardadas de cada janela em curso
        try:
            with open(os.path.join(pasta, "historico.json"), encoding="utf-8") as f:
                historico = json.load(f)
        except (OSError, ValueError):
            historico = []
        for p in planos:
            for kind in ("five_hour", "seven_day"):
                if kind in p and p[kind]["renova"]:
                    p[kind]["pontos"] = pontos(historico, p["plano"], kind, p[kind]["renova"], nomes, sem_origem)
    return {"planos": planos}

def instante(iso):
    return int(datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())

def pontos(historico, plano, kind, renova, nomes, sem_origem):
    """[[segundos, % usado]], só quando o número sobe: é o que o gráfico precisa."""
    fim, saida = instante(renova), []
    leituras = []
    for h in historico:
        dono = sem_origem(h.get("conta"))
        if h.get("janela") == kind and (dono if dono in nomes else "Outros") == plano and abs(instante(h["renova"]) - fim) < 3600:
            leituras.append((instante(h["at"]), h["usado"]))
    for at, usado in sorted(leituras):
        if not saida or usado > saida[-1][1]:
            saida.append([at, usado])
    return saida
