const API_KEY_ENV = new Map<string, string>([
  ["gemini", "GEMINI_API_KEY"],
  ["anthropic", "ANTHROPIC_API_KEY"],
  ["claude", "ANTHROPIC_API_KEY"],
  ["openai", "OPENAI_API_KEY"],
  ["gpt", "OPENAI_API_KEY"],
]);

export function canonicalProvider(provider: string): string {
  if (provider === "claude") return "anthropic";
  if (provider === "gpt") return "openai";
  return provider;
}

export function apiKeyEnvironmentName(provider: string): string {
  return API_KEY_ENV.get(provider) ?? `${provider.toUpperCase()}_API_KEY`;
}

export function modelMatchesProvider(model: string, provider: string): boolean {
  if (/^(?:models\/)?gemini-/i.test(model)) return provider === "gemini";
  if (/^claude-/i.test(model)) return provider === "anthropic";
  if (/^(?:gpt-|o[134](?:-|$))/i.test(model)) return provider === "openai";
  return true;
}
