import { z } from 'zod'
import { rateMessage } from '@/lib/db/store'
import { fail } from '@/lib/http'
import { currentUser } from '@/lib/session'
import { RATINGS } from '@/lib/types'

const bodySchema = z.object({ messageId: z.uuid(), rating: z.enum(RATINGS) })

export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return fail(400, 'That rating is not valid.')
  const userId = await currentUser()
  if (!userId || !(await rateMessage(userId, body.data.messageId, body.data.rating))) return fail(404, 'That reply was not found.')
  return Response.json({ ok: true })
}
