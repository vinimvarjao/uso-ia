# uso-ia

Painel privado que junta, numa tela só, o uso dos seus planos de IA: o que roda no [agentes.chat](https://github.com/agentes-chat/agentes-chat) self-hosted e o que o Claude Code e o Codex gravam no seu computador.

- Quanto resta de cada plano (janelas de 5 horas e da semana) e quanto veio de uso externo.
- Ao abrir um limite: o que rodou naquela janela e na anterior, por tarefa, quanto frear e qual plano tem folga.
- O que saiu do normal: rotina, agente ou pasta que passou do dobro do próprio costume.
- Tokens por dia e quem mais gasta: por agente ou pasta, tarefa, plano e modelo.
- Um MCP só de leitura, para os seus agentes analisarem o uso e sugerirem otimizações.
- Quanto cada chat está carregando de contexto, como isso cresceu e o que mais ocupa (estimativa por ferramenta, arquivos, mensagens e instruções), no geral, por pasta ou agente e por chat.

Sem servidor? Só os limites dos planos, no próprio computador (inclusive Windows, com GLM): [local/](local/README.md).

Sem dependências no servidor além do Docker e do Python 3. Feito para uma instalação pessoal; testado em Linux (PC e servidor).

## Como funciona

| Arquivo | Onde roda | O que faz |
|---|---|---|
| `exportar_vps.py` | servidor | lê o banco do agentes.chat (só leitura) e os registros do runner, e grava `www/data/agentes.json` |
| `coletar_pc.py` | computador | lê os registros locais e envia `pc.json` ao servidor por SSH |
| `contexto.py` | os dois | tamanho do contexto ao longo de cada chat |
| `app/server.py` | servidor | página com login (Python 3.12, sessão de 30 dias) e o endereço `/mcp` |
| `app/mcp.py` | servidor | as ferramentas do MCP, com as mesmas contas da página |

A cada 5 minutos, `coletar_pc.py --leituras` (`uso-ia-leituras.timer`) lê só o percentual, anota em `~/.local/share/uso-ia/leituras.jsonl` e envia a última leitura. Vão junto as linhas de comando do PC (Claude Code e Codex) com a conta de cada uma e a reserva de cada conta (`reserva_percent` e `reservas` no `config.json`, padrão 20%), usados pelo `uso_orcamento`. A reserva é um aviso ao orquestrador, não uma trava.

Do computador sobem tokens, modelo, nome da pasta, título de cada sessão e o percentual usado de cada conta do Claude Code e do Codex (lido pelo `/usage` e pelo `codex app-server`, sem gastar tokens). O texto das conversas não sai dele.

**Atenção:** `www/data/` tem os títulos dos seus chats. Está no `.gitignore`; não publique.

## Instalação

No servidor (o mesmo do agentes.chat):

1. Copie o projeto para `/opt/uso-ia` e crie as pastas `www/data` e `auth`.
2. Copie `config.exemplo.json` para `config.json`. Ajuste `banco` (começo do nome do container do Postgres), `runner` e `planos` (ordem das cores, com os nomes das suas contas sem o final "(VPS)" ou "(PC)").
3. Defina a senha: `sh senha.sh`, como root, em um terminal.
4. Suba o `compose.yaml` e aponte um domínio com HTTPS para a porta 80 do serviço (o cookie de sessão exige HTTPS). Na Coolify, crie uma Application a partir do repositório, pelo GitHub App dela, com o build pack Docker Compose: cada push na `main` publica sozinho. O exportador não vai na imagem: quando ele mudar, rode `git -C /opt/uso-ia pull`.
5. Agende o exportador, em `/etc/cron.d/uso-ia`:
   ```
   */10 * * * * root /usr/bin/python3 -I /opt/uso-ia/exportar_vps.py >>/var/log/uso-ia.log 2>&1
   ```

No computador:

1. Instale o ccusage: `npm i --prefix ~/.local/share/uso-ia ccusage@20.1.5`.
2. Copie `config.exemplo.json` para `config.json` e preencha `servidor`, `contas_pc` e `pasta_projetos`. Se você usa outra conta do Claude Code com `CLAUDE_CONFIG_DIR`, ponha a pasta e o nome em `pastas_claude`, como `{"~/.claude-trabalho": "Claude Trabalho (PC)"}`; `~/.claude` já entra.
3. Envie uma vez para testar: `python3 -I coletar_pc.py`.
4. Para repetir em :00 e :30, copie `systemd/*` para `~/.config/systemd/user/`, ajuste o caminho em `ExecStart` e rode `systemctl --user enable --now uso-ia.timer uso-ia-leituras.timer`.

## MCP

Fica em `https://SEU_DOMINIO/mcp` (HTTP, sem sessão) e só lê os arquivos de `www/data`.

| Ferramenta | O que responde |
|---|---|
| `uso_resumo` | totais do período, comparação com o anterior, por origem, plano, modelo e dia |
| `uso_planos` | por conta e janela (atual e anterior): quanto resta, ritmo, uso interno e externo, maiores gastos e folga |
| `uso_orcamento` | para orquestrar: em qual conta e linha de comando trabalhar, quanto pode gastar sem passar da reserva e quais evitar |
| `uso_anomalias` | o que passou do dobro do próprio costume |
| `uso_ranking` | maiores gastos por agente ou pasta, tarefa, plano, modelo, dia ou origem |
| `uso_contextos` | tamanho do contexto dos chats e o que mais ocupa |
| `uso_chat` | um chat em detalhe |

No servidor, crie o token (guardado em `auth/mcp_token`; sem ele o `/mcp` recusa tudo):

```bash
ssh -t root@SERVIDOR /opt/uso-ia/token.sh
```

No Claude Code, com o token na variável `TOKEN`:

```bash
claude mcp add --transport http --scope user uso-ia https://SEU_DOMINIO/mcp --header "Authorization: Bearer $TOKEN"
```

No agentes.chat, conecte um MCP por endereço com o mesmo cabeçalho `Authorization`. Outros clientes que aceitem MCP por HTTP com cabeçalho também servem.

Quem tem o token lê os nomes das pastas, dos agentes e os títulos dos chats. Para trocar o token, rode `token.sh` de novo.

## Limites

- "Uso externo" (claude.ai, ChatGPT, celular, outro computador) é um mínimo: conta só o que o percentual do plano subiu sem nada rodando no agentes.chat nem no computador, e vale a partir da primeira leitura. O que veio antes dela aparece como "sem origem".
- O percentual do limite não é dividido entre tarefas: a parte de cada uma é sobre os tokens registrados. OpenCode, Gemini e Antigravity não entram no detalhe por janela.
- O contexto do Antigravity não é lido.
- A leitura do banco depende das tabelas internas do agentes.chat e pode quebrar numa atualização.

## Testes

`teste_login.py` testa o login com uma senha descartável e `teste_mcp.py` testa o MCP com um token descartável (precisa de `www/data` preenchida), num container `python:3.12-alpine` com `app/` e `www/` montados em `/srv`, ou na imagem do `Dockerfile` com `www/data` montada.

## Licença

[GPL-3.0](LICENSE).
