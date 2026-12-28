"""Lê o tamanho do contexto ao longo de um registro do Claude Code ou do Codex (PC e VPS)."""
import json

PONTOS = 80

def claude(arquivo):
    """Contexto = tudo que entrou no modelo naquela chamada (novo + gravado e relido do cache)."""
    serie, resumos = [], []  # [instante, tokens]; [(uuid, instante)]
    with open(arquivo, errors="ignore") as f:
        for linha in f:
            if '"usage"' not in linha and '"isCompactSummary"' not in linha:
                continue
            try:
                d = json.loads(linha)
            except ValueError:
                continue
            if d.get("isCompactSummary"):
                resumos.append((d.get("uuid"), d.get("timestamp")))
            m = d.get("message")
            if not isinstance(m, dict) or d.get("isSidechain") or m.get("model") == "<synthetic>":
                continue
            u = m.get("usage") or {}
            n = sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
            if n and d.get("timestamp"):
                serie.append([d["timestamp"], n])
    return serie, resumos, None

def codex(arquivo):
    serie, resumos, janela = [], [], None
    with open(arquivo, errors="ignore") as f:
        for linha in f:
            if '"token_count"' not in linha and '"compacted"' not in linha:
                continue
            try:
                d = json.loads(linha)
            except ValueError:
                continue
            if d.get("type") == "compacted":
                resumos.append((d.get("timestamp"), d.get("timestamp")))
                continue
            info = (d.get("payload") or {}).get("info") or {}
            n = (info.get("last_token_usage") or {}).get("input_tokens")
            janela = info.get("model_context_window") or janela
            if n and d.get("timestamp"):
                serie.append([d["timestamp"], n])
    return serie, resumos, janela

def resumo(serie, resumos, janela, herdados=()):
    """Números do chat e uma série curta que guarda os picos de cada trecho."""
    if not serie:
        return None
    serie.sort()
    passo = max(1, -(-len(serie) // PONTOS))
    curta = [max(serie[i:i + passo], key=lambda p: p[1]) for i in range(0, len(serie), passo)]
    if curta[-1][0] != serie[-1][0]:
        curta.append(serie[-1])
    return {"agora": serie[-1][1], "pico": max(n for _, n in serie), "ultimo": serie[-1][0], "janela": janela,
            "resumos": [t for _, t in resumos], "herdados": sum(1 for u, _ in resumos if u in herdados), "serie": curta}
