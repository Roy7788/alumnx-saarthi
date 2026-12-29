import { deleteUser } from '@/lib/db/store'
import { currentUser, forgetUser } from '@/lib/session'

/** Deletes everything we store about this visitor: chats, resume profile, facts and ratings. */
export async function DELETE() {
  const userId = await currentUser()
  if (userId) await deleteUser(userId)
  await forgetUser()
  return Response.json({ ok: true })
}
