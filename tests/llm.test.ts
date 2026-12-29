import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { completeJson, streamText } from '@/lib/llm/client'
import { estimateCost } from '@/lib/llm/pricing'
import type { StageUsage } from '@/lib/types'

const sse = (...events: object[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n')
const word = (content: string) => ({ choices: [{ delta: { content } }] })
const messages = [{ role: 'user' as const, content: 'hi' }]

describe('AI client', () => {
  let usage: StageUsage[]
  const meter = (u: StageUsage) => usage.push(u)

  beforeEach(() => {
    usage = []
    vi.stubEnv('GEMINI_API_KEY', 'g')
    vi.stubEnv('GROQ_API_KEY', 'q')
    vi.stubGlobal('fetch', vi.fn())
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const read = async () => {
    let text = ''
    for await (const t of streamText({ stage: 'answer', tier: 'smart', messages, meter })) text += t
    return text
  }

  it('moves to Groq when Gemini is busy', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('busy', { status: 429 })).mockResolvedValueOnce(sse(word('Hel'), word('lo'), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }))
    expect(await read()).toBe('Hello')
    expect(usage).toMatchObject([{ model: 'openai/gpt-oss-120b', inputTokens: 10, outputTokens: 2, estimated: false }])
  })

  it('counts Gemini thinking tokens as output', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse(word('Hi'), { usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 50 } }))
    await read()
    expect(usage[0].outputTokens).toBe(40)
  })

  it('never restarts a reply that has already begun, and still records its cost', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse(word('Partial'), { error: { message: 'over capacity' } }))
    await expect(read()).rejects.toThrow(/dropped/)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(usage).toMatchObject([{ estimated: true }])
  })

  it('tries the next model when the JSON is wrong, and charges for both', async () => {
    const reply = (content: string) => Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } })
    vi.mocked(fetch).mockResolvedValueOnce(reply('nope')).mockResolvedValueOnce(reply('```json\n{"a":1}\n```'))
    expect(await completeJson({ stage: 'understand', tier: 'fast', messages, schema: z.object({ a: z.number() }), meter })).toEqual({ a: 1 })
    expect(usage).toHaveLength(2)
  })

  it('uses the price for the date', () => {
    expect(estimateCost('gemini-3.8-flash', 1e6, 0, new Date('2026-12-30'))).toBe(0.75)
    expect(estimateCost('gemini-3.8-flash', 1e6, 0, new Date('2027-01-02'))).toBe(1.5)
  })
})
