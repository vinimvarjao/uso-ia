#!/usr/bin/env python3
"""Roda na VPS (root). Lê o banco do agentes.chat, só leitura, e grava www/data/agentes.json."""
import datetime, glob, json, os, subprocess, sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # o -I tira a pasta do script do caminho
import contexto

try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")) as f:
        CONFIG = json.load(f)
except OSError:
    CONFIG = {}
RUNNER = CONFIG.get("runner", "/home/agentes/.agentes-runner/accounts")
BANCO = CONFIG.get("banco", "postgres")  # começo do nome do container do Postgres do agentes.chat

DIAS = 90
DIAS_BLOCOS = 15  # cobre a janela semanal atual e a anterior
SQL = """
with u as (
  select run_id, agent_id, brain_account_id, model,
         min(created_at) as at,
         sum(input_tokens + output_tokens + cache_write_tokens) as novo,
         sum(cache_read_tokens) as cache
  from usage_records
  where created_at > now() - interval '%d days'
  group by run_id, agent_id, brain_account_id, model
  having sum(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens) > 0
)
select json_build_object(
  'linhas', (select coalesce(json_agg(json_build_object(
      'at', u.at, 'conta', m.label, 'ferramenta', m.kind, 'quem', a.name,
      'tarefa', ro.name, 'gatilho', r.trigger, 'alterada', ro.updated_at,
      'id', u.run_id, 'modelo', u.model, 'novo', u.novo, 'cache', u.cache) order by u.at), '[]')
    from u
    left join agents a on a.id = u.agent_id
    left join machine_accounts m on m.id = u.brain_account_id
    left join agent_runs r on r.id = u.run_id
    left join lateral (select routine_id from routine_runs where agent_run_id = u.run_id limit 1) rr on true
    left join routines ro on ro.id = rr.routine_id),
  'blocos', (select coalesce(json_agg(json_build_object(
      'at', b.at, 'conta', m.label, 'quem', a.name, 'tarefa', ro.name, 'gatilho', r.trigger,
      'id', coalesce(b.run_id::text, 'avulso'), 'modelo', b.model, 'novo', b.novo, 'cache', b.cache) order by b.at), '[]')
    from (
      select to_timestamp(floor(extract(epoch from created_at) / 900) * 900) as at, run_id, agent_id, brain_account_id, model,
             sum(input_tokens + output_tokens + cache_write_tokens) as novo, sum(cache_read_tokens) as cache
      from usage_records
      where created_at > now() - interval '__BLOCOS__ days'
      group by 1, 2, 3, 4, 5
      having sum(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens) > 0
    ) b
    left join agents a on a.id = b.agent_id
    left join machine_accounts m on m.id = b.brain_account_id
    left join agent_runs r on r.id = b.run_id
    left join lateral (select routine_id from routine_runs where agent_run_id = b.run_id limit 1) rr on true
    left join routines ro on ro.id = rr.routine_id),
  'atividade', (
    select coalesce(json_agg(json_build_object('conta', conta, 'de', de, 'ate', ate)), '[]') from (
      -- execuções: a conta vem do uso gravado no fim; em andamento, ainda não se sabe qual é
      select m.label as conta, coalesce(r.started_at, r.created_at) as de, r.finished_at as ate
      from agent_runs r
      left join lateral (select brain_account_id from usage_records where run_id = r.id and brain_account_id is not null limit 1) x on true
      left join machine_accounts m on m.id = x.brain_account_id
      where r.created_at > now() - interval '__BLOCOS__ days' and (m.id is not null or r.finished_at is null)
      union all
      select m.label, u.created_at, u.created_at from usage_records u join machine_accounts m on m.id = u.brain_account_id
      where u.run_id is null and u.created_at > now() - interval '__BLOCOS__ days'
    ) a),
  'execucoes', (
    select coalesce(json_agg(json_build_object('sessao', r.brain_session_id, 'quem', a.name, 'tarefa', ro.name,
      'gatilho', r.trigger, 'inicio', coalesce(r.started_at, r.created_at),
      'ferramenta', (select provider from usage_records where run_id = r.id and kind = 'agent' limit 1))
      order by r.created_at), '[]')
    from agent_runs r
    join agents a on a.id = r.agent_id
    left join lateral (select routine_id from routine_runs where agent_run_id = r.id limit 1) rr on true
    left join routines ro on ro.id = rr.routine_id
    where r.created_at > now() - interval '90 days'),
  'contas', (select coalesce(json_agg(json_build_object('conta', label, 'ferramenta', kind, 'uso', usage)), '[]')
    from (select * from machine_accounts order by created_at) m where status = 'active')
)
""" % DIAS
SQL = SQL.replace("__BLOCOS__", str(DIAS_BLOCOS))

