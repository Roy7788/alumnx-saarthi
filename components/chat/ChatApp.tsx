'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatCost, formatDay, formatNumber, formatTime, totalUsage } from '@/lib/format'
import type { ChatEvent, ChatMessage, ConversationSummary, Rating } from '@/lib/types'
import { Bubble } from './Bubble'
import { BackIcon, ClipIcon, MenuIcon, PlusIcon, SendIcon } from './icons'

const MAX_TEXT = 2000
const MAX_FILE = 4 * 1024 * 1024
const SUGGESTIONS = [
  'What programs do you offer and what do they cost?',
  'When does the next cohort start?',
  'How do I become a Forward Deployed Engineer?',
  'Find AI Engineer jobs',
]

/** A message shown before the server has saved it. */
function localMessage(content: string, data: ChatMessage['data'] = {}): ChatMessage {
  return { id: `local-${crypto.randomUUID?.() ?? Math.random()}`, role: 'user', content, data, createdAt: new Date().toISOString(), rating: null, usage: [] }
}

async function readEvents(res: Response, onEvent: (event: ChatEvent) => void) {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = done ? '' : (lines.pop() ?? '')
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line))
    if (done) return
  }
}

export default function ChatApp() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [ready, setReady] = useState(false)
  const [showList, setShowList] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<{ text: string; retry?: () => void } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const followRef = useRef(true)

  const openConversation = useCallback(async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`)
    if (!res.ok) throw new Error()
    const data: { messages: ChatMessage[] } = await res.json()
    followRef.current = true
    setMessages(data.messages)
    setActiveId(id)
    setError(null)
    setShowList(false)
  }, [])

  useEffect(() => {
    // Returning visitors land back in their latest conversation.
    fetch('/api/conversations')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(async (data: { conversations: ConversationSummary[] }) => {
        setConversations(data.conversations)
        if (data.conversations.length) await openConversation(data.conversations[0].id)
      })
      .catch(() => setError({ text: 'Your earlier chats could not be loaded. Please refresh the page.' }))
      .finally(() => setReady(true))
  }, [openConversation])

  useEffect(() => {
    const el = scrollRef.current
    if (el && followRef.current) el.scrollTop = el.scrollHeight
  }, [messages, draft, status, busy, error])

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [input])

  const run = async (request: () => Promise<Response>, optimistic: ChatMessage, retry: () => void) => {
    followRef.current = true
    setBusy(true)
    setError(null)
    setDraft('')
    setStatus('')
    setMessages((prev) => [...prev, optimistic])
    let finished = false
    let accepted = false
    try {
      const res = await request()
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Something went wrong. Please try again.')
      await readEvents(res, (event) => {
        if (event.type === 'start') {
          accepted = true
          setActiveId(event.conversation.id)
          setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? event.userMessage : m)))
          setConversations((prev) => {
            const old = prev.find((c) => c.id === event.conversation.id)
            return [{ ...event.conversation, title: old?.title ?? event.conversation.title }, ...prev.filter((c) => c !== old)]
          })
        } else if (event.type === 'status') setStatus(event.text)
        else if (event.type === 'delta') setDraft((d) => d + event.text)
        else if (event.type === 'done') {
          finished = true
          setMessages((prev) => [...prev, event.message])
          setConversations((prev) => prev.map((c, i) => (i === 0 ? { ...c, preview: event.message.content.slice(0, 200) } : c)))
        } else throw new Error(event.message)
      })
      if (!finished) throw new Error('The connection dropped before the reply finished. Please try again.')
    } catch (err) {
      const text = err instanceof TypeError ? 'No connection. Please check your internet and try again.' : (err as Error).message
      if (!accepted) setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
      setError({ text, retry })
    } finally {
      setBusy(false)
      setDraft('')
      setStatus('')
    }
  }

  const send = (value: string) => {
    const text = value.trim()
    if (!text || busy || text.length > MAX_TEXT) return
    setInput('')
    void run(
      () =>
        fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conversationId: activeId, text }),
        }),
      localMessage(text),
      () => {
        setInput(text)
        setError(null)
        inputRef.current?.focus()
      }
    )
  }

  const upload = (file: File) => {
    if (busy) return
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setError({ text: 'Please attach your resume as a PDF or Word file.' })
    if (file.size > MAX_FILE) return setError({ text: 'That file is larger than 4 MB. Please attach a smaller one.' })
    const form = new FormData()
    form.set('file', file)
    if (activeId) form.set('conversationId', activeId)
    void run(
      () => fetch('/api/resume', { method: 'POST', body: form }),
      localMessage(`Resume: ${file.name}`, { file: { name: file.name, size: file.size } }),
      () => fileRef.current?.click()
    )
  }

  const rate = async (id: string, rating: Rating) => {
    const before = messages.find((m) => m.id === id)?.rating ?? null
    const set = (value: Rating | null) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, rating: value } : m)))
    set(rating)
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: id, rating }),
    }).catch(() => null)
    if (!res?.ok) {
      set(before)
      setError({ text: 'Your rating could not be saved. Please try again.' })
    }
  }

  const newChat = () => {
    setActiveId(null)
    setMessages([])
    setError(null)
    setShowList(false)
    setMenuOpen(false)
    inputRef.current?.focus()
  }

  const removeChat = async () => {
    setMenuOpen(false)
    if (!activeId || !window.confirm('Delete this chat? This cannot be undone.')) return
    const res = await fetch(`/api/conversations/${activeId}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return setError({ text: 'The chat could not be deleted. Please try again.' })
    setConversations((prev) => prev.filter((c) => c.id !== activeId))
    newChat()
  }

  const removeEverything = async () => {
    setMenuOpen(false)
    if (!window.confirm('Delete all your chats, your resume profile and your ratings? This cannot be undone.')) return
    const res = await fetch('/api/me', { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return setError({ text: 'Your data could not be deleted. Please try again.' })
    setConversations([])
    newChat()
  }

  const total = totalUsage(messages.flatMap((m) => m.usage))
  const tooLong = input.trim().length > MAX_TEXT
  const today = formatDay(new Date().toISOString())

  return (
    <div className="flex h-dvh overflow-hidden bg-white">
      <aside className={`${showList ? 'flex' : 'hidden'} w-full flex-col border-r border-black/10 md:flex md:w-80 lg:w-96`} aria-label="Your chats">
        <div className="flex items-center justify-between bg-wa-header px-4 py-3 text-white">
          <h2 className="text-lg font-semibold">Chats</h2>
          <button onClick={newChat} disabled={busy} className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-sm hover:bg-white/25 disabled:opacity-50">
            <PlusIcon /> New chat
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => openConversation(c.id).catch(() => setError({ text: 'That chat could not be opened. Please try again.' }))}
                disabled={busy}
                aria-current={c.id === activeId}
                className={`w-full border-b border-black/5 px-4 py-3 text-left hover:bg-black/5 ${c.id === activeId ? 'bg-black/5' : ''}`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{c.title}</span>
                  <span className="shrink-0 text-xs text-wa-muted">{formatDay(c.updatedAt) === today ? formatTime(c.updatedAt) : formatDay(c.updatedAt)}</span>
                </span>
                <span className="block truncate text-sm text-wa-muted">{c.preview.replace(/[*_]/g, '')}</span>
              </button>
            </li>
          ))}
          {ready && !conversations.length && <li className="px-4 py-8 text-center text-sm text-wa-muted">Your chats will appear here.</li>}
        </ul>
      </aside>

      <main className={`${showList ? 'hidden' : 'flex'} min-w-0 flex-1 flex-col md:flex`}>
        <header className="flex items-center gap-3 bg-wa-header px-3 py-2.5 text-white">
          <button onClick={() => setShowList(true)} aria-label="Show chats" className="p-1 md:hidden"><BackIcon /></button>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-lg font-bold text-wa-header" aria-hidden>S</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold leading-tight">Saarthi · Alumnx AI Labs Assistant</h1>
            <p className="truncate text-xs text-white/85">
              {busy ? 'typing…' : total.input ? `This chat: ${formatNumber(total.input + total.output)} tokens · ${formatCost(total.cost)}` : 'online'}
            </p>
          </div>
          <div className="relative">
            <button onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu" aria-expanded={menuOpen} className="p-1.5"><MenuIcon /></button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg bg-white py-1 text-sm text-wa-ink shadow-lg [&>*]:block [&>*]:w-full [&>*]:px-4 [&>*]:py-2.5 [&>*]:text-left [&>*:hover]:bg-black/5">
                  <button onClick={newChat} disabled={busy}>New chat</button>
                  {activeId && <button onClick={removeChat} disabled={busy}>Delete this chat</button>}
                  <button onClick={removeEverything} disabled={busy}>Delete all my data</button>
                  <Link href="/dashboard">Analytics dashboard</Link>
                </div>
              </>
            )}
          </div>
        </header>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget
            followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          }}
          className="chat-paper flex-1 space-y-3 overflow-y-auto px-3 py-4 md:px-12"
          data-testid="messages"
        >
          {ready && !messages.length && (
            <>
              <div className="max-w-[88%] rounded-lg rounded-tl-none bg-white px-3 py-2 text-[15px] leading-snug shadow-sm md:max-w-[70%]">
                <p className="mb-2">Hi! 👋 I&apos;m Saarthi, the Alumnx AI Labs assistant. I can:</p>
                <ul className="list-disc space-y-0.5 pl-5">
                  <li>answer questions about programs, fees and dates</li>
                  <li>give AI career advice</li>
                  <li>find jobs that fit your resume. Tap the paperclip to attach it (PDF or Word)</li>
                </ul>
              </div>
              <div className="flex max-w-xl flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} disabled={busy} className="rounded-full border border-wa-green/40 bg-white px-3 py-1.5 text-left text-sm text-wa-header hover:bg-wa-sent">
                    {s}
                  </button>
                ))}
              </div>
            </>
          )}

          {messages.map((m, i) => (
            <div key={m.id} className="space-y-3">
              {(i === 0 || formatDay(m.createdAt) !== formatDay(messages[i - 1].createdAt)) && (
                <p className="mx-auto w-fit rounded-md bg-white/90 px-3 py-1 text-xs text-wa-muted shadow-sm">{formatDay(m.createdAt)}</p>
              )}
              <Bubble message={m} onRate={(r) => rate(m.id, r)} />
            </div>
          ))}

          {busy &&
            (draft ? (
              <Bubble message={{ ...localMessage(draft), role: 'assistant' }} />
            ) : (
              <div className="w-fit rounded-lg rounded-tl-none bg-white px-3 py-2.5 text-sm text-wa-muted shadow-sm" role="status">
                {status || (
                  <span className="flex gap-1" aria-label="Saarthi is typing">
                    {[0, 150, 300].map((d) => <span key={d} className="size-2 animate-bounce rounded-full bg-wa-muted/60" style={{ animationDelay: `${d}ms` }} />)}
                  </span>
                )}
              </div>
            ))}

          {error && (
            <div role="alert" className="mx-auto w-fit max-w-md rounded-lg bg-white px-4 py-2.5 text-center text-sm shadow-sm ring-1 ring-bad/40">
              {error.text}
              {error.retry && <button onClick={error.retry} className="ml-2 font-semibold text-wa-link hover:underline">Try again</button>}
            </div>
          )}
        </div>

        <footer className="bg-[#f0f2f5] px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:px-4">
          {tooLong && <p role="alert" className="px-2 pb-1 text-xs text-bad">Message is too long: {input.trim().length.toLocaleString('en-US')} of 2,000 characters.</p>}
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 items-end rounded-3xl bg-white px-2 shadow-sm">
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                aria-label="Resume file"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) upload(file)
                }}
              />
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  // isComposing: Enter is picking a word in Hindi and other input tools.
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send(input)
                  }
                }}
                placeholder="Type a message"
                aria-label="Message"
                className="max-h-[140px] flex-1 resize-none bg-transparent px-2 py-3 text-[15px] leading-5 outline-none"
              />
              <button onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Attach resume" title="Attach resume (PDF or Word)" className="p-3 text-wa-muted hover:text-wa-ink disabled:opacity-40">
                <ClipIcon />
              </button>
            </div>
            <button onClick={() => send(input)} disabled={busy || !input.trim() || tooLong} aria-label="Send" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-wa-green text-white disabled:opacity-40">
              <SendIcon />
            </button>
          </div>
          <p className="px-2 pt-1.5 text-center text-[11px] text-wa-muted">
            AI replies can be wrong. Resume files are read once and never stored. The Alumnx team may review chats to improve answers.
          </p>
        </footer>
      </main>
    </div>
  )
}
