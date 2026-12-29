import type { ChatEvent } from './types'

export const fail = (status: number, error: string) => Response.json({ error }, { status })

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

/** Sends events as one JSON object per line while they happen. */
export function streamEvents(events: AsyncGenerator<ChatEvent>): Response {
  const encoder = new TextEncoder()
  let open = true
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      // If the user closes the tab we keep going, so the reply is saved for when they return.
      for await (const event of events) if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      if (open) controller.close()
    },
    cancel() {
      open = false
    },
  })
  return new Response(body, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
  })
}
