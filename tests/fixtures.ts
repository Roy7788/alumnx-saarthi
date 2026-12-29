import { Document, Packer, Paragraph } from 'docx'
import { PDFDocument, StandardFonts } from 'pdf-lib'

// A made-up person. The contest rules forbid using anyone else's resume.
export const RESUME_LINES = [
  'Asha Example',
  'asha@example.com | +91 98765 43210 | linkedin.com/in/asha-example | Hyderabad, India',
  'Full stack developer with 3 years of experience building web apps and AI features.',
  'Skills: React, TypeScript, Node.js, Python, LangChain, RAG, PostgreSQL, Docker, AWS',
  'Software Engineer, Demo Labs, Jan 2024 to present. Built a RAG chatbot for support teams.',
  'Junior Developer, Sample Soft, Jan 2023 to Dec 2023. Built React dashboards.',
  'B.Tech Computer Science, Example University, 2022',
]

export async function resumePdf(lines = RESUME_LINES, pages = 1): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let p = 0; p < pages; p++) {
    const page = pdf.addPage()
    lines.forEach((line, i) => page.drawText(line, { x: 40, y: 780 - i * 22, size: 10, font }))
  }
  return pdf.save()
}

export async function resumeDocx(): Promise<Uint8Array> {
  return new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: RESUME_LINES.map((l) => new Paragraph(l)) }] })))
}
