# uso-ia: faça seu plano de IA render

[English](README.md) | **Português**

**Veja o limite do Claude Code e do Codex, e quando renova, antes que uma tarefa pare no meio.** Também Gemini (Antigravity CLI) e GLM Coding Plan. Um painel seu, mais um MCP que os seus agentes consultam antes de começar a trabalhar.

Para quem usa plano de entrada (Claude Pro, ChatGPT Plus, GLM Lite) ou tem vários agentes gastando o mesmo limite. Software livre (GPL-3.0), sem conta no uso-ia: roda no seu computador ou no seu servidor.

> Em português ou inglês: o painel segue o navegador (com botão de troca), o MCP e as mensagens do terminal seguem o idioma do sistema (`USOIA_IDIOMA=en` ou `pt` para escolher; no servidor, o padrão é português). O MCP local e o coletor usam o fuso do seu computador; o MCP do servidor usa UTC-3; o painel mantém os totais diários do PC na data em que foram coletados e mostra o resto no fuso do navegador.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark.png">
  <img src="docs/img/dashboard-light.png" alt="Painel do uso-ia mostrando quanto resta dos limites de 5 horas e da semana do Claude, ChatGPT, Gemini e GLM, com um gráfico avisando que o limite semanal do ChatGPT vai acabar antes de renovar (dados inventados)" width="100%">
</picture>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/phone-dark.png">
  <img src="docs/img/phone-light.png" alt="O mesmo painel em largura de celular: percentual livre e horário de renovação de cada limite (dados inventados)" width="320">
</picture>
</p>

*Capturas do painel de verdade, com dados inventados.*

## Duas formas de usar

