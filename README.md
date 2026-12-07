# my-harness

Coding Harness local para terminal em **Bun + TypeScript**, inspirado em ferramentas como Claude Code, OpenAI Codex e Gemini CLI. Possui **Agent Runtime próprio** (sem frameworks externos de agentes), **TUI em tela cheia** (com fallback para REPL clássico), interface one-shot com streaming, ferramentas locais completas, controle de permissões e arquitetura desacoplada de provedor de LLM.

---

## Instalação Rápida (CLI Global)

Para instalar o Harness como um comando global no seu terminal (`harness`), utilize um dos scripts de instalação:

- **Linux / macOS:**
  ```bash
  ./install.sh
  ```
- **Windows (PowerShell):**
  ```powershell
  Set-ExecutionPolicy Bypass -Scope Process -Force
  ./install.ps1
  ```

Durante a instalação, o script pergunta seu **provedor**, **modelo padrão** e **API Key** e salva em `~/.harness/config.json` (com permissão `0600`), permitindo rodar `harness` em qualquer diretório sem precisar exportar variáveis de ambiente a cada terminal.

Para alterar essas configurações depois via CLI:
```bash
# Modo interativo
harness config

# Ou diretamente por flags
harness config --provider gemini --model gemini-3.5-flash-lite --api-key "sua_chave"
```

Após a instalação, você poderá rodar o harness de qualquer lugar do terminal apenas digitando:
```bash
harness
```
*(ou `harness "sua instrução"`, `harness -c`, `harness --permission-mode autonomous`, etc.)*

---

## Como Compilar o Binário Standalone (Distribuição sem expor código-fonte)

Se você deseja distribuir o Harness como um binário único compilado (sem expor o código-fonte em TypeScript para o usuário final):

1. Certifique-se de ter o **Bun** instalado.
2. Compile o binário standalone:
   ```bash
   bun build ./src/main.ts --compile --outfile dist/harness
   ```
3. O binário executável autocontido será gerado em `dist/harness`. Você pode movê-lo para o diretório de binários globais do seu sistema (ex: `/usr/local/bin/harness`):
   ```bash
   sudo cp dist/harness /usr/local/bin/harness
   ```

---

## Pré-requisitos e Configuração de Providers

1. **Bun** (`>= 1.3`) e **Git** instalados.
2. Instale as dependências:
   ```bash
   bun install
   ```
