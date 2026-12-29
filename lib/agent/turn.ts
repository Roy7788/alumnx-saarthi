import { addFact, addMessage, addUsage, getMemory, getMessages, labelMessage, saveResume } from '../db/store'
import { JobsPortalError, searchJobs } from '../jobs/mcp'
import { rankJobs, sortByKeyword } from '../jobs/rank'
import { searchKb } from '../kb/search'
import { LlmError, type LlmMessage, type Meter } from '../llm/client'
import { extractResumeText, ResumeError } from '../resume/extract'
import { readProfile } from '../resume/profile'
import type { ChatEvent, ChatMessage, MessageData, RankedJob, ResumeProfile, StageUsage } from '../types'
import { citationFilter, readCitations, streamAnswer } from './answer'
import { understand } from './understand'

interface Turn {
  userId: string
  conversationId: string
  userMessage: ChatMessage
}

type Reply = { content: string; data?: MessageData }
type Steps = AsyncGenerator<ChatEvent, Reply>

const todayInIndia = () =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: 'Asia/Kolkata' }).format(new Date())

/** Runs one turn, then saves the reply and what it cost. Cost is saved even if the turn fails. */
async function* finish(turn: Turn, run: (meter: Meter) => Steps): AsyncGenerator<ChatEvent> {
  const usage: StageUsage[] = []
  let saved = false
  try {
    const reply = yield* run((u) => usage.push(u))
    await addUsage(turn.userMessage.id, usage)
    saved = true
    const message = await addMessage(turn.conversationId, 'assistant', reply.content, reply.data)
    yield { type: 'done', message: { ...message, usage } }
  } catch (err) {
    if (!saved) await addUsage(turn.userMessage.id, usage).catch(() => {})
    const known = err instanceof LlmError
    if (!known) console.error(JSON.stringify({ level: 'error', event: 'turn_failed', error: err instanceof Error ? err.message : String(err) }))
    yield { type: 'error', message: known ? err.message : 'Something went wrong on our side. Please try again.' }
  }
}

/** Finds and ranks jobs, and writes the message that goes above the job cards. */
async function* recommend(
  profile: ResumeProfile | null,
  keywords: string[],
  intro: string,
  meter: Meter
): Steps {
  yield { type: 'status', text: 'Searching Alumnx Jobs…' }
  try {
    const found = await searchJobs({ keywords: keywords.length ? keywords : (profile?.targetRoles.slice(0, 2) ?? []), profile })
    let jobs: RankedJob[] = []
    if (profile && found.length) {
      yield { type: 'status', text: `Comparing ${found.length} jobs with your resume…` }
      jobs = await rankJobs(found, profile, meter)
    }
    if (jobs.length) {
      const count = jobs.length === 1 ? 'This job fits' : `These ${jobs.length} jobs fit`
      return { content: `${intro}${count} your resume best, out of ${found.length} I checked on Alumnx Jobs:`, data: { jobs } }
    }
    if (keywords.length && found.length) {
      jobs = sortByKeyword(found, keywords)
      const note = profile
        ? 'None of them is a strong match for your resume, but here is what is open:'
        : 'Attach your resume (PDF or Word) and I can tell you which ones fit you best.'
      return { content: `${intro}I found these openings for *${keywords.join('* and *')}*. ${note}`, data: { jobs } }
    }
    return {
      content: `${intro}I could not find a good match on Alumnx Jobs right now, and I would rather not show you jobs that don't fit. New jobs are added often, so please check again, or tell me another role to search for.`,
    }
  } catch (err) {
    if (err instanceof JobsPortalError) return { content: `${intro}${err.message}` }
    throw err
  }
}

export function runChatTurn(turn: Turn): AsyncGenerator<ChatEvent> {
  return finish(turn, async function* (meter) {
    const text = turn.userMessage.content
    const [memory, messages] = await Promise.all([getMemory(turn.userId), getMessages(turn.conversationId)])
    const earlier = messages.filter((m) => m.id !== turn.userMessage.id)
    const history: LlmMessage[] = earlier.map(({ role, content }) => ({ role, content }))

    const u = await understand(text, history, meter)
    await labelMessage(turn.userMessage.id, { category: u.category, sentiment: u.sentiment, reason: u.sentiment_reason })
    if (u.user_fact) {
      await addFact(turn.userId, u.user_fact.slice(0, 200))
      memory.facts.push(u.user_fact)
    }

    if (u.intent === 'find_jobs' && (u.job_keywords.length || memory.resume)) {
      return yield* recommend(memory.resume, u.job_keywords, '', meter)
    }

    const sections = u.intent === 'small_talk' ? [] : searchKb(u.search_query)
    const jobs = earlier.findLast((m) => m.data.jobs?.length)?.data.jobs ?? []
    const filter = citationFilter()
    let raw = ''
    for await (const delta of streamAnswer({ text, history, sections, memory, jobs, today: todayInIndia(), language: u.language.slice(0, 60), meter })) {
      raw += delta
      const visible = filter.push(delta)
      if (visible) yield { type: 'delta', text: visible }
    }
    const { text: content, sources, unanswered } = readCitations(raw, sections)
    return { content, data: { sources, ...(unanswered && { unanswered }) } }
  })
}

export function runResumeTurn(turn: Turn, file: Uint8Array): AsyncGenerator<ChatEvent> {
  return finish(turn, async function* (meter) {
    await labelMessage(turn.userMessage.id, { category: 'Job Opportunities', sentiment: null, reason: null })
    yield { type: 'status', text: 'Reading your resume…' }

    let profile: ResumeProfile
    try {
      profile = await readProfile(await extractResumeText(file), todayInIndia(), meter)
    } catch (err) {
      if (err instanceof ResumeError) return { content: err.message }
      throw err
    }
    await saveResume(turn.userId, profile)

    const intro = `Thanks for sharing your resume!\n\n*Profile:* ${profile.headline}\n*Top skills:* ${profile.skills.slice(0, 8).join(', ')}\n\n`
    const reply = yield* recommend(profile, [], intro, meter)
    return { ...reply, data: { ...reply.data, profile } }
  })
}
