import { randomUUID } from 'node:crypto'
import type { ChatMessage, ConversationSummary, MessageData, Rating, ResumeProfile, StageUsage } from '../types'
import { getDb } from './index'

const MAX_FACTS = 10

export interface UserMemory {
  facts: string[]
  resume: ResumeProfile | null
}

const iso = (value: unknown) => new Date(value as string).toISOString()

export async function ensureUser(userId: string): Promise<void> {
  const db = await getDb()
  await db.query('insert into users (id) values ($1) on conflict do nothing', [userId])
}

export async function getMemory(userId: string): Promise<UserMemory> {
  const db = await getDb()
  const [row] = await db.query<UserMemory>('select facts, resume from users where id = $1', [userId])
  return row ?? { facts: [], resume: null }
}

export async function addFact(userId: string, fact: string): Promise<void> {
  const { facts } = await getMemory(userId)
  if (facts.some((f) => f.toLowerCase() === fact.toLowerCase())) return
  const db = await getDb()
  await db.query('update users set facts = $2::jsonb where id = $1', [userId, JSON.stringify([...facts, fact].slice(-MAX_FACTS))])
}

export async function saveResume(userId: string, profile: ResumeProfile): Promise<void> {
  const db = await getDb()
  await db.query('update users set resume = $2::jsonb where id = $1', [userId, JSON.stringify(profile)])
}

/** Deletes the user and, through the foreign keys, everything linked to them. */
export async function deleteUser(userId: string): Promise<void> {
  const db = await getDb()
  await db.query('delete from users where id = $1', [userId])
}

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  const db = await getDb()
  const rows = await db.query<{ id: string; title: string; updated_at: string; preview: string | null }>(
    `select c.id, c.title, c.updated_at,
            (select left(content, 200) from messages m where m.conversation_id = c.id order by seq desc limit 1) as preview
     from conversations c where user_id = $1 order by updated_at desc limit 100`,
    [userId]
  )
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: iso(r.updated_at), preview: r.preview ?? '' }))
}

export async function createConversation(userId: string, title: string): Promise<string> {
  const db = await getDb()
  const id = randomUUID()
  await db.query('insert into conversations (id, user_id, title) values ($1, $2, $3)', [id, userId, title])
  return id
}

export async function ownsConversation(userId: string, conversationId: string): Promise<boolean> {
  const db = await getDb()
  return (await db.query('select 1 from conversations where id = $1 and user_id = $2', [conversationId, userId])).length > 0
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
  const db = await getDb()
  await db.query('delete from conversations where id = $1 and user_id = $2', [conversationId, userId])
}

export async function addMessage(
  conversationId: string,
  role: ChatMessage['role'],
  content: string,
  data: MessageData = {}
): Promise<ChatMessage> {
  const db = await getDb()
  const id = randomUUID()
  const [row] = await db.query<{ created_at: string }>(
    'insert into messages (id, conversation_id, role, content, data) values ($1, $2, $3, $4, $5::jsonb) returning created_at',
    [id, conversationId, role, content, JSON.stringify(data)]
  )
  await db.query('update conversations set updated_at = now() where id = $1', [conversationId])
  return { id, role, content, data, createdAt: iso(row.created_at), rating: null, usage: [] }
}

export async function labelMessage(
  messageId: string,
  labels: { category: string; sentiment: Rating | null; reason: string | null }
): Promise<void> {
  const db = await getDb()
  await db.query('update messages set category = $2, ai_sentiment = $3, ai_sentiment_reason = $4 where id = $1', [
    messageId,
    labels.category,
    labels.sentiment,
    labels.reason,
  ])
}

export async function addUsage(messageId: string, usage: StageUsage[]): Promise<void> {
  const db = await getDb()
  for (const u of usage) {
    await db.query(
      `insert into usage (message_id, stage, model, input_tokens, output_tokens, cost_usd, estimated, ms)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [messageId, u.stage, u.model, u.inputTokens, u.outputTokens, u.costUsd, u.estimated, u.ms]
    )
  }
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const db = await getDb()
  const rows = await db.query<{
    id: string
    role: ChatMessage['role']
    content: string
    data: MessageData
    created_at: string
    rating: Rating | null
    usage: StageUsage[] | null
  }>(
    `select m.id, m.role, m.content, m.data, m.created_at, f.rating,
            (select json_agg(json_build_object('stage', u.stage, 'model', u.model, 'inputTokens', u.input_tokens,
                    'outputTokens', u.output_tokens, 'costUsd', u.cost_usd, 'estimated', u.estimated, 'ms', u.ms) order by u.id)
             from usage u where u.message_id = m.id) as usage
     from messages m left join feedback f on f.message_id = m.id
     where m.conversation_id = $1 order by m.seq`,
    [conversationId]
  )
  const messages = rows.map((r) => ({
    id: r.id,
    role: r.role,
    content: r.content,
    data: r.data,
    createdAt: iso(r.created_at),
    rating: r.rating,
    usage: r.usage ?? [],
  }))
  // Usage is stored on the question; show it on the reply it produced.
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === 'assistant' && messages[i - 1].role === 'user') {
      messages[i].usage = messages[i - 1].usage
      messages[i - 1].usage = []
    }
  }
  return messages
}

/** Saves a rating for a reply, but only if the reply belongs to this user. */
export async function rateMessage(userId: string, messageId: string, rating: Rating): Promise<boolean> {
  const db = await getDb()
  const rows = await db.query(
    `insert into feedback (message_id, rating)
     select m.id, $3 from messages m join conversations c on c.id = m.conversation_id
     where m.id = $1 and c.user_id = $2 and m.role = 'assistant'
     on conflict (message_id) do update set rating = excluded.rating, created_at = now()
     returning message_id`,
    [messageId, userId, rating]
  )
  return rows.length > 0
}

/** Counts a hit and says whether it is still within the limit. Works across server instances. */
export async function withinLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const db = await getDb()
  const [row] = await db.query<{ count: number }>(
    `insert into rate_limits (key, count, expires_at) values ($1, 1, now() + $2 * interval '1 second')
     on conflict (key) do update set
       count = case when rate_limits.expires_at < now() then 1 else rate_limits.count + 1 end,
       expires_at = case when rate_limits.expires_at < now() then excluded.expires_at else rate_limits.expires_at end
     returning count`,
    [key, windowSeconds]
  )
  if (Math.random() < 0.01) await db.query('delete from rate_limits where expires_at < now()')
  return row.count <= limit
}
