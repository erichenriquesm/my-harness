<#
.SYNOPSIS
    Instalador do Harness para Windows (PowerShell)
.DESCRIPTION
    Verifica o Bun, instala dependências e configura o comando 'harness' no PATH do Windows.
#>

$ErrorActionPreference = "Stop"

Write-Host "=== Instalador do Harness ===" -ForegroundColor Cyan

# 1. Verificar se o Bun está instalado
if (-not (Get-Command "bun" -ErrorAction SilentlyContinue)) {
    Write-Host "Erro: Bun não está instalado." -ForegroundColor Red
    Write-Host "Por favor, instale o Bun primeiro: https://bun.sh" -ForegroundColor Yellow
    Write-Host "No PowerShell: powershell -c ""irm bun.sh/install.ps1 | iex""" -ForegroundColor Yellow
    exit 1
}

# 2. Instalar dependências
Write-Host "Instalando dependências..." -ForegroundColor Blue
bun install

# 3. Caminho atual e script principal
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$MainFile = Join-Path $ScriptDir "src\main.ts"

# 4. Criar wrapper batch para o Windows conseguir executar o script TypeScript diretamente com bun
$BinDir = Join-Path $env:USERPROFILE ".harness"
if (-not (Test-Path $BinDir)) {
    New-Item -ItemType Directory -Path $BinDir | Out-Null
}

$WrapperPath = Join-Path $BinDir "harness.cmd"
$BatchContent = "@echo off`n bun run `"$MainFile`" %*"
Set-Content -Path $WrapperPath -Value $BatchContent

Write-Host "Wrapper criado em: $WrapperPath" -ForegroundColor DarkGray

# 5. Adicionar diretório ao PATH do usuário se já não estiver
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
    Write-Host "Adicionando $BinDir ao seu PATH de usuário..." -ForegroundColor Blue
    [Environment]::SetEnvironmentVariable("Path", "$UserPath;$BinDir", "User")
    Write-Host "✓ PATH atualizado com sucesso!" -ForegroundColor Green
} else {
    Write-Host "✓ Diretório já está presente no PATH." -ForegroundColor Green
}

Write-Host "`n=== Configuração do Provedor de LLM ===" -ForegroundColor Cyan
$ConfigureNow = Read-Host "Deseja configurar seu Provedor, Modelo e API Key agora para uso global? (S/n)"
if ([string]::IsNullOrWhiteSpace($ConfigureNow) -or $ConfigureNow -eq "S" -or $ConfigureNow -eq "s") {
    $Provider = Read-Host "Provedor [gemini / anthropic / openai] (padrão: gemini)"
    if ([string]::IsNullOrWhiteSpace($Provider)) { $Provider = "gemini" }

    $DefaultModel = "gemini-3.5-flash-lite"
    if ($Provider -eq "anthropic" -or $Provider -eq "claude") { $DefaultModel = "claude-3-5-sonnet-20241022" }
    elseif ($Provider -eq "openai" -or $Provider -eq "gpt") { $DefaultModel = "gpt-4o" }

    $Model = Read-Host "Modelo padrão (padrão: $DefaultModel)"
    if ([string]::IsNullOrWhiteSpace($Model)) { $Model = $DefaultModel }

    $ApiKey = Read-Host "API Key do provedor $Provider"

    if (-not [string]::IsNullOrWhiteSpace($ApiKey)) {
        & bun run "$MainFile" config --provider "$Provider" --model "$Model" --api-key "$ApiKey"
        Write-Host "✓ Configuração global salva com sucesso!" -ForegroundColor Green
    } else {
        Write-Host "API Key vazia. Você poderá configurar depois usando 'harness config --provider ... --model ... --api-key ...'." -ForegroundColor Yellow
    }
}
Write-Host "Reinicie o seu terminal (PowerShell / CMD) e digite: " -NoNewline
Write-Host "harness" -ForegroundColor Cyan
