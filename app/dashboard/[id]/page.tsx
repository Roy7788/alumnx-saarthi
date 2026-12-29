import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { UsageTable } from '@/components/chat/Bubble'
import { Card, RatingLabel } from '@/components/dashboard/ui'
import { getConversationQueries } from '@/lib/db/analytics'
import { getMessages } from '@/lib/db/store'
import { formatCost, formatDay, formatTime } from '@/lib/format'
import { isUuid } from '@/lib/http'
import { isAdmin } from '@/lib/session'

export const metadata: Metadata = { title: 'Conversation · Saarthi analytics' }

export default async function ConversationDetail({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) redirect('/dashboard/login')
  const { id } = await params
  if (!isUuid(id)) notFound()
  const [queries, messages] = await Promise.all([getConversationQueries(id), getMessages(id)])
  if (!queries.length) notFound()

  const tokensIn = queries.reduce((n, q) => n + q.inputTokens, 0)
  const tokensOut = queries.reduce((n, q) => n + q.outputTokens, 0)
  const cost = queries.reduce((n, q) => n + q.cost, 0)

  return (
    <div className="min-h-dvh bg-neutral-50">
      <header className="bg-wa-header text-white">
        <div className="mx-auto max-w-3xl px-4 py-4">
          <Link href="/dashboard" className="text-sm underline-offset-2 hover:underline">← Agent analytics</Link>
          <h1 className="mt-1 text-lg font-semibold wrap-anywhere">{queries[0].title}</h1>
          <p className="text-sm text-white/85">
            {queries.length} {queries.length === 1 ? 'query' : 'queries'} · {tokensIn.toLocaleString('en-US')} tokens in, {tokensOut.toLocaleString('en-US')} out · {formatCost(cost)}
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        {[...queries].reverse().map((q) => {
          const at = messages.findIndex((m) => m.id === q.id)
          const next = messages[at + 1]
          const reply = next?.role === 'assistant' ? next : null
          const usage = reply?.usage ?? messages[at]?.usage ?? []
          return (
            <Card key={q.id} title={q.question} note={`${formatDay(q.createdAt)}, ${formatTime(q.createdAt)} · ${q.category}`} className="wrap-anywhere">
              <p className="line-clamp-6 text-sm whitespace-pre-line">{reply ? reply.content.replace(/\*/g, '') : 'No reply was sent because of an error.'}</p>
              {reply?.data.jobs && <p className="mt-1 text-sm text-neutral-600">Jobs shown: {reply.data.jobs.map((j) => j.title).join(', ')}</p>}
              {q.unanswered && <p className="mt-2 text-sm font-medium">Not in the Knowledge Base</p>}
              <p className="mt-3 text-sm"><RatingLabel rating={q.rating} source={q.source} />{q.source === 'ai' && q.aiReason && <span className="ml-2 text-neutral-600">{q.aiReason}</span>}</p>
              {usage.length > 0 && <div className="mt-2 max-w-md"><UsageTable usage={usage} /></div>}
            </Card>
          )
        })}
      </main>
    </div>
  )
}
