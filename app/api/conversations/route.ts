import { listConversations } from '@/lib/db/store'
import { currentUser } from '@/lib/session'

export async function GET() {
  const userId = await currentUser()
  return Response.json({ conversations: userId ? await listConversations(userId) : [] })
}
