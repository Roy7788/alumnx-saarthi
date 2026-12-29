import { describe, expect, it } from 'vitest'
import { extractResumeText, redactContacts } from '@/lib/resume/extract'
import { RESUME_LINES, resumeDocx, resumePdf } from './fixtures'

describe('extractResumeText', () => {
  it('reads a PDF', async () => {
    expect(await extractResumeText(await resumePdf())).toContain('LangChain')
  })

  it('reads a Word file', async () => {
    expect(await extractResumeText(await resumeDocx())).toContain('LangChain')
  })

  it.each([
    ['another file type', new TextEncoder().encode('just text'), /only read PDF and Word/],
    ['a damaged PDF', new TextEncoder().encode('%PDF-1.7 broken'), /could not open/],
    ['a damaged Word file', new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), /could not open/],
    ['a file over 4 MB', new Uint8Array(4 * 1024 * 1024 + 1), /larger than 4 MB/],
  ])('explains the problem with %s', async (_name, bytes, message) => {
    await expect(extractResumeText(bytes)).rejects.toThrow(message)
  })

  it('explains a scanned or empty PDF, and one that is too long', async () => {
    await expect(extractResumeText(await resumePdf([]))).rejects.toThrow(/selectable text/)
    await expect(extractResumeText(await resumePdf(RESUME_LINES, 11))).rejects.toThrow(/11 pages/)
  })
})

describe('redactContacts', () => {
  it('removes contact details', () => {
    const text = redactContacts(`${RESUME_LINES[1]} https://asha.dev (987) 654-3210 9876543210`)
    expect(text).not.toMatch(/asha|98765|654/)
    expect(text).toContain('Hyderabad')
  })

  it('keeps years and numbers that are not phone numbers', () => {
    const text = 'Jan 2019 - Dec 2023, C++, Node.js 18, 2015-2019 2019-2023, served 10,000 users, GPA 8.5'
    expect(redactContacts(text)).toBe(text)
  })
})
