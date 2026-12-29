import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Job, ResumeProfile } from '../types'
import { buildArguments, type InputSchema } from './arguments'
import { normalizeJobs } from './normalize'

// The portal also offers post_job, which creates a real listing. Only these two
// can ever be called, whatever the AI or a user asks for.
const KEYWORD_TOOL = 'search_jobs_by_keyword'
const RESUME_TOOL = 'search_jobs_by_resume'
type AllowedTool = typeof KEYWORD_TOOL | typeof RESUME_TOOL

const TIMEOUT_MS = 15_000

export class JobsPortalError extends Error {}

const info = { name: 'alumnx-saarthi', version: '1.0.0' }

async function open(url: URL): Promise<Client> {
  const client = new Client(info)
  try {
    await client.connect(new StreamableHTTPClientTransport(url), { timeout: TIMEOUT_MS })
    return client
  } catch {
    // Older MCP servers only speak SSE.
    const legacy = new Client(info)
    await legacy.connect(new SSEClientTransport(url), { timeout: TIMEOUT_MS })
    return legacy
  }
}

export interface FoundJob extends Job {
  /** The portal's own resume search returned it. */
  fromResumeSearch: boolean
}

/** Searches the portal by resume and by keywords together, and removes duplicates. */
export async function searchJobs(query: { keywords: string[]; profile?: ResumeProfile | null }): Promise<FoundJob[]> {
  const link = process.env.ALUMNX_MCP_URL?.trim()
  if (!link) throw new JobsPortalError('Job search is not set up yet.')

  let client: Client | undefined
  try {
    client = await open(new URL(link))
    const { tools } = await client.listTools(undefined, { timeout: TIMEOUT_MS })

    const call = async (name: AllowedTool, values: { text: string; keywords: string[] }) => {
      const tool = tools.find((t) => t.name === name)
      const args = tool && buildArguments(tool.inputSchema as InputSchema, values)
      if (!args) throw new Error(`${name} is missing or needs an input we cannot provide`)
      const result = await client!.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS })
      if (result.isError) throw new Error(`${name} returned an error`)
      return normalizeJobs(result).map((job) => ({ ...job, fromResumeSearch: name === RESUME_TOOL }))
    }

    const searches = query.keywords.map((k) => call(KEYWORD_TOOL, { text: k, keywords: [k] }))
    if (query.profile) searches.unshift(call(RESUME_TOOL, { text: describe(query.profile), keywords: query.profile.skills }))

    const results = await Promise.allSettled(searches)
    for (const r of results) if (r.status === 'rejected') logFailure(r.reason, link)
    if (results.length && results.every((r) => r.status === 'rejected')) throw new Error('every search failed')

    const byUrl = new Map<string, FoundJob>()
    for (const job of results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))) {
      const existing = byUrl.get(job.url)
      if (!existing) byUrl.set(job.url, job)
      else existing.fromResumeSearch ||= job.fromResumeSearch
    }
    return [...byUrl.values()]
  } catch (err) {
    logFailure(err, link)
    throw new JobsPortalError('I could not reach the Alumnx Jobs portal just now. Please try again in a minute.')
  } finally {
    await client?.close().catch(() => {})
  }
}

// What we send to the portal: skills and experience, never contact details.
function describe(p: ResumeProfile): string {
  return [
    p.headline,
    `Experience: ${p.yearsExperience} years`,
    `Target roles: ${p.targetRoles.join(', ')}`,
    `Skills: ${p.skills.join(', ')}`,
    `Work history: ${p.experience.join('; ')}`,
    `Qualifications: ${p.qualifications.join('; ')}`,
  ].join('\n')
}

// The link is a personal secret, and network errors can contain it.
function logFailure(err: unknown, link: string) {
  const message = (err instanceof Error ? err.message : String(err)).replaceAll(link, '[portal]').replace(/https?:\/\/\S+/g, '[url]')
  console.warn(JSON.stringify({ level: 'warn', event: 'jobs_portal_failed', error: message.slice(0, 300) }))
}
