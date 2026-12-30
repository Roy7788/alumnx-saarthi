import type { z } from 'zod'
import type { Stage, StageUsage } from '../types'
import { estimateCost, estimateTokens } from './pricing'

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type Meter = (usage: StageUsage) => void

/** "fast" does the small structured jobs; "smart" writes what the user reads. */
type Tier = 'fast' | 'smart'

interface Target {
  url: string
  key: string
  model: string
}

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
// One low-cost Gemini model does every step. Groq is only the backup.
const MODELS = {
  gemini: { fast: 'gemini-3.1-flash-lite', smart: 'gemini-3.1-flash-lite' },
  groq: { fast: 'openai/gpt-oss-20b', smart: 'openai/gpt-oss-120b' },
} as const
const TIMEOUT_MS = 25_000

export class LlmError extends Error {}

/** Models to try, in order. A busy or failing one is skipped for the next. */
function targets(tier: Tier): Target[] {
  const other: Tier = tier === 'fast' ? 'smart' : 'fast'
  const list: Target[] = []
  const gemini = process.env.GEMINI_API_KEY?.trim()
  const groq = process.env.GROQ_API_KEY?.trim()
  const groqUrl = process.env.GROQ_BASE_URL?.trim() || GROQ_URL
  if (gemini) list.push({ url: GEMINI_URL, key: gemini, model: MODELS.gemini[tier] })
  if (groq) {
    list.push({ url: groqUrl, key: groq, model: MODELS.groq[tier] })
    list.push({ url: groqUrl, key: groq, model: MODELS.groq[other] })
  }
  if (!list.length) throw new LlmError('No AI key is set. Add GEMINI_API_KEY or GROQ_API_KEY.')
  return list
}

interface RawUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

function toUsage(stage: Stage, model: string, raw: RawUsage | undefined, prompt: string, reply: string, ms: number): StageUsage {
  const estimated = !raw?.prompt_tokens
  const inputTokens = raw?.prompt_tokens ?? estimateTokens(prompt)
  // Thinking tokens are billed as output, but Gemini only includes them in the total.
  const outputTokens = estimated
    ? estimateTokens(reply)
    : Math.max(raw?.completion_tokens ?? 0, (raw?.total_tokens ?? 0) - inputTokens)
  return { stage, model, inputTokens, outputTokens, costUsd: estimateCost(model, inputTokens, outputTokens), estimated, ms }
}

async function post(target: Target, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const res = await fetch(target.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${target.key}` },
    body: JSON.stringify({ model: target.model, reasoning_effort: 'low', ...body }),
    signal,
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    throw new LlmError(`${target.model} returned ${res.status}: ${detail}`)
  }
  return res
}

function logFailure(stage: Stage, model: string, err: unknown) {
  console.warn(JSON.stringify({ level: 'warn', event: 'llm_failed', stage, model, error: err instanceof Error ? err.message : String(err) }))
}

export function parseJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new LlmError('The model did not return JSON')
  return JSON.parse(text.slice(start, end + 1))
}

/** Asks for JSON and checks it against the schema, moving to the next model if it doesn't fit. */
export async function completeJson<T>(opts: {
  stage: Stage
  tier: Tier
  messages: LlmMessage[]
  schema: z.ZodType<T>
  meter: Meter
  maxTokens?: number
}): Promise<T> {
  const prompt = opts.messages.map((m) => m.content).join('\n')
  for (const target of targets(opts.tier)) {
    const startedAt = Date.now()
    try {
      const res = await post(
        target,
        { messages: opts.messages, response_format: { type: 'json_object' }, max_tokens: opts.maxTokens ?? 1500 },
        AbortSignal.timeout(TIMEOUT_MS)
      )
      const data = await res.json()
      const text: string = data.choices?.[0]?.message?.content ?? ''
      // Metered before parsing: a bad reply still costs money.
      opts.meter(toUsage(opts.stage, target.model, data.usage, prompt, text, Date.now() - startedAt))
      return opts.schema.parse(parseJson(text))
    } catch (err) {
      logFailure(opts.stage, target.model, err)
    }
  }
  throw new LlmError('The AI service is busy right now. Please try again in a minute.')
}

/** Streams a reply. Switches model only before the first word, so text is never repeated. */
export async function* streamText(opts: {
  stage: Stage
  tier: Tier
  messages: LlmMessage[]
  meter: Meter
  maxTokens?: number
}): AsyncGenerator<string> {
  const prompt = opts.messages.map((m) => m.content).join('\n')

  for (const target of targets(opts.tier)) {
    const startedAt = Date.now()
    const controller = new AbortController()
    let timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    let reply = ''
    let usage: RawUsage | undefined

    try {
      const res = await post(
        target,
        { messages: opts.messages, stream: true, stream_options: { include_usage: true }, max_tokens: opts.maxTokens ?? 1500 },
        controller.signal
      )
      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        // The limit is on silence, not on the whole reply.
        clearTimeout(timer)
        timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = done ? '' : (lines.pop() ?? '')

        for (const line of lines) {
          const data = line.trim().replace(/^data:\s*/, '')
          if (!line.trim().startsWith('data:') || data === '[DONE]') continue
          const event = JSON.parse(data)
          if (event.error) throw new LlmError(event.error.message ?? 'The model stopped early')
          usage = event.usage ?? event.x_groq?.usage ?? usage
          const delta: string | undefined = event.choices?.[0]?.delta?.content
          if (delta) {
            reply += delta
            yield delta
          }
        }
        if (done) break
      }
      if (reply.trim()) return
      throw new LlmError('The model sent an empty reply')
    } catch (err) {
      logFailure(opts.stage, target.model, err)
      if (reply) throw new LlmError('The connection to the AI service dropped. Please try again.')
    } finally {
      clearTimeout(timer)
      controller.abort()
      if (reply || usage) opts.meter(toUsage(opts.stage, target.model, usage, prompt, reply, Date.now() - startedAt))
    }
  }
  throw new LlmError('The AI service is busy right now. Please try again in a minute.')
}
