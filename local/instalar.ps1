# uso-ia local no Windows. Leia antes de rodar:
#   powershell -ExecutionPolicy Bypass -File local\instalar.ps1
# Não baixa nem executa script da internet. Pergunta antes de instalar ou mudar qualquer coisa.
# Só instala o Python (pelo winget) e registra o MCP no Claude Code.

$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path

function Confirma($pergunta) {
    return (Read-Host "$pergunta (s/N)") -match '^\s*[sS]'
}

# O Windows tem um "python" falso que só abre a loja: vale o que responde.
function AchaPython {
    foreach ($tentativa in @(@('py', '-3'), @('python'), @('python3'))) {
        $nome = $tentativa[0]
        if (-not (Get-Command $nome -ErrorAction SilentlyContinue)) { continue }
        $extra = @($tentativa | Select-Object -Skip 1)
        try {
            $saida = & $nome @extra -c "import sys; print(sys.executable if sys.version_info >= (3, 10) else '')" 2>$null
        } catch { continue }
        if ($LASTEXITCODE -eq 0 -and $saida) { return "$saida".Trim() }
    }
    return $null
}

$python = AchaPython
if (-not $python) {
    Write-Host "Python 3.10 ou mais novo não encontrado."
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host "Este Windows não tem o winget. Instale o Python por https://www.python.org/downloads/ e rode este script de novo."
        exit 1
    }
    Write-Host "Comando: winget install --id Python.Python.3.13 --exact --source winget"
    if (-not (Confirma "Instalar o Python agora?")) { exit 1 }
    winget install --id Python.Python.3.13 --exact --source winget
    # O PATH novo só vale para terminais novos: relê o do sistema e o do usuário.
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $python = AchaPython
    if (-not $python) {
        Write-Host "Não achei o Python ainda. Feche este terminal, abra outro e rode o script de novo."
        exit 1
    }
}
Write-Host "Python: $python"

foreach ($par in @(@('claude', 'https://code.claude.com/docs/en/setup'), @('codex', 'https://developers.openai.com/codex/cli'), @('agy', 'https://antigravity.google/download/'))) {
    if (Get-Command $par[0] -ErrorAction SilentlyContinue) { Write-Host "$($par[0]): encontrado" }
    else { Write-Host "$($par[0]): não encontrado. Se você usa, veja $($par[1])" }
}

$servidor = Join-Path $aqui 'mcp_local.py'
if (Get-Command claude -ErrorAction SilentlyContinue) {
    Write-Host ""
    Write-Host "Para o Claude Code consultar os limites antes de delegar, registro este MCP:"
    Write-Host "  claude mcp add --scope user uso-ia -- `"$python`" `"$servidor`""
    if (Confirma "Registrar agora?") {
        claude mcp add --scope user uso-ia -- $python $servidor
        if ($LASTEXITCODE -ne 0) {
            Write-Host "O registro falhou. Se já existir um 'uso-ia', remova com: claude mcp remove --scope user uso-ia"
        }
    }
}

Write-Host ""
Write-Host "O diagnóstico consulta o limite pelo claude e pelo codex e, se houver chave, pela Z.ai. Não mostra chaves."
if (Confirma "Rodar o diagnóstico agora?") {
    & $python $servidor --diagnostico
}
Write-Host ""
Write-Host "Para abrir o painel neste computador (pede usuário e senha na primeira vez):"
Write-Host "  & `"$python`" `"$(Join-Path $aqui 'painel.py')`""
exit 0
