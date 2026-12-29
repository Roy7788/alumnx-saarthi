import WordExtractor from 'word-extractor'

export const MAX_RESUME_BYTES = 4 * 1024 * 1024
const MAX_PAGES = 10
const MAX_CHARS = 14_000
const MIN_CHARS = 150

/** A problem with the file that the user can fix. The message is shown to them. */
export class ResumeError extends Error {}

// Checks the first bytes rather than the file name, which anyone can change.
function fileKind(bytes: Uint8Array): 'pdf' | 'word' | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0xd0, 0xcf, 0x11, 0xe0)) return 'word'
  return null
}

async function readPdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(bytes)
  if (pdf.numPages > MAX_PAGES) throw new ResumeError(`That PDF has ${pdf.numPages} pages. Please upload a resume of up to ${MAX_PAGES} pages.`)
  return (await extractText(pdf, { mergePages: false })).text.join('\n')
}

async function readWord(bytes: Uint8Array): Promise<string> {
  const doc = await new WordExtractor().extract(Buffer.from(bytes))
  return [doc.getHeaders({ includeFooters: false }), doc.getBody(), doc.getTextboxes()].join('\n')
}

/** Reads the text of a PDF or Word resume in memory. The file itself is never saved. */
export async function extractResumeText(bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_RESUME_BYTES) throw new ResumeError('That file is larger than 4 MB. Please upload a smaller one.')
  const kind = fileKind(bytes)
  if (!kind) throw new ResumeError('I can only read PDF and Word files. Please upload your resume in one of those formats.')

  let text: string
  try {
    text = await (kind === 'pdf' ? readPdf(bytes) : readWord(bytes))
  } catch (err) {
    if (err instanceof ResumeError) throw err
    throw new ResumeError('I could not open that file. It may be damaged or password-protected.')
  }

  const clean = text.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
  if (clean.length < MIN_CHARS) {
    throw new ResumeError('I could not find enough text in that file. If it is a scan or photo, please upload a version with selectable text.')
  }
  return clean.slice(0, MAX_CHARS)
}

/** Removes contact details, which are not needed to match jobs, before the text leaves our server. */
export function redactContacts(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link]')
    .replace(/\b(?:linkedin|github)\.com\/\S+/gi, '[link]')
    // 10 to 14 digits with separators, but not a run of years like 2019-2023 2015-2019
    .replace(/(?<![\w.])(?!(?:19|20)\d\d\b)[+(]{0,2}\d(?:[ ().-]{0,2}\d){9,13}(?!\w)/g, '[phone]')
}
