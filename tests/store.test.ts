import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getConversationQueries, getDashboard } from '@/lib/db/analytics'
import * as store from '@/lib/db/store'
import type { StageUsage } from '@/lib/types'

const usage = (costUsd: number): StageUsage => ({ stage: 'answer', model: 'm', inputTokens: 100, outputTokens: 20, costUsd, estimated: false, ms: 5 })

async function ask(conversationId: string, question: string, sentiment: 'happy' | 'neutral' | 'not_happy' | null, unanswered = false) {
  const q = await store.addMessage(conversationId, 'user', question)
  await store.labelMessage(q.id, { category: 'Programs & Courses', sentiment, reason: null })
  await store.addUsage(q.id, [usage(0.001)])
  return store.addMessage(conversationId, 'assistant', 'reply', unanswered ? { unanswered } : {})
}

describe('store and analytics', () => {
  it('keeps users apart, tracks cost, and lets a human rating beat the AI estimate', async () => {
    const [me, other] = [randomUUID(), randomUUID()]
    await store.ensureUser(me)
    await store.ensureUser(other)
    const chat = await store.createConversation(me, 'Fees')
    const first = await ask(chat, 'fees?', 'neutral')
    await ask(chat, 'refund?', 'not_happy', true)

    expect(await store.ownsConversation(other, chat)).toBe(false)
    expect(await store.rateMessage(other, first.id, 'happy')).toBe(false)
    expect(await store.rateMessage(me, first.id, 'neutral')).toBe(true)
    expect(await store.rateMessage(me, first.id, 'happy')).toBe(true)

    const messages = await store.getMessages(chat)
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(messages[1]).toMatchObject({ rating: 'happy', usage: [{ inputTokens: 100, costUsd: 0.001 }] })

    const data = await getDashboard(7)
    expect(data.totals).toMatchObject({ conversations: 1, queries: 2, tokens: 240 })
    expect(data.totals.cost).toBeCloseTo(0.002)
    expect(data.ratings.human.happy).toBe(1)
    expect(data.ratings.ai).toEqual({ happy: 0, neutral: 0, not_happy: 1 })
    expect(data.conversations[0]).toMatchObject({ rating: 'happy', source: 'human', queries: 2 })
    expect(data.unanswered.map((q) => q.question)).toEqual(['refund?'])
    expect(data.stages).toMatchObject([{ stage: 'answer', tokens: 240 }])
    expect(await getConversationQueries(chat)).toHaveLength(2)

    await store.deleteUser(me)
    expect((await getDashboard(null)).totals.queries).toBe(0)
  })

  it('remembers facts once and the resume across chats', async () => {
    const me = randomUUID()
    await store.ensureUser(me)
    await store.addFact(me, 'Lives in Pune')
    await store.addFact(me, 'lives in pune')
    expect((await store.getMemory(me)).facts).toEqual(['Lives in Pune'])
  })

  it('limits repeated requests', async () => {
    const hits = []
    for (let i = 0; i < 3; i++) hits.push(await store.withinLimit('k', 2, 60))
    expect(hits).toEqual([true, true, false])
  })
})
