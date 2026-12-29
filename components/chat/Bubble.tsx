'use client'

import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { formatCost, formatNumber, formatSize, formatTime, RATING_EMOJI, RATING_LABELS, STAGE_LABELS, totalUsage } from '@/lib/format'
import { RATINGS, type ChatMessage, type RankedJob, type Rating, type StageUsage } from '@/lib/types'
import { BriefcaseIcon, FileIcon } from './icons'

function RichText({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        // WhatsApp uses *one star* for bold.
        em: ({ children }) => <strong className="font-semibold">{children}</strong>,
        strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
        p: ({ children }) => <p className="mb-2 whitespace-pre-line last:mb-0">{children}</p>,
        ul: ({ children }) => <ul className="mb-2 list-disc space-y-0.5 pl-5 last:mb-0">{children}</ul>,
        ol: ({ children }) => <ol className="mb-2 list-decimal space-y-0.5 pl-5 last:mb-0">{children}</ol>,
        table: ({ children }) => <div className="mb-2 overflow-x-auto"><table className="text-sm [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2">{children}</table></div>,
        a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-wa-link underline">{children}</a>,
        // A reply must not make the reader's browser load a remote image.
        img: () => null,
      }}
    >
      {children}
    </ReactMarkdown>
  )
}

function JobCards({ jobs }: { jobs: RankedJob[] }) {
  return (
    <ul className="mt-2 divide-y divide-black/10 rounded-lg border border-black/10 bg-white" data-testid="jobs">
      {jobs.map((job) => (
        <li key={job.url} className="p-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 text-wa-muted"><BriefcaseIcon /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{job.title}</p>
              <p className="text-sm text-wa-muted">{[job.company, job.location].filter(Boolean).join(' · ')}</p>
            </div>
            <a href={job.url} target="_blank" rel="noopener noreferrer" className="shrink-0 py-1 text-sm font-semibold text-wa-link hover:underline" aria-label={`View job: ${job.title}`}>
              View job ↗
            </a>
          </div>
          {job.score !== undefined && (
            <div className="mt-1.5 pl-8 text-sm">
              <p><span className="font-semibold">{job.score}% fit.</span> {job.reason}</p>
              {job.gap && <p className="text-wa-muted">Gap to close: {job.gap}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export function UsageTable({ usage }: { usage: StageUsage[] }) {
  const total = totalUsage(usage)
  return (
    <table className="mt-1 w-full text-xs tabular-nums [&_td]:py-0.5 [&_td:not(:first-child)]:pl-3 [&_td:not(:first-child)]:text-right [&_th]:font-normal [&_th:not(:first-child)]:pl-3 [&_th:not(:first-child)]:text-right">
      <thead className="text-left text-wa-muted"><tr><th>Step</th><th>Tokens in</th><th>Out</th><th>Est. cost</th></tr></thead>
      <tbody>
        {usage.map((u, i) => (
          <tr key={i} title={`${u.model}${u.estimated ? ' (tokens estimated)' : ''}`}>
            <td>{STAGE_LABELS[u.stage]}</td><td>{u.inputTokens.toLocaleString('en-US')}</td><td>{u.outputTokens.toLocaleString('en-US')}</td><td>{formatCost(u.costUsd)}</td>
          </tr>
        ))}
        <tr className="border-t border-black/10 font-semibold">
          <td>Total</td><td>{total.input.toLocaleString('en-US')}</td><td>{total.output.toLocaleString('en-US')}</td><td>{formatCost(total.cost)}</td>
        </tr>
      </tbody>
    </table>
  )
}

function Footer({ message, onRate }: { message: ChatMessage; onRate: (rating: Rating) => void }) {
  const [open, setOpen] = useState(false)
  const total = totalUsage(message.usage)
  const sources = message.data.sources ?? []
  return (
    <div className="mt-1.5 max-w-full pl-1 text-xs text-wa-muted">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div role="group" aria-label="Rate this reply" className="flex gap-1">
          {RATINGS.map((r) => (
            <button
              key={r}
              onClick={() => onRate(r)}
              aria-pressed={message.rating === r}
              aria-label={RATING_LABELS[r]}
              title={RATING_LABELS[r]}
              className={`h-8 min-w-8 rounded-full px-1.5 text-base transition ${message.rating === r ? 'bg-white shadow ring-2 ring-wa-green' : 'opacity-70 hover:bg-white/70 hover:opacity-100'}`}
            >
              {RATING_EMOJI[r]}
              {message.rating === r && <span className="ml-1 text-xs text-wa-ink">{RATING_LABELS[r]}</span>}
            </button>
          ))}
        </div>
        {(message.usage.length > 0 || sources.length > 0) && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="py-1 hover:underline">
            {message.usage.length > 0 ? `${formatNumber(total.input + total.output)} tokens · ${formatCost(total.cost)}` : 'Sources'} {open ? '▴' : '▾'}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-1 rounded-lg bg-white/85 p-2.5 text-wa-ink">
          {sources.length > 0 && (
            <div className="mb-2">
              <p className="text-wa-muted">From the Alumnx Knowledge Base</p>
              <ul>{sources.map((s) => <li key={s.id}>{s.section.split(' > ').slice(-2).join(' › ')}</li>)}</ul>
            </div>
          )}
          {message.usage.length > 0 && <UsageTable usage={message.usage} />}
        </div>
      )}
    </div>
  )
}

export function Bubble({ message, onRate }: { message: ChatMessage; onRate?: (rating: Rating) => void }) {
  const mine = message.role === 'user'
  return (
    <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`} data-role={message.role}>
      <div className={`max-w-[88%] rounded-lg px-3 py-2 text-[15px] leading-snug shadow-sm wrap-anywhere md:max-w-[70%] ${mine ? 'rounded-tr-none bg-wa-sent' : 'rounded-tl-none bg-white'}`}>
        {message.data.file ? (
          <div className="flex items-center gap-2.5 py-1">
            <span className="text-bad"><FileIcon /></span>
            <div><p className="font-medium">{message.data.file.name}</p><p className="text-xs text-wa-muted">{formatSize(message.data.file.size)}</p></div>
          </div>
        ) : mine ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <RichText>{message.content}</RichText>
        )}
        {message.data.jobs && <JobCards jobs={message.data.jobs} />}
        <p className="mt-0.5 text-right text-[11px] text-wa-muted">{formatTime(message.createdAt)}{mine && <span className="ml-1 text-wa-link" aria-hidden>✓✓</span>}</p>
      </div>
      {!mine && onRate && <Footer message={message} onRate={onRate} />}
    </div>
  )
}
