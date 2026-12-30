import { describe, expect, it } from 'vitest'
import { buildMessages, citationFilter, readCitations, replyStyle } from '@/lib/agent/answer'

const sections = [
  { id: 10, section: 'Programs', text: 'Fees' },
  { id: 11, section: 'Accelerator', text: 'Dates' },
]

describe('citations', () => {
  it('turns numbers into sources and removes them from the text', () => {
    expect(readCitations('It costs ₹20,060 [10]. It starts 18 Jan 【11】.', sections)).toEqual({
      text: 'It costs ₹20,060. It starts 18 Jan.',
      sources: [{ id: 10, section: 'Programs' }, { id: 11, section: 'Accelerator' }],
      unanswered: false,
    })
  })

  it('marks replies the Knowledge Base could not answer', () => {
    expect(readCitations("I don't have that. [0]", sections)).toEqual({ text: "I don't have that.", sources: [], unanswered: true })
  })

  it('ignores sources that were never provided', () => {
    expect(readCitations('Hello [99]', sections).sources).toEqual([])
  })

  it('leaves no commas behind when a sentence has several sources', () => {
    const reply = 'Costs ₹20,060 [10], [11]. Starts Jan [11], online [10]'
    const text = 'Costs ₹20,060. Starts Jan, online'
    const read = readCitations(reply, sections)
    expect(read.text).toBe(text)
    expect(read.sources).toHaveLength(2)
    for (let size = 1; size < 9; size++) {
      const filter = citationFilter()
      let shown = ''
      for (let i = 0; i < reply.length; i += size) shown += filter.push(reply.slice(i, i + size))
      expect(shown + filter.flush()).toBe(text)
    }
  })

  it('leaves links alone', () => {
    expect(readCitations('See [1](https://a.b)', sections).text).toBe('See [1](https://a.b)')
  })

  it('never shows part of a number while streaming, however the text is cut', () => {
    const reply = 'Fee is ₹20,060 [10]. Starts [10, 11] soon.\n\n- a [11]\n- b'
    for (let size = 1; size < 9; size++) {
      const filter = citationFilter()
      const shown: string[] = []
      for (let i = 0; i < reply.length; i += size) shown.push(filter.push(reply.slice(i, i + size)))
      shown.push(filter.flush())
      expect(shown.join('')).toBe('Fee is ₹20,060. Starts soon.\n\n- a\n- b')
    }
  })
})

describe('replyStyle', () => {
  it('keeps the script the person typed in', () => {
    expect(replyStyle('fees kitni hai?', 'Hindi in Devanagari')).toMatch(/in Hindi, using only English letters/)
    expect(replyStyle('फीस कितनी है?', 'Hindi in Devanagari')).toMatch(/in Hindi, in the same script/)
    expect(replyStyle('What is the fee? ₹', 'English')).toBe('Write the reply in English.')
    expect(replyStyle('hi', '')).toMatch(/latest message/)
  })
})

describe('buildMessages', () => {
  it('includes sections, memory and shown jobs, and only recent history', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: `m${i}` }))
    const messages = buildMessages({
      text: 'hi', history, sections, today: 'today', language: 'Hinglish', memory: { facts: ['Lives in Pune'], resume: null },
      jobs: [{ title: 'AI Engineer', company: 'X', location: '', url: 'https://x.y', description: '', skills: [] }],
    })
    expect(messages).toHaveLength(10)
    expect(messages[0].content).toContain('[10] Programs')
    expect(messages[0].content).toContain('Lives in Pune')
    expect(messages[0].content).toContain('AI Engineer')
    expect(messages[0].content).toContain('Write the reply in Hinglish')
  })
})
