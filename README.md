# my-harness

Harness experimental de agentes para terminal, escrito em Bun e TypeScript. O projeto implementa o próprio ciclo de execução para explorar como um agente combina chamadas ao modelo, ferramentas locais, aprovação humana e continuidade entre sessões. A interface oferece TUI em tela cheia, REPL e execução one-shot com streaming.

## Demonstração

Dois subagentes investigam em paralelo por que o teste de saudação falha. O coordenador reúne os achados, pede aprovação para corrigir a API, mostra o diff e pede aprovação para rodar `bun test`. A gravação usa um repositório de exemplo e respostas de modelo simuladas localmente.

![Demonstração da TUI com investigação paralela por subagentes, aprovação da correção, diff e teste passando](docs/media/harness-demo.gif)

<details>
<summary>Ver capturas do terminal</summary>

| Aprovação da edição | Diff e teste concluído |
| --- | --- |
| [![A TUI aguarda aprovação para editar greet.ts](docs/media/harness-approval.png)](docs/media/harness-approval.png) | [![A TUI mostra o diff de greet.ts e o resultado do teste](docs/media/harness-result.png)](docs/media/harness-result.png) |

</details>

### Subagentes em paralelo

Dois subagentes analisam a API e seus testes em paralelo. A captura foi feita durante a execução de `orchestrateAgents`.

![TUI do my-harness com os subagentes api e testes trabalhando em paralelo](docs/media/harness-subagents.png)

## Como funciona o runtime

A CLI seleciona o provedor, resolve a raiz do repositório e cria ou retoma uma sessão. O runtime recebe as dependências por contratos, incluindo provedor de LLM, registro de ferramentas, armazenamento, auditoria e interface de terminal. [Ponto de entrada](src/main.ts) · [Contratos do runtime](src/runtime/contracts.ts)

```mermaid
flowchart TD
    CLI["TUI, REPL ou one-shot"] --> R["Runtime prepara o contexto"]
    R --> M["Provedor transmite resposta e chamadas de ferramentas"]
    M --> D{"Há chamadas de ferramentas?"}
    D -->|Sim| P["Aplica política e solicita aprovação quando exigida"]
    P --> T["Registra o resultado da chamada, incluindo recusas"]
    T --> R
    D -->|Não| S["Finaliza a resposta e salva a sessão"]
```

- **Ciclo do agente.** O runtime executa as chamadas de ferramenta do turno em sequência e devolve seus resultados ao modelo. O ciclo tem limite de iterações e recebe um sinal de cancelamento da interface. Os subagentes têm histórico próprio, lista de ferramentas permitidas e configuração de modelo. A orquestração paralela tem limite de três execuções simultâneas. [Ciclo de execução](src/runtime/runAgentTurn.ts) · [Subagentes](src/runtime/subagentOrchestrator.ts)
- **Contexto.** Quando a última entrada medida atinge 80% da janela configurada, o runtime tenta resumir o histórico antigo com o modelo, preservando as mensagens de sistema e as mais recentes. Também tenta compactar e repetir a chamada se o provedor indicar excesso de contexto. A compactação requer histórico suficiente e pode perder detalhes da conversa anterior. [Compactação](src/runtime/compactContext.ts)
- **Sessões e provedores.** As sessões ficam em arquivos JSON organizados por repositório. Gemini, Anthropic e OpenAI adaptam suas APIs ao contrato de streaming do runtime. O suporte a opções como nível de raciocínio depende do modelo e do adaptador. [Armazenamento](src/storage/jsonSessionStore.ts) · [Registro de provedores](src/llm/providerRegistry.ts)

## Instalação Rápida (CLI Global)

A instalação de `harness` como comando global é feita pelo script correspondente ao sistema operacional.

- **Linux / macOS:**
  ```bash
  ./install.sh
  ```
- **Windows (PowerShell):**
  ```powershell
  Set-ExecutionPolicy Bypass -Scope Process -Force
  ./install.ps1
  ```

