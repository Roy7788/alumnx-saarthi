// Shows which tools your Alumnx Jobs link offers and what one search returns.
// Usage: npm run mcp:check -- "AI Engineer"
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const link = process.env.ALUMNX_MCP_URL?.trim()
if (!link) throw new Error('Set ALUMNX_MCP_URL in .env.local first.')

const client = new Client({ name: 'saarthi-check', version: '1.0.0' })
await client.connect(new StreamableHTTPClientTransport(new URL(link)))
const { tools } = await client.listTools()
for (const t of tools) console.log(`\n${t.name}\n  inputs: ${JSON.stringify(t.inputSchema.properties)}\n  required: ${JSON.stringify(t.inputSchema.required ?? [])}`)

const tool = tools.find((t) => t.name === 'search_jobs_by_keyword')
const input = Object.keys(tool?.inputSchema.properties ?? {}).find((name) => /keyword|quer|search|term/i.test(name))
if (input) {
  const result = await client.callTool({ name: tool.name, arguments: { [input]: process.argv[2] ?? 'AI Engineer' } })
  console.log(`\nSample result:\n${JSON.stringify(result, null, 2).slice(0, 3000)}`)
}
await client.close()
