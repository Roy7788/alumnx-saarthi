// Asks a running app real questions and checks the replies against the Knowledge Base.
// Usage: npm run eval -- http://localhost:3000   (add a pause in seconds for slow free tiers)
import { readFile } from 'node:fs/promises'

const base = process.argv[2] ?? 'http://localhost:3000'
const pause = Number(process.argv[3] ?? 6) * 1000
const cases = JSON.parse(await readFile(new URL('../data/eval.json', import.meta.url), 'utf8'))
const conversations = {}
let cookie = ''
let passed = 0
let cost = 0
const used = {}

for (const [i, c] of cases.entries()) {
  if (i) await new Promise((r) => setTimeout(r, pause))
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ conversationId: conversations[c.chat] ?? null, text: c.ask }),
  })
  cookie = res.headers.getSetCookie()[0]?.split(';')[0] ?? cookie
  const events = (await res.text()).trim().split('\n').map((l) => JSON.parse(l))
  if (c.chat) conversations[c.chat] = events.find((e) => e.type === 'start')?.conversation.id
  const reply = events.find((e) => e.type === 'done')?.message
  const text = reply?.content ?? events.at(-1).message ?? events.at(-1).error ?? ''
  const problems = [
    ...(reply ? [] : ['no reply']),
    ...(c.expect ?? []).filter((e) => !e.split('|').some((x) => text.includes(x))).map((e) => `missing "${e}"`),
    ...(c.reject ?? []).filter((r) => text.includes(r)).map((r) => `contains "${r}"`),
    ...(c.unanswered && !reply?.data.unanswered ? ['should say the answer is not known'] : []),
    ...(c.expect && reply?.data.unanswered ? ['wrongly said the answer is not known'] : []),
  ]
  cost += (reply?.usage ?? []).reduce((n, u) => n + u.costUsd, 0)
  for (const u of reply?.usage ?? []) {
    const step = (used[`${u.stage} on ${u.model}`] ??= { calls: 0, input: 0, output: 0 })
    step.calls++
    step.input += u.inputTokens
    step.output += u.outputTokens
  }
  if (!problems.length) passed++
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${c.ask}\n     ${text.replace(/\n+/g, ' / ')}\n     sources: ${(reply?.data.sources ?? []).map((s) => s.id).join(', ') || '-'}${problems.length ? `\n     ${problems.join('; ')}` : ''}`)
}
console.log(`\n${passed} of ${cases.length} passed. Estimated cost $${cost.toFixed(4)}.`)
for (const [step, u] of Object.entries(used)) {
  console.log(`${step}: ${u.calls} calls, average ${Math.round(u.input / u.calls)} tokens in, ${Math.round(u.output / u.calls)} out`)
}
process.exitCode = passed === cases.length ? 0 : 1