3. Configure o provider e a chave de API no `.env` (baseado em [.env.example](file:///Users/ericmotta/projetos/my-harness/.env.example)) ou diretamente como variáveis de ambiente:

| Provider (`HARNESS_PROVIDER` / `--provider`) | Variável da API Key | Exemplo de `HARNESS_MODEL` |
|---|---|---|
| `gemini` *(padrão)* | `GEMINI_API_KEY` ([Google AI Studio](https://aistudio.google.com/apikey)) | `gemini-3.5-flash-lite` |
| `anthropic` *(ou `claude`)* | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| `openai` *(ou `gpt`)* | `OPENAI_API_KEY` | `gpt-4.1` |

Exemplo de `.env`:
```env
HARNESS_PROVIDER=gemini
GEMINI_API_KEY=sua_chave_do_ai_studio
HARNESS_MODEL=gemini-3.5-flash-lite
HARNESS_REASONING=auto
```

Ou trocando na linha de comando:
```bash
# Claude
HARNESS_PROVIDER=anthropic ANTHROPIC_API_KEY="sk-ant-..." HARNESS_MODEL="claude-sonnet-4-20250514" bun run start

# GPT
HARNESS_PROVIDER=openai OPENAI_API_KEY="sk-..." HARNESS_MODEL="gpt-4.1" bun run start
```

> **Prioridade e Segurança:** variáveis de ambiente (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) têm prioridade sobre `~/.harness/config.json`. As chaves nunca são gravadas em arquivos de sessão nem em logs de auditoria (onde são automaticamente redigidas).

Você também pode definir preferências globais diretamente em `~/.harness/config.json` (ou via `harness config`):
```json
{
  "provider": "gemini",
  "model": "gemini-3.5-flash-lite",
  "apiKey": "opcional_se_nao_usar_env_var",
  "reasoningEffort": "auto",
  "permissionMode": "ask",
  "contextWindowTokens": 1000000,
  "commandTimeoutMs": 30000,
  "maxIterations": 25
}
```

---

## Como usar

### Modos de execução

```bash
# Modo interativo — TUI em tela cheia (ou REPL clássico se não houver TTY)
bun run start

# Forçar o REPL clássico (sem tela cheia)
bun run start -- --no-tui
# Alternativa via variável de ambiente
HARNESS_TUI=0 bun run start

# Modo one-shot (executa uma instrução e encerra)
bun run start -- "explique a arquitetura deste repositório"

# Retomar a última sessão do repositório atual
bun run start -- --continue

# Retomar uma sessão específica pelo ID
bun run start -- --resume ses_...

# Sobrescrever modelo e nível de reasoning na inicialização
bun run start -- --model gemini-3.5-flash-lite --reasoning high

# Modo não interativo (bloqueia automaticamente comandos destrutivos/git push)
bun run start -- --non-interactive "rode os testes e corrija falhas"
```

### Flags disponíveis (`--help`)

| Flag | Descrição |
|---|---|
| `--continue`, `-c` | Retoma a sessão mais recente do repositório atual |
| `--resume <id>` | Retoma uma sessão específica pelo ID |
| `--provider <name>` | Seleciona o adapter de LLM (padrão: `gemini`) |
| `--model <id>` | Sobrescreve o modelo configurado |
| `--reasoning <level>` | Define o nível de raciocínio (`off \| low \| medium \| high \| auto`) |
| `--permission-mode <mode>` | Define o nível de permissão (`ask` [padrão] \| `auto-edit` \| `autonomous`) |
| `--non-interactive` | Recusa automaticamente operações sensíveis sem prompt |
| `--no-tui` | Desativa a TUI em tela cheia e usa o REPL clássico |
| `--help`, `-h` | Exibe a ajuda |

---

## TUI em tela cheia

Ao rodar `harness` em um terminal interativo (TTY), a interface padrão é uma **TUI em tela cheia** com:

- **Cabeçalho fixo:** sessão, modelo, reasoning, modo de permissão e branch.
- **Transcript rolável:** texto do assistente, *thoughts*, chamadas de ferramenta, diffs, plano e subagentes.
- **Entrada multi-linha:** cursor, histórico, edição, sugestões de slash commands (`/`) e colagem de arquivos grandes sem envio acidental.
- **Rodapé de status:** spinner da fase atual e uso da janela de contexto.
- **Aprovações na própria TUI:** `y` permite uma vez, `a` permite na sessão, `n` nega.

| Tecla | Ação |
|---|---|
| `Enter` | Envia o prompt |
| `Shift+Enter`, `Alt/Option+Enter` ou `\` + `Enter` | Insere nova linha |
| `Tab` | Completa o slash command |
| `/` | Mostra/atualiza as sugestões de comandos |
| `↑` / `↓` | Histórico de prompts |
| `PgUp` / `PgDn` | Rola o transcript — ou o rascunho, quando ele é maior que a área de entrada |
| Mouse wheel | Rola o transcript — ou o rascunho, quando ele é maior que a área de entrada |
| `Ctrl+C` | Limpa a entrada ou interrompe o turno em execução |
| `Ctrl+D` | Sai quando a entrada está vazia |

> `Shift+Enter` depende do terminal reportar a tecla de forma distinguível (protocolos CSI-u / `modifyOtherKeys`, suportados por Kitty, Ghostty, WezTerm, iTerm2 configurado etc.). Em terminais que enviam `Shift+Enter` igual a `Enter` (ex.: Terminal.app), use `Alt/Option+Enter` ou `\` + `Enter`.

Ao encerrar, a TUI restaura o terminal e imprime o transcript no scrollback normal. Se o terminal não for um TTY, ou com `--no-tui` / `HARNESS_TUI=0`, o REPL clássico é usado automaticamente. O modo one-shot (com prompt na linha de comando) continua usando a saída linear.

---

## Comandos dentro do REPL (Slash Commands)

| Comando | O que faz |
|---|---|
| `/model` | Abre o **menu interativo (select)** para escolher o modelo em tempo de execução ou digitar um ID customizado |
| `/model <id>` | Troca diretamente para o modelo informado sem perder o histórico da sessão |
| `/reasoning` | Abre o **menu interativo (select)** para escolher o nível (`off`, `low`, `medium`, `high`, `auto`) |
| `/reasoning <nível>` | Altera diretamente o nível de *reasoning* para os próximos turnos |
| `/mode [nível]` | Altera o nível de permissão (`ask`, `auto-edit`, `autonomous`; abre *select* se omitido) |
| `/plan` | Exibe o plano de tarefas atual criado pelo agente |
| `/agents` | Lista e alterna entre o coordenador (`main`) e subagentes da sessão (*select* interativo) |
| `/agent <id\|nome\|main>` | Entra diretamente no contexto de um subagente ou volta ao coordenador (`main`) |
| `/back` | Atalho para retornar o foco ao coordenador principal (`main`) |
| `/status` | Mostra sessão ativa, repositório, modelo, reasoning e uso de tokens (% da janela) |
| `/sessions` | Lista as sessões salvas para o repositório atual |
| `/resume [session id]` | Retoma uma sessão salva dentro do REPL (abre *select* interativo se omitido) |
| `/clear` | Limpa as mensagens da conversa na sessão atual |
| `/help` | Lista todos os comandos disponíveis |
| `/exit` | Encerra o REPL |

> Durante uma geração ou comando longo, pressione `Ctrl+C` para interromper o turno atual sem corromper a sessão salva. Na TUI, `Ctrl+C` também limpa a linha de entrada quando há texto digitado.

---

## O que o agente consegue fazer

### Ferramentas disponíveis
- **Exploração e busca:** `readFile` (com intervalo de linhas), `listDirectory`, `searchText` (regex/texto), `findFiles` (`glob`), respeitando `.gitignore`.
- **Edição com diff colorido:** `writeFile`, `editFile` (substituição exata), `applyPatch` (*unified diff*), exibindo o diff colorido no terminal (respeita `NO_COLOR=1`).
- **Terminal e validações:** `runCommand` (executa testes, lint, build e scripts no diretório do repositório com timeout e truncamento > 16 KB).
- **Git:** `gitTool` (`status`, `diff`, `log`, `branch`, `add`, `commit` e operações remotas/destrutivas protegidas).
- **Planejamento:** `updatePlan` para quebrar tarefas complexas em etapas (`pending`, `in_progress`, `completed`, `failed`).
- **Subagentes e Orquestração:** `defineAgent` (cria especialistas sob demanda com `allowedTools` e modelo/reasoning próprios), `invokeAgent` e `orchestrateAgents` (execução sequencial ou paralela limitada a 3 simultâneos). Use `/agents`, `/agent` e `/back` para transitar entre o coordenador e qualquer subagente no REPL.

### Segurança, Permissões e Auditoria
- **Modos de permissão (`--permission-mode` / `/mode`):**
  - **`ask` *(padrão)*:** leitura e busca são livres no workspace; edições de arquivo e comandos de shell pedem confirmação humana (`[y]es / [a]lways this session / [N]o`), sempre exibindo uma nota lembrando como trocar o nível via `/mode`.
  - **`auto-edit`:** edições dentro do repositório rodam automaticamente; comandos de shell e ações sensíveis pedem confirmação.
  - **`autonomous`:** leitura, edições locais e comandos locais seguros rodam automaticamente; apenas ações destrutivas/remotas pedem confirmação.
- **Confirmação obrigatória em todos os modos:** comandos destrutivos (`rm -rf`, `git reset --hard`, `git clean -f`, subshells suspeitas, comandos encadeados com `&&`/`;`), `git push` e acessos fora do repositório exigem aprovação explícita (e são bloqueados em `--non-interactive`).
- **Sessões e logs globais:** salvos em `~/.harness/sessions/` e `~/.harness/logs/` indexados por repositório, com redação automática de chaves de API e tokens.

### Arquitetura e Testes
- **Provedores plugáveis:** `src/llm/providerRegistry.ts` permite registrar novos adapters (`LlmProvider`) além do Gemini (`src/llm/gemini/`).
- **Rodar verificações:**
  ```bash
  bun test
  bun test --coverage
  bun run typecheck
  ```
