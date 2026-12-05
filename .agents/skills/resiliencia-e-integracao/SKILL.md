---
name: resiliencia-e-integracao
description: Padrões de integração e resiliência para adaptadores de LLM e subprocessos em Bun + TypeScript: mapeamento isolado (ACL), timeouts, retry com backoff exponencial + full jitter, classificação de erros (429/5xx/contexto/auth) e cancelamento com AbortSignal/SIGTERM. Use ao implementar ou alterar adaptadores de provedores de LLM ou execução de comandos locais.
---

# Resiliência e Integração (Coding Harness)

Use este guia ao implementar adaptadores de provedores de LLM (`src/llm/*`) ou execução de subprocessos locais (`src/tools/*`).

## 1. Adaptadores de LLM Isolados

- Implemente sempre a interface agnóstica `LlmProvider` (`src/runtime/contracts.ts`).
- Mantenha a tradução de mensagens, ferramentas e erros encapsulada no *mapper* do provedor (ex.: `geminiMapper.ts`); tipos do SDK nunca vazam para `src/core/` ou `src/runtime/`.
- Preserve metadados opacos por família de modelo em `Message.providerMetadata` (ex.: `thoughtSignature`) quando necessário para *multi-turn tool calling*, descartando-os se o usuário trocar de família/provedor.

## 2. Timeouts, Retry e Classificação de Erros

- **Timeout explícito obrigatório** em toda chamada HTTP/LLM e em todo subprocesso (`Bun.spawn`).
- **Backoff exponencial com full jitter:** `delay = random(0, min(cap, base * 2^attempt))`.
- **Classificação de erros na borda do provedor:**
  - **Transitórios** (`500`, `502`, `503`, `504`, erro de rede, `429` de *rate limit*): **retry com backoff** respeitando `AbortSignal`.
  - **Estouro de contexto** (`400` token/context limit): converta para `ContextLengthExceededError` para permitir *fallback* reativo de compactação no runtime.
  - **Permanentes** (`400` genérico, `401`, `402`, `403`, schema inválido): **falha imediata**, sem retry, extraindo mensagem legível.

## 3. Cancelamento Gracioso (`AbortSignal` / `SIGTERM`)

- Propague `AbortSignal` do entrypoint (`Ctrl+C`) até o stream do LLM e os subprocessos ativos (`proc.kill("SIGTERM")`).
- Sempre limpe `setTimeout` e *listeners* de `abort` em blocos `finally`, salvando a sessão antes de devolver o controle.