def contextos(execucoes):
    """Junta cada registro do runner ao agente e à rotina."""
    quando = lambda s: datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    por_sessao = {e["sessao"]: e for e in execucoes if e["sessao"]}  # a mais recente vence
    do_codex = [e for e in execucoes if e["ferramenta"] == "codex"]
    corte = datetime.datetime.now().timestamp() - DIAS * 86400
    saida = []
    for arq in glob.glob(RUNNER + "/claude_code/*/projects/*/*.jsonl") + glob.glob(RUNNER + "/codex/*/sessions/**/*.jsonl", recursive=True):
        if os.path.getmtime(arq) < corte:
            continue
        eh_codex = "/codex/" in arq
        r = contexto.resumo(*(contexto.codex if eh_codex else contexto.claude)(arq))
        if not r:
            continue
        sid = os.path.basename(arq)[:-6]
        e = por_sessao.get(sid)
        if not e and eh_codex and do_codex:
            # O Codex numera as sessões por conta própria: casa pela hora de início.
            perto = min(do_codex, key=lambda x: abs(quando(x["inicio"]) - quando(r["serie"][0][0])))
            if abs(quando(perto["inicio"]) - quando(r["serie"][0][0])) < 180:
                e = perto
        if e:
            r["partes"] = contexto.partes(arq, "codex" if eh_codex else "claude", r["agora"])
            saida.append({"id": sid, "quem": e["quem"], "tarefa": e["tarefa"], "gatilho": e["gatilho"], **r})
    return saida

def main():
    nomes = subprocess.run(["docker", "ps", "--format", "{{.Names}}"], capture_output=True, text=True, check=True).stdout.split()
    achados = [n for n in nomes if n.startswith(BANCO)]
    if len(achados) != 1:
        sys.exit(f'Há {len(achados)} containers começando por "{BANCO}". Ajuste "banco" no config.json.')
    banco = achados[0]
    cmd = 'PGOPTIONS="-c default_transaction_read_only=on" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1'
    out = subprocess.run(["docker", "exec", "-i", banco, "sh", "-c", cmd], input=SQL, capture_output=True, text=True, check=True).stdout
    dados = json.loads(out)
    dados["planos"] = CONFIG.get("planos", [])
    dados["contextos"] = contextos(dados.pop("execucoes"))
    dados["geradoEm"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    destino = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "www/data/agentes.json")
    grava(destino, dados)
    do_pc = []  # as leituras que o PC mandou também entram no histórico
    for nome in ("pc.json", "leituras_pc.json"):
        try:
            with open(os.path.join(os.path.dirname(destino), nome)) as f:
                do_pc += json.load(f).get("contas") or []
        except (OSError, ValueError):
            pass
    anota_limites(os.path.join(os.path.dirname(destino), "historico.json"), dados["contas"] + do_pc)

def grava(destino, dados):
    with open(destino + ".tmp", "w") as f:
        json.dump(dados, f, ensure_ascii=False)
    os.chmod(destino + ".tmp", 0o644)
    os.replace(destino + ".tmp", destino)

def anota_limites(arquivo, contas):
    """O agentes.chat só guarda a última leitura de cada conta; o histórico fica aqui (30 dias)."""
    try:
        with open(arquivo) as f:
            historico = json.load(f)
    except (OSError, ValueError):
        historico = []
    vistas = {(h["conta"], h["janela"], h["at"]) for h in historico}
    for c in contas:
        uso = c.get("uso") or {}
        for w in uso.get("windows") or []:
            chave = (c["conta"], w["kind"], uso.get("at"))
            if uso.get("at") and w.get("resetsAt") and chave not in vistas:  # sem renovação: a janela nem começou
                historico.append({"conta": c["conta"], "janela": w["kind"], "at": uso["at"],
                                  "usado": w["usedPercent"], "renova": w["resetsAt"]})
    corte = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=30)).isoformat()
    grava(arquivo, [h for h in historico if h["at"] > corte])

main()
