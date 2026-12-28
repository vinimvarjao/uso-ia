# uso-ia

Painel privado que junta, numa tela só, o uso dos seus planos de IA: o que roda no [agentes.chat](https://github.com/agentes-chat/agentes-chat) self-hosted e o que o Claude Code e o Codex gravam no seu computador.

- Quanto resta de cada plano (janelas de 5 horas e da semana) e quanto veio de outras fontes.
- O que saiu do normal: rotina, agente ou pasta que passou do dobro do próprio costume.
- Tokens por dia e quem mais gasta: por agente ou pasta, tarefa, plano e modelo.
- Quanto cada chat está carregando de contexto, como isso cresceu e o que mais ocupa (estimativa por ferramenta, arquivos, mensagens e instruções), no geral, por pasta ou agente e por chat.

Sem dependências no servidor além do Docker e do Python 3. Feito para uma instalação pessoal; testado em Linux (PC e servidor).

## Como funciona

| Arquivo | Onde roda | O que faz |
|---|---|---|
| `exportar_vps.py` | servidor | lê o banco do agentes.chat (só leitura) e os registros do runner, e grava `www/data/agentes.json` |
| `coletar_pc.py` | computador | lê os registros locais e envia `pc.json` ao servidor por SSH |
| `contexto.py` | os dois | tamanho do contexto ao longo de cada chat |
| `app/server.py` | servidor | página com login (Python 3.12, sessão de 30 dias) |

Do computador sobem tokens, modelo, nome da pasta e título de cada sessão. O texto das conversas não sai dele.

**Atenção:** `www/data/` tem os títulos dos seus chats. Está no `.gitignore`; não publique.

## Instalação

No servidor (o mesmo do agentes.chat):

1. Copie o projeto para `/opt/uso-ia` e crie as pastas `www/data` e `auth`.
2. Copie `config.exemplo.json` para `config.json`. Ajuste `banco` (começo do nome do container do Postgres), `runner` e `planos` (ordem das cores, com os nomes das suas contas sem o final "(VPS)" ou "(PC)").
3. Defina a senha: `sh senha.sh`, como root, em um terminal.
4. Suba o `compose.yaml` e aponte um domínio com HTTPS para a porta 80 do serviço (o cookie de sessão exige HTTPS).
5. Agende o exportador, em `/etc/cron.d/uso-ia`:
   ```
   */10 * * * * root /usr/bin/python3 -I /opt/uso-ia/exportar_vps.py >>/var/log/uso-ia.log 2>&1
   ```

Para o servidor se atualizar sozinho a cada push, faça de `/opt/uso-ia` um clone do repositório e agende, em `/etc/cron.d/uso-ia-deploy` (o serviço só é reiniciado quando `app/` muda):

```
*/5 * * * * root { cd /opt/uso-ia && antes=$(git rev-parse HEAD) && git pull -q --ff-only && { git diff --quiet $antes HEAD -- app || docker restart $(docker ps -qf name=uso-ia); }; } >>/var/log/uso-ia.log 2>&1
```

O exportador roda como root a partir dessa pasta: quem puder publicar no repositório passa a mandar no servidor.

No computador:

1. Instale o ccusage: `npm i --prefix ~/.local/share/uso-ia ccusage@20.1.5`.
2. Copie `config.exemplo.json` para `config.json` e preencha `servidor`, `contas_pc` e `pasta_projetos`.
3. Envie uma vez para testar: `python3 -I coletar_pc.py`.
4. Para repetir a cada 30 minutos, copie `systemd/*` para `~/.config/systemd/user/`, ajuste o caminho em `ExecStart` e rode `systemctl --user enable --now uso-ia.timer`.

## Limites

- "Outras fontes" (claude.ai, ChatGPT, celular, outro computador) é um mínimo: conta só o que o percentual do plano subiu sem nada rodando no agentes.chat nem no computador, e vale a partir da primeira leitura.
- O contexto do Antigravity não é lido.
- A leitura do banco depende das tabelas internas do agentes.chat e pode quebrar numa atualização.

## Testes

`teste_login.py` testa o login com uma senha descartável, num container `python:3.12-alpine` com `app/` e `www/` montados em `/srv`.

## Licença

[GPL-3.0](LICENSE).
