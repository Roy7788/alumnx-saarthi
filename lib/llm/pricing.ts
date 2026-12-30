interface Price {
  input: number
  output: number
}

// USD per 1 million tokens, checked on 30 Dec 2026:
// https://ai.google.dev/gemini-api/docs/pricing and https://console.groq.com/docs/models
const PRICES: Record<string, Price> = {
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
  'openai/gpt-oss-120b': { input: 0.33, output: 0.71 },
  'openai/gpt-oss-20b': { input: 0.17, output: 0.36 },
}

/** Estimated cost at paid-tier prices, even when a free tier covers the call. */
export function estimateCost(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model]
  if (!price) return 0
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000
}

/** Rough count for when a provider reports no usage: about 4 characters per token. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4)
