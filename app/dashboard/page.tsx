import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BarList, DailyColumns, RatingBar } from '@/components/dashboard/charts'
import { Card, RatingLabel } from '@/components/dashboard/ui'
import { getDashboard } from '@/lib/db/analytics'
import { formatCost, formatDay, formatNumber, STAGE_LABELS } from '@/lib/format'
import { isAdmin } from '@/lib/session'
import { RATINGS } from '@/lib/types'

export const metadata: Metadata = { title: 'Agent analytics · Saarthi' }

const PERIODS = [
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: 'all', label: 'All time' },
]

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!(await isAdmin())) redirect('/dashboard/login')
  const { days } = await searchParams
  const period = PERIODS.find((p) => p.key === days) ?? PERIODS[0]
  const data = await getDashboard(period.key === 'all' ? null : Number(period.key))

  const human = RATINGS.reduce((n, r) => n + data.ratings.human[r], 0)
  const ai = RATINGS.reduce((n, r) => n + data.ratings.ai[r], 0)
  const happy = data.ratings.human.happy + data.ratings.ai.happy
  const tiles = [
    { label: 'Conversations', value: formatNumber(data.totals.conversations) },
    { label: 'Queries', value: formatNumber(data.totals.queries) },
    { label: 'Tokens', value: formatNumber(data.totals.tokens) },
    { label: 'Estimated cost', value: formatCost(data.totals.cost) },
    { label: 'Happy replies', value: human + ai ? `${Math.round((happy / (human + ai)) * 100)}%` : 'No data' },
  ]

  return (
    <div className="min-h-dvh bg-neutral-50">
      <header className="bg-wa-header text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4">
          <h1 className="text-lg font-semibold">Agent analytics</h1>
          <Link href="/" className="text-sm underline-offset-2 hover:underline">Back to chat</Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        <nav className="flex flex-wrap gap-2" aria-label="Period">
          {PERIODS.map((p) => (
            <Link key={p.key} href={`/dashboard?days=${p.key}`} aria-current={p === period ? 'page' : undefined} className={`rounded-full border px-3 py-1.5 text-sm ${p === period ? 'border-wa-header bg-wa-header text-white' : 'border-neutral-300 bg-white hover:bg-neutral-100'}`}>
              {p.label}
            </Link>
          ))}
        </nav>

        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-xl border border-neutral-200 bg-white p-4">
              <dt className="text-sm text-neutral-600">{t.label}</dt>
              <dd className="mt-1 text-2xl font-semibold">{t.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="What people ask about" note="Number of queries by topic"><BarList items={data.categories} /></Card>
          <Card title="How people feel" note="Each reply counts once. A person's own rating replaces the AI's estimate.">
            <div className="space-y-5">
              <RatingBar title="Human provided" note={`${human} ${human === 1 ? 'reply' : 'replies'} rated by users`} counts={data.ratings.human} />
              <RatingBar title="AI evaluated" note={`${ai} ${ai === 1 ? 'reply' : 'replies'} estimated from the conversation`} counts={data.ratings.ai} />
            </div>
          </Card>
          <Card title="Tokens per day"><DailyColumns data={data.days.map((d) => ({ day: d.day, value: d.tokens }))} format="number" label="tokens" /></Card>
          <Card title="Estimated cost per day"><DailyColumns data={data.days.map((d) => ({ day: d.day, value: d.cost }))} format="cost" label="estimated cost" /></Card>
          <Card title="Cost by step" note="Where the money goes, in USD at paid-tier prices">
            {data.stages.length ? <BarList format="cost" items={data.stages.map((s) => ({ label: STAGE_LABELS[s.stage] ?? s.stage, value: s.cost }))} /> : <p className="text-sm text-neutral-600">No AI calls in this period.</p>}
          </Card>
          <Card title="Knowledge Base gaps" note="Questions Saarthi could not answer. Adding these to the document fixes them.">
            {data.unanswered.length ? (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto text-sm">
                {data.unanswered.slice(0, 20).map((q) => <li key={q.id}><Link href={`/dashboard/${q.conversationId}`} className="wrap-anywhere text-wa-link hover:underline">{q.question.slice(0, 160)}</Link></li>)}
              </ul>
            ) : <p className="text-sm text-neutral-600">None in this period.</p>}
          </Card>
        </div>

        <Card title="Conversations" note={data.conversations.length > 50 ? 'The 50 most recent' : undefined}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:py-2 [&_td]:pr-4 [&_th]:pr-4 [&_th]:pb-2 [&_th]:font-normal">
              <thead className="text-left text-neutral-600"><tr><th>First question</th><th>Queries</th><th>Sentiment and source</th><th>Tokens in / out</th><th>Est. cost</th><th>Last active</th></tr></thead>
              <tbody>
                {data.conversations.slice(0, 50).map((c) => (
                  <tr key={c.id} className="border-t border-neutral-200">
                    <td className="min-w-48"><Link href={`/dashboard/${c.id}`} className="wrap-anywhere text-wa-link hover:underline">{c.title}</Link></td>
                    <td className="tabular-nums">{c.queries}</td>
                    <td><RatingLabel rating={c.rating} source={c.source} /></td>
                    <td className="whitespace-nowrap tabular-nums">{c.inputTokens.toLocaleString('en-US')} / {c.outputTokens.toLocaleString('en-US')}</td>
                    <td className="tabular-nums">{formatCost(c.cost)}</td>
                    <td className="whitespace-nowrap">{formatDay(c.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.conversations.length && <p className="py-4 text-center text-sm text-neutral-600">No conversations in this period.</p>}
          </div>
        </Card>
      </main>
    </div>
  )
}
