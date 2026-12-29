import { startTurn, withStart } from '@/lib/agent/start'
import { runResumeTurn } from '@/lib/agent/turn'
import { fail, isUuid, streamEvents } from '@/lib/http'
import { MAX_RESUME_BYTES } from '@/lib/resume/extract'
import { allowRequest, getOrCreateUser } from '@/lib/session'

export const maxDuration = 60

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_RESUME_BYTES + 10_000) {
    return fail(413, 'That file is larger than 4 MB. Please upload a smaller one.')
  }
  if (!(await allowRequest(request.headers, 'resume', [[4, 60], [30, 86_400]]))) {
    return fail(429, 'Too many uploads. Please wait a minute and try again.')
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  const conversationId = form?.get('conversationId') || null
  if (!(file instanceof File) || !file.size) return fail(400, 'Please attach a PDF or Word file.')
  if (file.size > MAX_RESUME_BYTES) return fail(413, 'That file is larger than 4 MB. Please upload a smaller one.')
  if (conversationId !== null && !isUuid(conversationId)) return fail(400, 'That conversation was not found.')

  const userId = await getOrCreateUser()
  const name = file.name.slice(0, 120)
  const started = await startTurn(userId, conversationId, `Resume: ${name}`, { file: { name, size: file.size } })
  if (!started) return fail(404, 'That conversation was not found.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  return streamEvents(withStart(started.start, runResumeTurn(started.turn, bytes)))
}
