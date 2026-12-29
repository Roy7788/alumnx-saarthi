'use client'

import { useState } from 'react'
import { formatCost, formatNumber, RATING_EMOJI, RATING_LABELS } from '@/lib/format'
import { RATINGS, type Rating } from '@/lib/types'

const FORMATS = { number: formatNumber, cost: formatCost }
type Format = keyof typeof FORMATS

/** Horizontal bars for one measure. */
export function BarList({ items, format = 'number' }: { items: { label: string; value: number }[]; format?: Format }) {
  const max = Math.max(...items.map((i) => i.value), 0)
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[9.5rem_1fr_4rem] items-center gap-2 text-sm">
          <span>{item.label}</span>
          <span className="h-4 rounded-r bg-chart" style={{ width: max ? `${(item.value / max) * 100}%` : 0 }} />
          <span className="text-right tabular-nums">{FORMATS[format](item.value)}</span>
        </li>
      ))}
    </ul>
  )
}

const RATING_COLORS: Record<Rating, string> = { happy: 'bg-good', neutral: 'bg-mid', not_happy: 'bg-bad' }

/** One bar split into happy, neutral and not happy, with the numbers written out below. */
export function RatingBar({ title, note, counts }: { title: string; note: string; counts: Record<Rating, number> }) {
  const total = RATINGS.reduce((sum, r) => sum + counts[r], 0)
  return (
    <div>
      <p className="text-sm"><span className="font-semibold">{title}</span> <span className="text-neutral-600">{note}</span></p>
      <div className="mt-1.5 flex h-3 gap-0.5" aria-hidden>
        {total ? (
          RATINGS.filter((r) => counts[r]).map((r) => <span key={r} title={`${RATING_LABELS[r]}: ${counts[r]}`} className={`rounded-sm ${RATING_COLORS[r]}`} style={{ flexGrow: counts[r] }} />)
        ) : (
          <span className="flex-1 rounded-sm bg-neutral-200" />
        )}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 text-sm">
        {RATINGS.map((r) => (
          <li key={r} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${RATING_COLORS[r]}`} aria-hidden />
            {RATING_EMOJI[r]} {RATING_LABELS[r]} <span className="tabular-nums text-neutral-600">{counts[r]}{total ? ` (${Math.round((counts[r] / total) * 100)}%)` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Daily columns. Hover or focus a column for its value; every value is also in the table. */
export function DailyColumns({ data, format, label }: { data: { day: string; value: number }[]; format: Format; label: string }) {
  const [active, setActive] = useState<number | null>(null)
  if (!data.length) return <p className="py-8 text-center text-sm text-neutral-600">No activity in this period.</p>
  const max = Math.max(...data.map((d) => d.value)) || 1
  const show = FORMATS[format]
  const shown = active ?? data.length - 1
  return (
    <div>
      <p className="text-sm" aria-live="polite">
        <span className="font-semibold">{show(data[shown].value)}</span> <span className="text-neutral-600">on {shortDay(data[shown].day)}</span>
      </p>
      <div className="mt-2 flex h-32 items-end gap-0.5 border-b border-neutral-300" onMouseLeave={() => setActive(null)}>
        {data.map((d, i) => (
          <button
            key={d.day}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            aria-label={`${shortDay(d.day)}: ${show(d.value)} ${label}`}
            className="flex h-full min-w-0 flex-1 items-end justify-center"
          >
            <span className={`w-full max-w-6 rounded-t bg-chart ${active !== null && active !== i ? 'opacity-50' : ''}`} style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 2 : 0 }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-neutral-600"><span>{shortDay(data[0].day)}</span>{data.length > 1 && <span>{shortDay(data.at(-1)!.day)}</span>}</div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-neutral-600">View as table</summary>
        <table className="mt-1 tabular-nums"><tbody>{data.map((d) => <tr key={d.day}><td className="pr-6">{shortDay(d.day)}</td><td className="text-right">{show(d.value)}</td></tr>)}</tbody></table>
      </details>
    </div>
  )
}
