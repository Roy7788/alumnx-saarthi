export const CATEGORIES = [
  'Programs & Courses',
  'Admissions & Cohorts',
  'Job Opportunities',
  'Career Guidance',
  'About Alumnx',
  'Talent Hunt',
  'Other',
] as const
export type Category = (typeof CATEGORIES)[number]

export const RATINGS = ['happy', 'neutral', 'not_happy'] as const
export type Rating = (typeof RATINGS)[number]

export type Stage = 'understand' | 'answer' | 'read_resume' | 'rank_jobs'

export interface StageUsage {
  stage: Stage
  model: string
  inputTokens: number
  outputTokens: number
  costUsd: number
  /** True when the provider sent no usage numbers and we counted characters instead. */
  estimated: boolean
  ms: number
}

export interface Source {
  id: number
  section: string
}

export interface Job {
  title: string
  company: string
  location: string
  url: string
  description: string
  skills: string[]
}

export interface RankedJob extends Job {
  /** How well the job fits the resume, 0-100. Missing when no resume was used. */
  score?: number
  reason?: string
  gap?: string
}

export interface ResumeProfile {
  headline: string
  yearsExperience: number
  skills: string[]
  targetRoles: string[]
  qualifications: string[]
  experience: string[]
  location: string
}

export interface MessageData {
  file?: { name: string; size: number }
  sources?: Source[]
  jobs?: RankedJob[]
  profile?: ResumeProfile
  /** The Knowledge Base did not contain the answer. */
  unanswered?: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  data: MessageData
  createdAt: string
  rating: Rating | null
  usage: StageUsage[]
}

export interface ConversationSummary {
  id: string
  title: string
  updatedAt: string
  preview: string
}

/** One line of the streamed reply from /api/chat and /api/resume. */
export type ChatEvent =
  | { type: 'start'; conversation: ConversationSummary; userMessage: ChatMessage }
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; message: string }
