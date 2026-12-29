import { z } from 'zod'
import { startTurn, withStart } from '@/lib/agent/start'
import { runChatTurn } from '@/lib/agent/turn'
import { fail, streamEvents } from '@/lib/http'
import { allowRequest, getOrCreateUser } from '@/lib/session'

export const maxDuration = 60

const bodySchema = z.object({
  conversationId: z.uuid().nullable(),
  text: z.string().trim().min(1).max(2000),
})

export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return fail(400, 'Please send a message of up to 2,000 characters.')
  if (!(await allowRequest(request.headers, 'chat', [[12, 60], [200, 86_400]]))) {
    return fail(429, 'You are sending messages very quickly. Please wait a minute and try again.')
  }

  const userId = await getOrCreateUser()
  const started = await startTurn(userId, body.data.conversationId, body.data.text)
  if (!started) return fail(404, 'That conversation was not found.')
  return streamEvents(withStart(started.start, runChatTurn(started.turn)))
}
