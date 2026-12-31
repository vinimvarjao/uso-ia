# uso-ia local: limites no seu computador

[English](README.md) | **Português** | [visão geral](../README.pt-BR.md)

Para quem não tem servidor nem agentes.chat. O Claude Code pergunta, antes de delegar, quanto resta do **Claude**, do **ChatGPT (Codex)**, do **Gemini** (Antigravity CLI) e do **GLM Coding Plan** e quando cada um renova. Roda só no seu computador. Também tem o [painel](#painel-no-computador), a mesma página da versão de servidor, com o gasto por pasta e conversa do Claude Code e do Codex.

Testado em Linux e, com programas e registros de mentira, no Windows do GitHub Actions. Em um Windows com contas reais ainda não foi testado.

## Instalar no Windows (sem WSL)

1. Baixe o projeto (`git clone https://github.com/vinimvarjao/uso-ia`, ou "Code > Download ZIP" no GitHub) numa pasta que vá ficar no lugar.
2. Leia o `local\instalar.ps1` e, dentro da pasta, rode:

   ```powershell
   powershell -ExecutionPolicy Bypass -File local\instalar.ps1
   ```

   Ele confere o Python (instala pelo `winget` só se você confirmar), registra o MCP no Claude Code e roda o diagnóstico, sempre perguntando antes.
3. Para abrir a tela: `py -3 local\painel.py` (veja [Painel no computador](#painel-no-computador)).
4. Cole no seu `CLAUDE.md`: `Antes de delegar trabalho a outra IA, chame uso_orcamento do MCP uso-ia.`

No Linux: `claude mcp add --scope user uso-ia -- python3 /caminho/uso-ia/local/mcp_local.py`.

## Painel no computador

```powershell
py -3 local\painel.py
```

(No Linux, `python3 local/painel.py`.) Na primeira vez pede um usuário e uma senha de 12 caracteres ou mais, guardados só neste computador. Abre `http://127.0.0.1:8790`, atualiza a cada 5 minutos e fecha com Ctrl+C ou fechando a janela. `--senha` troca a senha.

Só o próprio computador alcança esse endereço, e da senha fica guardado só o hash. Fica de fora, nesta versão: bots do agentes.chat, OpenBot, o gasto do Gemini e o limite dos planos dos bots. Do Gemini aparece só o limite (pelo `agy`).

### No celular

O navegador do celular precisa de `https`. Sem abrir porta no roteador, o caminho é uma rede privada como o [Tailscale](https://tailscale.com/kb/1242/tailscale-serve): instale no computador e no celular, com a mesma conta, e no computador rode

```powershell
tailscale serve --bg 8790
```

Ele mostra um endereço `https://nome-do-pc.sua-rede.ts.net`; abra-o no navegador dos seus próprios aparelhos. Quem mais tiver acesso à sua rede Tailscale chega à tela de login, então use uma senha forte. Para desligar: `tailscale serve reset` (apaga também outras publicações do `serve`). Não use `tailscale funnel`, que publica na internet. O computador precisa estar ligado, com o painel aberto. Ainda não testado.

## Conferir

```powershell
py -3 local\mcp_local.py --diagnostico
```

Mostra os programas achados e os limites, sem chaves. Se for mandar a saída para alguém, leia antes.

## Ferramentas do MCP

| Ferramenta | O que responde |
|---|---|
| `uso_orcamento` | qual plano usar e com qual comando, quanto ainda pode gastar sem passar da reserva e quais evitar |
| `uso_planos` | janelas de 5 horas e da semana: usado, livre e quando renova |

Uma leitura é reaproveitada por até 5 minutos (menos, se uma janela renovar antes); depois a consulta seguinte lê de novo, o que pode levar alguns segundos. Os horários saem no fuso de Fortaleza (UTC-3).

## De onde vêm os números

- **Claude:** `claude -p /usage`, um comando de consumo (o uso-ia não envia prompt), e o valor que o Claude Code guarda em `.claude.json`. Esse formato não é documentado.
- **ChatGPT:** `codex app-server` (`account/rateLimits/read`), o programa do próprio Codex.
- **Gemini:** `agy usage --json`, só quando `agy --version` devolve um número de versão puro, 1.5.22 ou mais novo. Usa o login do próprio `agy`; o formato não é documentado e não foi testado com uma conta real.
- **GLM:** `GET /api/monitor/usage/quota/limit` na Z.ai (ou Zhipu), o endereço que o plugin oficial [glm-plan-usage](https://github.com/zai-org/zai-coding-plugins) usa. Não é uma API documentada e pode mudar.

## GLM

A chave é procurada, nesta ordem: no perfil ou script informado em `config.json`; no `settings.json` das pastas `.claude*` da sua pasta pessoal; na variável `ZAI_API_KEY`. Ela só é enviada, por HTTPS, a `api.z.ai` ou `open.bigmodel.cn`, sem seguir redirecionamento, e não é gravada pelo uso-ia.

Se o diagnóstico disser que não achou, copie `local\config.exemplo.json` para `local\config.json` e informe `glm.perfil` (a pasta do perfil) ou `glm.script` (o arquivo que define `ANTHROPIC_AUTH_TOKEN` e `ANTHROPIC_BASE_URL`). `glm.comando` é o que você digita para abrir o GLM. Com `config.json` sem GLM, apague o bloco `glm` inteiro.

Outras contas do Claude com `CLAUDE_CONFIG_DIR` entram em `pastas_claude`, como `{"~/.claude-trabalho": "Claude Trabalho"}`. Não ponha o perfil do GLM ali.

## Remover

`claude mcp remove --scope user uso-ia`, depois apague a pasta do projeto e a pasta `.uso-ia-local` da sua pasta pessoal.
