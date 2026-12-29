interface Price {
  input: number
  output: number
  /** Price applies from this date (UTC). */
  from?: string
}

// USD per 1 million tokens, checked on 29 Dec 2026:
// https://ai.google.dev/gemini-api/docs/pricing and https://console.groq.com/docs/models
const PRICES: Record<string, Price[]> = {
  'gemini-3.8-flash': [
    { input: 0.75, output: 3.75 },
    { input: 1.5, output: 7.5, from: '2027-01-01' },
  ],
  'gemini-3.5-flash-lite': [{ input: 0.3, output: 2.5 }],
  'openai/gpt-oss-120b': [{ input: 0.33, output: 0.71 }],
  'openai/gpt-oss-20b': [{ input: 0.17, output: 0.36 }],
}

/** Estimated cost at paid-tier prices, even when a free tier covers the call. */
export function estimateCost(model: string, inputTokens: number, outputTokens: number, at = new Date()): number {
  const price = PRICES[model]?.filter((p) => !p.from || new Date(p.from) <= at).at(-1)
  if (!price) return 0
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000
}

/** Rough count for when a provider reports no usage: about 4 characters per token. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4)