| | **No seu computador** | **Num servidor** |
|---|---|---|
| Para quem | quem usa essas ferramentas de linha de comando | quem hospeda o [agentes.chat](https://github.com/agentes-chat/agentes-chat) |
| Sistemas | Windows (sem WSL) e Linux | servidor Linux com Docker, mais um computador Linux |
| Painel | `http://127.0.0.1:8790` | seu domínio, com HTTPS e login |
| MCP | local (stdio), 2 ferramentas | HTTP com token, 7 ferramentas |
| Guia | [local/README.pt-BR.md](local/README.pt-BR.md) | [abaixo](#instalação-no-servidor) |

### Começo rápido no computador

```bash
git clone https://github.com/vinimvarjao/uso-ia
cd uso-ia
python3 local/painel.py        # no Windows: py -3 local\painel.py
```

Python 3.10 ou mais novo, sem mais nada a instalar para o painel. Claude, ChatGPT e Gemini precisam da ferramenta oficial de linha de comando logada; o GLM, da chave de API do seu plano.

## App para Android

Para a versão de servidor: os seus limites numa tela nativa e num widget na tela inicial. Baixe o APK na [última release](https://github.com/vinimvarjao/uso-ia/releases/latest) ou compile: [android/README.md](android/README.md).

<p align="center">
  <img src="docs/img/app-now.png" alt="App para Android: percentual livre de cada limite, dois planos por linha (dados inventados)" width="260">
  <img src="docs/img/app-chart.png" alt="App para Android: gráfico com o ritmo de cada limite semanal (dados inventados)" width="260">
  <img src="docs/img/app-widget.png" alt="Widget na tela inicial: percentual livre nas 5 horas e na semana de cada plano (dados inventados)" width="260">
</p>

## O que cada plano mostra

| Plano | Quanto resta e quando renova | Gasto por pasta e conversa | De onde vem |
|---|---|---|---|
| Claude | sim | sim (Claude Code) | `claude -p /usage` |
| ChatGPT | sim (limites do Codex) | sim (Codex) | `codex app-server` |
| Gemini | sim, só na versão do computador | não | `agy usage --json` (1.5.22+) |
| GLM Coding Plan | sim, só na versão do computador | sim, do perfil GLM do Claude Code | endereço de cota da Z.ai / Zhipu |

Na versão de servidor entra também o uso do agentes.chat: por agente, tarefa, plano e modelo.

## O que mais faz

- Ao abrir um limite, mostra o que rodou naquela janela e na anterior, até onde o histórico registrado alcança.
- Aponta o que passou do dobro do próprio costume (rotina, agente ou pasta).
- Mostra quanto contexto cada chat carrega e o que mais ocupa (estimativa). O contexto do Antigravity não é lido.
- `uso_orcamento`: diz a um agente orquestrador qual plano usar, quanto ainda pode gastar sem mexer na reserva (padrão 20%) e quais evitar. É um aviso, não uma trava.

## O que foi testado e o que não foi

- **Testado:** Linux (computador e servidor) na instalação do próprio autor; a versão do computador também roda testes automáticos no Windows e no Linux do GitHub Actions, com programas e registros de mentira.
- **Não testado:** Windows com contas reais; Gemini (`agy`) com conta real; o GLM passa nos testes automáticos, mas não há confirmação de que funcione no seu tipo de conta; acesso pelo celular via Tailscale.
- **Ainda não existe:** instalação do servidor em um comando, versão de servidor sem agentes.chat, suporte a macOS (nunca foi tentado), app Android publicado.

Várias fontes são formatos e endereços não documentados e podem parar de funcionar numa atualização dessas ferramentas.

## Como cada limite é lido

- **Claude:** roda a CLI oficial do Claude Code (`claude -p /usage`) e lê o percentual que ela grava no `.claude.json` (formato não documentado).
- **ChatGPT:** pergunta à CLI oficial do Codex (`codex app-server`).
- **Gemini:** pergunta à CLI oficial da Antigravity (`agy usage --json`, formato não documentado).
- **GLM:** chama um endereço de cota não documentado da Z.ai / Zhipu, o mesmo que o plugin oficial deles usa, com a chave de API do seu plano.
- **agentes.chat (versão de servidor):** lê o que o agentes.chat já guardou no banco dele; o uso-ia não consulta nenhum fornecedor para isso.

O uso-ia não extrai os tokens de login do Claude, do ChatGPT ou do Gemini. Nada disso significa que o fornecedor aprova ou apoia esse uso; confira os termos de cada um.

## Privacidade

- No computador, o painel só atende em `127.0.0.1` e guarda os arquivos na pasta `.uso-ia-local` da sua pasta pessoal.
- Para ler os limites, o uso-ia roda a ferramenta de cada fornecedor; no GLM, envia a sua chave, por HTTPS, só a `api.z.ai` ou `open.bigmodel.cn`.
- Na versão de servidor, o computador envia **ao seu próprio servidor**, por SSH: contagem de tokens, modelo, nomes de pastas, IDs e títulos de sessão, horários de atividade e de renovação, percentual usado, tamanho do contexto com nomes de ferramentas e conectores, o comando usado em cada conta e as reservas. O conteúdo das conversas não é enviado, mas **os títulos podem conter trechos do que você digitou**.
- `www/data/` tem os títulos dos seus chats. Está no `.gitignore`; não publique. Quem tem o token do MCP lê nomes de pastas, de agentes e títulos de chats.

## Instalação no servidor

Precisa de um servidor que já rode o agentes.chat (o uso-ia lê o banco dele, só leitura).

1. Copie o projeto para `/opt/uso-ia` e crie as pastas `www/data` e `auth`.
2. Copie `config.exemplo.json` para `config.json`. Ajuste `banco` (começo do nome do container do Postgres), `runner` e `planos` (ordem das cores: os nomes das suas contas sem o final "(VPS)" ou "(PC)").
3. Defina a senha: `sh senha.sh`, como root, em um terminal.
4. Suba o `compose.yaml` e aponte um domínio com HTTPS para a porta 80 do serviço (o cookie de sessão exige HTTPS). Na Coolify, crie uma Application a partir do repositório com o build pack Docker Compose. O exportador não vai na imagem: quando ele mudar, rode `git -C /opt/uso-ia pull`.
5. Agende o exportador em `/etc/cron.d/uso-ia`:
   ```
   */10 * * * * root /usr/bin/python3 -I /opt/uso-ia/exportar_vps.py >>/var/log/uso-ia.log 2>&1
   ```

Depois, no seu computador Linux (com acesso SSH ao servidor):

1. Instale o ccusage: `npm i --prefix ~/.local/share/uso-ia ccusage@20.1.5`.
2. Copie `config.exemplo.json` para `config.json` e preencha `servidor`, `contas_pc` e `pasta_projetos`. Outras contas do Claude Code (`CLAUDE_CONFIG_DIR`) entram em `pastas_claude`, como `{"~/.claude-trabalho": "Claude Trabalho (PC)"}`; `~/.claude` já entra.
3. Envie uma vez para testar: `python3 -I coletar_pc.py`.
4. Para repetir, copie `systemd/*` para `~/.config/systemd/user/`, ajuste o caminho em `ExecStart` e rode `systemctl --user enable --now uso-ia.timer uso-ia-leituras.timer`.

### MCP do servidor

Fica em `https://SEU_DOMINIO/mcp` (HTTP, sem sessão, só leitura).

| Ferramenta | O que responde |
|---|---|
| `uso_resumo` | totais do período, comparados com o anterior |
| `uso_planos` | por conta e janela: quanto resta, ritmo, uso interno e externo, maiores gastos |
| `uso_orcamento` | em qual conta e comando trabalhar, quanto pode gastar e quais evitar |
| `uso_anomalias` | o que passou do dobro do próprio costume |
| `uso_ranking` | maiores gastos por agente ou pasta, tarefa, plano, modelo, dia ou origem |
| `uso_contextos` | tamanho do contexto dos chats e o que mais ocupa |
| `uso_chat` | um chat em detalhe |

Crie o token no servidor (sem ele o `/mcp` recusa tudo):

```bash
ssh -t root@SERVIDOR /opt/uso-ia/token.sh
```

No Claude Code, com o token na variável `TOKEN`:

```bash
claude mcp add --transport http --scope user uso-ia https://SEU_DOMINIO/mcp --header "Authorization: Bearer $TOKEN"
```

Rode `token.sh` de novo para trocar o token. Outros clientes que aceitem MCP por HTTP com cabeçalho devem funcionar.

## Perguntas frequentes

### Como vejo o limite do Claude Code e quando ele renova?
Rode `python3 local/painel.py` (painel) ou `python3 local/mcp_local.py --diagnostico` (terminal). Os dois mostram as janelas de 5 horas e da semana. Dentro do Claude Code, o `/usage` mostra só o Claude.

### Quando renova o limite do Claude Code ou do Codex?
Cada limite mostra o horário de renovação junto do percentual livre, nas janelas de 5 horas e da semana, sempre que a fonte informa esse horário.

### Como fazer o plano Claude Pro ou ChatGPT Plus render mais?
O uso-ia não aumenta limite nenhum e não medimos economia. Ele mostra quanto resta, o que anda gastando e o peso do contexto de cada chat, para você escolher o que rodar, onde e quando.

### Como não bater no limite no meio de uma tarefa?
Confira antes de começar: o painel avisa quando o ritmo atual acabaria antes da renovação, e o `uso_orcamento` deixa o seu agente conferir também. Não há garantia de que a tarefa caiba.

### Dá para ver os limites do Claude, Codex, Gemini e GLM num lugar só?
Sim, na versão do computador, para as ferramentas instaladas e logadas. Veja [O que cada plano mostra](#o-que-cada-plano-mostra) e o que não foi testado com conta real.

### Meu agente de IA consegue ver quanto resta antes de começar uma tarefa?
Sim. Registre o MCP e peça ao agente para chamar `uso_orcamento` antes de delegar.

### Consultar o limite gasta a minha cota?
O uso-ia não envia prompt: roda os comandos de consumo de cada ferramenta e, no GLM, um pedido de cota. Não medimos se algum fornecedor conta essas consultas. O `agy` só é consultado se `agy --version` devolver um número de versão puro, 1.5.22 ou mais novo, porque versões antigas tratariam o pedido como prompt; isso não foi testado com conta real.

### Funciona no Windows sem WSL?
A versão do computador foi feita para isso e passa nos testes automáticos no Windows, mas ainda não foi usada com contas reais no Windows.

### Conta o que uso no claude.ai, no ChatGPT ou no celular?
O percentual inclui. Na versão de servidor, o "uso externo" é uma estimativa mínima: o que o percentual do plano subiu sem nada rodando que o uso-ia enxergue.

### Preciso de servidor ou do agentes.chat?
Não. A versão do computador dispensa os dois.

### Tem app de celular?
Não há app publicado. No navegador do celular é preciso HTTPS; o [guia do computador](local/README.pt-BR.md#no-celular) descreve um caminho com Tailscale que ainda não foi testado.

## Testes

`python3 local/teste.py` e `python3 local/teste_painel.py` para a versão do computador. `teste_login.py` e `teste_mcp.py` testam o login e o MCP do servidor com credenciais descartáveis, num container `python:3.12-alpine` com `app/` e `www/` montados em `/srv` (`teste_mcp.py` precisa de dados em `www/data`).

## Licença

[GPL-3.0](LICENSE).
