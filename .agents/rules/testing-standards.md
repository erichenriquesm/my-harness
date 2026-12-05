# Padrões de Testes (Bun + TypeScript · KISS)

Regras sempre ativas para testes neste projeto **Bun + TypeScript**. Regra central: **cada comportamento é testado no nível mais simples e baixo onde ele existe.**

## 1. Estrutura e Pirâmide

- **Maioria unidade (~70%), depois integração (~20%) e poucos E2E/contrato (~10%).**
- `test/unit/`: espelha `src/` (`src/runtime/runAgentTurn.ts` → `test/unit/runtime/runAgentTurn.spec.ts`).
- `test/integration/`: testa adaptadores reais (FS, shell, Git, persistência em disco, adapter Gemini contra servidor HTTP fake).
- `test/e2e/`: fluxos completos da CLI em diretórios temporários.
- `test/fakes/`: fakes em memória para as interfaces de fronteira (`LlmProvider`, `SessionStore`, `ApprovalPrompter`, `Clock`).

## 2. Regras de Execução e Escrita (`bun test`)

- **Runner:** `bun test` (e `bun test --coverage` quando aplicável).
- **Given / When / Then:** descreva comportamento nos blocos de teste.
- **Unidade sem I/O:** use fakes das interfaces de fronteira; evite mocks complexos de bibliotecas de terceiros.
- **Repetibilidade total:**
  - Injete `Clock` / `IdGenerator` (ou use fake timers) onde houver tempo ou IDs não determinísticos.
  - Em integração, use diretórios temporários isolados e limpe ao final.
  - **Sem `sleep` fixo** em unidade e integração; aguarde promessas/sinais explícitos (*polling* com timeout só em E2E).
- **Teste instável é bug:** nunca aumente timeout para mascarar instabilidade.
- **Cobertura:** meta **≥ 90% em `src/core/` e `src/runtime/`**.
