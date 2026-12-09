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
- **Leitura top-down:** escreva a função de coordenação primeiro, descrevendo o fluxo em alto nível. Organize as funções auxiliares abaixo dela, em ordem de chamada e com nível de detalhe progressivamente menor. Cada função deve representar uma etapa coesa e curta desse fluxo.
- **Parâmetros, DTOs e tipos de domínio:** mantenha o menor número de parâmetros possível. Agrupe parâmetros relacionados em um DTO de entrada `readonly`, especialmente quando forem três ou mais ou representarem uma mesma operação/fronteira. Prefira tipos de domínio a strings/números primitivos quando eles carregarem significado, validação ou invariantes (por exemplo, IDs, caminhos, modos e nomes de provedor). Não crie DTOs de um campo nem wrappers de primitivos só para reduzir a contagem de parâmetros; o tipo deve tornar o contrato mais claro.
- **Pasta nasce com o primeiro arquivo:** não crie pastas vazias ou `.gitkeep` dentro de `src/`.

## 3. Clean Code e Estilo

- **Idioma:** código e comentários em **inglês**; documentação, PRDs, TechSpecs e tasks em **português**.
- **Guard clauses, sem `else`:** retorne cedo; mantenha aninhamento raso (idealmente um nível, limite normal de dois). Variações por tipo viram mapa ou polimorfismo, nunca cadeia de `if/else`.
- **Aninhamento:** prefira no máximo um nível de blocos de controle dentro de um método. Três níveis ou mais são um sinal claro para extrair uma etapa coesa ou simplificar com guard clauses.
- **Tamanho de função:** busque funções com até 20 linhas executáveis. Acima disso, avalie extrair etapas com nomes claros; ultrapassar 20 linhas deve ser raro e justificado pela coesão, sem criar wrappers ou fragmentos artificiais.
- **Imutabilidade por padrão:** use `readonly` em tipos de dados, entradas e saídas.
- **Sem abreviações obscuras:** `quantity` (não `qty`), `accountId` (não `accId`).
- **Comentários:** só em último caso para explicar o **porquê** (trade-off, limitação de API/SDK), nunca *o quê* o código faz. Proibido código comentado.
- **Sem abstração especulativa:** duas ocorrências são toleráveis; na terceira, extraia.
- **Erros tipados:** use classes de erro específicas para falhas conhecidas do domínio/runtime, nunca strings soltas sem contexto.
- **Tamanho e legibilidade:** arquivos TypeScript em `src/` e `test/` têm no máximo **300 linhas**. Ao se aproximar do limite, extraia responsabilidades coesas em módulos próprios. O limite não justifica dividir funções, tipos ou fluxos de forma artificial: cada arquivo deve continuar fácil de localizar, ler e entender.
- **Tipos por domínio:** mantenha declarações `interface` e `type` fora dos módulos de implementação. Organize-as em módulos dentro de uma pasta `types/` do domínio responsável e importe-as nos módulos que as usam. Agrupe tipos coesos; não crie um arquivo por tipo nem um arquivo global de tipos sem coesão. Contratos podem viver em módulos próprios de `contracts/`.
- **Constantes descritivas:** valores literais usados como protocolo, controle ou sinalizador (por exemplo, sequências ANSI, marcadores de stream e códigos de erro) devem ser constantes com nomes que expliquem seu papel. Não transforme mensagens comuns de apresentação em constantes sem necessidade.
- **Responsabilidade única:** cada módulo deve ter um motivo claro para mudar. Separe preparação, execução, persistência, apresentação e integração quando forem responsabilidades independentes, mantendo a coordenação do fluxo principal explícita e curta.
- **Uma responsabilidade por método:** cada método deve executar uma tarefa coesa. Muitas regras condicionais ou loops aninhados indicam responsabilidades misturadas e pedem extração ou simplificação.
- **Fluxo de leitura:** nomes de funções e tipos devem deixar claro o propósito de cada etapa sem exigir que a pessoa leitora percorra muitos arquivos. Extraia uma etapa quando isso melhorar a narrativa e a coesão; evite fragmentar uma sequência simples apenas para encurtar uma função.
- **Loops e parsing de streams:** evite laços de leitura com `while (true)` que concentrem leitura, buffering, divisão em linhas, parsing e emissão de eventos no mesmo bloco. Prefira encerrar a iteração com guard clauses e extrair etapas coesas, como obter as próximas linhas, interpretar uma linha e finalizar um evento. Mantenha poucos níveis de indentação e blocos curtos; quando um loop exigir rolagem para entender o fluxo completo, divida-o em funções nomeadas sem esconder a sequência principal.

## 4. Convenções de Nomes

- `camelCase`: variáveis, funções, métodos, propriedades, arquivos (`runAgentTurn.ts`, `loadConfig.ts`) e campos JSON.
- `PascalCase`: classes, tipos e interfaces (`LlmProvider`, `Session`).
- `UPPER_SNAKE`: constantes de código, códigos de erro (`PERMISSION_DENIED`) e variáveis de ambiente (`GEMINI_API_KEY`).
- `kebab-case`: diretórios de tasks/docs.
