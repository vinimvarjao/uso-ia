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

IMAGEM = 1500  # tokens por imagem, em média

# Registros do Claude Code que entram no contexto: tipo -> (nome no painel, campos com o texto).
ANEXOS = {"skill_listing": ("Lista de skills", ("content",)),
          "invoked_skills": ("Skills carregadas", ("skills",)),
          "mcp_instructions_delta": ("Instruções dos conectores", ("addedBlocks",)),
          "deferred_tools_delta": ("Lista de ferramentas e agentes", ("addedLines",)),
          "agent_listing_delta": ("Lista de ferramentas e agentes", ("addedLines",)),
          "instructions": ("Arquivos de instrução e memória", ("files",)),
          "file": ("Arquivos anexados", ("content",)),
          "queued_command": ("Suas mensagens", ("prompt",))}
SO_REGISTRO = {"prompt_snapshot", "deferred_tools_record", "credential_org", "thinking_drop", "hook_success", "command_permissions"}
FERRAMENTAS = {"Bash": "Comandos no terminal", "Read": "Leitura de arquivos", "Edit": "Edição de arquivos",
               "Write": "Edição de arquivos", "Agent": "Subagentes", "Task": "Subagentes", "exec": "Comandos no terminal",
               "exec_command": "Comandos no terminal", "apply_patch": "Edição de arquivos"}

def _ferramenta(nome):
    if nome and nome.startswith("mcp__"):
        servidor = nome.split("__")[1]
        if len(servidor) == 36 and servidor.count("-") == 4:  # conector sem nome, só um código
            return "Outros conectores"
        return "Conector " + servidor.replace("_", " ")
    return FERRAMENTAS.get(nome) or ("Ferramenta " + nome if nome else "Outras ferramentas")

def _letras(v):
    """(letras, imagens) de um conteúdo qualquer."""
    if isinstance(v, str):
        return (0, 1) if v.startswith("data:image") else (len(v), 0)
    if isinstance(v, dict):
        if v.get("type") in ("image", "input_image"):
            return 0, 1
        v = [x for k, x in v.items() if k not in ("type", "signature", "encrypted_content", "id", "tool_use_id", "call_id")]
    if isinstance(v, list):
        pares = [_letras(x) for x in v]
        return sum(p[0] for p in pares), sum(p[1] for p in pares)
    return 0, 0

def partes(arquivo, ferramenta, total):
    """Estimativa do que ocupa o contexto desde o último resumo: [[nome, tokens]], somando `total`.

    Só saem daqui nomes de categoria e de ferramenta, nunca o texto.
    """
    soma, nomes, sistema = {}, {}, 0
    inicio = None  # (contexto da primeira chamada, quanto dele o registro explica)
    saidas = {}  # id da resposta -> [tokens de saída, tokens do que dela está visível]

    def mais(nome, valor):
        n = _letras(valor)
        t = n[0] / 4 + n[1] * IMAGEM  # perto de 4 letras por token
        if t:
            soma[nome] = soma.get(nome, 0) + t

    with open(arquivo, errors="ignore") as f:
        for linha in f:
            try:
                d = json.loads(linha)
            except ValueError:
                continue
            tipo = d.get("type")
            if ferramenta == "codex":
                p = d.get("payload") or {}
                t = p.get("type") or ""
                if tipo == "compacted":
                    soma.clear()
                    mais("Resumo da conversa", p.get("message") or p.get("replacement_history"))
                elif t == "token_count" and inicio is None:
                    n = ((p.get("info") or {}).get("last_token_usage") or {}).get("input_tokens")
                    inicio = (n, sum(soma.values())) if n else None
                elif tipo == "session_meta":
                    sistema = _letras(p.get("base_instructions"))[0] / 4
                elif tipo != "response_item":
                    continue
                elif t == "message":
                    mais({"user": "Suas mensagens", "assistant": "Respostas da IA"}.get(p.get("role"), "Instruções do sistema"), p.get("content"))
                elif t.endswith("_output"):
                    mais(nomes.get(p.get("call_id"), "Outras ferramentas"), p.get("output"))
                elif t.endswith("_call"):
                    nome = nomes[p.get("call_id")] = _ferramenta(p.get("name"))
                    mais(nome, p.get("arguments") or p.get("input") or p.get("action"))
                continue
            if d.get("isSidechain"):
                continue
            if d.get("isCompactSummary"):
                soma.clear()
                saidas.clear()
                mais("Resumo da conversa", (d.get("message") or {}).get("content"))
                continue
            a = d.get("attachment")
            if isinstance(a, dict):
                if a.get("type") == "prompt_snapshot":
                    sistema = _letras(a.get("systemPrompt"))[0] / 4
                elif a.get("type") in ANEXOS:
                    nome, campos = ANEXOS[a["type"]]
                    mais(nome, [a.get(c) for c in campos])
                elif a.get("type") not in SO_REGISTRO:
                    mais("Avisos automáticos", a)
                continue
            m = d.get("message")
            if tipo not in ("user", "assistant") or not isinstance(m, dict) or m.get("model") == "<synthetic>":
                continue
            u, resposta = m.get("usage") or {}, None
            if u:
                n = sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
                if n and inicio is None:
                    inicio = (n, sum(soma.values()))
                resposta = saidas.setdefault(m.get("id"), [0, 0])
                resposta[0] = max(resposta[0], u.get("output_tokens") or 0)
            blocos = m.get("content")
            if isinstance(blocos, str):
                blocos = [{"type": "text", "text": blocos}]
            for b in blocos or []:
                if resposta and b.get("type") != "thinking":
                    resposta[1] += _letras(b)[0] / 4
                if b.get("type") == "tool_use":
                    nome = nomes[b.get("id")] = _ferramenta(b.get("name"))
                    mais(nome, b.get("input"))
                elif b.get("type") == "tool_result":
                    mais(nomes.get(b.get("tool_use_id"), "Outras ferramentas"), b.get("content"))
                elif b.get("type") != "thinking":
                    mais("Respostas da IA" if tipo == "assistant" else "Suas mensagens", b)
    # O texto do raciocínio não fica no registro: é o que sobra dos tokens de saída de cada resposta.
    raciocinio = sum(max(0, total_saida - visivel) for total_saida, visivel in saidas.values())
    if raciocinio:
        soma["Raciocínio da IA"] = raciocinio
    # O que a primeira chamada já levava e não está no registro acompanha o chat inteiro.
    if inicio:
        fixo = inicio[0] - inicio[1] - sistema
        if fixo > 0:
            soma["Definições das ferramentas (fixo)"] = fixo
    if sistema:
        soma["Instruções do sistema"] = soma.get("Instruções do sistema", 0) + sistema
    visto = sum(soma.values())
    # O total vem da própria API. O que falta nele não está no registro; se a estimativa passar, encolhe.
    if visto > total:
        soma = {k: v * total / visto for k, v in soma.items()}
    else:
        soma["Não identificado"] = total - visto
    return sorted(([k, round(v)] for k, v in soma.items() if v >= 1), key=lambda p: -p[1])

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
