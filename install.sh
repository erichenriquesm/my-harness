#!/usr/bin/env bash
set -e

# Cores para output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}=== Instalador do Harness ===${NC}"

# 1. Verificar se o Bun está instalado
if ! command -v bun &> /dev/null; then
    echo -e "${RED}Erro: Bun não está instalado.${NC}"
    echo "Por favor, instale o Bun primeiro: https://bun.sh"
    echo "Exemplo: curl -fsSL https://bun.sh/install | bash"
    exit 1
fi

# 2. Instalar dependências
echo -e "${BLUE}Instalando dependências...${NC}"
bun install

# 3. Descobrir diretório do script e bin path
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MAIN_FILE="$SCRIPT_DIR/src/main.ts"

# Garantir que o main.ts tem permissão de execução e shebang correto
chmod +x "$MAIN_FILE"

# 4. Registrar globalmente com bun link ou criando symlink em /usr/local/bin
echo -e "${BLUE}Configurando comando global 'harness'...${NC}"

# Tentar bun link
if bun link --help &> /dev/null; then
    bun link
    echo -e "${GREEN}✓ Comando 'harness' registrado via 'bun link'!${NC}"
else
    # Fallback criando symlink manual se possível
    BIN_PATH="/usr/local/bin/harness"
    if [ -w /usr/local/bin ]; then
        ln -sf "$MAIN_FILE" "$BIN_PATH"
        echo -e "${GREEN}✓ Symlink criado em $BIN_PATH${NC}"
    else
        echo -e "${RED}Aviso: Não foi possível escrever em /usr/local/bin sem sudo.${NC}"
        echo "Você pode executar 'sudo ln -s $MAIN_FILE /usr/local/bin/harness' ou usar 'bun link'."
    fi
fi

# 5. Configuração Interativa Global (~/.harness/config.json)
echo -e "\n${BLUE}=== Configuração do Provedor de LLM ===${NC}"
read -p "Deseja configurar seu Provedor, Modelo e API Key agora para uso global? (S/n): " CONFIGURE_NOW
CONFIGURE_NOW=${CONFIGURE_NOW:-S}

if [[ "$CONFIGURE_NOW" =~ ^[SsYy]$ ]]; then
    read -p "Provedor [gemini / anthropic / openai] (padrão: gemini): " PROVIDER
    PROVIDER=${PROVIDER:-gemini}

    if [ "$PROVIDER" = "anthropic" ] || [ "$PROVIDER" = "claude" ]; then
        DEFAULT_MODEL="claude-3-5-sonnet-20241022"
    elif [ "$PROVIDER" = "openai" ] || [ "$PROVIDER" = "gpt" ]; then
        DEFAULT_MODEL="gpt-4o"
    else
        DEFAULT_MODEL="gemini-3.5-flash-lite"
    fi

    read -p "Modelo padrão (padrão: $DEFAULT_MODEL): " MODEL
    MODEL=${MODEL:-$DEFAULT_MODEL}

    read -p "API Key do provedor $PROVIDER: " API_KEY

    if [ -n "$API_KEY" ]; then
        bun run "$MAIN_FILE" config --provider "$PROVIDER" --model "$MODEL" --api-key "$API_KEY"
        echo -e "${GREEN}✓ Configuração salva com sucesso!${NC}"
    else
        echo -e "${RED}API Key vazia. Você poderá configurar depois com 'harness config --provider ... --model ... --api-key ...'${NC}"
    fi
fi

echo -e "\n${GREEN}=== Instalação concluída com sucesso! ===${NC}"
echo -e "Agora você pode abrir um novo terminal em qualquer lugar e digitar: ${BLUE}harness${NC}"
