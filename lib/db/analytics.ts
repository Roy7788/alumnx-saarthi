import { CATEGORIES, RATINGS, type Rating } from '../types'
import { getDb } from './index'

export type RatingSource = 'human' | 'ai'

export interface Query {
  id: string
  conversationId: string
  title: string
  question: string
  category: string
  day: string
  createdAt: string
  unanswered: boolean
  rating: Rating | null
  source: RatingSource | null
  aiReason: string | null
  inputTokens: number
  outputTokens: number
  cost: number
}

export interface ConversationRow {
  id: string
  title: string
  queries: number
  rating: Rating | null
  source: RatingSource | null
  inputTokens: number
  outputTokens: number
  cost: number
  lastAt: string
}

// Newest first. Adding these up in code keeps every number on the page
// consistent; past this many queries, move the sums into SQL.
const MAX_QUERIES = 10_000

/** Every question in the period with its reply's rating. A person's own rating always beats the AI's guess. */
async function getQueries(days: number | null): Promise<Query[]> {
  const db = await getDb()
  const rows = await db.query<Record<string, never>>(
    `select m.id, m.conversation_id, c.title, m.content, m.category, m.created_at, m.ai_sentiment, m.ai_sentiment_reason,
            to_char(m.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day,
            reply.rating, coalesce(reply.unanswered, false) as unanswered,
            coalesce(u.input, 0)::int as input, coalesce(u.output, 0)::int as output, coalesce(u.cost, 0)::float8 as cost
     from messages m
     join conversations c on c.id = m.conversation_id
     left join lateral (
       select f.rating, (n.data->>'unanswered')::boolean as unanswered
       from (select * from messages x where x.conversation_id = m.conversation_id and x.seq > m.seq order by x.seq limit 1) n
       left join feedback f on f.message_id = n.id
       where n.role = 'assistant'
     ) reply on true
     left join lateral (
       select sum(input_tokens) as input, sum(output_tokens) as output, sum(cost_usd) as cost from usage where message_id = m.id
     ) u on true
     where m.role = 'user' and ($1::int is null or m.created_at >= now() - $1::int * interval '1 day')
     order by m.seq desc limit ${MAX_QUERIES}`,
    [days]
  )
  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    title: r.title,
    question: r.content,
    category: r.category ?? 'Other',
    day: r.day,
    createdAt: new Date(r.created_at).toISOString(),
    unanswered: r.unanswered,
    rating: r.rating ?? r.ai_sentiment ?? null,
    source: r.rating ? 'human' : r.ai_sentiment ? 'ai' : null,
    aiReason: r.ai_sentiment_reason,
    inputTokens: r.input,
    outputTokens: r.output,
    cost: r.cost,
  }))
}

const emptyRatings = () => Object.fromEntries(RATINGS.map((r) => [r, 0])) as Record<Rating, number>

export function summarize(queries: Query[]) {
  const ratings = { human: emptyRatings(), ai: emptyRatings() }
  const categories = new Map<string, number>(CATEGORIES.map((c) => [c, 0]))
  const days = new Map<string, { tokens: number; cost: number }>()
  const conversations = new Map<string, ConversationRow>()
  let tokens = 0
  let cost = 0

  for (const q of queries) {
    const used = q.inputTokens + q.outputTokens
    tokens += used
    cost += q.cost
    categories.set(q.category, (categories.get(q.category) ?? 0) + 1)
    if (q.rating && q.source) ratings[q.source][q.rating]++

    const day = days.get(q.day) ?? { tokens: 0, cost: 0 }
    days.set(q.day, { tokens: day.tokens + used, cost: day.cost + q.cost })

    // Queries arrive newest first, so the first rating seen is the latest one.
    const row = conversations.get(q.conversationId) ?? {
      id: q.conversationId, title: q.title, queries: 0, rating: null, source: null, inputTokens: 0, outputTokens: 0, cost: 0, lastAt: q.createdAt,
    }
    row.queries++
    row.inputTokens += q.inputTokens
    row.outputTokens += q.outputTokens
    row.cost += q.cost
    if (q.rating && (!row.rating || (row.source === 'ai' && q.source === 'human'))) {
      row.rating = q.rating
      row.source = q.source
    }
    conversations.set(q.conversationId, row)
  }

  return {
    totals: { conversations: conversations.size, queries: queries.length, tokens, cost },
    ratings,
    categories: [...categories].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    days: fillDays(days),
    conversations: [...conversations.values()],
    unanswered: queries.filter((q) => q.unanswered),
  }
}

/** Adds the days with no activity, so gaps show as gaps. */
function fillDays(days: Map<string, { tokens: number; cost: number }>) {
  const keys = [...days.keys()].sort()
  if (!keys.length) return []
  const result: { day: string; tokens: number; cost: number }[] = []
  for (let t = Date.parse(keys[0]); t <= Date.parse(keys.at(-1)!); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    result.push({ day, ...(days.get(day) ?? { tokens: 0, cost: 0 }) })
  }
  return result
}

export async function getDashboard(days: number | null) {
  const db = await getDb()
  const [queries, stages] = await Promise.all([
    getQueries(days),
    db.query<{ stage: string; tokens: number; cost: number }>(
      `select stage, sum(input_tokens + output_tokens)::float8 as tokens, sum(cost_usd)::float8 as cost from usage
       where message_id in (select id from messages where $1::int is null or created_at >= now() - $1::int * interval '1 day')
       group by stage order by cost desc`,
      [days]
    ),
  ])
  return { ...summarize(queries), stages }
}

export async function getConversationQueries(conversationId: string): Promise<Query[]> {
  return (await getQueries(null)).filter((q) => q.conversationId === conversationId)
}
