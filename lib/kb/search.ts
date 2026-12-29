import chunks from '@/data/kb-chunks.json'

export interface KbChunk {
  id: number
  section: string
  text: string
}

// The whole document is about 60 short sections, so plain keyword ranking (BM25)
// in memory finds the right ones with no vector database, no extra AI cost and
// results that are easy to explain. The "understand" step first rewrites the
// question into English keywords, which covers Hindi, typos and follow-ups.
const K1 = 1.4
const B = 0.6
const SECTION_WEIGHT = 3

const STOPWORDS = new Set(
  'a an and are as at be by can do does for from has have how i in is it its me my of on or our tell that the their this to us was we what when where which who will with you your about please give alumnx ai lab'.split(' ')
)

// Words people use mapped to the words in the document.
const SYNONYMS: Record<string, string[]> = {
  price: ['fee', 'gst'],
  cost: ['fee', 'gst'],
  charge: ['fee'],
  fee: ['gst'],
  course: ['program', 'accelerator'],
  program: ['accelerator', 'mentorship'],
  cohort: ['accelerator', 'week', 'live'],
  start: ['jan', 'week'],
  duration: ['week'],
  timing: ['pm', 'ist', 'live'],
  schedule: ['pm', 'ist', 'live'],
  syllabus: ['curriculum'],
  founder: ['ceo', 'vijender'],
  founded: ['founder', 'vijender'],
  study: ['background', 'mba'],
  studied: ['background', 'mba'],
  education: ['background', 'mba'],
  ceo: ['founder', 'vijender'],
  address: ['office'],
  location: ['office', 'hyderabad'],
  phone: ['whatsapp', 'contact'],
  alumni: ['story', 'success'],
  testimonial: ['story', 'success'],
  placement: ['support', 'referral'],
  prize: ['rank', 'internship'],
  hackathon: ['hunt', 'talent'],
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(stem).filter((w) => w.length > 1 && !STOPWORDS.has(w))
}

const index = (chunks as KbChunk[]).map((chunk) => {
  const counts = new Map<string, number>()
  const add = (word: string, weight: number) => counts.set(word, (counts.get(word) ?? 0) + weight)
  const words = tokenize(chunk.text)
  words.forEach((w) => add(w, 1))
  tokenize(chunk.section).forEach((w) => add(w, SECTION_WEIGHT))
  return { chunk, counts, length: words.length }
})
const averageLength = index.reduce((sum, d) => sum + d.length, 0) / index.length

function idf(word: string): number {
  const n = index.filter((d) => d.counts.has(word)).length
  return Math.log(1 + (index.length - n + 0.5) / (n + 0.5))
}

const MAX_SECTIONS = 6
const MAX_CHARS = 7500

/**
 * The most relevant Knowledge Base sections, best first. Empty when nothing
 * matches. Long sections are stored in pieces; all pieces of a match are
 * returned, so "what is the curriculum?" gets every week, not just one.
 */
export function searchKb(query: string): KbChunk[] {
  const weights = new Map<string, number>()
  for (const word of tokenize(query)) {
    weights.set(word, 1)
    for (const extra of SYNONYMS[word] ?? []) if (!weights.has(extra)) weights.set(extra, 0.4)
  }

  const best = new Map<string, number>()
  for (const { chunk, counts, length } of index) {
    let score = 0
    for (const [word, weight] of weights) {
      const tf = counts.get(word)
      if (tf) score += weight * idf(word) * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * length) / averageLength)))
    }
    if (score > (best.get(chunk.section) ?? 0)) best.set(chunk.section, score)
  }

  const found: KbChunk[] = []
  let size = 0
  for (const [section] of [...best].sort((a, b) => b[1] - a[1]).slice(0, MAX_SECTIONS)) {
    for (const { chunk } of index.filter((d) => d.chunk.section === section)) {
      if (size + chunk.text.length > MAX_CHARS) continue
      size += chunk.text.length
      found.push(chunk)
    }
  }
  return found
}
