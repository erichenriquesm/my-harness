---
name: testes-integracao-e-contrato
description: Padrões para testes de integração e E2E em Bun + TypeScript para o Coding Harness: servidor HTTP fake em porta 0 (Bun.serve) para adaptadores de LLM e diretórios temporários isolados para FS, Git, storage e CLI. Use ao escrever testes fora da camada unitária.
---

# Testes de Integração e E2E (Coding Harness)

Use este guia ao testar adaptadores externos (`src/llm/`, `src/tools/`, `src/storage/`, `src/cli/`) com `bun test`.

## 1. Fake HTTP em Processo para Adaptadores de LLM (`Bun.serve`)

Quando testar um `LlmProvider` real, suba um servidor HTTP fake em processo na porta `0` (`Bun.serve({ port: 0, ... })`) para que o SDK real execute parsing, headers, streaming SSE, timeout e retry:

- Encerre o servidor em `afterEach` (`server.stop(true)`).
- Cubra obrigatoriamente:
  1. Streaming SSE válido com texto, *tool calls* e `usageMetadata`.
  2. Falha transitória (`503`) seguida de sucesso (valida retry/backoff).
  3. `429` persistente (valida `LlmQuotaExceededError` após tentativas).
  4. `401`/`403`/`402` (valida falha imediata sem retry).

## 2. Isolamento em Diretórios Temporários (`fs.mkdtemp`)

Para testes de ferramentas (`readFile`, `editFile`, `applyPatch`, `gitTool`), persistência (`JsonSessionStore`, `JsonlAuditLogger`) e CLI E2E:

- Crie diretórios temporários únicos (`fs.mkdtemp(path.join(os.tmpdir(), "..."))`) e remova-os em `afterEach`.
- Nos testes de CLI E2E, aponte `HARNESS_HOME` e `cwd` para diretórios temporários distintos e use `NO_COLOR=1` para asserções determinísticas.
- Não use `sleep` fixo para aguardar efeitos; aguarde a conclusão explícita das promessas/processos.
