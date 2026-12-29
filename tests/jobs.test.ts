import { describe, expect, it } from 'vitest'
import { buildArguments } from '@/lib/jobs/arguments'
import { normalizeJobs } from '@/lib/jobs/normalize'
import { requiredYears, ruleScore } from '@/lib/jobs/rank'
import type { ResumeProfile } from '@/lib/types'

const values = { text: 'react developer', keywords: ['React', 'Node'] }

describe('buildArguments', () => {
  it('fills in the search field whatever it is called, plus a limit', () => {
    expect(buildArguments({ properties: { keyword: { type: 'string' }, limit: { type: 'integer', maximum: 10 } }, required: ['keyword'] }, values)).toEqual({ keyword: 'react developer', limit: 10 })
    expect(buildArguments({ properties: { resume_text: { type: 'string' } } }, values)).toEqual({ resume_text: 'react developer' })
    expect(buildArguments({ properties: { skills: { type: 'array' } } }, values)).toEqual({ skills: ['React', 'Node'] })
  })

  it('gives up when the tool needs something we do not have', () => {
    expect(buildArguments({ properties: { resume_url: { type: 'string' } }, required: ['resume_url'] }, values)).toBeNull()
    expect(buildArguments({ properties: { query: { type: 'string' }, user_id: { type: 'string' } }, required: ['user_id'] }, values)).toBeNull()
  })
})

describe('normalizeJobs', () => {
  const text = (value: string) => ({ content: [{ type: 'text', text: value }] })

  it('reads JSON results with different field names', () => {
    const jobs = normalizeJobs(text(JSON.stringify({ results: [{ job_title: 'AI Engineer', company: { name: 'Acme' }, locations: ['Pune', 'Remote'], job_link: 'https://a.b/1', tags: ['RAG'], description: '<p>Build</p>' }] })))
    expect(jobs).toEqual([{ title: 'AI Engineer', company: 'Acme', location: 'Pune, Remote', url: 'https://a.b/1', description: 'Build', skills: ['RAG'] }])
  })

  it('reads structured results', () => {
    expect(normalizeJobs({ content: [], structuredContent: { jobs: [{ title: 'Dev', url: 'https://a.b/2' }] } })).toHaveLength(1)
  })

  it('reads plain-text results', () => {
    const jobs = normalizeJobs(text('Found 2 jobs\n\n1. **AI Engineer**\n   Company: Acme\n   Location: India\n   Link: https://a.b/1\n\n2. [ML Engineer](https://a.b/2)\n   Company: Beta'))
    expect(jobs.map((j) => [j.title, j.company, j.url])).toEqual([['AI Engineer', 'Acme', 'https://a.b/1'], ['ML Engineer', 'Beta', 'https://a.b/2']])
  })

  it('drops jobs without a safe web link', () => {
    expect(normalizeJobs({ structuredContent: [{ title: 'x', url: 'javascript:alert(1)' }, { title: 'y' }] })).toEqual([])
  })

  it('copes with empty or odd results', () => {
    for (const odd of [null, {}, text('No jobs found'), text('null')]) expect(normalizeJobs(odd)).toEqual([])
  })
})

describe('ruleScore', () => {
  const profile: ResumeProfile = {
    headline: '', yearsExperience: 3, skills: ['React', 'TypeScript', 'Python', 'RAG', 'Go'], targetRoles: ['AI Engineer'], qualifications: [], experience: [], location: 'Hyderabad, India',
  }
  const job = (over: object) => ({ title: 'AI Engineer', company: '', location: 'India', url: 'https://a.b', description: 'Python, RAG, React and TypeScript. 2+ years.', skills: [], fromResumeSearch: true, ...over })

  it('scores a good match high and an unrelated job low', () => {
    expect(ruleScore(job({}), profile)).toBeGreaterThan(85)
    expect(ruleScore(job({ title: 'Product Manager', description: 'Own the roadmap. 8+ years.', fromResumeSearch: false }), profile)).toBeLessThan(20)
  })

  it('lowers jobs in another country or far above their experience', () => {
    const base = ruleScore(job({}), profile)
    expect(ruleScore(job({ location: 'United States' }), profile)).toBe(base - 30)
    expect(ruleScore(job({ description: 'Python, RAG, React and TypeScript. 10 years.' }), profile)).toBeLessThan(base - 20)
  })

  it('matches whole words only', () => {
    expect(ruleScore(job({ title: 'x', description: 'good going', fromResumeSearch: false }), { ...profile, skills: ['Go'] })).toBe(9)
  })

  it('reads the years a job asks for', () => {
    expect([requiredYears('3-5 years'), requiredYears('5+ yrs'), requiredYears('none')]).toEqual([3, 5, null])
  })
})
