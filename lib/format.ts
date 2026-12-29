import type { StageUsage } from './types'

const IST = { timeZone: 'Asia/Kolkata' } as const

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' }).toUpperCase()

export const formatDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric' })

export const formatNumber = (n: number) => (n < 10_000 ? n.toLocaleString('en-US') : Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n))

/** Single replies cost fractions of a cent, so small amounts keep more digits. */
export const formatCost = (usd: number) => (usd === 0 ? '$0' : usd < 0.0001 ? '<$0.0001' : usd < 1 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`)

export const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export const STAGE_LABELS: Record<string, string> = {
  understand: 'Understand question',
  answer: 'Write answer',
  read_resume: 'Read resume',
  rank_jobs: 'Rank jobs',
}

export const RATING_LABELS = { happy: 'Happy', neutral: 'Neutral', not_happy: 'Not happy' } as const
export const RATING_EMOJI = { happy: '😊', neutral: '😐', not_happy: '🙁' } as const

export function totalUsage(usage: StageUsage[]) {
  return usage.reduce(
    (sum, u) => ({ input: sum.input + u.inputTokens, output: sum.output + u.outputTokens, cost: sum.cost + u.costUsd }),
    { input: 0, output: 0, cost: 0 }
  )
}
