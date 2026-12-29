// Stand-ins for the AI service and the Alumnx Jobs portal, so browser tests are
// free, repeatable and never touch the real portal.
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

const JOBS = [
  { title: 'AI Engineer', company: 'Acme', location: 'INDIA', url: 'https://alumnx.com/jobs/1', skills: ['Python', 'RAG', 'React'], description: 'Build RAG apps with Python and LangChain. 2+ years.' },
  { title: 'Full Stack Developer', company: 'Beta', location: 'BENGALURU, INDIA', url: 'https://alumnx.com/jobs/2', skills: ['React', 'Node.js', 'TypeScript'], description: 'React and Node.js work.' },
  { title: 'Product Manager', company: 'Gamma', location: 'UNITED STATES', url: 'https://alumnx.com/jobs/3', skills: ['Roadmaps'], description: 'US only. 8+ years.' },
]
const calls = []

function understand(prompt) {
  const text = prompt.split('Latest message:\n')[1]
  const jobs = /find .*jobs/i.test(text)
  return {
    intent: jobs ? 'find_jobs' : /^(hi|thanks)/i.test(text) ? 'small_talk' : 'question',
    category: jobs ? 'Job Opportunities' : /refund|cost|fee/i.test(text) ? 'Admissions & Cohorts' : 'Programs & Courses',
    search_query: text,
    job_keywords: jobs ? ['AI Engineer'] : [],
    sentiment: /useless/i.test(text) ? 'not_happy' : /thanks/i.test(text) ? 'happy' : 'neutral',
    sentiment_reason: 'test',
    user_fact: null,
  }
}

const PROFILE = { is_resume: true, headline: 'Full stack developer with AI experience', years_experience: 3, skills: ['React', 'TypeScript', 'Node.js', 'Python', 'LangChain', 'RAG'], target_roles: ['AI Engineer', 'Full Stack Developer'], qualifications: ['B.Tech'], experience: ['Software Engineer, Demo Labs'], location: 'Hyderabad, India' }

function answer(messages) {
  const last = messages.at(-1).content
  if (/crash/i.test(last)) return null
  if (/refund/i.test(last)) return "I don't have refund details. Please write to support@alumnx.com. [0]"
  if (/skills/i.test(last)) return messages[0].content.includes('Jobs already shown') ? 'For these roles, highlight *RAG* and *Python*.' : 'Please share a resume first.'
  if (/thanks/i.test(last)) return 'Happy to help! 😊'
  return 'The AI FDE Accelerator costs *₹20,060* including GST [10].'
}

async function llm(req, res) {
  const body = JSON.parse(await read(req))
  const system = body.messages[0].content
  const usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 }
  if (!body.stream) {
    const prompt = body.messages[1].content
    if (/asha@example|98765/.test(prompt)) return res.writeHead(500).end('contact details leaked')
    const json = system.includes('You read resumes') ? PROFILE
      : system.includes('match a candidate') ? { jobs: JSON.parse(prompt).jobs.map((j) => ({ id: j.id, score: j.location === 'UNITED STATES' ? 5 : 85, reason: 'Your React and RAG work fits.', gap: 'Kubernetes' })) }
      : understand(prompt)
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(json) } }], usage }))
  }
  const text = answer(body.messages)
  if (!text) return res.writeHead(500).end('down')
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const part of text.match(/.{1,6}/gsu)) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`)
    await new Promise((r) => setTimeout(r, 15))
  }
  res.end(`data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]\n\n`)
}

function portal() {
  const server = new McpServer({ name: 'mock-jobs', version: '1.0.0' })
  const reply = (name) => async (args) => {
    calls.push({ name, args })
    return { content: [{ type: 'text', text: JSON.stringify({ jobs: JOBS }) }] }
  }
  server.registerTool('search_jobs_by_keyword', { inputSchema: { keyword: z.string() } }, reply('search_jobs_by_keyword'))
  server.registerTool('search_jobs_by_resume', { inputSchema: { resume_text: z.string() } }, reply('search_jobs_by_resume'))
  server.registerTool('post_job', { inputSchema: { title: z.string() } }, reply('post_job'))
  return server
}

async function read(req) {
  let text = ''
  for await (const chunk of req) text += chunk
  return text
}

createServer(async (req, res) => {
  if (req.url === '/calls') return res.end(JSON.stringify(calls))
  if (req.url === '/llm') return llm(req, res)
  if (req.url === '/mcp') {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    await portal().connect(transport)
    return transport.handleRequest(req, res)
  }
  res.end('ok')
}).listen(4010)
