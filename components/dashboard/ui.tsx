import { RATING_EMOJI, RATING_LABELS } from '@/lib/format'
import type { RatingSource } from '@/lib/db/analytics'
import type { Rating } from '@/lib/types'

export function Card({ title, note, children, className = '' }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-neutral-200 bg-white p-4 ${className}`}>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-sm text-neutral-600">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export function RatingLabel({ rating, source }: { rating: Rating | null; source: RatingSource | null }) {
  if (!rating) return <span className="text-neutral-600">Not known</span>
  return <span className="whitespace-nowrap">{RATING_EMOJI[rating]} {RATING_LABELS[rating]} <SourceTag source={source} /></span>
}

/** Solid tag for what a person told us, dashed tag for what the AI inferred. */
export function SourceTag({ source }: { source: RatingSource | null }) {
  if (!source) return null
  return source === 'human' ? (
    <span className="ml-1 rounded border border-neutral-800 bg-neutral-800 px-1.5 py-0.5 text-xs text-white">Human provided</span>
  ) : (
    <span className="ml-1 rounded border border-dashed border-neutral-500 px-1.5 py-0.5 text-xs text-neutral-700">AI evaluated</span>
  )
}
