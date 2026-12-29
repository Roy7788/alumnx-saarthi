import { deleteConversation, getMessages, ownsConversation } from '@/lib/db/store'
import { fail, isUuid } from '@/lib/http'
import { currentUser } from '@/lib/session'

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params
  const userId = await currentUser()
  if (!userId || !isUuid(id) || !(await ownsConversation(userId, id))) return fail(404, 'That conversation was not found.')
  return Response.json({ messages: await getMessages(id) })
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params
  const userId = await currentUser()
  if (!userId || !isUuid(id)) return fail(404, 'That conversation was not found.')
  await deleteConversation(userId, id)
  return Response.json({ ok: true })
}
