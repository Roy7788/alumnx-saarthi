# Saarthi

A WhatsApp-style AI assistant for Alumnx AI Labs. It answers questions from the official Knowledge Base, recommends jobs from the Alumnx Jobs portal that fit a person's resume, and shows the Alumnx team what people ask, how they feel and what it costs.

Built for the Alumnx AI FDE Talent Hunt. *Saarthi* means "charioteer" or guide.

![How Saarthi answers a message](docs/architecture.png)

## Run it

You need Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev                  # http://localhost:3000
```

| Variable | Needed | What it is |
|---|---|---|
| `GEMINI_API_KEY` or `GROQ_API_KEY` | One of them | AI provider. With both, Gemini is used first and Groq takes over if it is busy. |
| `ALUMNX_MCP_URL` | For job search | Your personal link from alumnx.com/jobs → **Connect through MCP**. |
| `DASHBOARD_PASSWORD` | For `/dashboard` | Password for the analytics dashboard. |
| `DATABASE_URL` | In production | Postgres connection string. When empty, a local database is created in `.data/`. |
| `SESSION_SECRET` | In production | Long random text that signs cookies. |

After adding the jobs link, run `npm run mcp:check` to see what the portal returns.

### Deploy on Vercel

1. Import the GitHub repository in Vercel.
2. Add a Postgres database (for example Neon, from Vercel's Storage tab). It sets `DATABASE_URL`.
3. Add the other variables from the table and deploy. Tables are created on the first request.

## What it does

- **Chat:** replies stream in, in the language and script the person types. Chats, ratings and the skills profile are still there when they return.
- **Answers:** come only from the Knowledge Base, with the sections used shown under each reply. If the answer is not there, Saarthi says so.
- **Jobs:** attach a PDF or Word resume, or ask for a role. Each match shows a fit score, the reason and the main gap.
- **Cost:** every reply shows tokens and estimated cost for each step, and the header shows the total for the chat.
- **Dashboard:** topics, sentiment, tokens, cost by day and step, and a page for each conversation. Ratings given by people and sentiment estimated by AI are always shown separately.
- **Knowledge Base gaps:** the dashboard lists questions the document could not answer, so the team knows what to add.

## Why it is built this way

| Decision | Reason |
|---|---|
| Keyword search (BM25) instead of a vector database | The document is only 54 short sections. This needs no extra service or AI call, and it is easy to see why a section was chosen. The first AI step rewrites each question in English, which handles Hindi, typos and follow-ups. For hundreds of documents I would add embeddings. |
| Gemini 3.1 Flash-Lite for every step | The steps are small and guided by a prompt, a schema or the sections found, so a low-cost model is enough. Groq is only a backup. |
| Fixed steps instead of a free-running agent | A normal message or resume takes two AI calls, so cost and behaviour are predictable and every step can be measured. |
| One small call for intent, topic, language and mood | Four answers for the price of one. |
| Rules plus AI for ranking jobs | Rules score skills, role, experience and country for every job. The AI then reviews the best 12, and the two scores are averaged. Weak matches are hidden. If the AI fails, the rules still give an order. |
| Postgres for everything | Chats, ratings and costs are linked, so the dashboard is a few queries. |
| No sign-up | Each visitor gets a private signed cookie. The trade-off is that chats do not follow them to another device. |

## Privacy and security

- Resume files are read in memory and never stored. Email addresses, phone numbers and links are removed before the text goes to the AI. Only the skills profile is saved.
- The jobs portal receives the skills profile, not the resume.
- Only the two search tools can be called. `post_job` is not reachable from the code.
- Keys and the MCP link stay on the server and are removed from error logs.
- Requests are limited per network address, which is stored only as a hash.
- People can delete a chat or all their data from the menu.

## Tests

```bash
npm test                        # unit tests
npm run build && npm run test:e2e   # browser tests, using stand-ins for the AI and the jobs portal
npm run eval                    # asks a running app real questions and checks the replies (uses AI credits)
```

Run `npx playwright install chromium` once before the browser tests.

## Updating the Knowledge Base

`npm run kb:sync` downloads the latest Google Doc into `data/`. Commit the result and redeploy.

## Known limits

- Scanned resumes without selectable text are not supported.
- Costs are estimates at paid prices from 30 December 2026, set in `lib/llm/pricing.ts`.

## Where things are

| Folder | Contents |
|---|---|
| `lib/agent` | The steps for each message |
| `lib/kb`, `lib/jobs`, `lib/resume` | Knowledge Base search, jobs portal and ranking, resume reading |
| `lib/llm` | AI client with fallback, token metering and prices |
| `lib/db` | Tables, queries and dashboard numbers |
| `app`, `components` | Pages, API routes and interface |