Durante a instalação, o script solicita o **provedor**, o **modelo padrão** e a **chave de API** e salva as configurações em `~/.harness/config.json` (com permissão `0600`), permitindo rodar `harness` em qualquer diretório sem precisar exportar variáveis de ambiente a cada terminal.

Para alterar essas configurações depois via CLI:
```bash
# Modo interativo
harness config

# Ou diretamente por flags
harness config --provider gemini --model gemini-3.5-flash-lite --api-key "sua_chave"
```

Após a instalação, o comando `harness` fica disponível em qualquer diretório.
```bash
harness
```
*(ou `harness "sua instrução"`, `harness -c`, `harness --permission-mode autonomous`, etc.)*

---

## Como Compilar o Binário Standalone (Distribuição sem expor código-fonte)

O Harness pode ser distribuído como um binário único, sem incluir o código-fonte em TypeScript.

1. A compilação requer o **Bun** instalado.
2. Comando para compilar o binário standalone.
   ```bash
   bun build ./src/main.ts --compile --outfile dist/harness
   ```
3. A compilação gera o executável autocontido em `dist/harness`. Para disponibilizá-lo globalmente, é possível copiá-lo para um diretório como `/usr/local/bin`.
   ```bash
   sudo cp dist/harness /usr/local/bin/harness
   ```

---

## Pré-requisitos e Configuração de Providers

1. **Bun** (`>= 1.3`) e **Git** instalados.
2. Instalação das dependências.
   ```bash
   bun install
   ```
3. O provider e a chave de API podem ser definidos no `.env`, seguindo o modelo do [.env.example](./.env.example), ou diretamente em variáveis de ambiente.

