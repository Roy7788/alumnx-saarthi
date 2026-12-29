import type { Job } from '../types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const FIELDS = {
  title: ['title', 'job_title', 'jobtitle', 'position', 'role', 'name'],
  company: ['company', 'company_name', 'companyname', 'organization', 'organisation', 'employer'],
  location: ['location', 'job_location', 'joblocation', 'locations', 'city', 'country'],
  url: ['url', 'link', 'job_link', 'joblink', 'job_url', 'joburl', 'portal_link', 'apply_url', 'applyurl', 'apply_link', 'href'],
  description: ['description', 'job_description', 'jobdescription', 'summary', 'about', 'details'],
  skills: ['skills', 'tags', 'required_skills', 'requiredskills', 'technologies'],
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(', ')
  if (isObj(value)) return toText(value.name ?? value.title ?? '')
  return ''
}

function pick(obj: Obj, names: string[]): unknown {
  const lower = new Map(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]))
  for (const name of names) {
    const value = lower.get(name)
    if (value !== undefined && value !== null && value !== '') return value
  }
}

/** Only real web links are ever shown, so a bad value can't become a script link. */
export function safeUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

function toJob(obj: Obj): Job | null {
  const title = toText(pick(obj, FIELDS.title))
  const url = safeUrl(toText(pick(obj, FIELDS.url)))
  if (!title || !url) return null
  const skills = pick(obj, FIELDS.skills)
  return {
    title: title.slice(0, 150),
    company: toText(pick(obj, FIELDS.company)).slice(0, 100),
    location: toText(pick(obj, FIELDS.location)).slice(0, 100),
    url,
    description: toText(pick(obj, FIELDS.description)).slice(0, 1500),
    skills: (Array.isArray(skills) ? skills.map(toText) : toText(skills).split(/[,;|]/)).map((s) => s.trim()).filter(Boolean).slice(0, 20),
  }
}

function collect(value: unknown, jobs: Job[], depth = 0): void {
  if (depth > 6) return
  if (Array.isArray(value)) value.forEach((v) => collect(v, jobs, depth + 1))
  else if (isObj(value)) {
    const job = toJob(value)
    if (job) jobs.push(job)
    else Object.values(value).forEach((v) => collect(v, jobs, depth + 1))
  }
}

// Fallback for plain-text results: one job per block, "Field: value" lines or a [title](link).
function parseText(text: string): Job[] {
  return text.split(/\n\s*\n|\n(?=\s*(?:\d+[.)]|#{1,4})\s)/).flatMap((block) => {
    const obj: Obj = {}
    const link = block.match(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/)
    for (const line of block.split('\n')) {
      const field = line.replace(/\*\*/g, '').match(/^[\s\-•]*([A-Za-z_ ]{2,20}):\s*(.+)$/)
      if (field) obj[field[1].trim().toLowerCase().replace(/\s+/g, '_')] = field[2].trim()
    }
    const first = block.trim().split('\n')[0].replace(/^[\s#\d.)\-•]+|\*\*/g, '').trim()
    obj.url = link?.[2] ?? pick(obj, FIELDS.url) ?? block.match(/https?:\/\/[^\s)>\]]+/)?.[0]
    if (!pick(obj, FIELDS.title)) obj.title = link && !/^(view|apply|link|open)/i.test(link[1]) ? link[1] : first
    const job = toJob(obj)
    return job ? [job] : []
  })
}

/** Turns whatever the portal returns (structured data, JSON text or plain text) into jobs. */
export function normalizeJobs(result: unknown): Job[] {
  if (!isObj(result)) return []
  const jobs: Job[] = []
  collect(result.structuredContent, jobs)
  if (!jobs.length && Array.isArray(result.content)) {
    for (const part of result.content) {
      if (!isObj(part) || typeof part.text !== 'string') continue
      try {
        collect(JSON.parse(part.text), jobs)
      } catch {
        jobs.push(...parseText(part.text))
      }
    }
  }
  return jobs
}
