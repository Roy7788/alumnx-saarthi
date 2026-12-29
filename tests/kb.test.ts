import { describe, expect, it } from 'vitest'
import { searchKb } from '@/lib/kb/search'

const textFor = (q: string) => searchKb(q).map((c) => c.text).join('\n')

describe('Knowledge Base search', () => {
  it.each([
    ['What is the fee of the AI FDE Accelerator?', '20,060'],
    ['How much does the mentorship cost?', '1,25,000'],
    ['When does the next cohort start?', '18 Jan to 26 Feb 2027'],
    ['Who is the founder of Alumnx AI Labs?', 'IIT Guwahati'],
    ['Who founded Alumnx AI Labs and where did they study?', 'Symbiosis Institute'],
    ['What is the office address?', 'Kondapur'],
    ['Do you guarantee a job after the program?', 'We do not guarantee a job'],
    ['Which alumni got placed at EPAM?', 'Sai Santhosh Mandava'],
    ['What is the difference between an AI engineer and an ML engineer?', 'PyTorch'],
    ['What are the prizes in the talent hunt?', 'paid 2-month FDE internship'],
    ['How should I prepare for interviews?', 'Be ready to explain every project'],
    ['What are the daily class timings?', '9 to 10 PM IST'],
    ['Which companies does the drone project use?', 'drone'],
  ])('%s', (question, expected) => {
    expect(textFor(question)).toContain(expected)
  })

  it('returns every week when asked for the curriculum', () => {
    const text = textFor('What is the week by week curriculum of the accelerator?')
    for (const week of [1, 2, 3, 4, 5, 6]) expect(text).toContain(`Week ${week}`)
  })

  it('returns all success stories, not just one', () => {
    const text = textFor('Share the alumni success stories')
    for (const name of ['Deepanshu', 'Sowjanya', 'Vishal Pund', 'Saathvik']) expect(text).toContain(name)
  })

  it('returns nothing when no word matches', () => {
    expect(searchKb('zzzz qqqq')).toEqual([])
  })

  it('stays within a size the AI can read cheaply', () => {
    expect(textFor('program course ai project week support engineer job rag agent').length).toBeLessThan(7700)
  })
})
