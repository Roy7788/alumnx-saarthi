import { addMessage, createConversation, ownsConversation } from '../db/store'
import type { ChatEvent, ChatMessage, MessageData } from '../types'

const TITLE_LENGTH = 48

/** Saves the user's message, opening a new conversation if needed. Null if the conversation isn't theirs. */
export async function startTurn(userId: string, conversationId: string | null, text: string, data: MessageData = {}) {
  if (conversationId && !(await ownsConversation(userId, conversationId))) return null
  const flat = text.replace(/\s+/g, ' ').trim()
  const title = flat.length > TITLE_LENGTH ? `${flat.slice(0, TITLE_LENGTH)}…` : flat
  const id = conversationId ?? (await createConversation(userId, title))
  const userMessage: ChatMessage = await addMessage(id, 'user', text, data)
  const start: ChatEvent = {
    type: 'start',
    conversation: { id, title, updatedAt: userMessage.createdAt, preview: flat.slice(0, 200) },
    userMessage,
  }
  return { turn: { userId, conversationId: id, userMessage }, start }
}

export async function* withStart(start: ChatEvent, rest: AsyncGenerator<ChatEvent>): AsyncGenerator<ChatEvent> {
  yield start
  yield* rest
}
