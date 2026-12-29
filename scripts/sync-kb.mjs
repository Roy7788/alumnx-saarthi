// Downloads the official Knowledge Base document and splits it into searchable
// sections. Run `npm run kb:sync` whenever Alumnx updates the document.
import { writeFile } from 'node:fs/promises'

const DOC_ID = '12lz4L7rbOod86ouZ_ir5pd_uwySbnuw6uUKwNaZcd84'
const MAX_CHUNK = 1400

const res = await fetch(`https://docs.google.com/document/d/${DOC_ID}/export?format=md`)
if (!res.ok) throw new Error(`Could not download the Knowledge Base (HTTP ${res.status})`)

const markdown = (await res.text())
  .replace(/\r/g, '')
  .replace(/^\[image\d+\]:.*$/gm, '')
  .replace(/!\[[^\]]*\]\[[^\]]*\]/g, '')
  .replace(/\\([\\.+&|#*_()[\]-])/g, (_m, c) => (c === '|' ? '/' : c))
  // The curriculum table puts two projects in one cell; keep them apart.
  .replace(/ Sat: /g, '. On Saturday: ')
  .replace(/[ \t]+$/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

const plain = (text) => text.replace(/\*+/g, '').replace(/\s+/g, ' ').trim()

// Splits a long section between paragraphs or table rows, repeating the table
// header so every piece can be read on its own.
function split(body) {
  if (body.length <= MAX_CHUNK) return [body]
  const pieces = []
  let current = ''
  const add = (block, prefix = '') => {
    if (current && current.length + block.length > MAX_CHUNK) {
      pieces.push(current.trim())
      current = prefix
    }
    current += block
  }
  for (const block of body.split(/\n\n+/)) {
    const lines = block.split('\n')
    if (lines.length > 3 && lines[0].startsWith('|') && /^\|[\s:|-]+\|$/.test(lines[1])) {
      const header = `${lines[0]}\n${lines[1]}\n`
      add(header)
      for (const row of lines.slice(2)) add(`${row}\n`, header)
      current += '\n'
    } else add(`${block}\n\n`)
  }
  if (current.trim()) pieces.push(current.trim())
  return pieces
}

const chunks = []
const trail = []
const lines = markdown.split('\n')
let body = []

function flush() {
  const text = body.join('\n').trim()
  body = []
  if (!text || !trail.length) return
  const section = trail.filter(Boolean).join(' > ')
  // Each success story gets its own section, so a search finds the right person.
  const stories = section.includes('Success stories') ? text.split(/\n(?=\*\*[^*\n]+\*\*\s{2,}\S)/) : [text]
  for (const story of stories) for (const piece of split(story.trim())) chunks.push({ id: chunks.length + 1, section, text: piece })
}

for (const line of lines) {
  const heading = line.match(/^(#{1,3})\s+(.*)$/)
  if (!heading) {
    body.push(line)
    continue
  }
  flush()
  const level = heading[1].length
  trail.length = level - 1
  trail[level - 1] = plain(heading[2])
}
flush()

if (chunks.length < 20) throw new Error(`Only ${chunks.length} sections found. The document layout may have changed.`)

await writeFile('data/knowledge-base.md', `${markdown}\n`)
await writeFile('data/kb-chunks.json', `${JSON.stringify(chunks, null, 2)}\n`)
console.log(`Saved ${chunks.length} sections, longest ${Math.max(...chunks.map((c) => c.text.length))} characters.`)