| Provider (`HARNESS_PROVIDER` / `--provider`) | Variável da API Key | Exemplo de `HARNESS_MODEL` |
|---|---|---|
| `gemini` *(padrão)* | `GEMINI_API_KEY` ([Google AI Studio](https://aistudio.google.com/apikey)) | `gemini-3.5-flash-lite` |
| `anthropic` *(ou `claude`)* | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| `openai` *(ou `gpt`)* | `OPENAI_API_KEY` | `gpt-4.1` |

O nível de raciocínio aceito varia por modelo. No adaptador OpenAI, o GPT-4.1 e o GPT-4o recebem pedidos sem o parâmetro de raciocínio. O GPT-5.6 Sol, o GPT-6 Sol e o GPT-6 Luna usam `reasoning_effort: "none"` quando o pedido inclui ferramentas. Modelos que exigem a Responses API para chamar ferramentas, como o GPT-6.2 Sol, ficam fora do fluxo com ferramentas do adaptador Chat Completions. [Compatibilidade da OpenAI](https://developers.openai.com/api/docs/guides/reasoning)

No Anthropic, modelos com pensamento adaptativo recebem `thinking: { type: "adaptive" }` nos modos de raciocínio, com `output_config.effort` quando o nível é explícito. No Gemini, a família 2.5 usa orçamento de tokens e modelos mais recentes usam níveis. O modo `off` usa o menor nível aceito nas famílias em que o raciocínio não pode ser desligado. [Thinking no Claude](https://platform.claude.com/docs/en/build-with-claude/thinking-troubleshooting) · [Thinking no Gemini](https://aistudio.google.com/docs/thinking)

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

> **Prioridade e Segurança:** variáveis de ambiente (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) têm prioridade sobre `~/.harness/config.json`. O log de auditoria aplica redação aos resumos. Mensagens e resultados de ferramentas salvos na sessão podem conter dados do workspace.

As preferências globais podem ser definidas em `~/.harness/config.json` ou pelo comando `harness config`.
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
| `Ctrl+C` | Interrompe o turno em execução, limpa um rascunho ou encerra quando a entrada já está vazia |
| `Ctrl+D` | Sai quando a entrada está vazia |

> `Shift+Enter` depende do terminal reportar a tecla de forma distinguível (protocolos CSI-u / `modifyOtherKeys`, suportados por Kitty, Ghostty, WezTerm, iTerm2 configurado etc.). Em terminais que enviam `Shift+Enter` igual a `Enter` (ex.: Terminal.app), as alternativas são `Alt/Option+Enter` e `\` + `Enter`.

A roda do mouse e o trackpad rolam o transcript em terminais com suporte a eventos de mouse. Para selecionar e copiar texto, use o modificador de seleção do terminal. No Terminal do macOS, segure `Fn` ao arrastar.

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

> Durante uma geração ou comando longo, `Ctrl+C` interrompe o turno atual sem corromper a sessão salva. Na TUI, `Ctrl+C` também limpa a linha de entrada quando há texto digitado.

---

## O que o agente consegue fazer

### Ferramentas disponíveis
- **Exploração e busca:** `readFile` (com intervalo de linhas), `listDirectory`, `searchText` (regex/texto), `findFiles` (`glob`), respeitando `.gitignore`.
- **Edição com diff colorido:** `writeFile`, `editFile` (substituição exata), `applyPatch` (*unified diff*), exibindo o diff colorido no terminal (respeita `NO_COLOR=1`).
- **Terminal e validações:** `runCommand` (executa testes, lint, build e scripts no diretório do repositório com timeout e truncamento > 16 KB).
- **Git:** `gitTool` (`status`, `diff`, `log`, `branch`, `add`, `commit` e operações remotas/destrutivas protegidas).
- **Planejamento:** `updatePlan` para quebrar tarefas complexas em etapas (`pending`, `in_progress`, `completed`, `failed`).
- **Subagentes e Orquestração:** `defineAgent` (cria especialistas sob demanda com `allowedTools` e modelo/reasoning próprios), `invokeAgent` e `orchestrateAgents` (execução sequencial ou paralela limitada a 3 simultâneos). No REPL, os comandos `/agents`, `/agent` e `/back` permitem alternar entre o coordenador e os subagentes.

### Segurança, Permissões e Auditoria
- **Modos de permissão (`--permission-mode` / `/mode`):**
  - **`ask` *(padrão)*:** leitura e busca são livres no workspace; edições de arquivo e comandos de shell pedem confirmação humana (`[y]es / [a]lways this session / [N]o`), sempre exibindo uma nota lembrando como trocar o nível via `/mode`.
  - **`auto-edit`:** edições dentro do repositório rodam automaticamente; comandos de shell e ações sensíveis pedem confirmação.
  - **`autonomous`:** leitura, edições locais e comandos locais seguros rodam automaticamente; apenas ações destrutivas/remotas pedem confirmação.
- **Confirmação em todos os modos.** As operações reconhecidas pela política como sensíveis, incluindo `git push`, exigem confirmação. As ferramentas de arquivo também passam por verificação de caminho. Sem interação, o runtime recusa chamadas que dependem de aprovação. A política é uma camada de controle da aplicação. Comandos autorizados executam com as permissões do processo local. [Política de permissões](src/core/permissionPolicy.ts)
- **Abertura de arquivos.** `readFile` e `writeFile` validam o caminho dentro do workspace. No Linux e no macOS, também abrem os arquivos por descritores de diretório. No Windows, a validação depende de o caminho permanecer estável entre a checagem e a abertura.
- **Sessões e auditoria.** Os arquivos locais ficam em `~/.harness/sessions/` e `~/.harness/logs/`. A redação de segredos é aplicada ao resumo dos eventos de auditoria. [Auditoria](src/storage/jsonlAuditLogger.ts)

## Testes

```bash
bun test
bun test --coverage
bun run typecheck
```

A suíte inclui testes unitários do runtime, compactação e permissões, testes de integração dos adaptadores e testes ponta a ponta da CLI. [Testes](test/)
