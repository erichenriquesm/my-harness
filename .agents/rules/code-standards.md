# Padrões de Arquitetura e Código (Bun + TypeScript · KISS)

Regras sempre ativas para este projeto **Bun + TypeScript**. Princípio guia: **KISS (Keep It Simple, Stupid)** — código simples, modular, legível e sem cerimônia desnecessária.

## 1. Stack e Tooling Base

- **Runtime e CLI:** Bun (`bun run`, `bun test`, `bunx`).
- **TypeScript:** `strict: true` obrigatório. Proibido `any`; entradas externas entram como `unknown` e são validadas na borda.
- **Dependências explícitas:** passe dependências por parâmetro/construtor nos módulos que precisam delas, montando tudo no entrypoint (`src/main.ts`). Sem container de DI mágico.

## 2. Modularidade Simples (Sem Overengineering)

Separe **núcleo/runtime** de **integrações externas** (LLM, filesystem, shell, CLI, disco) sem camadas artificiais:

- **Núcleo (`core/` e `runtime/`):** regras, tipos de dados, *agent loop*, permissões e gerenciamento de contexto/sessão. Não importa SDK do LLM, CLI ou detalhes de disco.
- **Adaptadores (`llm/`, `tools/`, `storage/`, `cli/`):** implementam as interfaces de fronteira e conversam com o mundo externo.
- **Interfaces apenas onde há fronteira real:** crie interfaces só para o que precisa ser trocado ou testado isoladamente (ex.: `LlmProvider`, `SessionStore`, `ApprovalPrompter`, `ToolExecutor`, `Clock`). Não crie interface para classe com uma única implementação interna.
- **Funções puras e tipos simples antes de classes:** prefira funções puras e objetos `readonly` em vez de hierarquias de classes ou padrões DDD pesados, a menos que haja estado mutável complexo que realmente justifique uma classe.
- **Classes e chamadores:** mantenha cada classe e seus métodos no módulo coeso que implementa sua responsabilidade. Módulos chamadores devem importar, instanciar e coordenar essas classes, sem conter suas implementações. Separe classes com responsabilidades distintas em módulos próprios; use um barrel pequeno quando precisar preservar imports existentes. Mantenha métodos junto da classe que possui o estado e as invariantes.
- **Pasta nasce com o primeiro arquivo:** não crie pastas vazias ou `.gitkeep` dentro de `src/`.

## 3. Clean Code e Estilo

- **Idioma:** código e comentários em **inglês**; documentação, PRDs, TechSpecs e tasks em **português**.
- **Guard clauses, sem `else`:** retorne cedo; mantenha aninhamento raso (`max-depth <= 3`). Variações por tipo viram mapa ou polimorfismo, nunca cadeia de `if/else`.
- **Imutabilidade por padrão:** use `readonly` em tipos de dados, entradas e saídas.
- **Sem abreviações obscuras:** `quantity` (não `qty`), `accountId` (não `accId`).
- **Comentários:** só em último caso para explicar o **porquê** (trade-off, limitação de API/SDK), nunca *o quê* o código faz. Proibido código comentado.
- **Sem abstração especulativa:** duas ocorrências são toleráveis; na terceira, extraia.
- **Erros tipados:** use classes de erro específicas para falhas conhecidas do domínio/runtime, nunca strings soltas sem contexto.
- **Tamanho e legibilidade:** arquivos TypeScript em `src/` e `test/` têm no máximo **300 linhas**. Ao se aproximar do limite, extraia responsabilidades coesas em módulos próprios. O limite não justifica dividir funções, tipos ou fluxos de forma artificial: cada arquivo deve continuar fácil de localizar, ler e entender.
- **Tipos por domínio:** quando vários tipos de domínios diferentes crescerem juntos, organize-os em módulos dentro de uma pasta `types/` do domínio responsável e exponha um barrel pequeno para compatibilidade. Tipos usados por um único módulo podem permanecer junto dele; evite um arquivo global de tipos sem coesão.
- **Responsabilidade única:** cada módulo deve ter um motivo claro para mudar. Separe preparação, execução, persistência, apresentação e integração quando forem responsabilidades independentes, mantendo a coordenação do fluxo principal explícita e curta.

## 4. Convenções de Nomes

- `camelCase`: variáveis, funções, métodos, propriedades, arquivos (`runAgentTurn.ts`, `loadConfig.ts`) e campos JSON.
- `PascalCase`: classes, tipos e interfaces (`LlmProvider`, `Session`).
- `UPPER_SNAKE`: constantes de código, códigos de erro (`PERMISSION_DENIED`) e variáveis de ambiente (`GEMINI_API_KEY`).
- `kebab-case`: diretórios de tasks/docs.
