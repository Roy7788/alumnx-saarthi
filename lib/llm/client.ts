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
  /** Gemini has its own request and reply format; Groq uses the OpenAI one. */
  native?: boolean
}

const GEMINI_URL = 'https://generativelanguage.googleapis.com'
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
// One low-cost Gemini model does every step. Groq is only the backup.
const MODELS = {
  gemini: { fast: 'gemini-3.1-flash-lite', smart: 'gemini-3.1-flash-lite' },
  groq: { fast: 'openai/gpt-oss-20b', smart: 'openai/gpt-oss-120b' },
} as const
const TIMEOUT_MS = 25_000

export class LlmError extends Error { }

/** Models to try, in order. A busy or failing one is skipped for the next. */
function targets(tier: Tier): Target[] {
  const other: Tier = tier === 'fast' ? 'smart' : 'fast'
  const list: Target[] = []
  const gemini = process.env.GEMINI_API_KEY?.trim()
  const groq = process.env.GROQ_API_KEY?.trim()
  const geminiUrl = (process.env.GEMINI_BASE_URL?.trim() || GEMINI_URL).replace(/\/+$/, '')
  const groqUrl = process.env.GROQ_BASE_URL?.trim() || GROQ_URL
  if (gemini) list.push({ url: geminiUrl, key: gemini, model: MODELS.gemini[tier], native: true })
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

/** Turns OpenAI-style options into a Gemini request. */
function geminiBody(body: Record<string, unknown>) {
  const messages = body.messages as LlmMessage[]
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  return {
    ...(system && { systemInstruction: { parts: [{ text: system }] } }),
    contents: messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig: {
      maxOutputTokens: body.max_tokens,
      thinkingConfig: { thinkingLevel: 'low' },
      ...(body.response_format ? { responseMimeType: 'application/json' } : {}),
    },
  }
}

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
  error?: { message?: string }
}

/** Reads a Gemini reply into the OpenAI shape the rest of this file uses. */
function fromGemini(data: GeminiReply, streaming: boolean) {
  const content = (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
  const u = data.usageMetadata
  return {
    error: data.error,
    choices: [streaming ? { delta: { content } } : { message: { content } }],
    usage: u && { prompt_tokens: u.promptTokenCount, completion_tokens: u.candidatesTokenCount, total_tokens: u.totalTokenCount },
  }
}

async function post(target: Target, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const method = body.stream ? 'streamGenerateContent?alt=sse' : 'generateContent'
  const url = target.native ? `${target.url}/v1beta/models/${target.model}:${method}` : target.url
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(target.native ? { 'x-goog-api-key': target.key } : { Authorization: `Bearer ${target.key}` }),
    },
    body: JSON.stringify(target.native ? geminiBody(body) : { model: target.model, reasoning_effort: 'low', ...body }),
    signal,
  })
  // Some proxies offer only the non-streaming call. The whole reply then arrives at once.
  if (res.status === 404 && target.native && body.stream) return post(target, { ...body, stream: false }, signal)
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
      const raw = await res.json()
      const data = target.native ? fromGemini(raw, false) : raw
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
      if (res.headers.get('content-type')?.includes('application/json')) {
        const data = fromGemini(await res.json(), false)
        usage = data.usage
        reply = data.choices[0].message?.content ?? ''
        if (reply) yield reply
        if (reply.trim()) return
        throw new LlmError('The model sent an empty reply')
      }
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
          const json = JSON.parse(data)
          const event = target.native ? fromGemini(json, true) : json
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