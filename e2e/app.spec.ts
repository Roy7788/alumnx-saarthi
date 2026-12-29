import { expect, test, type Page } from '@playwright/test'
import { resumeDocx, resumePdf } from '../tests/fixtures'

// Each test acts as a different visitor, so rate limits don't mix.
test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.0.${info.line % 250}` })
})

const send = async (page: Page, text: string) => {
  await page.getByLabel('Message', { exact: true }).fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}
const chat = (page: Page) => page.getByTestId('messages')
const PDF = 'application/pdf'

test('answers from the Knowledge Base with sources, tokens and cost', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /What programs do you offer/ }).click()
  await expect(chat(page).getByText('₹20,060')).toBeVisible()
  await expect(chat(page)).not.toContainText('[10]')

  await chat(page).getByRole('button', { name: /tokens/ }).click()
  await expect(chat(page).getByText('From the Alumnx Knowledge Base')).toBeVisible()
  await expect(chat(page).getByRole('row', { name: /Understand question 1,000 100/ })).toBeVisible()
  await expect(chat(page).getByRole('row', { name: /Total 2,000 200/ })).toBeVisible()
  await expect(page.getByText(/This chat: 2,200 tokens/)).toBeVisible()
})

test('chats and ratings are still there after a reload, and stay private', async ({ page, browser }) => {
  await page.goto('/')
  await send(page, 'What is the fee?')
  await expect(chat(page).getByText('₹20,060')).toBeVisible()
  const saved = page.waitForResponse('**/api/feedback')
  await page.getByRole('button', { name: 'Happy', exact: true }).click()
  expect((await saved).ok()).toBe(true)

  await page.reload()
  await expect(chat(page).getByText('What is the fee?')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Happy', exact: true })).toHaveAttribute('aria-pressed', 'true')

  const list = await (await page.request.get('/api/conversations')).json()
  const stranger = await browser.newContext()
  expect((await stranger.request.get(`http://localhost:3210/api/conversations/${list.conversations[0].id}`)).status()).toBe(404)
  await stranger.close()
})

for (const [kind, make, type] of [
  ['pdf', resumePdf, PDF],
  ['docx', resumeDocx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
] as const) {
  test(`recommends jobs from a ${kind} resume and remembers them`, async ({ page, request }) => {
    await page.goto('/')
    await page.getByLabel('Resume file').setInputFiles({ name: `asha.${kind}`, mimeType: type, buffer: Buffer.from(await make()) })
    const jobs = page.getByTestId('jobs')
    await expect(jobs.getByText('AI Engineer')).toBeVisible()
    await expect(jobs.getByText('Product Manager')).toHaveCount(0)
    await expect(jobs.getByRole('link', { name: 'View job: AI Engineer' })).toHaveAttribute('href', 'https://alumnx.com/jobs/1')
    await expect(jobs.getByText(/% fit/).first()).toBeVisible()

    await send(page, 'Which skills should I highlight?')
    await expect(chat(page).getByText(/highlight RAG/)).toBeVisible()

    const calls: { name: string; args: object }[] = await (await request.get('http://localhost:4010/calls')).json()
    expect(calls.map((c) => c.name)).toContain('search_jobs_by_resume')
    expect(calls.map((c) => c.name)).not.toContain('post_job')
    expect(JSON.stringify(calls)).not.toMatch(/asha|98765/i)
  })
}

test('finds jobs by keyword without a resume', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Find AI Engineer jobs' }).click()
  await expect(page.getByTestId('jobs').getByRole('listitem').first()).toContainText('AI Engineer')
  await expect(chat(page).getByText(/Attach your resume/)).toBeVisible()
})

test('explains files it cannot read', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('Resume file')
  await input.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') })
  await expect(page.getByRole('alert').filter({ hasText: 'PDF or Word' })).toBeVisible()
  await input.setInputFiles({ name: 'fake.pdf', mimeType: PDF, buffer: Buffer.from('not a pdf') })
  await expect(chat(page).getByText(/only read PDF and Word/)).toBeVisible()
})

test('a failed reply shows an error and can be retried', async ({ page }) => {
  await page.goto('/')
  await send(page, 'please crash')
  await expect(page.getByText(/AI service is busy/)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('please crash')
})

test('the dashboard needs a password and separates human from AI ratings', async ({ page }) => {
  await page.goto('/')
  await send(page, 'Thanks a lot')
  await expect(chat(page).getByText('Happy to help')).toBeVisible()
  await page.getByRole('button', { name: 'Not happy' }).click()
  await send(page, 'Can I get a refund?')
  await expect(chat(page).getByText(/refund details/)).toBeVisible()

  await page.goto('/dashboard')
  await expect(page).toHaveURL(/login/)
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('That password is not correct.')).toBeVisible()
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByRole('heading', { name: 'What people ask about' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Can I get a refund?' }).first()).toBeVisible()
  const row = page.getByRole('row', { name: /Thanks a lot/ })
  await expect(row).toContainText('Not happy')
  await expect(row).toContainText('Human provided')
  await row.getByRole('link').click()
  await expect(page.getByRole('link', { name: '← Agent analytics' })).toBeVisible()
  await expect(page.getByText('AI evaluated', { exact: true })).toHaveCount(1)
  await expect(page.getByText('Not in the Knowledge Base')).toBeVisible()
  await expect(page.getByRole('row', { name: /Write answer/ })).toHaveCount(2)
})

test('people can delete all their data', async ({ page }) => {
  await page.goto('/')
  await send(page, 'What is the fee?')
  await expect(chat(page).getByText('₹20,060')).toBeVisible()
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('button', { name: 'Delete all my data' }).click()
  await expect(page.getByText('Your chats will appear here.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Your chats will appear here.')).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })

  test('switches between the chat list and a chat without sideways scrolling', async ({ page }) => {
    await page.goto('/')
    await send(page, 'What is the fee?')
    await expect(chat(page).getByText('₹20,060')).toBeVisible()
    await page.getByRole('button', { name: 'Show chats' }).tap()
    await page.getByRole('button', { name: /What is the fee/ }).tap()
    await expect(chat(page).getByText('₹20,060')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
})
