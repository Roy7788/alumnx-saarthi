import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { completeJson, streamText } from '@/lib/llm/client'
import type { StageUsage } from '@/lib/types'

const sse = (...events: object[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n')
const word = (content: string) => ({ choices: [{ delta: { content } }] })
const gemini = (text: string, input = 10, output = 2, total = 12) => ({
  candidates: [{ content: { parts: [{ text }] } }],
  usageMetadata: { promptTokenCount: input, candidatesTokenCount: output, totalTokenCount: total },
})
const messages = [{ role: 'user' as const, content: 'hi' }]

describe('AI client', () => {
  let usage: StageUsage[]
  const meter = (u: StageUsage) => usage.push(u)

  beforeEach(() => {
    usage = []
    vi.stubEnv('GEMINI_API_KEY', 'g')
    vi.stubEnv('GROQ_API_KEY', 'q')
    vi.stubGlobal('fetch', vi.fn())
    vi.spyOn(console, 'warn').mockImplementation(() => { })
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
    vi.mocked(fetch).mockResolvedValueOnce(sse(gemini('Hi', 10, 2, 50)))
    await read()
    expect(usage[0].outputTokens).toBe(40)
  })

  it('never restarts a reply that has already begun, and still records its cost', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(sse({ candidates: gemini('Partial').candidates }, { error: { message: 'over capacity' } }))
    await expect(read()).rejects.toThrow(/dropped/)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(usage).toMatchObject([{ estimated: true }])
  })

  it('tries the next model when the JSON is wrong, and charges for both', async () => {
    const reply = (content: string) => Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } })
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(gemini('nope', 5, 5, 10))).mockResolvedValueOnce(reply('```json\n{"a":1}\n```'))
    expect(await completeJson({ stage: 'understand', tier: 'fast', messages, schema: z.object({ a: z.number() }), meter })).toEqual({ a: 1 })
    expect(usage).toHaveLength(2)
  })

  it('uses Gemini 3.1 Flash-Lite for every step, at its own price', async () => {
    const reply = Response.json(gemini('{"a":1}', 1e6, 1e6, 2e6))
    vi.mocked(fetch).mockResolvedValueOnce(reply).mockResolvedValueOnce(sse(gemini('Hi', 1e6, 1e6, 2e6)))
    await completeJson({ stage: 'understand', tier: 'fast', messages, schema: z.object({ a: z.number() }), meter })
    await read()
    expect(usage).toMatchObject([{ model: 'gemini-3.1-flash-lite', costUsd: 1.75 }, { model: 'gemini-3.1-flash-lite', costUsd: 1.75 }])
  })

  it('calls the Gemini format on the configured base URL', async () => {
    vi.stubEnv('GEMINI_BASE_URL', 'https://proxy.example/')
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(Response.json(gemini('Hi')))
    expect(await read()).toBe('Hi')
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual([
      'https://proxy.example/v1beta/models/gemini-3.1-flash-lite:streamGenerateContent?alt=sse',
      'https://proxy.example/v1beta/models/gemini-3.1-flash-lite:generateContent',
    ])
  })
})