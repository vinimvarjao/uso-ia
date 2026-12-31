# uso-ia local: limites no seu computador

Para quem não tem servidor nem agentes.chat. O Claude Code pergunta, antes de delegar, quanto resta do **Claude**, do **ChatGPT (Codex)** e do **GLM Coding Plan** e quando cada um renova. Roda só no seu computador; não há painel nesta versão, nem o gasto por tarefa.

Testado em Linux e, com programas de mentira, no Windows do GitHub Actions. Em Windows com contas reais ainda não foi testado.

## Instalar no Windows (sem WSL)

1. Baixe o projeto (`git clone https://github.com/vinimvarjao/uso-ia`, ou "Code > Download ZIP" no GitHub) numa pasta que vá ficar no lugar.
2. Leia o `local\instalar.ps1` e, dentro da pasta, rode:

   ```powershell
   powershell -ExecutionPolicy Bypass -File local\instalar.ps1
   ```

   Ele confere o Python (instala pelo `winget` só se você confirmar), registra o MCP no Claude Code e roda o diagnóstico, sempre perguntando antes.
3. Cole no seu `CLAUDE.md`: `Antes de delegar trabalho a outra IA, chame uso_orcamento do MCP uso-ia.`

No Linux: `claude mcp add --scope user uso-ia -- python3 /caminho/uso-ia/local/mcp_local.py`.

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

A leitura vale por 5 minutos; depois disso a consulta seguinte lê de novo (pode levar alguns segundos). Os horários saem no fuso de Fortaleza (UTC-3).

## De onde vêm os números

- **Claude:** `claude -p /usage`, que não chama o modelo, e o valor que o Claude Code guarda em `.claude.json`. Esse formato não é documentado.
- **ChatGPT:** `codex app-server` (`account/rateLimits/read`), o programa do próprio Codex.
- **GLM:** `GET /api/monitor/usage/quota/limit` na Z.ai (ou Zhipu), o endereço que o plugin oficial [glm-plan-usage](https://github.com/zai-org/zai-coding-plugins) usa. Não é uma API documentada e pode mudar.

## GLM

A chave é procurada, nesta ordem: no perfil ou script informado em `config.json`; no `settings.json` das pastas `.claude*` da sua pasta pessoal; na variável `ZAI_API_KEY`. Ela só é enviada, por HTTPS, a `api.z.ai` ou `open.bigmodel.cn`, sem seguir redirecionamento, e não é gravada pelo uso-ia.

Se o diagnóstico disser que não achou, copie `local\config.exemplo.json` para `local\config.json` e informe `glm.perfil` (a pasta do perfil) ou `glm.script` (o arquivo que define `ANTHROPIC_AUTH_TOKEN` e `ANTHROPIC_BASE_URL`). `glm.comando` é o que você digita para abrir o GLM. Com `config.json` sem GLM, apague o bloco `glm` inteiro.

Outras contas do Claude com `CLAUDE_CONFIG_DIR` entram em `pastas_claude`, como `{"~/.claude-trabalho": "Claude Trabalho"}`. Não ponha o perfil do GLM ali.

## Remover

`claude mcp remove --scope user uso-ia`, depois apague a pasta do projeto e a pasta `.uso-ia-local` da sua pasta pessoal.
